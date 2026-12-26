# Loom Registry — Staging Environment Guide

Staging validates every schema migration, Cloudflare Worker release, R2 upload/download, and CLI/Studio publish-install cycle against isolated resources before any production deployment.

---

## 1. Live Provisioned Staging Environment (Cloudflare `WEUR`)

Staging is currently provisioned and externally verified on isolated Cloudflare infrastructure (zero overlap with production `toolbox` Worker or `toolbox-files` R2 bucket):

* **Worker**: `toolbox-staging`
* **Public Registry URL**: `https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry`
* **D1 Database**: `loom-registry-staging` (`d10c1574-83b3-43a0-9eba-e1b36ea1e00f`, `WEUR`, schema `worker/d1-migrations/0001_loom_registry.sql`)
* **R2 Bucket**: `toolbox-files-staging` (`WEUR`, bound as `FILES`)
* **Config**: `wrangler.staging.jsonc`

*(Optional alternative: if a dedicated Staging Supabase project is provisioned instead of Cloudflare D1, remove `d1_databases` from `wrangler.staging.jsonc`, apply `supabase/migrations/20261226160000_loom_registry.sql`, and set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` secrets.)*

### Re-deploying Staging via Wrangler

```bash
npm run build
npx wrangler d1 migrations apply loom-registry-staging --remote -c wrangler.staging.jsonc
npx wrangler deploy -c wrangler.staging.jsonc
```

---

## 2. Staging Validation Checklist

Use a dedicated test publisher (e.g. `staging-bot`) — never pollute production with test packages:

1. **HTTP Smoke Suite**:
   ```bash
   node scripts/loom-registry-smoke.mjs --url "https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry"
   ```
2. **CLI Lifecycle Against Staging**:
   ```bash
   export LOOM_HOME="$(mktemp -d)"
   loom publisher create staging-bot --secret "<staging-secret>" --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   loom login --handle staging-bot --secret "<staging-secret>" --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   loom publisher keygen --label staging-key --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   loom new staging-sample-lib --template library
   cd staging-sample-lib && loom check && loom test && loom publish --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   ```
3. **Consumer Reproducibility**:
   ```bash
   loom new staging-sample-app --template app
   cd staging-sample-app
   loom add @staging-bot/staging-sample-lib --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   rm -rf .loom-cache
   loom install --verify-lock --registry https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry
   loom check && loom build
   ```
4. **Revocation & Yanking Verification**:
   * Publish a test version, yank it (`loom unpublish`), verify fresh installs fail with `E607` while historical metadata persists.
   * Revoke the test signing key (`loom publisher revoke-key`), verify installs fail with `E606` and `/registry` shows the `Revoked Key` badge.
