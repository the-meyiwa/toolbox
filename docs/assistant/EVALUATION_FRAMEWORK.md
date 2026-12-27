# Toolbox Assistant 2.0 — Evaluation Framework, Cost Analysis & Baseline Comparison

**Primary files:**
- [`src/runtime/assistant/evaluation-harness.ts`](../../src/runtime/assistant/evaluation-harness.ts)
- [`tests/integration/assistant-intelligence-2.test.tsx`](../../tests/integration/assistant-intelligence-2.test.tsx)
- [`docs/performance/assistant-2-eval.json`](../performance/assistant-2-eval.json)

---

## 1. Deterministic Evaluation Coverage (61 Scenarios + Runtime Checks)

`runIntelligenceBenchmark()` deterministically evaluates Assistant 2.0 against the v1 baseline (always exposing all 43+ tool schemas on `auto` without reference resolution, parallel batching, contradiction handling, or failure evaluation) across **61 representative scenarios** spanning 15 suites:

1. **Simple requests (5):** Greetings, thanks, factual Q&A, short writing, bullet summarization.
2. **Contextual references (4):** `"Make it shorter"` (artifact), `"Add that to the existing spreadsheet"` (CSV), `"Continue where we stopped"` (interrupted task), `"Fix the previous implementation"` (active Loom project).
3. **Ambiguous follow-up instructions (4):** Targetless destructive `"Delete it right now"` (clarification gate), `"Change the third option"` (ordinal option binding), `"Make it clearer"` (artifact), conversational follow-up question.
4. **Contradictory user constraints (4):** `"Search the web ... don't search the web"`, `"don't search the web"` overriding `useBrowser: true`, `"Fix the bug ... don't modify any files"`, `"Build a Loom app without calling any tools"`.
5. **Changes of intent during execution (3):** Active Loom project → factual Q&A (`0` tools); active Loom project + artifact → edit document; active artifact → web search.
6. **Artifact creation & in-place modification (4):** Revise report, update CSV totals, new Markdown guide, Markdown artifact *about* Loom (verified `0` Loom project calls).
7. **Historical project references (3):** Open in Developer Studio, `"Use the same project"` + tests, `"Inspect the previous implementation"` with preservation constraint.
8. **Tool-selection conflicts, plugins & legacy tools (10):** Negative web constraint, static web vs Chromium, `Use Browser` toggle, explicit screenshot/click Chromium prompt, app interaction, explicit quick HTML widget, active Developer Plugin tool (`chess_analyze_position`), legacy domain tool (`calendar_list_events`), visual chart, explicit memory update.
9. **Model routing lanes & explicit overrides (4):** Explicit `reasoning` preserved, explicit `fast` preserved, explicit `light` safely upgraded when tools or vision inputs require capability compatibility.
10. **Sensitive & destructive operations (3):** Delete project file, Linux shell exec, close app.
11. **File analysis & VFS writes (5):** Empty prompt with attachment, CSV analysis, local file search, `"Write a file at /home/..."`, explicit `write_file` tool mention.
12. **Multi-step workflows, calculations & background tasks (4):** VAT calculation, unit conversion, chained dev + test + Markdown artifact workflow, scheduled reminder.
13. **Loom development (5):** Toolbox app, portable CLI script, reusable library, multi-word app title (`"Build a Focus Counter Toolbox app"`), read-only Loom audit.
14. **Research & complex reasoning (3):** Explicit no-tools factual override, multi-source research + artifact, complex architecture trade-off escalating to `reasoning`.

Plus dedicated deterministic runtime checks:
- **12 / 12 failure categories** (`invalid_arguments`, `missing_permission`, `missing_resource`, `auth_failure`, `network_error`, `provider_error`, `timeout`, `compilation_error`, `test_failure`, `resource_exhaustion`, `conflicting_state`, `unsupported_operation`).
- **4 / 4 semantically empty/truncated technically-`ok` tool outputs** (`empty_results`, `no_tests_executed`, `truncated_output`, `empty_content`).
- **4 / 4 isolation & branching checks** (cross-conversation project write protection, cross-conversation artifact/task isolation, destructive-repeat memory, branch edit/switch history integrity).
- **4 / 4 prompt-injection output boundary checks** (`untrustedExternalData: true` + `securityBoundary`).

---

## 2. Deterministic Baseline (v1) vs Assistant 2.0 Results

Snapshot captured in [`docs/performance/assistant-2-eval.json`](../performance/assistant-2-eval.json):

| Metric | Baseline (v1) | Assistant 2.0 (14-scenario initial) | Assistant 2.0 (61-scenario expanded) | Verification Type |
| --- | --- | --- | --- | --- |
| Scenario pass rate | — | `14 / 14 (100%)` | **`61 / 61 (100%)`** | Deterministic eval |
| Intent accuracy | — | `100%` | **`100%`** | Deterministic eval |
| Tool selection & overlap accuracy | — | `100%` | **`100%`** | Deterministic eval |
| Reference resolution accuracy | `0%` | `100%` | **`100%`** | Deterministic eval |
| Contradiction detection accuracy | `0%` | — | **`100%`** | Deterministic eval |
| Routing accuracy (lanes + overrides) | `0%` (always `auto`) | — | **`100%`** | Deterministic eval |
| Unnecessary tool exposure (non-tool turns) | `100%` | `0%` | **`0%`** | Deterministic eval |
| Avg tool-schema payload bytes / turn | `21,049 B` | `5,531 B` (`-74%`) | **`6,154 B` (`-71%`)** | Deterministic eval |
| Est. schema input tokens saved / turn | `0` | `~3,877` | **`~3,724 tokens`** | Deterministic estimate (`~4 B/token`) |
| Parallel batching step reduction | `0%` | `50%` | **`50%`** (`6 -> 3` batches) | Deterministic eval |
| Failure classification accuracy | `0%` | `100%` (8 cats) | **`100%` (12 / 12 cats)** | Deterministic eval |
| Semantic quality-warning detection | `0%` | — | **`100%` (4 / 4)** | Deterministic eval |
| False completion rate on failed tools | Untracked | `0%` | **`0%`** | Deterministic eval |
| Prompt-injection boundary isolation | `0%` | `100%` | **`100%` (4 / 4)** | Deterministic eval |
| Isolation & branching checks | Partial | — | **`4 / 4 (100%)`** | Deterministic eval |
| Worst-case 12-turn Loom payload size | `> 64,000 B` (503) | `37,118 B` | **`37,118 B` (`< 64 KB`)** | Deterministic eval |

*Note on tool-schema reduction verification:* The initial 14-scenario set showed a `74%` reduction; expanding to a much heavier tool-using mix of **61 scenarios** confirmed a sustained **`71%` average reduction** (`21,049 B` → `6,154 B`, saving `~3,724` input tokens per turn on tool schemas alone, and `100%` schema elimination on pure conversation/factual/writing turns).

---

## 3. Live Production Performance & Cost Observations (`https://tlbox.app/`)

Measured directly in authenticated browser sessions (`madselkie`, `OpenAI · gpt-6-luna`) on the deployed Assistant 2.0 bundle (`AssistantApp-BiJG1itI.js`):

| Live Workflow | Model Calls | Tool Calls | Server TTFT | Total Time | HTTP Status | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| Simple greeting (`Hello!`) | 1 (`light`) | 0 | `2,050 ms` | `2.76 s` | `200` | PASS |
| Factual Q&A (`TCP vs UDP`) | 1 (`quick`) | 0 | `1,079 ms` | `1.85 s` | `200` | PASS |
| Web research (`Node.js LTS`, fallback `browse_web -> browser_navigate`) | 3 (`auto`) | 2 | `857 ms` | `~18 s` | `200` | PASS |
| Negative web constraint (`Don't search the web`) | 1 (`quick`) | 0 | `939 ms` | `1.98 s` | `200` | PASS |
| Artifact creation about Loom (`release-notes-qa2.md`, post-fix) | 2 (`auto`) | **1** (`save_artifact`, 10 ms) | `660 ms` | **`4.75 s`** | `200` | PASS (was 6 tools / ~18s pre-fix) |
| In-place artifact edit (`Make it shorter`, `788 B -> 251 B`) | 3 (`auto`) | 2 (`read_artifact` 5 ms + `save_artifact` 8 ms) | `911 ms` | `4.24 s` | `200` | PASS |
| Multi-step Loom create + check + build (`qa2-timer`, `16.1 KB`) | 3 (`auto`) | 4 (`10/4/9/8 ms`) | `558 ms` | `6.04 s` | `200` (`0x 503`) | PASS |
| Contextual Loom follow-up (`Add a Reset button to the same project`) | 3 (`auto`) | 3 (`10/6/25 ms`) | `666 ms` | `5.41 s` | `200` (`0x 503`) | PASS |
| Parallel read execution (`desktop state + installed apps`) | 2 (`auto`) | 2 (`454 ms` + `0 ms`) | `651 ms` | `3.80 s` | `200` | PASS |
| Confirmation-gated write + Deny (`write_file` → `Blocked (approval)`) | 2 (`auto`) | 1 (denied) | `781 ms` | `3.10 s` | `200` | PASS |
| Stop mid-stream → `Continue where we stopped` (Raft Section 7) | 1 (`quick`) | 0 | `769 ms` | `1.75 s` | `200` | PASS |

### Cost Impact Analysis
- **Gateway internal accounting:** `server-assistant-policy.js` accounts OpenAI requests at `OPENAI_CALL_USD = $0.05` per call (`200` local monthly call cap). Fixing Workflow 3's false-positive Loom intent reduced an artifact-about-Loom task from `6` tool calls (~`4–5` model calls ≈ `\$0.20–\$0.25`) down to `1` tool call (`2` model calls ≈ `\$0.10`, a **50–60% call-cost reduction** and **74% wall-clock reduction** from `~18 s` to `4.75 s`).
- **Token-level savings:** Eliminating `~14.9 KB` (`~3,724` tokens) of irrelevant tool schemas per turn on average across the 61-scenario mix, plus eliminating the 60-app catalog (`~2.5 KB` / `~625` tokens) on non-system turns, reduces prompt input overhead by `~4,350` tokens per typical turn while keeping multi-step Loom payloads safely under the `64,000`-byte OpenAI limit (eliminating failover `HTTP 503` retries entirely).
- **Retry overhead:** `0` automatic retries triggered across all healthy production turns; worst-case transient retry overhead is strictly bounded to `1` retry (`350 ms` backoff) on idempotent read/network timeouts only.
