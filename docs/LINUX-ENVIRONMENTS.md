# Toolbox Rebirth — Real Linux Development Environments

## 1. Architecture Summary

```text
Toolbox Desktop (EnvironmentsApp, Terminal, Code Editor, File Manager, Developer Studio, Assistant)
  └─ src/kernel/execution/environments-client.ts  (provider-independent HTTP + WS client)
       └─ /api/environments/* & /api/environments/ws  (Render control plane: server-lib/environments/http-handler.js)
            ├─ Auth: Supabase JWT verified via /auth/v1/user (server-assistant.js)
            ├─ Session Manager: server-lib/environments/session-manager.js
            │    (ownership authz, quotas, rate limiting, single-use WS tickets, ETag concurrency, audit logs)
            ├─ Persistence: server-lib/environments/store.js -> Supabase (SUPABASE_SERVICE_ROLE_KEY, RLS)
            └─ ExecutionProvider: server-lib/environments/daytona-provider.js (@daytona/sdk v2 .v0)
                 └─ Isolated Daytona Ubuntu 24.04 LTS Sandbox (infra/daytona/Dockerfile.toolbox-env)
```

- **Provider independence**: `EnvironmentManager` only talks to the `ExecutionProvider` interface (`server-lib/environments/provider.js`). Alternative providers can be plugged in without changing the HTTP API, database schema, or frontend.
- **No host execution in production**: Legacy `/api/linux/*` and `/api/linux/ws` return `410 Gone` whenever `NODE_ENV=production` or `TOOLBOX_LINUX_LOCAL_DEV !== '1'`. Arbitrary user commands never run on the Render API server.
- **Environment lifecycle ≠ terminal lifecycle**: Disconnecting a browser tab closes only the WebSocket; the PTY stays alive and replays up to 64 KB of scrollback on reconnect.

## 2. Security Assessment & Remaining Limitations

Implemented controls:
- Supabase JWT verification on every `/api/environments/*` route; per-user ownership check on every `:id` with audit logging of denials.
- Single-use, 60-second random WS tickets (`/terminals/:sid/ws-ticket`); permanent API keys and JWTs are never placed in WebSocket URLs.
- Strict workspace path normalization rejecting `..` traversal and null bytes.
- Signed per-port preview URLs (`sandbox.getSignedPreviewUrl`), explicitly blocking privileged ports (`<1024`) and Daytona control ports (`22, 2280, 22222, 33333`).
- `SUPABASE_SERVICE_ROLE_KEY` and `DAYTONA_API_KEY` are strictly server-side (`sync: false` in `render.yaml`) and never stored in database tables or shipped to the browser.
- Supabase Row Level Security on `development_environments`, `terminal_sessions`, `environment_usage`, and `environment_audit_log` (users can `SELECT` only their own rows; direct client `INSERT`/`UPDATE`/`DELETE` revoked).
- Per-user rate limits (`240 req/min`, `6 creates/hr`) and quotas (`2` environments, `1` running by default).

Remaining limitations (honest inventory):
- **Live Daytona E2E tests (Tests A–I) and performance benchmarks have NOT been executed yet** because `DAYTONA_API_KEY` is not present in this VM. Run `DAYTONA_API_KEY=... npx vitest run tests/integration/daytona-linux.test.ts` and `DAYTONA_API_KEY=... node scripts/benchmark-linux.mjs` once you supply a key.
- **Outbound network egress** inside Daytona sandboxes is open unless you set `DAYTONA_DOMAIN_ALLOW_LIST` or `DAYTONA_NETWORK_BLOCK_ALL=1` in Render.
- **In-memory terminal map & rate limits** live in the single Render web process; scaling Render horizontally to multiple instances would require sticky sessions or Redis-backed ticket/rate-limit state.
- **Render Free plan** spins down after idle periods; active WebSocket terminal sessions will reconnect automatically once Render wakes, while sandbox filesystem state remains persisted in Daytona.

## 3. Exact Deployment Instructions

1. **Apply the Supabase migration**:
   Open your Supabase SQL Editor (`https://supabase.com/dashboard`) and run [`supabase/linux-environments.sql`](../supabase/linux-environments.sql).
2. **Create a Daytona API key**:
   In the Daytona dashboard, create an API key (optionally pre-build a snapshot from [`infra/daytona/Dockerfile.toolbox-env`](../infra/daytona/Dockerfile.toolbox-env) and note its name for `DAYTONA_SNAPSHOT`).
3. **Configure Render environment variables** on service `toolbox-signaling` (branch `rebirth`):
   - `DAYTONA_API_KEY` *(required)*
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` *(required for DB persistence)*
   - Optional: `DAYTONA_TARGET` (e.g. `us` or `eu`), `DAYTONA_SNAPSHOT`, `DAYTONA_DOMAIN_ALLOW_LIST`
4. **Sync Render Blueprint** (`render.yaml`) on branch `rebirth` and verify `GET /health` and `GET /api/environments/config`.

## 4. Actions Requiring Your Approval / Credentials

- Provide `DAYTONA_API_KEY` (and confirm whether you want to stay on Daytona's free tier / Basic profile before enabling Standard/Advanced paid resource profiles).
- Provide `SUPABASE_SERVICE_ROLE_KEY` on Render and run `supabase/linux-environments.sql` in your Supabase project.
- Approve syncing the updated `render.yaml` Blueprint on Render (`toolbox-signaling`, branch `rebirth`).
