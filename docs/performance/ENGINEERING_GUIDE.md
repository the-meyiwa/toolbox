# Toolbox Performance Engineering Guide

A practical contributor handbook for keeping Toolbox and Loom fast, predictable, and regression-free.

---

## 1. Running Benchmarks & Budget Checks

| Command | Purpose |
| --- | --- |
| `npm run build` | Builds production Vite bundles (`dist/`) |
| `npm run perf:bench` | Runs local micro-benchmarks + analyzes `dist/` bundle sizes (10 samples) |
| `npm run perf:check` | Runs benchmarks and exits non-zero if any critical CI performance budget is exceeded |
| `node scripts/perf-benchmark.mjs --samples 15 --live --check-budgets --out docs/performance/after.json` | Full 15-sample benchmark + live production health probe + JSON report export |

CI automatically runs `npm run perf:check` inside the `build` job in [.github/workflows/ci.yml](file:///Users/Meyiwa/Documents/GitHub/toolbox/.github/workflows/ci.yml) on every push and pull request.

---

## 2. Inspecting Runtime Telemetry Locally

1. **System Monitor → Performance Tab**:
   * Open **System Monitor** in Desktop Mode or Standard Mode and switch to **Performance**.
   * Inspect live boot phases (`kernelBootMs`, `runtimeBootMs`, `firstRenderMs`, `totalBootMs`), Core Web Vitals (`LCP`, `INP`, `CLS`, `Long Tasks`), VFS read/write throughput, network cache hit/dedup counters, and per-metric `p50` / `p95` / `max` latency vs. budget status.
2. **Browser DevTools Console (`window.__TOOLBOX_PERF__`)**:
   ```js
   window.__TOOLBOX_PERF__.getSnapshot();
   window.__TOOLBOX_PERF__.evaluateBudgets();
   ```

---

## 3. Rules for Frontend & Shell Contributors

1. **Keep `src/main.tsx` and `src/shell/ToolboxApp.tsx` lean**:
   * Never eagerly import large route views, shells, or feature-specific CSS bundles at top level in `ToolboxApp.tsx` or `register-system-apps.ts`.
   * Use `React.lazy()` for mutually exclusive views and dynamic `import()` inside system-app loaders.
2. **Subscribe narrowly to stores**:
   * Prefer `useStoreSelector(store, (s) => s.specificField)` from [useStore.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/useStore.ts) whenever a component reads only a slice of a frequently mutated store (`windowsStore`, `instancesStore`, `settings.store`).
   * Avoid `useStore(runtime.instancesStore)` inside per-window components — every window would re-render on any sibling window change.
3. **Always clean up listeners, observers, and timers**:
   * Call `store.dispose?.()` when tearing down persisted stores created outside long-lived singletons.
   * Gate polling `setInterval` timers to active tabs (`tab === 'processes'`) or visible pages (`!document.hidden`).
4. **Avoid O(N) storage scans on write paths**:
   * Do not call `driver.listAll()` inside VFS single-file mutations (`writeFile`, `mkdir`, `delete`). Update incremental counters and fall back to full recomputation only on recursive subtree deletes or cross-tab sync.

---

## 4. Rules for Loom Compiler & Language Service Contributors

1. **Preserve package boundaries**:
   * `packages/lang-core`, `packages/lang-stdlib`, and `packages/lang-codegen-js` must remain completely free of `src/`, `node:`, `lang-cli`, `lang-editor`, `lang-language-service`, and `lang-registry` imports.
2. **Use incremental AST caching where available**:
   * Implement `SourceHost.getParsed(filePath)` for editor/IDE hosts so `buildModuleGraph()` avoids re-parsing unchanged modules during live editing.
   * Always return immutable, version-keyed parse outputs so compilation remains 100% deterministic.

---

## 5. Rules for Backend & Registry Contributors

1. **Auth-safe HTTP caching**:
   * Public unauthenticated catalog reads may emit short-TTL `Cache-Control: public, max-age=15, stale-while-revalidate=60` with `Vary: Origin, Authorization`.
   * Authenticated requests (containing `Authorization`) must ALWAYS emit `Cache-Control: no-store`.
   * Immutable versioned archives (`/download`) should emit strong `ETag: "<integrity>"` and short-circuit `If-None-Match` with `304 Not Modified` before reading object storage.
2. **Avoid redundant per-request allocations in Workers**:
   * Reuse stateless or isolate-scoped service instances across requests in `worker/loom-registry.js` when bindings and configuration have not changed.
3. **WebSocket fan-out hygiene**:
   * Serialize broadcast payloads once per topic publish, check `readyState` with early `return`, and attach `cleanup` to both `close` and `error` events.

---

## 6. Updating Performance Budgets

Performance budgets live in two aligned places:
* Runtime budgets: `TOOLBOX_PERFORMANCE_BUDGETS` in [perf-monitor.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/perf/perf-monitor.ts)
* CI benchmark budgets: `CRITICAL_BUDGETS` in [perf-benchmark.mjs](file:///Users/Meyiwa/Documents/GitHub/toolbox/scripts/perf-benchmark.mjs)

**Never loosen a budget to silence a regression.** Only update a budget when an intentional architectural addition justifies the change, and document both the measurement delta and rationale in the PR description and `docs/performance/`.
