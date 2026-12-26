# Technical Feasibility Prototype Report (Workstream F)

## 1. Objective & Scope

To validate the core assumptions of Workstreams A–E without modifying any existing Toolbox runtime code, we built a self-contained, zero-dependency proof-of-concept compiler in `packages/lang-prototype/` and tested it end-to-end against Toolbox's real `parseAppPackage()`, `AppRuntime`, `AppRegistry`, and `buildSandboxSrcdoc()` in `tests/integration/lang-prototype.test.ts`.

### Prototype Directory Layout
```text
packages/lang-prototype/
├── lang-core/
│   ├── diagnostics.ts      # Structured diagnostics (code, severity, span, why, hint, excerpt formatter)
│   ├── lexer.ts            # Full tokenizer with line/col spans, comments, strings, operators
│   ├── ast.ts              # Strongly typed AST (records, fns, match, Result/Option, async/await/?)
│   ├── parser.ts           # Recursive-descent + Pratt parser with newline termination & await/? lifting
│   └── checker.ts          # Two-pass name resolver, local type checker, immutability & effect collector
├── lang-codegen-js/
│   ├── sourcemap.ts        # Zero-dependency Base64-VLQ Source Map v3 encoder
│   └── emitter.ts          # Deterministic ES2022 classic-script IIFE emitter (zero bare imports/eval)
├── lang-target-toolbox/
│   └── packager.ts         # Static permission inference, origin allowlist guard, manifest & SHA-256 .tbapp emitter
└── examples/
    └── task-tracker.loom   # Real single-file interactive Toolbox application
```

---

## 2. What Was Successfully Demonstrated (Verified by Automated Tests)

All 3 integration test suites in `tests/integration/lang-prototype.test.ts` pass (`89ms`):

1. **Real Single-File Loom Program (`examples/task-tracker.loom`)**:
   * Demonstrates `app { ... }` metadata, `use toolbox/{storage,notifications,window,ui}`, typed `record Task` with default field value (`done: Bool = false`), `List<Task>` iteration, `var` vs `let` mutability, string interpolation, `Result<T, E>` + `?` propagation + `match` recovery, `async fn`/`await`, and themed UI rendering.
2. **Deterministic Compilation & CSP Compliance**:
   * Compiling twice produces **byte-for-byte identical JS** and **identical SHA-256 integrity hashes**.
   * Generated output contains zero bare `import`, zero bare `export`, zero `eval()`, and zero `new Function()`.
   * Emits a valid **Source Map v3** (`version: 3`, `sources: ['task-tracker.loom']`, Base64-VLQ `mappings`).
3. **Minimal Static Permission Inference & Security Guards**:
   * `task-tracker.loom` statically infers `['notifications', 'storage', 'window:manage']`—no manual manifest list required and no extraneous permissions requested.
   * Negative tests confirm compile-time rejection for:
     * `E302`: Reassigning immutable `let` binding.
     * `E301`: Implicit `Text + Int` concatenation.
     * `E401`: Calling `toolbox/net` without `allow_origins`.
     * `E403`: Attempting `extra_permissions: ["system:apps"]` privilege escalation.
     * `E404`: Using reserved `com.toolbox.*` app ID.
4. **End-to-End Toolbox Runtime Compatibility (Zero Runtime Modifications)**:
   * Emitted `.tbapp` passes Toolbox's real `parseAppPackage()` (`src/runtime/packaging.ts`) with verified SHA-256 integrity.
   * Installs cleanly via `AppRuntime.installPackage()`, registers in `AppRegistry`, launches via `AppRuntime.launchApp()`, and generates a CSP-enforced `srcDoc` via `buildSandboxSrcdoc()` containing verbatim `SANDBOX_CSP`.
5. **Live Execution & Error Recovery**:
   * Executing compiled JS against a live `Toolbox` SDK harness verifies `window.setTitle`, `storage.set`, `notifications.send`, `lifecycle.ready()`, and DOM output (`"Synced: 1 of 2 completed"`).
   * Simulating a denied `storage` permission triggers `Err` propagation through `?` in `save_tasks()` and cleanly recovers via `match`, rendering `"Offline fallback: Permission \"storage\" denied"`.

---

## 3. Real Engineering Insight Discovered During Prototyping

* **`await expr?` Operator Precedence**: Initial Pratt/unary parsing bound `?` tighter than `await`, producing `AwaitExpr(TryExpr(call))` which ran `__try()` on a pending `Promise` instead of the resolved `Result`. The live permission-denial recovery test immediately caught this, leading to an explicit precedence rule in `parser.ts` where `await expr?` binds as `(await expr)?`. This rule is now codified for Phase 1.

---

## 4. Intentional Prototype Limitations (Not Yet Built)

* Multi-file module graph linking (`use ./other`) is specified in Workstream B/D but not implemented in this single-file prototype.
* Full generics unification, `choice` exhaustiveness checking, `trait`/`implement` dispatch, `defer`, and `worker fn` extraction are specified in `LANGUAGE_DESIGN.md` and deferred to Phase 1.
* Prototype does not touch `DeveloperStudioApp.tsx` or `CodeMirrorPane.tsx` (Phase 4).
