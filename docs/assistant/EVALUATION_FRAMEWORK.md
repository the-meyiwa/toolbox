# Toolbox Assistant 2.0 — Evaluation Framework & Baseline Comparison

**Primary files:**
- [`src/runtime/assistant/evaluation-harness.ts`](../../src/runtime/assistant/evaluation-harness.ts)
- [`tests/integration/assistant-intelligence-2.test.tsx`](../../tests/integration/assistant-intelligence-2.test.tsx)
- [`docs/performance/assistant-2-eval.json`](../performance/assistant-2-eval.json)

---

## 1. Evaluation Coverage

`runIntelligenceBenchmark()` deterministically evaluates Assistant 2.0 against the v1 baseline (always exposing all 43 native tool schemas on the `auto` lane without reference resolution, parallel batching, or structured failure evaluation) across representative scenarios covering:

1. **Simple requests:** Greetings, factual Q&A, short writing tasks (`simple-greeting`, `simple-factual`, `simple-writing`).
2. **Contextual references:** Modifying existing artifacts (`"Make it shorter"`), spreadsheet targeting (`"Add that to the existing spreadsheet"`), interrupted task resumption (`"Continue where we stopped"`), active Loom project anchoring (`"Fix the previous implementation"`).
3. **Tool selection & overlap avoidance:** Negative constraints (`"Don't search the web this time"`), static web research vs Chromium, explicit `Use Browser` toggle, app interaction without Loom tools.
4. **Development:** Loom app creation excluding overlapping `render_html_preview` + 12-turn compacted Loom payload byte ceiling.
5. **Research & reasoning escalation:** Explicit `"without calling any tools"` override and complex architecture trade-off analysis escalating to `reasoning`.
6. **Agentic execution & parallel batching:** Partitioning 6 mixed read/write tool calls into 3 synchronized batches.
7. **Failure scenarios & security:** 8 distinct failure categories, truthful completion check (`0%` false completions), and prompt-injection isolation across untrusted external outputs.

---

## 2. Measured Baseline (v1) vs Assistant 2.0 Results

Snapshot captured in [`docs/performance/assistant-2-eval.json`](../performance/assistant-2-eval.json):

| Metric | Baseline (v1) | Assistant 2.0 | Delta / Outcome |
| --- | --- | --- | --- |
| Representative scenario pass rate | — | **14 / 14 (100%)** | Verified |
| Intent classification accuracy | — | **100%** | Verified |
| Tool selection & overlap accuracy | — | **100%** | Verified |
| Contextual reference resolution accuracy | `0%` (unimplemented) | **100%** | +100 pp |
| Unnecessary tool exposure on non-tool turns | **100%** | **0%** | **-100 pp** |
| Avg tool-schema payload bytes / turn | **21,037 B** | **5,531 B** | **-74% payload size** |
| Parallel batch execution step reduction | `0%` (sequential) | **50%** (6 calls -> 3 batches) | +50% batch efficiency |
| Failure classification accuracy (8 categories) | `0%` (boolean only) | **100%** | Verified |
| False completion rate on failed tools | High (untracked) | **0%** | Verified |
| Prompt-injection boundary isolation rate | `0%` (raw tool JSON) | **100%** | Verified |
| Worst-case 12-turn Loom payload size | `> 64,000 B` (prior 503) | **37,118 B** | Safely `< 64,000 B` cap |
