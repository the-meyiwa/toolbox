import { extname } from '@kernel/vfs/path';
import type { AppRegistry } from './app-registry';
import type { InstalledAppRecord } from './manifest';

const FILE_ASSOC_DEFAULTS_KEY = 'toolbox.v2.file_association_defaults';
const INTENT_DEFAULTS_KEY = 'toolbox.v2.intent_defaults';
const DEFAULT_INTENT_TIMEOUT_MS = 30_000;
const DANGEROUS_URL_PROTOCOL_RE = /^\s*(?:javascript:|vbscript:|data\s*:\s*text\/html\b)/i;

function loadKeyedOverrides(storageKey: string, requireLeadingDot: boolean): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string> = {};
    for (const [key, appId] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof key === 'string' &&
        key.trim() &&
        (!requireLeadingDot || key.startsWith('.')) &&
        typeof appId === 'string' &&
        appId.trim()
      ) {
        clean[key.trim().toLowerCase()] = appId.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveKeyedOverrides(storageKey: string, overrides: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(overrides));
  } catch {
    /* ignore quota errors */
  }
}

function mimeMatches(patterns: string[] | undefined, mimeType: string | undefined): boolean {
  if (!patterns || patterns.length === 0 || !mimeType) return false;
  const target = mimeType.trim().toLowerCase().split(';')[0] || '';
  if (!target) return false;
  const [targetType] = target.split('/');
  return patterns.some((raw) => {
    const pat = raw.trim().toLowerCase();
    if (!pat) return false;
    if (pat === '*/*' || pat === target) return true;
    if (pat.endsWith('/*') && targetType && pat.slice(0, -2) === targetType) return true;
    return false;
  });
}

export function validateIntentPayload(action: string, payload: unknown): void {
  const cleanAction = action.trim();
  if (!cleanAction || cleanAction.length > 80) {
    throw new Error('Intent action must be a non-empty string (<= 80 characters).');
  }
  if (cleanAction === 'open-url') {
    const url =
      typeof payload === 'string'
        ? payload
        : payload && typeof payload === 'object' && typeof (payload as { url?: unknown }).url === 'string'
          ? String((payload as { url: string }).url)
          : '';
    if (!url || DANGEROUS_URL_PROTOCOL_RE.test(url)) {
      throw new Error('Blocked unsafe URL protocol in "open-url" intent.');
    }
  } else if (cleanAction === 'open-file' && payload !== undefined) {
    const path =
      typeof payload === 'string'
        ? payload
        : payload && typeof payload === 'object'
          ? (payload as { path?: unknown; filePath?: unknown }).path ??
            (payload as { path?: unknown; filePath?: unknown }).filePath
          : undefined;
    if (typeof path !== 'string' || !path.trim()) {
      throw new Error('Intent "open-file" requires a non-empty file path.');
    }
  }
}

export type IntentHandlerFn = (payload: unknown) => unknown | Promise<unknown>;

interface RegisteredIntentHandler {
  instanceId: string;
  appId: string;
  action: string;
  handler: IntentHandlerFn;
}

export class InteropService {
  private readonly handlers: RegisteredIntentHandler[] = [];
  private readonly pendingByInstance = new Map<string, Set<(err: Error) => void>>();
  private defaultOverrides: Record<string, string> = loadKeyedOverrides(FILE_ASSOC_DEFAULTS_KEY, true);
  private defaultIntentOverrides: Record<string, string> = loadKeyedOverrides(INTENT_DEFAULTS_KEY, false);

  constructor(
    private readonly registry: AppRegistry,
    private readonly onEnsureLaunch?: (appId: string, args?: Record<string, unknown>) => Promise<{ instanceId: string }>,
  ) {}

  getDefaultAppForExtension(ext: string): string | null {
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    const appId = this.defaultOverrides[normalized];
    if (!appId) return null;
    const rec = this.registry.get(appId);
    if (!rec || !rec.enabled) return null;
    return appId;
  }

  setDefaultAppForExtension(ext: string, appId: string): boolean {
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    const rec = this.registry.get(appId);
    if (!rec || !rec.enabled) return false;
    const supports = (rec.manifest.fileAssociations || []).some(
      (assoc) => assoc.extensions.includes(normalized) || assoc.extensions.includes('*'),
    );
    if (!supports) return false;
    this.defaultOverrides = { ...this.defaultOverrides, [normalized]: appId };
    saveKeyedOverrides(FILE_ASSOC_DEFAULTS_KEY, this.defaultOverrides);
    return true;
  }

  clearDefaultAppForExtension(ext: string): void {
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    if (!(normalized in this.defaultOverrides)) return;
    const { [normalized]: _removed, ...rest } = this.defaultOverrides;
    this.defaultOverrides = rest;
    saveKeyedOverrides(FILE_ASSOC_DEFAULTS_KEY, this.defaultOverrides);
  }

  getDefaultAppForIntent(action: string): string | null {
    const normalized = action.trim().toLowerCase();
    const appId = this.defaultIntentOverrides[normalized];
    if (!appId) return null;
    const rec = this.registry.get(appId);
    if (!rec || !rec.enabled) return null;
    return appId;
  }

  setDefaultAppForIntent(action: string, appId: string): boolean {
    const normalized = action.trim().toLowerCase();
    if (!normalized) return false;
    const rec = this.registry.get(appId);
    if (!rec || !rec.enabled) return false;
    const declaresIntent = (rec.manifest.intents?.handles || []).some(
      (h) => h.action.toLowerCase() === normalized,
    );
    const hasLiveHandler = this.handlers.some(
      (h) => h.appId === appId && h.action.toLowerCase() === normalized,
    );
    if (!declaresIntent && !hasLiveHandler) return false;
    this.defaultIntentOverrides = { ...this.defaultIntentOverrides, [normalized]: appId };
    saveKeyedOverrides(INTENT_DEFAULTS_KEY, this.defaultIntentOverrides);
    return true;
  }

  clearDefaultAppForIntent(action: string): void {
    const normalized = action.trim().toLowerCase();
    if (!(normalized in this.defaultIntentOverrides)) return;
    const { [normalized]: _removed, ...rest } = this.defaultIntentOverrides;
    this.defaultIntentOverrides = rest;
    saveKeyedOverrides(INTENT_DEFAULTS_KEY, this.defaultIntentOverrides);
  }

  pruneAppOverrides(appId: string): void {
    let extChanged = false;
    const nextExt: Record<string, string> = {};
    for (const [ext, target] of Object.entries(this.defaultOverrides)) {
      if (target === appId) {
        extChanged = true;
      } else {
        nextExt[ext] = target;
      }
    }
    if (extChanged) {
      this.defaultOverrides = nextExt;
      saveKeyedOverrides(FILE_ASSOC_DEFAULTS_KEY, nextExt);
    }

    let intentChanged = false;
    const nextIntent: Record<string, string> = {};
    for (const [action, target] of Object.entries(this.defaultIntentOverrides)) {
      if (target === appId) {
        intentChanged = true;
      } else {
        nextIntent[action] = target;
      }
    }
    if (intentChanged) {
      this.defaultIntentOverrides = nextIntent;
      saveKeyedOverrides(INTENT_DEFAULTS_KEY, nextIntent);
    }
  }

  getAppsForFile(filePath: string, mimeType?: string): InstalledAppRecord[] {
    const ext = extname(filePath).toLowerCase();
    const enabled = this.registry.list({ includeDisabled: false });
    const preferredAppId = ext ? this.getDefaultAppForExtension(ext) : null;
    const matches: Array<{ rec: InstalledAppRecord; priority: number }> = [];

    for (const rec of enabled) {
      const assocs = rec.manifest.fileAssociations || [];
      let bestPriority = 0;
      for (const assoc of assocs) {
        const extMatch = Boolean(ext) && (assoc.extensions.includes(ext) || assoc.extensions.includes('*'));
        const mimeMatch = mimeMatches(assoc.mimeTypes, mimeType);
        if (extMatch || mimeMatch) {
          const base = assoc.role === 'editor' ? 2 : 1;
          const exactBonus = extMatch ? 1 : 0;
          bestPriority = Math.max(bestPriority, base + exactBonus);
        }
      }
      if (bestPriority > 0) {
        const boost = preferredAppId === rec.manifest.id ? 10 : 0;
        matches.push({ rec, priority: bestPriority + boost });
      }
    }

    return matches
      .sort((a, b) => b.priority - a.priority || a.rec.manifest.name.localeCompare(b.rec.manifest.name))
      .map((m) => m.rec);
  }

  canHandle(action: string): boolean {
    return this.listHandlers(action).length > 0;
  }

  registerIntentHandler(
    instanceId: string,
    appId: string,
    action: string,
    handler: IntentHandlerFn,
  ): () => void {
    const entry: RegisteredIntentHandler = { instanceId, appId, action, handler };
    this.handlers.push(entry);
    return () => {
      const idx = this.handlers.indexOf(entry);
      if (idx >= 0) this.handlers.splice(idx, 1);
    };
  }

  unregisterInstance(instanceId: string): void {
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      if (this.handlers[i]?.instanceId === instanceId) {
        this.handlers.splice(i, 1);
      }
    }
    const inFlight = this.pendingByInstance.get(instanceId);
    if (inFlight) {
      this.pendingByInstance.delete(instanceId);
      const err = new Error('Target application closed before completing the request.');
      for (const rejectPending of inFlight) {
        try {
          rejectPending(err);
        } catch {
          /* ignore */
        }
      }
    }
  }

  listHandlers(action: string): Array<{ appId: string; appName: string; active: boolean }> {
    const out = new Map<string, { appId: string; appName: string; active: boolean }>();

    for (const rec of this.registry.list({ includeDisabled: false })) {
      if (
        rec.manifest.intents?.handles?.some((h) => h.action === action) &&
        rec.manifest.permissions.includes('intents:receive')
      ) {
        out.set(rec.manifest.id, {
          appId: rec.manifest.id,
          appName: rec.manifest.name,
          active: false,
        });
      }
    }

    for (const active of this.handlers) {
      if (active.action !== action) continue;
      const rec = this.registry.get(active.appId);
      if (rec && !rec.enabled) continue;
      out.set(active.appId, {
        appId: active.appId,
        appName: rec?.manifest.name || active.appId,
        active: true,
      });
    }

    const preferredId = this.getDefaultAppForIntent(action);
    return [...out.values()].sort((a, b) => {
      if (preferredId && a.appId === preferredId && b.appId !== preferredId) return -1;
      if (preferredId && b.appId === preferredId && a.appId !== preferredId) return 1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.appName.localeCompare(b.appName);
    });
  }

  async dispatch(
    action: string,
    payload?: unknown,
    targetAppId?: string,
    opts?: { timeoutMs?: number },
  ): Promise<unknown> {
    validateIntentPayload(action, payload);

    if (targetAppId) {
      const targetRec = this.registry.get(targetAppId);
      if (targetRec && !targetRec.enabled) {
        throw new Error(`Target application "${targetRec.manifest.name}" is disabled.`);
      }
      if (targetRec && !targetRec.manifest.permissions.includes('intents:receive')) {
        throw new Error(
          `Target application "${targetRec.manifest.name}" does not have "intents:receive" permission.`,
        );
      }
    }

    const preferredAppId = targetAppId || this.getDefaultAppForIntent(action) || undefined;

    const findLive = (explicitId?: string) =>
      this.handlers.find((h) => {
        if (h.action !== action) return false;
        if (explicitId && h.appId !== explicitId) return false;
        const rec = this.registry.get(h.appId);
        return !rec || rec.enabled;
      });

    let target = preferredAppId ? findLive(preferredAppId) : undefined;
    if (!target && !targetAppId) {
      target = findLive();
    }

    if (!target && this.onEnsureLaunch) {
      const candidates = this.listHandlers(action);
      const chosen = targetAppId
        ? candidates.find((c) => c.appId === targetAppId)
        : (preferredAppId ? candidates.find((c) => c.appId === preferredAppId) : undefined) ||
          candidates[0];
      if (chosen) {
        await this.onEnsureLaunch(chosen.appId, { intentAction: action, intentPayload: payload });
        // Give newly mounted native/sandboxed app a brief tick to register its handler
        for (let attempt = 0; attempt < 15 && !target; attempt++) {
          target = findLive(chosen.appId);
          if (target) break;
          await new Promise((r) => setTimeout(r, 25));
        }
      }
    }

    if (!target) {
      throw new Error(`No application is available to handle intent "${action}".`);
    }

    const timeoutMs =
      typeof opts?.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs)
        ? Math.max(50, Math.min(60_000, opts.timeoutMs))
        : DEFAULT_INTENT_TIMEOUT_MS;

    const targetInstanceId = target.instanceId;
    return new Promise<unknown>((resolve, reject) => {
      let settled = false;
      let cancelSet = this.pendingByInstance.get(targetInstanceId);
      if (!cancelSet) {
        cancelSet = new Set();
        this.pendingByInstance.set(targetInstanceId, cancelSet);
      }
      const cleanup = () => {
        globalThis.clearTimeout(timer);
        cancelSet?.delete(onAbort);
        if (cancelSet && cancelSet.size === 0) {
          this.pendingByInstance.delete(targetInstanceId);
        }
      };
      const onAbort = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      cancelSet.add(onAbort);

      const timer = globalThis.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Intent "${action}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      Promise.resolve()
        .then(() => target!.handler(payload))
        .then(
          (res) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(res);
          },
          (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          },
        );
    });
  }
}
