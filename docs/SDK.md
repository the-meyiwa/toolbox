# Toolbox SDK Reference (`v1.0.0`)

Third-party Community and Private applications run inside an isolated null-origin sandbox (`sandbox="allow-scripts"`) and interact exclusively with the desktop environment through the frozen global `window.Toolbox` object (`ToolboxSDK`).

---

## Manifest Specification (`schemaVersion: 1`)

Every `.tbapp` package embeds an `AppManifest`:

```json
{
  "schemaVersion": 1,
  "id": "dev.acme.notes",
  "name": "Acme Notes",
  "shortName": "Notes",
  "version": "1.0.0",
  "description": "Concise workspace notes application.",
  "class": "community",
  "category": "productivity",
  "developer": { "id": "acme", "name": "Acme Studio" },
  "icon": { "kind": "builtin", "name": "text" },
  "runtime": { "mode": "sandbox-iframe", "entry": "index.html", "minSdkVersion": "1.0.0" },
  "window": { "defaultWidth": 640, "defaultHeight": 440, "minWidth": 320, "minHeight": 220 },
  "permissions": ["storage", "clipboard:write", "notifications"]
}
```

### Validation Rules

- `id`: `3–64` lowercase alphanumeric, `.`, `-`, or `_` characters.
- `version`: strict SemVer (`MAJOR.MINOR.PATCH`).
- `name` (`2–48` chars), `shortName` (`<=24` chars), `description` (`4–240` chars), `developer.name`, and SVG icons must contain no emojis.
- Custom SVG icons (`{ "kind": "svg", "svg": "<svg>...</svg>" }`) are sanitized to strip scripts, embedded frames, inline `on*` handlers, and `javascript:` URLs.
- Third-party/Private apps cannot specify `class: "system"`, `runtime.mode: "native"`, or `system:*` permissions.
- Total source bundle size (`html + css + js + workerJs`) is capped at **512 KB** (`524288` bytes).

---

## Permission Model

| Permission | Scope | Prompted for 3rd-party |
| :--- | :--- | :--- |
| `storage` | Isolated KV storage + `/apps/<appId>/data` VFS partition | Yes |
| `notifications` | Post notifications to desktop Notification Center | Yes |
| `window:manage` | Set title, badge, attention state, or close own window | Yes |
| `clipboard:read` | Read plain text from system clipboard | Yes |
| `clipboard:write` | Write plain text to system clipboard | Yes |
| `fs:read` | Read files under `/home` and `/tmp` | Yes |
| `fs:write` | Create, modify, rename, or delete files under `/home` and `/tmp` | Yes |
| `intents:send` | List and invoke intents handled by other apps | Yes |
| `intents:receive` | Register intent handlers via `Toolbox.intents.onHandle` | Yes |
| `network` | HTTPS-only credential-free `fetch` to exact origins in `networkAllowlist` | Yes |

*(Privileged permissions `system:processes`, `system:apps`, and `system:settings` are restricted exclusively to built-in System Applications.)*

---

## `Toolbox` API Namespaces

### `Toolbox.app`
Read-only metadata about the running instance:
- `id: string`, `name: string`, `version: string`, `instanceId: string`, `launchArgs?: Record<string, unknown>`

### `Toolbox.lifecycle`
- `ready(): void` — Signals initialization completion to the host runtime.
- `onSuspend(cb: () => void): () => void` — Called when suspended by user or System Monitor.
- `onResume(cb: () => void): () => void` — Called when resumed.
- `onBeforeClose(cb: () => void | Promise<void>): () => void` — Cleanup hook before closing.

### `Toolbox.window` *(requires `window:manage` for mutators)*
- `setTitle(title: string): Promise<void>`
- `setBadge(badge?: string): Promise<void>`
- `requestAttention(): Promise<void>`
- `close(): Promise<void>`
- `getBounds(): Promise<WindowBounds | null>` *(read-only, no permission required)*

### `Toolbox.storage` *(requires `storage`)*
Partitioned strictly per `appId` (quota: 500 keys / 5 MiB):
- `get<T>(key: string): Promise<T | null>`
- `set(key: string, value: unknown): Promise<void>`
- `remove(key: string): Promise<void>`
- `keys(): Promise<string[]>`
- `clear(): Promise<void>`
- `usage(): Promise<AppStorageUsage>`

### `Toolbox.fs` *(requires `fs:read` / `fs:write` or `storage` for `/apps/<appId>/data`)*
- `stat(path)`, `exists(path)`, `readdir(path)`, `readText(path)`, `readFile(path)`
- `mkdir(path, { recursive? })`, `writeFile(path, data, mimeType?)`, `rename(fromPath, toPath)`, `delete(path, { recursive? })`

### `Toolbox.clipboard`, `Toolbox.notifications`, `Toolbox.theme`
- `clipboard.readText()` (`clipboard:read`), `clipboard.writeText(text)` (`clipboard:write`)
- `notifications.send({ title, body?, level? })` (`notifications`)
- `theme.get(): 'light' | 'dark'`, `theme.onChange(cb)` (automatic CSS token synchronization for `--tb-surface`, `--tb-text`, `--tb-border`, `--tb-accent`, etc.)

### `Toolbox.intents` & `Toolbox.net` & `Toolbox.log`
- `intents.onHandle(action, handler)` (`intents:receive`), `intents.dispatch(action, payload?, targetAppId?)` (`intents:send`), `intents.listHandlers(action)` (`intents:send`)
- `net.fetch(url, init?)` (`network` + HTTPS origin present in `networkAllowlist`, 2 MB response limit, `credentials: 'omit'`)
- `log.info(message, detail?)`, `log.warn(...)`, `log.error(...)` — Forwarded safely to Developer Studio Debugging Console and System Monitor Logs.

---

## Starter Templates & Packaging

Four starter templates are bundled in Developer Studio (`SDK_TEMPLATES` in `src/sdk/templates.ts`):
1. `blank-starter` — Minimal theme-reactive window & notification starter.
2. `isolated-notes` — Persistent scratchpad using `Toolbox.storage` & `Toolbox.clipboard`.
3. `json-inspector` — JSON formatter implementing an `inspect-json` intent handler.
4. `vfs-viewer` — Read-only `/home` directory inspector demonstrating `Toolbox.fs`.

Packages export as `<appId>-<version>.tbapp` JSON files formatted under `toolbox.app.v1` with a SHA-256 `integrity` digest verifiable before install or upgrade.
