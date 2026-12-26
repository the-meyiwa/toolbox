# System Architecture

## 1. Technology Stack (`IMPLEMENTED`)

Verified from `package.json:1-79`, `vite.config.ts:1-124`, and `tsconfig.json:1-27`:

| Layer | Technology | Evidence |
| --- | --- | --- |
| UI Framework | React 19.0.0 (`react-jsx`) | `package.json:53-54`, `tsconfig.json:7` |
| Language | TypeScript 5.7.2 (`strict: true`, `target: ES2022`) + ESM JavaScript (`type: "module"`) for legacy & server | `tsconfig.json:3-15`, `package.json:5` |
| Build & Dev Server | Vite 6.0.0 (`@vitejs/plugin-react`), custom API middleware + WS upgrade hooks | `vite.config.ts:24-79` |
| State Management | Custom lightweight reactive `Store<T>` (`createStore`, `createPersistedStore`) consumed via React `useSyncExternalStore` (`useStore` / `useOptionalStore`) | `src/kernel/store.ts:1-111`, `src/shell/useStore.ts` |
| Styling & Design System | Plain CSS with design tokens (`--tb-*`), no Tailwind or CSS-in-JS runtime | `src/design-system/tokens.css`, `components.css`, `language.css`, `reset.css` |
| Iconography | `lucide-react` 1.89.0 + custom layered SVG `FolderIcons` & `FileTypeIcon` (strictly zero emojis) | `src/design-system/icons.tsx`, `folder-icons.ts`, `FileTypeIcon.tsx` |
| Code Editor | CodeMirror 6 (`codemirror`, `@codemirror/lang-{css,html,javascript,json,markdown,python}`) | `src/apps/code-editor/CodeMirrorPane.tsx` |
| Terminal Emulator | xterm.js 6 (`@xterm/xterm`, `addon-fit`, `addon-search`, `addon-web-links`) | `package.json:32-35` |
| Testing | Vitest 3 + jsdom 26 + `@testing-library/react` 16 + `fake-indexeddb` 6 | `vite.config.ts:118-122`, `package.json:65-77` |
| Edge & Static Hosting | Cloudflare Workers (`wrangler.jsonc`, `worker/index.js`) + R2 bucket (`FILES`) + Vercel rewrite fallback (`vercel.json`) | `wrangler.jsonc:1-23`, `vercel.json:1-13` |
| Backend API & Relay | Node.js HTTP + `ws` WebSocket server on Render Docker (`Dockerfile.linux`, `render.yaml`) | `server.js`, `server-handler.js`, `render.yaml` |
| Cloud Data & Auth | Supabase (GoTrue Auth + PostgreSQL + RLS/RPC) + Daytona SDK for remote Linux sandboxes | `src/kernel/auth/auth-service.ts`, `supabase/*.sql`, `render.yaml:15-32` |

---

## 2. Layered Repository Structure (`IMPLEMENTED`)

Path aliases defined in `tsconfig.json:17-24` and `vite.config.ts:90-99` enforce a clear modular topology:

| Directory / Alias | Responsibility |
| --- | --- |
| `src/kernel/` (`@kernel/*`) | Core OS-like browser primitives: reactive `Store`, `EventBus`, `VfsService` (IndexedDB), `IsolatedStorageService`, `WindowManager`, `WorkspaceManager`, `SettingsService`, `AuthService`, `EntitlementService`, `NotificationService`, `ActivityService`, `ClipboardService`, `ProcessMonitor`, `ExecutionService`, `MenuRegistry`. |
| `src/runtime/` (`@runtime/*`) | Application platform layer: `AppRegistry`, `AppRuntime` (`lifecycle.ts`), `AppManifest` validator, `PermissionService`, `InteropService`, `MarketplaceService`, `store-catalog.ts`, `packaging.ts`, `HostBridge` + `SandboxFrame` + `NativeHost` + `AppWorkerRunner`, `PluginRegistryService`, Assistant client/tools, and `legacy-bridge/`. |
| `src/sdk/` (`@sdk/*`) | Public contract types (`ToolboxSDK`, `SystemCapabilityAccess`), starter templates (`SDK_TEMPLATES`), and interactive SDK documentation (`SDK_DOCS`). |
| `src/shell/` (`@shell/*`) | Presentation shells (`ToolboxApp`, `FirstTimeSetup`, `StandardShell`, `DesktopShell`), `DesktopSurface`, `Dock`, `TopBar`, `SystemMenu`, `AppLauncher`, `WindowFrame`, `MissionControl`, `NotificationCenter`, `PermissionDialog`, `WindowSwitcher`. |
| `src/apps/` (`@apps/*`) | Built-in System Applications (`file-manager`, `terminal`, `code-editor`, `text-editor`, `calculator`, `app-manager`, `developer-studio`, `environments`, `system-monitor`, `assistant`, `settings`, `about`) + `store-tools/` bridge for ~180+ legacy tools. |
| `src/design-system/` (`@design/*`) | Shared UI primitives (`Button`, `Input`, `Badge`, `Dialog`, `ContextMenu`, `SelectMenu`), `Icon`, `FileTypeIcon`, `folder-icons.ts`, and global CSS tokens. |
| `legacy-toolbox/` | Legacy vanilla JS/CSS modules (180+ tools, legacy `file-icons.js`, `supabase.js`, `filesystem.js`, `notes-store.js`, `calendar-store.js`, `mind-store.js`) bridged into Rebirth via `src/runtime/legacy-bridge/` and `src/apps/store-tools/`. |
| `worker/` | Cloudflare Worker edge proxy (`index.js`), R2 object storage handler (`storage.js`), and public edge caching (`public-cache.js`). |
| `server*.js` & `server-lib/` | Render-hosted Node.js API server handling `/api/assistant/*`, `/api/environments/*`, `/api/ide/*`, `/api/linux/*`, `/api/browser/*`, `/api/mail/*`, `/api/music/*`, `/api/maps/*`, `/api/payment/*`, WebPush, and Yjs WebRTC signaling. |
| `supabase/` | PostgreSQL DDL schemas, RPC functions, and RLS policies for auth, files, subscriptions, assistant quotas/credits, study content, messaging, and Linux environments. |

---

## 3. Overall System Architecture & Dependency Map (`IMPLEMENTED`)

```mermaid
flowchart TD
  subgraph Browser["Browser Client (Vite + React 19)"]
    Shell["Shell Layer (ToolboxApp -> StandardShell / DesktopShell)"]
    Apps["Native System Apps & Legacy Store Tools"]
    Sandbox["Sandboxed Apps (Null-Origin iframe + AppWorkerRunner)"]
    Runtime["AppRuntime (Registry, Lifecycle, Permissions, Interop, Marketplace, Plugins)"]
    Bridge["HostBridge (RPC Dispatcher + Rate Limiter + Permission Gate)"]
    Kernel["ToolboxKernel (VFS, IsolatedStorage, Windows, Workspaces, Settings, Auth, Entitlements, Notifications, Bus)"]
  end

  subgraph Edge["Cloudflare Edge"]
    Worker["Cloudflare Worker (worker/index.js)"]
    R2["Cloudflare R2 Bucket (FILES)"]
  end

  subgraph Backend["Backend & External Services"]
    Render["Render Node.js Server (server.js + server-handler.js)"]
    Supabase["Supabase (Auth + PostgreSQL)"]
    Daytona["Daytona Cloud Sandboxes"]
    AI["AI Providers (Gemini / OpenAI / Anthropic)"]
  end

  Shell --> Runtime
  Shell --> Kernel
  Apps --> Bridge
  Sandbox <-->|"MessageChannel RPC (window.Toolbox)"| Bridge
  Runtime --> Bridge
  Runtime --> Kernel
  Bridge --> Kernel

  Kernel -->|"Auth / Sync"| Supabase
  Shell -->|"/api/storage/*"| Worker
  Worker --> R2
  Worker -->|"/api/*"| Render
  Render --> Supabase
  Render --> Daytona
  Render --> AI
```

---

## 4. Shell Architecture: `StandardShell` vs `DesktopShell` (`IMPLEMENTED`)

Both shells are mounted by `ToolboxApp` (`src/shell/ToolboxApp.tsx:65-93`) and **share the exact same `ToolboxKernel` and `AppRuntime` instances**:

| Dimension | `StandardShell` (`src/shell/StandardShell.tsx`) | `DesktopShell` (`src/shell/DesktopShell.tsx`) |
| --- | --- | --- |
| Activation | Default on viewports `<= 768px` (mobile always forced to Standard) or when `settings.environmentMode === 'standard'` (`ToolboxApp.tsx:82`). | Desktop viewports `> 768px` when `settings.environmentMode === 'immersive'`. |
| Layout Model | Tabbed navigation (`Home`, `Tools`, `Files`, `Assistant`, `Settings`, active `App` viewport) with customizable Home widgets, Smart Paste bar, and Device Quick-Search. | Multi-window spatial desktop with `TopBar` (global menu bar), `DesktopSurface` (free-positioned icons + marquee selection), `WindowFrame` layers, `Dock`, `MissionControl`, `AppLauncher` (Spotlight), `SystemMenu`, and `NotificationCenter`. |
| App Hosting | Mounts active `AppInstance` full-bleed inside the active tab via `AppWindowHost`. | Mounts multiple concurrent `AppInstance` windows inside draggable/resizable `WindowFrame` components per virtual workspace. |
| Window Management | Single active app surface at a time; window bounds ignored. | Full `WindowManager` (`zOrder`, focus, minimize/maximize/fullscreen, manual Pop!\_OS-style tiling, cascading, Alt+Tab `WindowSwitcher`, workspace persistence). |
| Developer Studio Gating | Excluded from `NON_TOOL_APP_IDS` (`StandardShell.tsx:100-108`). | Filtered dynamically via `kernel.entitlements.can('dev.studio.local')` (`DesktopShell.tsx:44-67`). |

### Extension Points Available to Applications (`IMPLEMENTED`)
1. **Menu Bar Contribution**: Any app can call `sdk.menus.setMenus(sections)` and subscribe via `sdk.menus.onAction(cb)` (`HostBridge.dispatchRpc('menus.set')`, `src/runtime/bridge/host-bridge.ts:242-267`).
2. **Window Chrome Metadata**: `sdk.window.setTitle()`, `setBadge()`, `requestAttention()`, `close()`, `getBounds()` (requires `window:manage`).
3. **File Associations**: Declare `manifest.fileAssociations` (`extensions`, `mimeTypes`, `role: 'viewer' | 'editor'`) to register in `InteropService.getAppsForFile()` and File Manager "Open With".
4. **Intents**: Declare `manifest.intents.handles` + `intents:receive` to handle cross-app `sdk.intents.dispatch(action, payload)`.
5. **Global Search & Commands**: Declare `manifest.aliases`, `manifest.capabilities`, and `manifest.commands` to appear in `AppLauncher` and Assistant `discover_capabilities`.
6. **Modular Developer Plugins**: Native engine plugins (`PluginRegistryService`) can register custom Assistant tools and inline renderers (`src/runtime/plugins/`).
