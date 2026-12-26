# Loom — Rigorous Design Review & Phase 1 Readiness Assessment

> **Review Scope:** Independent critical review of Phase 0 documentation (`docs/language/*.md`), isolated prototype (`packages/lang-prototype/`), and Toolbox runtime contracts (`src/runtime/`, `src/kernel/`).
> **Core Question:** *Are we building a coherent general-purpose programming language, or are we gradually building a more complicated way to write Toolbox applications?*

---

## 1. Phase 0 Prototype Baseline (Frozen Reference)

### 1.1 Git & Workspace State
* **Active Branch:** `rebirth`
* **Base Commit (`HEAD`):** `10898507f970b2b64d49528141fedea3f0446358`
* **Git Checkpoint Note:** The working tree contains prior uncommitted Toolbox application work on `rebirth`. Per repository hygiene rules (do not commit/push or alter existing Toolbox work without authorization), no synthetic commit or branch switch was performed; instead, the exact file manifest and test hashes below serve as the frozen Phase 0 baseline.
* **All Loom Files in Phase 0 Baseline (19 files):**
  * Documentation (9): `docs/language/{LANGUAGE_DESIGN,COMPILER_ARCHITECTURE,TOOLBOX_INTEGRATION,DEVELOPER_EXPERIENCE,DEVELOPER_STUDIO_INTEGRATION,DECISIONS,OPEN_QUESTIONS,PROTOTYPE_REPORT,ROADMAP}.md`
  * Prototype (9): `packages/lang-prototype/lang-core/{ast,checker,diagnostics,lexer,parser}.ts`, `lang-codegen-js/{emitter,sourcemap}.ts`, `lang-target-toolbox/packager.ts`, `examples/task-tracker.loom`
  * Tests (1): `tests/integration/lang-prototype.test.ts`
* **Verification Result:** `NODE_OPTIONS="--no-experimental-webstorage" npx vitest run tests/integration/lang-prototype.test.ts` → **3/3 passed (88ms)**; `npx tsc --noEmit` → **0 errors**.

### 1.2 Public Prototype Interfaces & Actual Behaviour
* **Entry Points:** `lex(source, file)`, `parse(source, file)`, `checkProgram(program)`, `emitJavaScript(program, model, opts)`, `compileToToolboxPackage(loomSource, file)`, `formatDiagnostic(diag, source)`.
* **Actually Implemented Syntax in Prototype:** `app { ... }`, `use a/b`, `record Name { field: Type = default }`, `[pub] [async] fn name(params) -> Ret { ... }`, `let` / `var`, assignment, `if`/`else`, `for x in xs`, `while`, `return`, `match` (`Ok`, `Err`, `Some`, `None`, literal, wildcard), `Ok()`, `Err()`, `Some()`, `None`, `await`, `?` (`await expr?` lifted to `(await expr)?`), `List` literals, record init, `{expr}` string interpolation, lambdas.
* **Specified in Docs but NOT Implemented in Prototype:** Multi-file `use ./module`, `choice` declarations, `trait`/`implement`, `record with { ... }` copy-update, `defer`, `worker fn`, generic type declarations (`fn foo<T>`), `Map`/`Set` literals, `std/*` library modules, `if let` narrowing, exhaustive `match` verification.
* **Implemented Diagnostics:** `E001`–`E003` (lexer), `E101`–`E103` (parser), `E201`–`E205` (resolution), `E301`–`E309` (type/mutability/`await`/`?`), `E401`–`E404` (Toolbox origin allowlist, system permissions, reserved `com.toolbox.*` IDs).

---

## 2. Critical Language Design Review

Below is an adversarial audit of `LANGUAGE_DESIGN.md` against Loom's philosophy. Every significant weakness found is documented with its concrete problem, alternatives, recommendation, and consequences.

### Issue 2.1: String Interpolation Syntax Contradiction (`${...}` vs `{...}`)
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:201` writes `"After 10 years: ${math.round(final_amount, 2)}"` while lines `106, 116, 235, 285, 308` write `"{mark} {self.title}"` without `$`.
2. **Problem Identified:** Two incompatible interpolation syntaxes appear in the same spec. Worse, bare `{...}` collides heavily with JSON strings, CSS rules, and regex quantifiers (`\d{2,4}`) in everyday code.
3. **Alternatives Considered:** (a) Bare `{expr}` (Python f-strings require an `f` prefix to avoid JSON collisions; bare `{` in *every* string causes constant escaping in JSON/CSS); (b) `${expr}` (Kotlin/JS/Dart style, unambiguous inside JSON/CSS/regex); (c) `\(expr)` (Swift style).
4. **Recommended Solution:** Standardize on **`${expr}`** across the entire language and prototype (with `\$` to escape a literal `${`), OR require a prefix like `f"{expr}"`. `${expr}` is cleaner, requires no string prefix, and never clashes with JSON `{ "a": 1 }` or regex `\d{3}`.
5. **Consequences:** Requires updating `examples/task-tracker.loom` and the Phase 1 lexer; eliminates a major real-world friction point when writing JSON, CSS, or regex literals.

### Issue 2.2: Empty Map Literal `{}` Ambiguity With Empty Block `{}`
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:210` writes `var totals: Map<Text, Float> = {}`.
2. **Problem Identified:** Because Loom is expression-oriented and uses `{ ... }` for blocks, `{}` is syntactically ambiguous between an empty `Block` (evaluating to `Void`) and an empty `Map` literal (e.g., inside `match x { _ => {} }` or `if cond { {} } else { ... }`).
3. **Alternatives Considered:** (a) Context-sensitive parser hack (fragile, poor error messages); (b) `[:]` (Swift style); (c) `Map.new()` / `#{ "a": 1 }` (Elixir/Clojure/explicit style).
4. **Recommended Solution:** Reserve `{ ... }` strictly for **blocks** and **record literals** (`TypeName { ... }`). Use **`Map.new()`** for empty maps and **`Map.of([...])`** or **`#{ "k": v }`** for map literals (with `[:]` as a viable alternative—tracked in `OPEN_QUESTIONS.md`).
5. **Consequences:** Completely eliminates LR/LL grammar ambiguity in both `lang-core/parser` and the Phase 4 Lezer grammar.

### Issue 2.3: Undefined `Void` Value (`Ok(())` vs `Ok(0)`)
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:290` uses `Ok(())` for `Result<Void, Error>`, while `packages/lang-prototype/examples/task-tracker.loom:62` resorts to `Ok(0)` because `()` isn't parsed.
2. **Problem Identified:** Returning `Ok(0)` for `Void` breaks type soundness, while `Ok(())` introduces an awkward Rust-ism (`()`) that beginners stumble over.
3. **Alternatives Considered:** (a) Rust unit `()`; (b) Zero-argument `Ok()` shorthand when `T = Void` (desugaring to `Ok(unit)`); (c) Dedicated `Unit` value `unit`.
4. **Recommended Solution:** Allow **`Ok()`** (zero-argument constructor) for `Result<Void, E>` and make `Void` the sole unit type (no `()` tuple noise needed in user code).
5. **Consequences:** Trivial parser rule (`Ok()` parses as `OkExpr(UnitLiteral)`), vastly cleaner ergonomic `async fn main() -> Result<Void, Error> { ... Ok() }`.

### Issue 2.4: Immutability-by-Default vs Mutable Collections (`let` vs `var`)
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:146` claims *"Bindings (`let`) and `record` fields are immutable by default. Mutation is opt-in (`var`)"*, yet line 280–285 shows `var tasks: List<Task> = ...; tasks.push(...)` without specifying whether `let tasks = ...; tasks.push(...)` is allowed or forbidden.
2. **Problem Identified:** If `let` only prevents rebinding (like JavaScript `const`), mutating `let xs = [1, 2]; xs.push(3)` silently violates the "immutable by default" promise. Conversely, if `List<T>` is deeply persistent/copy-on-write, `for` loops pushing 10,000 items become `O(n²)` unless builders exist.
3. **Alternatives Considered:** (a) JS `const` semantics (shallow binding immutability only); (b) Swift value-semantics collections (`let` makes the collection value immutable; `var` allows mutating methods `push`/`set`, with copy-on-write on alias); (c) Kotlin explicit `List<T>` (read-only) vs `MutList<T>` (mutable).
4. **Recommended Solution:** **Explicit read-only vs mutable collection distinction OR `var`-checked mutating methods**:
   * Best balance of simplicity & performance on ES2022 JS: Treat `List<T>`, `Map<K, V>`, `Set<T>` as **read-only by default when bound with `let` or passed as parameters** (no `push`/`set`/`remove` methods callable on `let` bindings or immutable params); mutating methods (`push`, `set`, `remove`) are only permitted on `var` local bindings or explicitly mutable types (`MutList<T>` / `MutMap<K, V>`).
5. **Consequences:** Preserves `O(1)` JS array/Map performance in local loops while genuinely honoring immutability-by-default across function boundaries (a function taking `items: List<Task>` is **guaranteed** not to mutate the caller's list!).

### Issue 2.5: Undefined Unified `Error` Type & `?` Composition
1. **Existing Proposal:** `LANGUAGE_DESIGN.md` mixes `Result<T, Error>` (Examples 3, 4, 5, 8) and `Result<T, Text>` (Examples 6, 7) without defining what `Error` actually is or how `std/json`'s error converts when `?` is used inside a function returning `Result<T, Error>`.
2. **Problem Identified:** Without a standard root `Error` record (or automatic error upcasting), calling `json.parse()?` and `net.get()?` inside the same function fails type checking!
3. **Alternatives Considered:** (a) Always use `Text` as error type (loses structured error codes/causes); (b) Rust `From` trait conversions (boilerplate-heavy for beginners); (c) A single built-in canonical `record Error { code: Text, message: Text, cause: Error? }` returned by all `std/*` and `toolbox/*` APIs, with domain-specific error `choice`s optional for libraries.
4. **Recommended Solution:** Make **`record Error { code: Text, message: Text, detail: Text?, cause: Error? }`** a built-in core type returned by all fallible `std/*` and `toolbox/*` operations, and allow `Err("message")` to ergonomically construct `Error { code: "app.error", message: "message" }` when the expected type is `Error` (while still supporting custom `choice MyError` for typed domain APIs).
5. **Consequences:** `?` works effortlessly across `std/json`, `toolbox/net`, `toolbox/storage`, and `toolbox/fs` in one function with zero boilerplate, while retaining structured codes (`"permission.denied"`, `"net.timeout"`, `"json.syntax"`).

### Issue 2.6: Numeric Semantics & Prototype Integer Division Bug
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:132, 196, 317` uses distinct `Int` and `Float`, requires `Float.from_int(years)`, and assumes `m.cents / 100` is integer division. Meanwhile, `checker.ts:39` silently widens `Int` to `Float` AND `emitter.ts:84` emits raw JS `/` (`5 / 2 === 2.5`!).
2. **Problem Identified:** Direct contradiction between spec and prototype, and a silent correctness bug on integer division.
3. **Alternatives Considered:** (a) Unified `Num` (JS semantics—loses integer exactness); (b) Strict `Int` (53-bit safe integers on JS target, `Math.trunc(a / b)` for `/`, division-by-zero traps or checked `div` returning `Option`) + `Float` (IEEE-754 f64) with **no** silent implicit coercion (explicit `Float.from_int(n)` / `Int.truncate(f)` / `Int.round(f)`).
4. **Recommended Solution:** Adopt **strict `Int` (53-bit safe integer on JS) and `Float` (f64)**, remove implicit `Int -> Float` coercion from `checker.ts`, emit `Math.trunc(a / b)` (or `(a / b) | 0` only when proven 32-bit) for `Int / Int`, and provide `Int.checked_div(a, b) -> Int?` for safe division.
5. **Consequences:** Deterministic, predictable arithmetic with zero JS float surprises in financial/index math (`m.cents / 100 === 2`).

### Issue 2.7: `choice` vs Union Types & `trait` Scope
1. **Existing Proposal:** Spec has `choice` (tagged ADTs) and `trait`/`implement`, but doesn't explicitly rule out untagged TypeScript union types (`Int | Text`) or constrain `trait` complexity.
2. **Problem Identified:** Untagged union types complicate runtime dispatch, pattern matching, and future native/WASM backends; unbounded Rust-like traits (HKTs, associated types, specialization) bloat compiler complexity.
3. **Recommended Solution:**
   * **Explicitly exclude untagged union types (`A | B`).** Use `Option<T>` (`T?`) for optional values and nominal `choice` for tagged sums.
   * **Constrain `trait` in v1** to simple method signatures (`trait Name { fn method(self, ...) -> R }`) + explicit `implement Trait for Type`, with single-bound generics (`fn sort<T: Comparable>(items: List<T>)`). No trait inheritance chains, no associated types, no orphan implementations.
4. **Consequences:** Clean, fast, unambiguous dispatch (dictionary-passing in JS codegen) and easy learnability.

### Issue 2.8: `worker fn` Serialization & Multi-Worker Dispatch Underspecified
1. **Existing Proposal:** `LANGUAGE_DESIGN.md:166-173` proposes `worker fn` compiling to `source.workerJs`, assuming 1:1 mapping to `Toolbox.worker.run`.
2. **Problem Identified:** Toolbox's `AppSourceBundle` (`src/runtime/manifest.ts:61`) only allows **one** `workerJs` script per app, and `AppWorkerRunner` (`src/runtime/hosts/worker-host.ts:5-56`) has **zero** `window.Toolbox` access, **zero** DOM access, and `connect-src 'none'`. Multiple `worker fn`s, non-serializable arguments (closures/DOM nodes), and cancellation/timeouts were left unspecified.
3. **Recommended Solution:**
   * Compile all `worker fn` declarations into a single generated `source.workerJs` dispatcher (`async (msg) => { switch (msg.__fn) { ... } }`).
   * Enforce at compile time: (1) `worker fn` parameters & return types must be **pure serializable data** (`Int`, `Float`, `Text`, `Bool`, `Bytes`, `List`, `Map`, `Option`, `Result`, `record`, `choice`—no functions or UI handles), (2) `worker fn` bodies **cannot** call `toolbox/*` or `ui/*` modules (compile error `E310`), and (3) every `worker fn` call returns `Result<T, Error>` (handling worker timeout/crash cleanly) with optional timeout (`worker.with_timeout(5000, crunch(n))`).
4. **Consequences:** Makes `worker fn` genuinely sound and directly compatible with Toolbox's real `AppWorkerRunner`.

### Issue 2.9: `app { ... }` Block Coupled Into Core Syntax (`lang-core`)
1. **Existing Proposal:** `packages/lang-prototype/lang-core/ast.ts` has `AppMetaDecl` (`app { ... }`) as a core language keyword.
2. **Problem Identified:** Putting Toolbox-flavored `app { ... }` into `lang-core`'s grammar risks blurring the boundary between a general-purpose language and a Toolbox-specific DSL.
3. **Recommended Solution:** Keep `app { ... }` as a **generic, target-agnostic metadata block** in `lang-core` (a typed key-value metadata AST node `MetaBlockDecl` interpreted by whichever target adapter compiles the file—Toolbox reads `id`/`category`/`allow_origins`, a future CLI target reads `name`/`bin`, and libraries omit it entirely). Better yet: in multi-file projects, metadata lives strictly in `project.loom`—never duplicated in `src/*.loom`.
4. **Consequences:** `lang-core` remains 100% general-purpose; single-file scripts stay zero-config.

---

## 3. Project Structure & Developer Experience Review

### Does Loom Actually Beat Node.js Project Complexity?
**Yes—provided we keep strict discipline against config creep.**

| Concern | Typical Node/TS App | Loom Single-File | Loom Multi-File |
| --- | --- | --- | --- |
| Config files | `package.json`, `tsconfig.json`, `vite.config.ts`, `.eslintrc`, `.prettierrc`, `vitest.config.ts` (6+) | **0** (inline `app { ... }`) | **1** (`project.loom`) + auto `project.lock` |
| Dependency tree | `node_modules/` (thousands of files) | None (bundled `std/*`) | Global content-addressed cache |
| Build/test/format tools | `tsc` + `vite` + `eslint` + `prettier` + `vitest` | `loom` (one CLI) | `loom` (one CLI) |

### Concrete Progression: Simple Single-File → Large Multi-File App

**Stage 1 — Simple Utility (1 file, 0 config):**
```text
csv-cleaner.loom
```
Run `loom run csv-cleaner.loom` or `loom pack csv-cleaner.loom`.

**Stage 2 — Growing Application (Cohesive Multi-File, 1 manifest):**
```text
invoice-studio/
├── project.loom          # Metadata, target, allow_origins, dependencies, formatting/lint defaults
├── project.lock          # Deterministic SHA-256 lockfile
├── src/
│   ├── main.loom         # Entry point (imports ./domain/invoice, ./io/export, ./ui/app)
│   ├── domain/
│   │   ├── invoice.loom  # Pure business logic (100% Toolbox-independent, testable anywhere)
│   │   └── tax.loom
│   ├── io/
│   │   └── export.loom   # Serialization & file export
│   └── ui/
│       └── app.loom      # Toolbox UI composition
├── assets/               # Auto-bundled into source.files
└── tests/
    └── invoice_test.loom # Discovered automatically by `loom test`
```

**Design Gap Caught in `DEVELOPER_EXPERIENCE.md`:**
* **Entry point precedence rule was missing:** If both `project.loom` AND `src/main.loom` have an `app { ... }` block, which wins? **Rule:** When `project.loom` exists, `project.loom` is the **sole source of truth** for metadata/dependencies/allowlists; an inline `app { ... }` block inside `src/*.loom` emits diagnostic `E405` to prevent split-brain configuration.
* **Formatting & lint settings:** Do NOT add `.loomfmt` or `.loomlint` files. Opinionated formatting has zero knobs (like `gofmt`); any rare lint suppression is explicit in `project.loom` or inline `// loom:allow(...)`.

---

## 4. Open Questions Review & Recommendations (Section 8)

| ID | Question | Competing Approaches | Recommendation | Owner Approval Required? |
| --- | --- | --- | --- | --- |
| **OQ-001** | Official language name & file extension | Keep `Loom` (`.loom`) vs rename (`Craft`, `Forge`, `Kestrel`, etc.). Note: "Loom" is memorable, calm, fits Toolbox's craftsmanship aesthetic, and `.loom` is concise & distinct (minor ecosystem collision with Loom video app, none in compilers). | Retain **Loom (`.loom`)** unless owner prefers a different brand name. Do **not** rename until approved. | **YES (Owner Decision)** |
| **OQ-002** | UI Model: Declarative `view` syntax vs pure `std/ui` library | (A) Built-in `view` syntax in `lang-core`; (B) Pure typed `std/ui` library (`ui.column([...])`); (C) Target-level syntax sugar later. | **Adopt (B) Pure Typed `std/ui` Library for Phase 1–2.** Keeps `lang-core` 100% general-purpose, avoids turning Loom into an HTML generator, guarantees non-Toolbox portability, and leaves optional `view` sugar reversible for Phase 5 if real user apps prove it's needed. | **YES (Owner Decision)** |
| **OQ-003** | Numeric semantics (`Int` vs `Float`) | (A) Unified `Num` (JS); (B) Strict `Int` (53-bit safe on JS, truncating `/`) + `Float` (f64), explicit conversions only; (C) `BigInt` for `Int`. | **Adopt (B) Strict `Int` + `Float` with explicit conversions and `Math.trunc` integer division.** Avoids JS float bugs in money/indexes without `BigInt` interop penalties. | **YES (Owner Decision)** |
| **OQ-004** | Source-map stack trace decoding in `SandboxFrame` | (A) Keep raw message-only console; (B) Forward `lineno`/`colno`/`stack` in `tb:app-log` (`sandbox-bootstrap.ts:201-206`) and decode via VLQ map in Studio. | **Adopt (B) in Phase 4** (tiny, non-breaking enhancement; zero CSP weakening). | No (Phase 4 technical detail) |
| **OQ-005** | Remote package registry & cryptographic signing | (A) Local `.tbapp` only forever; (B) R2 + Supabase registry + Ed25519 signing in Phase 5. | **Defer to Phase 5** behind an abstract `PackageResolver` interface in Phase 1–3. | No (Deferred to Phase 5) |
| **OQ-006** | Future WASM / ES module sandbox support | (A) Classic ES2022 forever; (B) Optional `'wasm-unsafe-eval'` CSP opt-in in Phase 5. | **Keep strict classic ES2022 CSP for Phases 1–4**; evaluate WASM opt-in only if concrete perf workloads demand it in Phase 5. | No (Deferred to Phase 5) |
| **OQ-007** | Permission audit guards (`deny_permissions`) | (A) Additive `extra_permissions` only; (B) Support both `extra_permissions` and `deny_permissions` in `project.loom` / `app`. | **Adopt (B)**—vital supply-chain safeguard so imported libraries cannot silently add `network` or `fs:write`. | No (Recommended default) |
| **OQ-008 (NEW)** | String interpolation syntax (`${expr}` vs `{expr}`) | Bare `{expr}` vs `${expr}` vs `f"{expr}"`. | **Adopt `${expr}`** (unambiguous in JSON, CSS, regex). | **YES (Owner Decision)** |
| **OQ-009 (NEW)** | Collection mutability model (`let` vs `var` / `MutList`) | Shallow JS `const` vs `var`-gated mutating methods / read-only `List<T>` params. | **Adopt read-only `List`/`Map`/`Set` for `let` & params; mutating methods allowed on `var` locals (or explicit `MutList<T>`).** | **YES (Owner Decision)** |
| **OQ-010 (NEW)** | Empty Map literal syntax (`{}` ambiguity) | `Map.new()` + `#{ k: v }` vs `[:]` (Swift style). | **Adopt `Map.new()` and `#{ k: v }`** so `{}` is strictly a block. | **YES (Owner Decision)** |

---

## 5. Realistic 8-Program Evaluation (Loom vs TypeScript/JS in Toolbox)

Evaluating all 8 required domains (simple utility, data processing, multi-module business app, persistent Toolbox app, network app, reusable library, async concurrent app, complex interactive UI):

| Example Domain | Source Files (Loom vs TS/Toolbox) | Config Files | Key Loom Advantage | Current Honest Limitation |
| --- | --- | --- | --- | --- |
| 1. Simple utility | 1 vs 2–3 | 0 vs 2 | Zero setup, strict `Int`/`Float`, clean `match` | Needs Phase 1 `std/math` + CLI `loom run` |
| 2. Data processing | 1 vs 2–3 | 0 vs 2 | `record`, typed `List`/`Map` pipelines, no `undefined` | Needs Phase 1 `std/collections` (`filter`/`map`/`group_by`) |
| 3. Multi-module business app | `N` in `src/` vs `N` | 1 (`project.loom`) vs 5+ | Zero bundler config, cycle detection (`E204`), pure domain modules | Multi-file module graph not yet built (Phase 1) |
| 4. Persistent Toolbox app | 1 vs 4 (`manifest`, `html`, `css`, `js`) | 0 vs 1 | Auto-inferred `storage` permission + typed `Result` | Verified working end-to-end in prototype |
| 5. Network-dependent app | 1 vs 4 | 0 vs 1 | Compile-time `allow_origins` check (`E401`/`E402`) prevents runtime CORS/allowlist failures | Needs Phase 1 `std/json` runtime |
| 6. Reusable library | `src/*.loom` | 1 (`project.loom`) | `pub` visibility, built-in `loom test`, target-independent | Needs Phase 1–3 multi-file + test runner |
| 7. Async concurrent work | 1 vs 3–4 | 0 vs 2 | Structured `task.all`/`timeout`, typed `worker fn` dispatch | Needs Phase 1 `std/task` + `worker fn` codegen |
| 8. Complex interactive UI | 3–5 in `src/` | 1 vs 5+ | Typed state + reactive `std/ui` + `--tb-*` theming | Reactive state diffing in `std/ui` is Phase 2–3; React/TS currently richer for massive UIs |

**Honest Bottom Line:** Loom delivers **real, measurable advantages** over raw JS/TS in Toolbox for safety (no `null`/`undefined`, explicit `Result`, compile-time permission & origin checks) and project simplicity (1 file or 1 `project.loom`, zero bundler sprawl). For **complex interactive UIs** (Example 8), Loom's pure `std/ui` library will initially be simpler than React 19—that is acceptable and intentional so UI concerns do not hijack the general-purpose language core.
