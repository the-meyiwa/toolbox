import type { ToolboxKernel } from '@kernel/kernel';
import type { AppMenuSection } from '@kernel/menu-registry/menu-registry';
import type { ProcessRuntimeStatus } from '@kernel/process-monitor/process-monitor';
import { createStore, type Store } from '@kernel/store';
import { normalizePath } from '@kernel/vfs/path';
import { SDK_VERSION, type RuntimeLogRecord, type SystemCapabilityAccess, type ToolboxSDK } from '@sdk/types';
import type { InteropService } from '../interop';
import { isRestrictedNetworkHost, type AppManifest, type AppPermission } from '../manifest';
import type { PermissionService } from '../permissions';
import { AppWorkerRunner } from '../hosts/worker-host';
import { BridgeRpcError, type RpcErrorCode } from './protocol';

const MAX_LOGS = 200;
const MAX_RPC_PER_SECOND = 60;
const MAX_NET_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_INTENT_PAYLOAD_BYTES = 256 * 1024;
const NET_FETCH_TIMEOUT_MS = 25_000;
const MAX_MENU_SECTIONS = 8;
const MAX_MENU_ITEMS_PER_SECTION = 24;
const DANGEROUS_URL_PROTOCOL_RE = /^\s*(?:javascript:|vbscript:|data\s*:\s*text\/html\b)/i;

export interface HostBridgeOptions {
  kernel: ToolboxKernel;
  permissions: PermissionService;
  interop: InteropService;
  manifest: AppManifest;
  instanceId: string;
  windowId: string;
  launchArgs?: Record<string, unknown>;
  workerSource?: string;
  getStatus: () => ProcessRuntimeStatus;
  onSetStatus: (status: ProcessRuntimeStatus, errorMessage?: string) => void;
  onCloseSelf: () => Promise<void>;
  onDispatchIntent: (action: string, payload?: unknown, targetAppId?: string) => Promise<unknown>;
  onWindowMeta?: (meta: { title?: string; badge?: string; attention?: boolean }) => void;
  systemAccess?: SystemCapabilityAccess;
  fetcher?: typeof fetch;
}

export class HostBridge {
  readonly logsStore: Store<RuntimeLogRecord[]>;
  private readonly rpcTimestamps: number[] = [];
  private nextLogId = 1;
  private readyCalled = false;
  private dynamicIntentForwarder: ((action: string, payload: unknown) => Promise<unknown>) | null = null;
  private readonly dynamicIntentUnsubs = new Map<string, () => void>();
  private readonly activeWorkers = new Set<AppWorkerRunner>();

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

  async runBeforeClose(timeoutMs = 1200): Promise<void> {
    const boundMs = Math.max(50, timeoutMs);
    for (const cb of [...this.beforeCloseListeners]) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        await Promise.race([
          Promise.resolve().then(() => cb()),
          new Promise<void>((_, reject) => {
            timer = globalThis.setTimeout(() => {
              reject(new Error(`beforeClose hook timed out after ${boundMs}ms`));
            }, boundMs);
          }),
        ]);
      } catch (err) {
        this.addLog('error', 'Lifecycle hook "beforeClose" failed or timed out', err);
      } finally {
        if (timer !== null) globalThis.clearTimeout(timer);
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

  setDynamicIntentForwarder(
    forwarder: ((action: string, payload: unknown) => Promise<unknown>) | null,
  ): void {
    this.dynamicIntentForwarder = forwarder;
    if (!forwarder) {
      for (const unsub of this.dynamicIntentUnsubs.values()) unsub();
      this.dynamicIntentUnsubs.clear();
    }
  }

  dispose(): void {
    this.setDynamicIntentForwarder(null);
    for (const runner of this.activeWorkers) {
      runner.terminate();
    }
    this.activeWorkers.clear();
  }

  private isAppDataPath(rawPath: string): boolean {
    const safeId = this.opts.manifest.id.replace(/[^a-zA-Z0-9._-]/g, '_');
    const appDataRoot = `/apps/${safeId}/data`;
    try {
      const normalized = normalizePath(String(rawPath || ''));
      return normalized === appDataRoot || normalized.startsWith(`${appDataRoot}/`);
    } catch {
      return false;
    }
  }

  private async requireFsPermission(
    rawPath: string,
    mode: 'read' | 'write',
    secondPath?: string,
  ): Promise<void> {
    const targetsOwnData =
      this.isAppDataPath(rawPath) && (!secondPath || this.isAppDataPath(secondPath));
    if (targetsOwnData && this.opts.manifest.permissions.includes('storage')) {
      await this.requirePermission('storage');
      return;
    }
    await this.requirePermission(mode === 'read' ? 'fs:read' : 'fs:write');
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
    if (
      this.opts.getStatus() === 'closing' &&
      (method === 'menus.set' ||
        method === 'window.setTitle' ||
        method === 'window.setBadge' ||
        method === 'lifecycle.ready')
    ) {
      return false;
    }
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

      case 'window.setTitle': {
        await this.requirePermission('window:manage');
        const title = String(p.title ?? '').slice(0, 80);
        this.opts.onWindowMeta?.({ title });
        this.opts.kernel.windows.updateWindowMeta(this.opts.windowId, { title });
        return true;
      }

      case 'window.setBadge': {
        await this.requirePermission('window:manage');
        const badge = p.badge == null ? undefined : String(p.badge).slice(0, 12);
        this.opts.onWindowMeta?.({ badge });
        this.opts.kernel.windows.updateWindowMeta(this.opts.windowId, { badge });
        return true;
      }

      case 'window.requestAttention':
        await this.requirePermission('window:manage');
        this.opts.onWindowMeta?.({ attention: true });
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
        const rawSections = Array.isArray(p.sections) ? (p.sections as AppMenuSection[]) : [];
        const sections: AppMenuSection[] = rawSections
          .slice(0, MAX_MENU_SECTIONS)
          .filter((s) => s && typeof s === 'object')
          .map((s, sIdx) => ({
            id: String(s.id || `menu-${sIdx}`).slice(0, 48),
            label: String(s.label || 'Menu').slice(0, 40),
            items: Array.isArray(s.items)
              ? s.items
                  .slice(0, MAX_MENU_ITEMS_PER_SECTION)
                  .filter((item) => item && typeof item === 'object')
                  .map((item, iIdx) => ({
                    id: String(item.id || `item-${sIdx}-${iIdx}`).slice(0, 64),
                    label: String(item.label ?? '').slice(0, 60),
                    shortcut:
                      typeof item.shortcut === 'string' ? item.shortcut.slice(0, 24) : undefined,
                    disabled: Boolean(item.disabled),
                    separator: Boolean(item.separator),
                  }))
              : [],
          }));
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
        await this.requireFsPermission(String(p.path ?? ''), 'read');
        return this.scopedVfs().stat(String(p.path ?? ''));

      case 'fs.exists':
        await this.requireFsPermission(String(p.path ?? ''), 'read');
        return this.scopedVfs().exists(String(p.path ?? ''));

      case 'fs.readdir':
        await this.requireFsPermission(String(p.path ?? ''), 'read');
        return this.scopedVfs().readdir(String(p.path ?? ''));

      case 'fs.readText':
        await this.requireFsPermission(String(p.path ?? ''), 'read');
        return this.scopedVfs().readText(String(p.path ?? ''));

      case 'fs.readFile':
        await this.requireFsPermission(String(p.path ?? ''), 'read');
        return [...(await this.scopedVfs().readFile(String(p.path ?? '')))];

      case 'fs.mkdir':
        await this.requireFsPermission(String(p.path ?? ''), 'write');
        return this.scopedVfs().mkdir(String(p.path ?? ''), {
          recursive: Boolean(p.recursive),
        });

      case 'fs.writeFile': {
        await this.requireFsPermission(String(p.path ?? ''), 'write');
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
        await this.requireFsPermission(String(p.path ?? ''), 'write');
        await this.scopedVfs().delete(String(p.path ?? ''), {
          recursive: Boolean(p.recursive),
        });
        return true;

      case 'fs.rename':
        await this.requireFsPermission(String(p.fromPath ?? ''), 'write', String(p.toPath ?? ''));
        return this.scopedVfs().rename(String(p.fromPath ?? ''), String(p.toPath ?? ''));

      case 'fs.copy': {
        const fromPath = String(p.fromPath ?? '');
        const toPath = String(p.toPath ?? '');
        await this.requireFsPermission(fromPath, 'read');
        await this.requireFsPermission(toPath, 'write');
        return this.scopedVfs().copy(fromPath, toPath);
      }

      case 'clipboard.readText':
        await this.requirePermission('clipboard:read');
        return this.opts.kernel.clipboard.readText();

      case 'clipboard.writeText':
        await this.requirePermission('clipboard:write');
        await this.opts.kernel.clipboard.writeText(String(p.text ?? ''));
        return true;

      case 'notifications.send': {
        await this.requirePermission('notifications');
        const rawAction =
          p.action && typeof p.action === 'object' ? (p.action as Record<string, unknown>) : null;
        const action =
          rawAction && typeof rawAction.appId === 'string' && rawAction.appId.trim()
            ? {
                appId: rawAction.appId.trim().slice(0, 64),
                label:
                  typeof rawAction.label === 'string' && rawAction.label.trim()
                    ? rawAction.label.trim().slice(0, 40)
                    : undefined,
                launchArgs:
                  rawAction.launchArgs && typeof rawAction.launchArgs === 'object'
                    ? (rawAction.launchArgs as Record<string, unknown>)
                    : undefined,
              }
            : undefined;
        return Boolean(
          this.opts.kernel.notifications.push({
            appId: this.opts.manifest.id,
            appName: this.opts.manifest.name,
            title: String(p.title ?? ''),
            body: typeof p.body === 'string' ? p.body : undefined,
            level: p.level === 'warn' || p.level === 'error' ? p.level : 'info',
            priority:
              p.priority === 'low' || p.priority === 'high' ? p.priority : 'normal',
            groupKey: typeof p.groupKey === 'string' ? p.groupKey.slice(0, 64) : undefined,
            action,
            bypassRateLimit: this.opts.manifest.class === 'system',
          }),
        );
      }

      case 'intents.dispatch': {
        await this.requirePermission('intents:send');
        const action = String(p.action ?? '').trim();
        if (!action || action.length > 80) {
          throw new BridgeRpcError('INVALID_PARAMS', 'Intent action must be 1-80 characters.');
        }
        if (p.payload !== undefined) {
          let serializedLen = 0;
          try {
            serializedLen = new TextEncoder().encode(JSON.stringify(p.payload)).byteLength;
          } catch {
            throw new BridgeRpcError('INVALID_PARAMS', 'Intent payload must be JSON-serializable.');
          }
          if (serializedLen > MAX_INTENT_PAYLOAD_BYTES) {
            throw new BridgeRpcError(
              'INVALID_PARAMS',
              `Intent payload exceeds ${MAX_INTENT_PAYLOAD_BYTES} byte limit.`,
            );
          }
        }
        if (action === 'open-url') {
          const rawUrl =
            typeof p.payload === 'string'
              ? p.payload
              : p.payload && typeof p.payload === 'object' && typeof (p.payload as { url?: unknown }).url === 'string'
                ? String((p.payload as { url: string }).url)
                : '';
          if (!rawUrl || DANGEROUS_URL_PROTOCOL_RE.test(rawUrl)) {
            throw new BridgeRpcError('PERMISSION_DENIED', 'Blocked unsafe URL protocol in open-url intent.');
          }
        }
        return this.opts.onDispatchIntent(
          action,
          p.payload,
          typeof p.targetAppId === 'string' ? p.targetAppId : undefined,
        );
      }

      case 'intents.listHandlers':
        await this.requirePermission('intents:send');
        return this.opts.interop
          .listHandlers(String(p.action ?? ''))
          .map(({ appId, appName }) => ({ appId, appName }));

      case 'intents.register': {
        await this.requirePermission('intents:receive');
        const action = String(p.action ?? '').trim();
        if (!action || action.length > 80) {
          throw new BridgeRpcError('INVALID_PARAMS', 'Intent action must be 1-80 characters.');
        }
        if (!this.dynamicIntentForwarder) return false;
        this.dynamicIntentUnsubs.get(action)?.();
        const forwarder = this.dynamicIntentForwarder;
        const unsub = this.opts.interop.registerIntentHandler(
          this.opts.instanceId,
          this.opts.manifest.id,
          action,
          (payload) => forwarder(action, payload),
        );
        this.dynamicIntentUnsubs.set(action, unsub);
        return true;
      }

      case 'intents.unregister': {
        const action = String(p.action ?? '').trim();
        this.dynamicIntentUnsubs.get(action)?.();
        this.dynamicIntentUnsubs.delete(action);
        return true;
      }

      case 'worker.run': {
        this.assertRateLimit();
        const workerSrc = this.opts.workerSource?.trim();
        if (!workerSrc) {
          throw new BridgeRpcError(
            'EXECUTION_ERROR',
            'This application does not bundle a worker.js script.',
          );
        }
        const timeoutMs =
          typeof p.timeoutMs === 'number' && Number.isFinite(p.timeoutMs)
            ? Math.max(250, Math.min(20_000, p.timeoutMs))
            : 10_000;
        const runner = new AppWorkerRunner(workerSrc);
        this.activeWorkers.add(runner);
        try {
          return await runner.run(p.payload, { timeoutMs });
        } finally {
          this.activeWorkers.delete(runner);
          runner.terminate();
        }
      }

      case 'dialogs.alert': {
        this.assertRateLimit();
        const msg = String(p.message ?? '').slice(0, 600);
        if (typeof window !== 'undefined' && typeof window.alert === 'function') {
          window.alert(`${this.opts.manifest.name}: ${msg}`);
        }
        return true;
      }

      case 'dialogs.confirm': {
        this.assertRateLimit();
        const msg = String(p.message ?? '').slice(0, 600);
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          return window.confirm(`${this.opts.manifest.name}: ${msg}`);
        }
        return false;
      }

      case 'dialogs.prompt': {
        this.assertRateLimit();
        const msg = String(p.message ?? '').slice(0, 600);
        const def = typeof p.defaultValue === 'string' ? p.defaultValue.slice(0, 300) : '';
        if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
          return window.prompt(`${this.opts.manifest.name}: ${msg}`, def);
        }
        return null;
      }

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
        if (isRestrictedNetworkHost(parsedUrl.hostname)) {
          throw new BridgeRpcError(
            'PERMISSION_DENIED',
            `Host "${parsedUrl.hostname}" is restricted (loopback, private, or link-local).`,
          );
        }
        if (
          this.opts.manifest.class !== 'system' &&
          typeof globalThis.location?.origin === 'string' &&
          parsedUrl.origin === globalThis.location.origin
        ) {
          throw new BridgeRpcError(
            'PERMISSION_DENIED',
            'Third-party applications cannot make network requests to the Toolbox host origin.',
          );
        }
        const allowlist = this.opts.manifest.networkAllowlist || [];
        if (!allowlist.includes(parsedUrl.origin)) {
          throw new BridgeRpcError(
            'PERMISSION_DENIED',
            `Origin "${parsedUrl.origin}" is not listed in networkAllowlist.`,
          );
        }
        const init = (p.init && typeof p.init === 'object' ? p.init : {}) as Record<string, unknown>;
        const methodName = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(
          String(init.method),
        )
          ? String(init.method)
          : 'GET';
        const doFetch = this.opts.fetcher || fetch;
        const controller = new AbortController();
        const timer = globalThis.setTimeout(() => controller.abort(), NET_FETCH_TIMEOUT_MS);
        let res: Response;
        try {
          res = await doFetch(parsedUrl.href, {
            method: methodName,
            credentials: 'omit',
            redirect: 'error',
            signal: controller.signal,
            headers:
              init.headers && typeof init.headers === 'object'
                ? (init.headers as Record<string, string>)
                : undefined,
            body:
              typeof init.body === 'string' && methodName !== 'GET' && methodName !== 'HEAD'
                ? init.body
                : undefined,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new BridgeRpcError('EXECUTION_ERROR', 'Network request timed out.');
          }
          throw err;
        } finally {
          globalThis.clearTimeout(timer);
        }

        const contentLen = Number(res.headers.get('content-length') || '0');
        if (Number.isFinite(contentLen) && contentLen > MAX_NET_RESPONSE_BYTES) {
          throw new BridgeRpcError('EXECUTION_ERROR', 'Remote response exceeded 2 MB limit.');
        }

        let text = '';
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let totalBytes = 0;
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_NET_RESPONSE_BYTES) {
                void reader.cancel().catch(() => {});
                throw new BridgeRpcError('EXECUTION_ERROR', 'Remote response exceeded 2 MB limit.');
              }
              text += decoder.decode(value, { stream: true });
            }
            text += decoder.decode();
          } finally {
            reader.releaseLock();
          }
        } else {
          text = await res.text();
          if (new TextEncoder().encode(text).byteLength > MAX_NET_RESPONSE_BYTES) {
            throw new BridgeRpcError('EXECUTION_ERROR', 'Remote response exceeded 2 MB limit.');
          }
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

  setLaunchArgs(launchArgs?: Record<string, unknown>): void {
    this.opts.launchArgs = launchArgs;
  }

  /**
   * Builds the in-process SDK object consumed by NativeHost System Apps.
   * Uses the EXACT same HostBridge security & quota checks as sandboxed apps.
   */
  createDirectSdk(): ToolboxSDK {
    const manifest = this.opts.manifest;
    const bridge = this;

    return {
      sdkVersion: SDK_VERSION,
      app: {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        instanceId: this.opts.instanceId,
        get launchArgs() {
          return bridge.opts.launchArgs;
        },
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
          await this.requireFsPermission(path, 'read');
          return this.scopedVfs().readFile(path);
        },
        readText: (path) => this.dispatchRpc('fs.readText', { path }) as Promise<string>,
        writeFile: async (path, data, mimeType) => {
          await this.requireFsPermission(path, 'write');
          return this.scopedVfs().writeFile(path, data, mimeType);
        },
        delete: async (path, opts) => {
          await this.dispatchRpc('fs.delete', { path, ...opts });
        },
        rename: (fromPath, toPath) =>
          this.dispatchRpc('fs.rename', { fromPath, toPath }) as ReturnType<ToolboxSDK['fs']['rename']>,
        copy: (fromPath, toPath) =>
          this.dispatchRpc('fs.copy', { fromPath, toPath }) as ReturnType<ToolboxSDK['fs']['copy']>,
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
      worker: {
        run: <T = unknown,>(payload?: unknown, opts?: { timeoutMs?: number }) =>
          this.dispatchRpc('worker.run', { payload, timeoutMs: opts?.timeoutMs }) as Promise<T>,
      },
      dialogs: {
        alert: async (message, title) => {
          await this.dispatchRpc('dialogs.alert', { message, title });
        },
        confirm: (message, title) =>
          this.dispatchRpc('dialogs.confirm', { message, title }) as Promise<boolean>,
        prompt: (message, defaultValue, title) =>
          this.dispatchRpc('dialogs.prompt', { message, defaultValue, title }) as Promise<string | null>,
      },
      log: {
        info: (message, detail) => this.addLog('info', message, detail),
        warn: (message, detail) => this.addLog('warn', message, detail),
        error: (message, detail) => this.addLog('error', message, detail),
      },
      // System capability access is strictly constructed by AppRuntime (full for system apps,
      // minimal { launchApp, openFile } for verified built-in Store tools, undefined for all others).
      system: this.opts.systemAccess,
    };
  }
}
