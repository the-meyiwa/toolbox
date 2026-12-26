# Language Design Decision Register (ADRs)

> **Formal Owner Sign-Off (Phase 1 Authorised):** All 6 blocking design decisions (`OQ-001`, `OQ-002`, `OQ-003`, `OQ-008`, `OQ-009`, `OQ-010`) have been formally approved by the project owner and are locked for Phase 1:
> 1. **Official Identity**: Name **Loom**, source extension `.loom`, manifest `project.loom`.
> 2. **UI Architecture**: Pure typed `std/ui` library + `toolbox/ui` bindings (no `view` keyword in `lang-core` during Phases 1–4).
> 3. **Numeric Semantics**: Strict safe `Int` ($\pm(2^{53}-1)$, truncating `/` toward zero) + IEEE-754 `Float`, zero implicit `Int -> Float` conversion, explicit conversions required.
> 4. **String Interpolation**: `"${expression}"` handled directly by lexer and parser; ordinary `{`/`}` remain plain text.
> 5. **Collection Mutability**: `let` (immutable binding) vs `var` (mutable binding) is distinct from collection mutability; `List`/`Map`/`Set` are read-only by default; mutation requires explicitly mutable collections (`MutList`/`MutMap`/`MutSet`).
> 6. **Map Syntax**: `{}` reserved strictly for blocks; empty maps use `Map.new()`; map literals use `#{ key: value }`.

This register coordinates Workstreams A–F, Phase 1, and Phase 2 implementation so every package and document adheres to one coherent set of architectural decisions.

### Phase 2 Architectural Decisions (Added)
* **ADR-016 (Portable Reactive `std/ui` Model)**: `std/ui` lives in `packages/lang-stdlib/` (zero Toolbox dependencies) using typed component functions + explicit immutable `State<T>`/`Derived<T>` handles + dependency-tracking `mount_app` with microtask batching, focus restoration, and `.dispose()` teardown (no Virtual DOM bloat, no UI keywords in `lang-core`).
* **ADR-017 (Dual Main/Worker Tree Shaking)**: `lang-core/hir.ts` tracks `workerReachableStdSymbols` independently from `reachableStdSymbols` so main-thread DOM/UI helpers never leak into `source.workerJs`.

---

## ADR-001: Working Identity & Target Domain
* **Decision**: Design a general-purpose, statically typed, expression-oriented language with first-class Toolbox integration via a decoupled target adapter. Use **Loom** (`.loom`) strictly as a *provisional working name* pending owner sign-off.
* **Alternatives Considered**: (a) Pure UI DSL / HTML template language; (b) TypeScript superset; (c) Dynamic scripting language like Python/Lua.
* **Reasoning**: Toolbox needs a real general-purpose language capable of business logic, data processing, automation, libraries, and future server/CLI targets—not an HTML generator or a JS reskin.
* **Consequences**: `lang-core` must remain 100% free of Toolbox imports; UI support is an optional ergonomic layer over general functions/data, not the core grammar.
* **Dependencies**: None.
* **Reversibility**: Working name and file extension are trivially reversible before Phase 1 public release; general-purpose core architecture is foundational.

## ADR-002: Clean Brace-Delimited, Semicolon-Optional Syntax
* **Decision**: Use brace-delimited blocks (`{ ... }`), optional semicolons (newline-terminated statements), `let` (immutable) / `var` (mutable), `fn`, `record`, `choice`, `trait`, `match`, and `use`.
* **Alternatives Considered**: (a) Indentation-sensitive Pythonic syntax; (b) Heavy C/JS syntax with mandatory semicolons, `const`/`function`/`=>`; (c) Lisp/ML syntax.
* **Reasoning**: Braces prevent copy-paste indentation breakage, make multi-line expressions and nested UI trees unambiguous, simplify CodeMirror/Lezer parsing and error recovery, while omitting semicolons and redundant parens (`if x > 0 { ... }`) keeps code visually calm.
* **Consequences**: Parser handles newline-significant statement boundaries cleanly while allowing multi-line continuations after binary operators and inside `()`, `[]`, `{}`.
* **Dependencies**: Workstreams A, B, E, F.
* **Reversibility**: Medium before v0.1; frozen once public code exists.

## ADR-003: Static Type System with Local Inference & Explicit Boundaries
* **Decision**: Static nominal typing for `record` and `choice` types, structural/trait polymorphism via `trait`, local bidirectional type inference for bindings/locals, and explicit parameter/return annotations on top-level `fn` signatures (optional return type defaults to `Void`).
* **Alternatives Considered**: (a) Gradual/optional typing like TypeScript; (b) Full Hindley-Milner global inference without annotations; (c) Dynamic typing.
* **Reasoning**: Local inference eliminates annotation clutter inside function bodies while explicit function signatures serve as self-documenting APIs, produce pinpoint compiler errors, and keep incremental IDE checking fast.
* **Consequences**: No implicit `any`; no `null`/`undefined` duality (only `Option<T>` / `T?`).
* **Dependencies**: ADR-002, ADR-004.
* **Reversibility**: Low once standard library is written.

## ADR-004: Explicit `Result<T, E>` + `?` Propagation Over Unchecked Exceptions
* **Decision**: Expected failures (I/O, storage, network, parsing, permission denial) return `Result<T, E>` (`Ok(v)` / `Err(e)`) with `?` early-propagation and exhaustive `match`. Unrecoverable programmer bugs (out-of-bounds, assertion failure) trap/panic and are isolated by Toolbox's sandbox boundary.
* **Alternatives Considered**: (a) JavaScript-style untyped `throw`/`try`/`catch`; (b) Go-style `(val, err)` tuples; (c) Checked Java exceptions.
* **Reasoning**: `Result<T, E>` makes failure paths visible in function signatures and pairs naturally with Toolbox's permission-gated fallible APIs (`fs`, `net`, `storage`) without verbose `if err != nil` boilerplate.
* **Consequences**: All fallible `toolbox/*` and `std/*` operations return `Result<T, Error>`.
* **Dependencies**: ADR-003.
* **Reversibility**: Low.

## ADR-005: Managed Memory (GC) + Immutability-by-Default + `defer`
* **Decision**: Rely on host-managed garbage collection, default immutability (`let`, value-update `record`s), and lexical `defer` statements for deterministic resource cleanup (handles, timers, subscriptions).
* **Alternatives Considered**: (a) Rust-style ownership & borrow checking; (b) Unrestricted mutable reference semantics; (c) Manual memory management (Zig-style allocators).
* **Reasoning**: Borrow checking conflicts with the core learnability principle for beginners and adds steep compiler complexity with zero runtime benefit when targeting ES2022 JS in a browser sandbox. Immutability-by-default prevents most aliasing bugs while keeping the mental model approachable.
* **Consequences**: Zero-overhead compilation to ES2022 JS and future WASM-GC; deterministic cleanup via `defer` compiles to `try { ... } finally { ... }`.
* **Dependencies**: ADR-001, ADR-007.
* **Reversibility**: Low.

## ADR-006: Structured `async`/`await` + Isolated `worker fn`
* **Decision**: First-class `async fn` and `await` with structured task combinators (`task.all`, `task.race`, `task.timeout`) and explicit `worker fn` declarations for CPU-bound isolated execution.
* **Alternatives Considered**: (a) Callback/Promise chaining; (b) Go-style implicit goroutines with shared memory; (c) Actors only.
* **Reasoning**: Maps directly to JS Promises on the browser main thread while `worker fn` maps 1:1 to Toolbox's `AppWorkerRunner` (`Toolbox.worker.run`) without inventing fake multi-threading in a single-threaded null-origin iframe.
* **Consequences**: Clear boundary between main-thread UI/SDK async work and isolated stateless worker computation.
* **Dependencies**: ADR-004, ADR-007.
* **Reversibility**: Medium.

## ADR-007: Initial Target — Self-Contained Classic ES2022 Script + `.tbapp` (`toolbox.app.v1`)
* **Decision**: First compiler backend targets classic ES2022 JavaScript wrapped in a deterministic IIFE (zero bare `import`/`export`, zero `eval`/`new Function`, zero external scripts/blobs) and emits `toolbox.app.v1` `.tbapp` packages with SHA-256 integrity.
* **Alternatives Considered**: (a) WebAssembly binary target first; (b) ES module output requiring runtime import maps; (c) Modifying `AppRuntime` to add a new host mode.
* **Reasoning**: Verified in `src/runtime/bridge/sandbox-bootstrap.ts:4-5, 302-304` and `src/runtime/packaging.ts:9-120`: Toolbox's `SANDBOX_CSP` blocks `wasm-unsafe-eval`, `blob:` scripts, and external `<script src>`, and injects `source.js` into a classic `<script>` tag. Targeting `.tbapp` + classic ES2022 gives 100% immediate compatibility with zero changes to `AppRuntime` and zero weakening of sandbox security.
* **Consequences**: Bundle size must respect `MAX_SOURCE_BYTES = 1 MiB` and `MAX_PACKAGE_BYTES = 2 MiB`; compiler must tree-shake stdlib helpers.
* **Dependencies**: Toolbox `packaging.ts`, `manifest.ts`, `sandbox-bootstrap.ts`.
* **Reversibility**: High—`lang-core` is target-agnostic; WASM or ESM backends can be added later as separate codegen packages.

## ADR-008: Static Permission Inference + Explicit Network Allowlist
* **Decision**: The Toolbox target adapter statically infers minimum required `AppPermission[]` from `use toolbox/*` imports and API calls, while requiring explicit `allow_origins` in the `app` block / manifest whenever `toolbox/net` is used. Runtime user consent via `PermissionService` remains unchanged.
* **Alternatives Considered**: (a) Fully manual permission lists (error-prone); (b) Automatic wildcard network permissions (insecure and rejected by `validateAppManifest`).
* **Reasoning**: Eliminates forgotten manifest permissions during development while strictly honoring `validateAppManifest`'s HTTPS `networkAllowlist` requirement and preventing privilege escalation (`SYSTEM_ONLY_PERMISSIONS` can never be emitted).
* **Consequences**: Developers get compile-time diagnostics if they use `net.fetch` without declaring allowed HTTPS origins; inferred permissions are surfaced transparently in diagnostics and Developer Studio.
* **Dependencies**: Toolbox `manifest.ts:344-358`, `permissions.ts`.
* **Reversibility**: High.

## ADR-009: Single-File Entry to Cohesive Multi-File Progression
* **Decision**: A single `.loom` file with an optional `app { ... }` header is a complete, buildable Toolbox application—zero configuration files required. Larger projects add a single optional `project.loom` manifest and `src/` modules, replacing `package.json`, `tsconfig.json`, bundler configs, and linter configs.
* **Alternatives Considered**: (a) Mandatory multi-file scaffolding (Node.js/Cargo-style); (b) Pure single-file-only scripts.
* **Reasoning**: Satisfies both learnability (a beginner writes one file and clicks Run) and scalability (larger apps organize modules cleanly under `src/` with one manifest and one lockfile).
* **Dependencies**: Workstreams A, D, E.
* **Reversibility**: High.

## ADR-010: Browser Web Worker Language Service for Developer Studio
* **Decision**: Run `lang-core` parsing, type checking, diagnostics, and completion inside a dedicated browser Web Worker communicating with CodeMirror 6 (`@codemirror/lint`, `@codemirror/autocomplete`, Lezer grammar), preserving 100% backwards compatibility with existing HTML/CSS/JS Studio projects.
* **Alternatives Considered**: (a) Remote LSP server on Render/Daytona; (b) Synchronous main-thread compilation on every keystroke.
* **Reasoning**: Browser Web Worker works offline, adds zero backend load or latency, never freezes the UI thread, and reuses the exact same TypeScript `lang-core` compiler.
* **Dependencies**: Workstreams B, E.
* **Reversibility**: High (a JSON-RPC adapter can wrap the same service for CLI/VS Code LSP later).

---

## Phase 0 Design Review Additions

## ADR-011: Built-In Canonical `Error` Type & Zero-Arg `Ok()` for `Void`
* **Decision**: Define a canonical built-in `record Error { code: Text, message: Text, detail: Text?, cause: Error? }` returned by all fallible `std/*` and `toolbox/*` APIs, and support zero-argument `Ok()` for `Result<Void, E>` instead of Rust's `Ok(())`.
* **Alternatives Considered**: (a) Untyped `Text` errors; (b) Mandatory Rust `From` trait boilerplate; (c) `Ok(())` unit tuple.
* **Reasoning**: Enables seamless `?` propagation across `std/json`, `toolbox/net`, `toolbox/storage`, and `toolbox/fs` while preserving structured error codes and clean beginner syntax.
* **Consequences**: Standard library and Toolbox target adapter share one uniform error contract (`STANDARD_LIBRARY_SPEC.md`).
* **Dependencies**: ADR-003, ADR-004.
* **Reversibility**: Medium before Phase 1.

## ADR-012: Exclude Untagged Union Types; Scope `trait` to Simple Method Contracts
* **Decision**: Do not support TypeScript-style untagged union types (`Int | Text`); use `Option<T>` (`T?`) for optionality and nominal `choice` for tagged sums. Restrict v1 `trait` to simple method contracts + single-bound generics (no trait inheritance, associated types, or HKTs).
* **Alternatives Considered**: (a) Untagged structural unions; (b) Full Rust trait system; (c) No traits at all.
* **Reasoning**: Preserves exhaustive `match`, unambiguous runtime tags, fast dictionary-passing JS codegen, and clean future native/WASM portability.
* **Consequences**: Clear conceptual separation between `record` (product), `choice` (sum), and `trait` (behaviour).
* **Dependencies**: ADR-003.
* **Reversibility**: High (additive features can be added in v2 without breaking v1).

## ADR-013: Strict Four-Tier Standard Library Separation (Demote `std/db` to Ecosystem)
* **Decision**: Enforce four distinct tiers: Tier 0 Prelude, Tier 1 Portable `std/*` (zero Toolbox imports), Tier 2 Toolbox Platform `toolbox/*`, and Tier 3 Third-Party Ecosystem. Demote `std/db` from `std/*` to Tier 3.
* **Alternatives Considered**: Bundling database drivers and Toolbox APIs inside one flat `std/*` namespace.
* **Reasoning**: Prevents Loom from becoming a Toolbox-only DSL and avoids baking premature SQL/ORM choices into the language core.
* **Consequences**: `std/http`, `std/fs`, and `std/ui` are defined as portable target-bound facades.
* **Dependencies**: ADR-001.
* **Reversibility**: High.

## ADR-014: Single Dispatcher & Compile-Time Serialization Checks for `worker fn`
* **Decision**: Compile all `worker fn` declarations into a single generated `source.workerJs` dispatcher (matching Toolbox's single-script `AppWorkerRunner`), statically enforcing JSON-serializable params/returns (`E313`) and forbidding `toolbox/*` or `std/ui` access inside worker bodies (`E310`).
* **Alternatives Considered**: One worker script per function (unsupported by Toolbox `AppSourceBundle`) or unchecked runtime serialization errors.
* **Reasoning**: Matches Toolbox's actual `src/runtime/hosts/worker-host.ts` contract without weakening sandbox isolation.
* **Consequences**: Developers can write multiple typed `worker fn`s per project with guaranteed compile-time safety.
* **Dependencies**: ADR-006, ADR-007.
* **Reversibility**: High.

## ADR-015: Hygienic Identifier Mangling & Symbol-Level Permission Provenance
* **Decision**: Phase 1 emitter MUST mangle module namespaces and escape JS globals (`window`, `document`, `Object`, `Error`, `Promise`) to prevent host-global shadowing (caught in prototype `packager.ts:154`). Permission inference MUST track symbol-level capability tags across the full `ModuleGraph` (fixing prototype's direct-call-only blind spot in `checker.ts:337`).
* **Alternatives Considered**: Raw identifier emission and AST-shape-only permission scanning.
* **Reasoning**: Eliminates subtle runtime bugs and security-usability gaps in multi-file apps.
* **Consequences**: Deterministic, collision-free JS output and accurate multi-file permission diagnostics (`inferred from file:line`).
* **Dependencies**: Phase 1 HIR & ModuleGraph.
* **Reversibility**: High.
