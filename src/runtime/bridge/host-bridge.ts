import type { ToolboxKernel } from '@kernel/kernel';
import type { AppMenuSection } from '@kernel/menu-registry/menu-registry';
import type { ProcessRuntimeStatus } from '@kernel/process-monitor/process-monitor';
import { createStore, type Store } from '@kernel/store';
import { SDK_VERSION, type RuntimeLogRecord, type SystemCapabilityAccess, type ToolboxSDK } from '@sdk/types';
import type { InteropService } from '../interop';
import type { AppManifest, AppPermission } from '../manifest';
import type { PermissionService } from '../permissions';
import { BridgeRpcError, type RpcErrorCode } from './protocol';

const MAX_LOGS = 200;
const MAX_RPC_PER_SECOND = 60;
const MAX_NET_RESPONSE_BYTES = 2 * 1024 * 1024;

export interface HostBridgeOptions {
  kernel: ToolboxKernel;
  permissions: PermissionService;
  interop: InteropService;
  manifest: AppManifest;
  instanceId: string;
  windowId: string;
  launchArgs?: Record<string, unknown>;
  getStatus: () => ProcessRuntimeStatus;
  onSetStatus: (status: ProcessRuntimeStatus, errorMessage?: string) => void;
  onCloseSelf: () => Promise<void>;
  onDispatchIntent: (action: string, payload?: unknown, targetAppId?: string) => Promise<unknown>;
  systemAccess?: SystemCapabilityAccess;
  fetcher?: typeof fetch;
}

export class HostBridge {
  readonly logsStore: Store<RuntimeLogRecord[]>;
  private readonly rpcTimestamps: number[] = [];
  private nextLogId = 1;
  private readyCalled = false;

  private readonly suspendListeners = new Set<() => void>();
  private readonly resumeListeners = new Set<() => void>();
  private readonly beforeCloseListeners = new Set<() => void | Promise<void>>();

  constructor(private readonly opts: HostBridgeOptions) {
    this.logsStore = createStore<RuntimeLogRecord[]>([]);
  }

  addLog(level: 'info' | 'warn' | 'error', message: string, detail?: unknown): void {
    const cleanDetail =
      detail === undefined
        ? undefined
        : typeof detail === 'string'
          ? detail.slice(0, 500)
          : (() => {
              try {
                return JSON.stringify(detail).slice(0, 500);
              } catch {
                return String(detail).slice(0, 500);
              }
            })();

    const entry: RuntimeLogRecord = {
      id: this.nextLogId++,
      at: Date.now(),
      level,
      message: String(message ?? '').slice(0, 500),
      detail: cleanDetail,
    };
    this.logsStore.setState((prev) => [...prev.slice(-(MAX_LOGS - 1)), entry]);
  }

  triggerLifecycle(event: 'suspend' | 'resume'): void {
    const target = event === 'suspend' ? this.suspendListeners : this.resumeListeners;
    for (const cb of [...target]) {
      try {
        cb();
      } catch (err) {
        this.addLog('error', `Lifecycle hook "${event}" threw an error`, err);
      }
    }
  }

  async runBeforeClose(): Promise<void> {
    for (const cb of [...this.beforeCloseListeners]) {
      try {
        await cb();
      } catch (err) {
        this.addLog('error', 'Lifecycle hook "beforeClose" threw an error', err);
      }
    }
  }

  private assertActive(): void {
    const status = this.opts.getStatus();
    if (status === 'suspended' || status === 'closing' || status === 'crashed') {
      throw new BridgeRpcError(
        'INSTANCE_INACTIVE',
        `Cannot call Toolbox APIs while application is ${status}.`,
      );
    }
  }

  private assertRateLimit(): void {
    if (this.opts.manifest.class === 'system') return;
    const now = Date.now();
    while (this.rpcTimestamps.length > 0 && now - this.rpcTimestamps[0]! > 1000) {
      this.rpcTimestamps.shift();
    }
    if (this.rpcTimestamps.length >= MAX_RPC_PER_SECOND) {
      throw new BridgeRpcError(
        'RATE_LIMITED',
        'Application exceeded maximum API call rate (60/sec).',
      );
    }
    this.rpcTimestamps.push(now);
  }

  private async requirePermission(permission: AppPermission, reason?: string): Promise<void> {
    this.assertActive();
    this.assertRateLimit();
    try {
      await this.opts.permissions.ensure(this.opts.manifest, permission, reason);
    } catch (err) {
      throw new BridgeRpcError(
        'PERMISSION_DENIED',
        err instanceof Error ? err.message : `Permission "${permission}" denied.`,
      );
    }
  }

  private scopedVfs() {
    const grantedStorage = this.opts.permissions.isGranted(this.opts.manifest, 'storage');
    const grantedRead = this.opts.permissions.isGranted(this.opts.manifest, 'fs:read');
    const grantedWrite = this.opts.permissions.isGranted(this.opts.manifest, 'fs:write');
    return this.opts.kernel.vfs.createScopedVfs(this.opts.manifest.id, {
      storage: grantedStorage,
      fsRead: grantedRead,
      fsWrite: grantedWrite,
    });
  }

  async dispatchRpc(method: string, params: unknown = {}): Promise<unknown> {
    this.assertActive();
    queueMicrotask(() => {
      this.opts.kernel.processes.recordRpc(this.opts.instanceId);
    });

    const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>;

    switch (method) {
      case 'lifecycle.ready':
        if (!this.readyCalled) {
          this.readyCalled = true;
          this.opts.onSetStatus('running');
        }
        return true;

      case 'window.setTitle':
        await this.requirePermission('window:manage');
        this.opts.kernel.windows.updateWindowMeta(this.opts.windowId, {
          title: String(p.title ?? '').slice(0, 80),
        });
        return true;

      case 'window.setBadge':
        await this.requirePermission('window:manage');
        this.opts.kernel.windows.updateWindowMeta(this.opts.windowId, {
          badge: p.badge == null ? undefined : String(p.badge).slice(0, 12),
        });
        return true;

      case 'window.requestAttention':
        await this.requirePermission('window:manage');
        this.opts.kernel.windows.updateWindowMeta(this.opts.windowId, { attention: true });
        return true;

      case 'window.close':
        await this.requirePermission('window:manage');
        await this.opts.onCloseSelf();
        return true;

      case 'window.getBounds':
        return this.opts.kernel.windows.store.getState().windows[this.opts.windowId]?.bounds || null;

      case 'menus.set': {
        this.assertRateLimit();
        const sections = Array.isArray(p.sections) ? (p.sections as AppMenuSection[]) : [];
        this.opts.kernel.menus.setMenus(this.opts.instanceId, sections);
        return true;
      }

      case 'storage.get':
        await this.requirePermission('storage');
        return this.opts.kernel.isolatedStorage.get(this.opts.manifest.id, String(p.key ?? ''));

      case 'storage.set':
        await this.requirePermission('storage');
        await this.opts.kernel.isolatedStorage.set(this.opts.manifest.id, String(p.key ?? ''), p.value);
        return true;

      case 'storage.remove':
        await this.requirePermission('storage');
        await this.opts.kernel.isolatedStorage.remove(this.opts.manifest.id, String(p.key ?? ''));
        return true;

      case 'storage.keys':
        await this.requirePermission('storage');
        return this.opts.kernel.isolatedStorage.keys(this.opts.manifest.id);

      case 'storage.clear':
        await this.requirePermission('storage');
        await this.opts.kernel.isolatedStorage.clear(this.opts.manifest.id);
        return true;

      case 'storage.usage':
        await this.requirePermission('storage');
        return this.opts.kernel.isolatedStorage.usage(this.opts.manifest.id);

      case 'fs.stat':
        await this.requirePermission('fs:read');
        return this.scopedVfs().stat(String(p.path ?? ''));

      case 'fs.exists':
        await this.requirePermission('fs:read');
        return this.scopedVfs().exists(String(p.path ?? ''));

      case 'fs.readdir':
        await this.requirePermission('fs:read');
        return this.scopedVfs().readdir(String(p.path ?? ''));

      case 'fs.readText':
        await this.requirePermission('fs:read');
        return this.scopedVfs().readText(String(p.path ?? ''));

      case 'fs.readFile':
        await this.requirePermission('fs:read');
        return [...(await this.scopedVfs().readFile(String(p.path ?? '')))];

      case 'fs.mkdir':
        await this.requirePermission('fs:write');
        return this.scopedVfs().mkdir(String(p.path ?? ''), {
          recursive: Boolean(p.recursive),
        });

      case 'fs.writeFile': {
        await this.requirePermission('fs:write');
        const rawData = p.data;
        const data = Array.isArray(rawData)
          ? new Uint8Array(rawData.map(Number))
          : String(rawData ?? '');
        return this.scopedVfs().writeFile(
          String(p.path ?? ''),
          data,
          typeof p.mimeType === 'string' ? p.mimeType : undefined,
        );
      }

      case 'fs.delete':
        await this.requirePermission('fs:write');
        await this.scopedVfs().delete(String(p.path ?? ''), {
          recursive: Boolean(p.recursive),
        });
        return true;

      case 'fs.rename':
        await this.requirePermission('fs:write');
        return this.scopedVfs().rename(String(p.fromPath ?? ''), String(p.toPath ?? ''));

      case 'clipboard.readText':
        await this.requirePermission('clipboard:read');
        return this.opts.kernel.clipboard.readText();

      case 'clipboard.writeText':
        await this.requirePermission('clipboard:write');
        await this.opts.kernel.clipboard.writeText(String(p.text ?? ''));
        return true;

      case 'notifications.send':
        await this.requirePermission('notifications');
        return Boolean(
          this.opts.kernel.notifications.push({
            appId: this.opts.manifest.id,
            appName: this.opts.manifest.name,
            title: String(p.title ?? ''),
            body: typeof p.body === 'string' ? p.body : undefined,
            level: p.level === 'warn' || p.level === 'error' ? p.level : 'info',
            bypassRateLimit: this.opts.manifest.class === 'system',
          }),
        );

      case 'intents.dispatch':
        await this.requirePermission('intents:send');
        return this.opts.onDispatchIntent(
          String(p.action ?? ''),
          p.payload,
          typeof p.targetAppId === 'string' ? p.targetAppId : undefined,
        );

      case 'intents.listHandlers':
        await this.requirePermission('intents:send');
        return this.opts.interop
          .listHandlers(String(p.action ?? ''))
          .map(({ appId, appName }) => ({ appId, appName }));

      case 'net.fetch': {
        await this.requirePermission('network');
        const rawUrl = String(p.url ?? '');
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawUrl);
        } catch {
          throw new BridgeRpcError('INVALID_PARAMS', 'Invalid URL.');
        }
        if (parsedUrl.protocol !== 'https:') {
          throw new BridgeRpcError('PERMISSION_DENIED', 'Only HTTPS requests are permitted.');
        }
        const allowlist = this.opts.manifest.networkAllowlist || [];
        if (!allowlist.includes(parsedUrl.origin)) {
          throw new BridgeRpcError(
            'PERMISSION_DENIED',
            `Origin "${parsedUrl.origin}" is not listed in networkAllowlist.`,
          );
        }
        const init = (p.init && typeof p.init === 'object' ? p.init : {}) as Record<string, unknown>;
        const methodName = ['GET', 'POST', 'PUT', 'DELETE'].includes(String(init.method))
          ? String(init.method)
          : 'GET';
        const doFetch = this.opts.fetcher || fetch;
        const res = await doFetch(parsedUrl.href, {
          method: methodName,
          credentials: 'omit',
          headers:
            init.headers && typeof init.headers === 'object'
              ? (init.headers as Record<string, string>)
              : undefined,
          body: typeof init.body === 'string' && methodName !== 'GET' ? init.body : undefined,
        });
        const text = await res.text();
        if (new TextEncoder().encode(text).byteLength > MAX_NET_RESPONSE_BYTES) {
          throw new BridgeRpcError('EXECUTION_ERROR', 'Remote response exceeded 2 MB limit.');
        }
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => {
          headers[k] = v;
        });
        return { status: res.status, ok: res.ok, headers, text };
      }

      default:
        throw new BridgeRpcError('INVALID_METHOD', `Unknown SDK method "${method}".`);
    }
  }

  /** Creates a sanitized error payload without leaking internal host details. */
  formatRpcError(err: unknown): { code: RpcErrorCode; message: string } {
    if (err instanceof BridgeRpcError) {
      return { code: err.code, message: err.message };
    }
    if (err instanceof Error) {
      return { code: 'EXECUTION_ERROR', message: err.message.slice(0, 240) };
    }
    return { code: 'EXECUTION_ERROR', message: 'Operation could not be completed.' };
  }

  /**
   * Builds the in-process SDK object consumed by NativeHost System Apps.
   * Uses the EXACT same HostBridge security & quota checks as sandboxed apps.
   */
  createDirectSdk(): ToolboxSDK {
    const manifest = this.opts.manifest;

    return {
      sdkVersion: SDK_VERSION,
      app: {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        instanceId: this.opts.instanceId,
        launchArgs: this.opts.launchArgs,
      },
      lifecycle: {
        ready: () => {
          void this.dispatchRpc('lifecycle.ready').catch(() => {});
        },
        onSuspend: (cb) => {
          this.suspendListeners.add(cb);
          return () => this.suspendListeners.delete(cb);
        },
        onResume: (cb) => {
          this.resumeListeners.add(cb);
          return () => this.resumeListeners.delete(cb);
        },
        onBeforeClose: (cb) => {
          this.beforeCloseListeners.add(cb);
          return () => this.beforeCloseListeners.delete(cb);
        },
      },
      window: {
        setTitle: async (title) => {
          await this.dispatchRpc('window.setTitle', { title });
        },
        setBadge: async (badge) => {
          await this.dispatchRpc('window.setBadge', { badge });
        },
        requestAttention: async () => {
          await this.dispatchRpc('window.requestAttention');
        },
        close: async () => {
          await this.dispatchRpc('window.close');
        },
        getBounds: async () => (await this.dispatchRpc('window.getBounds')) as ReturnType<ToolboxSDK['window']['getBounds']>,
      },
      menus: {
        setMenus: async (sections) => {
          await this.dispatchRpc('menus.set', { sections });
        },
        onAction: (handler) => this.opts.kernel.menus.onAction(this.opts.instanceId, handler),
      },
      fs: {
        stat: (path) => this.dispatchRpc('fs.stat', { path }) as ReturnType<ToolboxSDK['fs']['stat']>,
        exists: (path) => this.dispatchRpc('fs.exists', { path }) as Promise<boolean>,
        readdir: (path) => this.dispatchRpc('fs.readdir', { path }) as ReturnType<ToolboxSDK['fs']['readdir']>,
        mkdir: (path, opts) =>
          this.dispatchRpc('fs.mkdir', { path, ...opts }) as ReturnType<ToolboxSDK['fs']['mkdir']>,
        readFile: async (path) => {
          await this.requirePermission('fs:read');
          return this.scopedVfs().readFile(path);
        },
        readText: (path) => this.dispatchRpc('fs.readText', { path }) as Promise<string>,
        writeFile: async (path, data, mimeType) => {
          await this.requirePermission('fs:write');
          return this.scopedVfs().writeFile(path, data, mimeType);
        },
        delete: async (path, opts) => {
          await this.dispatchRpc('fs.delete', { path, ...opts });
        },
        rename: (fromPath, toPath) =>
          this.dispatchRpc('fs.rename', { fromPath, toPath }) as ReturnType<ToolboxSDK['fs']['rename']>,
      },
      storage: {
        get: async <T,>(key: string) => (await this.dispatchRpc('storage.get', { key })) as T | null,
        set: async (key, value) => {
          await this.dispatchRpc('storage.set', { key, value });
        },
        remove: async (key) => {
          await this.dispatchRpc('storage.remove', { key });
        },
        keys: () => this.dispatchRpc('storage.keys') as Promise<string[]>,
        clear: async () => {
          await this.dispatchRpc('storage.clear');
        },
        usage: () => this.dispatchRpc('storage.usage') as ReturnType<ToolboxSDK['storage']['usage']>,
      },
      clipboard: {
        readText: () => this.dispatchRpc('clipboard.readText') as Promise<string>,
        writeText: async (text) => {
          await this.dispatchRpc('clipboard.writeText', { text });
        },
      },
      notifications: {
        send: async (input) => {
          await this.dispatchRpc('notifications.send', input);
        },
      },
      theme: {
        get: () => this.opts.kernel.settings.resolvedThemeStore.getState(),
        onChange: (cb) =>
          this.opts.kernel.settings.resolvedThemeStore.subscribe(() => {
            cb(this.opts.kernel.settings.resolvedThemeStore.getState());
          }),
      },
      intents: {
        dispatch: (action, payload, targetAppId) =>
          this.dispatchRpc('intents.dispatch', { action, payload, targetAppId }),
        onHandle: (action, handler) => {
          if (!manifest.permissions.includes('intents:receive')) {
            throw new BridgeRpcError(
              'PERMISSION_DENIED',
              `App "${manifest.id}" did not declare "intents:receive".`,
            );
          }
          return this.opts.interop.registerIntentHandler(
            this.opts.instanceId,
            manifest.id,
            action,
            handler,
          );
        },
        listHandlers: (action) =>
          this.dispatchRpc('intents.listHandlers', { action }) as Promise<
            Array<{ appId: string; appName: string }>
          >,
      },
      net: {
        fetch: (url, init) =>
          this.dispatchRpc('net.fetch', { url, init }) as ReturnType<ToolboxSDK['net']['fetch']>,
      },
      log: {
        info: (message, detail) => this.addLog('info', message, detail),
        warn: (message, detail) => this.addLog('warn', message, detail),
        error: (message, detail) => this.addLog('error', message, detail),
      },
      // Strictly never attached unless manifest.class === 'system'
      system: manifest.class === 'system' ? this.opts.systemAccess : undefined,
    };
  }
}
