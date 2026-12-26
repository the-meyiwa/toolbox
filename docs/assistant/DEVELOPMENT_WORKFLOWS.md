# Toolbox Assistant — Loom Development Workflows

Practical guide to how the Assistant plans, builds, repairs, validates, and delivers software using Loom inside Toolbox.

---

## 1. Building a New Toolbox Application

When a user asks *"Build a Pomodoro timer app"* or *"Create a habit tracker"*:

1. **Backend & Target Selection**: `selectDevelopmentBackend()` selects `loom` with `target: "toolbox"`.
2. **Project Creation**: `loom_create_project` creates `/home/Projects/<slug>` with `project.loom`, `src/model.loom`, `src/main.loom`, and `tests/*.test.loom`, and binds the project to the conversation's `ActiveProjectRegistry`.
3. **Implementation**: `loom_write_file` writes modular Loom source files (`std/ui` for reactive views, `toolbox/storage` or other `toolbox/*` APIs when needed, and unit tests in `tests/`).
4. **Iterative Compilation & Bounded Repair**:
   * `loom_check_project` runs the real Loom parser, type checker, and Toolbox permission verifier (`E401`–`E409`).
   * Structured diagnostics (`code`, `severity`, `file`, `startLine`, `startCol`, `message`, `hint`) are returned directly to the model.
   * Each failed check increments the project's repair counter up to `maxRepairAttempts = 5`; if exceeded, the Assistant stops and explains the exact compiler blocker honestly.
5. **Build & Live Sandboxed Preview**:
   * `loom_build_project` compiles the project via `compileLoomProject()`, producing a validated `AppManifest`, `AppSourceBundle`, and `.tbapp` archive.
   * A live **`LoomAppPreviewCard`** mounts immediately inside the chat using Toolbox's real `SandboxFrame` + `HostBridge` runtime.
6. **Automated Test Execution**:
   * `loom_run_tests` runs `tests/*.test.loom` through `LoomLanguageService.runTests()` and surfaces pass/fail results.
7. **Delivery & Handoff**:
   * The user can interact with the live preview, click **Rebuild**, **Install** (into the Toolbox Launcher), **.tbapp** (export SHA-256 package), or **Open in Studio** to continue developing the exact `/home/Projects/<slug>` files in Developer Studio.

---

## 2. Iterative Follow-Up Modifications

Because `ActiveProjectRegistry` tracks the active project per conversation thread and `buildManagedContext()` injects its path, file list, and last verified build/test status into the system prompt:

* Follow-up requests like *"Add a reset button"* or *"Fix the failing test"* operate directly on the active `/home/Projects/<slug>` workspace without creating duplicate projects.
* A compact active-project pill appears in the Assistant header for one-click Developer Studio handoff at any point in the conversation.

---

## 3. Portable Loom Scripts & Libraries

When a user asks for a standalone CLI utility, parser, algorithm, or reusable library:

* The Assistant chooses `target: "script"` or `target: "library"`.
* Portable code uses only `std/*` modules (never `toolbox/*` or browser-only `std/ui`).
* Scripts are validated with `loom_check_project`, `loom_run_tests`, and live execution via `loom_run_script` (capturing `stdout` and `stderr`).

---

## 4. Working with Existing Legacy Classic Web Projects

When `loom_inspect_project` inspects an existing folder containing `manifest.json` without `.loom` files:

* It classifies the project as `backend: "legacy-web"` with `preserveExistingFormat: true`.
* Existing files (`manifest.json`, `index.html`, `styles.css`, `app.js`) remain intact and can be opened in Developer Studio's Classic Web mode via `loom_open_in_studio`.
