# Phase 1 Implementation Specification

> **Status:** **IMPLEMENTED** (Phases 1.1–1.6 complete and verified across `packages/lang-core`, `packages/lang-stdlib`, `packages/lang-codegen-js`, and `packages/lang-target-toolbox`; Phase 0 baseline preserved intact in `packages/lang-prototype/`).
> **Goal:** Establish Loom's production-grade, target-independent, multi-file compiler foundation (`packages/lang-core`, `packages/lang-codegen-js`, `packages/lang-stdlib`) and Toolbox target compiler (`packages/lang-target-toolbox`).
>
> **Breaking Changes vs Phase 0 Prototype:**
> 1. String interpolation changed from `"{expr}"` to `"${expr}"` (`ADR-004`). Plain `{` and `}` in strings are literal text.
> 2. Empty maps use `Map.new()` and map literals use `#{ key: value }` (`ADR-006`). `{}` is reserved exclusively for blocks (`E104` when used as an expression).
> 3. `Result<Void, E>` success uses 0-argument `Ok()` instead of `Ok(0)`.
> 4. `Int` and `Float` no longer coerce implicitly (`ADR-003`); `Int / Int` truncates toward zero via `__rt_idiv`.
> 5. Collections (`List`, `Map`, `Set`) are read-only by default (`ADR-005`); mutation requires `MutList`, `MutMap`, `MutSet`, or `.to_mutable()`.

---

## 1. Package Boundaries & Virtual File Abstraction

```text
packages/
├── lang-core/          # Zero Toolbox or Node.js imports (100% browser + Node compatible)
├── lang-codegen-js/    # Pure HIR -> Hygienic ES2022 classic script + Multi-file VLQ SourceMap v3
└── lang-stdlib/        # Pure ES2022 typed signatures + tree-shakeable implementations for Tier 1 std/*
```

To guarantee `lang-core` runs identically in CLI (`Node.js`), Vitest, and Toolbox Developer Studio (`Browser Web Worker`), all file I/O enters through one minimal interface:

```typescript
export interface SourceHost {
  readFile(path: string): string | null;
  exists(path: string): boolean;
  resolveImport(fromFile: string, spec: string): string | null;
}
```

---

## 2. Module Graph Specification

1. **Module Identity**: Canonical normalized path (`project:src/domain/invoice.loom`, `std:collections`, `toolbox:storage`).
2. **Import Resolution Rules**:
   * `use std/<name>` → Built-in Tier 1 standard library (`lang-stdlib`).
   * `use toolbox/<name>` → Target-injected signature module (supplied by `TargetAdapter`; unknown on non-Toolbox targets → `E206`).
   * `use ./<rel>` / `use ../<rel>` → Local project module (`<rel>.loom` or `<rel>/mod.loom`).
   * Bare `use <pkg>` → Package declared in `project.loom` `dependencies` (local `{ path: "..." }` in Phase 1; remote registry in Phase 5).
3. **Visibility (`pub`)**:
   * All `fn`, `record`, `choice`, `trait` declarations are module-private by default.
   * Accessing a private symbol from another module emits `E207: Symbol "helper" in module "./math" is private` with hint `Mark it with \`pub\` to export it`.
4. **Circular Dependency Detection**:
   * Depth-first search with 3-color marking (`unvisited`, `visiting`, `visited`).
   * Any back-edge aborts graph ordering and emits `E204: Circular module dependency: src/a.loom -> src/b.loom -> src/a.loom`.
5. **Deterministic Compilation Order**: Topological post-order with lexicographical tie-breaking on module path so emitted JS order is 100% deterministic across OSes.

---

## 3. Structured Type System Expansion

### 3.1 Core `Type` Algebra (Replaces Prototype String Types)
```typescript
export type Type =
  | { kind: 'prim'; name: 'Int' | 'Float' | 'Text' | 'Bool' | 'Bytes' | 'Void' }
  | { kind: 'list'; elem: Type; mutable: boolean }
  | { kind: 'map'; key: Type; val: Type; mutable: boolean }
  | { kind: 'set'; elem: Type; mutable: boolean }
  | { kind: 'option'; inner: Type }
  | { kind: 'result'; ok: Type; err: Type }
  | { kind: 'task'; inner: Type }
  | { kind: 'record'; moduleId: string; name: string; typeArgs: Type[] }
  | { kind: 'choice'; moduleId: string; name: string; typeArgs: Type[] }
  | { kind: 'fn'; params: Type[]; ret: Type; isAsync: boolean }
  | { kind: 'typeParam'; name: string; bound?: string }
  | { kind: 'error' }; // Poison type ONLY after emitting a diagnostic (never silent wildcard)
```

### 3.2 Language Features Required in Phase 1
1. **`choice` (Algebraic Data Types) & Exhaustive `match`**:
   * Declare `choice Status<T> { Idle, Loading, Ready(data: T), Failed(msg: Text) }`.
   * Runtime representation: `{ __tag: "Ready", data: ... }` (frozen object).
   * Exhaustiveness checker verifies all variants of `choice`, `Result` (`Ok` + `Err`), `Option` (`Some` + `None`), and `Bool` (`true` + `false`) are covered or have a `_` wildcard (`E311: Non-exhaustive match; missing variant(s): Failed`).
2. **Scoped `trait` & `implement`**:
   * `trait Comparable { fn compare(self, other: Self) -> Int }` + `implement Comparable for Money { ... }`.
   * Generic constraints on functions: `fn sort_by<A, K: Comparable>(...)`.
   * Dictionary-passing codegen in ES2022 (zero prototype monkey-patching on JS built-ins!).
   * No trait inheritance, no associated types, no orphan rules complexity beyond "implement in either trait's module or type's module".
3. **Immutable `record` + `with` Copy-Update**:
   * `let t2 = t1 with { done: true }` validates every field exists and matches its declared type; emits `Object.freeze({ ...t1, done: true })`.
4. **Numeric Semantics**:
   * Strict `Int` vs `Float`, no implicit widening.
   * `Int / Int -> Int` emits `__idiv(a, b)` (`Math.trunc(a / b)` with explicit trap on `b === 0`).
5. **Cross-Module Type Inference**:
   * Exporting `pub fn` requires explicit parameter and return types (`E312` if omitted) so module interfaces (`ModuleInterface`) are self-contained and incrementally cacheable.
   * Local `let`/`var` inside function bodies remain bidirectionally inferred.

---

## 4. HIR & Runtime Feature Lowering

1. **Early-Return `?` Lowering**:
   * Replaces prototype's `throw new Error("__LOOM_TRY__")` sentinel!
   * Inside HIR, `let x = expr?` lowers directly to:
     ```js
     const __t0 = expr;
     if (__t0.__tag === "Err") return __t0;
     const x = __t0.value;
     ```
2. **`defer` Lowering**:
   * Multiple `defer` statements execute in **LIFO** (last-in, first-out) order on every exit path (normal return, early `return`, `?` propagation, or trap), lowered cleanly into nested `try { ... } finally { ... }` blocks in HIR.
3. **`worker fn` Lowering**:
   * Semantic checker enforces: (a) all params & return types satisfy `isSerializable(type)` (`E313`), (b) body contains zero `toolbox/*` or `std/ui` references (`E310`).
   * All `worker fn` declarations across all modules are lowered into a **single** `workerBundleJs` dispatcher:
     ```js
     async (msg) => {
       switch (msg && msg.__fn) {
         case "src_math__crunch_primes": return await __w_crunch_primes(...msg.args);
         default: throw new Error("Unknown worker function");
       }
     }
     ```
   * Main-thread call sites lower to `Toolbox.worker.run({ __fn: "...", args: [...] })` wrapped in `Result<T, Error>`.
4. **Hygienic Codegen & Tree-Shaking**:
   * Every module receives a deterministic prefix (`__m0_`, `__m1_`, ...); JS reserved globals (`window`, `document`, `Object`, `Error`, `Promise`, `arguments`, `eval`) are automatically escaped when used as Loom identifiers.
   * Reachability pass starting from `main` + `worker fn`s + `pub` exports (for libraries) strips all unused functions and unused `std/*` helpers before JS emission.

---

## 5. Phase 1 Standard Library Foundation (`packages/lang-stdlib`)

Minimum Tier 1 modules implemented in Phase 1 (pure ES2022, zero Toolbox coupling, 100% tree-shakeable):
1. **Prelude**: `Error`, `Option` helpers (`unwrap_or`, `map`), `Result` helpers (`map`, `map_err`, `unwrap_or`), `Int`/`Float` explicit conversions (`Float.from_int`, `Int.round`, `Int.truncate`, `Int.parse`).
2. **`std/text`**: `trim`, `split`, `join`, `replace`, `starts_with`, `ends_with`, `contains`, `to_lower`, `to_upper`, `slice`.
3. **`std/collections`**: `map`, `filter`, `fold`, `find`, `any`, `all`, `sort_by`, `group_by`, `chunk`, `zip`, `Map.new()`.
4. **`std/math`**: `abs_int`, `abs_float`, `min_int`, `max_int`, `clamp_int`, `pow`, `round_to`, `sum_float`, `mean`.
5. **`std/json`**: `JsonValue` choice, `parse`, `stringify`, `get_text`, `get_int`, `get_float`, `get_bool`.
6. **`std/task`**: `sleep`, `all`, `race`, `timeout`.
7. **`std/path`**: `join`, `dirname`, `basename`, `extname`, `normalize`.

---

## 6. Recommended Phase 1 Implementation Order & Acceptance Criteria

| Step | Milestone | Dependencies | Concrete Acceptance Criteria & Tests |
| --- | --- | --- | --- |
| **1.1** | Lexer interpolation (`${expr}`) + Parser expansion (`choice`, `trait`, `with`, `defer`, `worker fn`, `Ok()`, `#{}`/`Map.new()`, error recovery) | Phase 0 sign-off | Golden parser tests for all constructs + malformed recovery tests producing multiple accurate diagnostics without crashing. |
| **1.2** | `SourceHost` + `ModuleGraph` (resolution, `pub` visibility, cycle detection `E204`, topological ordering) | Step 1.1 | Multi-file fixture tests: valid 4-module diamond graph, private access rejected (`E207`), 3-node cycle rejected (`E204`). |
| **1.3** | Structured `Type` Checker (`Type` algebra, strict `Int`/`Float`, read-only `let` collections, exhaustive `match`, `trait` checking, `Error` type) | Step 1.2 | Positive & negative matrix covering nested generics (`Result<Map<Text, List<Int>>, Error>`), non-exhaustive `match` (`E311`), mutating `let` list rejected, `Int / Int` returns `Int`. |
| **1.4** | HIR Lowering (`?` early-return, `defer` LIFO, `with`, `worker fn` dispatcher) + Reachability Tree-Shaker | Step 1.3 | Unit tests verifying LIFO `defer` execution on both `Ok` and `Err` paths; dead `std/*` functions absent from emitted JS. |
| **1.5** | Hygienic ES2022 Emitter + Multi-File VLQ Source Map v3 + `packages/lang-stdlib` foundation | Step 1.4 | All 8 reference programs compile deterministically; zero JS global shadowing (`window`/`Object`/`Error`); decoded VLQ mappings match original file/line/col; `5 / 2 === 2`. |
| **1.6** | Re-integrate Phase 2 `lang-target-toolbox` on top of Phase 1 (`symbol-level` permission inference, multi-file provenance, `deny_permissions`) | Step 1.5 | Real `parseAppPackage()` + `AppRuntime` + `SandboxFrame` tests pass for both single-file and multi-file apps, including aliased `storage.set` permission detection and `worker fn` execution via `AppWorkerRunner`. |
