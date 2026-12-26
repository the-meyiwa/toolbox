# Source Code Index

An indexed reference of key repository files, their architectural responsibilities, and primary exported symbols.

## 1. Entry, Build & Deployment

| File | Responsibility | Key Exports / Directives |
| --- | --- | --- |
| `index.html` | Pre-paint theme/PWA detection and `#root` mount | Inline bootstrap script, `/src/main.tsx` |
| `src/main.tsx` | Staged async boot (`kernel` → `legacy-bridge` → `runtime` → `ToolboxApp`) | `bootstrap()` |
| `vite.config.ts` | Vite 6 bundler, path aliases (`@kernel`, `@runtime`, `@sdk`, `@shell`, `@apps`, `@design`), dev API & WS middleware, Vitest config | `defineConfig` |
| `tsconfig.json` | TypeScript 5.7 strict config (`ES2022`, `react-jsx`, path mappings) | `compilerOptions` |
| `wrangler.jsonc` & `worker/index.js` | Cloudflare Worker static asset serving, `/api/*` Render proxy, `*/10 * * * *` keep-warm cron | `fetch()`, `scheduled()` |
| `worker/storage.js` | Cloudflare R2 object CRUD, Supabase JWT check, PostgreSQL quota check, HMAC signed URLs | `handleStorage()` |
| `server.js` & `server-handler.js` | Render Node.js HTTP API router, Yjs WebRTC WS signaling, Linux/Daytona WS upgrades | `handleApiRequest()` |
| `render.yaml` | Render Docker deployment & environment specification (Daytona, Supabase, AI, Mail, Billing) | `services` |

## 2. Kernel Layer (`src/kernel/`)

| File | Responsibility | Key Exports |
| --- | --- | --- |
| `src/kernel/kernel.ts` | Composes and boots all 15 kernel services | `ToolboxKernel`, `createKernel()` |
| `src/kernel/store.ts` | Minimal reactive store + `localStorage` cross-tab persisted store | `Store<T>`, `createStore()`, `createPersistedStore()` |
| `src/kernel/event-bus.ts` | Typed synchronous kernel event bus | `EventBus`, `KernelEvents` |
| `src/kernel/vfs/vfs-service.ts` | IndexedDB virtual filesystem, serialized write queue, Trash, `ScopedVfs` | `VfsService`, `TRASH_DIR`, `TrashEntry` |
| `src/kernel/storage/isolated-storage.ts` | Per-app partitioned IndexedDB KV store (`toolbox_app_kv_v2`, 5 MiB / 500 keys) | `IsolatedStorageService`, `AppStorageUsage`, `StorageQuotaError` |
| `src/kernel/auth/auth-service.ts` | Supabase GoTrue auth, JWT refresh, legacy session mirroring | `AuthService`, `UserSession`, `AuthState` |
| `src/kernel/entitlements/entitlement-service.ts` | Account roles (`guest`/`standard`/`developer`/`admin`) & capability gating | `EntitlementService`, `AccountRole`, `Capability`, `EntitlementSnapshot` |
| `src/kernel/settings/settings-service.ts` | Persisted appearance, desktop, dock, wallpaper, typography, and motion settings | `SettingsService`, `EnvironmentSettings`, `ACCENT_PRESETS` |
| `src/kernel/notifications/notification-service.ts` | Toast + history notifications, DND, per-app rate limit & uninstalled-app validator | `NotificationService`, `NotificationItem`, `NotificationState` |
| `src/kernel/window-manager/window-manager.ts` | Window bounds, z-order, focus, minimize/maximize/fullscreen, manual tiling | `WindowManager`, `WindowRecord`, `WindowBounds` |
| `src/kernel/workspace-manager/workspace-manager.ts` | Virtual desktops and per-workspace desktop icon coordinates | `WorkspaceManager`, `DesktopPosition` |

## 3. Runtime & SDK Layer (`src/runtime/`, `src/sdk/`)

| File | Responsibility | Key Exports |
| --- | --- | --- |
| `src/runtime/manifest.ts` | `AppManifest` & `AppSourceBundle` schema, validation, SVG sanitization, 1 MiB cap | `AppManifest`, `AppSourceBundle`, `AppPermission`, `AppCapabilitySpec`, `AppCommandSpec`, `validateAppManifest()`, `validateAppSource()` |
| `src/runtime/app-registry.ts` | Authoritative installed app store backed by IndexedDB `toolbox_apps_v2` | `AppRegistry` |
| `src/runtime/lifecycle.ts` | App launch, close, suspend, crash, install/uninstall, capabilities, commands, activity log, Studio revocation | `AppRuntime`, `AppInstance`, `AppLifecycleState`, `AppActivityEntry` |
| `src/runtime/permissions.ts` | Runtime permission grants, user prompt queue, persisted `toolbox.v2.permissions` | `PermissionService`, `PERMISSION_META`, `PermissionDeniedError` |
| `src/runtime/interop.ts` | Cross-app intent dispatch & file association resolution with persisted default overrides | `InteropService` |
| `src/runtime/packaging.ts` | `.tbapp` (`toolbox.app.v1`) serialization, parsing, 2 MiB guard, SHA-256 verification | `PACKAGE_FORMAT`, `MAX_PACKAGE_BYTES`, `ToolboxAppPackage`, `serializeAppPackage()`, `parseAppPackage()` |
| `src/runtime/marketplace.ts` & `store-catalog.ts` | Store catalog seeding (~180+ Madselkie tools + 3 templates) & local publishing | `MarketplaceService`, `MarketplaceListing`, `isBuiltinRebirthStoreTool()` |
| `src/runtime/system-manifests.ts` | 12 built-in System Application manifests & native lazy-loader registry | `SYSTEM_APP_MANIFESTS`, `registerNativeApp()`, `getNativeAppLoader()` |
| `src/runtime/bridge/host-bridge.ts` | RPC dispatcher, rate limiter (60/sec), permission enforcement, `net.fetch` allowlist | `HostBridge`, `HostBridgeOptions` |
| `src/runtime/bridge/sandbox-bootstrap.ts` | Null-origin iframe `srcDoc` generator, `SANDBOX_CSP`, frozen `window.Toolbox` proxy | `SANDBOX_CSP`, `buildSandboxSrcdoc()`, `getSandboxThemeCss()` |
| `src/runtime/hosts/AppWindowHost.tsx` | Routes instances to `IframeHost` or `NativeHost`, renders crash/suspend overlays | `AppWindowHost` |
| `src/runtime/hosts/iframe-host.tsx` | Sandboxed iframe host + `MessageChannel` nonce handshake + intent forwarding | `SandboxFrame`, `IframeHost` |
| `src/runtime/hosts/native-host.tsx` | Lazy React component host wrapped in `NativeErrorBoundary` | `NativeHost` |
| `src/runtime/hosts/worker-host.ts` | Ephemeral null-origin iframe worker runner for `source.workerJs` | `AppWorkerRunner` |
| `src/runtime/assistant/assistant-tools.ts` | Assistant tool definitions, registry/capability discovery, confirmation gating, executor | `ASSISTANT_TOOL_DEFINITIONS`, `getAssistantToolDefinitionsAsync()`, `executeAssistantTool()` |
| `src/sdk/types.ts` | Public `ToolboxSDK` and internal `SystemCapabilityAccess` TypeScript contracts | `SDK_VERSION`, `ToolboxSDK`, `SystemCapabilityAccess` |

## 4. Shell, Design System & Core Apps (`src/shell/`, `src/design-system/`, `src/apps/`)

| File | Responsibility | Key Exports |
| --- | --- | --- |
| `src/shell/ToolboxApp.tsx` | Shell switcher (`FirstTimeSetup` / `StandardShell` / `DesktopShell`) + mobile gating | `ToolboxApp` |
| `src/shell/DesktopShell.tsx` | Spatial desktop shell, wallpaper crossfade, global shortcuts, Developer Studio filtering | `DesktopShell` |
| `src/shell/StandardShell.tsx` | Tabbed standard & mobile shell, widgets, Smart Paste, legacy navigation bridge | `StandardShell` |
| `src/shell/AppLauncher.tsx` | Global Spotlight search across math, commands, installed apps, Store, and VFS files | `AppLauncher` |
| `src/design-system/folder-icons.ts` & `FileTypeIcon.tsx` | Unified architectural SVG folder icon system, semantic system glyphs, persisted custom icons | `FileTypeIcon`, `folderIconsStore`, `renderFolderIconSvg()`, `setCustomFolderIcon()`, `resetCustomFolderIcon()` |
| `src/apps/developer-studio/DeveloperStudioApp.tsx` | Developer IDE (CodeMirror 6, VFS projects, live sandbox preview, console, `.tbapp` packaging) | `DeveloperStudioApp` |
| `src/apps/code-editor/CodeMirrorPane.tsx` | Reusable CodeMirror 6 wrapper with live `Compartment` reconfiguration | `CodeMirrorPane`, `CodeMirrorHandle` |
| `src/apps/file-manager/FileManagerApp.tsx` | Multi-root File Manager (Offline VFS, Online R2, Remote Linux) + folder icon customization | `FileManagerApp` |
| `src/apps/app-manager/AppManagerApp.tsx` | Tools Manager (Installed, Tools Store, Developer Plugins, `.tbapp` Package Installer) | `AppManagerApp` |
