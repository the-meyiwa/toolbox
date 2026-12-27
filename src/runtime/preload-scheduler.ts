import { preloadLegacyTool } from '@apps/store-tools/legacy-tool-registry';
import { getNativeAppLoader } from './system-manifests';
import { getLegacyToolDefByAppId } from '@apps/store-tools/legacy-tool-catalog';

const USAGE_KEY = 'toolbox.v2.tool_usage_counts';
const MIN_OPENS_FOR_IDLE_PRELOAD = 2;
const MAX_IDLE_PRELOADS = 2;

/**
 * Heavy tool IDs & modules that must NEVER be speculatively preloaded on mobile
 * (only loaded when the user explicitly opens them).
 */
export const HEAVY_DEFERRED_APP_IDS = new Set<string>([
  'com.toolbox.code',
  'com.toolbox.studio',
  'com.toolbox.environments',
  'dev.madselkie.ledger',
  'dev.madselkie.podium',
  'dev.madselkie.interactive-map',
  'dev.madselkie.video-editor',
  'dev.madselkie.video-compressor',
  'dev.madselkie.video-trimmer',
  'dev.madselkie.video-merger',
  'dev.madselkie.3d-lab',
  'dev.madselkie.architecture-editor',
  'dev.madselkie.pdf-editor',
  'dev.madselkie.pdf-ocr',
  'dev.madselkie.pdf-repair',
  'dev.madselkie.pdf-protect',
  'dev.madselkie.pdf-workflow',
  'dev.madselkie.watermark-remover',
  'dev.madselkie.automobile-guide',
  'dev.madselkie.anatomy-explorer',
]);

export interface DeviceNetworkSnapshot {
  saveData: boolean;
  effectiveType: string | null;
  deviceMemoryGb: number | null;
  hidden: boolean;
}

export function readDeviceNetworkSnapshot(): DeviceNetworkSnapshot {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    deviceMemory?: number;
  }) : undefined;
  return {
    saveData: Boolean(nav?.connection?.saveData),
    effectiveType: typeof nav?.connection?.effectiveType === 'string' ? nav.connection.effectiveType : null,
    deviceMemoryGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
    hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden',
  };
}

export function canSpeculativelyPreload(
  tier: 'idle' | 'intent',
  opts: {
    userEnabled: boolean;
    env?: DeviceNetworkSnapshot;
  },
): boolean {
  if (!opts.userEnabled) return false;
  const env = opts.env ?? readDeviceNetworkSnapshot();
  if (env.hidden || env.saveData) return false;
  const slowNet =
    env.effectiveType === 'slow-2g' ||
    env.effectiveType === '2g' ||
    env.effectiveType === '3g';
  if (tier === 'idle') {
    if (slowNet) return false;
    if (env.deviceMemoryGb !== null && env.deviceMemoryGb <= 2) return false;
  }
  return true;
}

function loadUsageCounts(): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveUsageCounts(counts: Record<string, number>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(counts));
  } catch {
    /* ignore storage quota errors */
  }
}

export class PreloadScheduler {
  private readonly loaded = new Set<string>();
  private generation = 0;
  private idleHandle: number | null = null;
  private usageCounts: Record<string, number> = loadUsageCounts();

  constructor(
    private readonly loaders: {
      preloadLegacy?: (legacyId: string) => void | Promise<unknown>;
      preloadNative?: (appId: string) => Promise<unknown> | void;
      getEnv?: () => DeviceNetworkSnapshot;
    } = {},
  ) {}

  recordToolOpen(appId: string): number {
    const next = (this.usageCounts[appId] ?? 0) + 1;
    this.usageCounts = { ...this.usageCounts, [appId]: next };
    saveUsageCounts(this.usageCounts);
    return next;
  }

  getToolOpenCount(appId: string): number {
    return this.usageCounts[appId] ?? 0;
  }

  isHeavyDeferred(appId: string): boolean {
    return HEAVY_DEFERRED_APP_IDS.has(appId);
  }

  /** Cancels any pending speculative preload work (e.g. on navigation or search change). */
  cancelPending(): void {
    this.generation += 1;
    if (this.idleHandle !== null && typeof globalThis !== 'undefined') {
      const cancelIdle = (globalThis as unknown as { cancelIdleCallback?: (id: number) => void })
        .cancelIdleCallback;
      if (cancelIdle) cancelIdle(this.idleHandle);
      else globalThis.clearTimeout(this.idleHandle);
      this.idleHandle = null;
    }
  }

  /**
   * Tier 1: Schedules idle preload of at most 2 *frequently used* (`>= 2` opens) lightweight tools.
   * Never preloads a tool just because it was opened once, and never preloads heavy libraries.
   */
  scheduleIdleWarmup(
    installedAppIds: readonly string[],
    opts: { userEnabled: boolean },
  ): string[] {
    this.cancelPending();
    const env = this.loaders.getEnv?.() ?? readDeviceNetworkSnapshot();
    if (!canSpeculativelyPreload('idle', { userEnabled: opts.userEnabled, env })) {
      return [];
    }

    const candidates = installedAppIds
      .filter((id) => !this.loaded.has(id) && !this.isHeavyDeferred(id))
      .filter((id) => (this.usageCounts[id] ?? 0) >= MIN_OPENS_FOR_IDLE_PRELOAD)
      .sort((a, b) => (this.usageCounts[b] ?? 0) - (this.usageCounts[a] ?? 0))
      .slice(0, MAX_IDLE_PRELOADS);

    if (candidates.length === 0) return [];

    const token = this.generation;
    const run = () => {
      this.idleHandle = null;
      if (token !== this.generation) return;
      for (const appId of candidates) {
        if (token !== this.generation) return;
        this.preloadSingleApp(appId);
      }
    };

    const reqIdle = (
      globalThis as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (reqIdle) {
      this.idleHandle = reqIdle(run, { timeout: 1500 });
    } else {
      this.idleHandle = globalThis.setTimeout(run, 1200) as unknown as number;
    }
    return candidates;
  }

  /**
   * Tier 2: Preloads a single lightweight tool on explicit user intent (touchstart / top search hit).
   */
  preloadOnIntent(appId: string, opts: { userEnabled: boolean }): boolean {
    if (this.loaded.has(appId) || this.isHeavyDeferred(appId)) return false;
    const env = this.loaders.getEnv?.() ?? readDeviceNetworkSnapshot();
    if (!canSpeculativelyPreload('intent', { userEnabled: opts.userEnabled, env })) {
      return false;
    }
    this.preloadSingleApp(appId);
    return true;
  }

  private preloadSingleApp(appId: string): void {
    if (this.loaded.has(appId) || this.isHeavyDeferred(appId)) return;
    this.loaded.add(appId);
    const legacyDef = getLegacyToolDefByAppId(appId);
    if (legacyDef) {
      if (this.loaders.preloadLegacy) {
        void Promise.resolve(this.loaders.preloadLegacy(legacyDef.legacyId)).catch(() => {});
      } else {
        preloadLegacyTool(legacyDef.legacyId);
      }
      return;
    }
    if (this.loaders.preloadNative) {
      void Promise.resolve(this.loaders.preloadNative(appId)).catch(() => {});
      return;
    }
    const nativeLoader = getNativeAppLoader(appId);
    if (nativeLoader) {
      void nativeLoader().catch(() => {});
    }
  }
}
