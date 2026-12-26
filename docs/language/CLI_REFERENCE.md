# Loom CLI Reference (`packages/lang-cli`)

> **Status:** **Implemented (Phase 3)** — Programmatic API (`runLoomCli(argv, io)`) and Node executable entrypoint (`packages/lang-cli/bin.ts`).

## Overview

`loom` is a single unified toolchain command that consumes `packages/lang-core`, `packages/lang-stdlib`, `packages/lang-codegen-js`, and (optionally) `packages/lang-target-toolbox` without duplicating compiler logic.

---

## Commands

### `loom new <name> [--template app|library|cli]`
Creates a minimal project in `./<name>` (default template: `app`). Refuses to overwrite non-empty directories.
* `app`: Toolbox application (`project.loom` + `src/main.loom` using `std/ui`).
* `library`: Reusable Loom library (`project.loom` + `src/lib.loom` + `tests/lib.test.loom`).
* `cli`: Standalone portable script (`project.loom` + `src/main.loom` + `tests/main.test.loom`).

### `loom init [--template app|library|cli]`
Initializes Loom in the current directory. Fails cleanly if `project.loom` already exists and never overwrites existing source files.

### `loom check [path] [--target ...] [--json] [--registry <dir>] [--verify-lock]`
Resolves dependencies, builds the module graph, and typechecks without emitting artifacts. For `toolbox` targets, also validates manifests, permissions, `allow_origins`, and `deny_permissions`.

### `loom build [path] [--target toolbox|script|library] [--out <dir>] [--mode dev|prod] [--json] [--registry <dir>] [--verify-lock]`
* `toolbox`: Emits canonical SHA-256 `<out>/<id>.tbapp` + `<out>/<id>.js.map`.
* `script` / `library`: Emits portable ES2022 `<out>/<name>.js` + `<out>/<name>.js.map`.
* Writes deterministic `project.lock` when dependencies are declared (unless `--verify-lock` is passed).
* Unsupported targets (e.g. `--target wasm`) fail cleanly with `E503`.

### `loom run [path] [--registry <dir>] [--verify-lock]`
* **Portable `script` / single-file `.loom`**: Compiles and executes `main()` directly with stdout/stderr and exit code propagation.
* **Toolbox `app`**: Compiles verified `<out>/<id>.tbapp` and sandboxed `<out>/preview.html` (generated via Toolbox's real `buildSandboxSrcdoc()` with `SANDBOX_CSP` intact) and prints Toolbox installation/preview instructions without bypassing the sandbox.
* **Library (`target: "library"`)**: Explains that libraries have no `main()` entrypoint and directs to `loom test` or `loom build`.

### `loom test [files...] [--json] [--registry <dir>] [--verify-lock]`
Discovers `tests/**/*.loom` and `**/*.test.loom`, compiles without any Toolbox dependency, runs sync and async `std/test` suites and `test_*` functions, and exits `0` on full pass or `1` on failure.

### `loom fmt [paths...] [--check | --write]`
Formats `.loom` files canonically using the real lexer + parser. `--check` exits `1` if any file needs formatting without modifying disk. Refuses to alter files with syntax errors.

### `loom clean [path]`
Deletes only the configured build output directory (`dist/` by default), refusing unsafe paths and never deleting source files or manifests.

---

## Machine-Readable Diagnostics (`--json`)

Every check, build, and test command supports `--json`, emitting a stable `loom.diagnostics.v1` envelope:

```json
{
  "schema": "loom.diagnostics.v1",
  "command": "check",
  "ok": false,
  "errorCount": 1,
  "warningCount": 0,
  "diagnostics": [
    {
      "code": "E314",
      "severity": "error",
      "message": "Cannot call mutating method \"push\" on read-only List<Int>.",
      "file": "bad.loom",
      "line": 3,
      "col": 5,
      "endLine": 3,
      "endCol": 10,
      "why": "...",
      "hint": "..."
    }
  ]
}
```
