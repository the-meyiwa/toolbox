# Toolbox Assistant 2.0 — Intelligence Evolution & Release Closure Report

**Date:** 2026-12-27  
**Release Status:** **Released, CI-verified (`7/7` jobs), and live-verified in production on `https://tlbox.app/`**

---

## 1. Existing Intelligence Architecture (Baseline v1)

Prior to Assistant 2.0, `AssistantApp.tsx` executed a strictly sequential `MAX_TOOL_ROUNDS = 14` loop directly against `/api/assistant/v2/chat` on the default `auto` lane. Intent detection was duplicated across `classifyAssistantTask()` and `hasDevelopmentIntent()`, tool exposure used a binary dev/non-dev toggle sending up to `43` tool schemas (`21,049 B`) on simple Q&A, tool outputs were returned as raw booleans without failure categorization or untrusted-data boundaries, and cross-turn state tracked only `activeProjectRegistry`.

## 2. Weaknesses Identified (Initial Audit + Live Production QA)

### Initial Architecture Audit
1. **Unused fast lanes & schema bloat:** Trivial greetings and factual queries sent `21 KB` of tool schemas plus a 60-app catalog on `auto` instead of using `server-assistant.js`'s `light` / `quick` / `reasoning` lanes.
2. **Missing conversational reference resolution & contradiction handling:** Follow-ups (`"Make it shorter"`, `"Add that to the existing spreadsheet"`, `"Change the third option"`, `"Continue where we stopped"`, `"Don't search the web this time"`) had no deterministic resolution.
3. **Unresolved capability overlaps & plugin/legacy blind spots:** Overlapping tools (`browse_web` vs `browser_act`, `loom_*` vs `render_html_preview`, `save_artifact` vs `write_file`) lacked selection rules, and Developer Plugin / domain legacy tools needed explicit classification in capability selection.
4. **Sequential execution & missing evaluation/recovery:** Independent read-only calls ran sequentially, duplicate calls in a parallel batch could race, technically-`ok` but empty/truncated outputs were unflagged, and no structured failure taxonomy or truthful completion status existed.
5. **Missing task continuity & untrusted-output isolation.**

### Additional Bugs Discovered & Fixed During Live Production Validation
6. **VFS file-write prompts dropped to `0`-tool lane (`da40b912`):** `"Write a file at /home/qa-deny-check.txt..."` and explicit `write_file` requests missed `ARTIFACT_GEN_RE` and fell into `pureKnowledgeIntent`, preventing `write_file` and its confirmation prompt from triggering. Fixed and re-verified live (`Blocked (approval)`).
7. **Clicking `Stop` wiped turn context (`da40b912`):** Aborting a stream rolled `apiMessages` back to `baseApiMessages`, discarding the user's prompt and partial output so `"Continue where we stopped"` lost context. Fixed by preserving `workingApiMessages` + `[Generation stopped by user]` and recording an interrupted `ActiveTaskRef`; re-verified live resuming Raft Section 7 seamlessly in `1.75 s`.
8. **Prose artifacts mentioning `"Loom"` triggered Loom project creation (`da40b912`):** `"Create a Markdown artifact ... explaining three benefits of Loom"` matched `DEV_CREATE_RE` before `ARTIFACT_GEN_RE`, invoking 5 unnecessary Loom project calls (`~18 s`). Fixed by prioritizing `ARTIFACT_GEN_RE` and requiring dev action verbs for `DEV_CREATE_RE`; re-verified live (`1` tool call `save_artifact`, `4.75 s`).

## 3. Improvements Implemented

- [`src/runtime/assistant/intent-engine.ts`](../../src/runtime/assistant/intent-engine.ts) — Unified 15-category deterministic intent classifier, contradiction-aware constraint extractor, and conversational reference resolver.
- [`src/runtime/assistant/capability-registry.ts`](../../src/runtime/assistant/capability-registry.ts) — Structured `CAPABILITY_METADATA` across native, plugin, and legacy tools with overlap disambiguation and negative-constraint enforcement.
- [`src/runtime/assistant/model-router.ts`](../../src/runtime/assistant/model-router.ts) — `MODEL_CAPABILITY_REGISTRY`, capability-safe `routeTurnToMode()` (`light` / `quick` / `fast` / `auto` / `reasoning`), and privacy-safe `TurnTelemetry`.
- [`src/runtime/assistant/execution-engine.ts`](../../src/runtime/assistant/execution-engine.ts) — Pre-batch deduplication + `partitionToolBatch()` parallel read execution, 12-category `classifyToolFailure()`, 4-case `inspectToolResultQuality()`, bounded `TurnExecutionSupervisor`, `formatToolResultForModel()` prompt-injection isolation, and `TaskContinuityRegistry`.
- [`src/runtime/assistant/evaluation-harness.ts`](../../src/runtime/assistant/evaluation-harness.ts) — 61-scenario deterministic baseline vs 2.0 benchmark suite.
- Integrated cleanly across [`context-manager.ts`](../../src/runtime/assistant/context-manager.ts), [`assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts), [`assistant-client.ts`](../../src/runtime/assistant/assistant-client.ts), [`conversation-store.ts`](../../src/runtime/assistant/conversation-store.ts), and [`AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx).

## 4. Tool-Selection, Planning, Context, Routing & Recovery Summary

- **Tool selection:** Eliminates `100%` of unnecessary tool schemas on non-tool turns (`71%` average schema byte reduction across all 61 scenarios, `~3,724` tokens saved/turn), enforces negative constraints over positive hints/toggles, and exposes active Developer Plugin & domain legacy tools accurately.
- **Orchestration:** Pre-batch deduplication prevents concurrent duplicate races; contiguous read-only calls run in parallel (`50%` batch step reduction) while mutations and confirmation gates execute sequentially; branch edits/switches clear stale task state.
- **Context:** 8-tier priority system preserves dropped user constraints, injects active artifacts/projects/tasks, compacts older tool outputs, and caps heavy 12-turn Loom payloads at `37,118 B` (`< 64 KB`).
- **Routing:** Activates `light`, `quick`, `auto`, and `reasoning` lanes while preserving compatible explicit user overrides and upgrading incompatible ones (`light` + tools/vision) with explicit `fallbackReason`.
- **Recovery:** Classifies all 12 failure categories, flags 4 technically-`ok`-but-empty/truncated quality warnings, retries only idempotent read/network timeouts once (`350 ms`), halts stall loops after 2 identical errors, never repeats destructive operations, and renders truthful status (`Partial`, `Blocked (approval)`, `Failed`).

## 5. Benchmark Comparisons & Cost Analysis

Full breakdown in [`EVALUATION_FRAMEWORK.md`](./EVALUATION_FRAMEWORK.md) and [`docs/performance/assistant-2-eval.json`](../performance/assistant-2-eval.json):

| Metric | Baseline (v1) | Assistant 2.0 (61 scenarios) |
| --- | --- | --- |
| Deterministic scenario pass rate | — | **`61 / 61 (100%)`** |
| Intent / tool selection / reference / contradiction / routing accuracy | — / — / `0%` / `0%` / `0%` | **`100%` across all 5** |
| Unnecessary tool exposure (non-tool turns) | `100%` | **`0%`** |
| Avg tool-schema bytes / turn | `21,049 B` | **`6,154 B` (`-71%`, `~3,724` tokens saved/turn)** |
| Parallel batching step reduction | `0%` | **`50%`** |
| Failure classification (12 cats) / quality warnings (4) / false completions | `0%` / `0%` / untracked | **`100%` / `100%` / `0%`** |
| Prompt-injection boundary isolation / thread & branch isolation | `0%` / partial | **`100%` (4/4) / `100%` (4/4)** |
| Entry JS bundle size ([`after-assistant.json`](../performance/after-assistant.json)) | `825.78 KB` | **`825.78 KB` (`+0 KB`)** |
| `assistantContextBuild` (160 msgs, median) | `0.110 ms` | **`0.110 ms`** (`<= 25 ms`) |
| `assistantLoomBuildAndTest` (median) | `0.440 ms` | **`0.368 ms`** (`<= 80 ms`) |

## 6. Release Commits, CI & Test Results

### Commits on `origin/main`

| Commit | Summary |
| --- | --- |
| `c3c9c70b` | `feat(assistant): add intent engine, capability registry, model router, execution engine & prioritized context manager` |
| `394c38d7` | `feat(assistant): wire Assistant 2.0 intelligence pipeline, parallel read batching, task continuity & truthful status into AssistantApp` |
| `f3ba880a` | `test(assistant): add 58-scenario intelligence evaluation harness and Assistant 2.0 integration tests` |
| `bb9fc415` | `docs(assistant): publish Assistant 2.0 intelligence architecture, routing, recovery & evaluation documentation` |
| `da40b912` | `fix(assistant): expose write_file on VFS file writes, preserve stopped context for resume, and keep Markdown artifacts about Loom on artifact tools` |
| `8b9fbd69` | `test(assistant): expand evaluation harness to 61 scenarios and add Stop-to-Resume regression test` |

### Automated & CI Verification
- **GitHub Actions CI:** Run [`52026435728`](https://github.com/the-meyiwa/toolbox/actions/runs/52026435728) (`bb9fc415`) **PASSED 7/7**; Run [`52028249924`](https://github.com/the-meyiwa/toolbox/actions/runs/52028249924) (`8b9fbd69`) **PASSED 7/7** (TypeScript & Package Isolation, Unit/Integration/Registry Security Tests, Production Build & Performance Budgets, and Standalone Loom CLI across Ubuntu Node 20/22, macOS Node 22, Windows Node 22).
- **Local verification:** `0` TS errors, **49 passed | 1 skipped (50 Vitest files)** (`252 passed | 9 skipped`, 8 suites in `assistant-intelligence-2.test.tsx`), `npm run build` clean, all performance budgets passed (`-5.44 MB` heap delta), `CLEANROOM_STANDALONE_OK`, `0` boundary violations.

## 7. Live Production Verification (`https://tlbox.app/`, Authenticated as `madselkie`)

Deployed bundle confirmed: `assets/index-BTXWyMIp.js` / `assets/AssistantApp-BiJG1itI.js`.
- **`/api/assistant/v2/chat` HTTP Status:** **`0x HTTP 503`** across all live turns; every completed turn returned **`HTTP 200`**. Zero uncaught JS console errors.
- **All real-world workflows passed:**
  1. Simple conversation (`Hello!` `2.76 s`, `TCP vs UDP` `1.85 s`, `0` tools).
  2. Research + graceful upstream fallback (`browse_web` returned empty → Assistant recovered via `browser_navigate` to `nodejs.org` and cited official LTS releases) + negative web constraint (`Don't search the web` → `1.98 s`, `0` tools).
  3. Clean artifact creation about Loom (`release-notes-qa2.md` → `1` tool call `save_artifact`, `0` Loom calls, `4.75 s`) + contextual in-place modification (`Make it shorter` → `read_artifact` + `save_artifact` on same file, `788 B -> 251 B`, `4.24 s`).
  4. Multi-step Loom development (`qa2-timer`: `4` Loom tools, `16.1 KB` in `1.2 ms`, live preview, `6.04 s`) + contextual follow-up (`Add a Reset button to the same project`: `3` tools, `0` warnings, `5.41 s`, no duplicate project).
  5. Multi-step read execution (`get_desktop_state` + `list_installed_apps`, `3.80 s`) + confirmation-gated `write_file` Deny (`3.10 s`, `Work details · 1 tool call · Blocked (approval)`, honest refusal without retry).
  6. Cancellation + interrupted task recovery (`Stop` mid-stream during Raft Section 7 → `"Continue where we stopped"` resumed directly from Section 7 in `1.75 s`, `0` tools).

## 8. Remaining Limitations & External Dependencies

- **Upstream web search coverage:** Live `browse_web` occasionally returns empty results on specific queries (observed on `Node.js LTS`), where Assistant cleanly recovered via `browser_navigate`; upstream search quality remains an external dependency.
- **Long single-turn output limits:** `OPENAI_MAX_OUTPUT = 4096` tokens on the server gateway bounds very long single-turn essays (e.g., 12-section guides), which users can continue seamlessly via the message **Continue** action or `"Continue where we stopped"`.
- **Pre-existing unrelated items:** Background `POST .../rest/v1/rpc/tool_visibility -> HTTP 404` on Supabase (unrelated to Assistant), browser microphone/remote TTS hardware dependency, and pre-existing skipped Daytona/Linux-host tests (`daytona-linux.test.ts` 9 skipped; `linux-environment.test.ts` Linux-only).
