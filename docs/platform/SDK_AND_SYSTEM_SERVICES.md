# SDK & System Services

## Toolbox SDK (`SDK_VERSION = "1.0.0"`)

Defined in `src/sdk/types.ts` and exposed identically to:
- **Sandboxed third-party / Loom applications** via `window.Toolbox` (`src/runtime/bridge/sandbox-bootstrap.ts`) over a nonce-authenticated `MessageChannel`.
- **Native system applications** via `HostBridge.createDirectSdk()` (`src/runtime/bridge/host-bridge.ts`) using the exact same permission, quota, and lifecycle enforcement paths.

### SDK Capability Modules

| Module | Permission | Operations |
| --- | --- | --- |
| `lifecycle` | None | `ready()`, `onSuspend(cb)`, `onResume(cb)`, `onBeforeClose(cb)` |
| `window` | `window:manage` (mutating) | `setTitle`, `setBadge`, `requestAttention`, `close`, `getBounds` |
| `menus` | None (rate-limited) | `setMenus(sections)`, `onAction(handler)` |
| `storage` | `storage` | Partitioned per-app `get`, `set`, `remove`, `keys`, `clear`, `usage` |
| `fs` | `storage` (own `/apps/<id>/data`) or `fs:read` / `fs:write` (`/home`, `/tmp`) | `stat`, `exists`, `readdir`, `mkdir`, `readFile`, `readText`, `writeFile`, `delete`, `rename`, `copy` |
| `clipboard` | `clipboard:read` / `clipboard:write` | `readText()`, `writeText(text)` |
| `notifications` | `notifications` | `send({ title, body?, level?, priority?, groupKey?, action? })` |
| `theme` | None | `get()`, `onChange(cb)` (CSS custom properties live-injected without iframe reload) |
| `intents` | `intents:send` / `intents:receive` | `dispatch(action, payload?, targetAppId?)`, `onHandle(action, fn)`, `listHandlers(action)` |
| `net` | `network` + exact `networkAllowlist` | `fetch(url, init?)` — HTTPS only, `credentials: "omit"`, `redirect: "error"`, 25s timeout, 2 MB response cap, loopback/private/same-origin blocked |
| `worker` | None (rate-limited) | `run(payload, { timeoutMs })` for bundled `worker.js` execution |
| `dialogs` | None (rate-limited) | `alert`, `confirm`, `prompt` |
| `log` | None | Structured instance logs inspected by Process Monitor |

## System Services Enhancements in Platform 2.0

### Notification Service (`src/kernel/notifications/notification-service.ts`)
- Validates sender installation/enabled state (`setAppValidator`) and enforces per-app rate limiting (`1200ms`, bypassed only for built-in system apps).
- Supports `priority` (`"low" | "normal" | "high"`), `groupKey`, and structured `action` (`{ label?, appId, launchArgs? }`) for opening target applications directly.
- High-priority notifications can surface even when Do Not Disturb suppresses normal toasts.
- Exposes per-item `markRead(id)`, `dismissNotification(id)`, `dismissToast(id)`, `markAllRead()`, and `clearHistory()`.

### Background Activity Service (`src/kernel/activity/activity-service.ts`)
- Tracks browser-local background operations (`startTask`, `updateTask`, `completeTask`, `failTask`, `cancelTask`, `clearCompleted`).
- Supports `'running' | 'completed' | 'failed' | 'cancelled'` states and optional `onCancel` abort hooks invoked safely when a user cancels an active task.

### Assistant 2.0 Interoperability (`src/runtime/assistant/assistant-tools.ts`, `capability-registry.ts`)
- `list_installed_apps` returns live `state` (full 10-state lifecycle) and `updateAvailable` version alongside capabilities, commands, file associations, and permissions.
- `dispatch_app_intent` allows Assistant 2.0 to invoke registered inter-application intents through the canonical `InteropService` with full permission boundaries and truthful error reporting when no handler exists or permission is denied.
