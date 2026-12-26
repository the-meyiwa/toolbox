# Toolbox Assistant 2.0 — Intelligence Evolution Report

**Date:** 2026-12-27  
**Scope:** Intelligence Architecture, Agent Orchestration, Context Engineering, Model Routing, Execution Recovery, Security Governance, and Quantitative Evaluation.

---

## 1. Existing Intelligence Architecture (Baseline v1)

Prior to Assistant 2.0, `AssistantApp.tsx` ran a sequential `MAX_TOOL_ROUNDS = 14` loop directly against `/api/assistant/v2/chat` on the default `auto` lane. Intent detection consisted of two duplicated regex checks (`classifyAssistantTask` in `context-manager.ts` and `hasDevelopmentIntent` in `assistant-tools.ts`), tool exposure was a binary dev/non-dev switch, tool results were passed as raw JSON booleans, and only `activeProjectRegistry` tracked cross-turn state.

## 2. Weaknesses Identified

1. **Over-exposure of tools & unused fast server lanes:** Simple greetings, factual Q&A, and writing turns sent up to 43 native tool schemas (`21,037` bytes) plus a 60-app system prompt catalog on `auto`, completely bypassing `server-assistant.js`'s existing `light`, `quick`, and `reasoning` lanes.
2. **Missing conversational reference resolution & negative constraints:** Follow-ups like `"Make it shorter"`, `"Add that to the existing spreadsheet"`, `"Change the second option"`, `"Continue where we stopped"`, and `"Don't search the web this time"` were not resolved to artifacts, options, interrupted tasks, or tool exclusions.
3. **Unresolved capability overlap:** Overlapping capabilities (`browse_web` vs `browser_act`, `loom_create_project` vs `render_html_preview`, `save_artifact` vs `write_file`) lacked deterministic disambiguation rules.
4. **Sequential-only execution & missing failure recovery:** Independent read-only calls ran sequentially; there was no structured failure taxonomy, no bounded idempotent transient retry, no duplicate-failure stall guard, and no truthful completion evaluator.
5. **Conflated continuity & missing prompt-injection boundaries:** No active task continuity state existed separately from permanent Mind memory, and untrusted web/file/shell tool outputs lacked explicit data-only security boundaries.
6. **No quantitative intelligence evaluation harness.**

## 3. Improvements Implemented

Added five cohesive, zero-dependency runtime modules extending the existing Toolbox/Loom architecture without duplicating compilers, registries, or gateways:
- [`src/runtime/assistant/intent-engine.ts`](../../src/runtime/assistant/intent-engine.ts) — 15-category deterministic intent classifier, negative/format constraint extractor, and contextual reference resolver.
- [`src/runtime/assistant/capability-registry.ts`](../../src/runtime/assistant/capability-registry.ts) — Structured `CAPABILITY_METADATA` registry and overlap-aware `selectCapabilitiesForTurn()`.
- [`src/runtime/assistant/model-router.ts`](../../src/runtime/assistant/model-router.ts) — `MODEL_CAPABILITY_REGISTRY`, multi-lane `routeTurnToMode()`, and privacy-safe `TurnTelemetry`.
- [`src/runtime/assistant/execution-engine.ts`](../../src/runtime/assistant/execution-engine.ts) — Pre-batch deduplication + parallel-safe `partitionToolBatch()`, 12-category `classifyToolFailure()`, `TurnExecutionSupervisor`, `formatToolResultForModel()` untrusted-output isolation, and `TaskContinuityRegistry`.
- [`src/runtime/assistant/evaluation-harness.ts`](../../src/runtime/assistant/evaluation-harness.ts) — Deterministic baseline vs 2.0 intelligence evaluation suite.

Integrated end-to-end across [`context-manager.ts`](../../src/runtime/assistant/context-manager.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts), [`assistant-client.ts`](../../src/runtime/assistant/assistant-client.ts), [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), and [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx).

## 4. Tool-Selection Changes

- Exposes `0` tools on pure conversation/factual/writing/explicit-no-tools turns (reducing unnecessary tool exposure from **100% -> 0%** and average tool-schema bytes by **74%**, from `21,037 B` to `5,531 B`).
- Enforces explicit negative constraints (`"Don't search the web this time"` strips all web/browser tools).
- Disambiguates overlapping tools deterministically: static web lookup prefers `browse_web` over Chromium; `Use Browser` prefers `browser_act`/`browser_extract`; Loom development excludes `render_html_preview` and raw `write_file`; artifact editing prefers `read_artifact`/`save_artifact` in place.

## 5. Planning & Orchestration Changes

- Proportional planning initializes `ActiveTaskRef` only for complex multi-step/development tasks.
- Deduplicates identical `(name, args)` calls **before** partitioning into parallel batches (fixing concurrent duplicate read races caught during integration testing).
- Executes contiguous read-only, non-confirmation calls concurrently (`Promise.all`, up to 4 per batch) while enforcing strict sequential barriers for all mutating or confirmation-gated calls, reassembling results in deterministic order.

## 6. Context Engineering Improvements

- Strict 8-tier context priority ordering in [`context-manager.ts`](../../src/runtime/assistant/context-manager.ts).
- Intent-scoped `buildSystemPrompt()` strips the 60-app catalog on non-system turns and uses a compact 3-line prompt on direct non-tool turns.
- Injects resolved conversational references, active task continuity, and saved `/home/Documents/Artifacts/` refs (both from `save_artifact`/`read_artifact` tools and toolbar **Save** actions).
- Preserves earlier user instructions (`always ...`, `never ...`, `don't ...`) when older turns are compacted out.
- Maintains worst-case 12-turn Loom payload at `37,118 B` (safely below `OPENAI_MAX_BYTES = 64,000 B`).

## 7. Provider & Routing Improvements

- Activates `server-assistant.js`'s native `light`, `quick`, `auto`, and `reasoning` lanes via `routeTurnToMode()` while preserving server-enforced account policy (`canSelect: false`).
- Records privacy-safe per-turn observability (`TurnTelemetry`) tracking intent, mode, provider/model, TTFT, duration, tool/parallel counts, retries, failure categories, payload bytes, and truthful `completionStatus` without storing prompts or secrets.

## 8. Recovery Improvements

- Maps every tool error into 12 structured failure categories with actionable recovery guidance.
- Performs at most 1 automatic transient retry (`350 ms` backoff) strictly for idempotent read/network timeouts or network errors — never retrying mutating or shell operations.
- Enforces application-side stall detection (stops after 2 identical failing calls) and turn/failure/time budgets.
- Displays truthful non-success indicators (`Partial`, `Blocked (approval)`, `Failed`) in the Assistant work-details summary.

## 9. Benchmark Comparisons

| Metric | Baseline (v1) | Assistant 2.0 |
| --- | --- | --- |
| Evaluation scenarios passed | — | **14 / 14 (100%)** |
| Intent / tool selection / reference accuracy | — / — / `0%` | **100% / 100% / 100%** |
| Unnecessary tool exposure (non-tool turns) | `100%` | **`0%`** |
| Avg tool-schema payload bytes | `21,037 B` | **`5,531 B` (-74%)** |
| Parallel batching step reduction | `0%` | **`50%`** |
| Failure classification / false completion rate | `0%` / untracked | **`100%` / `0%`** |
| Prompt-injection boundary isolation | `0%` | **`100%`** |
| Entry JS bundle size (`after-assistant.json`) | `825.78 KB` | **`825.78 KB` (+0 KB)** |
| `assistantContextBuild` median (160 msgs) | `0.110 ms` | **`0.109 ms`** (`<= 25 ms`) |
| `assistantLoomBuildAndTest` median | `0.440 ms` | **`0.450 ms`** (`<= 80 ms`) |

## 10. Security Findings & Mitigations

- **Untrusted external output isolation:** Web scrapes, browser extracts, local file reads, and Linux stdout now wrap results with `untrustedExternalData: true` and an explicit `securityBoundary` directive.
- **Authorization separation:** Confirmation dialogs (`linux_exec`, `write_file`, `close_app`, `loom_delete_file`, `loom_install_app`, `loom_create_project` overwrite), `HostBridge` permissions, and `ActiveProjectRegistry.assertWritableBy()` remain strictly enforced in runtime code regardless of model output.
- **Concurrent dedupe race fixed:** Pre-batch deduplication guarantees duplicate tool calls in a single round cannot execute concurrently.

## 11. Test Results (Locally Verified)

- **TypeScript (`npx tsc --noEmit`):** `0` errors.
- **Vitest (`--exclude tests/integration/linux-environment.test.ts`):** **49 passed, 1 skipped (50 files)**; **250 passed, 9 skipped (259 tests)** (including 6 new tests in [`tests/integration/assistant-intelligence-2.test.tsx`](../../tests/integration/assistant-intelligence-2.test.tsx) and all 30 pre-existing Assistant integration tests passing with zero weakened assertions).
- **Production build (`npm run build`):** Succeeded cleanly (`index-vzmO46hI.js` `825.78 KB` raw / `255.01 KB` gzip).
- **Performance budgets (`perf-benchmark.mjs --check-budgets`):** All passed.
- **Standalone Loom CLI (`npm run loom:verify`):** `CLEANROOM_STANDALONE_OK`.
- **Package boundary checks:** `0` violations across `packages/lang-core`, `lang-stdlib`, `lang-codegen-js`, and `lang-registry`.

## 12. Production Verification Status

- Previous Assistant Platform Evolution baseline (`732ff644`) is live and verified in production on `https://tlbox.app/`.
- **Assistant 2.0 changes** are currently verified locally across all 50 Vitest suites, production build, performance budgets, and intelligence evaluation benchmarks; ready to commit, push to `origin/main`, run CI, and verify live on `https://tlbox.app/`.

## 13. Remaining Limitations

- Deterministic intent classification covers 15 core patterns cleanly with zero extra model calls, while truly open-ended/ambiguous phrasing falls back safely to the `auto` lane where the model resolves nuance natively.
- Live end-to-end model quality across `light` / `quick` / `reasoning` lanes on `https://tlbox.app/` depends on deployment of this commit and upstream provider availability.
- Pre-existing skipped tests (`tests/integration/daytona-linux.test.ts` 9 skipped; `tests/integration/linux-environment.test.ts` Linux-only) remain unchanged.
