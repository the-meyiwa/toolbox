# Toolbox Assistant 2.0 — Task Planning & Multi-Step Orchestration

**Primary files:**
- [`src/runtime/assistant/intent-engine.ts`](../../src/runtime/assistant/intent-engine.ts)
- [`src/runtime/assistant/execution-engine.ts`](../../src/runtime/assistant/execution-engine.ts)
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)

---

## 1. Proportional Task Planning

Planning is proportional to task complexity:
- **Trivial / Standard single-turn tasks** (greetings, factual Q&A, calculations, single edits) skip multi-step task scaffolding completely (`requiresPlanning: false`).
- **Complex multi-step tasks** (`development`, `project_modification`, `multi_step_workflow`) initialize or resume a structured `ActiveTaskRef` via `taskContinuityRegistry.startOrUpdateTask()` with derived ordered milestones (e.g. `Create project -> Implement source -> Check compilation -> Build & test -> Report verified results`).

---

## 2. Parallel-Safe Execution Graph (`partitionToolBatch`)

Before execution, each model round's `toolCalls` undergo:
1. **Pre-Batch Deduplication:** Identical `(name, args)` calls emitted in the same round are collapsed into a single execution, and duplicate `tool_call_id` slots reuse the primary result deterministically. This prevents duplicate concurrent tool execution and race conditions.
2. **Batch Partitioning (`partitionToolBatch`):**
   - Contiguous calls whose capability metadata satisfies `parallelSafe === true`, `requiresConfirmation === false`, and `sideEffect ∈ {'read', 'none', 'network'}` are grouped into concurrent batches (up to `MAX_PARALLEL_BATCH_SIZE = 4`) and executed via `Promise.all()`.
   - Any mutating (`write_local`, `write_project`, `execute`, `system_ui`) or confirmation-gated call creates a **sequential barrier** so two writes can never mutate the same project or file concurrently.
3. **Deterministic Reassembly:** Tool responses are reassembled in the exact original `streamRes.toolCalls` order before committing to `workingApiMessages`.

---

## 3. Task Continuity vs Permanent Memory

Active task state is strictly separated from permanent personal **Mind** memory:
- **Mind** stores durable personal preferences and facts (user-controlled via Settings and the Assistant Memory dialog).
- **`TaskContinuityRegistry`** (`toolbox_assistant_task_continuity_v1`) stores ephemeral per-thread execution state:
  - `activeTask`: goal, `status` (`in_progress | interrupted | awaiting_approval | completed | failed`), `completedSteps`, `remainingSteps`, `projectSlug`, `artifactPath`.
  - `artifacts`: recently created/read artifacts under `/home/Documents/Artifacts/` for in-place follow-up edits.
  - `completedMutationKeys`: signatures of completed mutating calls to avoid repeating destructive steps on resume.

When a user says `"Continue where we stopped"`, `resolveConversationalReferences()` binds the phrase to the interrupted `ActiveTaskRef`, injects remaining steps into the prioritized system context, and resumes cleanly without re-running completed mutations.
