# Developer Studio Integration — Loom Native IDE Architecture

**Status:** Implemented (Phase 4)

Developer Studio now provides native, first-class Loom development alongside Toolbox's existing Classic Web (`HTML / CSS / JS`) workspace, consuming the canonical Loom compiler, standard library, Toolbox target adapter, and formatter without duplicating any language infrastructure.

---

## 1. Architecture Overview

```mermaid
flowchart LR
  CM["CodeMirrorPane + lang-editor\n(StreamLanguage, folding, lint, autocomplete, hover, F12 / Shift-F12)"]
  Panel["LoomWorkspacePanel\n(Explorer, Tabs, Diagnostics, Tests, Permissions, Output, Symbols, Palette)"]
  Client["LoomWorkerClient\n(Request IDs, Cancellation, Stale-Version Rejection, Crash Recovery)"]
  Worker["Dedicated ES Module Web Worker\n(packages/lang-language-service/worker.ts)"]
  Core["Canonical Loom Packages\n(lang-core + lang-stdlib + lang-codegen-js + lang-target-toolbox + lang-cli/formatter)"]
  Studio["DeveloperStudioApp\n(Web | Loom Mode Switch, VFS /home/Projects, Local Install, .tbapp Export)"]
  Preview["SandboxFrame + HostBridge\n(Intact SANDBOX_CSP + Console Logs)"]

  CM <--> Client
  Panel <--> Client
  Client <-->|"Typed WorkerRequest / WorkerResponse"| Worker
  Worker --> Core
  Panel -->|"Manifest + AppSourceBundle"| Studio
  Studio --> Preview
```

### Architectural Boundaries (Verified)

| Package / Layer | Responsibility | Isolation Guarantee |
| --- | --- | --- |
| `packages/lang-core/` | Lexer, parser, `ModuleGraph`, type checker, HIR, tree shaking | Zero `src/`, `node:`, `lang-cli`, `lang-editor`, or `lang-language-service` imports |
| `packages/lang-stdlib/` | 13 portable `std/*` modules + reactive `std/ui` | Zero Toolbox/Node/editor imports |
| `packages/lang-codegen-js/` | Hygienic ES2022 emitter + Base64-VLQ Source Map v3 | Zero editor/Node imports |
| `packages/lang-target-toolbox/` | Toolbox `toolbox/*` signatures, permission inference, `.tbapp` packaging | Zero `lang-cli`/`lang-editor`/`lang-language-service` imports |
| `packages/lang-language-service/` | Incremental multi-workspace IDE engine + Web Worker RPC (`client.ts`, `worker.ts`) | Consumes `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox`, and pure `lang-cli/formatter.ts` |
| `packages/lang-editor/` | CodeMirror 6 `loomLanguage()` + `createLoomIdeExtensions()` | Thin adapter over `@codemirror/*` and `LoomWorkerClient` |
| `src/apps/code-editor/CodeMirrorPane.tsx` | Shared CodeMirror 6 editor with `.loom` recognition, `extraExtensions`, and `revealLocation` | Non-breaking for all existing Code Editor and Classic Web consumers |
| `src/apps/developer-studio/` | `LoomWorkspacePanel.tsx` + `DeveloperStudioApp.tsx` mode toggle | Classic Web mode remains default; `.tbapp` install/export and `SandboxFrame` reused unchanged |

---

## 2. Native CodeMirror 6 Support (`packages/lang-editor/`)

* **Syntax Highlighting (`syntax.ts`)**: Dedicated CodeMirror 6 `StreamLanguage` tokenizer matching Loom's actual Phase 1–3 grammar:
  * Keywords (`use`, `as`, `pub`, `fn`, `async`, `await`, `worker`, `let`, `var`, `record`, `choice`, `trait`, `implement`, `match`, `if`, `else`, `for`, `in`, `while`, `return`, `defer`, `with`, `and`, `or`, `try`, `true`, `false`, `none`, plus contextual `app` / `project`).
  * Map literals (`#{}`), string interpolation (`"${expr}"` with nested braces), escape validation, `//` line comments, nested `/* ... */` block comments, PascalCase type names, and invalid token highlighting.
  * Language configuration (`commentTokens`, `closeBrackets`, `indentOnInput`) and brace-aware `loomFoldService`.
* **IDE Extensions (`extensions.ts`)**:
  * **Live Diagnostics**: `@codemirror/lint` (`linter` + `lintGutter`) wired to `LoomWorkerClient.getDiagnostics()`.
  * **Autocomplete**: `@codemirror/autocomplete` for context-aware keywords, local scope symbols, `use std/*` / `toolbox/*` / local relative imports, and `alias.` members (displaying required Toolbox permission tags inline).
  * **Hover Tooltips**: `hoverTooltip` showing inferred signatures, mutability/visibility, declaration location, and required Toolbox permissions for `toolbox/*` APIs.
  * **Navigation & Formatting Shortcuts**:
    * `F12` or `Cmd/Ctrl+Click` — Go to Definition (same file or cross-module)
    * `Shift+F12` — Find References (scope-aware; distinguishes identically named locals across functions/modules)
    * `Shift+Alt+F` — Format Document (canonical formatter; aborts cleanly on syntax errors without modifying code)
    * `Cmd/Ctrl+S` — Save Project to `/home/Projects/<slug>` (with optional **Format on Save**)
    * `Cmd/Ctrl+Shift+P` — Open Loom Command Palette

---

## 3. Off-Main-Thread Language Service & Worker Protocol (`packages/lang-language-service/`)

All parsing, multi-file type checking, Toolbox target validation, test execution, script execution, and `.tbapp` builds execute inside a dedicated ES module Web Worker (`new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`).

* **Multi-Workspace Isolation**: Each workspace is tracked by `workspaceId` with an independent `WorkspaceDocumentStore` (`SourceHost`), parse AST cache, and generation-scoped analysis cache.
* **Incremental & Safe Concurrency**:
  * Per-file monotonic document version tracking discards out-of-order stale updates.
  * `LoomWorkerClient.getDiagnostics()` cancels obsolete in-flight diagnostic requests (`LoomWorkerCancelledError`) and rejects stale responses whose document version predates the latest edit.
* **Crash Recovery Without Main-Thread Fallback**:
  * If the worker terminates unexpectedly, `LoomWorkerClient` transitions to `'crashed'`, surfaces an alert banner in `LoomWorkspacePanel`, and **never** silently falls back to blocking main-thread compilation.
  * Clicking **Restart Worker** (`client.restart()`) spawns a fresh worker and automatically re-hydrates all tracked workspace files.

---

## 4. Developer Studio Workflows

1. **Mode Switch & Project Auto-Detection**:
   * Toolbar includes a restrained `Web | Loom` mode selector (defaulting to `Web` so all existing HTML/CSS/JS projects and tests continue working identically).
   * Opening a saved project from `/home/Projects/<slug>` containing `project.loom` or `.loom` files automatically opens it in **Loom** mode.
2. **Starter Templates**:
   * **Toolbox App** (`project.loom`, `src/main.loom`, `src/model.loom`, `tests/model.test.loom`)
   * **Library** (`project.loom`, `src/lib.loom`, `tests/lib.test.loom`)
   * **Portable Script** (`project.loom`, `src/main.loom`, `tests/main.test.loom`)
   * **Single File** (`main.loom` with inline `app { ... }`)
3. **Toolbar Commands & Bottom Panels**:
   * **Check** → Parses, type-checks, and runs Toolbox target rules (`E401`–`E409`); populates **Diagnostics** grouped by file with click-to-navigate (`file:line:col`).
   * **Test** → Discovers and runs `tests/**/*.loom` and `*.test.loom` via `std/test`; displays pass/fail counts, duration, `Run Current File`, `Rerun Failed`, and click-to-navigate on failed test cases.
   * **Permissions** → Displays inferred vs declared vs denied capabilities, `allow_origins`, clickable `api @ file:line` call-site provenance, and `E401`–`E409` conflicts.
   * **Build** → Compiles via `compileLoomProject` (Toolbox `.tbapp`) or `emitJavaScript` (script/library), reporting bundle size and build duration.
   * **Run**:
     * For **Toolbox** projects: builds and mounts the compiled `(AppManifest, AppSourceBundle)` directly inside Developer Studio's existing `SandboxFrame` + `HostBridge` (preserving `SANDBOX_CSP` and streaming console logs) and enables **Install Locally** and **Export `.tbapp`**.
     * For **Script** projects: runs inside the worker and prints stdout/stderr in **Output**.
     * For **Library** projects: informs the developer that libraries have no `main()` entry point and directs them to **Test** or **Build**.
   * **Symbols** → Live Document Outline + filterable Workspace Symbols with click-to-navigate.

---

## 5. Security Invariants

* Loom apps compiled in Developer Studio execute exclusively inside Toolbox's existing `SandboxFrame` (`sandbox="allow-scripts"`) with the intact `SANDBOX_CSP`.
* `sdk.system` is never exposed to sandboxed Loom previews.
* Developer Studio access remains governed by `sdk.system.entitlements.can('dev.studio.local')`.
* File icons for `.loom`, `.lock`, and `.tbapp` are rendered through Toolbox's shared `FileTypeIcon` system (`legacy-toolbox/js/lib/file-icons.js`) with zero emojis.

---

## 6. Troubleshooting

* **Worker stopped / crashed banner**: Click **Restart Worker** in the banner or run `Loom: Restart Language Worker` from the Command Palette (`Cmd/Ctrl+Shift+P`). Your open files are automatically re-synced to the restarted worker.
* **Format refused to modify file**: Formatting is parser-gated to prevent code loss. Resolve the syntax diagnostic shown in **Diagnostics** first, then format again.
* **No tests discovered**: Ensure test files are placed under `tests/*.loom` or end in `.test.loom` and export `pub fn test_*()` functions using `std/test`.
