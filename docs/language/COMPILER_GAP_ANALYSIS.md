# Compiler Gap Analysis (Phase 0 Prototype vs Phase 1 Architecture)

> **Purpose:** Identify every architectural shortcut in `packages/lang-prototype/` that will break as Loom scales, and define the minimum sound compiler architecture for Phase 1—without adding unnecessary compiler stages.

---

## 1. Component-by-Component Gap Audit

| Component | Phase 0 Prototype (`packages/lang-prototype/`) | Concrete Limitation / Bug Found | Severity | Phase 1 Requirement |
| --- | --- | --- | --- | --- |
| **Lexer** (`lang-core/lexer.ts`) | Flat token array; string literals returned as single `text` token | Does **not** lex string interpolation; `parser.ts:346-358` re-parses `{expr}` by wrapping it inside a fake `fn _() { ... }`, corrupting spans and breaking on nested `{}` (e.g. record literals inside interpolation). | **High** | Lexer-level interpolation state machine (`text_part`, `interp_start`, `interp_end`) for `${expr}` with exact source spans. |
| **Parser** (`lang-core/parser.ts`) | Single-file recursive-descent + Pratt parser | (1) Minimal error recovery (only advances 1 token on unexpected token—cascades diagnostics); (2) Does not parse `choice`, `trait`, `implement`, `defer`, `worker fn`, `with`, generics on `fn`/`record`, `if let`, or `Ok()`. | **High** | Synchronization recovery at statement/block/decl boundaries; full Phase 1 grammar; `{}` strictly block/record (never Map). |
| **Module System** | Not implemented (`use` only records alias string) | Cannot compile > 1 file; no import/export resolution; no `pub` enforcement; no circular dependency detection (`E204`). | **Critical** | Explicit `ModuleGraph` loader (virtual `FileSource` interface so CLI and browser Worker share 100% of the code), topological sort + DFS cycle trace. |
| **Type Representation** (`lang-core/checker.ts:3-44`) | **Stringly-typed** (`'List<Int>'`, `'Result<Text, Error>'`) with `.startsWith()` / `.indexOf(',')` | Breaks immediately on nested generics (`Result<Map<Text, List<Int>>, Error>`), generic function instantiation, and trait bounds. | **Critical** | Replace string types with a structured algebraic `Type` union (`PrimType`, `ListType`, `MapType`, `SetType`, `OptionType`, `ResultType`, `TaskType`, `RecordType`, `ChoiceType`, `FnType`, `TypeVar`, `ErrorType`). |
| **Type Soundness** (`lang-core/checker.ts:37, 250`) | `'Unknown'` matches every type; every `use` module call, method call, and `match` binding resolves to `'Unknown'` | Silently accepts type errors on any stdlib or Toolbox call (e.g., `let n: Int = storage.get("k")` passes!). | **Critical** | Typed module signature registry (`std/*`, `toolbox/*`), real `Option`/`Result`/`choice` pattern binding types, and `ErrorType` poison only after emitting a real diagnostic. |
| **Arithmetic & Division** (`lang-core/checker.ts:39`, `emitter.ts:84`) | Implicit `Int -> Float` widening + raw JS `/` for `Int / Int` | `5 / 2` evaluates to `2.5` instead of `2`; contradicts spec's explicit `Float.from_int()`. | **Critical** | Remove implicit widening; typecheck `Int / Int -> Int`; emit `Math.trunc(a / b)` (with zero check or explicit semantics). |
| **Collection Mutability** | `let` checks only variable reassignment (`AssignStmt`) | `let xs = [1]; xs.push(2)` is unchecked. | **High** | Track binding/parameter mutability in type checker; reject mutating methods on `let` bindings and read-only `List`/`Map`/`Set` parameters. |
| **IR & Control Flow Lowering** (`lang-codegen-js/emitter.ts`) | Direct AST → JS emission; `?` uses thrown `new Error("__LOOM_TRY__")` sentinel | Exception-based `?` is fragile when combined with `defer`, nested `match`, and `try`; cannot cleanly tree-shake or lower `with`, `choice`, or `worker fn`. | **High** | Single lightweight **HIR (High-Level IR)** that desugars `?` into explicit early returns (`const _t0 = ...; if (_t0.__tag === "Err") return _t0;`), `defer` into `try/finally`, `with` into object spread, and `worker fn` into a unified worker dispatcher. |
| **Identifier Hygiene** (`packager.ts:154`, `emitter.ts`) | Raw Loom names emitted directly (`const window = ...`) | **Bug verified:** `use toolbox/window` emits `const window = { ... }`, shadowing browser `window`! User variables named `Object`, `Promise`, `document`, `eval` also collide. | **Critical** | Deterministic scope-aware identifier mangling (`__u_<name>` or reserved-JS-global escaping, `__m_<mod>` for module namespaces). |
| **Permission Inference** (`checker.ts:337-348`) | Direct AST `alias.member()` pattern matching | Blind to aliased calls (`let f = storage.set; f(...)`) and transitive multi-file calls. | **High** | Symbol-level `requiredPermission` tags collected across the full `ModuleGraph` with provenance (`file:line`). |
| **Tree Shaking & Stdlib Linking** | Unconditional `HELPER_PREAMBLE` + full module shim per `use` | Scales poorly against Toolbox's `1 MiB` `MAX_SOURCE_BYTES` limit once `std/*` grows. | **High** | Call-graph reachability pass over HIR from `main` / exported symbols; emit only reachable stdlib & user functions. |
| **Source Maps** (`lang-codegen-js/sourcemap.ts`) | Line-level mapping for statements only (`genCol = 0`) | Valid VLQ v3, but lacks expression-level column precision and multi-file `sources[]` indexing. | **Medium** | Multi-file `sources[]` table + column-accurate mappings for calls and expressions. |

---

## 2. Minimum Sound Architecture for Phase 1

We deliberately **avoid** over-engineering (no LLVM/SSA register allocator, no incremental Salsa database in Phase 1, no macro engine). The minimum sound architecture has **6 cleanly bounded stages**:

```text
VirtualFileSystem (CLI fs or Browser VFS/Worker)
  └── 1. ModuleGraph Loader (Lexer + Parser per file, topological sort, E204 cycle check)
        └── 2. Typed Semantic Analyzer (Structured Type algebra, cross-module symbols, exhaustiveness, permission provenance)
              └── 3. HIR Lowering (Desugar `?`, `match`, `defer`, `with`, `${expr}`, `worker fn` dispatcher)
                    └── 4. Reachability / Tree-Shaker (Mark live functions/stdlib helpers from entry points)
                          └── 5. Hygienic ES2022 Emitter + Multi-File VLQ Source Map v3
                                └── 6. Target Adapter (lang-target-toolbox -> AppManifest + .tbapp)
```

### Why Incremental Compilation Remains Easy Later
By designing Stage 1 & 2 around **per-module content hashes** (`sha256(fileText)`) and **explicit exported module interfaces (`ModuleInterface`)**, Phase 4's browser Web Worker language service can cache parsed ASTs and unchanged module interfaces without rewriting `lang-core`.
