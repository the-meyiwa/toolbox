# Independent Toolbox & Developer Studio Integration Review

> **Methodology:** Every claim in `TOOLBOX_INTEGRATION.md` and `DEVELOPER_STUDIO_INTEGRATION.md` was independently re-verified against Toolbox's live source files (`src/runtime/`, `src/kernel/`, `src/apps/developer-studio/`, `src/apps/code-editor/`).

---

## 1. Source-Verified Audit of Toolbox Integration

### 1.1 Verified Contracts (Confirmed Accurate)
* **Sandbox Boundary (`src/runtime/hosts/iframe-host.tsx:165-182`, `src/runtime/bridge/sandbox-bootstrap.ts:4-5`)**:
  * Third-party apps run inside `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={...}>` with CSP `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';`.
  * Handshake uses a one-time secret `nonce` over `postMessage` transferring a `MessageChannel` port (`iframe-host.tsx:150-154`, `sandbox-bootstrap.ts:175-186`).
* **Privilege Isolation (`src/runtime/lifecycle.ts:303`, `src/runtime/manifest.ts:260-342`)**:
  * `buildSystemAccess()` returns `undefined` for all non-system, non-builtin apps (`lifecycle.ts:303`).
  * `validateAppManifest(..., { allowSystem: false })` rejects `class: 'system'`, `runtime.mode: 'native'`, and `SYSTEM_ONLY_PERMISSIONS`.
* **`.tbapp` Canonical Integrity (`src/runtime/packaging.ts:9-120`)**:
  * `format: 'toolbox.app.v1'`, `MAX_PACKAGE_BYTES = 2 MiB`, `MAX_SOURCE_BYTES = 1 MiB`.
  * SHA-256 computed over `JSON.stringify({ manifest, source })` with `manifest.distribution.packageHash` removed before hashing. Confirmed 100% compatible via live `parseAppPackage()` test in `tests/integration/lang-prototype.test.ts`.
* **Rate Limiting & Network Controls (`src/runtime/bridge/host-bridge.ts:13-15, 109-122, 459-520`)**:
  * Non-system apps are limited to `60 RPC/sec`.
  * `net.fetch` enforces HTTPS-only, exact `networkAllowlist` origin match, `credentials: 'omit'`, `redirect: 'error'`, `25s` timeout, and `2 MiB` response body ceiling.

### 1.2 Discrepancies & Subtle Runtime Behaviours Found

| # | Area | Source Evidence | Discrepancy / Subtlety | Required Action in Loom Target |
| --- | --- | --- | --- | --- |
| 1 | **`AppStorageUsage` fields** | `src/kernel/storage/isolated-storage.ts:1-7` vs `src/sdk/docs.ts:97` | Toolbox's own `docs.ts` example writes `{ usedBytes, quotaBytes }`, while `IsolatedStorageService.usage()` actually returns `{ appId, keyCount, bytesUsed, maxKeys, maxBytes }`. | Loom's `toolbox/storage` MUST bind to `bytesUsed` / `maxBytes` (actual runtime), never `docs.ts`. |
| 2 | **`notifications.send` silent rate limit** | `src/kernel/notifications/notification-service.ts:37, 108-112` & `host-bridge.ts:357-366` | Non-system apps calling `notifications.send` faster than once per `1200ms` receive `false` (not an error!). Prototype `packager.ts:151` discarded this boolean and returned `Ok(undefined)`. | Phase 2 `toolbox/notifications.send` should return `Result<Bool, Error>` so apps know whether delivery succeeded or was rate-limited. |
| 3 | **`window` global shadowing bug in prototype** | `packages/lang-prototype/lang-target-toolbox/packager.ts:154` | Emitting `const window = { ... }` inside the IIFE shadows browser `window`! Any code or helper referencing `window.*` breaks. | Phase 1–2 codegen MUST mangle module namespaces (`const __m_tb_window = ...`) so Loom identifiers can NEVER shadow JS/DOM globals (`window`, `document`, `Object`, `Promise`, `Error`). |
| 4 | **`fs.readFile` / `writeFile` binary overhead** | `src/runtime/bridge/sandbox-bootstrap.ts:242-246`, `host-bridge.ts:312-333` | Binary `Uint8Array` payloads are serialized via `Array.from(data)` as JSON number arrays over `MessageChannel`. | Document memory ceiling for large binary file reads in Loom `toolbox/fs`; do not weaken sandbox to bypass it. |
| 5 | **Manifest string & window bounds constraints** | `src/runtime/manifest.ts:232, 250, 318-327` | `name`: 2–48 chars; `description`: 4–240 chars; zero emojis anywhere; `defaultWidth` clamped to `[minWidth, 1600]`, `defaultHeight` to `[minHeight, 1200]`. | Validate all of these in `lang-target-toolbox` at compile time (`E405`–`E408`) instead of waiting for `parseAppPackage()` to fail. |
| 6 | **`dialogs.*` blocks host main thread** | `src/runtime/bridge/host-bridge.ts:431-457` | `Toolbox.dialogs.{alert, confirm, prompt}` calls native `window.alert/confirm/prompt`. | Document clearly; encourage non-blocking `std/ui` modals for rich apps. |
| 7 | **Uninstalled/disabled app notifications** | `src/runtime/lifecycle.ts:116-120` | `NotificationService` drops notifications from uninstalled/disabled apps. | Already respected; no special Loom workaround needed. |

---

## 2. Critical Review of Static Permission Inference

### Prototype Blind Spot Found (`packages/lang-prototype/lang-core/checker.ts:337-348`)
In the Phase 0 prototype, permissions are only detected when a call matches the exact AST shape `alias.member(...)` (e.g., `storage.set(...)`). The following **valid Loom code bypasses prototype inference**:
```loom
use toolbox/storage

fn bad_for_prototype() {
  let s = storage                 // Aliased module reference -> prototype misses `storage`!
  let save_fn = storage.set       // First-class function value -> prototype misses `storage`!
}
```

### Phase 1–2 Sound Permission Inference Design
1. **Symbol-Level Capability Tagging**: Every exported symbol in `toolbox/*` carries an intrinsic `requiredPermission?: AppPermission` attribute in the type checker's symbol table.
2. **Reference-Based Collection**: Referring to `storage.set` *anywhere* (direct call, assigned to a variable, passed as a callback) records `'storage'` in the module's capability set. Module objects themselves (`storage`) cannot be passed as untyped dynamic bags—they are static namespaces.
3. **Transitive Multi-Module Propagation**: If `src/main.loom` imports `src/sync.loom` which calls `toolbox/net.get`, the compiler propagates `'network'` up to the app manifest and reports the exact originating file & line (`inferred from src/sync.loom:14`).
4. **Explicit Origin Allowlist + `deny_permissions` Guard**:
   * **Valid Network App**: Declares `allow_origins: ["https://api.open-meteo.com"]` and calls `net.get("https://api.open-meteo.com/v1/forecast")` → infers `["network"]`, emits `networkAllowlist: ["https://api.open-meteo.com"]`, compiles cleanly.
   * **Invalid App A (Missing Origin)**: Calls `net.get("https://api.example.com")` without `allow_origins` → fails compile with `E401`.
   * **Invalid App B (Unlisted Origin)**: Declares `allow_origins: ["https://a.com"]` and calls `net.get("https://b.com")` → fails compile with `E402`.
   * **Invalid App C (System Privilege Escalation)**: Declares `extra_permissions: ["system:settings"]` → fails compile with `E403`.
   * **Invalid App D (Supply-Chain Guard Violation)**: `project.loom` sets `deny_permissions: ["network"]` while an imported helper calls `toolbox/net.get` → fails compile with `E409` pointing to the exact offending call site.

---

## 3. Developer Studio Integration Review & Smallest Viable Extension Spec

Verified against `src/apps/developer-studio/DeveloperStudioApp.tsx` and `src/apps/code-editor/CodeMirrorPane.tsx`:
* **Current Architecture**: `DeveloperStudioApp` holds React state for `html`, `css`, `js`, `workerJs`, `extraFiles`, and manifest fields; `draftValidation` (`DeveloperStudioApp.tsx:182-299`) validates them synchronously and passes `{ manifest, source }` into `AppRuntime.createPreviewBridge()`, `serializeAppPackage()`, and `installPackage()`.
* **Risk in Phase 0 Spec**: Jumping straight to full Lezer LR grammar + go-to-definition + hover docs + refactoring in one step is over-scoped and risks destabilizing `DeveloperStudioApp.tsx` (already 1,830 lines).

### Smallest Viable Extension Specification (For Phase 4)
1. **Zero Disruption to Classic Projects**: Detect project mode via presence of `project.loom` or `main.loom` inside `/home/Projects/<slug>/`. Classic projects (`manifest.json` + `index.html` + `app.js`) keep the exact existing 10-tab UI untouched.
2. **Thin Compiler Adapter (`src/apps/developer-studio/studio-compilers.ts`)**:
   ```typescript
   export interface StudioBuildResult {
     ok: boolean;
     diagnostics: Array<{ code: string; severity: 'error' | 'warning'; message: string; file: string; line: number; col: number; hint?: string }>;
     manifest?: AppManifest;
     source?: AppSourceBundle;
     sourceMap?: string;
     inferredPermissions?: Array<{ permission: AppPermission; sourceFile: string; line: number }>;
   }
   ```
3. **Incremental Editor Rollout**:
   * **Step 4.1**: Add `.loom` `StreamLanguage` highlighting + `@codemirror/lint` diagnostic prop on `CodeMirrorPane.tsx` (reusing existing `Compartment` architecture).
   * **Step 4.2**: Run `lang-core` + `lang-target-toolbox` inside a Vite ES Web Worker (`new Worker(..., { type: 'module' })`) debounced at 150ms.
   * **Step 4.3**: Feed `StudioBuildResult` directly into existing `runPreview()`, `handleExportPackage()`, and `handleInstallLocally()`.
   * **Step 4.4**: Upgrade `sandbox-bootstrap.ts:201-206` to forward `lineno`/`colno` in `tb:app-log` error events so Studio Console decodes generated JS lines back to `.loom` lines via `sourceMap`.
   * **Step 4.5**: Add Lezer grammar + Worker autocomplete + go-to-definition once Step 4.1–4.4 are battle-tested.
