# Toolbox Performance Audit & Prioritized Bottleneck Report

**Date:** 2026-12-26  
**Baseline Snapshot:** `docs/performance/baseline.json`  
**Test Environment:** Apple M2 Pro (12-core, 16 GB RAM), macOS `darwin/arm64`, Node `v26.13.1`

---

## 1. Executive Summary of Baseline Measurements

| Metric | Baseline (Pre-Optimization) | Severity |
| --- | --- | --- |
| Initial Entry JS (`dist/assets/index-*.js`) | **1,384.46 KB raw / 417.37 KB gzip** | **P0 — Critical** |
| Initial Entry CSS (`dist/assets/index-*.css`) | **596.23 KB raw / 96.16 KB gzip** | **P0 — Critical** |
| Static modules reachable from `src/main.tsx` | **179 files (2,730 KB raw source)** | **P0 — Critical** |
| VFS 50 File Writes (`MemoryVfsDriver`) | **0.715 ms** (2× O(N) full-table scan per write = 100 scans) | **P0 — Critical (Browser IDB)** |
| Loom 20-Module Full Compile | **0.748 ms median / 1.175 ms p95** | **P1 — High** |
| Loom Language Service Incremental Edit (1/20 files) | **0.549 ms median / 0.902 ms p95** (re-parses all 19 unchanged files) | **P1 — High** |
| Kernel Boot (in-memory VFS) | **0.052 ms median / 0.121 ms p95** | Healthy |
| Window Manager (20 open+focus+move+resize+close) | **0.141 ms median / 0.273 ms p95** | Healthy (CPU); React re-renders P1 |
| Live Production Registry `/v1/health` | **208.9 ms median / 866.9 ms cold p95** | **P1 — High (Edge Caching)** |
| 50× Kernel Create/Dispose Heap Delta | **+2.22 MB** (uncleaned `window.addEventListener('storage')`) | **P1 — High** |

---

## 2. Prioritized Bottlenecks & Root Causes

### P0-1: Oversized Initial Entry Bundle (1.38 MB JS + 596 KB CSS)
* **Files**: `src/shell/ToolboxApp.tsx`, `src/apps/store-tools/legacy-tool-registry.tsx`, `src/apps/register-system-apps.ts`, `src/shell/StandardShell.tsx`
* **Root Cause**:
  1. `ToolboxApp.tsx` eagerly imports all four mutually exclusive top-level surfaces: `DesktopShell` (54 KB + `shell.css` 35 KB + `viewer.css` 68 KB), `StandardShell` (103 KB + `standard.css` 37 KB + `install-app.css` 31 KB + `devices/db.js` 61 KB + `mind-kinds.js` 53 KB), `FirstTimeSetup` (46 KB + `setup.css` 32 KB), and `LoomRegistryPage` (53 KB + `packages/lang-registry/`).
  2. `register-system-apps.ts` eagerly imports `legacy-tool-registry.tsx` → `StoreToolSurface.tsx` → **`legacy-tool-foundation.css` (398 KB CSS)** on initial boot even before any legacy tool is opened!
* **Fix (Batch 2)**: Lazy-load `DesktopShell`, `StandardShell`, `FirstTimeSetup`, and `LoomRegistryPage` via `React.lazy()` in `ToolboxApp.tsx`; decouple `StoreToolSurface` (and its 398 KB CSS) behind a dynamic `import('./StoreToolSurface')` so it loads ONLY when a user actually opens a legacy store tool!

### P0-2: O(N²) Full-Table VFS Scans on Every Write/Mkdir/Delete
* **File**: `src/kernel/vfs/vfs-service.ts`
* **Root Cause**: `writeFile()` calls `await this.computeUsage()` (full `listAll()` scan across IndexedDB) before writing, and THEN calls `await this.refreshUsage()` (a SECOND full `listAll()` scan) after writing. Writing `N` files performs `2N` full IndexedDB scans.
* **Fix (Batch 2)**: Maintain incremental `totalBytes`, `fileCount`, and `directoryCount` directly from the booted `usageStore` in `O(1)` per mutation (recomputing full scans only on `boot()`, `deleteSubtree()`, and cross-tab `BroadcastChannel` sync), and record storage timings into `kernel.perf`.

### P1-1: Broad Unselective Store Subscriptions Causing Cascading React Re-renders
* **Files**: `src/shell/useStore.ts`, `src/runtime/hosts/AppWindowHost.tsx`, `src/shell/TopBar.tsx`, `src/shell/Dock.tsx`, `src/runtime/hosts/native-host.tsx`
* **Root Cause**:
  1. `useStore()` has no selector API, forcing `AppWindowHost` to re-render EVERY open window whenever ANY other app instance opens/closes/changes status.
  2. `NativeHost` calls `useMemo(() => lazy(loader), [loader])` per mounted instance rather than caching the lazy component once per loader, causing redundant Suspense flashes when opening multiple windows of the same app.
  3. `SystemMonitorApp` ran a 1-second `setInterval` even when the `Processes` tab was inactive (fixed in Batch 1).
* **Fix (Batch 2 & Batch 3)**: Add `useStoreSelector(store, selector, isEqual)` in `src/shell/useStore.ts`; narrow `AppWindowHost` to subscribe ONLY to `instances[instanceId]`; cache `lazy(loader)` at module level in `native-host.tsx`; memoize expensive derived lists in `Dock.tsx` and `TopBar.tsx`.

### P1-2: Synchronous `localStorage.setItem` & Uncleaned `storage` Listeners
* **Files**: `src/kernel/store.ts`, `src/kernel/window-manager/window-manager.ts`
* **Root Cause**:
  1. `createPersistedStore` attaches an anonymous `window.addEventListener('storage', ...)` listener with no disposal path and synchronously runs `localStorage.setItem(key, JSON.stringify(state))` on every `setState`.
  2. `WindowManager.saveWindowPref()` parses and re-serializes `toolbox.v2.window_prefs` on every resize completion instead of maintaining an in-memory cache.
* **Fix (Batch 2 & Batch 3)**: Add optional `dispose()` on persisted stores + microtask/debounced write coalescing option + in-memory cache for `window_prefs`.

### P1-3: Loom Module Graph Re-Parses Unchanged Modules on Every Incremental Edit
* **Files**: `packages/lang-core/module-graph.ts`, `packages/lang-language-service/service.ts`
* **Root Cause**: `buildModuleGraph()` calls `parse(src, modId)` unconditionally for every file in the dependency graph on every keystroke/edit, even though `WorkspaceDocumentStore` ALREADY caches parsed ASTs per `(path, version)`!
* **Fix (Batch 3)**: Add an optional `getParsed?(filePath: string)` hook on `SourceHost` and implement it in `WorkspaceDocumentStore` so `buildModuleGraph()` reuses cached parsed ASTs for all unchanged modules while keeping output 100% deterministic!

### P1-4: Cloudflare Worker Registry Read Latency & Repeated `listPackages()` Scans
* **Files**: `worker/loom-registry.js`, `packages/lang-registry/server.ts`, `packages/lang-registry/d1-store.ts`, `server.js`
* **Root Cause**:
  1. Public read-only registry endpoints (`/v1/packages`, `/v1/packages/:name`, `/v1/publishers`, `/v1/advisories`) emit no `Cache-Control` headers, forcing every public read to hit D1 fresh (200–250ms round-trip).
  2. `GET /v1/packages/:name/:version/download` serves immutable archives without `ETag` / `If-None-Match` (`304 Not Modified`) support.
  3. `LoomRegistryServer` instantiates a new `D1RegistryMetadataStore` + `LoomRegistryServer` per Worker request cleanly, and `server.js` WebSocket signaling `send()` lacked early-return on closed sockets (`conn.close()` followed by `conn.send()`).
* **Fix (Batch 4)**: Add safe short-TTL `Cache-Control: public, max-age=15, stale-while-revalidate=60` on public unauthenticated catalog reads, `ETag` + `304 Not Modified` on immutable package downloads, strict `Cache-Control: no-store` on all authenticated routes, and WebSocket `send()` early-return + idle cleanup hardening in `server.js`.

---

## 3. Initial Performance Budgets

| Budget ID | Metric | Baseline | Initial Target | Critical Threshold | Long-Term Objective |
| --- | --- | --- | --- | --- | --- |
| `entry_js_kb` | Entry JS (raw) | 1,384.5 KB | ≤ 800 KB | 1,100 KB | ≤ 350 KB |
| `entry_css_kb` | Entry CSS (raw) | 596.2 KB | ≤ 200 KB | 300 KB | ≤ 120 KB |
| `vfs_50_writes_ms` | VFS 50 writes (median) | 0.715 ms | ≤ 0.35 ms | 120 ms | ≤ 0.25 ms |
| `window_20_open_ms` | 20 windows lifecycle | 0.141 ms | ≤ 0.15 ms | 80 ms | ≤ 0.10 ms |
| `loom_20mod_compile_ms` | Loom 20-mod compile | 0.748 ms | ≤ 0.75 ms | 80 ms | ≤ 0.50 ms |
| `loom_ls_inc_ms` | Loom LS incremental edit | 0.549 ms | ≤ 0.30 ms | 50 ms | ≤ 0.20 ms |
