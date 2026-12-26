# Programming Language & Compiler Compatibility Assessment

## 1. Execution Environment Constraints (`IMPLEMENTED` Facts)

| Dimension | Current Toolbox Behaviour | Evidence | Compiler Implication |
| --- | --- | --- | --- |
| **JS Target** | Modern browser ES2022 (`tsconfig.json:3`, Vite ESM) | `tsconfig.json:3` | Compiler targeting ES2020–ES2022 runs natively in all supported browsers without polyfills. |
| **Sandbox CSP** | `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';` | `src/runtime/bridge/sandbox-bootstrap.ts:4-5` | **Blocks** `<script src>`, `blob:` scripts, `eval`/`new Function`, dynamic `import()` of external URLs, `WebAssembly.compile/instantiate` (no `wasm-unsafe-eval`), and direct `fetch()`/`WebSocket`. |
| **Script Injection** | `source.js` is injected into a classic `<script>` tag inside `srcDoc` (not `type="module"`) | `src/runtime/bridge/sandbox-bootstrap.ts:302-304` | Compiled JS output must be a **single classic-script bundle (IIFE / UMD-free)** with no bare `import`/`export` statements unless `sandbox-bootstrap.ts` is extended for ES modules. |
| **Worker Execution** | `AppWorkerRunner` executes `source.workerJs` as `var userFn = (${safeSource}); await userFn(payload)` inside a hidden null-origin iframe (`connect-src 'none'`), max 20s via RPC | `src/runtime/hosts/worker-host.ts:5-56`, `host-bridge.ts:408-429` | Stateless compute tasks only; no persistent worker thread or shared memory (`SharedArrayBuffer`). |
| **Bundle Size Caps** | `MAX_SOURCE_BYTES = 1 MiB` (`manifest.ts:144`); `MAX_PACKAGE_BYTES = 2 MiB` (`packaging.ts:10`); max 64 extra files | `manifest.ts:144, 467`, `packaging.ts:10` | Compiler runtime/stdlib overhead must stay lean (ideally `< 50 KB` gzipped/minified) to leave headroom for user code & assets. |
| **DOM & Styling** | Full DOM access inside the isolated iframe; host injects live `--tb-*` CSS custom properties on theme change | `sandbox-bootstrap.ts:12-43, 137-141` | Language UI bindings can target standard HTML/DOM + `--tb-*` tokens without requiring React. |
| **WASM Support** | Host supports WASM (`@ffmpeg/ffmpeg`, `qpdf-wasm`, `onnxruntime-web`), but **sandboxed apps do NOT** due to missing `'wasm-unsafe-eval'` in `SANDBOX_CSP` | `package.json:25,31,47`, `sandbox-bootstrap.ts:5` | A WASM-targeting language requires an explicit CSP update (`'wasm-unsafe-eval'`) and binary asset decoding in `SandboxFrame`. |

---

## 2. Editor & Language Tooling Compatibility (`IMPLEMENTED` / `PLANNED`)

* **CodeMirror 6 (`src/apps/code-editor/CodeMirrorPane.tsx`)**:
  * Uses `Compartment` for dynamic language switching (`langCompRef`). Adding a new language requires only a CodeMirror 6 `LanguageSupport` package (Lezer grammar + syntax highlight tags) plus optional `@codemirror/lint` for compiler diagnostics and `@codemirror/autocomplete` for completions.
* **LSP Compatibility (`PLANNED`)**:
  * No LSP client is currently installed. Because Toolbox runs in the browser, an independent language server can connect in one of two ways:
    1. **In-Browser Web Worker LSP (Recommended for zero-latency offline use)**: Run the compiler/analyzer in a dedicated ES Web Worker communicating with CodeMirror 6 via JSON-RPC over `MessagePort`.
    2. **Remote WebSocket LSP**: Connect over WebSocket to a Daytona Linux environment (`/api/environments/ws`), requiring authentication and online connectivity.

---

## 3. Proposed Compiler Integration Boundary

The diagram below distinguishes **existing Toolbox infrastructure** (solid) from **hypothetical future compiler components** (dashed):

```mermaid
flowchart LR
  subgraph Future["Hypothetical Future Language & Compiler Toolchain"]
    LangSrc["Source Files (.tbl / project.json)"]:::future
    Compiler["Compiler (Browser Worker or CLI)\nParse -> Typecheck -> Permission Check -> Emit"]:::future
    LSP["Language Service (Diagnostics / Completions)"]:::future
  end

  subgraph Existing["Existing Toolbox Infrastructure (IMPLEMENTED)"]
    Studio["Developer Studio (CodeMirror 6 + VFS /home/Projects)"]
    Pkg["packaging.ts (toolbox.app.v1 + SHA-256)"]
    Registry["AppRegistry (IndexedDB toolbox_apps_v2)"]
    Runtime["AppRuntime + IframeHost + HostBridge"]
    Sandbox["Null-Origin Sandbox (<iframe sandbox='allow-scripts'> + window.Toolbox)"]
  end

  Studio <-->|"Diagnostics / AST"| LSP
  LangSrc --> Compiler
  Compiler -->|"Emits manifest.json + index.html + styles.css + app.js + optional .tbapp"| Studio
  Compiler -->|"Or direct .tbapp package"| Pkg
  Pkg --> Registry
  Registry --> Runtime
  Runtime --> Sandbox

  classDef future stroke-dasharray: 5 5
```

---

## 4. Security Model for Compiled Programs (`IMPLEMENTED` vs Required)

* **Runtime Enforcement (Already Implemented)**: Regardless of what compiler produced `source.js`, the output runs inside `<iframe sandbox="allow-scripts">` with `connect-src 'none'`. Every privileged operation (`fs`, `storage`, `clipboard`, `notifications`, `net.fetch`, `intents`, `window`) MUST traverse `HostBridge.dispatchRpc()`, which enforces:
  1. Manifest declaration check (`manifest.permissions.includes(perm)`).
  2. User consent prompt (`PermissionService.ensure()`).
  3. Rate limiting (60 RPC/sec for non-system apps).
  4. Origin allowlist for `net.fetch` and path scoping for `fs`.
* **Developer Privilege Non-Escalation (`IMPLEMENTED`)**: `AppRegistry.install()` always calls `validateAppManifest(..., { allowSystem: false })`, so an app compiled by an authorized `developer` or `admin` account **cannot** declare `class: 'system'`, `runtime.mode: 'native'`, or `SYSTEM_ONLY_PERMISSIONS`.
* **Compile-Time Validation (Future Opportunity)**: A compiler can statically analyze which `Toolbox.*` stdlib modules a program imports and automatically generate the minimal `manifest.permissions` and `manifest.capabilities` arrays, catching undeclared permission usage before runtime.

---

# Part VII: Implications for Designing a Native Toolbox Programming Language

Below are evidence-based answers to the 14 architectural questions, explicitly separating **Verified Facts** from **Architectural Recommendations**.

### 1. Can Toolbox currently execute applications generated outside its existing React/TypeScript application structure?
* **Verified Fact**: **Yes.** `AppWindowHost` (`src/runtime/hosts/AppWindowHost.tsx:82-83`) and `SandboxFrame` (`src/runtime/hosts/iframe-host.tsx:165-182`) execute any valid `AppSourceBundle` (`{ html, css, js, workerJs?, files? }`) inside an isolated null-origin iframe completely independent of React, Vite, or TypeScript.
* **Recommendation**: Target the existing `sandbox-iframe` runtime first so compiled apps work immediately without touching the host React bundle.

### 2. What exact output format would a compiler need to generate?
* **Verified Fact**: Either a `.tbapp` JSON envelope (`format: 'toolbox.app.v1'`, `manifest: AppManifest`, `source: AppSourceBundle`, `integrity: sha256Hex`, `<= 2 MiB`, `src/runtime/packaging.ts:9-58`) or a `/home/Projects/<slug>/` VFS directory (`manifest.json`, `index.html`, `styles.css`, `app.js`, optional `worker.js`, optional `files/*`, total source `<= 1 MiB`, `src/runtime/manifest.ts:144, 452-492`). `app.js` must be a classic ES2022 script (no bare `import`/`export`).
* **Recommendation**: Emit a single minified IIFE into `source.js`, minimal mount HTML into `source.html`, compiled CSS into `source.css`, and a schema-valid `manifest.json` + `.tbapp` bundle.

### 3. Can the current `AppRuntime` load independently compiled application modules?
* **Verified Fact**: **Yes for bundled classic scripts (`source.js`)**; **No for ES modules (`import ... from`), dynamic `blob:` imports, or WebAssembly**, because `buildSandboxSrcdoc()` injects `source.js` into a classic `<script>` tag and `SANDBOX_CSP` omits `blob:` in `script-src` and `'wasm-unsafe-eval'` (`src/runtime/bridge/sandbox-bootstrap.ts:4-5, 302-304`).
* **Recommendation**: Bundle all language modules into a single classic script at compile time for v1; add opt-in `'wasm-unsafe-eval'` only if a future WASM backend is required.

### 4. What SDK interfaces should the language expose?
* **Verified Fact**: The frozen `window.Toolbox` contract (`src/runtime/bridge/sandbox-bootstrap.ts:208-290`) exposes 16 namespaces: `app`, `lifecycle`, `window`, `menus`, `storage`, `fs`, `clipboard`, `notifications`, `theme`, `intents`, `net`, `worker`, `dialogs`, `assets`, `log`, and `sdkVersion`.
* **Recommendation**: Wrap these in typed, idiomatic standard library modules (e.g., `std/ui`, `std/fs`, `std/storage`, `std/net`, `std/window`, `std/intents`) rather than exposing raw untyped JS globals.

### 5. Which Toolbox APIs are safe to expose directly?
* **Verified Fact**: `sdkVersion`, `app` metadata, `lifecycle` hooks, `theme` (`get`/`onChange`), `assets`, `log`, `window.getBounds`, `menus.setMenus`/`onAction`, and `worker.run` require no user permission grants (`host-bridge.ts:205-267, 408-429`).
* **Recommendation**: Expose these directly in the language's core runtime without permission ceremony.

### 6. Which require permission mediation?
* **Verified Fact**: `storage` (`storage`), `fs.*` (`storage` for own `/apps/<safeId>/data/*`, `fs:read`/`fs:write` for `/home/*` and `/tmp/*`), `clipboard` (`clipboard:read`/`clipboard:write`), `notifications` (`notifications`), `window` mutations (`window:manage`), `intents` (`intents:send`/`intents:receive`), and `net.fetch` (`network` + `networkAllowlist`) all go through `PermissionService.ensure()` (`src/runtime/permissions.ts:179-220`).
* **Recommendation**: Model permission-gated calls as fallible/async operations (`Result<T, PermissionError>`) in the language and infer required `manifest.permissions` statically at compile time.

### 7. How should generated applications interact with the existing shell?
* **Verified Fact**: Sandboxed apps interact with the shell strictly via `HostBridge` RPCs: `window.*` (title, badge, attention, close), `menus.setMenus()` (Desktop TopBar), `notifications.send()`, `intents.dispatch()`/`onHandle()`, `theme.onChange()` (receiving live `--tb-*` CSS tokens), and `lifecycle` (`ready`, `suspend`, `resume`, `beforeClose`). They cannot touch host DOM.
* **Recommendation**: Call `Toolbox.lifecycle.ready()` automatically in the language's generated entrypoint and bind UI styles to the injected `--tb-*` CSS variables so compiled apps match Toolbox's light/dark themes automatically.

### 8. Can compiled applications have isolated state and storage?
* **Verified Fact**: **Yes.** Every app receives (a) a null-origin iframe memory space, (b) an `appId`-partitioned IndexedDB KV namespace in `IsolatedStorageService` (5 MiB / 500 keys, `src/kernel/storage/isolated-storage.ts:28-29`), and (c) an isolated VFS directory `/apps/<safeId>/data` accessible under `storage` permission (`host-bridge.ts:155-174`). Both are cleaned up automatically on `uninstallApp()`.
* **Recommendation**: Map the language's default persistent state primitives to `Toolbox.storage` and binary/file persistence to `/apps/<safeId>/data`.

### 9. What existing infrastructure can be reused?
* **Verified Fact**: `AppRegistry`, `AppRuntime`, `AppManifest` validation, `PermissionService`, `InteropService`, `HostBridge`, `SandboxFrame`, `AppWorkerRunner`, `packaging.ts` (`.tbapp` + SHA-256), `IsolatedStorageService`, `VfsService`, `CodeMirrorPane` (CodeMirror 6 with `Compartment`), and Developer Studio's preview/console/project VFS workflow are all implemented and tested.
* **Recommendation**: Reuse the entire runtime, packaging, permission, and sandbox stack without creating parallel registries or hosts.

### 10. What must be developed before a compiler can integrate?
* **Verified Fact**: Zero runtime changes are required for an external CLI compiler emitting `.tbapp` packages. However, for **in-browser Developer Studio integration**, Toolbox currently lacks: (1) a pluggable build/compile hook before `runPreview()` / `serializeAppPackage()` in `DeveloperStudioApp.tsx`, (2) a CodeMirror 6 language extension + `@codemirror/lint` diagnostics display, and (3) source-map error translation in `SandboxFrame` / Studio Console.
* **Recommendation**: Keep the compiler as an independent pure TypeScript/WASM library first, then wire a thin build adapter into Developer Studio.

### 11. What are the biggest technical risks?
1. **1 MiB source / 2 MiB package cap** (`manifest.ts:144`, `packaging.ts:10`): Bloated compiler runtimes or embedded assets will hit validation limits quickly.
2. **Classic-script + strict CSP** (`sandbox-bootstrap.ts:5, 302`): Prevents dynamic ES module loading and WASM execution inside sandboxes unless CSP is carefully extended.
3. **Client-only Developer Studio & local-only Marketplace**: No server-side package registry, cryptographic publisher signing, or dependency resolution exists yet.
4. **No source-map support in `SandboxFrame`**: Runtime stack traces in inline `srcDoc` scripts report generated JS lines rather than original language source lines.

### 12. What architecture would allow the language to remain independent of Toolbox's internal implementation?
* **Verified Fact**: Toolbox's runtime boundary is already defined by two clean, portable JSON/JS contracts: `AppManifest` + `AppSourceBundle` (build output) and `window.Toolbox` (`ToolboxSDK`, runtime FFI).
* **Recommendation**: Structure the language as a layered toolchain: `lang-core` (lexer, parser, typechecker, IR — zero Toolbox imports) → `lang-codegen-js` (standard ES2022 emitter) → `lang-target-toolbox` (manifest generator, `.tbapp` packager, `window.Toolbox` FFI bindings).

### 13. Could the language eventually support non-Toolbox applications?
* **Verified Fact**: Because `window.Toolbox` is only a runtime FFI boundary and the generated JS is standard ES2022, nothing in the language core needs to couple to Toolbox.
* **Recommendation**: Isolate all `window.Toolbox` calls inside a target-specific `toolbox` package/backend so the same compiler can later add `target-web` (standard DOM/browser) or `target-node` backends.

### 14. What should the minimum viable compiler integration look like?
* **Verified Fact**: `Tools Manager → Install Package` and `Developer Studio → Import .tbapp` already accept any valid `toolbox.app.v1` `.tbapp` file.
* **Recommendation (MVP)**:
  1. Standalone compiler package (`lang-core` + `lang-codegen-js` + `lang-target-toolbox`) that compiles a source project into a valid `.tbapp` file (`manifest` + inline ES2022 `source.js` + `source.html` + `source.css` + SHA-256 `integrity`).
  2. Automatic static inference of `manifest.permissions` from imported `Toolbox` stdlib modules.
  3. Direct import & execution in Toolbox via existing Tools Manager / Developer Studio with **zero changes to `AppRuntime`**.

---

## Proposed Dependency Order for Future Language Development

1. **Phase 1 — Standalone Language Core & JS Backend**: Design syntax, type system, IR, and classic ES2022 JS emitter completely independent of Toolbox.
2. **Phase 2 — Toolbox Target & `.tbapp` Emitter**: Build `lang-target-toolbox` emitting schema-valid `AppManifest` + `AppSourceBundle` + SHA-256 `.tbapp` packages with typed `window.Toolbox` stdlib bindings and static permission inference. Verify end-to-end by importing into existing Toolbox.
3. **Phase 3 — Developer Studio Build Adapter & Diagnostics**: Add a pluggable compiler hook in `DeveloperStudioApp`, a CodeMirror 6 Lezer grammar + `@codemirror/lint` diagnostics in `CodeMirrorPane`, and line-mapped error reporting in the Studio Console.
4. **Phase 4 — In-Browser Language Service (Web Worker)**: Run incremental typechecking, autocomplete, and hover info in a browser Web Worker for offline IDE responsiveness.
5. **Phase 5 — Ecosystem & Runtime Extensions (Optional)**: Extend `SANDBOX_CSP` if WASM/ES modules are needed, implement server-side package registry + cryptographic publisher signing, and wire `manifest.dependencies` resolution.
