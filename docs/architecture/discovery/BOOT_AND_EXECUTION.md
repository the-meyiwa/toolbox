# Boot Sequence, Execution Model & Application Lifecycle

## 1. Browser Entry & Staged Boot Sequence (`IMPLEMENTED`)

Toolbox executes a **staged asynchronous bootstrap** starting in `index.html:18-74` and `src/main.tsx:1-44`:

1. **Pre-Paint Theme Hydration (Synchronous, `index.html:18-70`)**: An inline `<script>` reads `toolbox.v2.theme` (falling back to legacy `toolbox_theme` or `prefers-color-scheme`), sets `document.documentElement.dataset.theme` and `colorScheme`, updates `<meta name="theme-color">`, and detects standalone PWA display modes before CSS or JS loads.
2. **Module Entry (`src/main.tsx:1-17`, Synchronous)**:
   * Imports variable font packages (`Geist`, `Manrope`, `JetBrains Mono`) and `@design/index` + `language.css`.
   * Calls `registerSystemApps()` (`src/apps/register-system-apps.ts`), populating the `NATIVE_LOADERS` map (`src/runtime/system-manifests.ts:8-16`) with dynamic `import()` factories for all 12 System Applications and the native legacy-store wrapper.
   * Instantiates `kernel = createKernel()` (`src/kernel/kernel.ts:43-95`), synchronously creating all 15 kernel services and hydrating `entitlements` if an existing `AuthService` session is present (`kernel.ts:64-67`).
   * Instantiates `runtime = createRuntime(kernel)` (`src/runtime/index.ts`), constructing `AppRegistry`, `PermissionService`, `MarketplaceService`, `PluginRegistryService`, and `InteropService`, plus wiring the `NotificationService` app validator and `EntitlementService` revocation subscriber (`src/runtime/lifecycle.ts:110-131`).
3. **Async Kernel Boot (`await kernel.boot()`, `src/main.tsx:20`)**:
   * `settings.boot()`: Applies theme, accent, typography, font scale, density, and motion attributes to `document.documentElement`, and subscribes to OS `prefers-color-scheme` changes.
   * `await vfs.boot()`: Opens IndexedDB `toolbox_vfs_v2` (falling back to in-memory `MemoryVfsDriver` if unavailable) and ensures system directories (`/`, `/home`, `/home/Desktop`, `/home/Documents`, `/home/Downloads`, `/home/Projects`, `/home/.Trash`, `/apps`, `/tmp`) exist (`src/kernel/vfs/vfs-service.ts:18-28, 106-130`).
4. **Legacy Runtime Bridges (`installLegacyRuntimeBridges(kernel)`, `src/main.tsx:21`)**:
   * Installs `auth-bridge` (parses OAuth redirect fragments, installs `session-keeper`, syncs `kernel.auth` ↔ `kernel.entitlements` ↔ `localStorage`), `fs-bridge`, `settings-bridge`, and `shell-bridge`.
5. **Async Runtime Boot (`await runtime.boot({ restoreSession: true })`, `src/main.tsx:22`)**:
   * `await registry.boot(SYSTEM_APP_MANIFESTS)`: Loads system manifests and merges persisted third-party/community packages from IndexedDB `toolbox_apps_v2`, validating each entry and discarding corrupted or removed entries (`src/runtime/app-registry.ts:114-158`).
   * `await marketplace.boot()` & `await plugins.boot()`: Hydrates the Store catalog (~180+ Madselkie tools + 3 sandbox templates) and the 4 built-in Developer Plugins.
   * Restores persisted open windows from `localStorage` (`toolbox.v2.window_session`) for apps that are still installed and enabled (`src/runtime/lifecycle.ts:174-224`), then enables debounced (100ms) session persistence.
6. **React Root Mount (`src/main.tsx:23-31`)**:
   * Renders `<ToolboxApp kernel={kernel} runtime={runtime} />` inside `<StrictMode>` wrapped by `ToolboxErrorBoundary` (`src/shell/ToolboxApp.tsx:21-63`).
   * **Failure Recovery (`src/main.tsx:34-44`)**: If `bootstrap()` throws (e.g., fatal storage error), renders an accessible fallback `role="alert"` screen directly into `#root` with a Reload button.

```mermaid
sequenceDiagram
  participant HTML as index.html
  participant Main as src/main.tsx
  participant Kernel as ToolboxKernel
  participant Bridges as LegacyBridges
  participant Runtime as AppRuntime
  participant UI as ToolboxApp

  HTML->>HTML: Inline theme & PWA detection
  HTML->>Main: Load /src/main.tsx (ESM)
  Main->>Main: registerSystemApps()
  Main->>Kernel: createKernel() (15 services)
  Main->>Runtime: createRuntime(kernel)
  Main->>Kernel: await kernel.boot() (settings + IndexedDB VFS)
  Main->>Bridges: installLegacyRuntimeBridges(kernel)
  Main->>Runtime: await runtime.boot({ restoreSession: true })
  Runtime->>Runtime: registry.boot() + marketplace.boot() + plugins.boot()
  Runtime->>Runtime: Restore windows from toolbox.v2.window_session
  Main->>UI: createRoot(#root).render(ToolboxApp)
  UI->>UI: Mount FirstTimeSetup / StandardShell / DesktopShell
```

---

## 2. Application Execution Models (`IMPLEMENTED`)

Toolbox does **not** use a single execution model for all applications. `AppWindowHost` (`src/runtime/hosts/AppWindowHost.tsx:78-86`) dispatches instances into one of three execution paths:

| Application Type | Manifest Signature | Host Component | Isolation Boundary | API Access Mechanism |
| --- | --- | --- | --- | --- |
| **System Applications** (12 built-in apps) | `class: 'system'`, `runtime.mode: 'native'` | `NativeHost` (`src/runtime/hosts/native-host.tsx`) | Same JS realm + DOM; wrapped in `NativeErrorBoundary` | Direct `ToolboxSDK` (`bridge.createDirectSdk()`) + optional `SystemCapabilityAccess` (`sdk.system`) |
| **Built-in Store Tools** (~180+ legacy tools) | `class: 'community'`, `runtime.mode: 'sandbox-iframe'`, `entry: 'rebirth-store:<legacyId>'` | `NativeHost` (routed via `isBuiltinRebirthStoreTool()`, `AppWindowHost.tsx:78`) | Same JS realm + DOM; wrapped in `NativeErrorBoundary` | Direct `ToolboxSDK` + restricted `systemAccess` (`launchApp`, `openFile` only) (`lifecycle.ts:292-301`) |
| **Third-Party / Developer Apps** (Store templates, Studio builds, `.tbapp` imports) | `class: 'community' \| 'private'`, `runtime.mode: 'sandbox-iframe'` | `IframeHost` → `SandboxFrame` (`src/runtime/hosts/iframe-host.tsx`) | **Null-origin `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer">`** with strict CSP (`connect-src 'none'`) | Frozen `window.Toolbox` proxy over `MessageChannel` RPC with one-time `nonce` handshake |
| **Background App Workers** (optional `source.workerJs`) | `source.workerJs` present | `AppWorkerRunner` (`src/runtime/hosts/worker-host.ts`) | Ephemeral hidden null-origin `<iframe sandbox="allow-scripts">` (`connect-src 'none'`), hard timeout (250ms–30s) | Single request/response `postMessage` (`Toolbox.worker.run(payload)`), no SDK/DOM/network access |

---

## 3. Application Lifecycle State Machine (`IMPLEMENTED`)

`AppRuntime.getAppState(appId)` (`src/runtime/lifecycle.ts:154-169`) and `AppInstance.status` (`ProcessRuntimeStatus`) define two distinct dimensions—**installation/availability state** and **instance execution state**:

```mermaid
stateDiagram-v2
  [*] --> unavailable: Not in Registry or Store
  [*] --> available: Listed in MarketplaceService
  available --> installed: installPackage()
  installed --> running: launchApp()
  running --> suspended: suspendInstance()
  suspended --> running: resumeInstance()
  running --> crashed: NativeErrorBoundary / crashInstance()
  crashed --> running: restartInstance()
  running --> installed: closeInstance() (last instance closed)
  installed --> disabled: disableApp() (closes running instances)
  disabled --> installed: enableApp()
  installed --> available: uninstallApp() (if in Store)
  installed --> unavailable: uninstallApp() (if private)
```

### Exact Lifecycle Semantics (`src/runtime/lifecycle.ts`)
* **`available`**: Exists in `MarketplaceService` (`runtime.marketplace.get(appId)`), not installed in `AppRegistry`.
* **`installed`**: Present in `AppRegistry` with `enabled: true` and zero active non-closing instances.
* **`running`**: At least one active `AppInstance` in `instancesStore` with `status !== 'closing'`.
* **`disabled`**: Present in `AppRegistry` with `enabled: false`; `disableApp()` closes all running instances and prunes `recentAppIdsStore`.
* **`unavailable`**: Absent from both `AppRegistry` and `MarketplaceService`, OR `com.toolbox.studio` when `kernel.entitlements.can('dev.studio.local')` is `false` (`lifecycle.ts:155-157`).

### Launch, Crash, Suspend & Cleanup Paths (`IMPLEMENTED`)
* **Launch (`launchApp`, `lifecycle.ts:523-633`)**:
  1. Verifies app exists in `AppRegistry` and `rec.enabled === true`.
  2. Checks authorization (`com.toolbox.studio` requires `entitlements.can('dev.studio.local')`).
  3. If `manifest.window.singleton` is true and an instance already exists in the active workspace, updates `launchArgs`, focuses the window, and dispatches `toolbox:app-relaunch`.
  4. Allocates `instanceId`, opens a window via `kernel.windows.openWindow()`, registers a process in `kernel.processes`, constructs `HostBridge`, updates `instancesStore` and `recentAppIdsStore` (capped at 6), and records an `'opened'` event in `activityLogStore`.
* **Crash Recovery (`crashInstance`, `restartInstance`, `AppWindowHost.tsx:26-76`)**:
  * For Native apps, `NativeErrorBoundary` catches React render errors and invokes `runtime.crashInstance()`. `AppWindowHost` renders a crash panel with **Reload Application** (`restartInstance`) and **Close Window** (`closeInstance`).
  * For Sandboxed iframe apps, uncaught JS errors and unhandled rejections inside the iframe are caught by `window.addEventListener('error' | 'unhandledrejection')` and forwarded as `tb:app-log` (`level: 'error'`) to `bridge.logsStore` (`sandbox-bootstrap.ts:201-206`); they do **not** crash the host shell.
* **Suspension (`suspendInstance` / `resumeInstance`)**: Sets `status = 'suspended'`, blocks all `HostBridge` RPC calls (`INSTANCE_INACTIVE`), emits `suspend`/`resume` to the app, and renders a modal Resume scrim in `AppWindowHost.tsx:88-125`.
* **Graceful Close (`closeInstance`, `lifecycle.ts:701-733`)**: Sets `status = 'closing'`, emits `before-close` (awaiting sandbox `tb:before-close-ack` up to 1200ms), disposes `HostBridge` (terminating active `AppWorkerRunner`s), unregisters intents, clears menus, unregisters process, records `'closed'` in `activityLogStore`, and closes the window.
