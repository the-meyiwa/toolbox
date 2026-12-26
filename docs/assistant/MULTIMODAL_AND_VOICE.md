# Toolbox Assistant — Multimodal, Attachments & Voice Systems

**Status:** Implemented & verified locally  
**Primary files:**
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)
- [`src/runtime/assistant/conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts)
- [`src/runtime/assistant/voice-client.ts`](../../src/runtime/assistant/voice-client.ts)
- [`src/apps/settings/SettingsApp.tsx`](../../src/apps/settings/SettingsApp.tsx)
- [`tests/integration/assistant-platform-audit.test.tsx`](../../tests/integration/assistant-platform-audit.test.tsx)

---

## 1. File & Image Attachment Pipeline

### 1.1 Validation Contract

All user-selected device files pass through [`validateAttachmentFile()`](../../src/runtime/assistant/conversation-store.ts) before entering composer state:

| Rule | Limit / Behaviour | User Feedback |
| --- | --- | --- |
| Maximum file size | `15 MB` (`MAX_ATTACHMENT_BYTES`) | Inline dismissible `role="alert"` banner naming the file and size limit |
| Supported image formats | `image/*` (`png`, `jpg`, `jpeg`, `webp`, `gif`, `svg`, `avif`) | Rendered as inline thumbnail preview in the composer strip + multimodal `image_url` data URL payload |
| Supported document/text formats | `.txt`, `.md`, `.json`, `.csv`, `.tsv`, `.loom`, `.js`, `.ts`, `.tsx`, `.jsx`, `.html`, `.css`, `.xml`, `.yaml`, `.yml`, `.sql`, `.py`, `.sh`, `.toml`, `.ini`, `.env`, `.log`, `.pdf`, `.docx`, `.xlsx` | UTF-8 text content read directly (bounded at `250 KB` per text payload) and attached to prompt context |
| Unsupported binaries | `.exe`, `.dmg`, `.zip`, `.bin`, unknown `application/octet-stream`, etc. | Rejected cleanly with actionable inline alert; composer remains usable |
| Toolbox VFS picker | Attach files directly from `/home/...` | Reads UTF-8 or base64 image data directly from the active VFS instance |

### 1.2 Attachment Lifecycle Across Revisions

- **Inline thumbnails & removal:** Every attached image displays a live thumbnail in the composer strip with an accessible remove button (`Remove <filename>`).
- **Drag-and-drop & paste:** Dropping files onto the chat area or pasting images from the clipboard routes through the same validator.
- **Edit & Retry preservation:** Editing a user message in place (`prepareUserMessageEdit`) or retrying an assistant response preserves the original turn's `attachments` array so multimodal context is never silently dropped.

---

## 2. Voice Input (Speech-to-Text)

Voice recording is implemented in [`src/runtime/assistant/voice-client.ts`](../../src/runtime/assistant/voice-client.ts) and surfaced via the composer microphone control:

1. **Primary path (MediaRecorder + Web Audio VAD):** Captures audio using `navigator.mediaDevices.getUserMedia`, computes RMS energy via `AudioContext` / `AnalyserNode` for live waveform feedback, and sends recorded audio to `/api/assistant/transcribe` (Whisper/backend STT).
2. **Fallback path:** Falls back cleanly to browser `SpeechRecognition` / `webkitSpeechRecognition` when backend transcription is unavailable.
3. **Controls & state:** Clear active recording indicator, manual stop/cancel, microphone permission error reporting, and automatic cleanup of media tracks on stop, unmount, or conversation switch.

---

## 3. Voice Output (Text-to-Speech) & Settings Integration

Text-to-Speech is implemented in [`speakAssistantText()`](../../src/runtime/assistant/voice-client.ts) and wired directly to the canonical Settings store (`sdk.system.settings.store`):

| Setting Key | UI Location | Runtime Effect |
| --- | --- | --- |
| `assistantVoice` | Settings → Assistant → Voice | Passed as `voice` to `/api/assistant/tts` and matched against `speechSynthesis.getVoices()` for browser fallback |
| `assistantSpeechRate` | Settings → Assistant → Speech Speed | Passed as `rate` (`0.5`–`2.0`) to TTS playback (`audio.playbackRate` / `SpeechSynthesisUtterance.rate`) |
| `assistantAutoSpeak` | Settings → Assistant → Auto-speak responses | Automatically speaks completed assistant replies when enabled (suppressed on cancelled or failed turns) |

### Concurrency & Cancellation Guarantees

- A monotonic `speechGeneration` token guards all asynchronous TTS playback setup (`fetch('/api/assistant/tts')`, audio decode, `audio.play()`).
- Calling `stopAssistantSpeech()` (via the message **Stop** button, starting a new message, switching conversations, editing a message, or cancelling generation) increments `speechGeneration`, pauses and revokes active `HTMLAudioElement` blobs, and cancels `window.speechSynthesis`.
- Late-resolving TTS responses from a superseded generation are discarded immediately so duplicate or zombie audio playback cannot occur.

---

## 4. Verification Status

| Capability | Verification |
| --- | --- |
| Attachment size/type validation & inline alert | Verified locally (`assistant-platform-audit.test.tsx`) |
| Attachment preservation on in-place edit & retry | Verified locally (`assistant-platform-audit.test.tsx`) |
| `assistantVoice` / `assistantSpeechRate` / `assistantAutoSpeak` wiring | Verified locally (`tsc`, `assistant-ai.test.tsx`, `assistant-platform-audit.test.tsx`) |
| Monotonic `speechGeneration` cancellation & no duplicate audio | Verified locally (`assistant-evolution.test.tsx`) |
| Live microphone hardware & remote `/api/assistant/tts` audio synthesis | Externally dependent (requires browser mic permission & live gateway audio provider) |
