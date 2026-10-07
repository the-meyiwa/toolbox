# Assistant routing and privileges

The verified account `meyigbenee@icloud.com` is restricted server-side to the direct OpenAI and Gemini APIs, with automatic routing and no model or AI mode pickers in the main Assistant, popup, Code Playground, or admin model settings. Every lane prioritizes `gpt-5-mini`; only if OpenAI is unavailable or the request exceeds its existing payload/budget limits does it fall back to `gemini-3.8-flash`. Both model IDs are pinned for this account; saved choices, request-supplied preferences, global model environment settings, and the shared OpenAI model selection cannot override them. Paid OpenAI requests are not hedged against Gemini. Automatic routing, tool follow-ups, diagnostics, warm-up, and legacy compatibility honor the provider restriction. Existing spending and payload limits still apply; a missing policy migration still disables paid OpenAI calls. If both allowed services cannot answer, the request fails closed with the normal retry message. Other accounts retain their existing routing policy, models, and controls.

Apply these migrations in the Supabase SQL editor, in order:
1. Existing prerequisites: supporters.sql, admin.sql.
2. Re-run assistant-quotas.sql (adds trusted-account daily exemptions).
3. Run assistant-provider-policy.sql.

The server uses the signed-in session and anon key for atomic reservations. SUPABASE_SERVICE_ROLE_KEY is optional and must remain server-only if configured. Paid calls fail closed when the policy ledger is unavailable. No live database migration is performed by the repository build.

Regular accounts receive five upstream attempts per provider per UTC day. Every network attempt counts, including failed calls, schema retries and hedged requests. OpenAI is used for complex work only; provider/model preferences from ordinary clients are ignored. Owner and trusted accounts bypass daily provider and Assistant message limits. Only the owner can change the shared OpenAI model or manage Trusted Users. Trusted Users receive all private tools except Toolbox Admin, plus the existing heavy-task and file-analysis exemptions. Reserved owner identity and admin management are not shared.

All accounts share a hard, application-level OpenAI budget: at most 200 bounded attempts per UTC calendar month. Each attempt reserves $0.05 conservatively, so this gateway reserves no more than $10. Failed/aborted attempts are not refunded because upstream work may still be billed. Payloads are capped at 64,000 UTF-8 bytes and output (including reasoning) at 4,096 tokens. Supported budget-approved models are gpt-5-mini, gpt-4.1-mini and gpt-4.1-nano. Prices must be reviewed if these models change. This conservative accounting can switch to free providers before $10 has actually been spent; usage elsewhere on the API key is outside this gateway's budget.

OpenRouter routes through openrouter/free with zero-price provider constraints, Gemini/Groq use the configured free-tier keys. DeepSeek is omitted for ordinary accounts because it is paid. Put Gemini/Groq keys on free-tier-only projects; paid billing at those providers is controlled by their account settings. Exhausted providers are skipped quietly; no quota counts, payment errors or failure chains appear in normal chat. When every service is unavailable the message stays saved and a brief retry message appears. Paid OpenAI calls are never hedged.

Music example requests are rendered locally, without provider availability or usage. The piano still downloads genuine Salamander recordings on Play. Supported concepts include counterpoint, ostinato, accelerando/ritardando, crescendo/diminuendo, articulation, canon, arpeggios, syncopation, drone, trill, tremolo and polyrhythm; named major/minor scales and triads are computed with correct spelling. Other conceptual examples retain timed-event tool support. Explicit Play respects browser audio gesture requirements.

Official API controls: https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
Model pricing: https://developers.openai.com/api/docs/models/gpt-5-mini

The Main Assistant and Code Playground Assistant offer individual model selectors to owner and trusted accounts across configured providers. Founder context is injected by the API using the verified account role; trusted users do not inherit founder identity. OpenAI choices remain budget-approved.

Re-run assistant-provider-policy.sql to add the session-authorized reservation overload. The server can reserve using the signed-in user JWT and anon key; a service role key remains optional. The overload derives auth.uid() and cannot reserve for another user.

During rollout, confirmed founder accounts can still use free providers when the access RPC is missing. Ordinary accounts fall back only on a missing policy RPC (404), with additional reservations in the existing durable Assistant ledger. The general message reservation remains in place. This temporarily imposes a conservative global five-reservation cap per UTC day, including message reservations, instead of five attempts per provider. Paid providers remain disabled in compatibility mode. Apply the policy SQL to activate five-per-provider limits, trusted access and bounded OpenAI spending. If the existing ledger is unavailable, requests remain closed. No live migration is performed by these source changes.
