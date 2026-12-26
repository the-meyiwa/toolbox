# Toolbox Assistant — Comprehensive Platform Evolution Report

**Date:** 2026-12-26  
**Scope:** Full-system audit, defect resolution, capability completion, security hardening, and real-browser verification of Toolbox Assistant.

---

## 1. Complete Feature & Control Inventory

Every interactive control across the Assistant sidebar, header, message list, composer, inline cards, Memory dialog, and Settings → Assistant panel was audited through its actual runtime execution pathway. The full control-by-control matrix is documented in [`COMPREHENSIVE_FEATURE_AUDIT.md`](./COMPREHENSIVE_FEATURE_AUDIT.md).

---

## 2. Key Deficiencies Identified

1. **Multi-step Loom HTTP 503 root cause (`OPENAI_MAX_BYTES = 64,000`):** `DEFAULT_MAX_CONTEXT_CHARS` (`72,000`) combined with loading up to 72 legacy domain tool schemas alongside 15 Loom tools caused multi-round Loom turns to exceed `server-assistant-policy.js`'s `64,000`-byte cap, causing `paidRequestFits()` to skip OpenAI and fail over to unavailable providers (`HTTP 503`).
2. **Broken message editing semantics:** Clicking **Edit message** previously copied text into the bottom composer and sent a new turn rather than editing the original message, truncating stale downstream turns, or creating navigable conversation branches.
3. **Incomplete conversation & message management:** No archiving/restoration, no `Recent`/`A–Z` sorting, no full-text message search, no delete confirmation for non-empty threads, no direct **Retry** on error cards, no **Continue** or **Feedback** actions, no **Save as artifact** message action, and no per-turn deletion.
4. **Unvalidated file attachments:** Composer accepted oversized or unsupported binary files without user feedback and lacked image thumbnail previews.
5. **Ephemeral outputs without persistent Artifact workflows:** No VFS-backed `save_artifact` / `list_artifacts` / `read_artifact` tools or inline editable `ArtifactCard`.
6. **Disconnected Settings & opaque Memory:** `assistantPersona`, `assistantVoice`, `assistantSpeechRate`, `assistantAutoSpeak`, `assistantOpenTo`, and `assistantLearns` existed in Settings but were ignored by `AssistantApp.tsx`; users could not inspect, add, or individually forget remembered Mind facts from Assistant.
7. **Real-browser Mind transaction bug caught during browser QA:** `forgetAssistantFact()` initially called `forgetMindEntity()` outside `withMindWrite()`, which silently failed in real browsers (`browserRuntime() === true`) due to Mind's IndexedDB transaction guard.

---

## 3. Features Completed

- **True In-Place Message Editing & Branching** ([`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)): Inline textarea editing (`Save & Send` / `Cancel`, `Escape` / `Cmd+Enter`), active-generation cancellation, attachment preservation, downstream truncation, and navigable `‹ 1 / 2 ›` conversation branches that keep UI messages and API history paired.
- **Complete Thread Lifecycle & Message Controls** ([`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)): `Active` / `Archived` tabs, `Recent` / `A–Z` sort toggle, full-text search across titles and messages, Archive/Restore, in-app confirmation modal before deleting non-empty conversations, error-card direct **Retry**, assistant **Continue**, **Helpful / Needs improvement** feedback toggles, **Delete turn**, and **Save as artifact**.
- **Capability-Scoped Payload Budgeting & Tool Timeouts** ([`context-manager.ts`](../../src/runtime/assistant/context-manager.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts)): `DEFAULT_MAX_CONTEXT_CHARS = 36_000`, `6_000`-char recent tool output cap (`900` chars older), dev-turn schema scoping, `22 KB` non-dev legacy schema cap, `45s` per-tool execution timeout (`timed-out`), and `durationMs` traces.
- **Multimodal Composer Validation & Persistent Artifacts** ([`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts), [`AssistantRenderer.tsx`](../../src/apps/assistant/AssistantRenderer.tsx)): `15 MB` size & format validation with dismissible `role="alert"` banner, image thumbnail previews, `/home/Documents/Artifacts/` persistence (`save_artifact`, `list_artifacts`, `read_artifact`), and editable `ArtifactCard`.
- **Transparent Memory & Real Settings Integration** ([`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`SettingsApp.tsx`](../../src/apps/settings/SettingsApp.tsx), [`assistant-bridge.ts`](../../src/runtime/legacy-bridge/assistant-bridge.ts), [`voice-client.ts`](../../src/runtime/assistant/voice-client.ts)): Inline **Assistant Memory** dialog, per-fact Forget via `withMindWrite` in both Assistant and Settings, and live wiring of all six Assistant Settings keys.

---

## 4. Bugs Fixed

- Fixed multi-step Loom `HTTP 503` payload overflow exceeding `OPENAI_MAX_BYTES` (`64,000` bytes).
- Fixed per-fact `forgetAssistantFact()` failing silently in real browsers by executing `forgetMindEntity()` inside `mind.withMindWrite()` and awaiting `clearAssistantMemory()`.
- Fixed **Edit message** to revise messages in place with conversation branches instead of duplicating turns in the composer.
- Fixed retry losing original user attachments by passing the preceding user message's attachments on retry.
- Fixed disconnected Settings controls (`assistantPersona`, `assistantVoice`, `assistantSpeechRate`, `assistantAutoSpeak`, `assistantOpenTo`, `assistantLearns`).
- Fixed TypeScript strictness errors discovered during compilation (`Icon` name, typed `AssistantThread[]` narrowing, store fallback typing).

---

## 5. Architectural & Security Improvements

- Extracted pure, unit-testable conversation/branching/validation state transitions into [`src/runtime/assistant/conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts) without creating duplicate registries, compilers, or runtimes.
- Preserved strict package isolation (`0` violations in `packages/lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-registry`).
- Preserved all runtime security boundaries: cross-conversation project ownership (`assertWritableBy`), Classic Web write protection, VFS/artifact path sanitization, destructive action confirmations, sandbox CSP, and server-enforced AI routing policy.

---

## 6. Verification, CI & Production Release Results

### Release Commits (Pushed to `origin/main`)

| Commit | Scope |
| --- | --- |
| `389c83f2` | `feat(assistant): cap multi-step Loom payloads under 64 KB, add artifact tools, conversation store, voice & Mind transaction bridge` |
| `bfef912c` | `feat(assistant): add in-place editing, branching, archive/search/sort, Memory manager, editable ArtifactCard & live Settings wiring` |
| `f40464a8` | `test(assistant): add platform audit integration tests for branching, artifacts, payload caps & Mind forget` |
| `98170022` | `docs(assistant): publish comprehensive platform audit, architecture, acceptance & performance reports` |

### GitHub Actions CI (Verified in CI)

- **Workflow Run:** [`52019292137`](https://github.com/the-meyiwa/toolbox/actions/runs/52019292137) on commit `98170022` — **PASSED (7/7 jobs green)**:
  - `TypeScript & Package Isolation` — success
  - `Unit, Integration & Registry Security Tests` — success
  - `Production Build & Performance Budgets` — success
  - `Standalone Loom CLI (ubuntu-latest, Node 20)` — success
  - `Standalone Loom CLI (ubuntu-latest, Node 22)` — success
  - `Standalone Loom CLI (macos-latest, Node 22)` — success
  - `Standalone Loom CLI (windows-latest, Node 22)` — success

### Automated Local Verification

- **TypeScript (`npx tsc --noEmit`):** 0 errors.
- **Vitest Suite (`NODE_OPTIONS='--no-experimental-webstorage' npx vitest run --exclude tests/integration/linux-environment.test.ts`):** **48 passed, 1 skipped (49 test files)**; **244 passed, 9 skipped (253 tests)** (pre-existing skipped suite: `tests/integration/daytona-linux.test.ts` which requires live Daytona credentials; `linux-environment.test.ts` remains excluded on non-Linux hosts).
- **Production Build (`npm run build`):** Succeeded cleanly.
- **Standalone Loom CLI (`npm run loom:verify`):** `CLEANROOM_STANDALONE_OK`.
- **Package Boundary Isolation:** 0 violations across `packages/lang-core`, `lang-stdlib`, `lang-codegen-js`, and `lang-registry`.

### Production Deployment & Live Render AI Gateway Verification (`https://tlbox.app/`)

- **Deployed Bundle Confirmed:** `https://tlbox.app/` serves `assets/index-BhtaQDf5.js` and `assets/AssistantApp-C1la80Wx.js` (verified live strings: `Assistant Memory`, `Previous revision`, `Restore from archive`, `Save & Send`, `save_artifact`).
- **Gateway Health & Auth Boundary:**
  - `GET https://tlbox.app/api/assistant/v2/providers` → `HTTP 200` (`{"providers":[],"canSelect":false,"available":true}`).
  - `GET https://tlbox.app/api/loom-registry/v1/health` → `HTTP 200` (`ok: true`, `environment: "production"`).
  - Unauthenticated multi-step Loom probes to `POST https://tlbox.app/api/assistant/v2/chat` confirmed payload budgets remain strictly under `OPENAI_MAX_BYTES` (`64,000` bytes): Round 1 (`17,235` bytes), Round 2 with tool results (`19,728` bytes), and Round 3 compacted 10-turn Loom session (`32,127` bytes), while properly enforcing `HTTP 401` (`Sign in to Toolbox to use the Assistant.`).
- **Authenticated Live Production Multi-Step Loom Test (`https://tlbox.app/`, signed in as `madselkie`):**
  - **Turn 1** (`"Create a small Loom app named prod-counter-test with a counter state and increment button, check it with loom_check, and build it with loom_build_app."`): Completed cleanly across **4 Loom tool calls** (`Creating Loom project` 12 ms → `Reading Loom source` 3 ms → `Checking compilation` 9 ms → `Building application` `16.1 KB` in `0.9 ms`) with live preview rendered and **`0x HTTP 503`** errors.
  - **Turn 2** (`"Add a Reset button to prod-counter-test and re-run loom_check."`): Completed cleanly across **2 Loom tool calls** (`Reading Loom source` 5 ms → `Checking compilation` 5 ms, `0 errors, 0 warnings`) with **`0x HTTP 503`** errors.
  - **Conclusion:** The context-size cap (`36,000` chars), tool-output bounding (`6,000` / `900` chars), and dev-turn capability-scoped tool loading resolved the observed live Render AI gateway `HTTP 503` behaviour under realistic multi-step Loom workloads.
- **Authenticated Live Production UI Verification (`https://tlbox.app/`):**
  - **Conversation editing & branching:** In-place edit (`25% of 400` → `50% of 400`), `2 / 2` and `1 / 2` revision switching verified cleanly.
  - **Message actions & artifact persistence:** **Copy** (`Copied`), **Helpful** feedback (`aria-pressed="true"`), and **Save as artifact** (`Saved`) verified cleanly.
  - **Assistant Memory management:** Added two facts, individually forgot one via `withMindWrite`, reloaded `https://tlbox.app/`, verified remaining fact persisted while forgotten fact stayed deleted, and cleaned up.
  - **Thread lifecycle:** `Active` / `Archived` tabs, `Recent` / `A–Z` sort toggle, conversation search, Archive → Restore, and in-app **Delete conversation** confirmation modal all verified cleanly with **zero uncaught console errors**.

### Performance Budgets ([`docs/performance/after-assistant.json`](../performance/after-assistant.json))

| Metric | Measured | Budget | Status |
| --- | --- | --- | --- |
| Entry JS (`rawKb` / `gzipKb`) | `825.78 KB` / `255.02 KB` | `<= 1,100 KB` | PASS |
| Entry CSS (`rawKb` / `gzipKb`) | `78.33 KB` / `18.12 KB` | `<= 300 KB` | PASS |
| `assistantContextBuild` (160 msgs, median / p95) | `0.110 ms` / `0.516 ms` | `<= 25 ms` | PASS |
| `assistantLoomBuildAndTest` (median / p95) | `0.440 ms` / `2.011 ms` | `<= 80 ms` | PASS |
| `loom20ModCompile` (median / p95) | `0.834 ms` / `1.462 ms` | `<= 150 ms` | PASS |
| Memory stability (50 cycles heap delta) | `-5.42 MB` | `<= 25 MB` | PASS |

---

## 7. Remaining Limitations & Non-Blocking Notes

- **Voice hardware & remote TTS/STT:** Live microphone capture and remote `/api/assistant/tts` audio synthesis remain externally dependent on browser microphone permissions and upstream audio provider availability; playback cancellation and Settings wiring are verified locally.
- **Pre-existing background RPC 404 (unrelated to Assistant):** Desktop load logs `POST https://ssoruyruzbvgyondxlgj.supabase.co/rest/v1/rpc/tool_visibility -> HTTP 404` when the optional Supabase RPC is not deployed; does not affect Assistant functionality.
- **Minor visual polish note:** Opening the sidebar `Chat options` popover extends slightly over the left edge of the main pane when an error banner is visible; non-blocking.
- **Pre-existing external test skips:** `tests/integration/daytona-linux.test.ts` (9 tests) requires Daytona API credentials and remains intentionally skipped; `tests/integration/linux-environment.test.ts` is Linux-host-specific.
- **Deployment status:** **Released and verified in production** on `https://tlbox.app/` (CI run `52019292137` passed 7/7 jobs).

---

## 8. Documentation Suite

- [`docs/assistant/COMPREHENSIVE_FEATURE_AUDIT.md`](./COMPREHENSIVE_FEATURE_AUDIT.md)
- [`docs/assistant/CONVERSATION_SYSTEM.md`](./CONVERSATION_SYSTEM.md)
- [`docs/assistant/AGENT_ORCHESTRATION.md`](./AGENT_ORCHESTRATION.md)
- [`docs/assistant/TOOL_ECOSYSTEM.md`](./TOOL_ECOSYSTEM.md)
- [`docs/assistant/MULTIMODAL_AND_VOICE.md`](./MULTIMODAL_AND_VOICE.md)
- [`docs/assistant/ARTIFACTS_AND_FILES.md`](./ARTIFACTS_AND_FILES.md)
- [`docs/assistant/SECURITY_AND_PRIVACY.md`](./SECURITY_AND_PRIVACY.md)
- [`docs/assistant/ACCEPTANCE_MATRIX.md`](./ACCEPTANCE_MATRIX.md)
- [`docs/assistant/PLATFORM_EVOLUTION_REPORT.md`](./PLATFORM_EVOLUTION_REPORT.md)
