# Toolbox Assistant Architecture

**Status:** Implemented & Locally Verified  
**Primary Entry Point:** [AssistantApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/assistant/AssistantApp.tsx)  
**Runtime Core:** `src/runtime/assistant/`

---

## 1. System Boundary Separation

Toolbox maintains three distinct, cleanly decoupled subsystems that share one underlying Loom toolchain:

1. **Loom (`packages/lang-*`)**: The general-purpose programming language, compiler, standard library, Toolbox target adapter, language service, package registry client, and standalone CLI. Contains zero Assistant-specific or AI-only code.
2. **Developer Studio (`src/apps/developer-studio/`)**: The human-facing IDE (CodeMirror 6 editor, Worker language service, Explorer, Packages, Diagnostics/Tests/Permissions panels, and live `SandboxFrame` preview).
3. **Toolbox Assistant (`src/apps/assistant/` + `src/runtime/assistant/`)**: The conversational and software-development agent that orchestrates Toolbox capabilities and invokes the exact same Loom compiler/language-service and `/home/Projects/<slug>` VFS workspace as Developer Studio.

---

## 2. End-to-End Request Lifecycle

```text
User Input (text, files, voice, launchArgs.prompt, ask-assistant intent)
    ↓
AssistantApp (composer, attachments, per-thread draft preservation)
    ↓
Fast Paths (deterministic local instant answers; offline plugin direct intents)
    ↓
Context Manager (src/runtime/assistant/context-manager.ts)
  • System prompt + live desktop/registry snapshot
  • Active Loom/Legacy project state (ActiveProjectRegistry)
  • Mind memory & persona context
  • Token-budgeted history + older tool-output compaction
    ↓
Model Gateway Client (src/runtime/assistant/assistant-client.ts)
  • POST /api/assistant/v2/chat (Bearer auth + 401 refresh + X-Request-Id)
  • SSE parser (<thought> separation, provider meta, incremental tool_calls)
    ↓
Tool Router (src/runtime/assistant/assistant-tools.ts)
  • Per-round duplicate tool call guard
  • Interactive confirmation for destructive/elevated operations
  • Native Toolbox tools | Loom Dev Env | Plugin tools | Legacy tool bridge
    ↓
Development Orchestrator & Loom Dev Environment
  • development-orchestrator.ts (Loom-first backend selection, thread project tracking)
  • loom-dev-env.ts (lazy-loaded LoomLanguageService + /home/Projects/<slug> VFS)
    ↓
Sandboxed Preview & Developer Studio Handoff
  • AssistantRenderer.tsx (LoomAppPreviewCard -> real SandboxFrame + HostBridge)
  • launchApp('com.toolbox.studio', { mode, projectSlug })
    ↓
Batched Streaming UI + Turn/Round Persistence (sdk.storage + debounced cloud sync)
```

---

## 3. Core Modules

| Module | Responsibility |
| --- | --- |
| [AssistantApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/assistant/AssistantApp.tsx) | Thread management, memoized `AssistantMessageRow`, progressive long-conversation windowing, composer, attachments, voice toggle, streaming orchestration (`MAX_TOOL_ROUNDS = 14`), confirmation dialog, and persistence. |
| [AssistantRenderer.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/assistant/AssistantRenderer.tsx) | Streaming Markdown + KaTeX rendering and inline cards (`LoomAppPreviewCard`, `LoomDiagnosticsCard`, SVG, Chart, HTML preview, Task Plan, Store, Files, Linux exec, Live Browser, Image Gallery, Legacy & Plugin cards). |
| [assistant-client.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/assistant-client.ts) | Gateway health/warm endpoints, SSE streaming, `<thought>` tag state machine, `X-Request-Id` tracing, client first-token timing, and abort-safe cleanup. |
| [context-manager.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/context-manager.ts) | Token-budgeted context assembly, compaction of stale tool outputs while preserving `assistant(tool_calls) -> tool` pairing, active project injection, and task classification. |
| [development-orchestrator.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/development-orchestrator.ts) | Backend selection (`loom` default vs `legacy-web` preservation vs `legacy-inline` snippet) and per-thread `ActiveProjectRegistry`. |
| [loom-dev-env.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/loom-dev-env.ts) | `VfsLoomDevelopmentEnvironment` implementing `LoomDevelopmentEnvironment` over `/home/Projects/<slug>` and lazy-loaded `LoomLanguageService`. |
| [assistant-tools.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/assistant-tools.ts) | Unified tool schemas, confirmation policies, system prompt builder, and execution dispatch across Toolbox, Loom, plugins, and legacy bridge. |
| [voice-client.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/assistant/voice-client.ts) | Web Audio VAD + MediaRecorder + Web Speech API input and generation-guarded TTS playback (`speakAssistantText`, `stopAssistantSpeech`). |

---

## 4. Security Boundaries Preserved

* **VFS & Path Isolation**: All Assistant file access runs through `sdk.fs` (HostBridge `fs:read`/`fs:write` enforcement). `VfsLoomDevelopmentEnvironment` restricts all Loom project operations strictly under `/home/Projects/<slug>` and rejects `..`, absolute paths, and null bytes.
* **Confirmation Gates**: `linux_exec`, `write_file`, `close_app`, `loom_delete_file`, `loom_install_app`, and destructive legacy/plugin tools require explicit interactive user approval.
* **Sandboxed Execution**: Generated Loom Toolbox apps render inside `SandboxFrame` + `HostBridge` with strict iframe sandboxing and inferred manifest permissions — never directly in the host DOM.
* **Developer Studio Entitlements**: Handoff to `com.toolbox.studio` respects `sdk.system.entitlements.can('dev.studio.local')`.
