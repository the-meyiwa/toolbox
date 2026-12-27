import type { ToolboxKernel } from '@kernel/kernel';
import type { ProcessRuntimeStatus } from '@kernel/process-monitor/process-monitor';
import { createStore, type Store } from '@kernel/store';
import type { WindowBounds, WindowDisplayState } from '@kernel/window-manager/window-manager';
import type { RuntimeLogRecord, SystemCapabilityAccess } from '@sdk/types';
import {
  AppRegistry,
  DependentCompatibilityError,
  type AppInstallOptions,
  type AppUpdateInfo,
  type DependencyCheckResult,
  type DependentCompatibilityIssue,
  type PermissionDelta,
  type UpdateImpactAssessment,
} from './app-registry';
import {
  AppPolicyError,
  evaluatePrivateAccessPolicy,
  getCategoryCapabilities,
  getEffectiveCategory,
  type PolicyEntitlementCheck,
} from './app-policy';
export {
  AppPolicyError,
  DependentCompatibilityError,
  getCategoryCapabilities,
  getEffectiveCategory,
  type DependentCompatibilityIssue,
  type PermissionDelta,
  type UpdateImpactAssessment,
};
import { HostBridge } from './bridge/host-bridge';
import { InteropService } from './interop';
import {
  isSdkCompatible,
  validateAppManifest,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from './manifest';
import { MarketplaceService, type MarketplaceListing, type MarketplacePricing } from './marketplace';
import { PermissionService, type PermissionDecision } from './permissions';
import { DEFAULT_DEVELOPER_PLUGINS, PluginRegistryService } from './plugins';
import { exportWorkspaceSnapshot, importWorkspaceSnapshot } from './snapshot';
import { isBuiltinRebirthStoreTool } from './store-catalog';
import { SYSTEM_APP_MANIFESTS } from './system-manifests';

const SESSION_STORAGE_KEY = 'toolbox.v2.window_session';
const ACTIVITY_LOG_KEY = 'toolbox.v2.app_activity_log';
const MAX_ACTIVITY_ENTRIES = 100;

export type AppLifecycleState =
  | 'available'
  | 'installed'
  | 'launching'
  | 'running'
  | 'suspended'
  | 'crashed'
  | 'updating'
  | 'uninstalling'
  | 'disabled'
  | 'unavailable';

export interface AppActivityEntry {
  id: string;
  appId: string;
  appName: string;
  event: 'opened' | 'closed' | 'installed' | 'uninstalled' | 'enabled' | 'disabled';
  timestamp: number;
}

export interface RegisteredCapabilityRecord {
  id: string;
  name: string;
  description: string;
  appId: string;
  appName: string;
  version: string;
  inputTypes?: string[];
  outputTypes?: string[];
  requiredPermissions?: AppPermission[];
}

export interface DependentAppSummary {
  appId: string;
  appName: string;
  version: string;
  requiredVersion: string;
}

export interface UninstallImpact {
  canUninstallWithoutForce: boolean;
  dependents: DependentAppSummary[];
}

export class DependentAppsError extends Error {
  readonly appId: string;
  readonly dependents: DependentAppSummary[];

  constructor(appId: string, appName: string, dependents: DependentAppSummary[]) {
    const list = dependents
      .map((d) => `${d.appName} (${d.appId}, requires ${d.requiredVersion})`)
      .join(', ');
    super(
      `Cannot uninstall "${appName}" because other installed applications depend on it: ${list}. Force removal explicitly to proceed (dependent applications will become unusable).`,
    );
    this.name = 'DependentAppsError';
    this.appId = appId;
    this.dependents = dependents;
  }
}

export interface RegisteredCommandRecord {
  id: string;
  label: string;
  description?: string;
  appId: string;
  appName: string;
  intentAction?: string;
  shortcut?: string;
}

function loadActivityLog(): AppActivityEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACTIVITY_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppActivityEntry[]).slice(0, MAX_ACTIVITY_ENTRIES) : [];
  } catch {
    return [];
  }
}

function saveActivityLog(entries: AppActivityEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACTIVITY_LOG_KEY, JSON.stringify(entries.slice(0, MAX_ACTIVITY_ENTRIES)));
  } catch {
    /* ignore quota errors */
  }
}

interface PersistedWindowEntry {
  appId: string;
  workspaceId: string;
  bounds: WindowBounds;
  restoreBounds: WindowBounds;
  state: WindowDisplayState;
  alwaysOnTop?: boolean;
  launchArgs?: Record<string, unknown>;
}

export interface WindowLaunchOverrides {
  workspaceId?: string;
  bounds?: WindowBounds;
  restoreBounds?: WindowBounds;
  state?: WindowDisplayState;
  alwaysOnTop?: boolean;
}

export interface AppInstance {
  instanceId: string;
  appId: string;
  windowId: string;
  manifest: AppManifest;
  source?: AppSourceBundle;
  bridge: HostBridge;
  status: ProcessRuntimeStatus;
  launchArgs?: Record<string, unknown>;
  errorMessage?: string;
}

export class AppRuntime {
  readonly registry = new AppRegistry();
  readonly permissions = new PermissionService();
  readonly marketplace = new MarketplaceService();
  readonly plugins = new PluginRegistryService(DEFAULT_DEVELOPER_PLUGINS);
  readonly interop: InteropService;
  readonly instancesStore: Store<Record<string, AppInstance>> = createStore({});
  readonly recentAppIdsStore: Store<string[]> = createStore<string[]>([]);
  readonly activityLogStore: Store<AppActivityEntry[]> = createStore<AppActivityEntry[]>(loadActivityLog());

  private nextInstanceNum = 1;
  private sessionTrackingEnabled = false;
  private sessionUnsub: (() => void) | null = null;
  private sessionTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionUnloadCleanup: (() => void) | null = null;
  private readonly hostEventListeners = new Map<
    string,
    Set<(event: 'suspend' | 'resume' | 'before-close') => void>
  >();
  private readonly beforeCloseAckWaiters = new Map<string, () => void>();
  private readonly transientStates = new Map<string, 'launching' | 'updating' | 'uninstalling'>();
  private readonly appLocks = new Map<string, Promise<void>>();

  constructor(readonly kernel: ToolboxKernel) {
    this.interop = new InteropService(this.registry, async (appId, args) => {
      const launched = await this.launchApp(appId, args);
      return { instanceId: launched.instanceId };
    });
    // Wire authoritative installed-package storage accounting into kernel StorageHealthService
    this.kernel.storageHealth.setPackageBytesProvider(() =>
      this.registry.getInstalledPackagesByteSize(),
    );
    // Ensure uninstalled or disabled applications cannot push new notifications
    this.kernel.notifications.setAppValidator((appId) => {
      if (appId === 'system' || appId === 'com.toolbox.shell') return true;
      const rec = this.registry.get(appId);
      return Boolean(rec && rec.enabled);
    });
    // Ensure closing a window directly via WindowManager tears down its AppInstance cleanly
    this.kernel.bus.on('window:closed', ({ windowId }) => {
      const orphan = Object.values(this.instancesStore.getState()).find(
        (inst) => inst.windowId === windowId && inst.status !== 'closing',
      );
      if (orphan) {
        void this.closeInstance(orphan.instanceId);
      }
    });
    // Revoke active Developer Studio and foreign-owned Private app instances immediately if entitlements/account change
    this.kernel.entitlements.store.subscribe(() => {
      const policyCtx = this.getPolicyEntitlements();
      for (const inst of Object.values(this.instancesStore.getState())) {
        if (inst.appId === 'com.toolbox.studio' && !policyCtx.canStudioLocal) {
          void this.closeInstance(inst.instanceId);
          continue;
        }
        const rec = this.registry.get(inst.appId);
        if (rec) {
          try {
            evaluatePrivateAccessPolicy(rec, policyCtx);
          } catch {
            void this.closeInstance(inst.instanceId);
          }
        }
      }
    });
  }

  private getPolicyEntitlements(): PolicyEntitlementCheck {
    const snap = this.kernel.entitlements.store.getState();
    return {
      canStudioLocal: this.kernel.entitlements.can('dev.studio.local'),
      canPublish: this.kernel.entitlements.can('dev.publish'),
      isAdmin: this.kernel.entitlements.getAccountRole() === 'admin',
      accountId: snap.user.accountId,
      developerId: snap.developer.registered ? snap.developer.developerId : null,
      developerVerified: snap.developer.registered && snap.developer.verified,
    };
  }

  private async withAppLock<T>(appId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.appLocks.get(appId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.appLocks.set(appId, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.appLocks.get(appId) === chained) {
        this.appLocks.delete(appId);
      }
    }
  }

  private recordActivity(
    appId: string,
    appName: string,
    event: AppActivityEntry['event'],
  ): void {
    const entry: AppActivityEntry = {
      id: `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      appId,
      appName,
      event,
      timestamp: Date.now(),
    };
    const next = [entry, ...this.activityLogStore.getState()].slice(0, MAX_ACTIVITY_ENTRIES);
    this.activityLogStore.setState(next);
    saveActivityLog(next);
  }

  getAppState(appId: string): AppLifecycleState {
    if (appId === 'com.toolbox.studio' && !this.kernel.entitlements.can('dev.studio.local')) {
      return 'unavailable';
    }
    const transient = this.transientStates.get(appId);
    if (transient) return transient;

    const activeInstances = Object.values(this.instancesStore.getState()).filter(
      (inst) => inst.appId === appId && inst.status !== 'closing',
    );
    if (activeInstances.some((inst) => inst.status === 'running')) return 'running';
    if (activeInstances.some((inst) => inst.status === 'suspended')) return 'suspended';
    if (activeInstances.some((inst) => inst.status === 'crashed')) return 'crashed';

    const rec = this.registry.get(appId);
    if (rec) {
      if (!rec.enabled) return 'disabled';
      if (!isSdkCompatible(rec.manifest.runtime.minSdkVersion)) return 'unavailable';
      return 'installed';
    }
    if (this.marketplace.get(appId)) {
      return 'available';
    }
    return 'unavailable';
  }

  getAvailableUpdates(): AppUpdateInfo[] {
    return this.registry.getAvailableUpdates(this.marketplace.list());
  }

  checkAppDependencies(manifest: AppManifest): DependencyCheckResult {
    return this.registry.checkDependencies(manifest);
  }

  getAppDependents(appId: string): InstalledAppRecord[] {
    return this.registry.getDependents(appId);
  }

  getUninstallImpact(appId: string): UninstallImpact {
    const dependents: DependentAppSummary[] = this.registry.getDependents(appId).map((rec) => ({
      appId: rec.manifest.id,
      appName: rec.manifest.name,
      version: rec.manifest.version,
      requiredVersion: rec.manifest.dependencies?.[appId] || '*',
    }));
    return {
      canUninstallWithoutForce: dependents.length === 0,
      dependents,
    };
  }

  publishStoreListing(
    manifest: AppManifest,
    source: AppSourceBundle,
    meta: {
      changelog: string;
      pricing: MarketplacePricing;
      allowSameVersionDraft?: boolean;
      clearDeprecation?: boolean;
    },
  ): MarketplaceListing {
    const entSnap = this.kernel.entitlements.store.getState();
    if (!this.kernel.entitlements.can('dev.publish') || entSnap.source !== 'server') {
      throw new AppPolicyError(
        'ENTITLEMENT_REQUIRED',
        'Access denied: publishing to the Toolbox Store requires an authorized developer account (server-verified).',
        { appId: manifest.id },
      );
    }
    if (manifest.class === 'system' || manifest.class === 'private') {
      throw new AppPolicyError(
        'INVALID_CATEGORY_TRANSITION',
        `${manifest.class === 'system' ? 'System' : 'Private'} applications cannot be published to the public Toolbox Store.`,
        { appId: manifest.id },
      );
    }
    const policyCtx = this.getPolicyEntitlements();
    const existingListing = this.marketplace.get(manifest.id);
    if (!policyCtx.isAdmin) {
      if (!policyCtx.developerId || manifest.developer.id !== policyCtx.developerId) {
        throw new AppPolicyError(
          'UNVERIFIED_PUBLISHER_OWNERSHIP',
          `Manifest publisher "${manifest.developer.id}" does not match authenticated developer identity "${policyCtx.developerId || 'none'}".`,
          {
            appId: manifest.id,
            existingPublisherId: policyCtx.developerId || undefined,
            incomingPublisherId: manifest.developer.id,
          },
        );
      }
      if (existingListing && existingListing.manifest.developer.id !== policyCtx.developerId) {
        throw new AppPolicyError(
          'OWNERSHIP_MISMATCH',
          `Store listing "${manifest.id}" is owned by publisher "${existingListing.manifest.developer.id}".`,
          {
            appId: manifest.id,
            existingPublisherId: existingListing.manifest.developer.id,
            incomingPublisherId: policyCtx.developerId,
          },
        );
      }
    }
    return this.marketplace.publishListing(manifest, source, meta);
  }

  deprecateStoreListing(
    appId: string,
    opts: { reason: string; replacementAppId?: string },
  ): MarketplaceListing {
    const entSnap = this.kernel.entitlements.store.getState();
    if (!this.kernel.entitlements.can('dev.publish') || entSnap.source !== 'server') {
      throw new AppPolicyError(
        'ENTITLEMENT_REQUIRED',
        'Access denied: deprecating Store listings requires an authorized developer account (server-verified).',
        { appId },
      );
    }
    const policyCtx = this.getPolicyEntitlements();
    const existingListing = this.marketplace.get(appId);
    if (
      existingListing &&
      !policyCtx.isAdmin &&
      (!policyCtx.developerId || existingListing.manifest.developer.id !== policyCtx.developerId)
    ) {
      throw new AppPolicyError(
        'OWNERSHIP_MISMATCH',
        `Cannot deprecate "${appId}": owned by publisher "${existingListing.manifest.developer.id}".`,
        {
          appId,
          existingPublisherId: existingListing.manifest.developer.id,
          incomingPublisherId: policyCtx.developerId || undefined,
        },
      );
    }
    return this.marketplace.deprecateListing(appId, {
      reason: opts.reason,
      replacementAppId: opts.replacementAppId,
      deprecatedBy: policyCtx.developerId || 'admin',
    });
  }

  assessUpdateImpact(
    appId: string,
    manifest: AppManifest,
    opts: AppInstallOptions = {},
  ): UpdateImpactAssessment {
    return this.registry.assessUpdateImpact(appId, manifest, {
      ...opts,
      entitlements: opts.entitlements ?? this.getPolicyEntitlements(),
    });
  }

  assessRollbackImpact(appId: string, versionOrSnapshotId: string): UpdateImpactAssessment {
    return this.registry.assessRollbackImpact(appId, versionOrSnapshotId, {
      entitlements: this.getPolicyEntitlements(),
    });
  }

  unpublishStoreListing(appId: string): boolean {
    const entSnap = this.kernel.entitlements.store.getState();
    if (!this.kernel.entitlements.can('dev.publish') || entSnap.source !== 'server') {
      throw new AppPolicyError(
        'ENTITLEMENT_REQUIRED',
        'Access denied: managing Store listings requires an authorized developer account (server-verified).',
        { appId },
      );
    }
    const policyCtx = this.getPolicyEntitlements();
    const existingListing = this.marketplace.get(appId);
    if (
      existingListing &&
      !policyCtx.isAdmin &&
      (!policyCtx.developerId || existingListing.manifest.developer.id !== policyCtx.developerId)
    ) {
      throw new AppPolicyError(
        'OWNERSHIP_MISMATCH',
        `Cannot unpublish "${appId}": owned by publisher "${existingListing.manifest.developer.id}".`,
        {
          appId,
          existingPublisherId: existingListing.manifest.developer.id,
          incomingPublisherId: policyCtx.developerId || undefined,
        },
      );
    }
    return this.marketplace.unpublishListing(appId);
  }

  getInstalledCapabilities(): RegisteredCapabilityRecord[] {
    const out: RegisteredCapabilityRecord[] = [];
    const seen = new Set<string>();
    for (const rec of this.registry.list({ includeDisabled: false })) {
      for (const cap of rec.manifest.capabilities || []) {
        const key = `${rec.manifest.id}:${cap.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: cap.id,
          name: cap.name,
          description: cap.description,
          appId: rec.manifest.id,
          appName: rec.manifest.name,
          version: rec.manifest.version,
          inputTypes: cap.inputTypes,
          outputTypes: cap.outputTypes,
          requiredPermissions: cap.requiredPermissions,
        });
      }
    }
    return out;
  }

  findAppsByCapability(query: string): InstalledAppRecord[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return this.registry.list({ includeDisabled: false }).filter((rec) => {
      const caps = rec.manifest.capabilities || [];
      return caps.some((c) =>
        `${c.id} ${c.name} ${c.description} ${(c.inputTypes || []).join(' ')} ${(c.outputTypes || []).join(' ')}`
          .toLowerCase()
          .includes(q),
      );
    });
  }

  getRegisteredCommands(): RegisteredCommandRecord[] {
    const out: RegisteredCommandRecord[] = [];
    for (const rec of this.registry.list({ includeDisabled: false })) {
      for (const cmd of rec.manifest.commands || []) {
        out.push({
          id: `${rec.manifest.id}:${cmd.id}`,
          label: cmd.label,
          description: cmd.description,
          appId: rec.manifest.id,
          appName: rec.manifest.name,
          intentAction: cmd.intentAction,
          shortcut: cmd.shortcut,
        });
      }
    }
    return out;
  }

  async boot(opts: { restoreSession?: boolean } = {}): Promise<void> {
    await this.registry.boot(SYSTEM_APP_MANIFESTS);
    await this.marketplace.boot();
    await this.plugins.boot();

    this.sessionTrackingEnabled = false;
    if (opts.restoreSession && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const workspaces = this.kernel.workspaces.store.getState().workspaces;
            const fallbackWs = this.kernel.workspaces.getActiveWorkspace().id;
            for (const entry of parsed) {
              if (!entry || typeof entry !== 'object') continue;
              const rec = entry as Partial<PersistedWindowEntry>;
              if (typeof rec.appId !== 'string') continue;
              if (
                rec.appId === 'com.toolbox.studio' &&
                !this.kernel.entitlements.can('dev.studio.local')
              ) {
                continue;
              }
              const app = this.registry.get(rec.appId);
              if (!app || !app.enabled || !isSdkCompatible(app.manifest.runtime.minSdkVersion)) {
                continue;
              }
              const workspaceId =
                typeof rec.workspaceId === 'string' && workspaces.some((w) => w.id === rec.workspaceId)
                  ? rec.workspaceId
                  : fallbackWs;
              try {
                await this.launchApp(
                  rec.appId,
                  rec.launchArgs && typeof rec.launchArgs === 'object' ? rec.launchArgs : undefined,
                  {
                    workspaceId,
                    bounds: rec.bounds,
                    restoreBounds: rec.restoreBounds,
                    state:
                      rec.state === 'minimized' ||
                      rec.state === 'maximized' ||
                      rec.state === 'fullscreen'
                        ? rec.state
                        : 'normal',
                    alwaysOnTop: Boolean(rec.alwaysOnTop),
                  },
                );
              } catch {
                /* skip individual unrecoverable session window without aborting others */
              }
            }
          }
        }
      } catch {
        /* ignore corrupted window session */
      }
    }

    this.sessionTrackingEnabled = true;
    if (!this.sessionUnsub) {
      this.sessionUnsub = this.kernel.windows.store.subscribe(() => {
        this.scheduleSessionPersist();
      });
    }
    if (!this.sessionUnloadCleanup && typeof window !== 'undefined') {
      const flushOnUnload = () => {
        this.flushWindowSession();
      };
      window.addEventListener('pagehide', flushOnUnload);
      window.addEventListener('beforeunload', flushOnUnload);
      this.sessionUnloadCleanup = () => {
        window.removeEventListener('pagehide', flushOnUnload);
        window.removeEventListener('beforeunload', flushOnUnload);
      };
    }
  }

  flushWindowSession(): void {
    if (this.sessionTimer) {
      clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
    }
    this.persistSessionNow();
  }

  private scheduleSessionPersist(): void {
    if (!this.sessionTrackingEnabled || typeof localStorage === 'undefined') return;
    if (this.sessionTimer) clearTimeout(this.sessionTimer);
    this.sessionTimer = setTimeout(() => {
      this.sessionTimer = null;
      this.persistSessionNow();
    }, 100);
  }

  private persistSessionNow(): void {
    if (!this.sessionTrackingEnabled || typeof localStorage === 'undefined') return;
    try {
      const winState = this.kernel.windows.store.getState();
      const instances = this.instancesStore.getState();
      const entries: PersistedWindowEntry[] = [];
      for (const winId of winState.zOrder) {
        const win = winState.windows[winId];
        if (!win) continue;
        const inst = instances[win.instanceId];
        if (!inst || inst.status === 'closing') continue;
        let safeArgs: Record<string, unknown> | undefined;
        if (inst.launchArgs) {
          try {
            safeArgs = JSON.parse(JSON.stringify(inst.launchArgs)) as Record<string, unknown>;
          } catch {
            safeArgs = undefined;
          }
        }
        entries.push({
          appId: win.appId,
          workspaceId: win.workspaceId,
          bounds: win.bounds,
          restoreBounds: win.restoreBounds,
          state: win.state,
          alwaysOnTop: win.alwaysOnTop,
          launchArgs: safeArgs,
        });
      }
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      /* ignore session persistence errors */
    }
  }

  resetWindowSession(): void {
    if (this.sessionTimer) {
      clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
  }

  async closeAllWindows(): Promise<void> {
    const instances = Object.values(this.instancesStore.getState());
    for (const inst of instances) {
      await this.closeInstance(inst.instanceId);
    }
    const remainingWins = Object.keys(this.kernel.windows.store.getState().windows);
    for (const winId of remainingWins) {
      this.kernel.windows.closeWindow(winId);
    }
    this.persistSessionNow();
  }

  createPreviewBridge(
    rawManifest: AppManifest,
    opts?: {
      source?: AppSourceBundle;
      onWindowMeta?: (meta: { title?: string; badge?: string; attention?: boolean }) => void;
    },
  ): { bridge: HostBridge; dispose: () => void } {
    const validated = validateAppManifest(rawManifest, { allowSystem: false });
    const previewManifest: AppManifest = {
      ...validated,
      id: `preview.${validated.id}`.slice(0, 64),
    };
    const previewId = `preview-${this.nextInstanceNum++}-${Date.now().toString(36)}`;
    let disposed = false;

    const bridge = new HostBridge({
      kernel: this.kernel,
      permissions: this.permissions,
      interop: this.interop,
      manifest: previewManifest,
      instanceId: previewId,
      windowId: previewId,
      workerSource: opts?.source?.workerJs,
      onWindowMeta: opts?.onWindowMeta,
      getStatus: () => (disposed ? 'closing' : 'running'),
      onSetStatus: () => {},
      onCloseSelf: async () => {
        disposed = true;
      },
      onDispatchIntent: (action, payload, targetAppId) =>
        this.interop.dispatch(action, payload, targetAppId),
      systemAccess: undefined,
    });

    return {
      bridge,
      dispose: () => {
        disposed = true;
        bridge.dispose();
        this.interop.unregisterInstance(previewId);
        this.kernel.menus.clearMenus(previewId);
      },
    };
  }

  acknowledgeBeforeClose(instanceId: string): void {
    const resolve = this.beforeCloseAckWaiters.get(instanceId);
    if (resolve) {
      this.beforeCloseAckWaiters.delete(instanceId);
      resolve();
    }
  }

  onHostLifecycleEvent(
    instanceId: string,
    listener: (event: 'suspend' | 'resume' | 'before-close') => void,
  ): () => void {
    let set = this.hostEventListeners.get(instanceId);
    if (!set) {
      set = new Set();
      this.hostEventListeners.set(instanceId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.hostEventListeners.delete(instanceId);
    };
  }

  private emitHostLifecycleEvent(
    instanceId: string,
    event: 'suspend' | 'resume' | 'before-close',
  ): void {
    const set = this.hostEventListeners.get(instanceId);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(event);
      } catch {
        /* ignore host listener error */
      }
    }
  }

  private buildSystemAccess(manifest: AppManifest): SystemCapabilityAccess | undefined {
    const isVerifiedNativeStoreTool = isBuiltinRebirthStoreTool(manifest);

    if (isVerifiedNativeStoreTool) {
      return {
        launchApp: (id, args) =>
          this.launchApp(id, args).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId })),
        openFile: (path, pref) =>
          this.openFile(path, pref).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId })),
      };
    }

    if (manifest.class !== 'system') return undefined;
    const access: SystemCapabilityAccess = {};
    const perms = new Set(manifest.permissions);

    if (
      manifest.id === 'com.toolbox.files' ||
      manifest.id === 'com.toolbox.terminal' ||
      perms.has('system:settings') ||
      perms.has('system:processes')
    ) {
      access.vfsRoot = this.kernel.vfs;
    }

    if (manifest.id === 'com.toolbox.files') {
      access.auth = this.kernel.auth;
    }

    if (perms.has('fs:read') || perms.has('system:settings') || perms.has('system:processes')) {
      access.onVfsChange = (cb) => this.kernel.bus.on('vfs:change', () => cb());
    }

    if (perms.has('system:settings')) {
      access.settings = this.kernel.settings;
      access.workspaces = this.kernel.workspaces;
      access.windows = this.kernel.windows;
      access.auth = this.kernel.auth;
      access.entitlements = this.kernel.entitlements;
      access.permissions = this.permissions;
      access.storageHealth = this.kernel.storageHealth;
      access.exportWorkspaceSnapshot = () => exportWorkspaceSnapshot(this.kernel, this);
      access.importWorkspaceSnapshot = (raw) => importWorkspaceSnapshot(raw, this.kernel, this);
      access.resetWindowSession = () => this.resetWindowSession();
      access.closeAllWindows = () => this.closeAllWindows();
      access.launchApp = (id, args) =>
        this.launchApp(id, args).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
    }

    if (perms.has('system:apps') || perms.has('system:processes') || perms.has('system:settings')) {
      access.isolatedStorage = this.kernel.isolatedStorage;
    }

    if (perms.has('system:processes')) {
      access.perf = this.kernel.perf;
      access.storageHealth = this.kernel.storageHealth;
    }

    if (perms.has('system:apps')) {
      access.registry = this.registry;
      access.interop = this.interop;
      access.permissions = this.permissions;
      access.entitlements = this.kernel.entitlements;
      access.marketplace = this.marketplace;
      access.plugins = this.plugins;
      access.settings = this.kernel.settings;
      access.getAppState = (id) => this.getAppState(id);
      access.getAvailableUpdates = () => this.getAvailableUpdates();
      access.publishStoreListing = (m, s, meta) => this.publishStoreListing(m, s, meta);
      access.deprecateStoreListing = (id, opts) => this.deprecateStoreListing(id, opts);
      access.unpublishStoreListing = (id) => this.unpublishStoreListing(id);
      access.getInstalledCapabilities = () => this.getInstalledCapabilities();
      access.getRegisteredCommands = () => this.getRegisteredCommands();
      access.setDefaultAppForExtension = (ext, id) => this.interop.setDefaultAppForExtension(ext, id);
      access.createPreviewBridge = (m, opts) => this.createPreviewBridge(m, opts);
      access.installPackage = (m, s, opts) => this.installPackage(m, s, opts);
      access.assessUpdateImpact = (id, m, opts) => this.assessUpdateImpact(id, m, opts);
      access.assessRollbackImpact = (id, v) => this.assessRollbackImpact(id, v);
      access.updatePackage = (id, m, s, opts) => this.updatePackage(id, m, s, opts);
      access.rollbackPackage = (id, v, opts) => this.rollbackPackage(id, v, opts);
      access.setAppEnabled = (id, en) => (en ? this.enableApp(id) : this.disableApp(id));
      access.getUninstallImpact = (id) => this.getUninstallImpact(id);
      access.uninstallApp = (id, opts) => this.uninstallApp(id, opts);
      access.launchApp = (id, args) =>
        this.launchApp(id, args).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
      access.openFile = (path, pref) =>
        this.openFile(path, pref).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
      access.setPermissionGrant = (id, perm: AppPermission, dec: PermissionDecision) =>
        this.permissions.setGrant(id, perm, dec);
    }

    if (
      manifest.id === 'com.toolbox.terminal' ||
      manifest.id === 'com.toolbox.code' ||
      manifest.id === 'com.toolbox.studio' ||
      manifest.id === 'com.toolbox.files' ||
      manifest.id === 'com.toolbox.monitor' ||
      manifest.id === 'com.toolbox.settings' ||
      manifest.id === 'com.toolbox.assistant' ||
      manifest.id === 'com.toolbox.environments'
    ) {
      access.execution = this.kernel.execution;
    }

    if (manifest.id === 'com.toolbox.environments') {
      access.auth = this.kernel.auth;
    }

    if (manifest.id === 'com.toolbox.assistant') {
      access.auth = this.kernel.auth;
      access.workspaces = this.kernel.workspaces;
      access.settings = this.kernel.settings;
      access.plugins = this.plugins;
    }

    if (perms.has('system:processes')) {
      access.windows = this.kernel.windows;
      access.processes = {
        list: () => this.kernel.processes.list(),
        subscribe: (cb) => this.kernel.processes.store.subscribe(cb),
        terminate: (instId) => {
          void this.closeInstance(instId);
        },
        suspend: (instId) => this.suspendInstance(instId),
        resume: (instId) => this.resumeInstance(instId),
        logsOf: (instId): RuntimeLogRecord[] =>
          this.instancesStore.getState()[instId]?.bridge.logsStore.getState() || [],
      };
    }

    if (!access.launchApp && perms.has('intents:send')) {
      access.launchApp = (id, args) =>
        this.launchApp(id, args).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
      access.openFile = (path, pref) =>
        this.openFile(path, pref).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
    }

    if (perms.has('intents:send') || perms.has('system:apps')) {
      access.interop = this.interop;
      access.setDefaultAppForExtension = (ext, id) => this.interop.setDefaultAppForExtension(ext, id);
      access.getAppsForFile = (filePath: string) => {
        const matched = this.interop.getAppsForFile(filePath);
        const map = new Map<string, { id: string; name: string; icon: AppManifest['icon'] }>();
        for (const rec of matched) {
          map.set(rec.manifest.id, {
            id: rec.manifest.id,
            name: rec.manifest.name,
            icon: rec.manifest.icon,
          });
        }
        for (const fallbackId of ['com.toolbox.code', 'com.toolbox.text']) {
          const fb = this.registry.get(fallbackId);
          if (fb && fb.enabled && !map.has(fb.manifest.id)) {
            map.set(fb.manifest.id, {
              id: fb.manifest.id,
              name: fb.manifest.name,
              icon: fb.manifest.icon,
            });
          }
        }
        return [...map.values()];
      };
    }

    return access;
  }

  async launchApp(
    appId: string,
    launchArgs?: Record<string, unknown>,
    windowOverrides?: WindowLaunchOverrides,
  ): Promise<AppInstance> {
    const transient = this.transientStates.get(appId);
    if (transient === 'updating' || transient === 'uninstalling') {
      throw new Error(
        `Application "${appId}" is currently ${transient}. Please wait until the operation finishes.`,
      );
    }
    const rec = this.registry.get(appId);
    if (!rec) {
      throw new Error(`Application "${appId}" is not installed.`);
    }
    if (!rec.enabled) {
      throw new Error(`Application "${rec.manifest.name}" is disabled.`);
    }
    if (!isSdkCompatible(rec.manifest.runtime.minSdkVersion)) {
      throw new Error(
        `Application "${rec.manifest.name}" requires Toolbox SDK v${rec.manifest.runtime.minSdkVersion}, which is incompatible with this runtime.`,
      );
    }
    if (appId === 'com.toolbox.studio' && !this.kernel.entitlements.can('dev.studio.local')) {
      throw new Error('Access denied: Developer Studio requires an authorized developer account.');
    }
    evaluatePrivateAccessPolicy(rec, this.getPolicyEntitlements());

    const activeWsId =
      windowOverrides?.workspaceId || this.kernel.workspaces.store.getState().activeWorkspaceId;
    if (rec.manifest.window.singleton) {
      const existing = Object.values(this.instancesStore.getState()).find((inst) => {
        const win = this.kernel.windows.store.getState().windows[inst.windowId];
        return inst.appId === appId && win?.workspaceId === activeWsId;
      });
      if (existing) {
        if (launchArgs) {
          existing.launchArgs = launchArgs;
          existing.bridge.setLaunchArgs(launchArgs);
          this.instancesStore.setState((prev) => ({
            ...prev,
            [existing.instanceId]: { ...existing, launchArgs },
          }));
        }
        this.kernel.windows.focusWindow(existing.windowId);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('toolbox:app-relaunch', {
              detail: {
                appId,
                instanceId: existing.instanceId,
                launchArgs,
              },
            }),
          );
        }
        return existing;
      }
    }

    const instanceId = `inst-${this.nextInstanceNum++}-${Date.now().toString(36)}`;
    const win = this.kernel.windows.openWindow({
      appId: rec.manifest.id,
      instanceId,
      title: rec.manifest.name,
      workspaceId: activeWsId,
      width: rec.manifest.window.defaultWidth,
      height: rec.manifest.window.defaultHeight,
      minWidth: rec.manifest.window.minWidth,
      minHeight: rec.manifest.window.minHeight,
      resizable: rec.manifest.window.resizable,
      maximizable: rec.manifest.window.maximizable,
      bounds: windowOverrides?.bounds,
      restoreBounds: windowOverrides?.restoreBounds,
      state: windowOverrides?.state,
      alwaysOnTop: windowOverrides?.alwaysOnTop,
    });

    this.kernel.processes.register({
      instanceId,
      appId: rec.manifest.id,
      appName: rec.manifest.name,
      appClass: getEffectiveCategory(rec),
      runtimeMode: rec.manifest.runtime.mode,
      windowId: win.id,
      status: 'running',
    });

    const getStatus = (): ProcessRuntimeStatus =>
      this.instancesStore.getState()[instanceId]?.status || 'running';

    const bridge = new HostBridge({
      kernel: this.kernel,
      permissions: this.permissions,
      interop: this.interop,
      manifest: rec.manifest,
      instanceId,
      windowId: win.id,
      launchArgs,
      workerSource: rec.source?.workerJs,
      getStatus,
      onSetStatus: (status, err) => this.setInstanceStatus(instanceId, status, err),
      onCloseSelf: () => this.closeInstance(instanceId),
      onDispatchIntent: (action, payload, targetAppId) =>
        this.interop.dispatch(action, payload, targetAppId),
      systemAccess: this.buildSystemAccess(rec.manifest),
    });

    const instance: AppInstance = {
      instanceId,
      appId: rec.manifest.id,
      windowId: win.id,
      manifest: rec.manifest,
      source: rec.source,
      bridge,
      status: 'running',
      launchArgs,
    };

    this.instancesStore.setState((prev) => ({ ...prev, [instanceId]: instance }));
    this.recentAppIdsStore.setState((prev) =>
      [appId, ...prev.filter((id) => id !== appId)].slice(0, 6),
    );
    this.recordActivity(rec.manifest.id, rec.manifest.name, 'opened');
    return instance;
  }

  async openFile(filePath: string, preferredAppId?: string): Promise<AppInstance> {
    let statMimeType: string | undefined;
    try {
      const stat = await this.kernel.vfs.stat(filePath);
      if (stat.kind === 'directory') {
        return this.launchApp('com.toolbox.files', { path: filePath });
      }
      statMimeType = stat.mimeType;
    } catch {
      /* proceed to extension routing */
    }

    if (preferredAppId) {
      const preferred = this.registry.get(preferredAppId);
      if (preferred && preferred.enabled) {
        return this.launchApp(preferredAppId, { filePath });
      }
    }
    const candidates = this.interop.getAppsForFile(filePath, statMimeType);
    const chosen = candidates[0]?.manifest.id || 'com.toolbox.text';
    return this.launchApp(chosen, { filePath });
  }

  private setInstanceStatus(
    instanceId: string,
    status: ProcessRuntimeStatus,
    errorMessage?: string,
  ): void {
    this.instancesStore.setState((prev) => {
      const existing = prev[instanceId];
      if (!existing) return prev;
      return {
        ...prev,
        [instanceId]: { ...existing, status, errorMessage },
      };
    });
    this.kernel.processes.setStatus(instanceId, status, errorMessage);
  }

  suspendInstance(instanceId: string): void {
    const inst = this.instancesStore.getState()[instanceId];
    if (!inst || inst.status === 'suspended' || inst.status === 'closing') return;
    this.setInstanceStatus(instanceId, 'suspended');
    inst.bridge.triggerLifecycle('suspend');
    this.emitHostLifecycleEvent(instanceId, 'suspend');
  }

  resumeInstance(instanceId: string): void {
    const inst = this.instancesStore.getState()[instanceId];
    if (!inst || inst.status !== 'suspended') return;
    this.setInstanceStatus(instanceId, 'running');
    inst.bridge.triggerLifecycle('resume');
    this.emitHostLifecycleEvent(instanceId, 'resume');
  }

  crashInstance(instanceId: string, err: unknown): void {
    const inst = this.instancesStore.getState()[instanceId];
    if (!inst || inst.status === 'closing') return;
    const message = err instanceof Error ? err.message : String(err || 'Application crashed');
    inst.bridge.addLog('error', 'Application crashed', message);
    this.setInstanceStatus(instanceId, 'crashed', message);
  }

  async restartInstance(instanceId: string): Promise<AppInstance | null> {
    const inst = this.instancesStore.getState()[instanceId];
    if (!inst) return null;
    const { appId, launchArgs } = inst;
    await this.closeInstance(instanceId);
    return this.launchApp(appId, launchArgs);
  }

  async closeInstance(instanceId: string): Promise<void> {
    const inst = this.instancesStore.getState()[instanceId];
    if (!inst) return;
    if (inst.status === 'closing') return;

    this.setInstanceStatus(instanceId, 'closing');
    const hasSandboxListener = (this.hostEventListeners.get(instanceId)?.size ?? 0) > 0;
    const waitSandboxAck = hasSandboxListener
      ? new Promise<void>((resolve) => {
          const timer = globalThis.setTimeout(() => {
            this.beforeCloseAckWaiters.delete(instanceId);
            resolve();
          }, 1200);
          this.beforeCloseAckWaiters.set(instanceId, () => {
            globalThis.clearTimeout(timer);
            resolve();
          });
        })
      : Promise.resolve();
    this.emitHostLifecycleEvent(instanceId, 'before-close');
    await Promise.all([inst.bridge.runBeforeClose(), waitSandboxAck]);
    inst.bridge.dispose();
    this.interop.unregisterInstance(instanceId);
    this.kernel.menus.clearMenus(instanceId);
    this.hostEventListeners.delete(instanceId);
    this.kernel.processes.unregister(instanceId);

    this.instancesStore.setState((prev) => {
      const { [instanceId]: _removed, ...rest } = prev;
      return rest;
    });
    const stillActiveForApp = Object.values(this.instancesStore.getState()).some(
      (other) => other.appId === inst.appId && other.status !== 'closing',
    );
    if (!stillActiveForApp) {
      this.permissions.cancelPendingForApp(inst.appId);
    }
    this.recordActivity(inst.appId, inst.manifest.name, 'closed');
    this.kernel.windows.closeWindow(inst.windowId);
  }

  async installPackage(
    manifest: AppManifest,
    source: AppSourceBundle,
    opts: AppInstallOptions = {},
  ): Promise<InstalledAppRecord> {
    const appId = manifest?.id || 'unknown';
    return this.withAppLock(appId, async () => {
      const taskId = this.kernel.activity.startTask({
        appId: 'com.toolbox.apps',
        appName: 'Tools Manager',
        title: `Installing ${manifest.name}`,
      });
      this.transientStates.set(appId, 'updating');
      try {
        const policyCtx = this.getPolicyEntitlements();
        const rec = await this.registry.install(manifest, source, {
          ...opts,
          entitlements: opts.entitlements ?? policyCtx,
          ownerAccountId: opts.ownerAccountId ?? policyCtx.accountId,
        });
        this.recordActivity(rec.manifest.id, rec.manifest.name, 'installed');
        this.kernel.activity.completeTask(taskId, `v${rec.manifest.version} installed`);
        return rec;
      } catch (err) {
        this.kernel.activity.failTask(
          taskId,
          err instanceof Error ? err.message : 'Installation failed',
        );
        throw err;
      } finally {
        this.transientStates.delete(appId);
      }
    });
  }

  async updatePackage(
    appId: string,
    manifest: AppManifest,
    source: AppSourceBundle,
    opts: AppInstallOptions = {},
  ): Promise<InstalledAppRecord> {
    return this.withAppLock(appId, async () => {
      const taskId = this.kernel.activity.startTask({
        appId: 'com.toolbox.apps',
        appName: 'Tools Manager',
        title: `Updating ${manifest.name}`,
      });
      this.transientStates.set(appId, 'updating');
      try {
        const policyCtx = this.getPolicyEntitlements();
        const updated = await this.registry.update(appId, manifest, source, {
          ...opts,
          entitlements: opts.entitlements ?? policyCtx,
        });
        // Prune stale permission grants that were removed in the updated manifest
        const allowedPerms = new Set(updated.manifest.permissions);
        const currentGrants = this.permissions.store.getState()[appId] || {};
        for (const perm of Object.keys(currentGrants) as AppPermission[]) {
          if (!allowedPerms.has(perm)) {
            this.permissions.revokePermission(appId, perm);
          }
        }
        for (const inst of Object.values(this.instancesStore.getState())) {
          if (inst.appId === appId) {
            await this.closeInstance(inst.instanceId);
          }
        }
        this.kernel.activity.completeTask(taskId, `Updated to v${updated.manifest.version}`);
        return updated;
      } catch (err) {
        this.kernel.activity.failTask(taskId, err instanceof Error ? err.message : 'Update failed');
        throw err;
      } finally {
        this.transientStates.delete(appId);
      }
    });
  }

  async rollbackPackage(
    appId: string,
    version: string,
    opts: { force?: boolean } = {},
  ): Promise<InstalledAppRecord> {
    return this.withAppLock(appId, async () => {
      this.transientStates.set(appId, 'updating');
      try {
        const rolled = await this.registry.rollback(appId, version, {
          force: opts.force,
          entitlements: this.getPolicyEntitlements(),
        });
        // Prune any permission grants no longer declared in the rolled-back manifest
        const allowedPerms = new Set(rolled.manifest.permissions);
        const currentGrants = this.permissions.store.getState()[appId] || {};
        for (const perm of Object.keys(currentGrants) as AppPermission[]) {
          if (!allowedPerms.has(perm)) {
            this.permissions.revokePermission(appId, perm);
          }
        }
        for (const inst of Object.values(this.instancesStore.getState())) {
          if (inst.appId === appId) {
            await this.closeInstance(inst.instanceId);
          }
        }
        return rolled;
      } finally {
        this.transientStates.delete(appId);
      }
    });
  }

  async disableApp(appId: string): Promise<void> {
    return this.withAppLock(appId, async () => {
      const rec = await this.registry.setEnabled(appId, false);
      this.permissions.cancelPendingForApp(appId);
      for (const inst of Object.values(this.instancesStore.getState())) {
        if (inst.appId === appId) {
          await this.closeInstance(inst.instanceId);
        }
      }
      this.recentAppIdsStore.setState((prev) => prev.filter((id) => id !== appId));
      this.recordActivity(appId, rec.manifest.name, 'disabled');
    });
  }

  async enableApp(appId: string): Promise<void> {
    return this.withAppLock(appId, async () => {
      const rec = await this.registry.setEnabled(appId, true);
      this.recordActivity(appId, rec.manifest.name, 'enabled');
    });
  }

  async uninstallApp(appId: string, opts: { force?: boolean } = {}): Promise<void> {
    return this.withAppLock(appId, async () => {
      const existing = this.registry.get(appId);
      if (!existing) return;
      if (existing.manifest.class === 'system') {
        throw new Error('Built-in System Applications cannot be uninstalled.');
      }

      const existingName = existing.manifest.name;
      const impact = this.getUninstallImpact(appId);
      if (!impact.canUninstallWithoutForce && !opts.force) {
        throw new DependentAppsError(appId, existingName, impact.dependents);
      }

      const taskId = this.kernel.activity.startTask({
        appId: 'com.toolbox.apps',
        appName: 'Tools Manager',
        title: `Uninstalling ${existingName}`,
      });
      this.transientStates.set(appId, 'uninstalling');
      try {
        // 1. Close all active instances cleanly before removing registry authority
        for (const inst of Object.values(this.instancesStore.getState())) {
          if (inst.appId === appId) {
            await this.closeInstance(inst.instanceId);
          }
        }
        // 2. Remove authoritative registry entry first so failed deletion never leaves a wiped zombie app
        await this.registry.uninstall(appId);
        // 3. Clean up pending prompts, permissions, running tasks, notifications, overrides, storage, and VFS
        this.permissions.cancelPendingForApp(appId);
        this.permissions.revokeAll(appId);
        this.kernel.activity.cancelTasksForApp(
          appId,
          'Cancelled because application was uninstalled',
        );
        this.kernel.notifications.handleAppUninstalled(appId);
        this.interop.pruneAppOverrides(appId);
        try {
          await this.kernel.isolatedStorage.clear(appId);
        } catch {
          /* best-effort cleanup after registry removal */
        }
        try {
          const appDir = `/apps/${appId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
          if (await this.kernel.vfs.exists(appDir)) {
            await this.kernel.vfs.delete(appDir, { recursive: true });
          }
        } catch {
          /* best-effort cleanup after registry removal */
        }
        this.recentAppIdsStore.setState((prev) => prev.filter((id) => id !== appId));
        this.recordActivity(appId, existingName, 'uninstalled');
        const detail =
          impact.dependents.length > 0
            ? `Force-removed (${impact.dependents.map((d) => d.appName).join(', ')} may be unusable)`
            : 'Removed cleanly';
        this.kernel.activity.completeTask(taskId, detail);
      } catch (err) {
        this.kernel.activity.failTask(
          taskId,
          err instanceof Error ? err.message : 'Uninstall failed',
        );
        throw err;
      } finally {
        this.transientStates.delete(appId);
      }
    });
  }
}
