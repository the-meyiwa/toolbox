# Toolbox Assistant — Comprehensive Feature & Control Inventory

**Date:** 2026-12-26  
**Scope:** Complete end-to-end audit of every exposed Assistant control, workflow, integration, and setting — tracing each through its actual runtime execution pathway.

---

## 1. Interactive Controls & Capabilities Audit

| Control / Capability | Execution Pathway | Status | Notes & Improvements Completed |
| --- | --- | --- | --- |
| New conversation (`New chat` / `Thread -> New Thread`) | `createNewThread()` -> `sdk.storage.set` | **Complete and reliable** | Saves unsent draft of current thread, resets legacy tool groups, aborts active stream cleanly. |
| Conversation search (`Search conversations`) | `sortAndFilterThreads()` | **Complete and reliable** | Upgraded from title-only search to search across both thread titles and message contents. |
| Conversation Archive / Restore (`Active` / `Archived` tabs + menu) | `toggleArchiveThread()` | **Complete and reliable** | **Completed**: threads archive cleanly with live badge count, restore cleanly, and switch away if active. |
| Conversation Sort (`Recent` / `A–Z`) | `sortAndFilterThreads()` | **Complete and reliable** | **Completed**: pinned threads remain prioritized above sort order. |
| Conversation Delete | `requestDeleteThread()` -> `Dialog` -> `deleteThread()` | **Complete and reliable** | **Completed**: confirmation dialog required for non-empty conversations; clears project ownership & drafts. |
| Rename / Pin / Duplicate / Copy Text / Download Markdown | Context menu -> `commitThreads()` | **Complete and reliable** | Persisted immediately and synced to cloud when authenticated. |
| User Message Edit (`Edit message` pencil) | `prepareUserMessageEdit()` -> inline editor -> `runPrompt()` | **Complete and reliable** | **Fixed critical defect**: previously copied text to composer and created a duplicate message. Now edits the actual message in place, preserves attachments, truncates obsolete downstream messages, saves the previous branch, and regenerates cleanly. |
| Conversation Branch Switcher (`‹ 1/2 ›`) | `switchMessageBranch()` | **Complete and reliable** | **Completed**: lets users explore alternate edited branches while preserving both `uiMessages` and `apiMessages`. |
| User / Assistant Message Delete | `deleteMessageFromThread()` | **Complete and reliable** | **Completed**: removes user turn + paired assistant reply cleanly without breaking `tool_calls` pairing. |
| Assistant Message Actions (`Copy`, `Speak/Stop`, `Save`, `Continue`, `Retry`, `Helpful/Needs improvement`) | `AssistantMessageRow` callbacks | **Complete and reliable** | **Completed**: added `Save` (to `/home/Documents/Artifacts`), `Continue`, and persisted feedback toggles; `Retry` restores original attachments. |
| Error Message Card (`Retry`, `Open Settings`, `Dismiss`) | `handleRetryError()` | **Complete and reliable** | **Completed**: one-click `Retry` re-runs the failed turn without retyping. |
| Composer (`Enter`, `Shift+Enter`, auto-resize, paste, drag-drop, drafts) | `AssistantApp.tsx` | **Complete and reliable** | Preserves per-thread drafts across navigation; prevents duplicate submits via `busyRef`. |
| Attachment Upload & Toolbox VFS Picker | `validateAttachmentFile()`, `addFilesAsAttachments()`, `attachFromToolboxFile()` | **Complete and reliable** | **Completed**: validates file sizes (10 MB images, 2 MB text) and rejects unsupported binaries with clear inline alert + image thumbnail previews. |
| Live Browser Toggle (`Use Browser`) & Chromium Cards | `browser_act`, `browser_extract`, `browser_screenshot` -> `LiveBrowserCard` | **Operational (requires `/api/browser` backend)** | Live SSE screencast + Take Control verified with mocked backend. |
| Assistant Memory Dialog (`Assistant Memory` composer button) | `listAssistantMemoryFacts`, `rememberAssistantFact`, `forgetAssistantFact` | **Complete and reliable** | **Completed**: inspect, toggle `assistantLearns`, add, forget individual facts, or clear all inside Assistant and Settings. |
| Persistent Artifacts (`save_artifact`, `list_artifacts`, `read_artifact`, `ArtifactCard`) | `/home/Documents/Artifacts/` in VFS | **Complete and reliable** | **Completed**: inline view, edit, save back to VFS, copy, download, and open in Toolbox apps. |
| Loom Development Workflow (15 Loom tools + `LoomAppPreviewCard` + `LoomDiagnosticsCard`) | `VfsLoomDevelopmentEnvironment` -> canonical `LoomLanguageService` + `SandboxFrame` | **Complete and reliable** | Zero duplicate compiler, cross-conversation isolation, bounded repair budgets, zero-copy Developer Studio handoff. |
| Classic Web Compatibility (`manifest.json` projects) | `selectDevelopmentBackend()` + `assertNotLegacyWebProject()` | **Complete and reliable** | Preserves existing Classic Web projects without silent rewriting. |
| Voice Input (mic + VAD + Whisper/SpeechRecognition) | `RebirthVoiceInputSession` | **Operational (requires mic permission & `/api/assistant/transcribe`)** | Full MediaStream, AudioContext, RAF, and timer cleanup on cancel/unmount. |
| Voice Output / TTS (`Speak` / `Stop` / `assistantAutoSpeak`) | `speakAssistantText()` / `stopAssistantSpeech()` | **Complete and reliable** | **Completed**: wired `assistantVoice`, `assistantSpeechRate`, and `assistantAutoSpeak` from Settings + monotonic `speechGeneration` race guard. |
| Settings -> Assistant (`Persona`, `Voice`, `Speech rate`, `AutoSpeak`, `Learns`, `OpenTo`, `Remembered Facts`) | `sdk.system.settings` -> `AssistantApp.tsx` | **Complete and reliable** | **Fixed disconnected controls**: all settings now drive real Assistant runtime behavior; added per-fact delete in Settings. |
| UI Model / Mode Selector in Composer | Server-side automatic routing in `server-assistant.js` | **Intentionally omitted** | Server gateway enforces per-account provider policy (`canSelect: false`) and automatic complexity/light/quick routing; omitting a redundant composer selector avoids non-functional UI and preserves `platform-refinement.test.tsx`. |
| Live Remote AI Gateway (`POST /api/assistant/v2/chat`) | Cloudflare Worker -> Render `server-assistant.js` | **Operational (gateway 64 KB payload root cause fixed client-side; upstream provider health external)** | Diagnosed live Turn-2 HTTP 503 as `OPENAI_MAX_BYTES` (`64 KB`) overflow when Loom + legacy tool schemas combined; fixed client context/tool byte budgets so multi-step Loom turns stay strictly under `64 KB`. |
