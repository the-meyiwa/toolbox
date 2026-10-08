# Activate the infrastructure upgrade

New file uploads, Study snapshots, tool snapshots and background research reports use private Cloudflare R2 objects. Supabase retains authentication, ownership, revisions, file metadata and task state. Existing Supabase object addresses still download normally; this change does not bulk-migrate or delete old objects.

## 1. Cloudflare

Create a **private** R2 bucket named `toolbox-files`. The `FILES` binding is already declared in `wrangler.jsonc`. Leave public access disabled. Set these variables/secrets on the existing Worker:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Existing Supabase project URL |
| `SUPABASE_ANON_KEY` | Existing project anon key |
| `STORAGE_SIGNING_SECRET` | A new random secret of at least 32 characters |
| `STORAGE_SERVICE_SECRET` | A different random secret of at least 32 characters; also set on Render |

Use Cloudflare's secret controls for both secrets. Never use a `VITE_` prefix for them. No R2 access key is needed: the Worker uses its bucket binding. Downloads are private, account checked, and signed for 60 seconds. Maximum upload size defaults to 100 MB. See [R2 bindings](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/).

## 2. Supabase

In the SQL editor, run the existing `admin.sql`, `assistant-quotas.sql` and `assistant-provider-policy.sql` if they have not already been installed. Ensure the existing `saved_artifacts` schema is installed. Then run these new migrations in order:

1. `supabase/workspace.sql`
2. `supabase/workspace-search.sql`
3. `supabase/assistant-tasks.sql`

These migrations enforce account ownership and optimistic revision checks. They do not modify your provider allowances. Keep the service-role key server-side.

## 3. Render and release

Ensure Render has `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and valid `OPENAI_API_KEY` / `GEMINI_API_KEY`. Your iCloud account's existing automatic policy permits OpenAI and Gemini; other providers cannot rescue that account when both are unavailable. Existing allowance limits remain enforced.

Add `TOOLBOX_PUBLIC_URL` with the HTTPS Cloudflare application origin, and `STORAGE_SERVICE_SECRET` matching Cloudflare. Set `ASSISTANT_JOBS_ENABLED=1` after the migrations and R2 configuration are ready. The existing Render service polls durable task records, so jobs survive closing the page and can be reclaimed after a service restart. Chromium must be installed through the existing browser installation setup, or `BROWSER_WS_ENDPOINT` must point to a working CDP browser. A sleeping Render service pauses processing until it wakes; use an always-on service for timely background work.

Deploy the Render API and Cloudflare Worker/frontend together after the above configuration. The code has not been deployed by this local change.

## Verify after release

- `/api/storage/config` must return `ready: true`.
- While signed into the owner account, inspect `/api/assistant/v2/status` using that session's bearer token. It shows policy readiness, allowed models, key presence and cooldowns without returning secrets. The chat response now carries a specific failure code instead of masking every failure as “temporarily busy.” Do not paste access tokens into shared messages.
- Send a short question in a new iCloud chat. If it fails, retain its response `code`: `policy_migration_required`, `provider_allowance_exhausted`, `provider_not_configured`, `request_size_limit`, or `providers_unavailable`. Provider allowance exhaustion requires waiting for its reset or deliberately changing the policy; restarting chats does not reset it.
- Choose the existing online storage mode. Upload a file, then open it on a second signed-in device. Confirm another account cannot open it.
- Save a Study session or tool state, then reopen it on another device. Local work remains available when sync fails. Concurrent edits are preserved locally and surfaced as a conflict; automatic merging is not implemented. Conflicting items pause while other items continue syncing.
- Ask the Assistant to research a public topic **in the background**, close the page, and later ask for saved research. A completed report must include source URLs and retrieval dates. These jobs only read public websites.

Workspace search currently searches titles and metadata, then reads selected sources. It does not yet provide embeddings, semantic search, live collaboration, or a dedicated task dashboard. Sync retries pending writes on reconnection and periodically; remote snapshots refresh when work is reopened. Old object versions may remain in R2 after edits or metadata deletion; retention and garbage collection require a separate policy before removing historical objects.

Only anonymous device lookup JSON responses are cached at the edge. Authenticated content and Assistant streams remain uncached.
