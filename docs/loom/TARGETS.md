# Loom Build Targets & Execution

Loom separates the core language and standard library from host-specific build targets.

---

## Currently Supported Targets

### 1. `script` (Default Standalone Target)

* **Use for**: CLI utilities, scripts, automation, data processing, backend jobs, and learning Loom.
* **Execution (`loom run`)**: Compiles in-memory to ES2022 JavaScript via `lang-codegen-js` and runs on **Node.js ≥ 20 LTS** with zero Toolbox dependency, forwarding `stdout`, `stderr`, `cwd`, `env`, `-- <args...>`, and numeric exit codes.
* **Build (`loom build`)**: Emits standalone ES2022 JS (`dist/<name>.js`) and Base64-VLQ Source Map v3 (`dist/<name>.js.map`).
* **Available modules**: All portable `std/*` modules (`text`, `collections`, `math`, `json`, `task`, `path`, `time`, `validate`, `regex`, `crypto`, `log`, `test`).

### 2. `library` (Reusable Package Target)

* **Use for**: Shared libraries published to the Loom Package Registry or consumed via `path:` dependencies.
* **Testing (`loom test`)**: Runs unit and async tests directly via `std/test`.
* **Build (`loom build`)**: Emits a tree-shaken ES2022 module factory (`dist/<name>.js`) and Source Map v3 (`dist/<name>.js.map`).
* **Note**: Libraries have no `main()` entry point; `loom run` directs you to use `loom test` or `loom build`.

### 3. `toolbox` (Optional Host Target)

* **Use for**: Sandboxed desktop/web applications running inside the Toolbox environment.
* **Build (`loom build --target toolbox`)**: Infers capability permissions from `toolbox/*` imports, compiles UI + worker code, and emits a verified `.tbapp` package + Source Map v3.
* **Preview (`loom run` on a `toolbox` project)**: Generates `.tbapp` and a CSP-sandboxed `dist/preview.html` ready for Toolbox Developer Studio or Tools Manager.
* **Available modules**: All `std/*` modules (including reactive `std/ui`) plus optional `toolbox/*` SDK bindings (`storage`, `fs`, `net`, `notify`, `clipboard`, `theme`, `events`, `window`).

---

## Planned Future Targets (Not Yet Implemented)

The compiler architecture (`lang-core` HIR → target backend) is intentionally backend-agnostic. The following targets are **planned, not yet implemented**:

* **WebAssembly (WASM)** backend for portable sandboxed compute and non-JS hosts.
* **Standalone Native Single-File Executables** (e.g. via Node SEA or native backend) so end users do not need Node.js pre-installed.
* **Direct Browser ESM App Bundling** for standalone web apps outside Toolbox.
