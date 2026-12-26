import { describe, expect, it, vi } from 'vitest';
import { EventBus, type KernelEvents } from '../../src/kernel/event-bus';
import { RequestCache } from '../../src/kernel/net/request-cache';
import { PerformanceMonitor } from '../../src/kernel/perf/perf-monitor';
import { createPersistedStore } from '../../src/kernel/store';
import { MemoryVfsDriver } from '../../src/kernel/vfs/idb-driver';
import { VfsService } from '../../src/kernel/vfs/vfs-service';
import { buildModuleGraph } from '../../packages/lang-core/module-graph';
import { getStdModuleSignatures } from '../../packages/lang-stdlib/signatures';
import { WorkspaceDocumentStore } from '../../packages/lang-language-service/documents';
import {
  encodeBase64,
  generatePublisherKeyPair,
  HttpRegistryProvider,
  LoomRegistryServer,
  packDeterministicArchive,
  signPackagePublication,
} from '../../packages/lang-registry/index';

describe('Toolbox Performance Governance, Memory Lifecycle & Backend Cache Regression Suite', () => {
  it('bounds PerformanceMonitor sample history and computes accurate summary percentiles', () => {
    const perf = new PerformanceMonitor();
    for (let i = 1; i <= 500; i++) {
      perf.record('runtime', 'op:test', i);
    }
    const snap = perf.refresh();
    expect(snap.recentSamples.length).toBeLessThanOrEqual(50);
    expect(snap.summaryByMetric['op:test']?.count).toBe(200);
    expect(snap.summaryByMetric['op:test']?.maxMs).toBe(500);
    perf.dispose();
  });

  it('maintains byte-exact O(1) VFS usage accounting without full-table listAll scans on writes', async () => {
    const bus = new EventBus<KernelEvents>();
    const driver = new MemoryVfsDriver();
    const listAllSpy = vi.spyOn(driver, 'listAll');
    const perf = new PerformanceMonitor();
    const vfs = new VfsService(bus, driver, undefined, perf);

    await vfs.boot();
    expect(listAllSpy).toHaveBeenCalledTimes(1); // Only initial boot scan

    await vfs.writeFile('/home/Documents/a.txt', 'hello');
    await vfs.writeFile('/home/Documents/b.txt', 'world!!');
    await vfs.writeFile('/home/Documents/a.txt', 'hello world');
    await vfs.delete('/home/Documents/b.txt');

    // Zero additional listAll() scans during writes and single-file delete!
    expect(listAllSpy).toHaveBeenCalledTimes(1);

    const tracked = vfs.usageStore.getState();
    const recomputed = await vfs.getUsage();
    expect(tracked.totalBytes).toBe(recomputed.totalBytes);
    expect(tracked.fileCount).toBe(recomputed.fileCount);
    expect(tracked.directoryCount).toBe(recomputed.directoryCount);
    expect(perf.refresh().storage.writes).toBe(3);

    vfs.dispose();
    perf.dispose();
  });

  it('deduplicates concurrent requests, enforces auth isolation, and bounds RequestCache size', async () => {
    const perf = new PerformanceMonitor();
    const cache = new RequestCache({ maxEntries: 3, defaultTtlMs: 60_000, perf });

    let calls = 0;
    const slowFetch = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return { ok: true, n: calls };
    };

    // 5 concurrent identical requests -> 1 actual network call!
    const results = await Promise.all(
      Array.from({ length: 5 }, () => cache.fetchJson('/v1/packages', slowFetch)),
    );
    expect(calls).toBe(1);
    expect(results.every((r) => r.n === 1)).toBe(true);

    // Subsequent call hits TTL cache
    const cached = await cache.fetchJson('/v1/packages', slowFetch);
    expect(calls).toBe(1);
    expect(cached.n).toBe(1);

    // Auth isolation: user A and user B never share cached entries
    const userA = await cache.fetchJson('/profile', async () => ({ user: 'A' }), { authScope: 'user-a' });
    const userB = await cache.fetchJson('/profile', async () => ({ user: 'B' }), { authScope: 'user-b' });
    expect(userA.user).toBe('A');
    expect(userB.user).toBe('B');

    // Bounded LRU eviction
    await cache.fetchJson('/k1', async () => 1);
    await cache.fetchJson('/k2', async () => 2);
    expect(cache.size()).toBeLessThanOrEqual(3);

    const net = perf.refresh().network;
    expect(net.deduplicated).toBe(4);
    expect(net.cacheHits).toBe(1);
    perf.dispose();
  });

  it('cleans up persisted store storage listeners on dispose()', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const store = createPersistedStore('toolbox.test.perf.disposal', { count: 0 });
    store.setState({ count: 1 });
    store.dispose?.();
    expect(removeSpy).toHaveBeenCalledWith('storage', expect.any(Function));
    removeSpy.mockRestore();
  });

  it('reuses cached ASTs for unchanged modules via SourceHost.getParsed in buildModuleGraph', () => {
    const docs = new WorkspaceDocumentStore();
    docs.loadSnapshot([
      { path: 'src/helper.loom', content: 'pub fn inc(n: Int) -> Int { return n + 1 }\n', version: 1 },
      { path: 'src/main.loom', content: 'use ./helper as h\npub fn main() -> Int { return h.inc(41) }\n', version: 1 },
    ]);

    const getParsedSpy = vi.spyOn(docs, 'getParsed');
    const std = getStdModuleSignatures();
    const g1 = buildModuleGraph('src/main.loom', docs, std);
    expect(g1.diagnostics).toHaveLength(0);
    const helperAst1 = docs.getDocument('src/helper.loom')!.cachedProgram;

    // Edit only src/main.loom -> src/helper.loom AST reference must remain identical (reused!)
    docs.changeDocument('src/main.loom', 'use ./helper as h\npub fn main() -> Int { return h.inc(99) }\n', 2);
    const g2 = buildModuleGraph('src/main.loom', docs, std);
    expect(g2.diagnostics).toHaveLength(0);
    expect(docs.getDocument('src/helper.loom')!.cachedProgram).toBe(helperAst1);
    expect(getParsedSpy).toHaveBeenCalled();
  });

  it('serves ETag/304 on immutable downloads and auth-safe Cache-Control on registry catalog reads', async () => {
    const srv = new LoomRegistryServer({ environment: 'production', allowedOrigins: ['https://tlbox.app'] });
    await srv.seedPublisher({ handle: 'cachebot', displayName: 'Cache Bot', secret: 'cache-secret-12345' });
    const provider = new HttpRegistryProvider({ baseUrl: 'https://tlbox.app', fetchImpl: srv.createFetch() });
    const sess = await provider.login({ handle: 'cachebot', secret: 'cache-secret-12345' });
    const key = await generatePublisherKeyPair('cache-key');
    await provider.registerPublicKey('cachebot', { publicKeySpkiBase64: key.publicKeySpkiBase64 }, sess.token);

    const packed = await packDeterministicArchive('@cachebot/demo', '1.0.0', {
      'project.loom': 'project {\n  name: "@cachebot/demo",\n  version: "1.0.0",\n  target: "library",\n  entry: "src/lib.loom",\n}\n',
      'src/lib.loom': 'pub fn v() -> Int { return 1 }\n',
    });
    const sig = await signPackagePublication(
      {
        packageName: '@cachebot/demo',
        version: '1.0.0',
        publisher: 'cachebot',
        integrity: packed.integrity,
        dependencies: {},
      },
      key,
    );
    await provider.publishVersion(
      {
        name: '@cachebot/demo',
        version: '1.0.0',
        description: 'Cache header test',
        entry: 'src/lib.loom',
        target: 'library',
        license: 'MIT',
        dependencies: {},
        integrity: packed.integrity,
        archiveBase64: encodeBase64(packed.bytes),
        signature: sig,
      },
      sess.token,
    );

    // Public catalog read gets short-TTL public cache header
    const pubList = await srv.handleRequest(new Request('https://tlbox.app/v1/packages'));
    expect(pubList.status).toBe(200);
    expect(pubList.headers.get('cache-control')).toContain('public');

    // Authenticated catalog read gets strict no-store
    const authList = await srv.handleRequest(
      new Request('https://tlbox.app/v1/packages', {
        headers: { Authorization: `Bearer ${sess.token}` },
      }),
    );
    expect(authList.status).toBe(200);
    expect(authList.headers.get('cache-control')).toBe('no-store');

    // Download returns ETag and supports 304 Not Modified on If-None-Match
    const dl1 = await srv.handleRequest(new Request('https://tlbox.app/v1/packages/%40cachebot%2Fdemo/1.0.0/download'));
    expect(dl1.status).toBe(200);
    const etag = dl1.headers.get('etag');
    expect(etag).toBe(`"${packed.integrity}"`);

    const dl304 = await srv.handleRequest(
      new Request('https://tlbox.app/v1/packages/%40cachebot%2Fdemo/1.0.0/download', {
        headers: { 'If-None-Match': etag! },
      }),
    );
    expect(dl304.status).toBe(304);
    expect(dl304.headers.get('etag')).toBe(etag);
  });
});
