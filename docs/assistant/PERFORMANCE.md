# Toolbox Assistant — Performance Measurement & Optimisation Report

**Snapshot:** [after-assistant.json](file:///Users/Meyiwa/Documents/GitHub/toolbox/docs/performance/after-assistant.json) (`2026-12-26T20:14:49Z`)  
**Hardware & Runtime:** Apple M2 Pro (12-core, 16 GB RAM), macOS `darwin/arm64`, Node.js `v26.13.1`  
**Benchmark Command:** `node scripts/perf-benchmark.mjs --samples 15 --check-budgets --out docs/performance/after-assistant.json`

---

## 1. Latency Separation & Runtime Instrumentation

Assistant telemetry recorded directly into `kernel.perf` ([perf-monitor.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/kernel/perf/perf-monitor.ts)) distinguishes client, compiler, network, and storage work cleanly:

| Metric Key | Category | What It Measures |
| --- | --- | --- |
| `assistant:context-build` | `runtime` | Local prompt assembly, active project injection, and stale tool-output compaction |
| `assistant:first-token` | `network` | Client-measured network + model provider time-to-first-token (distinct from client rendering) |
| `assistant:tool-exec` | `runtime` | Individual local/VFS/Loom/plugin/browser tool execution latency |
| `assistant:loom-create` / `loom-check` / `loom-build` / `loom-test` / `loom-run` | `compiler` | Native Loom compiler and test-runner operations invoked by Assistant |
| `assistant:persist` | `storage` | Thread state persistence writes (now only at turn/round boundaries, never per token) |
| `assistant:turn-total` | `runtime` | End-to-end multi-round turn duration |

---

## 2. Preserved Platform Bundle Budgets

Adding full Loom development, live sandboxed preview, diagnostics cards, backend routing, and context management preserved Toolbox's initial boot payload via dynamic lazy-loading of `LoomLanguageService`:

| Asset | Pre-Evolution (`after.json`) | Post-Evolution (`after-assistant.json`) | Delta | Budget Status |
| --- | --- | --- | --- | --- |
| Entry JS (raw / gzip) | `825.66 KB` / `254.98 KB` | **`825.73 KB` / `255.00 KB`** | `+0.07 KB` (`+0.008%`) | **PASS** (`<= 1,100 KB`) |
| Entry CSS (raw / gzip) | `78.33 KB` / `18.12 KB` | **`78.33 KB` / `18.12 KB`** | `0.00 KB` | **PASS** (`<= 300 KB`) |

---

## 3. Assistant & Platform Micro-Benchmarks (15 Samples)

| Benchmark | Median | p95 | Min / Max | CI Budget |
| --- | --- | --- | --- | --- |
| `assistant:context-build-160-msgs` | **`0.097 ms`** | `0.437 ms` | `0.076 / 0.437 ms` | `<= 25 ms` (**PASS**) |
| `assistant:loom-build-and-test` | **`0.364 ms`** | `1.753 ms` | `0.315 / 1.753 ms` | `<= 80 ms` (**PASS**) |
| `vfs:write-50-files` | **`0.243 ms`** | `0.335 ms` | `0.169 / 0.335 ms` | `<= 120 ms` (**PASS**) |
| `vfs:read-50-files` (10 samples) | **`0.204 ms`** | `0.289 ms` | `0.199 / 0.289 ms` | **PASS** |
| `loom-ls:incremental-edit-1-of-20-files` | **`0.285 ms`** | `0.588 ms` | `0.194 / 0.588 ms` | `<= 50 ms` (**PASS**) |
| `loom:20-module-full-compile` | **`0.710 ms`** | `1.583 ms` | `0.529 / 1.583 ms` | `<= 80 ms` (**PASS**) |
| `windows:20-open-focus-move-close` | **`0.151 ms`** | `0.351 ms` | `0.119 / 0.351 ms` | `<= 80 ms` (**PASS**) |
| `memoryStability` (50× kernel cycles) | **`-5.45 MB`** (`20.03 → 14.57 MB`) | — | — | Healthy |

---

## 4. Key Assistant Optimisations Implemented

1. **Eliminated Per-Token Storage Serialization Storm**: Streaming deltas (`onDelta`, `onThinking`, `onMeta`) now update React state via `updateThreadTransient()`, committing `sdk.storage.set()` and cloud-sync scheduling only at turn start, atomic tool-round completion, final completion, abort, and error.
2. **Memoized Message Rows (`AssistantMessageRow`)**: Completed messages are wrapped in `React.memo`, preventing Markdown re-evaluation and card re-renders across earlier messages during token streaming.
3. **Progressive Long-Conversation Windowing**: Threads exceeding `40` messages mount only the newest `40` messages initially with a `"Show earlier messages (N more)"` button, keeping DOM size bounded without sacrificing scroll continuity.
4. **Stale Tool-Output Compaction (`buildManagedContext`)**: Compacts bulky older tool payloads (`> 1,200` chars) beyond the last 3 turns while preserving exact `assistant(tool_calls) → tool` protocol pairing, keeping prompt size bounded (`<= 72,000` chars) and reducing network/provider latency.
5. **Per-Round Duplicate Tool Execution Guard**: Deduplicates identical `(toolName, arguments)` calls emitted within the same model round, avoiding redundant VFS/compiler/network work.
