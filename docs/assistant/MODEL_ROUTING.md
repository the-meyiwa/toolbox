# Toolbox Assistant 2.0 — Model Routing & Provider Intelligence

**Primary files:**
- [`src/runtime/assistant/model-router.ts`](../../src/runtime/assistant/model-router.ts)
- [`src/runtime/assistant/assistant-client.ts`](../../src/runtime/assistant/assistant-client.ts)
- [`server-assistant.js`](../../server-assistant.js)
- [`server-assistant-policy.js`](../../server-assistant-policy.js)

---

## 1. Model Capability Registry

`MODEL_CAPABILITY_REGISTRY` tracks concrete capabilities across the configured gateway providers (`gemini`, `openai`, `deepseek`, `groq`, `openrouter`), including `contextWindowTokens`, `maxRequestBytes` (specifically enforcing `64,000` bytes for OpenAI models to match `OPENAI_MAX_BYTES`), `supportsTools`, `supportsStructuredOutput`, `supportsStreaming`, `supportsVision`, `supportsReasoning`, `latencyTier`, and `costTier`.

---

## 2. Intelligent Client-to-Gateway Lane Routing (`routeTurnToMode`)

Assistant 2.0 activates the server gateway's multi-lane architecture (`server-assistant.js` `ORDER`) rather than sending every request on `auto`:

| Condition | Selected Mode | Tools Exposed | Context Budget | Server Behaviour |
| --- | --- | --- | --- | --- |
| Round 0 trivial small talk, no images, `<= 12` msgs | `light` | `0` | `12,000` chars | Ultra-fast light models, short capped reply (`LIGHT_MAX_TOKENS`), hedged |
| Round 0 plain factual/writing/summary, `<= 16` msgs, standard complexity | `quick` | `0` | `24,000` chars | Fast quick models (`QUICK_MAX_TOKENS = 1600`), zero tool overhead |
| Complex analysis / architecture trade-offs with `0` tools | `reasoning` | `0` | `36,000` chars | High-reasoning lane (`reasoning_effort: 'high'`) |
| Tool-using turns, Loom development, research, multimodal work | `auto` | Selected minimal subset (`<= 20 KB`) | `36,000` chars | Full tool-calling support, vision filtering, strict `< 64 KB` OpenAI compatibility |

Explicit non-`auto` modes (when passed programmatically) are preserved without silent overrides; server-side account policy (`canSelect: false`, `accountAssistantModels`) remains authoritative.

---

## 3. Gateway Resilience & Privacy-Safe Observability

- **Server resilience (`server-assistant.js`):** Provider cooldown memory (`health`, `sizeLimit`), schema-variant fallback (`full` -> `plain`), hedged startup racing for small payloads (`<= 24 KB`), startup timeouts (`FIRST_TOKEN_TIMEOUT_MS`), and atomic turn quota reservations with automatic refund on dropped streams.
- **Client telemetry (`recordTurnTelemetry`):** Captures a bounded 100-entry in-memory ring of privacy-safe operational metrics (`turnId`, `intent`, `complexity`, `mode`, `provider`, `model`, `firstTokenMs`, `totalMs`, `toolRounds`, `toolCalls`, `parallelToolCalls`, `retries`, `failureCategories`, `estimatedPayloadBytes`, `usage`, `completionStatus`) without ever storing prompt contents, responses, or credentials.
