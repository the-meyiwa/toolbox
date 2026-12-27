# Toolbox Platform Invariants

**Status:** Phase 1 Verified (System Integrity Complete)  
**Scope:** Browser-native Toolbox Kernel (`src/kernel/`), Application Runtime (`src/runtime/`), Desktop Shell (`src/shell/`), and System Applications (`src/apps/`).  
**Verification Standard:** Critical invariants are marked **Verified (E2E)** only when backed by end-to-end multi-subsystem lifecycle evidence in `tests/integration/system-integrity-lifecycle.test.tsx`, `tests/integration/platform-2-ecosystem.test.tsx`, `tests/integration/tools-manager-reliability.test.tsx`, and/or live browser verification against the built Desktop Mode bundle.

---

## 1. Application Registry & Installation (`INV-REG`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-REG-01` | Every installed application has exactly one validated entry in `AppRegistry`, and every UI surface (Launcher, Dock, Desktop, Tools Manager, Assistant, Interop) derives availability from `AppRegistry.store`. | `src/runtime/app-registry.ts`, `src/runtime/system-manifests.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx`, live browser verification |
| `INV-REG-02` | An uninstalled or disabled application must not be launchable, must not appear as an enabled capability/command, and must not handle new intents, file opens, or notifications. | `src/runtime/lifecycle.ts`, `src/runtime/interop.ts`, `src/kernel/notifications/notification-service.ts` | **Verified (E2E)** — `system-integrity-lifecycle.test.tsx` (repaired `NotificationService` parity) |
| `INV-REG-03` | Third-party (`community` / `private`) packages can never claim `class: 'system'`, `runtime.mode: 'native'`, or `SYSTEM_ONLY_PERMISSIONS`, whether installed via Store, `.tbapp` import, IndexedDB boot, or workspace snapshot import. | `src/runtime/manifest.ts`, `src/runtime/app-registry.ts`, `src/runtime/snapshot.ts` | **Verified (E2E)** — `system-integrity-lifecycle.test.tsx` (snapshot escalation test), `tools-manager-reliability.test.tsx` |
| `INV-REG-04` | Failed or interrupted install, update, rollback, or uninstall operations must leave the registry in a consistent state with no partial registration and no silent data loss for existing installed versions. | `src/runtime/lifecycle.ts`, `src/runtime/app-registry.ts`, `src/runtime/packaging.ts` | **Verified (E2E)** — repaired `uninstallApp` ordering to validate & remove registry entry before wiping storage/permissions |
| `INV-REG-05` | Mutating operations for the same `appId` (`install`, `update`, `rollback`, `disable`, `enable`, `uninstall`, and concurrent `launch`) must be serialized so transient states cannot race. | `src/runtime/lifecycle.ts` | **Verified (E2E)** — repaired `disableApp`/`enableApp` with `withAppLock` and guarded `launchApp` against `transientStates` |
| `INV-REG-06` | Application dependency constraints (`manifest.dependencies`) must be respected on install, update, and uninstall. Uninstalling a depended-on app blocks by default with dependent listing, supports explicit `{ force: true }` override with impact disclosure, and never silently cascade-uninstalls dependents. | `src/runtime/app-registry.ts`, `src/runtime/lifecycle.ts`, `src/apps/app-manager/AppManagerApp.tsx` | **Verified (E2E)** — Policy #1 implemented in `lifecycle.ts` (`DependentAppsError`, `getUninstallImpact`) and `AppManagerApp.tsx` confirmation UI |
| `INV-REG-07` | System applications (`class: 'system'`) cannot be uninstalled or overwritten by third-party packages. | `src/runtime/app-registry.ts`, `src/runtime/lifecycle.ts` | **Verified (E2E)** — `system-integrity-lifecycle.test.tsx` |

---

## 2. Application Lifecycle & Recovery (`INV-LIFE`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-LIFE-01` | Every active `AppInstance` has a 1:1 correspondence with a `WindowManager` window and a `ProcessMonitor` entry; closing either side tears down the other cleanly with zero orphan processes, listeners, workers, or menus. | `src/runtime/lifecycle.ts`, `src/kernel/window-manager/window-manager.ts`, `src/kernel/process-monitor/process-monitor.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx`, 20-cycle stress probe in `system-integrity-lifecycle.test.tsx` |
| `INV-LIFE-02` | `launchApp()` must enforce enabled state, SDK compatibility (`isSdkCompatible`), required entitlements (`dev.studio.local`), and non-mutating lifecycle state (`updating` / `uninstalling`). | `src/runtime/lifecycle.ts` | **Verified (E2E)** — repaired `launchApp()` guards in `lifecycle.ts` |
| `INV-LIFE-03` | Closing an instance must be bounded in time; a hanging `beforeClose` hook (native or sandboxed) must never permanently wedge window closure, uninstall, or logout. | `src/runtime/lifecycle.ts`, `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — bounded `HostBridge.runBeforeClose(timeoutMs = 1200)` with per-listener timeout |
| `INV-LIFE-04` | While an instance is `suspended`, `crashed`, or `closing`, all SDK RPC calls must fail with `INSTANCE_INACTIVE`. | `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario J |
| `INV-LIFE-05` | An uncaught runtime error inside a native or sandboxed application must transition only that instance to `crashed` with a clear user-facing recovery path (`Restart` / `Close`) and must never compromise the Desktop Shell or sibling windows. | `src/runtime/hosts/native-host.tsx`, `src/runtime/hosts/iframe-host.tsx`, `src/runtime/hosts/AppWindowHost.tsx` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario A & E |
| `INV-LIFE-06` | Uninstalling an application must terminate all running instances, remove its private `/apps/<id>` VFS partition and `isolatedStorage` keys, revoke all permissions, cancel running tasks, clean active toasts, prune default associations/overrides, and preserve all user files under `/home/*`. | `src/runtime/lifecycle.ts`, `src/runtime/interop.ts`, `src/runtime/permissions.ts` | **Verified (E2E)** — full lifecycle proof in `system-integrity-lifecycle.test.tsx` + live browser verification |

---

## 3. Window & Workspace Persistence (`INV-WIN`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-WIN-01` | Open windows, display states (`normal`, `minimized`, `maximized`, `fullscreen`), workspace assignments, bounds, and z-order must survive page refresh and session restart without losing valid windows, even when refreshing within `<100ms` of a move/open. | `src/runtime/lifecycle.ts`, `src/kernel/window-manager/window-manager.ts` | **Verified (E2E)** — added `flushWindowSession()` + `pagehide`/`beforeunload` listeners; verified in `system-integrity-lifecycle.test.tsx` & live browser reload (3/3 windows restored) |
| `INV-WIN-02` | Restoring a persisted session must validate every window individually; uninstalled, disabled, incompatible, entitlement-revoked, or corrupted entries must be skipped cleanly without aborting restoration of valid windows. | `src/runtime/lifecycle.ts` (`boot`) | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario I + corrupted `localStorage` boot test in `system-integrity-lifecycle.test.tsx` |
| `INV-WIN-03` | Every window must belong to an existing workspace; deleting a workspace must always migrate its windows to a valid remaining workspace and never strand hidden/unreachable windows. | `src/kernel/workspace-manager/workspace-manager.ts`, `src/kernel/kernel.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario E |
| `INV-WIN-04` | Window geometry must remain clamped within the visible work area across viewport resizes, dock position/size changes (`bottom`, `left`, `right`, `autoHide`), and multi-window restoration. | `src/kernel/window-manager/window-manager.ts` | **Verified (E2E)** — repaired left-dock `setViewport()` clamping (`area.minX + area.maxWidth - w`) |
| `INV-WIN-05` | Persisted window dimension preferences (`toolbox.v2.window_prefs`) must stay synchronized with storage resets and snapshot imports without stale in-memory module caches. | `src/kernel/window-manager/window-manager.ts`, `src/runtime/snapshot.ts` | **Verified (E2E)** — added `resetWindowPrefsCache()` + raw-value cache invalidation |

---

## 4. Filesystem & Data Isolation (`INV-FS`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-FS-01` | All filesystem paths must be normalized before access; traversal segments (`.`, `..`) and malformed paths must be rejected uniformly across `VfsService`, `ScopedVfs`, `HostBridge`, and `importWorkspaceSnapshot`. | `src/kernel/vfs/path.ts`, `src/kernel/vfs/vfs-service.ts`, `src/runtime/bridge/host-bridge.ts`, `src/runtime/snapshot.ts` | **Verified (E2E)** — repaired `importWorkspaceSnapshot` to normalize & validate every node path |
| `INV-FS-02` | Non-system applications must never read, write, list, or delete another application's `/apps/<other>` VFS directory or `isolatedStorage` partition, even when granted `fs:read` and `fs:write`. | `src/kernel/vfs/vfs-service.ts`, `src/kernel/storage/isolated-storage.ts`, `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario J + `system-integrity-lifecycle.test.tsx` |
| `INV-FS-03` | VFS and `isolatedStorage` writes must enforce per-partition and global quotas cleanly without corrupting existing nodes when a quota is exceeded. | `src/kernel/vfs/vfs-service.ts`, `src/kernel/storage/isolated-storage.ts` | **Verified (Unit + Integration)** — `tests/unit/vfs.test.ts`, `tests/unit/isolated-storage.test.ts` |
| `INV-FS-04` | Users can export and restore their workspace data (`toolbox.snapshot.v1`) cleanly; restoring a snapshot must leave running windows, registry state, VFS, KV, permissions, and settings mutually consistent. | `src/runtime/snapshot.ts` | **Verified (E2E)** — repaired `importWorkspaceSnapshot` to close open windows, reset session/prefs caches, and filter permissions to installed apps |

---

## 5. Permission Enforcement & Sandbox Boundaries (`INV-PERM`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-PERM-01` | Every privileged SDK capability (`fs:read`, `fs:write`, `clipboard:*`, `network`, `notifications`, `intents:*`, `storage`, `window:manage`) must enforce both manifest declaration AND live user grant on every invocation. | `src/runtime/permissions.ts`, `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx`, `system-integrity-lifecycle.test.tsx`, live browser permission prompt verification |
| `INV-PERM-02` | Revoking a permission must take effect immediately on the very next SDK call without requiring an application restart. | `src/runtime/permissions.ts`, `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` |
| `INV-PERM-03` | Pending permission prompts (`PermissionDialog` / `promptQueue`) for an application that is closed, disabled, or uninstalled must be cancelled/dismissed cleanly without persisting a `'denied'` grant and must never remain as orphan prompts. | `src/runtime/permissions.ts`, `src/runtime/lifecycle.ts` | **Verified (E2E)** — added `cancelPendingForApp(appId)` wired into `closeInstance`, `disableApp`, and `uninstallApp` |
| `INV-PERM-04` | Sandboxed applications execute strictly in `<iframe sandbox="allow-scripts">` (never `allow-same-origin` or `allow-top-navigation`) with strict CSP, one-time `MessageChannel` nonce binding, validated RPC frames, rate limiting (`60/sec`), and SSRF/same-origin network guards. | `src/runtime/hosts/iframe-host.tsx`, `src/runtime/bridge/sandbox-bootstrap.ts`, `src/runtime/bridge/host-bridge.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario J, `app-runtime-lifecycle.test.tsx` |
| `INV-PERM-05` | Revoking an account entitlement (e.g., `dev.studio.local` or `dev.publish`) must immediately close restricted instances and block restricted actions. | `src/runtime/lifecycle.ts`, `src/kernel/entitlements/entitlement-service.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario G |

---

## 6. Background Tasks & Activity (`INV-TASK`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-TASK-01` | Every long-running platform or application task must follow a deterministic lifecycle (`running` → `completed` \| `failed` \| `cancelled`) with observable timestamps and terminal cleanup of cancel handlers. | `src/kernel/activity/activity-service.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario I + `system-integrity-lifecycle.test.tsx` |
| `INV-TASK-02` | Cancelling a cancellable task must invoke its registered `onCancel` hook, transition it to `cancelled`, and prevent subsequent stale `updateTask` / `completeTask` / `failTask` calls from reverting its terminal state. | `src/kernel/activity/activity-service.ts` | **Verified (E2E)** — added terminal state guards in `activity-service.ts` |
| `INV-TASK-03` | Uninstalling an application must cancel any active background tasks associated with that `appId`. | `src/runtime/lifecycle.ts`, `src/kernel/activity/activity-service.ts` | **Verified (E2E)** — added `cancelTasksForApp(appId)` wired into `uninstallApp` |

---

## 7. System Notifications (`INV-NOTIF`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-NOTIF-01` | Uninstalled or disabled applications must not be able to push notifications, regardless of `appId` prefix. | `src/kernel/notifications/notification-service.ts`, `src/runtime/lifecycle.ts` | **Verified (E2E)** — tightened `setAppValidator` to bypass only `'system'` and `'com.toolbox.shell'` |
| `INV-NOTIF-02` | Notification rate limits, Do Not Disturb (`priority !== 'high'` toast suppression), read/dismiss state, and bounded history (`<= 50`) must persist consistently across reloads. | `src/kernel/notifications/notification-service.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario F |
| `INV-NOTIF-03` | When an app is uninstalled, active toasts clear immediately while historical records (title, body, appName, timestamp) are preserved with actions removed/disabled; Notification Center never launches uninstalled or disabled apps from historical entries. | `src/kernel/notifications/notification-service.ts`, `src/shell/NotificationCenter.tsx`, `src/shell/DesktopShell.tsx` | **Verified (E2E)** — Policy #2 implemented (`handleAppUninstalled` + live `canRunAction` guard in `NotificationCenter.tsx`) |

---

## 8. Storage Accounting & Observability (`INV-STOR`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-STOR-01` | Storage accounting reported by `StorageHealthService`, Settings, and System Monitor must clearly distinguish and accurately reflect actual VFS usage, per-app isolated KV usage, installed package bundle usage, and browser origin estimates without conflating them. | `src/kernel/storage/storage-manager.ts`, `src/runtime/app-registry.ts`, `src/apps/settings/SettingsApp.tsx`, `src/apps/system-monitor/SystemMonitorApp.tsx` | **Verified (E2E)** — added `packageBytes` + `originEstimateBytes`, preserved exact `usageBytes = vfsBytes + kvBytes + packageBytes`, verified in tests & live browser |
| `INV-STOR-02` | After uninstalling an application or clearing its data, reported storage usage for that app must drop to zero immediately across live open views. | `src/kernel/storage/storage-manager.ts`, `src/apps/settings/SettingsApp.tsx`, `src/apps/system-monitor/SystemMonitorApp.tsx` | **Verified (E2E)** — live browser inspection caught stale Settings display; subscribed Settings & System Monitor to `registry.store` changes |
| `INV-STOR-03` | System Monitor must consume shared kernel services (`ProcessMonitor`, `StorageHealthService`, `ActivityService`, `PerfMonitor`, `AppRuntime`) rather than maintaining competing telemetry stores. | `src/apps/system-monitor/SystemMonitorApp.tsx`, `src/runtime/lifecycle.ts` | **Verified (E2E)** — exposed `storageHealth` to `SystemMonitorApp` and unified Storage tab with Settings |

---

## 9. Cross-Application Communication & Interop (`INV-IPC`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-IPC-01` | File opening (`openFile`) and intent dispatch (`InteropService.dispatch`) must respect persisted user defaults, fall back cleanly when defaults are stale/disabled/uninstalled, and reject unsafe URL protocols and oversized payloads (`> 256 KiB`). | `src/runtime/interop.ts`, `src/runtime/lifecycle.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenarios C & D |
| `INV-IPC-02` | Intent dispatch must enforce bounded timeouts (`<= 30s`) and clean up pending handlers immediately on instance close, crash, or timeout so callers never hang forever. | `src/runtime/interop.ts`, `src/runtime/hosts/iframe-host.tsx` | **Verified (E2E)** — added `pendingByInstance` tracking to fail in-flight callers immediately on `unregisterInstance` |
| `INV-IPC-03` | Assistant platform tools (`list_installed_apps`, `dispatch_app_intent`, filesystem/workspace actions) must operate strictly through authoritative kernel/runtime APIs and report real failures truthfully. | `src/runtime/assistant/assistant-tools.ts`, `src/runtime/assistant/execution-engine.ts` | **Verified (E2E)** — `platform-2-ecosystem.test.tsx` Scenario H |

---

## 10. Performance & Shell Stability (`INV-PERF`)

| ID | Invariant | Authoritative Source | Phase 1 Status & Evidence |
| --- | --- | --- | --- |
| `INV-PERF-01` | Core kernel, window, workspace, VFS, and Assistant operations must remain within defined budgets enforced by `npm run perf:check` (`scripts/perf-benchmark.mjs`) without memory leaks across repeated open/close cycles. | `scripts/perf-benchmark.mjs`, `src/kernel/perf/perf-monitor.ts` | **Verified (E2E)** — `npm run perf:check` PASS (50-cycle heap delta `-5.37 MB`) |
| `INV-PERF-02` | Closing windows, uninstalling apps, or switching workspaces must not leave dangling event-bus subscriptions, DOM listeners, timers, or Web Workers. | `src/runtime/lifecycle.ts`, `src/runtime/bridge/host-bridge.ts`, `src/shell/DesktopShell.tsx` | **Verified (E2E)** — 20-cycle install/launch/close/uninstall stress test in `system-integrity-lifecycle.test.tsx` |
