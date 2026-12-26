/**
 * Bounded, auth-isolated in-flight request deduplication & TTL response cache.
 *
 * Security invariants:
 * - Never caches authenticated responses unless an explicit `authScope` key (e.g. userId)
 *   is included in the cache key.
 * - Strictly bounded LRU-style eviction (`maxEntries`, default 128) so memory cannot grow unbounded.
 * - Supports explicit invalidation by exact key or prefix and full `clear()`.
 */

import type { PerformanceMonitor } from '../perf/perf-monitor';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  bytes: number;
}

export interface RequestCacheOptions {
  maxEntries?: number;
  defaultTtlMs?: number;
  perf?: PerformanceMonitor;
}

export class RequestCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly perf?: PerformanceMonitor;

  constructor(opts: RequestCacheOptions = {}) {
    this.maxEntries = opts.maxEntries ?? 128;
    this.defaultTtlMs = opts.defaultTtlMs ?? 30_000;
    this.perf = opts.perf;
  }

  private evictIfNeeded(): void {
    const now = Date.now();
    for (const [k, v] of this.entries) {
      if (v.expiresAt <= now) this.entries.delete(k);
    }
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  async fetchJson<T>(
    key: string,
    fetcher: () => Promise<T>,
    opts: { ttlMs?: number; authScope?: string; bypassCache?: boolean } = {},
  ): Promise<T> {
    const scopedKey = opts.authScope ? `${opts.authScope}::${key}` : `public::${key}`;
    const ttlMs = opts.ttlMs ?? this.defaultTtlMs;

    if (!opts.bypassCache && ttlMs > 0) {
      const hit = this.entries.get(scopedKey);
      if (hit && hit.expiresAt > Date.now()) {
        // Refresh insertion order (LRU)
        this.entries.delete(scopedKey);
        this.entries.set(scopedKey, hit);
        this.perf?.recordNetwork({ name: key, durationMs: 0, bytes: hit.bytes, cacheHit: true });
        return hit.value as T;
      }
      if (hit) this.entries.delete(scopedKey);
    }

    const existing = this.inflight.get(scopedKey);
    if (existing) {
      const t0 = performance.now();
      const val = (await existing) as T;
      this.perf?.recordNetwork({ name: key, durationMs: performance.now() - t0, deduplicated: true });
      return val;
    }

    const t0 = performance.now();
    const promise = (async () => {
      try {
        const val = await fetcher();
        const approxBytes = typeof val === 'string' ? val.length : JSON.stringify(val ?? null).length;
        if (ttlMs > 0) {
          this.evictIfNeeded();
          this.entries.set(scopedKey, { value: val, expiresAt: Date.now() + ttlMs, bytes: approxBytes });
        }
        this.perf?.recordNetwork({ name: key, durationMs: performance.now() - t0, bytes: approxBytes });
        return val;
      } catch (err) {
        this.perf?.recordNetwork({ name: key, durationMs: performance.now() - t0, error: true });
        throw err;
      } finally {
        this.inflight.delete(scopedKey);
      }
    })();

    this.inflight.set(scopedKey, promise);
    return promise;
  }

  invalidate(prefixOrKey?: string): void {
    if (!prefixOrKey) {
      this.entries.clear();
      return;
    }
    for (const k of this.entries.keys()) {
      if (k === prefixOrKey || k.endsWith(`::${prefixOrKey}`) || k.includes(prefixOrKey)) {
        this.entries.delete(k);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }
}
