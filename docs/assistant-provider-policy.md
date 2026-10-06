# Assistant routing and privileges

Apply these migrations in the Supabase SQL editor, in order:
1. Existing prerequisites: supporters.sql, admin.sql.
2. Re-run assistant-quotas.sql (adds trusted-account daily exemptions).
3. Run assistant-provider-policy.sql.

Set SUPABASE_SERVICE_ROLE_KEY on the server only, in addition to the existing Supabase settings. Never use a VITE_ prefix for this secret. The gateway fails closed for model calls when policy storage is unavailable. No live database migration is performed by the repository build.

Regular accounts receive five upstream attempts per provider per UTC day. Every network attempt counts, including failed calls, schema retries and hedged requests. OpenAI is used for complex work only; provider/model preferences from ordinary clients are ignored. Owner and trusted accounts bypass daily provider and Assistant message limits. Only the owner can change the shared OpenAI model or manage Trusted Users. Trusted Users receive all private tools except Toolbox Admin, plus the existing heavy-task and file-analysis exemptions. Reserved owner identity and admin management are not shared.

All accounts share a hard, application-level OpenAI budget: at most 200 bounded attempts per UTC calendar month. Each attempt reserves $0.05 conservatively, so this gateway reserves no more than $10. Failed/aborted attempts are not refunded because upstream work may still be billed. Payloads are capped at 64,000 UTF-8 bytes and output (including reasoning) at 4,096 tokens. Supported budget-approved models are gpt-5-mini, gpt-4.1-mini and gpt-4.1-nano. Prices must be reviewed if these models change. This conservative accounting can switch to free providers before $10 has actually been spent; usage elsewhere on the API key is outside this gateway's budget.

OpenRouter routes through openrouter/free with zero-price provider constraints, Gemini/Groq use the configured free-tier keys. DeepSeek is omitted for ordinary accounts because it is paid. Put Gemini/Groq keys on free-tier-only projects; paid billing at those providers is controlled by their account settings. Exhausted providers are skipped quietly; no quota counts, payment errors or failure chains appear in normal chat. When every service is unavailable the message stays saved and a brief retry message appears. Paid OpenAI calls are never hedged.

Music example requests are rendered locally, without provider availability or usage. The piano still downloads genuine Salamander recordings on Play. Supported concepts include counterpoint, ostinato, accelerando/ritardando, crescendo/diminuendo, articulation, canon, arpeggios, syncopation, drone, trill, tremolo and polyrhythm; named major/minor scales and triads are computed with correct spelling. Other conceptual examples retain timed-event tool support. Explicit Play respects browser audio gesture requirements.

Official API controls: https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
Model pricing: https://developers.openai.com/api/docs/models/gpt-5-mini
