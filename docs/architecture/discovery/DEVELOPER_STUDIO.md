# Developer Studio Architecture

## 1. Overview & Access Control (`IMPLEMENTED`)

**Developer Studio** (`com.toolbox.studio`, `src/apps/developer-studio/DeveloperStudioApp.tsx:1-1830`) is Toolbox's built-in IDE for creating, previewing, debugging, packaging, and locally installing/publishing sandboxed applications.
* **Authorization Guard**: Accessible only when `kernel.entitlements.can('dev.studio.local')` is true (`developer` or `admin` role). Enforced at three layers: `DesktopShell` navigation filtering, `AppRuntime.launchApp`, and an in-component **Developer Access Required** view (`DeveloperStudioApp.tsx:800-833`).
* **Workspace Layout**: Split-pane architecture with:
  * **Left Pane**: 10 workspace tabs (`HTML`, `CSS`, `JavaScript`, `Worker`, `Assets`, `Manifest`, `Developer Plugins`, `Server Preview`, `SDK Docs`, `Package & Publish`).
  * **Right Pane**: Live isolated `SandboxFrame` preview + real-time Debugging Console (`all` / `info` / `warn` / `error` filtering, timestamps, Clear).

---

## 2. Code Editor Implementation (`IMPLEMENTED`)

Developer Studio embeds **`CodeMirrorPane`** (`src/apps/code-editor/CodeMirrorPane.tsx:1-236`), built on **CodeMirror 6**:
* **Installed Packages**: `codemirror` (`basicSetup` — line numbers, active line, bracket matching, history, fold gutter, autocompletion), `@codemirror/search` (Find/Replace via `Mod-f`), `@codemirror/state` (`Compartment` for live reconfiguration), `@codemirror/lang-{html,css,javascript,json,markdown,python}`.
* **Hot Reconfiguration**: Theme (`light`/`dark`), language extension, word wrap, and tab size reconfigure live without destroying editor state.
* **Shortcuts**: `Mod-s` triggers `handleSaveProject()`; `Mod-f` opens search.
* **Not Yet Implemented**: Multi-file project search, Language Server Protocol (LSP) client, inline compiler diagnostics (`@codemirror/lint` is not yet wired), go-to-definition, or source-mapped breakpoints.

---

## 3. Project Model & VFS Directory Structure (`IMPLEMENTED`)

Projects are stored in the local `VfsService` under `/home/Projects/<slug>/` (`DeveloperStudioApp.tsx:503-598`) and are **completely self-contained** (zero dependency on Toolbox's React/Vite build):

```text
/home/Projects/<slug>/
├── manifest.json          # Validated AppManifest (schemaVersion: 1)
├── index.html             # App HTML body markup
├── styles.css             # App stylesheet
├── app.js                 # App JavaScript entry (runs inline with window.Toolbox)
├── worker.js              # Optional async function(payload) executed via AppWorkerRunner
├── files/                 # Optional extra static/text/JSON/CSS assets (max 64 files)
│   └── ...
└── <id>-<version>.tbapp   # Exported SHA-256 verified package artifact (on Export)
```

* **Project Lifecycle Operations (`IMPLEMENTED`)**: Create from template (`SDK_TEMPLATES`), Open from `/home/Projects`, Save (`Ctrl/Cmd+S`, clears `Unsaved` dirty indicator), Duplicate, Delete (with confirmation dialog), Import `.tbapp`, Export `.tbapp`, Install Locally (`AppRuntime.installPackage` / `updatePackage`), and Publish/Unpublish to local `MarketplaceService`.
* **Draft Validation (`draftValidation`, `DeveloperStudioApp.tsx:182-299`)**:
  * Rejects reserved `com.toolbox.*` app IDs (`DeveloperStudioApp.tsx:244-246`).
  * Runs `validateAppManifest(..., { allowSystem: false })` and `validateAppSource(...)` live on every edit, enforcing the 1 MiB bundle cap and HTTPS `networkAllowlist`.

---

## 4. Preview & Build Pipeline (`IMPLEMENTED`)

There is currently **no transpilation or bundling step** in Developer Studio. Source text (`html`, `css`, `js`, `workerJs`, `files`) is injected directly into `buildSandboxSrcdoc()`:

```mermaid
flowchart LR
  Editor["CodeMirrorPane (HTML / CSS / JS / Worker / Assets)"] --> Validate["validateAppManifest() + validateAppSource()"]
  Validate -->|"Run Preview / Auto-reload (650ms)"| PreviewBridge["AppRuntime.createPreviewBridge() (id: preview.<appId>)"]
  PreviewBridge --> Srcdoc["buildSandboxSrcdoc() (SANDBOX_CSP + window.Toolbox)"]
  Srcdoc --> Iframe["SandboxFrame (<iframe sandbox='allow-scripts'>)"]
  Iframe -->|"tb:app-log / console / errors"| Console["Studio Debugging Console (bridge.logsStore)"]
  Validate -->|"Export .tbapp"| Pack["serializeAppPackage() (toolbox.app.v1 + SHA-256)"]
  Validate -->|"Install Locally"| Install["AppRuntime.installPackage() -> IndexedDB toolbox_apps_v2"]
```

### What an External Compiler Must Produce for Developer Studio (`IMPLEMENTED` Contract)
For Developer Studio (or Tools Manager) to open, preview, or install a compiled application **today with zero runtime changes**, an external compiler must output either:
1. A `/home/Projects/<slug>/` directory containing `manifest.json`, `index.html`, `styles.css`, `app.js` (single self-contained ES2022 script calling `window.Toolbox.*`), optional `worker.js` (single `async (payload) => ...` expression), and optional `files/*` (total `<= 1 MiB`), **OR**
2. A single `.tbapp` JSON file conforming to `ToolboxAppPackage` (`format: 'toolbox.app.v1'`, `integrity: sha256(JSON.stringify({ manifest, source }))`, total `<= 2 MiB`).
