# Toolbox Assistant Evolution — Release & Production Acceptance Report

**Initiative:** Loom-Native Development, Response Intelligence, Interface Optimisation, Security Hardening & Production Acceptance  
**Date:** 2026-12-26  
**Branch:** `main`  
**Commits:**
- `9a81882a` — Performance Initiative (Batches 1–5) & Loom v0.7.0 release manifests
- `1ef04616` — Loom-native Assistant integration, context compaction, streaming/UI optimizations, voice race fix
- `89268dd6` — Cross-conversation project isolation, security validation guards, browser UX fixes & CI test timeout stability
- `fbf015a4` — Portable repo-relative documentation links & refreshed benchmark snapshot
- `1e9799eb` — CORS-allowlisted `X-Idempotency-Key` and `X-Turn-Id` headers for live Render AI gateway
- *(final commit on `main`)* — Fail-fast `LoomLanguageService` loader before VFS writes + final acceptance report

---

## 1. Changes Made

1. **Canonical Loom Development Environment** ([loom-dev-env.ts](../../src/runtime/assistant/loom-dev-env.ts)):
   - `VfsLoomDevelopmentEnvironment` exposes typed Loom project lifecycle operations (`listProjects`, `createProject`, `inspectProject`, `readFile`, `writeFile`, `deleteFile`, `renameFile`, `listFiles`, `searchProject`, `checkProject`, `getDiagnostics`, `buildProject`, `runTests`, `runProject`, `formatFile`, `inspectDependencies`, `installDependencies`, `installBuiltApp`, `exportTbapp`) directly over `/home/Projects/<slug>` and the lazy-loaded canonical `LoomLanguageService`.
2. **Development Backend Orchestrator & Isolation** ([development-orchestrator.ts](../../src/runtime/assistant/development-orchestrator.ts)):
   - `selectDevelopmentBackend()` prefers Loom (`toolbox`, `script`, or `library`) for new software while preserving existing Classic Web (`manifest.json`) projects without silent conversion and keeping `render_html_preview` for lightweight inline HTML widgets.
   - `ActiveProjectRegistry` tracks per-thread active project state AND enforces **cross-conversation mutation ownership** (`assertWritableBy`) so one thread cannot overwrite another thread's active project.
3. **15 Native Loom Tools, Live Preview & Studio Handoff** ([assistant-tools.ts](../../src/runtime/assistant/assistant-tools.ts), [AssistantRenderer.tsx](../../src/apps/assistant/AssistantRenderer.tsx), [DeveloperStudioApp.tsx](../../src/apps/developer-studio/DeveloperStudioApp.tsx)):
   - Wired 15 Loom tools with Loom-first system instructions, bounded repair budgets (`maxRepairAttempts = 5`), `LoomAppPreviewCard` (real `SandboxFrame` + `HostBridge` + Rebuild / Install / `.tbapp` / Open in Studio), `LoomDiagnosticsCard`, and `launchArgs.projectSlug` handoff in Developer Studio.
4. **Context Management, Reliability & Performance** ([context-manager.ts](../../src/runtime/assistant/context-manager.ts), [AssistantApp.tsx](../../src/apps/assistant/AssistantApp.tsx), [assistant-client.ts](../../src/runtime/assistant/assistant-client.ts), [voice-client.ts](../../src/runtime/assistant/voice-client.ts), [AppManagerApp.tsx](../../src/apps/app-manager/AppManagerApp.tsx)):
   - Token-budgeted `buildManagedContext()` with stale tool-output compaction preserving `assistant(tool_calls) → tool` pairs.
   - Eliminated per-token `sdk.storage.set()` serialization via `updateThreadTransient()`; memoized `AssistantMessageRow`; progressive 40-message windowing; per-thread draft & `activeProjectSlug` persistence; per-round duplicate tool call guard; explicit `cancelled` trace states; `MAX_TOOL_ROUNDS = 14`; `kernel.perf` telemetry.

---

## 2. Genuine Bugs Discovered & Fixed During Audit & Acceptance

1. **Cross-conversation project mutation gap** *(Security/Isolation)*: Previously, Thread B could explicitly pass `project: "<thread-A-slug>"` to `loom_write_file` and modify Thread A's active project. **Fixed** with `ActiveProjectRegistry.assertWritableBy(threadId, projectPath)` while allowing read-only inspection and resuming unowned projects.
2. **Legacy Classic Web corruption risk** *(Compatibility/Security)*: Loom write/delete/rename tools could previously write `.loom` files into an existing Classic Web (`manifest.json`) folder. **Fixed** with `assertNotLegacyWebProject()`.
3. **Unconfirmed `overwrite: true` on `loom_create_project`** *(Security)*: **Fixed** in `isToolConfirmationRequired(toolName, sdk, rawArgs)` to require interactive approval whenever `overwrite: true`.
4. **Duplicate audio playback / post-cancel TTS race** *(Feature Integrity)*: Async token/TTS fetches in `voice-client.ts` could fall through to `speechSynthesis.speak()` after cancellation or superseding clicks. **Fixed** with a monotonic `speechGeneration` guard.
5. **Render AI gateway CORS header mismatch** *(Caught during live production header audit)*: Live `https://tlbox.app/api/assistant/v2/providers` allowlists `Content-Type, Authorization, X-Toolbox-Signature, X-Idempotency-Key, X-Turn-Id` (not `X-Request-Id`). **Fixed** in `assistant-client.ts` to send `X-Idempotency-Key` and `X-Turn-Id`.
6. **Mid-deploy partial VFS project directory & poisoned module-load promise** *(Caught during live `tlbox.app` deploy rollover)*: `createProject()` wrote files before loading `LoomLanguageService`, and a failed dynamic `import()` remained cached on `sharedServicePromise`. **Fixed** by fail-fast loading `getSharedLoomLanguageService()` before VFS writes and clearing `sharedServicePromise` on rejection.
7. **Confusing `"Gateway status check failed (HTTP 200)."` banner on static SPA preview** *(Caught during local browser acceptance)*: **Fixed** in `fetchAssistantProviderStatus()` to display `"Assistant AI service is not connected in this environment."` when non-JSON HTML is returned.
8. **Unhandled promise rejection in Tools Manager (`AppManagerApp.tsx`)** *(Caught during Guest browser acceptance)*: Clicking `Open` on Developer Studio as a Guest threw an uncaught rejection. **Fixed** by wrapping `handleLaunchApp()` and surfacing errors via `setActionError()`.
9. **Machine-specific `file:///Users/...` paths in committed docs** *(Caught in Section 1 repo audit)*: Replaced with portable repo-relative links across `docs/assistant/` and `docs/performance/`.
10. **CI cold lazy-load test timeout** *(Caught in GitHub Actions runs `52000193148` & `52003084259`)*: Added explicit timeouts on cold dynamic-import assertions in `assistant-evolution.test.tsx` and `system-apps.test.tsx`.

---

## 3. Security Findings & Verification

All security checks verified with automated regressions in [assistant-evolution.test.tsx](../../tests/integration/assistant-evolution.test.tsx):
- **Path & Unicode safety**: Rejects `..`, leading `/`, `:`, Windows drive paths (`C:\...`), ASCII control chars, and Unicode bidi overrides (`\u202E`).
- **Conversation isolation**: Thread B blocked from writing/deleting/renaming Thread A's active project; allowed read-only inspection and allowed to resume after Thread A switches away or closes.
- **Confirmation gates**: Interactive user confirmation enforced on `loom_delete_file`, `loom_install_app`, `loom_create_project` (`overwrite: true`), `write_file`, `linux_exec`, and `close_app`.
- **Privilege & sandbox boundaries**: `installBuiltApp()` blocks reserved `com.toolbox.*` IDs and `SYSTEM_ONLY_PERMISSIONS`; preview apps mount strictly inside `SandboxFrame` + `HostBridge`; `installDependencies()` rejects invalid package IDs and `path:../` traversal.
- **No leaked secrets or local credentials**: Confirmed via `git grep` across all new/modified files.

---

## 4. Test Suite, Benchmarks & CI Results

| Gate | Result | Status |
| --- | --- | --- |
| TypeScript (`npx tsc --noEmit`) | `0` errors | **Verified locally & in CI** |
| Vitest (`--exclude tests/integration/linux-environment.test.ts`) | **`47 passed \| 1 skipped` (48 files); `239 passed \| 9 skipped` (248 tests); `0` failures** *(6 tests in `assistant-evolution.test.tsx`, 5 in `assistant-ai.test.tsx`, 10 in `system-apps.test.tsx`)* | **Verified locally & in CI (`52008801995`, 52s)** |
| Production Build (`npm run build`) | Passed (`16.52s`) | **Verified locally & in CI (`52008801995`, 1m20s)** |
| Entry JS / Entry CSS (`dist/`) | **`825.73 KB`** (`255.01 KB` gzip) / **`78.33 KB`** (`18.12 KB` gzip) | **PASS** (zero boot regression) |
| `assistant:context-build-160-msgs` | **`0.094 ms` median** (`0.356 ms` p95; budget `<= 25 ms`) | **PASS (CI-gated)** |
| `assistant:loom-build-and-test` | **`0.420 ms` median** (`1.620 ms` p95; budget `<= 80 ms`) | **PASS (CI-gated)** |
| `vfs:write-50-files` | **`0.242 ms` median** (`<= 120 ms` budget) | **PASS (CI-gated)** |
| `loom-ls:incremental-edit-1-of-20-files` | **`0.266 ms` median** (`<= 50 ms` budget) | **PASS (CI-gated)** |
| Standalone Loom CLI (`npm run loom:verify`) | Passed on **Ubuntu Node 20 (`26s`)**, **Ubuntu Node 22 (`30s`)**, **Windows Node 22 (`1m11s`)**, **macOS (`53s` in `52000193148` + local `darwin/arm64`)** | **Verified in 3-OS CI & locally** |
| Package boundary isolation checks | `0` violations | **Verified locally & in CI** |

*(Pre-existing skipped/excluded tests: `tests/integration/daytona-linux.test.ts` — 9 skipped requiring `DAYTONA_API_KEY`; `tests/integration/linux-environment.test.ts` — excluded matching CI, requiring local Docker.)*

---

## 5. Real Browser & Live Production Smoke Test Results

### Local Production Bundle (`http://127.0.0.1:4173`, real browser)
- **Desktop Mode boot**: `42.2 ms` total boot (`FCP/LCP 140 ms`, `0` long tasks, `13.81 MB` initial JS heap) verified live in **System Monitor → Performance**.
- **Assistant**: Local instant answer (`15% of 240 = 36`), per-thread draft preservation (`Draft check` survived `New chat` + thread switch), `Use Browser` toggle, and Guest authorization gate on Developer Studio verified.

### Live Production (`https://tlbox.app` & `https://tlbox.app/registry`, real browser + HTTP checks)
- **Live Edge & Registry HTTP Checks**:
  - `GET https://tlbox.app/` → `HTTP/2 200` (serving `-86.9%` `78.33 KB` CSS bundle).
  - `GET https://tlbox.app/api/loom-registry/v1/health` → `HTTP/2 200` (`environment: "production"`).
  - `GET https://tlbox.app/api/loom-registry/v1/packages` (unauthenticated) → `HTTP/2 200`, `cache-control: public, max-age=15, stale-while-revalidate=60`.
  - `GET https://tlbox.app/api/loom-registry/v1/packages` (with `Authorization`) → `HTTP/2 200`, `cache-control: no-store`.
  - `GET https://tlbox.app/api/assistant/v2/providers` → `HTTP/2 200`, `{"providers":[],"canSelect":false,"available":true}` (Render origin).
  - `https://tlbox.app/registry` → `HTTP/2 200`, rendered cleanly with **0 console errors**.
- **Live Browser Verification (signed in as `MA`, 0 post-update console errors)**:
  - **Assistant Live Loom Tools**: Live model (`OpenAI · gpt-6-luna`, `931 ms` / `974 ms`) invoked real Loom tools (`Creating Loom project`, `Listing projects`, `Inspecting project`, `Reading Loom source`), persisting `/home/Projects/smoke-counter` in VFS (later confirmed visible in Developer Studio's `Open Project` dialog). Subsequent live `/api/assistant/v2/chat` requests returned upstream **`HTTP 503`** (`The Assistant could not get a response. Your message is saved; try again shortly.`), which Assistant surfaced cleanly without losing messages or hanging.
  - **Developer Studio (`Web` & `Loom` modes)**:
    - Classic Web mode (`HTML`/`CSS`/`JS` + live preview iframe) verified working.
    - Native Loom mode verified end-to-end: `Worker: Ready` (`0 err / 0 warn`) → **`Test`** (`1/1 passed`, `1.2 ms`) → **`Build & Run`** (`17.1 KB`, `1.3 ms`, interactive `SandboxFrame` `Increment` updated `Current value: 0` → `1`) → **`Install Locally`** (`Installed Loom app starter-app v0.1.0 locally.`, desktop notification delivered).

---

## 6. Outstanding Blockers & Externally Dependent Items

1. **Upstream Render AI Gateway `HTTP 503`**: Live `POST https://tlbox.app/api/assistant/v2/chat` returned intermittent upstream `HTTP 503` after the initial live Loom tool-calling turns. Complete end-to-end live-LLM generation on `tlbox.app` depends on upstream Render AI provider health/quota recovery; the entire client-side Assistant–Loom pipeline (create → error → diagnostics → repair → build → `SandboxFrame` preview → rebuild → install → Developer Studio handoff) is verified in both Vitest (`assistant-evolution.test.tsx`) and live Developer Studio on `https://tlbox.app`.
2. **Pre-existing Supabase RPC 404 (non-blocking)**: `POST .../rest/v1/rpc/tool_visibility` returns `404` on boot because the optional RPC function is not deployed in Supabase; does not block Assistant or Loom functionality.
3. **Public npm publish of `@madselkie/loom@0.7.0`**: Remains externally blocked solely by missing `NPM_TOKEN` secret in GitHub (GitHub Release `loom-v0.7.0` and Homebrew/Scoop manifests are already live).
