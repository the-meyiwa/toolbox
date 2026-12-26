import { extname } from '@kernel/vfs/path';
import type { AppRegistry } from './app-registry';
import type { InstalledAppRecord } from './manifest';

const FILE_ASSOC_DEFAULTS_KEY = 'toolbox.v2.file_association_defaults';

function loadDefaultOverrides(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(FILE_ASSOC_DEFAULTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string> = {};
    for (const [ext, appId] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof ext === 'string' && ext.startsWith('.') && typeof appId === 'string' && appId.trim()) {
        clean[ext.toLowerCase()] = appId.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveDefaultOverrides(overrides: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FILE_ASSOC_DEFAULTS_KEY, JSON.stringify(overrides));
  } catch {
    /* ignore quota errors */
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
  private defaultOverrides: Record<string, string> = loadDefaultOverrides();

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
    saveDefaultOverrides(this.defaultOverrides);
    return true;
  }

  clearDefaultAppForExtension(ext: string): void {
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    if (!(normalized in this.defaultOverrides)) return;
    const { [normalized]: _removed, ...rest } = this.defaultOverrides;
    this.defaultOverrides = rest;
    saveDefaultOverrides(this.defaultOverrides);
  }

  pruneAppOverrides(appId: string): void {
    let changed = false;
    const next: Record<string, string> = {};
    for (const [ext, target] of Object.entries(this.defaultOverrides)) {
      if (target === appId) {
        changed = true;
      } else {
        next[ext] = target;
      }
    }
    if (changed) {
      this.defaultOverrides = next;
      saveDefaultOverrides(next);
    }
  }

  getAppsForFile(filePath: string): InstalledAppRecord[] {
    const ext = extname(filePath).toLowerCase();
    const enabled = this.registry.list({ includeDisabled: false });
    const preferredAppId = ext ? this.getDefaultAppForExtension(ext) : null;
    const matches: Array<{ rec: InstalledAppRecord; priority: number }> = [];

    for (const rec of enabled) {
      const assocs = rec.manifest.fileAssociations || [];
      let bestPriority = 0;
      for (const assoc of assocs) {
        if (assoc.extensions.includes(ext) || assoc.extensions.includes('*')) {
          bestPriority = Math.max(bestPriority, assoc.role === 'editor' ? 2 : 1);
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
  }

  listHandlers(action: string): Array<{ appId: string; appName: string; active: boolean }> {
    const out = new Map<string, { appId: string; appName: string; active: boolean }>();

    for (const rec of this.registry.list({ includeDisabled: false })) {
      if (rec.manifest.intents?.handles?.some((h) => h.action === action)) {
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
      out.set(active.appId, {
        appId: active.appId,
        appName: rec?.manifest.name || active.appId,
        active: true,
      });
    }

    return [...out.values()];
  }

  async dispatch(
    action: string,
    payload?: unknown,
    targetAppId?: string,
  ): Promise<unknown> {
    const findLive = () =>
      this.handlers.find(
        (h) => h.action === action && (!targetAppId || h.appId === targetAppId),
      );

    let target = findLive();
    if (!target && this.onEnsureLaunch) {
      const candidates = this.listHandlers(action);
      const chosen = targetAppId
        ? candidates.find((c) => c.appId === targetAppId)
        : candidates[0];
      if (chosen) {
        await this.onEnsureLaunch(chosen.appId, { intentAction: action, intentPayload: payload });
        // Give newly mounted native/sandboxed app a brief tick to register its handler
        for (let attempt = 0; attempt < 15 && !target; attempt++) {
          target = findLive();
          if (target) break;
          await new Promise((r) => setTimeout(r, 25));
        }
      }
    }

    if (!target) {
      throw new Error(`No application is available to handle intent "${action}".`);
    }
    return target.handler(payload);
  }
}
