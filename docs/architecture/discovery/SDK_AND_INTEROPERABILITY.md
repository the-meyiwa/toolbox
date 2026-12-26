# Application SDK, HostBridge & Interoperability

## 1. Two Delivery Surfaces for One Contract (`IMPLEMENTED`)

Applications interact with Toolbox through `ToolboxSDK` (`SDK_VERSION = '1.0.0'`, `src/sdk/types.ts:21, 95-164`):
1. **Sandboxed Apps (`window.Toolbox`)**: Injected as a non-writable, non-configurable frozen object (`Object.defineProperty(window, 'Toolbox', { value: sdk, writable: false, configurable: false })`) inside `buildSandboxSrcdoc()` (`src/runtime/bridge/sandbox-bootstrap.ts:208-296`). Every call is serialized over a dedicated `MessageChannel` (`tb:rpc-req` / `tb:rpc-res`) to `HostBridge.dispatchRpc()`.
2. **Native System Apps & Built-in Store Tools (`props.sdk`)**: Created via `instance.bridge.createDirectSdk()` (`src/runtime/hosts/native-host.tsx:68`), which calls the same `HostBridge` permission/rate-limit checks directly and optionally attaches `sdk.system?: SystemCapabilityAccess`.

```mermaid
sequenceDiagram
  participant App as Sandboxed App (window.Toolbox)
  participant Port as MessageChannel Port
  participant Frame as SandboxFrame (iframe-host.tsx)
  participant Bridge as HostBridge
  participant Perms as PermissionService
  participant Kernel as ToolboxKernel

  Frame->>App: postMessage({ type: 'toolbox:handshake', nonce }, '*', [port2])
  App->>App: Verify nonce, attach port2, flush outboundQueue
  App->>Port: { kind: 'tb:rpc-req', id: 1, method: 'fs.readText', params: { path } }
  Port->>Frame: port1.onmessage
  Frame->>Bridge: dispatchRpc('fs.readText', params)
  Bridge->>Bridge: assertActive() + assertRateLimit(60/sec)
  Bridge->>Perms: ensure(manifest, 'fs:read')
  Perms-->>Bridge: granted (or prompts user via PermissionDialog)
  Bridge->>Kernel: vfs.createScopedVfs(...).readText(path)
  Kernel-->>Bridge: file contents
  Bridge-->>Frame: result
  Frame->>Port: { kind: 'tb:rpc-res', id: 1, ok: true, result }
  Port-->>App: Resolve Promise
```

---

## 2. Public `ToolboxSDK` API Surface (`IMPLEMENTED`)

Verified against `src/sdk/types.ts:95-164`, `src/runtime/bridge/sandbox-bootstrap.ts:208-290`, and `src/runtime/bridge/host-bridge.ts:204-540`:

| Namespace | Methods / Properties | Required Permission | Status & Notes |
| --- | --- | --- | --- |
| `sdkVersion` | `'1.0.0'` | None | Public, frozen |
| `app` | `{ id, name, version, instanceId, launchArgs }` | None | Public, frozen |
| `lifecycle` | `ready()`, `onSuspend(cb)`, `onResume(cb)`, `onBeforeClose(cb)` | None | Public; `beforeClose` has a 1200ms ack timeout (`lifecycle.ts:713`) |
| `window` | `setTitle()`, `setBadge()`, `requestAttention()`, `close()`, `getBounds()` | `window:manage` (except `getBounds`) | Public |
| `menus` | `setMenus(sections)`, `onAction(cb)` | None (rate-limited, max 8 sections × 24 items) | Public; populates Desktop TopBar |
| `storage` | `get`, `set`, `remove`, `keys`, `clear`, `usage` | `storage` | Public; partitioned per `appId` (5 MiB / 500 keys) |
| `fs` | `stat`, `exists`, `readdir`, `mkdir`, `readText`, `readFile`, `writeFile`, `delete`, `rename` | `storage` (for `/apps/<safeId>/data/*`) or `fs:read` / `fs:write` (for `/home/*`, `/tmp/*`) | Public; binary transferred as `number[]` over RPC, returned as `Uint8Array` |
| `clipboard` | `readText()`, `writeText(text)` | `clipboard:read` / `clipboard:write` | Public |
| `notifications` | `send({ title, body, level })` | `notifications` | Public; rate-limited (1200ms per app) + blocked if app uninstalled |
| `theme` | `get(): 'light' \| 'dark'`, `onChange(cb)` | None | Public; live CSS variable injection (`--tb-*`) without iframe reload |
| `intents` | `dispatch(action, payload, targetAppId?)`, `onHandle(action, fn)`, `listHandlers(action)` | `intents:send` / `intents:receive` | Public; 30s timeout on cross-sandbox intent calls (`iframe-host.tsx:210`) |
| `net` | `fetch(url, init)` | `network` + exact HTTPS origin in `manifest.networkAllowlist` | Public; `credentials: 'omit'`, `redirect: 'error'`, 25s timeout, 2 MiB max response |
| `worker` | `run<T>(payload, { timeoutMs })` | None (requires `source.workerJs`) | Public; ephemeral null-origin iframe, max 20s timeout via RPC |
| `dialogs` | `alert`, `confirm`, `prompt` | None (rate-limited) | Public; currently delegates to native `window.alert/confirm/prompt` (`host-bridge.ts:431-457`) |
| `assets` | `Readonly<Record<string, string>>` | None | Public; inline map of `source.files` |
| `log` | `info`, `warn`, `error` | None | Public; also intercepts `console.log/warn/error` in sandbox |

### API Classification
* **Public & Supported (`IMPLEMENTED`)**: All 16 namespaces above on `window.Toolbox` / `ToolboxSDK`.
* **Internal System-Only (`IMPLEMENTED`, NOT exposed to sandboxed apps)**: `sdk.system` (`SystemCapabilityAccess`, `src/sdk/types.ts:50-93`) exposing `vfsRoot`, `settings`, `workspaces`, `windows`, `auth`, `entitlements`, `registry`, `interop`, `permissions`, `marketplace`, `plugins`, `execution`, `processes`. Strictly `undefined` for third-party sandboxed apps (`lifecycle.ts:303`).
* **Legacy Compatibility Interfaces (`IMPLEMENTED`)**: `src/runtime/legacy-bridge/{auth-bridge,fs-bridge,settings-bridge,shell-bridge,assistant-bridge}.ts` mirror `localStorage` keys (`toolbox_supabase_session`, `toolbox_theme`), DOM CustomEvents (`toolbox:authchange`, `toolbox:navigate`), and legacy hash routes (`#files`, `#settings`, etc.) for the ~180+ bridged legacy tools.

---

## 3. Inter-Application Communication & File Associations (`IMPLEMENTED`)

* **Intent Bus (`InteropService`, `src/runtime/interop.ts`)**:
  * Apps declare static handlers in `manifest.intents.handles` or register dynamically via `sdk.intents.onHandle()`.
  * `interop.dispatch(action, payload, targetAppId?)` checks live handlers first; if none is active, it looks up installed/enabled manifests declaring `action`, auto-launches the target app via `AppRuntime.launchApp()`, polls up to 15×25ms for handler registration, and forwards the payload.
* **File Associations & User Overrides (`InteropService.getAppsForFile`, `src/runtime/interop.ts:59-108`)**:
  * Priority ranking: user-persisted default override (`+10`, stored in `toolbox.v2.file_association_defaults`) > `role: 'editor'` (`+2`) > `role: 'viewer'` (`+1`), sorted alphabetically on tie.
  * `setDefaultAppForExtension(ext, appId)` verifies the app is installed, enabled, and actually supports `ext` (or `*`).
  * `AppRuntime.openFile(filePath, preferredAppId?)` (`lifecycle.ts:635-651`) opens directories in `com.toolbox.files` and files in the preferred or highest-priority matching app, falling back to `com.toolbox.text`.
