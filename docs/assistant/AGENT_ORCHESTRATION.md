# Toolbox Assistant — Agentic Orchestration & Gateway Resilience

**Primary Modules:** [assistant-client.ts](../../src/runtime/assistant/assistant-client.ts), [context-manager.ts](../../src/runtime/assistant/context-manager.ts), [AssistantApp.tsx](../../src/apps/assistant/AssistantApp.tsx), [server-assistant.js](../../server-assistant.js), [server-assistant-policy.js](../../server-assistant-policy.js)

---

## 1. Root Cause & Fix of the Live Production HTTP 503

Audit of [server-assistant.js](../../server-assistant.js) and [server-assistant-policy.js](../../server-assistant-policy.js) identified the exact mechanism behind the intermittent `HTTP 503` observed on Turn 2 of live multi-step Loom conversations:

* `server-assistant-policy.js` enforces **`OPENAI_MAX_BYTES = 64_000`** on the serialized upstream request body (`messages + tools`).
* Previously, `DEFAULT_MAX_CONTEXT_CHARS` was `72_000` AND `getAssistantToolDefinitionsAsync()` appended up to `72` legacy domain tool schemas alongside all `15` Loom tools — pushing Turn 2 payloads past `64 KB`, causing `paidRequestFits()` to skip OpenAI (`request_size_limit`) and fail over to cooling/unavailable providers (`providers_unavailable`, HTTP 503).

### Fix Applied
1. Tuned `DEFAULT_MAX_CONTEXT_CHARS = 36_000` and capped recent tool outputs at `6_000` chars (`900` chars for older turns) in [context-manager.ts](../../src/runtime/assistant/context-manager.ts).
2. Capability-scoped tool loading in [assistant-tools.ts](../../src/runtime/assistant/assistant-tools.ts): Loom development turns omit unrelated legacy domain tool groups, and non-dev turns pack legacy schemas strictly within a `22_000`-byte budget (`MAX_TOOLS_SERIALIZED_BYTES`).
3. Aligned client tracing headers to the live Render gateway's CORS allowlist (`X-Idempotency-Key`, `X-Turn-Id`).
4. Locked with an automated regression test in [assistant-platform-audit.test.tsx](../../tests/integration/assistant-platform-audit.test.tsx) asserting a 12-turn Loom tool conversation + tool schemas stays strictly `< 64_000` bytes.

---

## 2. Tool Execution Lifecycle & Reliability

Every tool invocation tracks explicit lifecycle states (`ToolLifecycleStatus`):
`queued` → `awaiting-confirmation` → `running` / `retrying` → `done` | `error` | `denied` | `cancelled` | `timed-out`, plus exact `durationMs`.

* **Per-Round Deduplication**: Identical `(toolName, arguments)` calls emitted within the same model round execute once and reuse the structured result payload.
* **Per-Tool Timeout**: `executeAssistantTool()` wraps execution in a `45s` timeout (`DEFAULT_TOOL_TIMEOUT_MS`), transitioning hung operations cleanly to `'timed-out'`.
* **Bounded Multi-Step Loops**: `MAX_TOOL_ROUNDS = 14` combined with per-project Loom repair limits (`maxRepairAttempts = 5`) prevents runaway loops while supporting full create → check → repair → build → test cycles.
* **Atomic History Commit**: `assistant(tool_calls)` and all corresponding `tool` response messages commit together only after all tool calls in the round settle; aborts and fatal errors roll back cleanly without leaving dangling `tool_calls`.
