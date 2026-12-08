import type { ToolboxKernel } from '@kernel/kernel';
import type { ProcessRuntimeStatus } from '@kernel/process-monitor/process-monitor';
import { createStore, type Store } from '@kernel/store';
import type { RuntimeLogRecord, SystemCapabilityAccess } from '@sdk/types';
import { AppRegistry } from './app-registry';
import { HostBridge } from './bridge/host-bridge';
import { InteropService } from './interop';
import {
  validateAppManifest,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from './manifest';
import { MarketplaceService } from './marketplace';
import { PermissionService, type PermissionDecision } from './permissions';
import { SYSTEM_APP_MANIFESTS } from './system-manifests';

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
  readonly interop: InteropService;
  readonly instancesStore: Store<Record<string, AppInstance>> = createStore({});
  readonly recentAppIdsStore: Store<string[]> = createStore<string[]>([]);

  private nextInstanceNum = 1;
  private readonly hostEventListeners = new Map<
    string,
    Set<(event: 'suspend' | 'resume' | 'before-close') => void>
  >();

  constructor(readonly kernel: ToolboxKernel) {
    this.interop = new InteropService(this.registry, async (appId, args) => {
      const launched = await this.launchApp(appId, args);
      return { instanceId: launched.instanceId };
    });
  }

  async boot(): Promise<void> {
    await this.registry.boot(SYSTEM_APP_MANIFESTS);
  }

  createPreviewBridge(rawManifest: AppManifest): { bridge: HostBridge; dispose: () => void } {
    const manifest = validateAppManifest(rawManifest, { allowSystem: false });
    const previewId = `preview-${this.nextInstanceNum++}-${Date.now().toString(36)}`;
    let disposed = false;

    const bridge = new HostBridge({
      kernel: this.kernel,
      permissions: this.permissions,
      interop: this.interop,
      manifest,
      instanceId: previewId,
      windowId: previewId,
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
        this.interop.unregisterInstance(previewId);
      },
    };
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

    if (perms.has('fs:read') || perms.has('system:settings') || perms.has('system:processes')) {
      access.onVfsChange = (cb) => this.kernel.bus.on('vfs:change', () => cb());
    }

    if (perms.has('system:settings')) {
      access.settings = this.kernel.settings;
      access.workspaces = this.kernel.workspaces;
      access.auth = this.kernel.auth;
      access.entitlements = this.kernel.entitlements;
      access.permissions = this.permissions;
    }

    if (perms.has('system:apps') || perms.has('system:processes') || perms.has('system:settings')) {
      access.isolatedStorage = this.kernel.isolatedStorage;
    }

    if (perms.has('system:apps')) {
      access.registry = this.registry;
      access.permissions = this.permissions;
      access.entitlements = this.kernel.entitlements;
      access.marketplace = this.marketplace;
      access.createPreviewBridge = (m) => this.createPreviewBridge(m);
      access.installPackage = (m, s) => this.installPackage(m, s);
      access.updatePackage = (id, m, s) => this.updatePackage(id, m, s);
      access.rollbackPackage = (id, v) => this.rollbackPackage(id, v);
      access.setAppEnabled = (id, en) => (en ? this.enableApp(id) : this.disableApp(id));
      access.uninstallApp = (id) => this.uninstallApp(id);
      access.launchApp = (id, args) =>
        this.launchApp(id, args).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
      access.openFile = (path, pref) =>
        this.openFile(path, pref).then((i) => ({ instanceId: i.instanceId, windowId: i.windowId }));
      access.setPermissionGrant = (id, perm: AppPermission, dec: PermissionDecision) =>
        this.permissions.setGrant(id, perm, dec);
    }

    if (perms.has('system:processes')) {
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

    return access;
  }

  async launchApp(appId: string, launchArgs?: Record<string, unknown>): Promise<AppInstance> {
    const rec = this.registry.get(appId);
    if (!rec) {
      throw new Error(`Application "${appId}" is not installed.`);
    }
    if (!rec.enabled) {
      throw new Error(`Application "${rec.manifest.name}" is disabled.`);
    }

    const activeWsId = this.kernel.workspaces.store.getState().activeWorkspaceId;
    if (rec.manifest.window.singleton) {
      const existing = Object.values(this.instancesStore.getState()).find((inst) => {
        const win = this.kernel.windows.store.getState().windows[inst.windowId];
        return inst.appId === appId && win?.workspaceId === activeWsId;
      });
      if (existing) {
        this.kernel.windows.focusWindow(existing.windowId);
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
    });

    this.kernel.processes.register({
      instanceId,
      appId: rec.manifest.id,
      appName: rec.manifest.name,
      appClass: rec.manifest.class,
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
    return instance;
  }

  async openFile(filePath: string, preferredAppId?: string): Promise<AppInstance> {
    try {
      const stat = await this.kernel.vfs.stat(filePath);
      if (stat.kind === 'directory') {
        return this.launchApp('com.toolbox.files', { path: filePath });
      }
    } catch {
      /* proceed to extension routing */
    }

    if (preferredAppId) {
      return this.launchApp(preferredAppId, { filePath });
    }
    const candidates = this.interop.getAppsForFile(filePath);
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
    this.emitHostLifecycleEvent(instanceId, 'before-close');
    await inst.bridge.runBeforeClose();
    this.interop.unregisterInstance(instanceId);
    this.hostEventListeners.delete(instanceId);
    this.kernel.processes.unregister(instanceId);

    this.instancesStore.setState((prev) => {
      const { [instanceId]: _removed, ...rest } = prev;
      return rest;
    });
    this.kernel.windows.closeWindow(inst.windowId);
  }

  async installPackage(
    manifest: AppManifest,
    source: AppSourceBundle,
  ): Promise<InstalledAppRecord> {
    return this.registry.install(manifest, source);
  }

  async updatePackage(
    appId: string,
    manifest: AppManifest,
    source: AppSourceBundle,
  ): Promise<InstalledAppRecord> {
    const updated = await this.registry.update(appId, manifest, source);
    // Restart or close any running instances of this updated app cleanly
    for (const inst of Object.values(this.instancesStore.getState())) {
      if (inst.appId === appId) {
        await this.closeInstance(inst.instanceId);
      }
    }
    return updated;
  }

  async rollbackPackage(appId: string, version: string): Promise<InstalledAppRecord> {
    const rolled = await this.registry.rollback(appId, version);
    for (const inst of Object.values(this.instancesStore.getState())) {
      if (inst.appId === appId) {
        await this.closeInstance(inst.instanceId);
      }
    }
    return rolled;
  }

  async disableApp(appId: string): Promise<void> {
    await this.registry.setEnabled(appId, false);
    for (const inst of Object.values(this.instancesStore.getState())) {
      if (inst.appId === appId) {
        await this.closeInstance(inst.instanceId);
      }
    }
  }

  async enableApp(appId: string): Promise<void> {
    await this.registry.setEnabled(appId, true);
  }

  async uninstallApp(appId: string): Promise<void> {
    for (const inst of Object.values(this.instancesStore.getState())) {
      if (inst.appId === appId) {
        await this.closeInstance(inst.instanceId);
      }
    }
    this.permissions.revokeAll(appId);
    await this.kernel.isolatedStorage.clear(appId);
    const appDir = `/apps/${appId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    if (await this.kernel.vfs.exists(appDir)) {
      await this.kernel.vfs.delete(appDir, { recursive: true });
    }
    await this.registry.uninstall(appId);
  }
}
