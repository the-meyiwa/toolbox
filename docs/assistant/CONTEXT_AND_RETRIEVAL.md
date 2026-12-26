# Toolbox Assistant 2.0 — Context Engineering & Retrieval

**Primary files:**
- [`src/runtime/assistant/context-manager.ts`](../../src/runtime/assistant/context-manager.ts)
- [`src/runtime/assistant/intent-engine.ts`](../../src/runtime/assistant/intent-engine.ts)
- [`src/runtime/assistant/assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts)

---

## 1. Context Prioritization Hierarchy

`buildManagedContext()` constructs every model payload in strict priority order while guaranteeing multi-step Loom requests remain well under `OPENAI_MAX_BYTES` (`64,000` bytes; verified worst-case 12-turn Loom payload: `37,118` bytes):

1. **System prompt (intent-scoped):** Compact 3-line prompt for non-tool turns; focused Loom prompt without the 60-app catalog for Loom development turns; full environment state only when system/app interaction requires it.
2. **Current user constraints & resolved references:** Explicit negative/format constraints (`"Don't search the web this time"`, `"Keep responses concise"`) and deterministic reference bindings (`"it"` -> `/home/Documents/Artifacts/design-doc.md`, `"the second option"` -> Option #2 text, `"where we stopped"` -> interrupted `ActiveTaskRef`).
3. **Capability disambiguation guidance:** Concise overlap rules emitted only when relevant.
4. **Active task continuity state:** Active goal, completed steps, and remaining steps (omitted once completed).
5. **Active project & saved artifacts:** Active Loom/Classic Web project metadata (`files`, `changedFiles`, last check/build/test status) and active `/home/Documents/Artifacts/` entries (omitted on trivial small talk).
6. **Relevant persistent preferences (Mind):** Omitted on trivial greetings/small talk; included when relevant and `assistantLearns` is enabled.
7. **Preserved historical user constraints:** Whenever older turns are dropped due to context budget, `collectHistoricalUserConstraints()` extracts persistent user instructions (`always ...`, `never ...`, `don't ...`, `prefer ...`) from dropped turns and preserves them in the system prompt.
8. **Turn-grouped conversation history:** Older tool outputs compacted to `<= 900` chars (preserving `ok`, `error`, `failureCategory`, and key identifiers); recent 3 turns preserved up to `6,000` chars per tool output; `splitIntoTurnGroups()` guarantees `assistant(tool_calls)` and `tool` responses are never orphaned or split across truncation boundaries.

---

## 2. Retrieval Strategy

Instead of introducing an unnecessary vector database, Assistant 2.0 uses deterministic indexed metadata retrieval across:
- `ActiveProjectRegistry` (per-thread isolated project ownership & file lists)
- `TaskContinuityRegistry` (per-thread active task checkpoints & recent artifacts)
- `resolveConversationalReferences()` (deterministic resolution for artifacts, spreadsheets/CSVs, projects, numbered options, and unfinished tasks)
- Existing Mind graph recall (`mindProfile`) when relevant and permitted.
