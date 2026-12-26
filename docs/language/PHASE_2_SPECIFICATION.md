# Loom Phase 2 Specification — Application Development & Real-World Validation

> **Status:** **IMPLEMENTED & VERIFIED**
> **Scope:** Portable standard library expansion (13 Tier 1 modules), reactive typed `std/ui` programming model, verified Toolbox application SDK bindings, four real-world reference applications, bundle-size/performance measurement, and developer-friction audit.
> **Preserved Boundaries:** All six approved ADRs (`ADR-001` through `ADR-006`) remain strictly enforced. `packages/lang-core`, `packages/lang-stdlib`, and `packages/lang-codegen-js` have zero Toolbox imports. Toolbox `AppRuntime` and `SANDBOX_CSP` remain unmodified.

---

## 1. Architectural Reconciliations from Phase 1

1. **SDK Contract Audit Fixes**: Inspecting `src/runtime/bridge/sandbox-bootstrap.ts` and `src/runtime/bridge/host-bridge.ts` revealed 6 mismatches in the initial Phase 1 shims that Phase 2 resolved:
   * `window.Toolbox.net.fetch()` returns `{ status, ok, headers, text }` (fixed `toolbox/net` to read `res.text`).
   * `window.Toolbox.assets` holds bundled text assets at top-level (fixed `toolbox/app.asset`).
   * `window.Toolbox.clipboard` exposes `readText()` / `writeText(text)` (aligned `toolbox/clipboard`).
   * `window.Toolbox.fs` exposes `writeFile()`, `delete()`, `stat()`, `exists()`, `readFile()`, `rename()` (aligned `toolbox/fs`).
   * `window.Toolbox.theme` exposes `get()` (aligned `toolbox/theme.current`).
   * All event/lifecycle registrations return unsubscribe callbacks wrapped into Loom `Subscription { dispose() }`.
2. **Worker-Scoped Tree Shaking**: `packages/lang-core/hir.ts` now tracks `workerReachableStdSymbols` separately from main-bundle `reachableStdSymbols`, preventing DOM/UI helpers from leaking into `workerJs` (verified 71.5% reduction in `data-dashboard` `workerJs` size: `19.7 KB → 5.6 KB`).
3. **Minimal Compiler Ergonomics (Zero New Syntax)**:
   * Parameterized `OpaqueType` (`State<T>`, `Derived<T>`, `Subscription`, `Regex`, `CancelToken`, `Logger`) with method type-parameter substitution in `packages/lang-core/checker.ts`.
   * Bidirectional `ListExpr` element checking against expected types (enabling heterogeneous `validate.collect([...])`).
   * User `record Task` no longer collides with generic `Task<T>` when referenced without type arguments.
   * Cross-module `pub choice` variant exports (`models.Income`, `models.Expense`).
   * Fire-and-forget `async fn() -> Void` callbacks permitted where `fn() -> Void` UI event handlers are expected.
   * Multiple `let _ = ...` discard bindings emit `void (<expr>);` instead of duplicate `const _` declarations.

---

## 2. Package Architecture

```text
packages/
├── lang-core/             # Lexer, Parser, ModuleGraph, Checker, HIR + dual main/worker tree-shaker
├── lang-stdlib/           # Tier 1 portable std/* (13 modules including reactive std/ui)
├── lang-codegen-js/       # Hygienic ES2022 classic-script emitter + Multi-file VLQ Source Map v3
├── lang-target-toolbox/   # Verified Tier 2 toolbox/* bindings, permission prover, metrics & .tbapp packager
├── lang-examples/         # Four real-world reference apps written 100% in Loom
└── lang-prototype/        # Frozen Phase 0 historical baseline (untouched)
```

---

## 3. Application Metadata & Compilation Metrics

* Single source of truth: either `project.loom` (`project { ... }`) for multi-file projects or a single inline `app { ... }` block for single-file apps (`E405` rejects conflicts).
* Supported fields: `id`, `name`, `version`, `description`, `category`, `author`, `author_id`, `entry`, `assets`, `styles`, `icon`, `window`, `allow_origins`, `extra_permissions`, `deny_permissions`.
* `compileLoomProject()` returns structured `CompileMetrics` (`timingsMs` per compiler phase + `bundleBytes` per artifact) for continuous regression monitoring.
