# Toolbox Application API (`toolbox/*`)

> **Status:** **Implemented & Contract-Verified** in `packages/lang-target-toolbox/signatures.ts` and `packages/lang-target-toolbox/runtime.ts`.
> **Security Invariants:** Never exposes `sdk.system`, never weakens `SANDBOX_CSP`, enforces symbol-level static permission inference (including aliased references), and preserves runtime `HostBridge` permission/rate-limit enforcement.

---

## 1. Verified Runtime Contract Map

Every `toolbox/*` module maps directly to `window.Toolbox` injected by `src/runtime/bridge/sandbox-bootstrap.ts` and handled by `src/runtime/bridge/host-bridge.ts`:

| Module | Functions & Types | Inferred Permission | Verified Host Contract Notes |
| --- | --- | --- | --- |
| `toolbox/app` | `id()`, `name()`, `version()`, `launch_args()`, `asset(name)` | None | Reads frozen `window.Toolbox.app` & `window.Toolbox.assets` |
| `toolbox/lifecycle` | `on_suspend(cb)`, `on_resume(cb)`, `on_before_close(cb)` | None | Returns `Subscription { dispose() }`; `ready()` invoked automatically on boot |
| `toolbox/window` | `set_title`, `set_badge`, `clear_badge`, `request_attention`, `close`, `get_bounds` | `window:manage` (except `get_bounds`) | Clamped by host `WindowManager` |
| `toolbox/menus` | `MenuSection`, `MenuItem`, `set_menus(sections)`, `on_action(cb)` | None | Max 8 sections × 24 items; `on_action` returns `Subscription` |
| `toolbox/storage` | `get`, `set`, `remove`, `keys`, `clear`, `usage() -> Result<StorageUsage, Error>` | `storage` | Per-app isolated storage; `StorageUsage` maps `{ appId, keyCount, bytesUsed, maxKeys, maxBytes }` |
| `toolbox/fs` | `stat`, `exists`, `read_text`, `read_file`, `readdir` / `write_text`, `write_file`, `mkdir`, `rename`, `delete_entry` | `fs:read` / `fs:write` | Scoped VFS; app's own `/apps/<id>/data` permitted under `storage` at host level |
| `toolbox/clipboard` | `read_text()` / `write_text(text)` | `clipboard:read` / `clipboard:write` | Maps to `window.Toolbox.clipboard.readText/writeText` |
| `toolbox/notifications` | `send(title, body?, level?) -> Result<Bool, Error>` | `notifications` | Returns `Ok(false)` when host 1200ms per-app cooldown suppresses delivery |
| `toolbox/theme` | `Theme { Light, Dark }`, `current()`, `on_change(cb)` | None | Maps to `window.Toolbox.theme.get()` & disposable `onChange` |
| `toolbox/intents` | `dispatch`, `list_handlers` / `on_handle` | `intents:send` / `intents:receive` | `on_handle` registers dynamically and returns `Subscription { dispose() }` |
| `toolbox/net` | `HttpResponse`, `get`, `get_json`, `post`, `post_json`, `request` | `network` | Requires HTTPS `allow_origins` (`E401`/`E402`/`E408`); maps host `{ status, ok, headers, text }`, 25s timeout, 2 MiB limit, no redirects |
| `toolbox/dialogs` | `alert`, `confirm`, `prompt` | None | Host dialog bridge |
| `toolbox/log` | `info`, `warn`, `error` | None | Forwards to `HostBridge.logsStore` (`tb:app-log`) |

---

## 2. Permission Inference & Static Guardrails

1. **Symbol-Level Provenance**: Referencing or calling any permission-gated `toolbox/*` function (even via local aliases like `let save = storage.set; await save("k", 1)`) records its permission in `AppManifest.permissions`.
2. **`deny_permissions` (`E409`)**: Projects can explicitly forbid permissions (e.g. `deny_permissions: ["network", "fs:write"]`) and fail compilation if any module transitively uses them.
3. **System Guard (`E403`, `E404`)**: Third-party Loom packages cannot request `system:*` permissions or use reserved `com.toolbox.*` IDs.
4. **Network Allowlist (`E401`, `E402`, `E408`)**: Any use of `toolbox/net` requires exact HTTPS origins in `allow_origins`; literal URLs targeting unlisted origins are rejected at compile time and enforced again at runtime by `HostBridge`.
