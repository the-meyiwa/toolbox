# Storage, Filesystem & Data Architecture

## 1. Persistence Inventory (`IMPLEMENTED`)

Toolbox uses a hybrid multi-tier storage model combining **3 browser IndexedDB databases**, **versioned `localStorage` keys**, **Cloudflare R2** object storage, and **Supabase PostgreSQL**:

| Storage Tier | Identifier / Database | Owner Service | Data Stored | Offline? | Failure Fallback |
| --- | --- | --- | --- | --- | --- |
| **IndexedDB** | `toolbox_vfs_v2` | `VfsService` (`src/kernel/vfs/idb-driver.ts`) | Local virtual filesystem (`/home`, `/apps`, `/tmp`, `/home/.Trash`, 128 MiB quota) | Yes | Falls back to `MemoryVfsDriver` (`isDurable() === false`) |
| **IndexedDB** | `toolbox_app_kv_v2` (store: `kv`, index: `by_app`) | `IsolatedStorageService` (`src/kernel/storage/isolated-storage.ts`) | Per-app JSON key-value partitions (`appId::key`, max 500 keys / 5 MiB per app) | Yes | Falls back to in-memory `Map` |
| **IndexedDB** | `toolbox_apps_v2` (store: `installed_apps`) | `AppRegistry` (`src/runtime/app-registry.ts`) | Installed third-party/community `InstalledAppRecord` (manifest, source bundle, up to 10 version snapshots) | Yes | Falls back to in-memory `Map` |
| **localStorage** | `toolbox.v2.settings`, `toolbox.v2.theme` | `SettingsService` | Theme, accent, typography, density, motion, wallpaper, dock, widgets, desktop prefs | Yes | Defaults applied via sanitizer |
| **localStorage** | `toolbox.v2.permissions` | `PermissionService` | Per-app permission decisions (`granted` / `denied`) | Yes | Re-prompts on missing |
| **localStorage** | `toolbox.v2.auth_session` + legacy `toolbox_supabase_session` | `AuthService` | Supabase access/refresh tokens and user metadata | Cached | Guest mode |
| **localStorage** | `toolbox.v2.window_session` | `AppRuntime` | Open window bounds, state, workspace, and safe `launchArgs` | Yes | Clean desktop |
| **localStorage** | `toolbox.v2.notifications`, `toolbox.v2.marketplace`, `toolbox.v2.app_activity_log`, `toolbox.v2.file_association_defaults`, `toolbox.v2.folder_icons`, `toolbox.v2.file_tags` | Respective services | Notification history (max 50), local Store listings, activity log (max 100), file defaults, custom folder icons, file tags | Yes | Empty defaults |
| **Cloudflare R2** | Binding `FILES` (`toolbox-files`) | `worker/storage.js` | User `/Online` cloud file blobs, research artifacts, study files | No | HTTP 503 / offline mode |
| **Supabase PostgreSQL** | `supabase/*.sql` (30+ schemas) | `legacy-toolbox` + `server*.js` | Cloud file metadata (`files.sql`), Linux environments (`linux-environments.sql`), subscriptions, assistant credits/quotas/conversations, study curriculum, messaging | No | Local VFS / guest mode |

```mermaid
flowchart LR
  subgraph BrowserStorage["Browser-Local Storage (Offline-Capable)"]
    VFS["IndexedDB: toolbox_vfs_v2 (128 MiB VFS)"]
    KV["IndexedDB: toolbox_app_kv_v2 (5 MiB/app KV)"]
    RegDB["IndexedDB: toolbox_apps_v2 (Installed Apps)"]
    LS["localStorage (toolbox.v2.* prefs, perms, icons, session)"]
  end

  subgraph CloudStorage["Authenticated Cloud Storage"]
    R2["Cloudflare R2 (Binary Objects via /api/storage/objects/*)"]
    PG["Supabase PostgreSQL (Metadata, Quotas, Environments, Billing)"]
  end

  Apps["Sandboxed & Native Apps"] -->|"sdk.fs (ScopedVfs)"| VFS
  Apps -->|"sdk.storage"| KV
  Runtime["AppRuntime"] --> RegDB
  Kernel["ToolboxKernel"] --> LS
  FilesApp["File Manager (/Online)"] --> R2
  FilesApp --> PG
```

---

## 2. Virtual Filesystem (`VfsService`) & File Manager (`IMPLEMENTED`)

* **Simulated Browser VFS**: Toolbox does **not** use the Origin Private File System (OPFS) or File System Access API for `/home`; it implements a complete virtual filesystem (`VfsService`, `src/kernel/vfs/vfs-service.ts`) backed by IndexedDB with:
  * Serialized write queue (`enqueue`) preventing concurrent write races.
  * Cross-tab synchronization via `BroadcastChannel('toolbox_vfs_v2')` (`vfs-service.ts:65-76`).
  * Soft-delete Trash (`/home/.Trash` with `.metadata.json` storing original paths for `restoreFromTrash`).
  * **Scoped Access (`createScopedVfs`)**: Enforces path boundaries per app—`/apps/<safeId>/data/*` is accessible under the `storage` permission, while `/home/*` and `/tmp/*` require `fs:read` / `fs:write`. Apps cannot read another app's `/apps/<otherId>` directory.
* **Three Filesystem Roots in File Manager** (`src/apps/file-manager/FileManagerApp.tsx`):
  1. **Offline (`/home/...`)**: Local `VfsService` (IndexedDB).
  2. **Online (`/Online/...`)**: Authenticated cloud storage (`legacy-toolbox/js/lib/filesystem.js` → Cloudflare R2 + Supabase metadata).
  3. **Linux (`linux:/...`)**: Remote Daytona sandbox files via `ExecutionService.linux` (`/api/environments/*`).
* **Unified Folder Iconography (`src/design-system/folder-icons.ts`, `FileTypeIcon.tsx`)**:
  * Shared across File Manager (split, grid, list, columns, preview, info), DesktopSurface, AppLauncher, and Developer Studio Projects dialog.
  * Custom folder icons (colour variant, built-in glyph, or validated ≤128 KB emblem image) are stored purely as path-keyed metadata in `toolbox.v2.folder_icons` and never modify VFS directory contents.

---

## 3. Data Lifecycle & Cleanup Gaps (`IMPLEMENTED` / `PARTIALLY IMPLEMENTED`)

* **On Uninstall (`AppRuntime.uninstallApp`)**: Revokes permissions, prunes file-association overrides, clears `IsolatedStorageService` partition, deletes `/apps/<safeId>`, removes `AppRegistry` record, and prunes `recentAppIdsStore`.
* **Cleanup Gaps**:
  * User-created files under `/home/*` are intentionally preserved.
  * If a custom folder icon is set for `/home/Projects/my-app` and that folder is later renamed or deleted, the orphaned metadata entry in `toolbox.v2.folder_icons` is not automatically garbage-collected (minor `localStorage` footprint).
  * `toolbox.v2.marketplace` retains locally published listings even if the app is uninstalled (intentional, as publishing and installing are separate).
