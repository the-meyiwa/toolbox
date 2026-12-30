import type { AuthService } from '@kernel/auth/auth-service';
import type { EntitlementService } from '@kernel/entitlements/entitlement-service';
import type { ExecutionService } from '@kernel/execution/execution-service';
import type { AppMenuItem, AppMenuSection } from '@kernel/menu-registry/menu-registry';
import type { PerformanceMonitor } from '@kernel/perf/perf-monitor';
import type { ProcessRecord } from '@kernel/process-monitor/process-monitor';
import type { SettingsService } from '@kernel/settings/settings-service';
import type { IsolatedStorageService, AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { StorageHealthService } from '@kernel/storage/storage-manager';
import type { ScopedVfs } from '@kernel/vfs/types';
import type { VfsService } from '@kernel/vfs/vfs-service';
import type { WindowBounds, WindowManager } from '@kernel/window-manager/window-manager';
import type { WorkspaceManager } from '@kernel/workspace-manager/workspace-manager';
import type {
  AppInstallOptions,
  AppRegistry,
  AppUpdateInfo,
  UpdateImpactAssessment,
} from '@runtime/app-registry';
import type { HostBridge } from '@runtime/bridge/host-bridge';
import type { AppLifecycleState } from '@runtime/lifecycle';
import {
  PLATFORM_SDK_VERSION,
  type AppIcon,
  type AppManifest,
  type AppSourceBundle,
  type InstalledAppRecord,
} from '@runtime/manifest';
import type { InteropService } from '@runtime/interop';
import type { MarketplaceListing, MarketplacePricing, MarketplaceService } from '@runtime/marketplace';
import type { PermissionDecision, PermissionService } from '@runtime/permissions';
import type { PluginRegistryService } from '@runtime/plugins';

export type { AppMenuItem, AppMenuSection };
export const SDK_VERSION = PLATFORM_SDK_VERSION;

export interface NotificationActionTarget {
  label?: string;
  appId: string;
  launchArgs?: Record<string, unknown>;
}

export interface NotificationInput {
  title: string;
  body?: string;
  level?: 'info' | 'warn' | 'error';
  priority?: 'low' | 'normal' | 'high';
  groupKey?: string;
  action?: NotificationActionTarget;
}

export interface NetFetchInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
}

export interface NetFetchResult {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text: string;
}

export interface RuntimeLogRecord {
  id: number;
  at: number;
  level: 'info' | 'warn' | 'error';
  message: string;
  detail?: string;
}

export interface SystemCapabilityAccess {
  vfsRoot?: VfsService;
  isolatedStorage?: IsolatedStorageService;
  storageHealth?: StorageHealthService;
  marketplace?: MarketplaceService;
  plugins?: PluginRegistryService;
  execution?: ExecutionService;
  onVfsChange?: (cb: () => void) => () => void;
  createPreviewBridge?: (
    rawManifest: AppManifest,
    opts?: {
      source?: AppSourceBundle;
      onWindowMeta?: (meta: { title?: string; badge?: string; attention?: boolean }) => void;
    },
  ) => { bridge: HostBridge; dispose: () => void };
  settings?: SettingsService;
  workspaces?: WorkspaceManager;
  windows?: WindowManager;
  auth?: AuthService;
  entitlements?: EntitlementService;
  registry?: AppRegistry;
  interop?: InteropService;
  permissions?: PermissionService;
  getAppState?(appId: string): AppLifecycleState;
  getAvailableUpdates?(): AppUpdateInfo[];
  publishStoreListing?(
    manifest: AppManifest,
    source: AppSourceBundle,
    meta: {
      changelog: string;
      pricing: MarketplacePricing;
      allowSameVersionDraft?: boolean;
      clearDeprecation?: boolean;
    },
  ): MarketplaceListing;
  deprecateStoreListing?(
    appId: string,
    opts: { reason: string; replacementAppId?: string },
  ): MarketplaceListing;
  unpublishStoreListing?(appId: string): boolean;
  getInstalledCapabilities?(): Array<{
    id: string;
    name: string;
    description: string;
    appId: string;
    appName: string;
    version: string;
    inputTypes?: string[];
    outputTypes?: string[];
    requiredPermissions?: AppManifest['permissions'];
  }>;
  getRegisteredCommands?(): Array<{
    id: string;
    label: string;
    description?: string;
    appId: string;
    appName: string;
    intentAction?: string;
    shortcut?: string;
  }>;
  setDefaultAppForExtension?(ext: string, appId: string): boolean;
  processes?: {
    list(): ProcessRecord[];
    subscribe(cb: () => void): () => void;
    terminate(instanceId: string): void;
    suspend(instanceId: string): void;
    resume(instanceId: string): void;
    logsOf(instanceId: string): RuntimeLogRecord[];
  };
  launchApp?(appId: string, launchArgs?: Record<string, unknown>): Promise<{ instanceId: string; windowId: string }>;
  openFile?(filePath: string, preferredAppId?: string): Promise<{ instanceId: string; windowId: string }>;
  getAppsForFile?(filePath: string): Array<{ id: string; name: string; icon: AppIcon }>;
  installPackage?(
    manifest: AppManifest,
    source: AppSourceBundle,
    opts?: AppInstallOptions,
  ): Promise<InstalledAppRecord>;
  installFromRemoteStore?(
    appId: string,
    version?: string,
    opts?: { force?: boolean; allowStoreReplacement?: boolean; signal?: AbortSignal },
  ): Promise<InstalledAppRecord>;
  updateFromRemoteStore?(
    appId: string,
    version?: string,
    opts?: { force?: boolean; signal?: AbortSignal },
  ): Promise<InstalledAppRecord>;
  submitStoreReport?(
    appId: string,
    input: { category?: string; reason: string; version?: string },
  ): Promise<{ syncedToServer: boolean; serverReportId?: string }>;
  assessUpdateImpact?(
    appId: string,
    manifest: AppManifest,
    opts?: AppInstallOptions,
  ): UpdateImpactAssessment;
  assessRollbackImpact?(appId: string, versionOrSnapshotId: string): UpdateImpactAssessment;
  updatePackage?(
    appId: string,
    manifest: AppManifest,
    source: AppSourceBundle,
    opts?: AppInstallOptions,
  ): Promise<InstalledAppRecord>;
  rollbackPackage?(
    appId: string,
    version: string,
    opts?: { force?: boolean },
  ): Promise<InstalledAppRecord>;
  setAppEnabled?(appId: string, enabled: boolean): Promise<void>;
  getUninstallImpact?(appId: string): {
    canUninstallWithoutForce: boolean;
    dependents: Array<{
      appId: string;
      appName: string;
      version: string;
      requiredVersion: string;
    }>;
  };
  uninstallApp?(appId: string, opts?: { force?: boolean }): Promise<void>;
  setPermissionGrant?(appId: string, permission: AppManifest['permissions'][number], decision: PermissionDecision): void;
  exportWorkspaceSnapshot?(): Promise<string>;
  importWorkspaceSnapshot?(rawJson: string): Promise<{ importedFiles: number; importedPackages: number }>;
  resetWindowSession?(): void;
  closeAllWindows?(): Promise<void>;
  perf?: PerformanceMonitor;
}

export interface ToolboxSDK {
  readonly sdkVersion: string;
  readonly app: {
    readonly id: string;
    readonly name: string;
    readonly version: string;
    readonly instanceId: string;
    readonly launchArgs?: Record<string, unknown>;
  };
  readonly lifecycle: {
    ready(): void;
    onSuspend(cb: () => void): () => void;
    onResume(cb: () => void): () => void;
    onBeforeClose(cb: () => void | Promise<void>): () => void;
  };
  readonly window: {
    setTitle(title: string): Promise<void>;
    setBadge(badge?: string): Promise<void>;
    requestAttention(): Promise<void>;
    close(): Promise<void>;
    getBounds(): Promise<WindowBounds | null>;
  };
  readonly menus: {
    setMenus(sections: AppMenuSection[]): Promise<void>;
    onAction(handler: (actionId: string) => void): () => void;
  };
  readonly fs: ScopedVfs;
  readonly storage: {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
    keys(): Promise<string[]>;
    clear(): Promise<void>;
    usage(): Promise<AppStorageUsage>;
  };
  readonly clipboard: {
    readText(): Promise<string>;
    writeText(text: string): Promise<void>;
  };
  readonly notifications: {
    send(input: NotificationInput): Promise<void>;
  };
  readonly theme: {
    get(): 'light' | 'dark';
    onChange(cb: (theme: 'light' | 'dark') => void): () => void;
  };
  readonly intents: {
    dispatch(action: string, payload?: unknown, targetAppId?: string): Promise<unknown>;
    onHandle(action: string, handler: (payload: unknown) => unknown | Promise<unknown>): () => void;
    listHandlers(action: string): Promise<Array<{ appId: string; appName: string }>>;
  };
  readonly net: {
    fetch(url: string, init?: NetFetchInit): Promise<NetFetchResult>;
  };
  readonly worker?: {
    run<T = unknown>(payload?: unknown, opts?: { timeoutMs?: number }): Promise<T>;
  };
  readonly dialogs?: {
    alert(message: string, title?: string): Promise<void>;
    confirm(message: string, title?: string): Promise<boolean>;
    prompt(message: string, defaultValue?: string, title?: string): Promise<string | null>;
  };
  readonly assets?: Readonly<Record<string, string>>;
  readonly log: {
    info(message: string, detail?: unknown): void;
    warn(message: string, detail?: unknown): void;
    error(message: string, detail?: unknown): void;
  };
  readonly system?: SystemCapabilityAccess;
}
