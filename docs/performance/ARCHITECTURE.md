# Toolbox Performance Architecture

**Scope:** Browser Runtime, Desktop & Standard Shells, Virtual File System, Loom Compiler & Language Service, Cloudflare Worker Registry, and WebSocket Signaling  
**Status:** Implemented & Locally Verified (`Batch 1`–`Batch 5`)

---

## 1. Architectural Principles

1. **Measure before optimizing**: Every runtime, compiler, storage, and network optimization is backed by repeatable local benchmarks (`scripts/perf-benchmark.mjs`) and live runtime telemetry (`PerformanceMonitor`).
2. **Code-split along real user navigation boundaries**: Never pull mutually exclusive shells (`DesktopShell`, `StandardShell`, `FirstTimeSetup`, `LoomRegistryPage`) or legacy 398 KB tool stylesheets into the initial boot path.
3. **O(1) incremental state accounting over repeated full scans**: Avoid scanning entire IndexedDB stores or re-parsing unchanged compiler modules on hot write/edit paths.
4. **Fine-grained subscriptions and explicit disposal**: Every shared store supports selector-based subscriptions (`useStoreSelector`), and every persisted store / observer / interval exposes or runs explicit cleanup (`dispose()`).
5. **Security-preserving caching**: Never share cached responses across distinct authenticated identities; never apply public cache headers to authenticated registry reads; never relax sandbox CSP, HostBridge permissions, SHA-256 integrity, or Ed25519 signature verification.

---

## 2. Performance Instrumentation (`PerformanceMonitor`)

**File:** [perf-monitor.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/perf/perf-monitor.ts)  
**Wiring:** [kernel.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/kernel.ts), [main.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/main.tsx), [SystemMonitorApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/system-monitor/SystemMonitorApp.tsx)

### Design
* **Bounded Ring Buffers**: Stores at most `200` samples per named metric and `50` recent samples in `store`, guaranteeing constant memory usage (`O(1)` heap ceiling) across long sessions.
* **Passive Browser Telemetry**: Attaches optional `PerformanceObserver` subscriptions (only when supported by the runtime) for `largest-contentful-paint`, `first-input` / `event`, `layout-shift`, and `longtask` (`>= 50 ms`). All observers are disconnected in `dispose()`.
* **Boot Phase Timings**: `src/main.tsx` records exact `kernelBootMs`, `runtimeBootMs`, `firstRenderMs`, and `totalBootMs` into `kernel.perf` and exposes a read-only inspection surface on `window.__TOOLBOX_PERF__` (`.getSnapshot()`, `.getBudgets()`, `.evaluateBudgets()`).
* **Least-Privilege System Monitor Access**: `SystemCapabilityAccess.perf` is exposed exclusively to the built-in System Monitor app via `src/runtime/lifecycle.ts` (`appId === 'com.toolbox.system-monitor'`) and rendered in its **Performance** tab.

---

## 3. Startup & Code-Splitting Architecture

**Files:** [ToolboxApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/ToolboxApp.tsx), [register-system-apps.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/register-system-apps.ts), [native-host.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/hosts/native-host.tsx)

* **Route & Shell Splitting**: `ToolboxApp.tsx` lazy-loads `DesktopShell`, `StandardShell`, `FirstTimeSetup`, and `LoomRegistryPage` via `React.lazy()` wrapped in `<Suspense>`, subscribing only to `setupCompleted` and `environmentMode` via `useStoreSelector`.
* **Deferred Legacy Tool Foundation**: `register-system-apps.ts` defers importing `./store-tools/legacy-tool-registry` (which pulls `StoreToolSurface` and the `398 KB` `legacy-tool-foundation.css` bundle) until a user actually launches a legacy store tool.
* **Cached Native App Loaders**: `native-host.tsx` caches `React.lazy(loader)` in a module-level `WeakMap` keyed by loader function reference, eliminating redundant Suspense fallbacks when multiple windows of the same native app mount.

---

## 4. State, Rendering & Resource Lifecycle

* **Narrow Store Selectors** ([useStore.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/useStore.ts)): `useStoreSelector(store, selector, isEqual)` skips React state updates whenever the projected slice is equal (`Object.is` by default). Used in:
  * `AppWindowHost.tsx`: subscribes only to `runtime.instancesStore[instanceId]` so launching or closing an unrelated app does not re-render every open window.
  * `Dock.tsx`: subscribes narrowly to pinned apps, window maps, and active workspace ID, computing `windowsByApp`, `runningUnpinned`, and `minimizedWindows` in a single memoized pass.
  * `ToolboxApp.tsx`: subscribes only to `setupCompleted` and `environmentMode`.
* **Persisted Store Cleanup** ([store.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/store.ts)): `createPersistedStore` returns `dispose()` which removes its `window` `storage` event listener, called by `kernel.dispose()` to prevent listener accumulation across hot reloads, tests, and lifecycle restarts.
* **Window Prefs Cache** ([window-manager.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/window-manager/window-manager.ts)): Maintains an in-memory `windowPrefsCache` initialized lazily once from `localStorage`, avoiding repeated `JSON.parse` round-trips on window open and resize completion.
* **Background Timer Gating**:
  * `TopBar.tsx` pauses its 30-second clock interval when `document.hidden` is true via `visibilitychange`, refreshing immediately when visible again.
  * `SystemMonitorApp.tsx` runs its 1-second process polling interval only while the `Processes` tab is active.

---

## 5. Virtual File System (VFS) Storage Architecture

**File:** [vfs-service.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/vfs/vfs-service.ts)

* **O(1) Incremental Quota & Usage Tracking**: Previously, every `writeFile` executed two full `driver.listAll()` IndexedDB scans (`computeUsage()` before write + `refreshUsage()` after write). `VfsService` now updates `totalBytes`, `fileCount`, and `directoryCount` incrementally via `applyUsageDelta()` in `O(1)` time for `writeFile`, `mkdir`, and single-file `delete`.
* **Fallback Recompute Boundaries**: Full `refreshUsage()` scans run only on initial `boot()`, recursive `deleteSubtree()`, and cross-tab `BroadcastChannel` synchronization events.
* **Telemetry**: Read, write, and delete latencies and byte counts are recorded directly into `kernel.perf.recordStorage(...)`.

---

## 6. Auth-Isolated Network Caching (`RequestCache`)

**File:** [request-cache.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/net/request-cache.ts)

* **In-Flight Deduplication**: Concurrent requests sharing `(authScope, key)` coalesce onto a single underlying promise.
* **Auth Isolation**: Cache keys are namespaced by explicit `authScope` (defaulting to `'anon'`), preventing cross-user data leakage across login/logout/account switches. `invalidateScope(authScope)` clears all entries for a user immediately on sign-out.
* **Bounded LRU Eviction**: Hard cap on `maxEntries` (default `128`) and configurable per-entry TTL prevent unbounded heap growth.

---

## 7. Loom Compiler Incremental AST Caching

**Files:** [module-graph.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-core/module-graph.ts), [documents.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-language-service/documents.ts)

* `SourceHost` exposes an optional `getParsed?(filePath: string): { program: Program; diagnostics: Diagnostic[] } | undefined` hook while preserving zero external dependencies inside `packages/lang-core/`.
* `buildModuleGraph()` consults `host.getParsed?.(modId)` before calling `parse(src, modId)`.
* In Developer Studio's Web Worker Language Service, `WorkspaceDocumentStore` caches parsed ASTs per `(path, version)`, so editing 1 file in a 20-module project reuses the cached ASTs of all 19 unchanged modules with identical deterministic compiler output.

---

## 8. Backend & Edge Performance Architecture

**Files:** [server.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-registry/server.ts), [loom-registry.js](file:///Users/Meyiwa/Documents/GitHub/toolbox/worker/loom-registry.js), [server.js](file:///Users/Meyiwa/Documents/GitHub/toolbox/server.js)

* **Immutable Package Archive Caching (`ETag` + `304 Not Modified`)**:
  * `GET /v1/packages/:name/:version/download` emits `ETag: "<sha256-integrity>"` and `Cache-Control: public, max-age=31536000, immutable`.
  * Requests sending a matching `If-None-Match` receive `304 Not Modified` before reading the binary archive from R2, saving both Worker CPU and R2 egress bandwidth.
* **Auth-Safe Public Catalog Caching**:
  * Unauthenticated `GET /v1/packages`, `GET /v1/publishers/:name`, and `GET /v1/publishers/:name/packages` return `Cache-Control: public, max-age=15, stale-while-revalidate=60` and `Vary: Origin, Authorization`.
  * Any request bearing an `Authorization` header receives `Cache-Control: no-store`.
* **Cloudflare Worker Isolate Reuse**: `worker/loom-registry.js` reuses a configured `LoomRegistryServer` instance across requests within the same Worker isolate (rebuilding only if environment config or bindings change), avoiding per-request store initialization and keeping `/v1/metrics` and rate-limit state intact per isolate.
* **WebSocket Signaling Hardening (`server.js`)**:
  * `send()` returns immediately on closed sockets instead of continuing to call `conn.send()`.
  * `publish` serializes broadcast JSON once per fan-out instead of once per subscriber.
  * `conn.on('error', cleanup)` ensures failed sockets release topic subscriptions promptly.
