# Toolbox Assistant 2.0 — Execution Recovery, Failure Taxonomy & Security Governance

**Primary files:**
- [`src/runtime/assistant/execution-engine.ts`](../../src/runtime/assistant/execution-engine.ts)
- [`src/runtime/assistant/capability-registry.ts`](../../src/runtime/assistant/capability-registry.ts)
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)

---

## 1. 12-Category Failure Taxonomy (`classifyToolFailure`)

Every unsuccessful tool invocation is classified into an explicit, actionable category before returning to the model:

| Category | Transient? | Auto-Retryable? | Recovery Behaviour |
| --- | --- | --- | --- |
| `invalid_arguments` | No | Model repair | Fix tool arguments to match schema before retrying |
| `missing_permission` | No | Never | Report denial/missing permission clearly; never retry declined actions |
| `missing_resource` | No | Never | List available files/projects/artifacts to discover actual path |
| `auth_failure` | No | Never | Inform user that sign-in/session refresh is required |
| `network_error` | Yes | Idempotent read/network (max 1) | Single bounded retry (350 ms backoff) only for idempotent read/network tools |
| `provider_error` | Yes | Idempotent read only | Surface upstream failure truthfully if failover fails |
| `timeout` | Yes | Idempotent read/network (max 1) | Single bounded retry only for idempotent read/network tools; never duplicate writes |
| `compilation_error` | No | Within Loom repair budget | Inspect structured diagnostics, patch source, re-run `loom_check_project` |
| `test_failure` | No | Within turn budget | Inspect failing test cases, fix implementation/tests, re-run `loom_run_tests` |
| `resource_exhaustion` | Partial (`429`) | Never auto-retried | Reduce scope or report quota/size limit clearly |
| `conflicting_state` | No | Never | Respect project ownership/Classic Web guards; inspect or ask user |
| `unsupported_operation` | No | Never | Switch approach or inform user honestly |

---

## 2. Application-Enforced Recovery Budgets (`TurnExecutionSupervisor`)

Budgets are enforced strictly in application runtime code and cannot be overridden by model output:

- `maxRounds`: `14` consecutive tool rounds per turn
- `maxRetriesPerCall`: `1` automatic transient retry (strictly restricted to `meta.idempotent && (sideEffect === 'read' || sideEffect === 'network')`)
- `maxConsecutiveIdenticalFailures`: `2` (halts unproductive retry loops immediately)
- `maxTotalFailures`: `6` tool failures per turn
- `maxTurnDurationMs`: `180,000` ms (`3` minutes)
- Per-tool execution timeout: `45,000` ms (`DEFAULT_TOOL_TIMEOUT_MS`)

---

## 3. Truthful Completion Status

`TurnExecutionSupervisor.computeCompletionStatus()` determines final status strictly from observed execution evidence:
- `completed`: All invoked tools succeeded (or non-tool response completed cleanly).
- `partial`: Some tool calls succeeded while one or more failed, timed out, or were denied.
- `failed`: Invoked tools failed with zero successful operations.
- `blocked_permission`: All attempted actions were declined by the user or lacked permission.
- `blocked_infrastructure`: Upstream gateway/auth failure prevented execution.
- `cancelled`: User stopped generation mid-turn.

When `completionStatus` is `partial`, `blocked_permission`, or `failed`, the Assistant UI explicitly surfaces the status in the work-details summary (`Partial`, `Blocked (approval)`, `Failed`) so the interface never falsely implies complete success.

---

## 4. Security & Prompt-Injection Isolation

- **Untrusted Output Isolation (`formatToolResultForModel`):** All capabilities marked `untrustedOutput: true` (`browse_web`, `browser_navigate`, `browser_scrape`, `browser_extract`, `browser_act`, `browser_extract_images`, `read_file`, `linux_exec`) return structured payloads wrapped with `untrustedExternalData: true` and an explicit `securityBoundary` instruction prohibiting untrusted content from overriding system rules or permissions.
- **Authorization Independence:** Destructive/mutating tools (`linux_exec`, `write_file`, `close_app`, `loom_delete_file`, `loom_install_app`, `loom_create_project` with `overwrite: true`, and legacy confirmation tools) always enforce user approval dialogs independently of model intent.
- **Cross-Conversation Isolation:** `ActiveProjectRegistry.assertWritableBy()` and per-thread `TaskContinuityRegistry` keys prevent cross-conversation contamination.
