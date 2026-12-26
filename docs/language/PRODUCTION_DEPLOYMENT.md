# Loom Registry — Production Deployment Guide

This runbook governs deploying the Loom Package Registry and public `/registry` website to **Production** safely after Staging verification succeeds.

---

## 1. Environment Separation Invariant

| Resource | Staging (`wrangler.staging.jsonc`) | Production (`wrangler.jsonc`) |
| --- | --- | --- |
| Cloudflare Worker | `toolbox-staging` | `toolbox` |
| Cloudflare R2 Bucket (`FILES`) | `toolbox-files-staging` | `toolbox-files` |
| Supabase Project | Separate Staging PostgreSQL project | Dedicated Production PostgreSQL project |
| `REGISTRY_ENVIRONMENT` | `staging` | `production` |
| `REGISTRY_PUBLIC_URL` | `https://toolbox-staging.workers.dev/api/loom-registry` | `https://<prod-domain>/api/loom-registry` |

Never point staging secrets or bindings at production databases or R2 buckets.

---

## 2. Ordered Deployment Procedure

### Step 1: Pre-Deployment Verification (Automated via CI)
```bash
npx tsc --noEmit
npx vitest run --exclude tests/integration/linux-environment.test.ts
npm run build
```

### Step 2: Apply Idempotent Database Migration (Before Deploying Code)
Apply [supabase/migrations/20261226160000_loom_registry.sql](../../supabase/migrations/20261226160000_loom_registry.sql) via Supabase CLI or SQL Editor:
```bash
supabase db push --project-ref <prod-project-ref>
```
Verify post-migration state:
```sql
select version, applied_at from public.loom_schema_migrations order by version desc limit 5;
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename like 'loom_%';
```
Confirm every `loom_*` table has `rowsecurity = true` and `loom_publisher_credentials` / `loom_auth_tokens` / `loom_audit_logs` have **zero** public policies.

### Step 3: Configure Cloudflare Production Secrets & R2 Bucket
Verify R2 bucket exists (`toolbox-files`, private — not publicly writable):
```bash
npx wrangler r2 bucket list
```
Set server-only secrets (never commit to Git, never prefix with `VITE_`):
```bash
npx wrangler secret put SUPABASE_URL -c wrangler.jsonc
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY -c wrangler.jsonc
npx wrangler secret put REGISTRY_PUBLIC_URL -c wrangler.jsonc
npx wrangler secret put REGISTRY_ALLOWED_ORIGINS -c wrangler.jsonc
```

### Step 4: Deploy Worker & Static Assets (Requires Explicit Production Approval)
Run GitHub Actions workflow `.github/workflows/deploy-registry.yml` with `target=production` (gated by GitHub `environment: production` approval), or manually:
```bash
npm run build
npx wrangler deploy -c wrangler.jsonc
```

### Step 5: External HTTP Smoke Verification
```bash
node scripts/loom-registry-smoke.mjs --url "https://<prod-domain>/api/loom-registry"
```
Confirm `200` on `/v1/health`, `/v1/metrics`, `/v1/packages`, `/v1/publishers`, `/v1/advisories`, `204` on `OPTIONS` CORS, and `401` on unauthenticated `POST /v1/packages`.

---

## 3. Rollback Procedures

* **Worker & `/registry` Website Rollback**:
  ```bash
  npx wrangler rollback -c wrangler.jsonc
  ```
* **Configuration Rollback**: Restore previous secret values via `npx wrangler secret put` or Cloudflare Dashboard -> Workers -> Settings -> Variables.
* **Database Rollback**: Never execute destructive `DROP TABLE` against production. Use additive forward-fix migrations or Supabase Point-in-Time Recovery (PITR) to a timestamp preceding an incident.
