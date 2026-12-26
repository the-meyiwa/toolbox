# Toolbox Assistant — Comprehensive Acceptance Matrix

**Last updated:** 2026-12-26  
**Scope:** Full-platform audit and completion pass across conversation lifecycle, message editing/branching, tool orchestration, payload budgets, multimodal/voice, persistent artifacts, Memory & Settings wiring, Loom/Studio interoperability, security, and real-browser QA.

Status legend:
- **Verified locally** — Proven by automated TypeScript checks, Vitest unit/integration suites, production build, performance budget benchmarks, or local real-browser execution against the production bundle (`dist/`).
- **Verified in CI** — Proven in GitHub Actions after push.
- **Verified in production** — Proven on `https://tlbox.app`.
- **Externally dependent** — Depends on live external AI providers, browser microphone hardware, or user-authenticated third-party services.

---

## 1. Conversation & Message Lifecycle

| Capability | Implementation | Verification Evidence | Status |
| --- | --- | --- | --- |
| New conversation creation, persistence & reload recovery | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-ai.test.tsx`, `assistant-platform-audit.test.tsx`, local browser QA | Verified locally |
| Conversation renaming & pinning | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-ai.test.tsx`, local browser QA | Verified locally |
| Conversation archiving & restoring (`Active` / `Archived` filter tabs) | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| Full-text conversation search (titles + message bodies) & `Recent` / `A–Z` sort | [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| Confirmed deletion for non-empty conversations (in-app dialog) | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| True in-place message editing (`Edit message` -> inline textarea `Save & Send` / `Cancel`, `Escape` / `Cmd+Enter`) | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| Conversation branching (`‹ 1 / 2 ›` switching preserving prefix/suffix UI + API history) | [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| Message actions: Copy, Delete turn, Retry (preserving attachments), Continue, Feedback (Helpful / Needs improvement), Save as artifact, Speak / Stop | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, `assistant-ai.test.tsx`, live `https://tlbox.app/` QA | Verified in production |
| Error card direct **Retry** / **Open Settings** / **Dismiss** without raw stack traces | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, local browser QA | Verified locally |
| Per-thread unsent draft preservation across thread switches | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-evolution.test.tsx` | Verified locally |

---

## 2. Agent Orchestration, Payload Budgets & Tool Lifecycle

| Capability | Implementation | Verification Evidence | Status |
| --- | --- | --- | --- |
| Multi-step Loom request payloads strictly under `OPENAI_MAX_BYTES` (`64,000` bytes) | [`context-manager.ts`](../../src/runtime/assistant/context-manager.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` multi-step Loom QA (`0x HTTP 503`) | Verified in production |
| Capability-scoped tool loading (dev turns exclude unrelated legacy domain schemas; non-dev turns pack within `22 KB`) | [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts) | `assistant-platform-audit.test.tsx`, `assistant-evolution.test.tsx`, CI `52019292137`, live `https://tlbox.app/` probe (`17.2–32.1 KB`) | Verified in production |
| Explicit tool lifecycle states (`queued`, `running`, `awaiting-confirmation`, `retrying`, `done`, `error`, `denied`, `cancelled`, `timed-out`) + `durationMs` | [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA | Verified in production |
| Per-tool execution timeout (`45s`, `DEFAULT_TOOL_TIMEOUT_MS`) | [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts) | `tsc`, `assistant-ai.test.tsx`, CI `52019292137` | Verified in CI |
| Server-enforced model routing (no redundant composer model selector) | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`server-assistant.js`](../../server-assistant.js) | `platform-refinement.test.tsx`, CI `52019292137`, live `/api/assistant/v2/providers` (`canSelect: false`) | Verified in production |
| Live multi-step AI completions via `https://tlbox.app/api/assistant/v2/chat` | [`assistant-client.ts`](../../src/runtime/assistant/assistant-client.ts), [`server-assistant.js`](../../server-assistant.js) | Authenticated live browser Loom QA on `https://tlbox.app/` (Turn 1: 4 Loom tools + live preview; Turn 2: 2 Loom tools; `0x HTTP 503`) | Verified in production |

---

## 3. Multimodal, Voice, Artifacts & Memory

| Capability | Implementation | Verification Evidence | Status |
| --- | --- | --- | --- |
| Composer file size (`<= 15 MB`) & binary allowlist validation with dismissible `role="alert"` | [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx` | Verified locally |
| Image thumbnail previews in composer & attachment preservation across edit/retry | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx) | `assistant-platform-audit.test.tsx` | Verified locally |
| Persistent VFS Artifacts (`/home/Documents/Artifacts/`): `save_artifact`, `list_artifacts`, `read_artifact`, editable `ArtifactCard` | [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts), [`AssistantRenderer.tsx`](../../src/apps/assistant/AssistantRenderer.tsx) | `assistant-platform-audit.test.tsx` | Verified locally |
| Inline **Assistant Memory** dialog (toggle `assistantLearns`, add fact, per-fact Forget via `withMindWrite`, Clear All) | [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`assistant-bridge.ts`](../../src/runtime/legacy-bridge/assistant-bridge.ts) | `assistant-platform-audit.test.tsx`, CI `52019292137`, live `https://tlbox.app/` QA (including reload persistence) | Verified in production |
| Settings → Assistant per-fact Forget (`×`) & live wiring of `assistantPersona`, `assistantVoice`, `assistantSpeechRate`, `assistantAutoSpeak`, `assistantOpenTo`, `assistantLearns` | [`SettingsApp.tsx`](../../src/apps/settings/SettingsApp.tsx), [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx), [`voice-client.ts`](../../src/runtime/assistant/voice-client.ts) | `assistant-platform-audit.test.tsx`, `assistant-ai.test.tsx`, `system-apps.test.tsx` | Verified locally |
| Voice playback monotonic `speechGeneration` guard (no duplicate or zombie audio) | [`voice-client.ts`](../../src/runtime/assistant/voice-client.ts) | `assistant-evolution.test.tsx` | Verified locally |
| Live microphone capture & remote `/api/assistant/tts` synthesis | [`voice-client.ts`](../../src/runtime/assistant/voice-client.ts) | Requires real browser mic permission & live TTS backend | Externally dependent |

---

## 4. Loom Development, Developer Studio & Security

| Capability | Implementation | Verification Evidence | Status |
| --- | --- | --- | --- |
| Loom create → write → check → test → build → preview → install → Studio handoff | [`loom-dev-env.ts`](../../src/runtime/assistant/loom-dev-env.ts), [`DeveloperStudioApp.tsx`](../../src/apps/developer-studio/DeveloperStudioApp.tsx) | `assistant-evolution.test.tsx`, `developer-studio-loom.test.tsx` | Verified locally |
| Cross-conversation project ownership isolation (`assertWritableBy`) & Classic Web write protection | [`loom-dev-env.ts`](../../src/runtime/assistant/loom-dev-env.ts), [`active-project-registry.ts`](../../src/runtime/assistant/active-project-registry.ts) | `assistant-evolution.test.tsx` | Verified locally |
| VFS path traversal, Unicode, dependency & artifact filename sanitization | [`loom-dev-env.ts`](../../src/runtime/assistant/loom-dev-env.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts) | `assistant-evolution.test.tsx`, `assistant-platform-audit.test.tsx` | Verified locally |
| Zero package architecture boundary violations across `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-registry` | `packages/*` | `git grep` boundary verification + `npm run loom:verify` | Verified locally |
| Performance budgets (`Entry JS <= 1,100 KB`, `Entry CSS <= 300 KB`, `assistantContextBuild <= 25 ms`, `assistantLoomBuildAndTest <= 80 ms`) | [`scripts/perf-benchmark.mjs`](../../scripts/perf-benchmark.mjs), [`docs/performance/after-assistant.json`](../performance/after-assistant.json) | `node scripts/perf-benchmark.mjs --samples 15 --check-budgets` | Verified locally |
