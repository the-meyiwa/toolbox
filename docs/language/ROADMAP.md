# Implementation Roadmap (Updated Post-Design Review)

This roadmap incorporates findings from the Phase 0 Design Review (`DESIGN_REVIEW.md`, `COMPILER_GAP_ANALYSIS.md`, `STANDARD_LIBRARY_SPEC.md`, `TOOLBOX_INTEGRATION_REVIEW.md`, and `PHASE_1_SPECIFICATION.md`).

---

## Phase 0: Design Sign-Off *(COMPLETED)*
* **Baseline**: Frozen Phase 0 prototype (`packages/lang-prototype/`, 3/3 integration tests passing on `rebirth`).
* **Gate Criteria**: All 6 blocking decisions in [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md) formally approved by project owner (`ADR-001` through `ADR-006`).

## Phase 1: Multi-File Compiler Foundation *(COMPLETED)*
* **Detailed Spec**: See [PHASE_1_SPECIFICATION.md](./PHASE_1_SPECIFICATION.md).
* **Delivered**: `packages/lang-core/` (lexer, parser, `SourceHost` + `ModuleGraph`, structured type system, HIR lowering, tree shaking), `packages/lang-codegen-js/` (hygienic ES2022 emitter, multi-file Base64-VLQ Source Map v3, single `workerJs` dispatcher), initial Tier 1 `std/*` (6 modules), and initial `packages/lang-target-toolbox/` `.tbapp` packaging (33/33 Phase 0+1 tests passing).

## Phase 2: Application Development & Real-World Validation *(COMPLETED)*
* **Detailed Spec & Report**: See [PHASE_2_SPECIFICATION.md](./PHASE_2_SPECIFICATION.md), [REFERENCE_APPLICATIONS.md](./REFERENCE_APPLICATIONS.md), [DEVELOPER_FRICTION.md](./DEVELOPER_FRICTION.md), and [PHASE_2_REPORT.md](./PHASE_2_REPORT.md).
* **Delivered**:
  1. Audited & expanded portable Tier 1 `std/*` to **13 modules** (`text`, `collections`, `math`, `json`, `task`, `path`, plus `time`, `validate`, `regex`, `crypto`, `log`, `test`, and reactive `std/ui`).
  2. Implemented portable reactive `std/ui` (`State<T>`, `Derived<T>`, `mount_app`, accessible forms/tables/charts/tabs/modals, `.dispose()` lifecycle) with zero UI syntax in `lang-core`.
  3. Audited & aligned all `toolbox/*` bindings against real `sandbox-bootstrap.ts` + `host-bridge.ts` contracts (`net.fetch` `.text`, `assets`, `clipboard.readText/writeText`, `fs.writeFile/delete`, `theme.get`, disposable listeners) and added worker-scoped tree shaking (`-71.5%` workerJs size).
  4. Built and verified **four real-world applications** 100% in Loom (`packages/lang-examples/{task-manager,data-dashboard,api-explorer,budget-studio}`), all compiling in `2–4 ms` to `29–46 KB` `.tbapp` packages and executing in real `AppRuntime` (49/49 Loom tests passing).

## Phase 2.5: Independent Quality Review *(COMPLETED)*
* **Audit & Fixes**: See [PHASE_2_5_AUDIT.md](./PHASE_2_5_AUDIT.md) and [PHASE_2_5_FIXES.md](./PHASE_2_5_FIXES.md).
* **Delivered**: Adversarial audit of compiler, stdlib, reactive `std/ui`, and security boundaries; fixed 6 confirmed defects (`Derived<T>` re-render detach, record/list mutation checks, missing return path `E305`, bidirectional generic empty-list inference `DF-06`, template-URL origin `E408`, `text.truncate` clamping) with full regression coverage.

## Phase 3: Complete Developer Toolchain (`packages/lang-cli`) *(COMPLETED)*
* **Detailed Docs**: See [CLI_REFERENCE.md](./CLI_REFERENCE.md), [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md), [FORMATTING.md](./FORMATTING.md), [PACKAGE_MANAGEMENT.md](./PACKAGE_MANAGEMENT.md), [TESTING.md](./TESTING.md), [DEVELOPMENT_WORKFLOW.md](./DEVELOPMENT_WORKFLOW.md), and [PHASE_3_REPORT.md](./PHASE_3_REPORT.md).
* **Delivered**:
  1. Unified `loom` CLI (`new`, `init`, `check`, `build`, `run`, `test`, `fmt`, `clean`) consuming `lang-core`, `lang-stdlib`, `lang-codegen-js`, and `lang-target-toolbox` with `loom.diagnostics.v1` JSON output.
  2. Parser-gated canonical formatter (`loom fmt --check / --write`) preserving comments and `${expr}` interpolations with proven idempotence.
  3. Zero-Toolbox `loom test` discovery & sync/async test runner over `std/test`.
  4. Registry-neutral `PackageRegistry` + `LocalFsRegistry`, local path & versioned dependency resolution, SHA-256 integrity, deterministic `project.lock` (`loom.lock.v1`), cycle/tamper/traversal guards, and cross-package Toolbox permission enforcement (`E409`).
  5. Complete runnable examples (`single-file`, `multi-file`, `money-lib`, `invoice-app`, plus 4 Toolbox apps).

## Phase 4: Developer Studio Integration (`packages/lang-language-service` + `packages/lang-editor` + Studio Workspace) *(COMPLETED)*
* **Detailed Docs & Report**: See [DEVELOPER_STUDIO_INTEGRATION.md](./DEVELOPER_STUDIO_INTEGRATION.md) and [PHASE_4_REPORT.md](./PHASE_4_REPORT.md).
* **Delivered**:
  1. Dedicated off-main-thread Web Worker language service (`packages/lang-language-service/`) consuming `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox`, and `lang-cli/formatter.ts` with multi-workspace isolation, monotonic versioning, cancellation, stale-response rejection, and explicit crash recovery (`restart()`).
  2. Native CodeMirror 6 Loom extension (`packages/lang-editor/` + `CodeMirrorPane.tsx`) with grammar-accurate `StreamLanguage` highlighting, folding, `@codemirror/lint` diagnostics + gutter, context-aware autocomplete (with Toolbox permission badges), hover tooltips, `F12` Go to Definition, `Shift-F12` Find References, and `Shift-Alt-F` canonical formatting.
  3. Native Loom IDE workspace inside Developer Studio (`LoomWorkspacePanel.tsx` + `DeveloperStudioApp.tsx` `Web | Loom` mode toggle, auto-detection of saved `/home/Projects/<slug>` Loom projects, 4 starter templates, Explorer, Command Palette, Diagnostics/Tests/Permission Inspector/Output/Symbols panels, live `SandboxFrame` preview, local `AppRegistry` install, and `.tbapp` export).
  4. Verified with 13 new Phase 4 tests (9 unit + 4 integration; 41/41 non-skipped test files, 207/207 passing tests, 0 regressions, clean Vite production build).
* **Deferred to Phase 5**: Optional Lezer LR incremental grammar upgrade and `sandbox-bootstrap.ts` runtime stack-trace source-map decoding.

## Phase 5: Package Registry, Publisher Identity & Ecosystem Infrastructure *(IMPLEMENTED & LOCALLY VERIFIED)*
* **Detailed Docs & Report**: See [REGISTRY_ARCHITECTURE.md](./REGISTRY_ARCHITECTURE.md), [REGISTRY_API.md](./REGISTRY_API.md), and [PHASE_5_REPORT.md](./PHASE_5_REPORT.md).
* **Delivered**:
  1. Portable, registry-neutral `packages/lang-registry/` (package identity & anti-spoofing rules, SemVer 2.0.0 range resolver, deterministic `loom.archive.v1` format, Web Crypto Ed25519 keygen/signing/verification/rotation/revocation, `RegistryProvider` + `HttpRegistryProvider`, and complete `/v1` `LoomRegistryServer` with rate limiting, auth throttling, version immutability, and audit logging).
  2. Relational PostgreSQL schema (`supabase/loom-registry.sql` with 12 tables, immutability triggers, and RLS) and Cloudflare Worker + R2 adapter (`worker/loom-registry.js`).
  3. Extended `packages/lang-cli/` with scoped `@scope/name` imports, async SemVer & Ed25519-verified remote resolution, backwards-compatible `project.lock`, `0600` local key/credential storage, and full registry CLI commands (`login`, `logout`, `whoami`, `search`, `info`, `add`, `remove`, `install`, `update`, `list`, `outdated`, `audit`, `publish`, `unpublish`, `deprecate`, `publisher`).
  4. Native Developer Studio **Packages** tab (`LoomPackageManagerPanel.tsx`) and official public **Loom Registry Website** (`/registry` via `LoomRegistryPage.tsx`).
  5. Verified locally with 10 new Phase 5 tests (43/43 non-skipped test files, 217/217 passing tests, 0 TypeScript errors, clean Vite production build, 0 boundary leaks).
* **Remaining for Production Launch**: Moved to Phase 6 below.

## Phase 6: Production Deployment, Security Hardening & Ecosystem Validation *(COMPLETED — STAGING & PRODUCTION DEPLOYED AND EXTERNALLY VERIFIED)*
* **Detailed Docs & Report**: See [PHASE_6_INFRASTRUCTURE_AUDIT.md](./PHASE_6_INFRASTRUCTURE_AUDIT.md), [PRODUCTION_DEPLOYMENT.md](./PRODUCTION_DEPLOYMENT.md), [STAGING_GUIDE.md](./STAGING_GUIDE.md), [REGISTRY_OPERATIONS.md](./REGISTRY_OPERATIONS.md), [REGISTRY_SECURITY.md](./REGISTRY_SECURITY.md), [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md), and [PHASE_6_REPORT.md](./PHASE_6_REPORT.md).
* **Delivered, Deployed & Externally Verified**:
  1. Persistent `RegistryMetadataStore` with `D1RegistryMetadataStore` (Cloudflare D1 edge SQLite) + `SupabaseRegistryMetadataStore` (PostgREST) and direct Cloudflare Worker edge adapter (`worker/loom-registry.js` + `R2ArchiveBlobStore` with compensating `delete()` rollback).
  2. Versioned idempotent SQL migrations applied live to both Staging D1 (`loom-registry-staging`, `d10c1574-83b3-43a0-9eba-e1b36ea1e00f`) and Production D1 (`loom-registry-prod`, `cb6d534b-74fb-4cba-9ed6-e13bcccacb59`), plus PostgreSQL migration (`supabase/migrations/20261226160000_loom_registry.sql`).
  3. Hardened security & observability: startup config validation (`config-validator.ts`), redacted structured logs, `/v1/metrics`, `X-Request-Id`, CORS allowlist, `Content-Type` enforcement, SPKI Ed25519 validation, Unicode bidi/NFC path rejection, suspended-account enforcement, and concurrent publish mutex.
  4. **Staging** (`https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry`) externally verified via **7/7 HTTP smoke checks** and an **18-step live CLI E2E cycle** (`@smoke-206f66/triple@1.0.0` & `1.1.0`, live `409` immutability enforcement, signed downloads, strict `--verify-lock` reproducibility, and `loom run`).
  5. **Production** (`https://tlbox.app/api/loom-registry` and `https://tlbox.app/registry`, Worker `toolbox` version `241`) deployed via Cloudflare Workers Builds and externally verified with **7/7 production HTTP smoke checks**, `200` on `/`, `/registry`, and `/version.json`, strict `https://tlbox.app` CORS, and zero test data pollution.
  6. Verified locally with 44/44 non-skipped test files (222/222 passing tests), 0 TypeScript errors, clean Vite production build (16.01s), and 0 package boundary violations.

## Phase 7: Standalone CLI Distribution & Developer Tooling *(RELEASED ON GITHUB `loom-v0.7.0` & VERIFIED IN 3-OS CI; PUBLIC NPM PUBLISH AWAITING OWNER `NPM_TOKEN`)*
* **Detailed Docs & Report**: Public developer docs in [docs/loom/README.md](../loom/README.md) (`INSTALLATION.md`, `FIRST_PROGRAM.md`, `LANGUAGE_GUIDE.md`, `TOOLING.md`, `PACKAGES.md`, `TARGETS.md`) and [PHASE_7_REPORT.md](./PHASE_7_REPORT.md).
* **Delivered**:
  1. Standalone, zero-dependency distributable CLI package (`packages/loom-cli/`, `@madselkie/loom` v`0.7.0`, `engines: node >= 20.0.0`, single bundled ESM `dist/loom.mjs` via `scripts/build-loom-cli.mjs`) plus Homebrew (`distribution/homebrew/loom.rb`) and Scoop (`distribution/scoop/loom.json`) manifests pinned to real release SHA-256 checksums.
  2. Unified versioning (`packages/lang-cli/version.ts`), default registry switched to live production (`https://tlbox.app/api/loom-registry`) with `LOOM_REGISTRY_URL` override, `--version`, per-command `--help`, `loom config`, TTY-aware ANSI colors (`NO_COLOR`/`FORCE_COLOR`), `SIGINT` handling (`130`), standalone `cli` default project template (`project.lock`, `.gitignore`, `README.md`), spaces/Unicode path support, formatter bug fix (`use ../` spacing), and enhanced `loom run` execution.
  3. Clean-room standalone verifier (`scripts/verify-loom-standalone.mjs`, `npm run loom:verify`) and 12-step live Staging E2E verifier (`scripts/verify-loom-staging-e2e.mjs`, including `HTTP 400 INVALID_SIGNATURE` rejection) verified on Ubuntu Node 20/22, Windows Node 22 (CI run `51996918744`), and macOS (`darwin/arm64`), plus clean-room installation directly from live GitHub Release `loom-v0.7.0`.
  4. Public npm publish (`@madselkie/loom@0.7.0`) is ready and awaiting only repository `NPM_TOKEN` configuration by the owner.

## Full-Stack Performance Initiative (Batches 0–5) *(IMPLEMENTED & LOCALLY VERIFIED)*
* **Detailed Docs & Reports**: [PERFORMANCE_AUDIT.md](../performance/PERFORMANCE_AUDIT.md), [ARCHITECTURE.md](../performance/ARCHITECTURE.md), [BENCHMARK_RESULTS.md](../performance/BENCHMARK_RESULTS.md), [ENGINEERING_GUIDE.md](../performance/ENGINEERING_GUIDE.md), and [PERFORMANCE_INITIATIVE_REPORT.md](../performance/PERFORMANCE_INITIATIVE_REPORT.md).
* **Delivered**:
  1. Runtime telemetry (`PerformanceMonitor`, System Monitor **Performance** tab, `window.__TOOLBOX_PERF__`) and automated CI benchmark + budget gate (`scripts/perf-benchmark.mjs`, `npm run perf:check`).
  2. Core platform wins: entry JS reduced `-40.4%` (`1,384.5 KB` → `825.6 KB` raw) and entry CSS reduced `-86.9%` (`596.2 KB` → `78.3 KB` raw) via shell/legacy-tool code-splitting; O(1) incremental VFS usage accounting; `useStoreSelector` narrow subscriptions; cached `NativeHost` loaders; persisted-store `dispose()`; auth-isolated `RequestCache`.
  3. Loom & desktop experience wins: incremental AST reuse via `SourceHost.getParsed`, in-memory `WindowManager` prefs cache, narrowed `Dock` selectors, and visibility-aware `TopBar` clock.
  4. Backend wins: `ETag`/`304 Not Modified` on immutable Loom Registry archive downloads, auth-safe `Cache-Control` on public catalog reads, Worker isolate reuse in `worker/loom-registry.js`, and single-serialize broadcast + error cleanup in `server.js`.
