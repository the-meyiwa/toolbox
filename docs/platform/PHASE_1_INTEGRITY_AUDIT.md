# Phase 1: Toolbox System Integrity — Audit & Verification Report

**Date:** 2026-12-27  
**Baseline Commit:** `a15d521c` (`main`)  
**Scope:** End-to-end audit, defect repair, and invariant verification across all 10 Toolbox platform subsystems without introducing new user-facing features or parallel architectural layers.

---

## 1. Executive Summary

Phase 1 audited Toolbox's existing Kernel, Runtime, Desktop Shell, and System Applications against 35 formal platform invariants (`docs/platform/PLATFORM_INVARIANTS.md`) and executed full lifecycle testing (`Install → Launch → Interact → Persist → Restart → Restore → Update → Rollback → Uninstall`), failure/interruption probing, and live browser verification of the built Desktop Mode bundle.

**Outcome:**
- **14 genuine platform integrity defects** were identified and repaired cleanly in-place inside existing authoritative modules (zero competing registries or parallel subsystems introduced).
- **Both owner-approved platform policies** were implemented end-to-end (runtime + UI + regression coverage):
  1. **Dependent-App Uninstall Policy (`INV-REG-06`):** Blocks uninstall by default when other installed apps depend on the target, returns a structured list of dependents (`DependentAppsError` / `getUninstallImpact`), exposes impact disclosure and explicit opt-in force override (`{ force: true }`) in Tools Manager, and never silently cascade-uninstalls dependents.
  2. **Uninstalled-App Notification Policy (`INV-NOTIF-01` / `INV-NOTIF-03`):** Immediately clears active toasts from uninstalled apps, preserves historical notification entries (title, body, app name, timestamp), strips/disables actions referencing uninstalled or disabled apps, and ensures clicking historical entries can never launch an unavailable app.
- **1 additional real-world UI defect** was caught during live browser visual inspection (open Settings / System Monitor storage views did not refresh `Installed Apps` bytes immediately upon uninstall until VFS changed) and repaired with reactive `registry.store` subscriptions plus an automated regression check.

---

## 2. Subsystem Audit Classification (Before → After Phase 1)

| Subsystem | Initial Baseline Classification | Confirmed Defects Found | Post-Repair Status |
| --- | --- | --- | --- |
| 1. Application Registry & Dependencies | **Partially implemented** | `uninstallApp` wiped storage/permissions before removing registry entry; `disableApp`/`enableApp` lacked `withAppLock`; `uninstallApp` ignored `getDependents(appId)`. | **Verified working** (E2E) |
| 2. Application Lifecycle & Recovery | **Partially implemented** | `launchApp` did not guard `transientStates` (`updating`/`uninstalling`) or `isSdkCompatible`; native `HostBridge.runBeforeClose()` had no timeout guard (deadlock risk). | **Verified working** (E2E) |
| 3. Window & Workspace Persistence | **Broken** (2 edge defects) | `100ms` debounced session persistence lacked `pagehide`/`beforeunload` flush; `setViewport()` misclamped `x` under `dockPosition: 'left'`; module-level `windowPrefsCache` stayed stale after storage reset. | **Verified working** (E2E + live reload) |
| 4. Filesystem & Workspace Snapshots | **Broken** (2 security/consistency defects) | `importWorkspaceSnapshot` passed raw JSON node paths to VFS without normalization (traversal risk) and mutated VFS/registry/KV/settings while active windows stayed open; imported permissions were not filtered to installed apps. | **Verified working** (E2E) |
| 5. Permissions & Sandbox Boundaries | **Partially implemented** | `PermissionService` had no `cancelPendingForApp(appId)`, leaving orphan prompts in `promptQueue` when an app closed, was disabled, or was uninstalled. | **Verified working** (E2E + live browser) |
| 6. Background Tasks & Activity | **Broken** (2 lifecycle defects) | `updateTask`/`completeTask`/`failTask` could overwrite already-terminal (`cancelled`/`failed`/`completed`) tasks; `uninstallApp` left running app tasks active. | **Verified working** (E2E) |
| 7. System Notifications | **Broken** (2 policy defects) | `setAppValidator` unconditionally allowed all `com.toolbox.*` IDs even if disabled/uninstalled; uninstalling an app left active toasts and clickable dead actions in Notification Center. | **Verified working** (E2E + live browser) |
| 8. Storage Accounting & Observability | **Broken** (accounting conflation + stale UI) | `StorageHealthService` overwrote `usageBytes` with opaque `navigator.storage.estimate().usage`, omitted installed package sizes, was not wired into System Monitor, and open Settings/Monitor views did not refresh on `registry.store` changes. | **Verified working** (E2E + live browser) |
| 9. Interop & Cross-App IPC | **Partially implemented** | Closing/crashing a handler instance mid-dispatch left the caller hanging until the 30s timeout instead of failing immediately. | **Verified working** (E2E) |
| 10. Performance & Shell Stability | **Insufficiently tested** (multi-cycle leaks) | No multi-cycle install/launch/close/uninstall stress test or corrupted-`localStorage` resilience suite existed. | **Verified working** (20-cycle E2E + `perf:check`) |

---

## 3. Summary of Code Changes

### Kernel (`src/kernel/` — strictly React-free & runtime-independent)
- `src/kernel/window-manager/window-manager.ts`: Fixed left-dock `setViewport()` X clamping (`area.minX + area.maxWidth - w`); added `resetWindowPrefsCache()` and raw storage change detection.
- `src/kernel/activity/activity-service.ts`: Guarded `updateTask`, `completeTask`, and `failTask` against terminal states; added `cancelTasksForApp(appId, detail)`.
- `src/kernel/notifications/notification-service.ts`: Added `handleAppUninstalled(appId)` to clear active toasts immediately, preserve historical entries/timestamps, and strip uninstalled-app actions.
- `src/kernel/storage/storage-manager.ts`: Added `packageBytes`, `originEstimateBytes`, and `setPackageBytesProvider()`; kept `usageBytes = vfsBytes + kvBytes + packageBytes` exact and separated from opaque browser origin estimates.

### Runtime & SDK (`src/runtime/`, `src/sdk/`)
- `src/sdk/types.ts`: Added `getUninstallImpact?(appId)` and optional `{ force?: boolean }` option on `uninstallApp?`.
- `src/runtime/app-registry.ts`: Added `getInstalledPackagesByteSize()` for authoritative UTF-8 installed bundle accounting.
- `src/runtime/bridge/host-bridge.ts`: Bounded `runBeforeClose(timeoutMs = 1200)` with per-listener `Promise.race` timeout.
- `src/runtime/permissions.ts`: Added `cancelPendingForApp(appId)` to reject queued/active prompts without persisting `'denied'` grants.
- `src/runtime/interop.ts`: Added `pendingByInstance` tracking so `unregisterInstance()` immediately rejects in-flight callers when a handler closes mid-dispatch.
- `src/runtime/lifecycle.ts`: Exported `DependentAppSummary`, `UninstallImpact`, `DependentAppsError`; added `getUninstallImpact(appId)` and `flushWindowSession()` (`pagehide`/`beforeunload`); serialized `disableApp`/`enableApp` under `withAppLock`; guarded `launchApp` against transient states & SDK incompatibility; tightened `setAppValidator`; hardened `uninstallApp` ordering, dependent-app blocking, forced override logging, and cross-service cleanup (permissions, tasks, notifications); wired `storageHealth` package bytes provider and System Monitor access.
- `src/runtime/snapshot.ts`: Hardened `importWorkspaceSnapshot()` to close active windows, reset window session & prefs cache, normalize/validate all VFS paths (skipping traversal/malformed entries), and filter imported permissions to installed apps declaring non-system permissions.

### Shell & System Apps (`src/shell/`, `src/apps/`)
- `src/shell/NotificationCenter.tsx` & `src/shell/DesktopShell.tsx`: Passed `runtime` to `NotificationCenter` and enforced live `canRunAction()` check against `runtime.getAppState(action.appId)`.
- `src/apps/app-manager/AppManagerApp.tsx`: Wired `getUninstallImpact(appId)` into the Uninstall confirmation dialog with dependent app listing, usability warning, explicit acknowledgment checkbox, and `{ force: true }` override without cascade-uninstall.
- `src/apps/settings/SettingsApp.tsx`: Updated storage health summary to display `Files · App Data · Installed Apps · Available Space` and subscribed to `registry.store` changes.
- `src/apps/system-monitor/SystemMonitorApp.tsx`: Consumed shared `StorageHealthService` in the Storage tab (`Accounted Workspace Storage`) and subscribed to `registry.store` changes.

### Tests & Documentation
- `tests/integration/system-integrity-lifecycle.test.tsx`: Added 9 end-to-end lifecycle, policy, security, storage, window-clamping, concurrency, 20-cycle stress, and corrupted-storage resilience scenarios.
- `docs/platform/PLATFORM_INVARIANTS.md`: Updated all 35 platform invariants with Phase 1 verification evidence.

---

## 4. Verification Evidence

1. **TypeScript (`npx tsc --noEmit`):** PASS — 0 errors.
2. **Full Automated Test Suite (`NODE_OPTIONS="--no-experimental-webstorage" npx vitest run --exclude tests/integration/linux-environment.test.ts`):**
   - **53 passed | 1 skipped (54 test files)**
   - **282 passed | 9 skipped (291 tests)** — including all 9 new end-to-end tests in `tests/integration/system-integrity-lifecycle.test.tsx` (up from 273 baseline tests).
3. **Production Build (`npm run build`):** PASS — clean production bundle built in `16.73s`.
4. **Performance Budgets (`npm run perf:check`):** ALL BUDGETS PASSED.
   - `kernel:boot (in-memory VFS)`: `0.065ms` median (`0.132ms` p95)
   - `windows:20-open-focus-move-close`: `0.154ms` median (`0.382ms` p95)
   - `workspaces:create-5-and-switch-50x`: `0.068ms` median (`0.133ms` p95)
   - `vfs:write-50-files`: `0.244ms` median (`0.367ms` p95)
   - `memoryStability` (50 cycles): `20.56 MB → 15.18 MB` (`-5.37 MB` delta)
5. **Live Browser Verification (`http://localhost:4173/` against built `dist/`):**
   - Booted cleanly into Desktop Mode with **0 console errors** and **0 uncaught page errors**.
   - Installed `Isolated Scratchpad` from Tools Store (`Installed (12) → (13)`), granted `Isolated App Storage` via live permission dialog, opened window alongside Settings & Tools Manager.
   - Full browser reload restored all **3/3 open windows** and preserved `Installed (13)`.
   - Verified unified storage breakdown across **Settings → Storage** and **System Monitor → Storage** (`Files`, `App Data`, `Installed Apps: 2.9 KB`, `Available Space`).
   - Visual screenshot inspection after uninstalling `Isolated Scratchpad` caught that Settings' live Storage view kept `Installed Apps: 2.9 KB` until VFS changed; fixed immediately by subscribing both Settings and System Monitor to `registry.store` with regression test coverage.
   - Verified Notification Center history rendered cleanly after uninstall with zero errors.

---

## 5. Honest Remaining Limitations & Deferred Items

1. **Supabase `tool_visibility` RPC HTTP 404 in local preview:** During live browser verification against local `vite preview`, the unauthenticated guest load observed `POST .../rest/v1/rpc/tool_visibility -> HTTP 404` in the network log (handled gracefully with `0` console/page errors and local fallback). Deploying or retiring that legacy RPC endpoint is a backend/Supabase configuration item outside Phase 1 client integrity.
2. **Local macOS Linux PTY / Daytona Suites:** `tests/integration/linux-environment.test.ts` (requires Linux PTY runtime) and `tests/integration/daytona-linux.test.ts` (requires `DAYTONA_API_KEY`) remain environment-skipped on local macOS.
3. **Node v26 Experimental WebStorage Flag:** Running Vitest locally on Node `v26.13.1` requires `NODE_OPTIONS="--no-experimental-webstorage"` so Node's unconfigured `--localstorage-file` stub does not shadow `jsdom`'s `localStorage` (GitHub Actions CI uses Node 20/22).
4. **Deferred to Phase 2 (Toolbox Store & Application Ecosystem):** Multi-publisher package signing/trust verification, remote package catalog updates, ratings/reviews, private team distribution, and richer dependency resolution UI remain intentionally out of scope for Phase 1.
