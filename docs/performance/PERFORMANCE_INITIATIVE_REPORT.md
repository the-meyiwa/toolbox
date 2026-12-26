# Toolbox Full-Stack Performance Initiative — Final Report

**Programme:** Batches 0–5 (Loom Phase 7 Release Closure + Full-Stack Performance, Reliability & Efficiency Programme)  
**Date:** 2026-12-26  
**Baseline Commit:** `1f5c806c` (`main`, post-Batch 0 CI verification)  
**Verification Status:** All Batches 0–5 implemented and verified locally (`46/46` non-skipped test files, `233/233` passing tests, `0` TS errors, all performance budgets passing); Batch 0 cross-platform CI & GitHub Release `loom-v0.7.0` verified live; public npm publish blocked solely by missing owner `NPM_TOKEN`; Batch 1–5 changes ready for push/deployment.

---

## 1. Executive Summary

This programme executed six sequential engineering batches across Toolbox and Loom:

1. **Batch 0 (Loom Phase 7 Closure)** resolved Windows `cmd.exe` quoting defects in clean-room verifiers and `release-loom-cli.yml` secret gating, verified Ubuntu Node 20/22 + Windows Node 22 in GitHub Actions (run `51996918744`), published **GitHub Release `loom-v0.7.0`** with exact SHA-256 checksums, updated Homebrew and Scoop manifests, and clean-room verified direct installation from the live release tarball URL.
2. **Batch 1 (Performance Intelligence & Baseline)** established real runtime instrumentation (`PerformanceMonitor`, System Monitor **Performance** tab, `window.__TOOLBOX_PERF__`), an automated benchmark + CI budget harness (`scripts/perf-benchmark.mjs`), an untouched baseline (`docs/performance/baseline.json`), and a prioritized bottleneck audit (`docs/performance/PERFORMANCE_AUDIT.md`).
3. **Batch 2 (Core Platform Performance)** cut initial entry JS by **`-40.4%`** (`1,384.46 KB` → **`825.66 KB`** raw; `417.37 KB` → **`254.98 KB`** gzip) and initial entry CSS by **`-86.9%`** (`596.23 KB` → **`78.33 KB`** raw; `96.16 KB` → **`18.12 KB`** gzip), replaced `O(N²)` VFS full-table scans with `O(1)` incremental accounting (**`-65.6%`** 50-file write latency), introduced `useStoreSelector`, cached `NativeHost` lazy loaders, added persisted-store `dispose()`, and created auth-isolated `RequestCache`.
4. **Batch 3 (App Experience & Developer Tools)** added incremental AST reuse (`SourceHost.getParsed`) to `packages/lang-core/module-graph.ts` (**`-49.5%`** incremental 1-of-20 file edit latency in the Loom Language Service), added an in-memory `WindowManager` prefs cache, narrowed `Dock` selectors with single-pass workspace grouping, and paused the `TopBar` clock when the browser tab is hidden.
5. **Batch 4 (Backend & Production Infrastructure)** added `ETag` + `304 Not Modified` short-circuiting on immutable Loom Registry downloads (skipping R2 reads on cache hits), auth-safe `Cache-Control` headers (`public, max-age=15, stale-while-revalidate=60` unauthenticated; strict `no-store` when `Authorization` is present), Cloudflare Worker isolate reuse in `worker/loom-registry.js`, and WebSocket broadcast serialization + closed-socket/error cleanup fixes in `server.js`.
6. **Batch 5 (Governance, Regression Tests & Documentation)** added 6 performance governance regression tests (`tests/integration/performance-governance.test.ts`), enforced `npm run perf:check` in `.github/workflows/ci.yml`, verified the full test/build/benchmark/isolation pipeline, and authored the complete `docs/performance/` documentation suite.

---

## 2. Explicit Status Breakdown

| Deliverable | Status | Evidence |
| --- | --- | --- |
| Batch 0: Cross-platform Loom CI (`ubuntu` Node 20 & 22, `windows` Node 22) | **Verified in CI** | GitHub Actions run `51996918744` on `1f5c806c` passed (`28s`, `27s`, `1m28s`). macOS verified locally (`darwin/arm64`). |
| Batch 0: GitHub Release `loom-v0.7.0` + Homebrew/Scoop SHA-256 manifests | **Deployed to production & Verified** | Live at `https://github.com/the-meyiwa/toolbox/releases/tag/loom-v0.7.0`; clean-room install from live tarball verified (`Hello, World!`). |
| Batch 0: Public npm publish (`@madselkie/loom@0.7.0`) | **Blocked (External Credential)** | `gh secret list` has no `NPM_TOKEN`; local `npm whoami` returns `ENEEDAUTH`. |
| Batch 1: `PerformanceMonitor`, System Monitor tab, `perf-benchmark.mjs`, `baseline.json` | **Implemented & Locally verified** | Verified via unit/integration tests, `npm run build`, and `docs/performance/baseline.json`. |
| Batch 2: Shell/Legacy splitting, O(1) VFS, `useStoreSelector`, `RequestCache`, `dispose()` | **Implemented & Locally verified** | Entry JS `-40.4%`, Entry CSS `-86.9%`, VFS 50 writes `-65.6%`, `0` extra `listAll()` scans. |
| Batch 3: Loom `SourceHost.getParsed`, `WindowManager` prefs cache, `Dock` & `TopBar` | **Implemented & Locally verified** | Loom LS incremental edit `-49.5%`, unchanged AST identity verified by regression test. |
| Batch 4: Registry `ETag`/`304`, auth-safe `Cache-Control`, Worker isolate reuse, `server.js` WS fixes | **Implemented & Locally verified (Awaiting Push for Prod Deploy)** | Verified by `performance-governance.test.ts`; live Cloudflare Worker updates once Batch 1–5 changes are pushed to `main`. |
| Batch 5: CI `perf:check` gate, 6 regression tests, docs (`ARCHITECTURE`, `BENCHMARK_RESULTS`, `ENGINEERING_GUIDE`) | **Implemented & Locally verified** | All budgets passed (`docs/performance/after.json`); CI job wired in `.github/workflows/ci.yml`. |

---

## 3. Key Before vs. After Improvements

| Area | Before (`baseline.json`) | After (`after.json`) | Improvement |
| --- | --- | --- | --- |
| Entry JS (raw / gzip) | `1,384.46 KB` / `417.37 KB` | **`825.66 KB` / `254.98 KB`** | **`-40.4%` raw / `-38.9%` gzip** |
| Entry CSS (raw / gzip) | `596.23 KB` / `96.16 KB` | **`78.33 KB` / `18.12 KB`** | **`-86.9%` raw / `-81.2%` gzip** |
| VFS 50 writes (median / p95) | `0.715 ms` / `1.012 ms` (`100` full scans) | **`0.246 ms` / `0.346 ms`** (`0` extra scans) | **`-65.6%` (`2.91×` faster)** |
| VFS 50 reads (median / p95) | `0.413 ms` / `0.515 ms` | **`0.216 ms` / `0.286 ms`** | **`-47.7%` (`1.91×` faster)** |
| Loom LS incremental edit (1/20 files) | `0.549 ms` / `0.902 ms` | **`0.277 ms` / `0.663 ms`** | **`-49.5%` (`1.98×` faster)** |
| Registry archive pack (median / p95) | `0.116 ms` / `0.803 ms` | **`0.066 ms` / `0.340 ms`** | **`-43.1%`** |

See [BENCHMARK_RESULTS.md](file:///Users/Meyiwa/Documents/GitHub/toolbox/docs/performance/BENCHMARK_RESULTS.md) for the full comparison table.

---

## 4. Files Created & Modified (Batches 1–5)

### Created
* `src/kernel/perf/perf-monitor.ts` — Bounded `PerformanceMonitor`, passive Web Vitals/longtask observers, `TOOLBOX_PERFORMANCE_BUDGETS`, `dispose()`.
* `src/kernel/net/request-cache.ts` — Bounded, auth-isolated in-flight deduplicating `RequestCache`.
* `scripts/perf-benchmark.mjs` — Repeatable local benchmark runner, `dist/` bundle analyzer, live probe, and CI budget enforcer.
* `tests/integration/performance-governance.test.ts` — 6 regression tests covering monitoring bounds, O(1) VFS accounting, `RequestCache` auth isolation/dedup, persisted-store disposal, Loom AST reuse, and Registry `ETag`/`304`/`Cache-Control`.
* `docs/performance/{baseline.json,after.json,PERFORMANCE_AUDIT.md,ARCHITECTURE.md,BENCHMARK_RESULTS.md,ENGINEERING_GUIDE.md,PERFORMANCE_INITIATIVE_REPORT.md}`.

### Modified
* **Startup & Shell**: `src/main.tsx`, `src/shell/ToolboxApp.tsx`, `src/shell/useStore.ts`, `src/shell/Dock.tsx`, `src/shell/TopBar.tsx`, `src/apps/register-system-apps.ts`, `src/apps/system-monitor/SystemMonitorApp.tsx`.
* **Kernel & Runtime**: `src/kernel/kernel.ts`, `src/kernel/store.ts`, `src/kernel/vfs/vfs-service.ts`, `src/kernel/window-manager/window-manager.ts`, `src/sdk/types.ts`, `src/runtime/lifecycle.ts`, `src/runtime/hosts/AppWindowHost.tsx`, `src/runtime/hosts/native-host.tsx`.
* **Loom Compiler & Registry Backend**: `packages/lang-core/module-graph.ts`, `packages/lang-registry/server.ts`, `worker/loom-registry.js`, `server.js`.
* **CI, Packaging & Tests**: `.github/workflows/ci.yml`, `package.json`, `distribution/homebrew/loom.rb`, `distribution/scoop/loom.json`, `tests/integration/first-time-setup.test.tsx`, `tests/integration/system-apps.test.tsx`, `docs/language/PHASE_7_REPORT.md`, `docs/language/ROADMAP.md`.

---

## 5. Verification & Security Summary

| Verification Gate | Result |
| --- | --- |
| TypeScript (`npx tsc --noEmit`) | **0 errors** |
| Vitest (`--exclude tests/integration/linux-environment.test.ts`) | **46 passed / 1 skipped (47 files); 233 passed / 9 skipped (242 tests); 0 failures** |
| Production Build (`npm run build`) | **Passed (16.50s)** |
| Performance Budget Gate (`perf-benchmark.mjs --check-budgets`) | **All budgets PASSED** |
| Clean-Room Standalone CLI (`npm run loom:verify`) | **PASSED (`darwin/arm64`, Node `v26.13.1`)** |
| Package Isolation (`grep` checks across `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox`, `lang-registry`) | **0 violations** |

### Documented Pre-Existing Skipped Tests
* `tests/integration/daytona-linux.test.ts` (9 skipped): Requires external `DAYTONA_API_KEY`.
* `tests/integration/linux-environment.test.ts` (excluded, matching CI): Requires local Docker/Linux container runtime.

### Security Boundaries Verified Intact
* No weakening of Supabase auth, PostgreSQL/D1 RLS/authorization, sandbox iframe CSP, HostBridge RPC permissions, SHA-256 archive integrity, or Ed25519 signature checks.
* `RequestCache` enforces strict per-`authScope` isolation (`invalidateScope()` on sign-out).
* `LoomRegistryServer` enforces `Cache-Control: no-store` on all requests carrying an `Authorization` header.
* `SystemCapabilityAccess.perf` is scoped strictly to `com.toolbox.system-monitor`.

---

## 6. Remaining Limitations & Recommended Next Priorities

### Outstanding Production Actions
1. **Push Batch 1–5 changes to `main`**: Triggers GitHub Actions (`perf:check` + full test matrix) and Cloudflare Workers Builds to activate Batch 4 Worker isolate reuse, `ETag`/`304`, and `Cache-Control` headers in production (`tlbox.app`).
2. **Configure `NPM_TOKEN` for public npm publish**: Add `NPM_TOKEN` to GitHub repository secrets (or publish `@madselkie/loom@0.7.0` from `packages/loom-cli/`), enabling `npm install -g @madselkie/loom` globally alongside the already-live GitHub Release `loom-v0.7.0`.

### Recommended Next Engineering Priorities
1. **Further Entry JS Reduction (`825 KB` → `<= 400 KB`)**: Split heavy shared metadata catalogs (e.g., `src/apps/store-tools/` tool metadata indexes and large vendor helpers pulled into the entry chunk) into an on-demand catalog chunk loaded when Tools Manager or Spotlight search opens.
2. **Real-Browser Synthetic Benchmarks (Playwright)**: Extend CI with headless Chromium cold-load LCP/INP/heap traces against `vite preview` to complement the fast Node micro-benchmark gate.
3. **Loom Compiler Incremental Type-Check Cache**: Extend Batch 3's `SourceHost.getParsed()` AST caching to also cache exported module `ModuleSignature` objects for unchanged dependency subtrees in large multi-module workspaces.
4. **D1 Query Pagination & Summary Projection**: Add SQL-level `LIMIT`/`OFFSET` and search indexing in `D1RegistryMetadataStore` as the public Loom package catalog grows beyond hundreds of packages.
