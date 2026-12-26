# Toolbox Assistant — Loom Integration Guide

**Primary Implementation:** [loom-dev-env.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/loom-dev-env.ts), [development-orchestrator.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/development-orchestrator.ts), [assistant-tools.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/assistant-tools.ts)

---

## 1. Reuse of Canonical Loom Infrastructure

The Assistant does **not** implement a separate parser, type checker, formatter, bundler, or sandbox runtime. Instead, `VfsLoomDevelopmentEnvironment` lazily imports `LoomLanguageService` from [packages/lang-language-service/service.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-language-service/service.ts), which directly orchestrates:

* `packages/lang-core/` (lexer, parser, `ModuleGraph` with cached AST reuse, static type checker, HIR lowering, tree shaking)
* `packages/lang-stdlib/` (portable `std/*` signatures and runtime)
* `packages/lang-codegen-js/` (hygienic ES2022 codegen and source maps)
* `packages/lang-target-toolbox/` (Toolbox manifest inference, permission verification `E401`–`E409`, `.tbapp` packaging)
* `packages/lang-cli/formatter.ts` (canonical Loom source formatting)

Lazy dynamic loading (`import('../../../packages/lang-language-service/service')`) ensures zero impact on Toolbox's initial boot bundle (`825 KB` JS / `78 KB` CSS).

---

## 2. Exposed Assistant Loom Tools

| Tool Name | Confirmation | Purpose |
| --- | --- | --- |
| `loom_list_projects` | No | List projects in `/home/Projects` with backend detection (`loom` vs `legacy-web`). |
| `loom_create_project` | No | Scaffold a new Loom project (`toolbox`, `script`, `library`, or `single`) and bind it as the thread's active project. |
| `loom_inspect_project` | No | Inspect backend format, files, target, dependencies, and inferred Toolbox permissions. |
| `loom_read_file` | No | Read UTF-8 source files within `/home/Projects/<slug>` (capped at 24 KB preview). |
| `loom_write_file` | No (`fs:write` enforced) | Create or update project files within execution size/count budgets and sync immediately with `LoomLanguageService`. |
| `loom_delete_file` | **Yes** | Delete a project file inside `/home/Projects/<slug>`. |
| `loom_rename_file` | No | Rename or move a file within the project directory. |
| `loom_search_project` | No | Search substring matches across project files (line-numbered, capped at 60 matches). |
| `loom_check_project` | No | Run real Loom compiler diagnostics + Toolbox permission verification; returns structured `{ code, severity, file, startLine, startCol, message, hint }` items and bounded repair attempt counter (`maxRepairAttempts = 5`). |
| `loom_build_project` | No | Compile the project; for `toolbox` targets, emits a live **`LoomAppPreviewCard`** backed by `SandboxFrame` + `HostBridge` with Rebuild, Install, `.tbapp` export, and Open in Studio controls. |
| `loom_run_tests` | No | Execute `tests/*.test.loom` through `LoomLanguageService.runTests()` and return per-case pass/fail diagnostics. |
| `loom_run_script` | No | Execute portable `target: "script"` Loom programs and capture `stdout`, `stderr`, and duration. |
| `loom_inspect_dependencies` | No | Inspect `project.loom` dependency declarations and `project.lock` state. |
| `loom_install_app` | **Yes** | Install or update the compiled Loom Toolbox app into the local Toolbox App Registry. |
| `loom_open_in_studio` | No | Open `/home/Projects/<slug>` directly in Developer Studio (`mode: 'loom'` or `'web'`). |

---

## 3. Target Selection & Legacy Coexistence

`selectDevelopmentBackend()` ([development-orchestrator.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/development-orchestrator.ts)) enforces:

1. **New Toolbox Apps** → `backend: 'loom'`, `recommendedTarget: 'toolbox'` (`std/ui`, `toolbox/*`, `.tbapp` output).
2. **New Portable Programs / Libraries** → `backend: 'loom'`, `recommendedTarget: 'script' | 'library'` (portable `std/*` only; no Toolbox DOM assumptions).
3. **Existing Classic Web Projects (`manifest.json`, no `.loom`)** → `backend: 'legacy-web'`, `preserveExistingFormat: true` (never silently rewritten to Loom).
4. **Explicit Quick Inline HTML/CSS/JS Widgets** → `backend: 'legacy-inline'` (`render_html_preview`).

---

## 4. Zero-Copy Developer Studio Handoff

Both the Assistant and Developer Studio store projects directly under `/home/Projects/<slug>` in the shared Toolbox VFS. Clicking **Open in Studio** (on a `LoomAppPreviewCard`, `LoomDiagnosticsCard`, or the active-project header pill) or invoking `loom_open_in_studio` launches `com.toolbox.studio` with `{ mode: 'loom', projectSlug: slug }`. [DeveloperStudioApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/developer-studio/DeveloperStudioApp.tsx) automatically invokes `handleLoadProject(projectSlug)` on mount, opening the exact files without copying or duplicating state.
