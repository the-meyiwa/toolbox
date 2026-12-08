# Toolbox 2.0

A modular, monochromatic desktop computing environment built from the ground up for productivity, development, sandboxed extensibility, and multi-application orchestration.

---

## Core Architecture

Toolbox 2.0 separates visual presentation, desktop shell interaction, core OS-style kernel services, application runtime/sandbox security, and individual applications into independent layers:

- **`src/design-system/`** — Monochromatic Light & Dark CSS custom-property tokens (`tokens.css`, `reset.css`, `components.css`), built-in SVG icon system (`icons.tsx`), and shared UI primitives (`Button`, `Input`, `Badge`, `Dialog`).
- **`src/kernel/`** — Zero-UI pure TypeScript core subsystems:
  - Virtual Filesystem (`VfsService`, `IndexedDB` driver with memory fallback, scoped sandboxing per app partition)
  - Isolated per-app Key-Value Storage (`IsolatedStorageService`, 500 keys / 5 MiB per app partition)
  - Window Manager (`WindowManager` supporting move, resize, minimize, maximize/restore, snap left/right, z-index focus, viewport clamping)
  - Workspace Manager (`WorkspaceManager` with persisted desktop icon arrangements and per-workspace window sets)
  - Process Monitor, Clipboard Service, Notification Service (rate-limited for third-party apps), Settings Service, Auth Service, and Entitlement Service
- **`src/runtime/`** — Dual-host Application Runtime, Registry, Packaging, Permissions, Marketplace, and Interop:
  - `NativeHost` (React `ErrorBoundary`-isolated dynamic chunks for built-in System Applications)
  - `IframeHost` / `SandboxFrame` (`sandbox="allow-scripts"`, strict null origin, CSP, `MessageChannel` nonce handshake for Community & Private apps)
  - `HostBridge` (live permission checks, immediate revocation enforcement, 60 RPC/sec rate limiting, HTTPS allowlist filtering)
  - `parseAppPackage` / `serializeAppPackage` (`.tbapp` v1 envelope with SHA-256 integrity hashing and privilege-escalation checks)
  - `MarketplaceService` & `InteropService` (extension routing + app-to-app intents)
- **`src/sdk/`** — Public `@toolbox/sdk` (`v1.0.0`) contract, starter templates (`SDK_TEMPLATES`), and interactive documentation (`SDK_DOCS`).
- **`src/shell/`** — Desktop Shell UI (`TopBar`, `DesktopSurface`, `WindowFrame`, `Dock`, `AppLauncher`, `SystemMenu`, `NotificationCenter`, `ContextMenu`, `PermissionDialog`).
- **`src/apps/`** — Ten lazy-loaded built-in System Applications.
- **Preserved Backend (`server*.js`, `server-lib/`, `worker/`, `supabase/`)** — Existing Node HTTP API handlers, edge worker, and database migrations remain intact.

---

## Built-in System Applications

| ID | Application | Category | Entry Module |
| :--- | :--- | :--- | :--- |
| `com.toolbox.files` | File Manager | Files | `@apps/file-manager` |
| `com.toolbox.terminal` | Terminal | Development | `@apps/terminal` |
| `com.toolbox.code` | Code Editor | Development | `@apps/code-editor` |
| `com.toolbox.text` | Text Editor | Productivity | `@apps/text-editor` |
| `com.toolbox.calculator` | Calculator | Utilities | `@apps/calculator` |
| `com.toolbox.apps` | Application Manager | System | `@apps/app-manager` |
| `com.toolbox.studio` | Developer Studio | Development | `@apps/developer-studio` |
| `com.toolbox.monitor` | System Monitor | System | `@apps/system-monitor` |
| `com.toolbox.assistant` | Assistant | Assistant | `@apps/assistant` |
| `com.toolbox.settings` | Settings | System | `@apps/settings` |

---

## Developer Ecosystem & Security Model

- **Three Application Classes**:
  - **System Applications**: Built-in first-party applications running via lazy `NativeHost` modules wrapped in React error boundaries.
  - **Community Applications**: Third-party applications distributed as verified `.tbapp` packages or through the Marketplace, executed strictly inside null-origin `sandbox="allow-scripts"` iframes.
  - **Private Applications**: Locally authored applications built and installed without public Marketplace distribution.
- **Separated Entitlements**: Ordinary user accounts can install Community applications, manage workspaces, and develop locally in Developer Studio without purchasing a developer subscription. Marketplace publishing, developer analytics, and paid distribution require an active, verified Developer Account.

---

## Development & Verification

Requires Node.js 20+.

```bash
npm install
npm run dev        # Starts Vite dev server + /api middleware on http://localhost:3000
npm run typecheck  # Strict TypeScript check (noEmit)
npm test           # Runs Vitest unit, security, and integration suites
npm run build      # Typechecks and builds production bundle into dist/
```

Additional documentation:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/SDK.md](docs/SDK.md)
