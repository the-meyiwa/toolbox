# Application Lifecycle & Packaging

## Application States

`AppRuntime.getAppState(appId)` (`src/runtime/lifecycle.ts`) distinguishes installation state, execution state, transient mutations, and availability:

| State | Meaning |
| --- | --- |
| `available` | Listed in the Toolbox Store catalog, not currently installed. |
| `installed` | Installed and enabled in `AppRegistry`, no active running instances. |
| `launching` | Instance creation in progress. |
| `running` | At least one active running `AppInstance`. |
| `suspended` | Active instance(s) are suspended; SDK RPCs are blocked with `INSTANCE_INACTIVE`. |
| `crashed` | Active instance encountered a fatal error and awaits restart or closure. |
| `updating` | Serialized install, update, or rollback transaction in progress. |
| `uninstalling` | Serialized uninstall & data cleanup transaction in progress. |
| `disabled` | Installed in `AppRegistry` with `enabled: false`; cannot launch or receive intents/notifications. |
| `unavailable` | Not installed/listed, incompatible `minSdkVersion`, or missing required entitlement (e.g., `dev.studio.local`). |

## Serialized Lifecycle Operations

`AppRuntime` serializes mutating operations per `appId` via `withAppLock(appId, fn)`:

- **Install (`installPackage`)**: Validates manifest schema, `minSdkVersion` compatibility against `PLATFORM_SDK_VERSION` (`1.0.0`), restricted network origins, source bundle size (`<= 1 MiB`), and declared `dependencies` before persisting to IndexedDB and updating the in-memory store.
- **Update (`updatePackage`)**: Re-validates manifest, source, and dependencies; records a version snapshot (up to 10 snapshots); persists atomically; prunes permission grants removed in the updated manifest; closes active instances cleanly; preserves user data in `/apps/<appId>/data` and `isolatedStorage`. Failed validation or persistence leaves the installed version untouched.
- **Rollback (`rollbackPackage`)**: Restores a previous version snapshot from `versionHistory` and closes running instances.
- **Uninstall (`uninstallApp`)**: Closes running instances, revokes all permissions, prunes extension and intent default overrides, clears `isolatedStorage` and `/apps/<appId>`, removes the registry entry, and preserves all user files in `/home/*`.

## SemVer Compatibility & Update Detection

`src/runtime/manifest.ts` exports `compareSemver(a, b)` and `isSdkCompatible(minSdkVersion, currentSdkVersion)`:

- `validateAppManifest()` rejects manifests whose `runtime.minSdkVersion` is malformed or higher than `PLATFORM_SDK_VERSION` (`1.0.0`).
- `AppRegistry.getAvailableUpdates(listings)` and `AppRuntime.getAvailableUpdates()` compare installed app versions against Store catalog listings using strict SemVer ordering.
- `AppRegistry.checkDependencies(manifest)` verifies required dependency presence, enabled state, and SemVer range satisfaction (`*`, `latest`, `>=x.y.z`, `^x.y.z`, `~x.y.z`, or exact minimum). `AppRegistry.getDependents(appId)` reports installed apps depending on a given app.

## Window Synchronization & Session Recovery

- **Window-to-Instance Consistency**: `AppRuntime` subscribes to `kernel.bus.on('window:closed', ...)` so closing a window directly via `WindowManager` tears down its `AppInstance`, `HostBridge`, intent handlers, menus, and `ProcessMonitor` entry without leaving orphan processes.
- **Session Recovery (`boot({ restoreSession: true })`)**: Restores persisted windows across reloads while validating each entry individually inside `try/catch`, skipping uninstalled, disabled, SDK-incompatible, or entitlement-revoked applications (such as `com.toolbox.studio` after losing `dev.studio.local`) without aborting restoration of valid windows.

## Package Format (`toolbox.app.v1`)

`src/runtime/packaging.ts` defines `.tbapp` packages:

- JSON envelope with `format: "toolbox.app.v1"`, `exportedAt`, `integrity` (SHA-256 hex digest of canonical `{ manifest, source }`), `manifest`, and `source`.
- Enforces `MAX_PACKAGE_BYTES = 2 MiB` and rejects empty, malformed, oversized, or tampered packages without partial registration.
- Integrity verification confirms tamper resistance; publisher authenticity is tracked separately via verified developer accounts and Loom Ed25519 signing keys where configured.
