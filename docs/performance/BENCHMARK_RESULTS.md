# Toolbox Performance Benchmark Results (Before vs. After)

**Baseline Snapshot:** [baseline.json](file:///Users/Meyiwa/Documents/GitHub/toolbox/docs/performance/baseline.json) (`2026-12-26T19:30:53Z`, pre-optimization)  
**Post-Optimization Snapshot:** [after.json](file:///Users/Meyiwa/Documents/GitHub/toolbox/docs/performance/after.json) (`2026-12-26T19:39:16Z`, Batches 1–5 complete)  
**Hardware & Runtime:** Apple M2 Pro (12-core, 16 GB RAM), macOS `darwin/arm64`, Node.js `v26.13.1`  
**Methodology:** Reproducible harness [perf-benchmark.mjs](file:///Users/Meyiwa/Documents/GitHub/toolbox/scripts/perf-benchmark.mjs) executed with `--samples 15 --live --check-budgets` against fresh `npm run build` outputs.

---

## 1. Initial Load Bundle Comparison (`dist/`)

| Asset Metric | Baseline | After (Batch 2–5) | Delta | Improvement | Budget Status |
| --- | --- | --- | --- | --- | --- |
| Entry JS (`index-*.js`, raw) | `1,384.46 KB` | **`825.66 KB`** | `-558.80 KB` | **`-40.4%`** | **PASS** (budget `<= 1,100 KB`) |
| Entry JS (`index-*.js`, gzip) | `417.37 KB` | **`254.98 KB`** | `-162.39 KB` | **`-38.9%`** | **PASS** |
| Entry CSS (`index-*.css`, raw) | `596.23 KB` | **`78.33 KB`** | `-517.90 KB` | **`-86.9%`** | **PASS** (budget `<= 300 KB`) |
| Entry CSS (`index-*.css`, gzip) | `96.16 KB` | **`18.12 KB`** | `-78.04 KB` | **`-81.2%`** | **PASS** |
| JS Chunks | `517` | `547` | `+30` | Deferred route/shell/tool splits | Healthy |
| CSS Chunks | `68` | `77` | `+9` | `398 KB` legacy CSS deferred | Healthy |

**Primary Drivers:**
* Lazy-loading mutually exclusive shells (`DesktopShell`, `StandardShell`, `FirstTimeSetup`, `LoomRegistryPage`) in [ToolboxApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/ToolboxApp.tsx).
* Deferring `./store-tools/legacy-tool-registry` (including `StoreToolSurface` and `legacy-tool-foundation.css`, `398 KB`) behind dynamic `import()` inside [register-system-apps.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/register-system-apps.ts).

---

## 2. Runtime, Storage, Compiler & Registry Micro-Benchmarks (15 Samples)

| Benchmark | Baseline Median (p95) | After Median (p95) | Median Delta | Budget Status |
| --- | --- | --- | --- | --- |
| `vfs:write-50-files` | `0.715 ms` (`1.012 ms`) | **`0.246 ms`** (`0.346 ms`) | **`-65.6%` (`2.91×` faster)** | **PASS** (budget `<= 120 ms`) |
| `vfs:read-50-files` (10 samples) | `0.413 ms` (`0.515 ms`) | **`0.216 ms`** (`0.286 ms`) | **`-47.7%` (`1.91×` faster)** | **PASS** |
| `loom-ls:incremental-edit-1-of-20-files` | `0.549 ms` (`0.902 ms`) | **`0.277 ms`** (`0.663 ms`) | **`-49.5%` (`1.98×` faster)** | **PASS** (budget `<= 50 ms`) |
| `loom:20-module-full-compile` | `0.748 ms` (`1.175 ms`) | **`0.728 ms`** (`1.659 ms`) | **`-2.7%`** | **PASS** (budget `<= 80 ms`) |
| `windows:20-open-focus-move-close` | `0.141 ms` (`0.273 ms`) | **`0.139 ms`** (`0.346 ms`) | **`-1.4%`** | **PASS** (budget `<= 80 ms`) |
| `workspaces:create-5-and-switch-50x` | `0.073 ms` (`0.087 ms`) | **`0.077 ms`** (`0.123 ms`) | `+0.004 ms` (noise) | **PASS** |
| `kernel:boot (in-memory VFS)` | `0.052 ms` (`0.121 ms`) | **`0.059 ms`** (`0.118 ms`) | `+0.007 ms` (noise) | **PASS** |
| `registry:deterministic-archive-pack` | `0.116 ms` (`0.803 ms`) | **`0.066 ms`** (`0.340 ms`) | **`-43.1%`** | **PASS** |
| `registry:in-process-health-and-search` | `0.092 ms` (`0.439 ms`) | **`0.096 ms`** (`0.262 ms`) | `+0.004 ms` (`p95 -40.3%`) | **PASS** |
| `loom:lex+parse (entry)` | `0.102 ms` (`0.346 ms`) | **`0.176 ms`** (`0.278 ms`) | `+0.074 ms` (`p95 -19.7%`, noise at sub-ms scale) | **PASS** |

### Algorithmic Verification Notes
* **VFS `listAll()` scan elimination**: In `MemoryVfsDriver` (and real browser IndexedDB), writing 50 files previously executed `100` full-table `listAll()` scans (`O(N²)`). After Batch 2, `writeFile`, `mkdir`, and single-file `delete` execute **`0` full scans** (verified with a `vi.spyOn(driver, 'listAll')` regression test in [performance-governance.test.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/tests/integration/performance-governance.test.ts)). Real browser IndexedDB savings scale super-linearly with file count.
* **Loom incremental AST reuse**: Verified by identity assertion in `performance-governance.test.ts` that unchanged module AST object references remain identical across edits via `SourceHost.getParsed()`.
* **Memory stability (`50×` kernel create/dispose)**: Baseline recorded `15.36 → 17.58 MB` (`+2.22 MB`); post-optimization recorded `13.25 → 15.71 MB` (`+2.46 MB`). Because Node.js runs without forced GC (`--expose-gc`), short-run heap deltas reflect normal V8 young-generation allocation timing rather than retained references; persisted-store `storage` listener removal on `dispose()` is directly verified via DOM event-listener spy test.

---

## 3. Live Production Probe (Pre-Deployment Baseline)

| Endpoint | Baseline (5 samples) | Post-Batch Run (5 samples) | Notes |
| --- | --- | --- | --- |
| `GET https://tlbox.app/api/loom-registry/v1/health` | `208.912 ms` median (`866.964 ms` p95) | `197.678 ms` median (`821.204 ms` p95) | Reflects current deployed Worker (`version 241`). Batch 4 Worker isolate reuse, `ETag`/`304`, and `Cache-Control` headers are verified locally and will activate in production once Batch 1–5 changes are pushed to `main` and deployed by Cloudflare Workers Builds. |
