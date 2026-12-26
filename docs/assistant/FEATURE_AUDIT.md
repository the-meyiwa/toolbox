# Toolbox Assistant — Feature Integrity & Completeness Audit

**Date:** 2026-12-26  
**Scope:** End-to-end audit of every exposed Assistant capability, historical defect check, and fixes applied.

---

## 1. Feature Inventory & Classification

| Feature | Classification | Notes & Verification |
| --- | --- | --- |
| Text conversations & SSE streaming | **Fully operational** | Streamed via `/api/assistant/v2/chat` with `<thought>` parsing, provider metadata, `X-Idempotency-Key` / `X-Turn-Id`, and first-token telemetry. Verified in `assistant-ai.test.tsx` and `assistant-evolution.test.tsx`. |
| Conversation history, search, pin, rename, duplicate, export Markdown, delete | **Fully operational** | Persisted to `sdk.storage` (`assistant_threads_v3`) with thread draft preservation and progressive windowing for long threads. |
| Cloud conversation sync (authenticated users) | **Operational (requires Supabase auth)** | Debounced 2.5s sync via `fetchAssistantConversationsFromCloud` / `saveAssistantConversationToCloud`; gracefully no-ops for guest users. |
| Context & Mind memory integration | **Fully operational** | Upgraded with `buildManagedContext()` (active project injection, stale tool-output compaction, token budget enforcement) + legacy Mind profile & persona injection. |
| File uploads (device picker, paste, drag-and-drop) & Toolbox VFS picker | **Fully operational** | Images sent as `image_url` parts; text files capped at 12,000 chars; max 5 attachments per message. |
| VFS file search, read, write, mkdir, open-in-app | **Fully operational** | Enforces `sdk.fs` HostBridge permissions; `write_file` requires explicit confirmation. Verified in `assistant-ai.test.tsx`. |
| Loom application development (`create`, `inspect`, `edit`, `check`, `repair`, `build`, `test`, `run`, `preview`, `install`, `Studio handoff`) | **Fully operational** | Powered by canonical `LoomLanguageService` + `SandboxFrame` + `/home/Projects/<slug>` VFS. Verified end-to-end in `assistant-evolution.test.tsx`. |
| Legacy HTML/CSS/JS preview (`render_html_preview`) & Classic Web compatibility | **Fully operational** | Preserved intact; Classic Web `manifest.json` projects detected as `legacy-web` and never silently rewritten. |
| Inline rich renderers (SVG illustration, Chart, Task Plan, Store results, File results, Desktop snapshot) | **Fully operational** | SVG sanitized via `sanitizeSvg`; charts exportable to PNG. Verified in `platform-refinement.test.tsx`. |
| Remote Linux execution (`linux_exec`, Linux file search/read/write) | **Operational (requires Linux execution backend / auth)** | Confirmation-gated; honestly reports unavailable/unauthorized when offline. Verified in `assistant-ai.test.tsx`. |
| Live Chromium browser (`Use Browser` toggle, `browser_act`, `browser_extract`, `browser_screenshot`) | **Operational (requires `/api/browser` backend)** | Live SSE screencast + interactive Take Control verified with mocked backend in `assistant-ai.test.tsx`. |
| Legacy domain tools (`load_tools`, Mind, instant answers) | **Fully operational** | Zero-latency local instant answers and lazy-loaded legacy domain groups preserved without blocking initial streaming. |
| Developer Plugins tools & inline cards (Chess, Music, Graphics, Sketch) | **Fully operational** | Dynamic tool injection, confirmation gating, offline direct-intent fallback, and interactive plugin cards verified in `plugins-and-chess.test.tsx`. |
| Voice input (mic + Web Audio VAD + Whisper/SpeechRecognition) | **Operational (browser/mic & `/api/assistant/transcribe` dependent)** | MediaStream tracks, AudioContext, RAF, and timers cleaned up on stop/cancel/unmount. |
| Audio playback / TTS (`Speak` / `Stop`) | **Fully operational (defect fixed)** | **Fixed** monotonic `speechGeneration` race condition that could trigger overlapping audio or post-cancel `speechSynthesis.speak()`. Verified in `assistant-evolution.test.tsx`. |
| Generation cancellation (`Stop`) & error recovery | **Fully operational (defect fixed)** | Rolls back dangling `tool_calls`, marks interrupted traces as `cancelled`, and prevents aborted streams from reporting false `empty_stream` errors. |
| Model switching in UI | **Intentionally removed by design** | Gateway handles server-side model routing & fallback automatically (verified by `platform-refinement.test.tsx`). |

---

## 2. Historical Failure Checks & Confirmed Fixes

| Historical Issue | Audit Finding | Resolution |
| --- | --- | --- |
| **Duplicate audio playback / overlapping speech** | **Confirmed latent race** in `voice-client.ts`: async `getAccessToken()` / TTS fetch could complete after `stopAssistantSpeech()` or a second `speakAssistantText()` call and still fall through to `speechSynthesis.speak()`. | Added monotonic `speechGeneration` guard across all async checkpoints and cleared audio handlers on stop. Verified by regression test in `assistant-evolution.test.tsx`. |
| **Duplicate tool execution** | **Confirmed gap** in `AssistantApp.tsx`: identical tool calls returned in the same model round executed twice. | Added per-round `executedInRound` deduplication map keyed by `name::args`. Verified by regression test in `assistant-evolution.test.tsx`. |
| **Per-token storage write storm / streaming jank** | **Confirmed bottleneck**: `onDelta` and `onThinking` called `commitThreads()`, triggering `sdk.storage.set()` serialization of all threads on every single SSE token. | Added `updateThreadTransient()` for streaming deltas and extracted memoized `AssistantMessageRow` so completed messages never re-render while streaming. |
| **Interrupted traces stuck on "Running"** | **Confirmed edge case**: clicking `Stop` during a tool call left the trace badge showing `Running`. | Added explicit `'cancelled'` trace state updated cleanly on abort. |
| **Aborted stream misreported as `empty_stream`** | **Confirmed edge case** in `assistant-client.ts` when stream closed early on user abort. | Checked `signal?.aborted` before throwing `empty_stream`, throwing `AbortError` consistently. |
| **Assistant not loading / infinite loading** | **Not reproduced** in current codebase; `finally` block reliably clears `busyRef`, `abortRef`, and `streaming` state. | Preserved and verified across cancel, error, and timeout paths. |
