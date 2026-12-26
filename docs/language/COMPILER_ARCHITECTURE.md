# Compiler Architecture (Workstream B)

## 1. Architectural Separation (`ADR-001`, `ADR-007`)

The compiler is structured as independent, pure TypeScript modules with strict unidirectional dependencies. **`lang-core` never imports anything from Toolbox.**

```mermaid
flowchart LR
  Source[".loom Source(s)"] --> Lexer["1. Lexer\n(Tokens + SourceSpans)"]
  Lexer --> Parser["2. Recursive-Descent + Pratt Parser\n(Typed AST + Error Recovery)"]
  Parser --> Resolver["3. Name Resolution & Module Graph\n(Cycle Check + Scope Table)"]
  Resolver --> Checker["4. Type Checker & Semantic Analyzer\n(Inference + Exhaustiveness + Effects)"]
  Checker --> Lower["5. Typed IR (HIR)\n(Desugared `?`, `match`, `defer`, `with`)"]
  Lower --> Opt["6. Lightweight Optimizer\n(Tree-Shaking + Dead Code + Constant Fold)"]
  Opt --> Codegen["7. ES2022 Classic-Script Emitter\n(Deterministic IIFE + VLQ Source Map v3)"]
  Codegen --> Target["8. Target Adapter\n(lang-target-toolbox -> .tbapp)"]
```

### Recommended Physical Repository Layout
Following Toolbox's modular repository conventions without colliding with `src/` or `legacy-toolbox/`:

```text
packages/
├── lang-core/             # Lexer, Parser, AST, Name Resolver, Type Checker, Diagnostics, HIR
├── lang-codegen-js/       # ES2022 classic-script backend, optimizer, VLQ Source Map v3
├── lang-stdlib/           # Core std/* runtime helpers (tree-shakeable pure ES2022)
├── lang-target-toolbox/   # Toolbox SDK bindings, permission inference, manifest & .tbapp emitter
├── lang-cli/              # `loom` CLI (init, build, run, test, fmt, check, pack)
└── lang-editor/           # CodeMirror 6 Lezer grammar, Worker language service, lint/autocomplete
```

*(For Workstream F, the isolated proof-of-concept prototype lives in `packages/lang-prototype/` following these exact module boundaries.)*

---

## 2. Pipeline Stage Specifications

### 2.1 Lexer (`lang-core/lexer`)
* **Status:** **Implemented** in `packages/lang-core/lexer.ts`.
* Produces flat `Token[]` with exact `SourceSpan { file, start, end, line, col, endLine, endCol }`.
* Handles keywords (`use`, `as`, `pub`, `let`, `var`, `fn`, `async`, `worker`, `record`, `choice`, `trait`, `implement`, `match`, `if`, `else`, `for`, `in`, `while`, `return`, `defer`, `await`, `with`, `true`, `false`, `Ok`, `Err`, `Some`, `None`; `app` and `project` are contextual top-level keywords), operators (`->`, `=>`, `??`, `==`, `!=`, `<=`, `>=`, `&&`, `||`, `?`), map start `#{`, string literals with lexer-native `${expr}` interpolation and escape validation (`E004`), and `//` + nested `/* */` comments.
* Never throws on invalid characters: emits an `E001` diagnostic and continues scanning so IDEs receive complete token streams.

### 2.2 Parser & AST (`lang-core/parser`, `lang-core/ast`)
* **Recursive-descent** for declarations/statements (`app`, `use`, `record`, `choice`, `fn`, `let`, `var`, `if`, `for`, `while`, `match`, `return`, `defer`) combined with a **Pratt parser** for operator precedence.
* **Statement Termination**: Newlines terminate statements unless preceded by a continuation token (`.`, `+`, `-`, `*`, `/`, `&&`, `||`, `??`, `=`, `,`, `=>`) or inside unclosed `()`, `[]`. Optional `;` is accepted cleanly.
* **Error Recovery**: Synchronizes on block boundaries (`}`, top-level keywords) so a single syntax typo still yields partial AST + type diagnostics for the rest of the file.

### 2.3 Semantic Analysis & Type Checker (`lang-core/checker`)
* **Status:** **Implemented (Phases 1 & 2)** in `packages/lang-core/checker.ts` + `packages/lang-core/hir.ts` (including parameterized opaque handles `State<T>`/`Derived<T>`/`Subscription`/`Regex`, bidirectional `ListExpr` checking, cross-module `pub choice` variants, and dual main/worker tree-shaking).
* **Two-Pass Analysis**:
  1. **Declaration Pass**: Collects all `record`, `choice`, `trait`, and `fn` signatures across modules (allowing mutual recursion without forward declarations) and detects duplicate declarations (`E201`) and circular module imports (`E204`).
  2. **Body Checking Pass**: Performs local bidirectional type inference (`let x = ...`), verifies `var` mutability before assignment (`E302: Cannot assign to immutable binding 'x'`), validates function call arities and argument types (`E304`), checks `?` usage only inside functions returning `Result` (`E308`), and verifies `match` exhaustiveness on `choice` / `Result` / `Option`.
* **Side-Channel Effect Summary**: Collects referenced module symbols (`toolbox/storage`, `toolbox/net`, `toolbox/fs`, etc.) in a clean `SemanticModel` without coupling `lang-core` to Toolbox permission semantics—the Toolbox target adapter reads the `SemanticModel` to infer permissions.

### 2.4 Intermediate Representation (HIR) — Justified Restraint
* **Design Decision**: Use a **single lightweight High-Level IR (HIR)**—*not* an SSA/LLVM-style multi-stage IR—for the ES2022 JS backend.
* **Why One HIR Is Enough**: Desugaring `?` propagation, `match` expressions, `record with { ... }` updates, `defer` → `try/finally`, and string interpolation into explicit HIR nodes keeps the JS emitter trivial, deterministic, and easy to map 1:1 to source locations, while remaining clean enough for future WASM/ESM backends to consume.
* *(In the Workstream F prototype, AST → Checked Program → ES2022 Emitter validates the pipeline directly without premature IR boilerplate.)*

---

## 3. ES2022 Classic-Script Backend & Determinism (`ADR-007`)

Verified constraints from `src/runtime/bridge/sandbox-bootstrap.ts:4-5, 302-304`:
* **Output Wrapper**: Single deterministic Immediately-Invoked Function Expression `(function () { "use strict"; ... })();` (or `async` IIFE if top-level/main async entry exists).
* **Zero Forbidden Constructs**: Never emits bare `import`, bare `export`, `eval()`, `new Function()`, dynamic `import()`, external `<script src>`, or `blob:` URLs.
* **Tree-Shaken Runtime Helpers**: Only emits runtime primitives actually referenced by the program (`__ok`, `__err`, `__some`, `__none`, `__try`, `__ui`, etc.), keeping minimal apps under ~2 KB—well below Toolbox's `MAX_SOURCE_BYTES = 1 MiB`.
* **Determinism**: Sorted symbol/helper emission order, zero timestamps inside `source.js`, deterministic synthetic temporary names (`_t0`, `_t1`, ...) so identical source + compiler version produce byte-for-byte identical JS and identical SHA-256 `.tbapp` hashes.

---

## 4. Source Map v3 Strategy (`lang-codegen-js/sourcemap`)

* Every emitted statement and expression records its originating `SourceSpan` (`line`, `col`) as lines are written to the code buffer.
* Encodes standard **Source Map v3** (`version: 3`, `file`, `sources`, `sourcesContent`, `names`, Base64-VLQ `mappings`) using zero external dependencies.
* Source maps are returned in `CompileOutput.sourceMap` for Developer Studio debugging and CLI tooling without bloating `source.js` inside production `.tbapp` packages (optional `debug` mode can embed in `files['app.js.map']`).

---

## 5. Diagnostic Architecture (`lang-core/diagnostics`)

Every diagnostic includes:
* `code`: Stable code (`E0xx` Lexer, `E1xx` Parser, `E2xx` Resolution, `E3xx` Type/Semantic, `E4xx` Target/Permission, `Wxxx` Warnings).
* `severity`: `'error' | 'warning' | 'info'`.
* `message`: Clear explanation of **what** went wrong.
* `span`: Exact `{ file, line, col, endLine, endCol }`.
* `reason`: **Why** it is invalid.
* `hint`: Actionable suggestion for **how to fix it**.

Example formatted diagnostic:
```text
error[E401]: Network request requires an explicit origin allowlist
  --> task-tracker.loom:12:15
   |
12 |   let res = await net.get("https://api.example.com/items")?
   |                   ^^^^^^^
   = why: Toolbox requires every HTTPS origin accessed via `toolbox/net` to be listed in `networkAllowlist`.
   = hint: Add `allow_origins: ["https://api.example.com"]` to your `app { ... }` block.
```

---

## 6. Compiler Testing Strategy
1. **Golden Lexer & Parser Tests**: Snapshot ASTs and error-recovery outputs across valid and malformed programs.
2. **Type-Checker Positive & Negative Matrix**: Verify every error code (`E301`–`E399`) triggers with accurate line/column spans.
3. **Deterministic Codegen Tests**: Compile identical inputs twice and assert byte-for-byte equality + zero forbidden tokens (`eval`, `new Function`, bare `import`/`export`).
4. **Source Map VLQ Verification**: Decode emitted VLQ segments and verify line/column mappings resolve to exact `.loom` lines.
5. **End-to-End Toolbox Runtime Execution**: Package into `.tbapp`, verify via `parseAppPackage()`, install via `AppRuntime.installPackage()`, build `srcDoc` via `buildSandboxSrcdoc()`, and execute against a live `ToolboxSDK` harness.
