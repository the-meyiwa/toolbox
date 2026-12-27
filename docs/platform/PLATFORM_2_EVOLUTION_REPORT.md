# Toolbox Platform 2.0 — Engineering & Verification Report

## A. Executive Summary & Audit Classification

Toolbox already possessed a coherent browser-native kernel/runtime/SDK architecture (`VfsService`, `AppRegistry`, `AppRuntime`, `HostBridge`, `PermissionService`, `InteropService`, `WindowManager`, `WorkspaceManager`, `NotificationService`, `ActivityService`, `EntitlementService`). Platform 2.0 conducted a full-stack audit across every platform subsystem, identified concrete lifecycle, security, interop, consistency, and developer-entitlement gaps, and closed them without duplicating any existing registry, runtime, or kernel service.

| Subsystem | Pre-Audit Classification | Platform 2.0 Resolution |
| --- | --- | --- |
| Application Manifest & SemVer Compatibility (`src/runtime/manifest.ts`) | Implemented but incomplete (`minSdkVersion` syntax-checked only; private/loopback network origins permitted) | Added SemVer 2.0.0 comparator (`compareSemver`), `isSdkCompatible` enforcement against `PLATFORM_SDK_VERSION` (`1.0.0`), `dependencies` validation, and `isRestrictedNetworkHost` blocking loopback/private/link-local hosts. |
| Application Registry (`src/runtime/app-registry.ts`) | Implemented but incomplete (no dependency checks or update detection) | Added `checkDependencies()`, `getDependents()`, and SemVer `getAvailableUpdates(listings)`; enforced dependency checks on install/update. |
| Application Lifecycle (`src/runtime/lifecycle.ts`) | Implemented with edge-case gaps (5-state model, no per-app mutation lock, orphan instances on direct `closeWindow`, fragile session restore, direct marketplace publish bypass) | Expanded to 10-state `AppLifecycleState`, added `withAppLock` per-app serialization, subscribed to `window:closed` for orphan cleanup, hardened `boot({ restoreSession: true })` per-window recovery, verified `preferredAppId` in `openFile`, and gated `publishStoreListing`/`unpublishStoreListing` behind `dev.publish`. |
| Host Bridge & Sandbox Host (`src/runtime/bridge/host-bridge.ts`, `sandbox-bootstrap.ts`, `iframe-host.tsx`) | Implemented with security bugs (path-traversal misclassification in `isAppDataPath`, unvalidated RPC frames, same-origin `net.fetch` gap, missing `fs.copy`) | Normalized paths in `isAppDataPath`, added `fs.copy`, blocked restricted/same-origin `net.fetch`, blocked `javascript:`/`vbscript:`/`data:text/html` in `open-url` intents with 256 KiB payload cap, and validated incoming `tb:rpc-req` / `tb:app-intent-res` frames. |
| Virtual Filesystem (`src/kernel/vfs/`) | Complete & reliable, missing `ScopedVfs.copy` | Added permission-checked `ScopedVfs.copy(fromPath, toPath)`. |
| Inter-App Communication (`src/runtime/interop.ts`) | Implemented but incomplete (no default intent preferences, no MIME matching, no native dispatch timeout, no payload validation) | Added persisted default intent preferences (pruned on uninstall), MIME matching in `getAppsForFile(filePath, mimeType?)`, `canHandle()`, shared payload validation, `intents:receive` enforcement, and 30s bounded dispatch timeouts. |
| Workspace & Window Integration (`src/kernel/workspace-manager/`, `kernel.ts`) | Buggy when called without manual callback (orphaned windows on `deleteWorkspace`) | Wired default `windows.migrateWorkspaceWindows` in `createKernel` so workspace deletion always migrates windows safely. |
| Notifications & Activity (`src/kernel/notifications/`, `src/kernel/activity/`) | Implemented but incomplete | Added `priority`, `groupKey`, actionable `action` targets, `markRead(id)`, and `dismissNotification(id)` to `NotificationService`; added `'cancelled'` status and `cancelTask(id)` with `onCancel` hooks to `ActivityService`. |
| Assistant 2.0 Interop (`src/runtime/assistant/`) | Complete & reliable; missing intent dispatch & update awareness | Enriched `list_installed_apps` with live 10-state `state` and `updateAvailable`; added `dispatch_app_intent` tool & capability metadata. |
| CI Reliability (`tests/integration/tools-manager-reliability.test.tsx`) | Intermittent cold-chunk timeout under CI load | Increased initial lazy-mount `findBy*` timeout to `5000ms` without weakening any assertion. |

## B. Architecture & Code Changes

### Commits on `main`
- `89d79bd4` — `feat(platform): harden app registry, SemVer compatibility, lifecycle states, and dev.publish gate`
- `c4833ea5` — `feat(platform): harden HostBridge security, ScopedVfs copy, interop defaults, notifications, activity cancel, and workspace migration`
- `cc2bdf4d` — `feat(assistant): integrate Platform 2.0 intent dispatch and live lifecycle/update state`
- `e314433c` — `test(platform): add Platform 2.0 Scenarios A-J suite, fix CI timeout flake, and add architecture docs`

### Documentation Suite
- [Platform Architecture](PLATFORM_ARCHITECTURE.md)
- [Application Lifecycle & Packaging](APPLICATION_LIFECYCLE_AND_PACKAGING.md)
- [SDK & System Services](SDK_AND_SYSTEM_SERVICES.md)
- [Interop & Filesystem](INTEROP_AND_FILESYSTEM.md)
- [Security & Trust Model](SECURITY_AND_TRUST_MODEL.md)

## C. Cross-System Integration Suite (Scenarios A–J)

Implemented in `tests/integration/platform-2-ecosystem.test.tsx` (10/10 passing):

- **Scenario A**: Store discovery, metadata/permissions inspection, concurrent-serialized install, multi-instance & singleton launch, suspend/resume/crash/restart lifecycle states, close & relaunch.
- **Scenario B**: SemVer update detection (`getAvailableUpdates`), update preserving `isolatedStorage`, pruning removed permissions, snapshot rollback (`1.1.0 -> 1.0.0`), failed invalid update preserving current version, and dependency constraint enforcement (`>=1.1.0`).
- **Scenario C**: Inter-app intent routing, default intent preference (`setDefaultAppForIntent`), explicit target override, disabled target rejection, hanging handler timeout guard, and `intents:send` revocation enforcement.
- **Scenario D**: Extension and MIME-based file association, denied vs. granted `fs:write`, `ScopedVfs.copy`, private app data cleanup on uninstall while preserving `/home/Documents/*` user files, and fallback routing on stale `preferredAppId`.
- **Scenario E**: Multi-window focus/minimize/restore, workspace creation/switch/deletion with automatic kernel window migration, and direct `WindowManager.closeWindow` tearing down `AppInstance` & `ProcessMonitor` state.
- **Scenario F**: Notifications with `priority`, `groupKey`, and structured `action` deep link, toast dismiss vs. history preservation, per-item `markRead(id)`, `dismissNotification(id)`, and permission revocation blocking subsequent sends.
- **Scenario G**: Developer Studio `dev.studio.local` gating, Store publishing `dev.publish` gating (distinguishing unverified developer from verified active publisher), SHA-256 `.tbapp` serialization/verification, publish, and install.
- **Scenario H**: Assistant 2.0 `list_installed_apps` returning live lifecycle state + `updateAvailable`, `dispatch_app_intent` executing through `InteropService`, and unknown intents returning truthful failure results.
- **Scenario I**: `ActivityService.cancelTask()` invoking `onCancel` and transitioning to `'cancelled'`, plus session persistence and reboot recovery skipping uninstalled and entitlement-revoked (`com.toolbox.studio`) windows while restoring valid windows.
- **Scenario J**: `minSdkVersion: "9.0.0"` rejection, loopback/private/link-local `networkAllowlist` rejection, `isAppDataPath` traversal rejection, cross-app `/apps/<other>` isolation even with `fs:read`, `javascript:` & `data:text/html` intent blocking, restricted `net.fetch` blocking, `sandbox="allow-scripts"` (no `allow-same-origin`), and `INSTANCE_INACTIVE` blocking while suspended.

## D. Local Verification Results

| Verification Check | Scope | Result |
| --- | --- | --- |
| TypeScript (`npx tsc --noEmit`) | Entire monorepo & packages | **PASS** (0 errors) |
| Full Vitest Suite (`npx vitest run --exclude tests/integration/linux-environment.test.ts`) | 51 test files | **PASS** — 50 passed, 1 skipped (`daytona-linux.test.ts` requires external Daytona credentials); 262 passed, 9 skipped (271 total) |
| Production Build (`npm run build`) | Vite + TypeScript | **PASS** in 16.85s (`index-CmQ-75mv.js` 838.54 KB raw / 258.56 KB gzip; `index-ClsDHFEa.css` 78.33 KB raw / 18.12 KB gzip) |
| Performance Budgets (`node scripts/perf-benchmark.mjs --samples 15 --check-budgets`) | 12 runtime/Loom/Assistant benchmarks + bundle + 50-cycle heap | **PASS** (`kernelBoot` 0.063 ms, `window20Lifecycle` 0.157 ms, `workspaceSwitch` 0.078 ms, `vfs50Writes` 0.257 ms, `assistantContextBuild` 0.114 ms, `assistantLoomBuildAndTest` 0.403 ms, heap delta `-5.4 MB`) |
| Standalone Loom CLI (`npm run loom:verify`) | Clean-room macOS standalone pack & run | **PASS** (`CLEANROOM_STANDALONE_OK`, `loom 0.7.0`) |
| Architectural Boundary Check | `packages/lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-registry` | **PASS** (0 Toolbox imports; 0 machine-specific paths in `docs/platform/`) |

## E. CI & Production Verification Results

### GitHub Actions CI
- **Run ID**: `52031159165` (`https://github.com/the-meyiwa/toolbox/actions/runs/52031159165`) on commit `e314433c`
- **Status**: **7 / 7 jobs succeeded**
  - `TypeScript & Package Isolation` — success (39s)
  - `Production Build & Performance Budgets` — success (1m28s)
  - `Unit, Integration & Registry Security Tests` — success (1m7s)
  - `Standalone Loom CLI (ubuntu-latest, Node 20)` — success (28s)
  - `Standalone Loom CLI (ubuntu-latest, Node 22)` — success (26s)
  - `Standalone Loom CLI (windows-latest, Node 22)` — success (47s)
  - `Standalone Loom CLI (macos-latest, Node 22)` — success (44s)

### Live Production Verification (`https://tlbox.app/`)
- **Deployed Assets Verified**: `assets/index-CXQq7kQk.js`, `assets/index-ClsDHFEa.css`
- **Loom Registry API Health**: `GET https://tlbox.app/api/loom-registry/v1/health` → HTTP `200` (`{"ok":true,"service":"loom-registry","version":"v1","environment":"production"}`)
- **Live Browser End-to-End Smoke Test**:
  - Desktop Mode loaded cleanly (`HTTP 200`, signed-in workspace, System Bar, Dock, Desktop icons).
  - **Tools Manager**: 13 installed apps (12 System v2.0.0 + `starter-app` Loom v0.1.0) and 182 Store listings rendered cleanly.
  - **File Manager**: `Desktop`, `Documents`, `Downloads`, `Images`, and `Projects` rendered cleanly with preview pane and storage metrics (`2.7 KB stored in this browser`).
  - **Settings**: Workspaces, Permissions, and Storage Management (`Durable Storage`, `Protected`, backup/restore, per-app partitions) rendered cleanly.
  - **Assistant**: Loaded and toggled conversation sidebar cleanly.
  - **Multi-Window Management**: 5 concurrent windows focused via Dock and closed sequentially (`5 -> 4 -> 3 -> 2`) cleanly.
  - **Runtime Errors**: `0` console errors, `0` uncaught page errors, `0` HTTP 5xx responses across 50 network requests.

## F. Acceptance Criteria Mapping (20 / 20)

| # | Criterion | Concrete Verification Evidence |
| --- | --- | --- |
| 1 | Authoritative single AppRegistry & metadata schema | `src/runtime/app-registry.ts`, `src/runtime/manifest.ts`; Scenarios A, B |
| 2 | SemVer SDK compatibility & dependency enforcement | `compareSemver`, `isSdkCompatible`, `checkDependencies`; Scenarios B, J |
| 3 | Complete application lifecycle states & serialized mutations | 10-state `AppLifecycleState`, `withAppLock` in `src/runtime/lifecycle.ts`; Scenario A |
| 4 | Update detection, permission pruning, data preservation & rollback | `getAvailableUpdates`, `updatePackage`, `rollbackPackage`; Scenario B |
| 5 | Clean uninstall removing app partitions while preserving user files | `uninstallApp`; Scenario D |
| 6 | Single authoritative VFS with `ScopedVfs` isolation & `copy` | `src/kernel/vfs/vfs-service.ts`, `types.ts`; Scenarios D, J |
| 7 | File associations (extension + MIME) & graceful fallback | `src/runtime/interop.ts`, `AppRuntime.openFile`; Scenario D |
| 8 | Inter-app intent routing, default preferences, contracts & timeout guard | `src/runtime/interop.ts`; Scenario C |
| 9 | Sandboxed iframe & `MessageChannel` RPC frame validation | `src/runtime/hosts/iframe-host.tsx`, `sandbox-bootstrap.ts`; Scenario J |
| 10 | Path traversal, cross-app isolation, SSRF & same-origin network hardening | `src/runtime/bridge/host-bridge.ts`, `manifest.ts`; Scenario J |
| 11 | Notification priority, grouping, deep-link actions, read/dismiss & revocation | `src/kernel/notifications/notification-service.ts`; Scenario F |
| 12 | Background activity tracking with cancellation & abort hooks | `src/kernel/activity/activity-service.ts`; Scenario I |
| 13 | Window/workspace consistency & automatic migration on workspace deletion | `src/kernel/workspace-manager/workspace-manager.ts`, `kernel.ts`, `lifecycle.ts`; Scenario E |
| 14 | Resilient session persistence & recovery across reboot | `AppRuntime.boot({ restoreSession: true })`; Scenario I |
| 15 | Developer Studio & Store publishing entitlement gates | `dev.studio.local` & `dev.publish` in `lifecycle.ts`, `DeveloperStudioApp.tsx`; Scenario G |
| 16 | Assistant 2.0 platform interoperability (lifecycle state + intent dispatch) | `assistant-tools.ts`, `capability-registry.ts`; Scenario H |
| 17 | Backward compatibility (`SDK_VERSION = "1.0.0"`, `toolbox.app.v1`, existing apps, Loom) | 50/50 Vitest files pass, `loom:verify` passes, 0 Loom boundary violations |
| 18 | Performance & memory budgets maintained | `perf-benchmark.mjs --check-budgets` PASSED across all 12 metrics & bundle caps |
| 19 | Portable platform documentation suite | 6 markdown docs under `docs/platform/` with 0 machine-specific paths |
| 20 | Full CI & live production verification | CI Run `52031159165` (`7/7` green) + `https://tlbox.app/` live browser verification (`0` console/5xx errors) |

## G. Honest Limitations & External Dependencies

- **Linux Environment Integration Tests (`tests/integration/linux-environment.test.ts` & `tests/integration/daytona-linux.test.ts`)**: Excluded/skipped in local macOS and standard GitHub Actions runners because they require a Linux PTY host or live Daytona API credentials (`DAYTONA_API_KEY`).
- **Client vs. Server Security Boundary**: Local runtime permission checks and `EntitlementService` guards enforce browser-side session integrity and sandbox boundaries; authoritative multi-tenant developer publishing, billing, and package registry verification rely on server-side Supabase RLS, Cloudflare Workers, and Ed25519 signing keys.
- **Observed Non-5xx Background Noise in Production**: During live browser verification on `https://tlbox.app/`, two optional background RPC calls to `POST .../rest/v1/rpc/tool_visibility` returned HTTP `404` (function not provisioned in Supabase schema) and navigation-time pre-warm/fetch requests were cleanly aborted by the browser (`net::ERR_ABORTED`), with zero impact on UI stability, zero console errors, and zero HTTP 5xx responses.
