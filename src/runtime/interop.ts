import { extname } from '@kernel/vfs/path';
import type { AppRegistry } from './app-registry';
import type { InstalledAppRecord } from './manifest';

export type IntentHandlerFn = (payload: unknown) => unknown | Promise<unknown>;

interface RegisteredIntentHandler {
  instanceId: string;
  appId: string;
  action: string;
  handler: IntentHandlerFn;
}

export class InteropService {
  private readonly handlers: RegisteredIntentHandler[] = [];

  constructor(
    private readonly registry: AppRegistry,
    private readonly onEnsureLaunch?: (appId: string, args?: Record<string, unknown>) => Promise<{ instanceId: string }>,
  ) {}

  getAppsForFile(filePath: string): InstalledAppRecord[] {
    const ext = extname(filePath);
    const enabled = this.registry.list({ includeDisabled: false });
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
        matches.push({ rec, priority: bestPriority });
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
