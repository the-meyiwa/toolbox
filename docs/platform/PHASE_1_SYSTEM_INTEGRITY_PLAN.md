# Phase 1: Toolbox System Integrity — Scope & Execution Plan

**Status:** Proposed Plan (Awaiting Approval — No Application Code Modified)  
**Repository Baseline:** `main` at `a15d521c` (post Platform 2.0, Assistant 2.0/Overhaul, Loom Phases 0–7)  
**Companion Contract:** [Toolbox Platform Invariants](PLATFORM_INVARIANTS.md)  
**Core Principle:** Establish what Toolbox already does, prove what it does not do reliably, and repair confirmed defects in controlled batches—without adding new features, parallel subsystems, or speculative refactoring.

---

## 0. Scope Boundaries & Anti-Drift Rules

### In Scope
1. Auditing the 10 existing platform subsystems against actual source code and test coverage.
2. Proving end-to-end desktop lifecycle integrity (`Install → Launch → Interact → Persist → Restart → Restore → Uninstall`) including failure, interruption, and permission-violation paths.
3. Fixing confirmed invariant violations (`Broken`, `Partially implemented`, or `Missing` safety/cleanup guards) with minimal, surgical changes inside existing modules.
4. Adding deterministic regression and lifecycle tests that enforce [PLATFORM_INVARIANTS.md](PLATFORM_INVARIANTS.md) permanently in CI.

### Explicitly Out of Scope for Phase 1
- New user-facing apps, new Store marketplace features (ratings/reviews/private org tenants belong to Phase 2), or new Developer Studio features (Phase 3).
- New Assistant agentic capabilities (Phase 4) or first-run onboarding redesigns (Phase 5).
- Replacing working stores, registries, hosts, or persistence drivers simply for architectural preference.
- Weakening existing security checks, validation rules, performance budgets, or tests.

---

## 1. Step 1 — Baseline Subsystem Map (Already Surveyed)

Toolbox already has a substantial, tested architecture (`51` Vitest test files, `262+` passing tests in Platform 2.0, `perf:check` budgets). Phase 1 audits the exact existing owners across all 10 subsystems:

| # | Subsystem | Primary Source Files | Existing Tests | Initial Hypotheses to Probe in Step 2 |
| --- | --- | --- | --- | --- |
| 1 | Application Registration & Installation | `src/runtime/app-registry.ts`, `src/runtime/manifest.ts`, `src/runtime/packaging.ts`, `src/runtime/lifecycle.ts` | `manifest-packaging.test.ts`, `tools-manager-reliability.test.tsx`, `platform-2-ecosystem.test.tsx` | Unserialized `disableApp`/`enableApp`/`launchApp` vs `withAppLock`; `launchApp` skipping `isSdkCompatible` & `transientStates`; uninstall not checking `getDependents` or rolling back partial cleanup failure |
| 2 | Window & Workspace Persistence | `src/kernel/window-manager/window-manager.ts`, `src/kernel/workspace-manager/workspace-manager.ts`, `src/runtime/lifecycle.ts` | `window-manager.test.ts`, `workspace-manager.test.ts`, `persistence-snapshot.test.ts` | `100ms` session-persist debounce without `pagehide`/`beforeunload` flush; `setViewport` left-dock X-clamp off by `area.minX`; stale module-level `windowPrefsCache` across resets/imports |
| 3 | Filesystem Consistency & Snapshots | `src/kernel/vfs/vfs-service.ts`, `src/kernel/vfs/idb-driver.ts`, `src/kernel/vfs/path.ts`, `src/runtime/snapshot.ts` | `vfs.test.ts`, `isolated-storage.test.ts`, `persistence-snapshot.test.ts` | `importWorkspaceSnapshot` not normalizing VFS node paths or closing active instances/resetting session before mutating registry/VFS/KV/settings; quota exhaustion mid-batch |
| 4 | Permission Enforcement | `src/runtime/permissions.ts`, `src/runtime/bridge/host-bridge.ts`, `src/shell/PermissionDialog.tsx` | `sandbox-security.test.tsx`, `platform-2-ecosystem.test.tsx` | Orphan queued/active `PermissionDialog` prompts surviving `closeInstance` / `disableApp` / `uninstallApp`; snapshot importing grants for uninstalled apps |
| 5 | Background Task Management | `src/kernel/activity/activity-service.ts`, `src/shell/ActivityPopover.tsx` | `platform-2-ecosystem.test.tsx` (Scenario I) | `updateTask`/`completeTask`/`failTask` overwriting already-`cancelled` or terminal tasks; running tasks not cancelled when owning app is uninstalled |
| 6 | System Notifications | `src/kernel/notifications/notification-service.ts`, `src/shell/NotificationCenter.tsx` | `platform-2-ecosystem.test.tsx` (Scenario F) | `setAppValidator` bypassing enabled/installed check for all `com.toolbox.*` IDs; deep-link `action` clicking uninstalled/disabled target; stale history cleanup on uninstall |
| 7 | Storage Accounting | `src/kernel/storage/storage-manager.ts`, `src/kernel/storage/isolated-storage.ts`, `src/apps/system-monitor/SystemMonitorApp.tsx`, `src/apps/settings/SettingsApp.tsx` | `isolated-storage.test.ts`, `system-apps.test.tsx` | `usageBytes` switching between `vfsBytes + kvBytes` and opaque `navigator.storage.estimate()`; installed app bundle bytes (`toolbox_apps_v2`) omitted from accounting; post-uninstall usage drop proof |
| 8 | Cross-Application Communication | `src/runtime/interop.ts`, `src/runtime/bridge/host-bridge.ts`, `src/runtime/assistant/assistant-tools.ts` | `platform-2-ecosystem.test.tsx` (Scenarios C, D, H) | Mid-dispatch target instance crash/close leaving caller hanging until 30s timeout; default file/intent overrides after snapshot import |
| 9 | Error Recovery & Isolation | `src/runtime/hosts/native-host.tsx`, `src/runtime/hosts/iframe-host.tsx`, `src/runtime/hosts/AppWindowHost.tsx`, `src/shell/DesktopShell.tsx` | `app-runtime-lifecycle.test.tsx`, `desktop-shell.test.tsx` | Hanging native `beforeClose` listener wedging `closeInstance` (no timeout); crash recovery preserving window bounds/workspace; corrupted `localStorage`/IDB boot recovery |
| 10 | Performance & Resource Cleanup | `scripts/perf-benchmark.mjs`, `src/kernel/perf/perf-monitor.ts`, `src/kernel/process-monitor/process-monitor.ts` | `performance-governance.test.ts` | Listener/timer/worker leak verification across 50× install → launch → close → uninstall cycles; Monitor centralization check |

---

## 2. Step 2 — Lifecycle & Adversarial Verification Matrix

Before implementing repairs, Step 2 executes the existing verification baseline (`tsc`, `vitest`, `perf:check`) and probes the full lifecycle plus adversarial scenarios against actual runtime code:

### 2.1 Core End-to-End Lifecycle Chain
1. **Install:** Package integrity validation (`.tbapp`), dependency validation, serialized lock under concurrent requests, registry + IndexedDB persistence, capability/command/file-association publication.
2. **Launch:** Entitlement check, enabled check, SDK compatibility check, singleton vs multi-instance behavior, `WindowManager` + `ProcessMonitor` + `HostBridge` registration.
3. **Interact:** Scoped VFS read/write/copy, isolated KV writes, permission prompt grant & live revocation, notifications with deep-link action, background task progress & cancellation, inter-app intent dispatch.
4. **Persist:** Window bounds/state/workspace/z-order flush, preferences, permissions, VFS, KV, notifications, and snapshot export (`toolbox.snapshot.v1`).
5. **Restart & Restore:** Fresh `ToolboxKernel` + `AppRuntime.boot({ restoreSession: true })` against persisted IndexedDB + `localStorage` (simulating full page reload), verifying exact window/workspace/state recovery and skipping corrupted/revoked entries.
6. **Update & Rollback:** SemVer upgrade preserving user data & isolated KV, pruning removed permissions, closing stale instances cleanly, and rolling back to previous version snapshot.
7. **Uninstall:** Blocking/warning or safe handling of dependents, closing all instances, cancelling pending permission prompts & running tasks, revoking permissions, wiping `/apps/<id>` + KV while preserving `/home/*`, dropping storage usage to zero, and confirming non-launchability post-reload.

### 2.2 Adversarial & Failure-Injection Probes
- Refreshing immediately (< 100ms) after moving/opening/closing a window.
- Launching an app while an `updatePackage` or `uninstallApp` lock is in flight.
- Closing a window whose `beforeClose` hook hangs forever or throws.
- Uninstalling an app while its `PermissionDialog` is open or queued.
- Calling `completeTask` / `updateTask` after `cancelTask` has already run.
- Importing a workspace snapshot containing path traversal VFS nodes (`../`), `system` privilege escalation attempts, or while windows are currently open.
- Resizing the viewport with the Dock positioned on the `left`, `right`, and `bottom`.
- Triggering a native render crash and an iframe runtime error, verifying sibling windows and the Desktop Shell continue operating uninterrupted, then restarting the crashed app.
- Triggering a corrupted `localStorage` payload across every persisted store (`window_session`, `workspaces`, `permissions`, `notifications`, `settings`, `file_association_defaults`, `intent_defaults`).

---

## 3. Step 3 — Findings Classification Rubric

Every probe result in the audit report (`docs/platform/PHASE_1_INTEGRITY_AUDIT.md`) will be classified strictly into one of five categories:

| Classification | Definition | Action in Phase 1 |
| --- | --- | --- |
| **Verified working** | Behavior matches invariant in source code and is proven by passing automated tests. | No code change; record evidence link. |
| **Partially implemented** | Core path works, but specific edge cases, cleanup steps, or callers violate the invariant. | Fix the specific gap + add targeted regression test. |
| **Broken** | Reproducible defect where the platform actively violates an invariant or corrupts state. | Mandatory fix + failing-first regression test. |
| **Missing** | Required safety/cleanup guard or invariant enforcement is absent (e.g., `cancelPendingForApp`, `beforeClose` timeout). | Implement smallest clean addition within existing owner module + test. |
| **Insufficiently tested** | Code appears sound on inspection, but no automated test proves the invariant across restarts or failure paths. | Add automated lifecycle/regression test without unnecessary code churn. |

Any item determined to be a **stylistic or architectural preference** (where the invariant already holds) is explicitly logged as **Deferred / Out of Scope** and left untouched.

---

## 4. Step 4 — Defect Prioritization & Controlled Repair Batches

Confirmed findings will be ranked by **Severity** (`P0` Security / Data Loss / Shell Compromise → `P1` Lifecycle / State Corruption / Deadlock → `P2` Cleanup / Accounting / Layout Edge Cases → `P3` Test Coverage Only) and executed in four gated batches:

### Batch 1A — Application Registry & Lifecycle Integrity
- Close concurrency/state races (`withAppLock` across `disableApp`/`enableApp`, guarding `launchApp` against `transientStates` and `isSdkCompatible`).
- Bound `HostBridge.runBeforeClose()` with a timeout so hanging hooks cannot deadlock `closeInstance` / `uninstallApp`.
- Enforce safe ordering and failure recovery during `uninstallApp` (and explicit dependent check policy).
- **Gate:** `tsc --noEmit` + targeted lifecycle & reliability Vitest suites green.

### Batch 1B — Persistence, Snapshots & Window/Workspace Consistency
- Flush window session persistence cleanly on `pagehide`/`beforeunload` (closing the 100ms reload race).
- Fix `WindowManager.setViewport()` left-dock X clamping (`area.minX + area.maxWidth - w`) and invalidate `windowPrefsCache` cleanly on reset/import.
- Harden `importWorkspaceSnapshot()` (normalize/validate VFS paths, close running instances & reset session before applying imported state so running UI never diverges from restored state).
- **Gate:** `tsc --noEmit` + `window-manager`, `workspace-manager`, and `persistence-snapshot` suites green.

### Batch 1C — Permissions, Activity, Notifications & Interop Cleanup
- Add `PermissionService.cancelPendingForApp(appId)` and invoke on `closeInstance` / `disableApp` / `uninstallApp` so ghost permission dialogs cannot linger.
- Guard `ActivityService` terminal states (`completed` / `failed` / `cancelled`) against late overwrites and cancel active tasks on app uninstall.
- Tighten `NotificationService` validator so disabled/uninstalled `com.toolbox.*` apps cannot bypass validation, and verify deep-link action fallback when a target app is absent.
- Verify mid-dispatch interop crash/close rejection so callers fail fast instead of waiting 30s.
- **Gate:** `tsc --noEmit` + `sandbox-security` & `platform-2-ecosystem` suites green.

### Batch 1D — Storage Accounting, Full Desktop Lifecycle Suite & Verification
- Reconcile `StorageHealthService` so `vfsBytes`, `kvBytes`, installed package bundle bytes, and browser origin estimate (`originEstimateBytes`) are reported accurately and unambiguously in Settings & System Monitor.
- Add a dedicated **Desktop Lifecycle Integrity Suite** (`tests/integration/system-integrity-lifecycle.test.tsx`) testing the complete `Install → Launch → Interact → Persist → Restart → Restore → Update → Rollback → Uninstall` chain + failure/interruption matrix + multi-cycle cleanup stress test against every invariant in [PLATFORM_INVARIANTS.md](PLATFORM_INVARIANTS.md).
- Run full verification gates:
  1. `npx tsc --noEmit`
  2. Full Vitest suite (`npm test` excluding Linux-PTY-only test on macOS)
  3. `npm run build`
  4. `npm run perf:check`
  5. Live browser smoke test across Desktop Mode, Tools Manager, File Manager, Settings, System Monitor, and Assistant with `0` console/page errors.

---

## 5. Open Decisions Before Execution Starts

Before writing any code for Phase 1, two small policy decisions affect Batch 1A and Batch 1D:

1. **Uninstalling an app that other installed apps depend on (`INV-REG-06`):** Should `AppRuntime.uninstallApp(appId)` **block by default** with a clear error listing dependents (allowing `{ force: true }` override), or allow uninstall with a warning notification? *(Recommendation: block by default unless `{ force: true }` is passed, so dependency integrity is upheld automatically.)*
2. **Stale notifications on uninstall (`INV-NOTIF-01`):** When an app is uninstalled, should its past notifications in `NotificationCenter` history be **cleared automatically** or preserved as read-only history? *(Recommendation: clear active toasts immediately and prune or disable actions on historical entries for that `appId`.)*
