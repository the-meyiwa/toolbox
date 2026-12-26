# Toolbox Assistant 2.0 — Intelligence Architecture

**Status:** Implemented & verified locally  
**Primary modules:**
- [`src/runtime/assistant/intent-engine.ts`](../../src/runtime/assistant/intent-engine.ts)
- [`src/runtime/assistant/capability-registry.ts`](../../src/runtime/assistant/capability-registry.ts)
- [`src/runtime/assistant/model-router.ts`](../../src/runtime/assistant/model-router.ts)
- [`src/runtime/assistant/execution-engine.ts`](../../src/runtime/assistant/execution-engine.ts)
- [`src/runtime/assistant/context-manager.ts`](../../src/runtime/assistant/context-manager.ts)
- [`src/runtime/assistant/assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts)
- [`src/runtime/assistant/assistant-client.ts`](../../src/runtime/assistant/assistant-client.ts)
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)
- [`server-assistant.js`](../../server-assistant.js) / [`server-assistant-policy.js`](../../server-assistant-policy.js)

---

## 1. End-to-End Request Lifecycle

```mermaid
flowchart TD
    U["User Input + Attachments + Thread State"] --> I["Deterministic Instant Check (Arithmetic / Units / Local Plugins)"]
    I -->|Handled locally| Done["Final Answer (0 Model Calls)"]
    I -->|Needs AI| C["Intent Engine: classifyIntent + resolveConversationalReferences + extractUserConstraints"]
    C --> T["Task Continuity Registry: startOrUpdateTask (Active Task / Artifacts / Project)"]
    T --> Cap["Capability Registry: selectCapabilitiesForTurn (Intent Filter + Overlap Disambiguation + Constraints)"]
    Cap --> R["Model Router: routeTurnToMode (light / quick / auto / reasoning)"]
    R --> Ctx["Context Manager: buildManagedContext (Prioritized System Prompt + Compacted History < 64 KB)"]
    Ctx --> GW["Gateway: /api/assistant/v2/chat (Policy, Hedging, Cooldowns, Fallback, SSE)"]
    GW --> Eval{"Tool Calls?"}
    Eval -->|No| Fin["TurnExecutionSupervisor: computeCompletionStatus + Task Finalize + Telemetry"]
    Eval -->|Yes| Dedup["Pre-Batch Deduplication + partitionToolBatch (Parallel Read Batches / Sequential Mutation Barriers)"]
    Dedup --> Exec["Execute Tools (Approval Gate + 45s Timeout + Bounded Idempotent Transient Retry)"]
    Exec --> Out["classifyToolFailure + formatToolResultForModel (Untrusted Data Boundary + Failure Guidance)"]
    Out --> Budget{"Budget / Stall Check"}
    Budget -->|Continue| Cap
    Budget -->|Exhausted| Fin
```

---

## 2. Phase 1 Audit Findings & Answers to the 12 Architecture Questions

| # | Audit Question | Previous Baseline (v1) | Assistant 2.0 Architecture |
| --- | --- | --- | --- |
| 1 | How does it understand user intent? | Duplicate 4-bucket regex (`classifyAssistantTask` vs `hasDevelopmentIntent`). | Unified deterministic 15-category `classifyIntent()` with confidence, complexity, and negative-constraint extraction (`intent-engine.ts`). |
| 2 | How does it distinguish simple questions from execution tasks? | Instant local math only; all other prompts sent 31–43 tools on `auto`. | Pure conversation/factual/writing turns set `requiresTools = false`, expose `0` tools, use compact prompts, and route to `light` / `quick` lanes. |
| 3 | How does it decide which tools to expose? | Binary devMode vs non-dev toggle. | `selectCapabilitiesForTurn()` filters by intent allowlist, active context, explicit user constraints, and byte cap (`20 KB`). |
| 4 | How does it choose between overlapping capabilities? | No deterministic rules; overlapping tools exposed together. | `CAPABILITY_METADATA` declares `overlapsWith` + explicit disambiguation (e.g., Loom vs `render_html_preview`, `browse_web` vs `browser_act`, `save_artifact` vs `write_file`). |
| 5 | How does it determine when additional context is needed? | Always injected full Mind profile and 60-app catalog. | Prioritized `buildManagedContext()` skips heavy Mind/app catalogs on trivial chat, injects active artifacts/tasks/projects when relevant, and preserves dropped constraints. |
| 6 | How does it choose between search, calculate, code, or apps? | Relied on raw model heuristics. | Deterministic instant calculation runs locally (0 calls); intent + capability selection exposes only the right domain tools (`loom_*`, `browse_web`, `apps`, `artifacts`). |
| 7 | How does it know whether a tool result is sufficient? | Raw JSON passed directly to model. | `classifyToolFailure()` + `TurnExecutionSupervisor` evaluate every outcome structurally and record verified step completion. |
| 8 | How does it recognise unsuccessful execution? | Checked `outcome.ok` boolean only. | Maps failures into 12 explicit categories (`invalid_arguments`, `missing_permission`, `timeout`, `compilation_error`, `test_failure`, `conflicting_state`, etc.) with `transient`/`retryable` flags. |
| 9 | How does it decide whether to retry, change approach, or stop? | Fixed `MAX_TOOL_ROUNDS = 14`; no transient retry or stall detector. | Auto-retries safe idempotent read/network timeouts once; blocks duplicate-failure loops after 2 identical errors; enforces hard turn/failure/time budgets. |
| 10 | How does it know when a task is complete? | Assumed completion whenever model stopped calling tools. | `computeCompletionStatus()` computes truthful state (`completed`, `partial`, `failed`, `blocked_permission`, `blocked_infrastructure`, `cancelled`) backed by observed tool results. |
| 11 | How does it preserve context across multiple turns? | `activeProjectRegistry` only; no artifact or interrupted-task state. | `TaskContinuityRegistry` persists active task steps, completed mutations, and saved artifacts per thread separately from permanent Mind memory. |
| 12 | How does it avoid unnecessary model calls? | Instant answers for math only; every other turn carried full tool schemas. | Instant local math/units + plugin direct intents + `0`-tool `light`/`quick` routing + pre-batch tool deduplication + parallel read batching + stall cutoffs. |

---

## 3. Architectural Separation of Concerns

- **Planning vs Authorization:** The model may propose tool calls, but `isToolConfirmationRequired()`, `HostBridge`, `ActiveProjectRegistry.assertWritableBy()`, and `TurnExecutionSupervisor` independently enforce permissions, approval dialogs, and execution budgets.
- **No Duplicate Systems:** Extends existing `ASSISTANT_TOOL_DEFINITIONS`, `VfsLoomDevelopmentEnvironment`, `ActiveProjectRegistry`, `Mind`, and `server-assistant.js` rather than duplicating registries, compilers, or gateways.
