# Toolbox Integration Architecture (Workstream C)

> **Status:** **Implemented & Contract-Verified (Phases 1 & 2)** in `packages/lang-target-toolbox/` — verified against real `sandbox-bootstrap.ts`, `host-bridge.ts`, `parseAppPackage()`, and `AppRuntime` across 4 real-world Loom applications (see [TOOLBOX_APPLICATION_API.md](./TOOLBOX_APPLICATION_API.md)).

## 1. Source Verification Against Toolbox Codebase

Before designing the Toolbox target adapter, every integration contract was re-verified directly against Toolbox's live source code:

| Contract | Verified Source File | Verified Behaviour / Discrepancy Note |
| --- | --- | --- |
| Sandbox CSP | `src/runtime/bridge/sandbox-bootstrap.ts:4-5` | `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';` |
| Frozen `window.Toolbox` | `src/runtime/bridge/sandbox-bootstrap.ts:208-296` | 16 namespaces frozen via `Object.defineProperty(window, 'Toolbox', { writable: false, configurable: false })`. |
| `AppStorageUsage` Discrepancy | `src/kernel/storage/isolated-storage.ts:1-7` vs `src/sdk/docs.ts:97` | **Discrepancy found**: `docs.ts:97` shows `{ usedBytes, quotaBytes }`, whereas the actual runtime returns `{ appId, keyCount, bytesUsed, maxKeys, maxBytes }`. Language bindings MUST type against the actual implementation (`bytesUsed`, `maxBytes`). |
| `.tbapp` Package Integrity | `src/runtime/packaging.ts:9-120` | `format: 'toolbox.app.v1'`, `MAX_PACKAGE_BYTES = 2 MiB`, SHA-256 computed over `JSON.stringify({ manifest, source })` with `manifest.distribution.packageHash` omitted before hashing and re-attached after. |
| Source Size & File Limits | `src/runtime/manifest.ts:144, 467` | `MAX_SOURCE_BYTES = 1 MiB` (`html + css + js + workerJs + files`), max 64 extra files, no `..` traversal. |
| System App Restrictions | `src/runtime/manifest.ts:260-264, 303-307, 336-340` | Non-system apps MUST use `class: 'community' \| 'private'`, `runtime.mode: 'sandbox-iframe'`, and CANNOT request `system:processes`, `system:apps`, or `system:settings`. |
| Network Allowlist | `src/runtime/manifest.ts:344-358`, `host-bridge.ts:459-502` | Declaring `network` requires non-empty exact `https:` origins; `credentials: 'omit'`, `redirect: 'error'`, 25s timeout, 2 MiB max response. |
| App Dependencies | `src/runtime/manifest.ts:430-433`, `app-registry.ts` | `manifest.dependencies` is parsed/stored only; **no dependency resolver exists** in `AppRegistry`. |

---

## 2. Typed Standard Library Over Toolbox SDK (`lang-target-toolbox`)

Every `toolbox/*` module wraps `window.Toolbox` in idiomatic, typed `Result<T, Error>` / `Option<T>` signatures without hiding permission boundaries or exposing `sdk.system`:

| Loom Module | Underlying `window.Toolbox` API | Inferred Permission | Return Semantics |
| --- | --- | --- | --- |
| `toolbox/app` | `Toolbox.app`, `Toolbox.assets` | None | Pure read-only values (`id`, `name`, `version`, `launch_args`, `asset(name) -> Text?`) |
| `toolbox/lifecycle` | `Toolbox.lifecycle.{ready, onSuspend, onResume, onBeforeClose}` | None | `ready()` called automatically after `main()` init; hooks return unsubscribe fn |
| `toolbox/theme` | `Toolbox.theme.{get, onChange}` | None | `current() -> Theme`, `on_change(fn(Theme))` |
| `toolbox/log` | `Toolbox.log.{info, warn, error}` | None | Direct structured logging to Developer Studio / System Monitor |
| `toolbox/menus` | `Toolbox.menus.{setMenus, onAction}` | None | Declarative menu registration (max 8 sections × 24 items) |
| `toolbox/dialogs` | `Toolbox.dialogs.{alert, confirm, prompt}` | None | `async` wrapper (`confirm(...) -> Bool`, `prompt(...) -> Text?`) |
| `toolbox/worker` | `Toolbox.worker.run` | None | Invoked automatically when calling a `worker fn` (max 20s timeout) |
| `toolbox/storage` | `Toolbox.storage.{get, set, remove, keys, clear, usage}` | `storage` | `async fn` returning `Result<T?, Error>` / `Result<Void, Error>` / `Result<StorageUsage, Error>` |
| `toolbox/fs` | `Toolbox.fs.{stat, exists, readdir, readText, readFile}` | `fs:read` (or `storage` for `/apps/<id>/data/*`) | `async fn` returning `Result<..., Error>` |
| `toolbox/fs` (write) | `Toolbox.fs.{mkdir, writeFile, delete, rename}` | `fs:write` (or `storage` for `/apps/<id>/data/*`) | `async fn` returning `Result<..., Error>` |
| `toolbox/clipboard` | `Toolbox.clipboard.readText` / `writeText` | `clipboard:read` / `clipboard:write` | `async fn` returning `Result<Text, Error>` / `Result<Void, Error>` |
| `toolbox/notifications` | `Toolbox.notifications.send` | `notifications` | `async fn send(title, body?, level?) -> Result<Void, Error>` |
| `toolbox/window` | `Toolbox.window.{setTitle, setBadge, requestAttention, close}` | `window:manage` (`getBounds` requires none) | `async fn` returning `Result<Void, Error>` |
| `toolbox/intents` | `Toolbox.intents.{dispatch, listHandlers}` / `onHandle` | `intents:send` / `intents:receive` | `async fn` returning `Result<..., Error>` |
| `toolbox/net` | `Toolbox.net.fetch` | `network` + explicit `allow_origins` | `async fn get/post/fetch(...) -> Result<HttpResponse, Error>` |

---

## 3. Static Permission Inference & Override Model (`ADR-008`)

### How Static Inference Works
1. During semantic analysis, `lang-target-toolbox` inspects every resolved call to a `toolbox/*` symbol.
2. Each symbol maps to zero or one `AppPermission` (e.g., `storage.get` → `'storage'`, `fs.read_text` → `'fs:read'`, `fs.write_text` → `'fs:write'`, `clipboard.write` → `'clipboard:write'`, `notifications.send` → `'notifications'`, `window.set_title` → `'window:manage'`, `net.get` → `'network'`).
3. **Path-Aware VFS Optimization**: If `fs.*` is only called with literal `/apps/<id>/data/...` paths and `storage` is already inferred, the compiler avoids requesting broad `fs:read`/`fs:write` permissions.
4. **Explicit Network Origin Rule (`E401`)**: If `toolbox/net` is called, the compiler requires `allow_origins: ["https://..."]` in the `app { ... }` block (and validates each entry is an exact HTTPS origin via the same rule as `normalizeHttpsOrigin`). Literal URLs in `net.get("https://...")` are cross-checked against `allow_origins` at compile time (`E402` if missing!).
5. **Overrides & Safety Guards**:
   * Developers can declare `extra_permissions: [...]` in `app { ... }` for dynamic/future cases (never allowing `SYSTEM_ONLY_PERMISSIONS` → `E403`).
   * Optional `deny_permissions: [...]` causes compilation to fail if any imported module tries to pull in a forbidden permission (e.g., preventing a formatting library from silently requesting `network`).
6. **Runtime Consent Preserved**: Static inference populates `manifest.permissions` accurately; at runtime, `HostBridge` + `PermissionService.ensure()` still prompts the user on first use and enforces all revocations.

---

## 4. Manifest Generation & `.tbapp` Packaging (`IMPLEMENTED` Contract)

```mermaid
flowchart LR
  Loom[".loom Source\n(app { ... } + code)"] --> Core["lang-core\n(AST + Checked SemanticModel)"]
  Core --> PermInfer["Permission & Capability Analyzer\n(Minimal AppPermission[] + Allowlist Check)"]
  Core --> JSGen["lang-codegen-js\n(Classic ES2022 IIFE + Optional worker.js + SourceMap)"]
  PermInfer --> Manifest["AppManifest Builder\n(schemaVersion: 1, mode: 'sandbox-iframe')"]
  JSGen --> Bundle["AppSourceBundle\n(html, css, js, workerJs?, files?)"]
  Manifest & Bundle --> SHA["Canonical SHA-256 Digest\n(toolbox.app.v1 <= 2 MiB)"]
  SHA --> Tbapp["<app-id>-<version>.tbapp"]
  Tbapp -->|"Zero AppRuntime changes"| Toolbox["Tools Manager / Developer Studio -> AppRuntime"]
```

### Runtime Modifications Required
* **For MVP & Phase 1–2**: **ZERO modifications** to `AppRuntime`, `AppRegistry`, `HostBridge`, `PermissionService`, or `SANDBOX_CSP`. Generated `.tbapp` artifacts pass `parseAppPackage()`, `AppRuntime.installPackage()`, `AppRuntime.launchApp()`, and `buildSandboxSrcdoc()` verbatim.
* **For Phase 4 (Optional Studio Polish)**: A small, non-breaking enhancement in `sandbox-bootstrap.ts:201-206` to include `lineno`/`colno`/`stack` on `tb:app-log` error frames enables source-map translation of runtime errors back to `.loom` line numbers in Developer Studio.
