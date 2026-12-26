/**
 * Lightweight, bounded Performance Intelligence & Telemetry service for Toolbox.
 *
 * Design principles:
 * - Zero external dependencies; uses standard Performance APIs (`performance.now`,
 *   `PerformanceObserver` when available in browsers).
 * - Strictly bounded ring buffers (max 200 samples per category) so instrumentation
 *   itself can never leak memory.
 * - Zero continuous polling timers in production.
 * - Full `dispose()` disconnecting all observers.
 */

import { createStore, type Store } from '../store';

export type PerfCategory =
  | 'startup'
  | 'lifecycle'
  | 'runtime'
  | 'network'
  | 'storage'
  | 'compiler';

export interface PerfSample {
  name: string;
  category: PerfCategory;
  durationMs: number;
  at: number;
  meta?: Record<string, string | number | boolean>;
}

export interface WebVitalsSnapshot {
  navigationStart?: number;
  domReadyMs?: number;
  fcpMs?: number;
  lcpMs?: number;
  inpMs?: number;
  cls?: number;
  longTaskCount: number;
  maxLongTaskMs: number;
}

export interface NetworkStatsSnapshot {
  requests: number;
  cacheHits: number;
  deduplicated: number;
  errors: number;
  retries: number;
  totalBytes: number;
  avgLatencyMs: number;
}

export interface StorageStatsSnapshot {
  reads: number;
  writes: number;
  deletes: number;
  avgReadMs: number;
  avgWriteMs: number;
}

export interface MemorySnapshot {
  supported: boolean;
  usedJSHeapBytes?: number;
  totalJSHeapBytes?: number;
  jsHeapLimitBytes?: number;
  capturedAt: number;
}

export interface PerformanceBudgetSpec {
  id: string;
  label: string;
  unit: 'ms' | 'kb' | 'count' | 'score';
  baseline: number;
  target: number;
  criticalThreshold: number;
  longTermObjective: number;
}

export interface PerfSnapshot {
  bootPhases: Record<string, number>;
  vitals: WebVitalsSnapshot;
  network: NetworkStatsSnapshot;
  storage: StorageStatsSnapshot;
  memory: MemorySnapshot;
  recentSamples: PerfSample[];
  summaryByMetric: Record<string, { count: number; medianMs: number; p95Ms: number; maxMs: number }>;
}

const MAX_SAMPLES = 200;

export const TOOLBOX_PERFORMANCE_BUDGETS: PerformanceBudgetSpec[] = [
  {
    id: 'entry_js_kb',
    label: 'Initial Entry JS Payload (raw)',
    unit: 'kb',
    baseline: 1418,
    target: 750,
    criticalThreshold: 1450,
    longTermObjective: 350,
  },
  {
    id: 'entry_css_kb',
    label: 'Initial Entry CSS Payload (raw)',
    unit: 'kb',
    baseline: 596,
    target: 200,
    criticalThreshold: 620,
    longTermObjective: 120,
  },
  {
    id: 'boot_total_ms',
    label: 'Kernel + Runtime Boot (warm)',
    unit: 'ms',
    baseline: 40,
    target: 25,
    criticalThreshold: 120,
    longTermObjective: 15,
  },
  {
    id: 'vfs_50_writes_ms',
    label: 'VFS 50 File Writes',
    unit: 'ms',
    baseline: 50,
    target: 20,
    criticalThreshold: 150,
    longTermObjective: 10,
  },
  {
    id: 'window_20_open_ms',
    label: 'Open 20 Windows Batch',
    unit: 'ms',
    baseline: 25,
    target: 12,
    criticalThreshold: 80,
    longTermObjective: 8,
  },
  {
    id: 'loom_20mod_compile_ms',
    label: 'Loom 20-Module Full Compile',
    unit: 'ms',
    baseline: 25,
    target: 15,
    criticalThreshold: 80,
    longTermObjective: 10,
  },
  {
    id: 'long_task_ms',
    label: 'Max Main-Thread Long Task',
    unit: 'ms',
    baseline: 100,
    target: 50,
    criticalThreshold: 200,
    longTermObjective: 35,
  },
  {
    id: 'cls_score',
    label: 'Cumulative Layout Shift (CLS)',
    unit: 'score',
    baseline: 0.05,
    target: 0.02,
    criticalThreshold: 0.1,
    longTermObjective: 0.0,
  },
];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(2));
}

export class PerformanceMonitor {
  readonly store: Store<PerfSnapshot>;
  private readonly samples: PerfSample[] = [];
  private readonly bootPhases: Record<string, number> = {};
  private readonly observers: PerformanceObserver[] = [];
  private vitals: WebVitalsSnapshot = { longTaskCount: 0, maxLongTaskMs: 0 };
  private netStats = {
    requests: 0,
    cacheHits: 0,
    deduplicated: 0,
    errors: 0,
    retries: 0,
    totalBytes: 0,
    totalLatencyMs: 0,
  };
  private storageStats = {
    reads: 0,
    writes: 0,
    deletes: 0,
    totalReadMs: 0,
    totalWriteMs: 0,
  };
  private notifyPending = false;
  private disposed = false;

  constructor() {
    this.store = createStore<PerfSnapshot>(this.buildSnapshot());
    this.attachBrowserObservers();
  }

  private attachBrowserObservers(): void {
    if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;

    try {
      const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (nav) {
        this.vitals.navigationStart = 0;
        if (nav.domContentLoadedEventEnd > 0) {
          this.vitals.domReadyMs = Number(nav.domContentLoadedEventEnd.toFixed(1));
        }
      }
    } catch {
      /* ignore unsupported environments */
    }

    const observe = (type: string, cb: (entries: PerformanceEntryList) => void) => {
      try {
        const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] })
          .supportedEntryTypes;
        if (Array.isArray(supported) && !supported.includes(type)) return;
        const obs = new PerformanceObserver((list) => {
          if (!this.disposed) cb(list.getEntries());
        });
        obs.observe({ type, buffered: true } as PerformanceObserverInit);
        this.observers.push(obs);
      } catch {
        /* ignore unsupported observer types */
      }
    };

    observe('paint', (entries) => {
      for (const e of entries) {
        if (e.name === 'first-contentful-paint') {
          this.vitals.fcpMs = Number(e.startTime.toFixed(1));
          this.schedulePublish();
        }
      }
    });

    observe('largest-contentful-paint', (entries) => {
      const last = entries[entries.length - 1];
      if (last) {
        this.vitals.lcpMs = Number(last.startTime.toFixed(1));
        this.schedulePublish();
      }
    });

    observe('layout-shift', (entries) => {
      let cls = this.vitals.cls ?? 0;
      for (const e of entries as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!e.hadRecentInput && typeof e.value === 'number') {
          cls += e.value;
        }
      }
      this.vitals.cls = Number(cls.toFixed(4));
      this.schedulePublish();
    });

    observe('longtask', (entries) => {
      for (const e of entries) {
        this.vitals.longTaskCount += 1;
        if (e.duration > this.vitals.maxLongTaskMs) {
          this.vitals.maxLongTaskMs = Number(e.duration.toFixed(1));
        }
      }
      this.schedulePublish();
    });

    observe('event', (entries) => {
      for (const e of entries) {
        if (e.duration > (this.vitals.inpMs ?? 0)) {
          this.vitals.inpMs = Number(e.duration.toFixed(1));
        }
      }
      this.schedulePublish();
    });
  }

  private schedulePublish(): void {
    if (this.notifyPending || this.disposed) return;
    this.notifyPending = true;
    queueMicrotask(() => {
      this.notifyPending = false;
      if (!this.disposed) {
        this.store.setState(this.buildSnapshot());
      }
    });
  }

  recordBootPhase(phase: string, durationMs: number): void {
    this.bootPhases[phase] = Number(durationMs.toFixed(2));
    this.record('startup', `boot:${phase}`, durationMs);
  }

  record(
    category: PerfCategory,
    name: string,
    durationMs: number,
    meta?: Record<string, string | number | boolean>,
  ): void {
    if (this.disposed) return;
    this.samples.push({
      category,
      name,
      durationMs: Number(durationMs.toFixed(2)),
      at: Date.now(),
      ...(meta ? { meta } : {}),
    });
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    }
    this.schedulePublish();
  }

  measure<T>(
    category: PerfCategory,
    name: string,
    fn: () => T,
    meta?: Record<string, string | number | boolean>,
  ): T {
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      this.record(category, name, performance.now() - t0, meta);
    }
  }

  async measureAsync<T>(
    category: PerfCategory,
    name: string,
    fn: () => Promise<T>,
    meta?: Record<string, string | number | boolean>,
  ): Promise<T> {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      this.record(category, name, performance.now() - t0, meta);
    }
  }

  recordNetwork(ev: {
    name: string;
    durationMs: number;
    bytes?: number;
    cacheHit?: boolean;
    deduplicated?: boolean;
    error?: boolean;
    retries?: number;
  }): void {
    this.netStats.requests += 1;
    this.netStats.totalLatencyMs += ev.durationMs;
    if (ev.bytes) this.netStats.totalBytes += ev.bytes;
    if (ev.cacheHit) this.netStats.cacheHits += 1;
    if (ev.deduplicated) this.netStats.deduplicated += 1;
    if (ev.error) this.netStats.errors += 1;
    if (ev.retries) this.netStats.retries += ev.retries;
    this.record('network', ev.name, ev.durationMs, {
      ...(ev.cacheHit ? { cacheHit: true } : {}),
      ...(ev.deduplicated ? { deduplicated: true } : {}),
      ...(ev.error ? { error: true } : {}),
    });
  }

  recordStorage(op: 'read' | 'write' | 'delete', durationMs: number): void {
    if (op === 'read') {
      this.storageStats.reads += 1;
      this.storageStats.totalReadMs += durationMs;
    } else if (op === 'write') {
      this.storageStats.writes += 1;
      this.storageStats.totalWriteMs += durationMs;
    } else {
      this.storageStats.deletes += 1;
    }
    this.record('storage', `vfs:${op}`, durationMs);
  }

  captureMemory(): MemorySnapshot {
    const perfWithMem = performance as unknown as {
      memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
    };
    if (perfWithMem?.memory) {
      return {
        supported: true,
        usedJSHeapBytes: perfWithMem.memory.usedJSHeapSize,
        totalJSHeapBytes: perfWithMem.memory.totalJSHeapSize,
        jsHeapLimitBytes: perfWithMem.memory.jsHeapSizeLimit,
        capturedAt: Date.now(),
      };
    }
    return { supported: false, capturedAt: Date.now() };
  }

  buildSnapshot(): PerfSnapshot {
    const grouped = new Map<string, number[]>();
    for (const s of this.samples) {
      let arr = grouped.get(s.name);
      if (!arr) {
        arr = [];
        grouped.set(s.name, arr);
      }
      arr.push(s.durationMs);
    }
    const summaryByMetric: PerfSnapshot['summaryByMetric'] = {};
    for (const [name, vals] of grouped.entries()) {
      const sorted = [...vals].sort((a, b) => a - b);
      summaryByMetric[name] = {
        count: sorted.length,
        medianMs: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        maxMs: Number(sorted[sorted.length - 1]!.toFixed(2)),
      };
    }

    return {
      bootPhases: { ...this.bootPhases },
      vitals: { ...this.vitals },
      network: {
        requests: this.netStats.requests,
        cacheHits: this.netStats.cacheHits,
        deduplicated: this.netStats.deduplicated,
        errors: this.netStats.errors,
        retries: this.netStats.retries,
        totalBytes: this.netStats.totalBytes,
        avgLatencyMs:
          this.netStats.requests > 0
            ? Number((this.netStats.totalLatencyMs / this.netStats.requests).toFixed(2))
            : 0,
      },
      storage: {
        reads: this.storageStats.reads,
        writes: this.storageStats.writes,
        deletes: this.storageStats.deletes,
        avgReadMs:
          this.storageStats.reads > 0
            ? Number((this.storageStats.totalReadMs / this.storageStats.reads).toFixed(2))
            : 0,
        avgWriteMs:
          this.storageStats.writes > 0
            ? Number((this.storageStats.totalWriteMs / this.storageStats.writes).toFixed(2))
            : 0,
      },
      memory: this.captureMemory(),
      recentSamples: this.samples.slice(-50),
      summaryByMetric,
    };
  }

  refresh(): PerfSnapshot {
    const snap = this.buildSnapshot();
    this.store.setState(snap);
    return snap;
  }

  reset(): void {
    this.samples.length = 0;
    this.netStats = {
      requests: 0,
      cacheHits: 0,
      deduplicated: 0,
      errors: 0,
      retries: 0,
      totalBytes: 0,
      totalLatencyMs: 0,
    };
    this.storageStats = { reads: 0, writes: 0, deletes: 0, totalReadMs: 0, totalWriteMs: 0 };
    this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    for (const obs of this.observers) {
      try {
        obs.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.observers.length = 0;
  }
}
