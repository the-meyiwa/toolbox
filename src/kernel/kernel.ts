import { ActivityService } from './activity/activity-service';
import { AuthService } from './auth/auth-service';
import { ClipboardService } from './clipboard/clipboard-service';
import { EntitlementService } from './entitlements/entitlement-service';
import { EventBus, type KernelEvents } from './event-bus';
import { ExecutionService } from './execution/execution-service';
import { MenuRegistry } from './menu-registry/menu-registry';
import { NotificationService } from './notifications/notification-service';
import { PerformanceMonitor } from './perf/perf-monitor';
import { ProcessMonitor } from './process-monitor/process-monitor';
import { SettingsService } from './settings/settings-service';
import { IsolatedStorageService } from './storage/isolated-storage';
import { StorageHealthService } from './storage/storage-manager';
import { IndexedDbVfsDriver, MemoryVfsDriver } from './vfs/idb-driver';
import { VfsService } from './vfs/vfs-service';
import { WindowManager } from './window-manager/window-manager';
import { WorkspaceManager } from './workspace-manager/workspace-manager';

export interface ToolboxKernel {
  readonly bus: EventBus<KernelEvents>;
  readonly vfs: VfsService;
  readonly isolatedStorage: IsolatedStorageService;
  readonly storageHealth: StorageHealthService;
  readonly windows: WindowManager;
  readonly workspaces: WorkspaceManager;
  readonly notifications: NotificationService;
  readonly activity: ActivityService;
  readonly clipboard: ClipboardService;
  readonly settings: SettingsService;
  readonly auth: AuthService;
  readonly entitlements: EntitlementService;
  readonly processes: ProcessMonitor;
  readonly perf: PerformanceMonitor;
  readonly execution: ExecutionService;
  readonly menus: MenuRegistry;
  boot(): Promise<void>;
  dispose(): void;
}

export interface CreateKernelOptions {
  inMemoryVfs?: boolean;
  viewport?: { width: number; height: number };
}

export function createKernel(options: CreateKernelOptions = {}): ToolboxKernel {
  const bus = new EventBus<KernelEvents>();
  const perf = new PerformanceMonitor();
  const vfsDriver = options.inMemoryVfs ? new MemoryVfsDriver() : new IndexedDbVfsDriver();
  const vfs = new VfsService(bus, vfsDriver, undefined, perf);
  const isolatedStorage = new IsolatedStorageService();
  const storageHealth = new StorageHealthService(vfs, isolatedStorage);
  const windows = new WindowManager(bus, options.viewport);
  const workspaces = new WorkspaceManager(bus, (fromId, toId) =>
    windows.migrateWorkspaceWindows(fromId, toId),
  );
  const notifications = new NotificationService(bus);
  const activity = new ActivityService();
  const clipboard = new ClipboardService();
  const settings = new SettingsService(bus);
  const auth = new AuthService();
  const entitlements = new EntitlementService();
  const processes = new ProcessMonitor(bus);
  const execution = new ExecutionService({
    getAccessToken: () => auth.getAccessToken(),
    ensureAccessToken: (force) => auth.ensureValidAccessToken(force),
  });
  const menus = new MenuRegistry();

  let lastSyncedUserId: string | null = null;
  const syncAuthToEntitlements = () => {
    const authUser = auth.store.getState().user;
    const nextUserId = authUser?.userId ?? null;
    if (nextUserId === lastSyncedUserId) return;
    lastSyncedUserId = nextUserId;
    if (!authUser) {
      entitlements.setAuthenticatedUser(null);
      return;
    }
    const entUser = entitlements.store.getState().user;
    // Preserve server-synced developer entitlements if already hydrated for this exact user
    if (entUser.accountId === authUser.userId && entUser.authenticated) {
      return;
    }
    // Account switched: reset prior account entitlements before binding new user
    if (entUser.accountId && entUser.accountId !== authUser.userId) {
      entitlements.setAuthenticatedUser(null);
    }
    entitlements.setAuthenticatedUser(authUser.userId, { email: authUser.email });
  };

  syncAuthToEntitlements();
  const unsubAuthSync = auth.store.subscribe(syncAuthToEntitlements);

  return {
    bus,
    vfs,
    isolatedStorage,
    storageHealth,
    windows,
    workspaces,
    notifications,
    activity,
    clipboard,
    settings,
    auth,
    entitlements,
    processes,
    perf,
    execution,
    menus,
    async boot() {
      const t0 = performance.now();
      settings.boot();
      await vfs.boot();
      perf.recordBootPhase('kernel', performance.now() - t0);
    },
    dispose() {
      unsubAuthSync();
      perf.dispose();
      settings.dispose();
      vfs.dispose();
      bus.clear();
    },
  };
}
