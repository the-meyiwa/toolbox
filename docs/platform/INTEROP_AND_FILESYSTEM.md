# Inter-Application Communication & Virtual Filesystem

## Virtual Filesystem (`src/kernel/vfs/`)

Toolbox provides a single authoritative Virtual Filesystem (`VfsService`) backed by IndexedDB (`IndexedDbVfsDriver`) in browsers and `MemoryVfsDriver` in isolated tests:

- **Standard Directories**: `/`, `/home`, `/home/Desktop`, `/home/Documents`, `/home/Downloads`, `/home/Projects`, `/home/.Trash`, `/apps`, `/tmp`.
- **Operations**: `stat`, `exists`, `readdir`, `mkdir`, `readFile`, `readText`, `writeFile`, `delete`, `rename`, `copy`, plus Trash lifecycle (`moveToTrash`, `listTrash`, `restoreFromTrash`, `emptyTrash`) and workspace snapshot export/import.
- **Multi-Tab Coherence**: Emits `BroadcastChannel('toolbox_vfs_v2')` updates and `vfs:change` kernel bus events so open tabs and apps stay synchronized.
- **Scoped Access (`ScopedVfs`)**:
  - Path traversal segments (`.`, `..`) are rejected by `normalizePath()`.
  - Every application can access only its own `/apps/<safeAppId>/data` partition (with `storage`) and `/home` or `/tmp` (with `fs:read` / `fs:write`).
  - Cross-app partitions (`/apps/<otherAppId>`) are never accessible to non-system applications, even if `fs:read` and `fs:write` are granted.
  - `ScopedVfs.copy(fromPath, toPath)` requires read permission on `fromPath` and write permission on `toPath`.

## File Associations (`src/runtime/interop.ts`)

- Applications declare `fileAssociations` with `extensions`, optional `mimeTypes` (exact or wildcard `type/*`), and `role` (`"editor"` or `"viewer"`).
- `InteropService.getAppsForFile(filePath, mimeType?)` matches by extension and/or MIME type, prioritizes editors over viewers, and promotes user-configured extension defaults (`setDefaultAppForExtension`).
- `AppRuntime.openFile(filePath, preferredAppId?)` reads VFS `stat` metadata (routing directories to File Manager and passing `stat.mimeType` for MIME-based routing), validates that `preferredAppId` is installed and enabled before launching, and falls back cleanly when a preferred app is unavailable.
- Uninstalling an application automatically prunes its extension and intent overrides (`pruneAppOverrides`) while preserving all user documents in `/home/*`.

## Inter-Application Intents (`src/runtime/interop.ts`)

- **Capability Checks**:
  - Senders must hold `intents:send` permission.
  - Receivers must declare `intents:receive` permission and be enabled in `AppRegistry`.
- **Default Intent Preferences**:
  - `getDefaultAppForIntent(action)`, `setDefaultAppForIntent(action, appId)`, and `clearDefaultAppForIntent(action)` persist user handler preferences (`toolbox.v2.intent_defaults`) and prune them on uninstall.
- **Shared Contract Validation**:
  - `validateIntentPayload()` validates action length (`1..80`), blocks unsafe URL schemes (`javascript:`, `vbscript:`, `data:text/html`) on `open-url`, and requires a non-empty file path on `open-file`.
  - `HostBridge` enforces a `256 KiB` JSON payload cap on `intents.dispatch`.
- **Bounded Execution & Cold Launch**:
  - If no live instance handles the intent, `InteropService.dispatch()` launches the preferred or top registered handler automatically and waits briefly for registration.
  - Every dispatch (both native and sandboxed) is guarded by a bounded timeout (`30s` default, configurable for deterministic testing) so stalled handlers never hang callers indefinitely.
