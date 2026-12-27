# Batch 2C — Production Rollout, Key Lifecycle & Rollback Runbook

**Scope:** Toolbox Remote App Store API (`/api/app-store/v1/*`), D1 + Supabase additive schema migrations, R2 `.tbapp` package storage, and Ed25519 Private App Offline Lease signing keys.  
**Target Environment:** Cloudflare Worker `toolbox` (`https://tlbox.app/`), D1 `loom-registry-prod` (`cb6d534b-74fb-4cba-9ed6-e13bcccacb59`), R2 `toolbox-files`, Supabase PostgreSQL project `ssoruyruzbvgyondxlgj`.  
**Approval Gate:** **Do NOT execute any command in this runbook until Batch 2C is reviewed, committed, and explicitly approved for production rollout.**

---

## 1. Pre-Migration Backups & Schema Verification

Execute all backup and verification steps **before** applying any migration.

### 1.1 Cloudflare D1 Backup & Baseline Check
```bash
# 1. Export a full logical SQL backup of loom-registry-prod prior to migration
mkdir -p backups/batch-2c
npx wrangler d1 export loom-registry-prod --remote \
  --output "backups/batch-2c/d1-loom-registry-prod-pre-2c-$(date -u +%Y%m%dT%H%M%SZ).sql"

# 2. Verify existing D1 migration history and shared tables
npx wrangler d1 migrations list REGISTRY_DB --remote
npx wrangler d1 execute REGISTRY_DB --remote --command \
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
npx wrangler d1 execute REGISTRY_DB --remote --command \
  "PRAGMA table_info(loom_signing_keys); PRAGMA table_info(loom_audit_logs);"
```
**Expected baseline:**
- `0001_loom_registry.sql` is already applied.
- `loom_signing_keys` does **not** yet have `revocation_type`.
- `loom_audit_logs` has timestamp column `at` (matches `D1AppStoreMetadataStore.appendAuditLog()`).
- None of `store_apps`, `store_app_versions`, `store_orgs`, `store_org_members`, `store_app_acl`, `store_app_invites`, `store_ownership_transfers`, or `store_app_reports` exist yet.

### 1.2 Supabase PostgreSQL Backup & Baseline Check
```bash
# 1. Confirm Point-in-Time Recovery (PITR) or trigger a manual Supabase dashboard backup
# 2. Take a local schema + data snapshot via pg_dump (requires SUPABASE_DB_URL from secure vault)
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
  --file "backups/batch-2c/supabase-pre-2c-$(date -u +%Y%m%dT%H%M%SZ).dump"

# 3. Verify existing Loom tables and migration table
psql "$SUPABASE_DB_URL" -c \
  "SELECT version, applied_at FROM public.loom_schema_migrations ORDER BY applied_at;"
psql "$SUPABASE_DB_URL" -c \
  "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='loom_signing_keys';"
```
**Expected baseline:** `20261226160000` is recorded in `public.loom_schema_migrations`, and `public.loom_publishers` / `public.loom_signing_keys` exist.

---

## 2. Exact Database Migrations

Both migrations are **strictly additive and non-destructive** (zero `DROP TABLE`, zero mutation of existing `loom_*` rows).

### 2.1 Apply Cloudflare D1 Migration (`worker/d1-migrations/0002_app_store.sql`)
What changes:
- Adds nullable column `revocation_type` (`NULL | 'rotation' | 'compromise'`) to `loom_signing_keys` (`NULL` fails closed to `'compromise'` on revoked keys).
- Creates `store_apps`, `store_app_versions`, `store_orgs`, `store_org_members`, `store_app_acl`, `store_app_invites`, `store_ownership_transfers`, and `store_app_reports`.
- Adds `trg_store_app_versions_immutable` (`BEFORE UPDATE`) and `trg_store_app_versions_no_delete` (`BEFORE DELETE`) enforcing published version immutability at the database boundary.
- Adds partial unique index `idx_d1_store_transfers_one_pending` (`WHERE status = 'pending'`).

```bash
# Preview pending migrations first
npx wrangler d1 migrations list REGISTRY_DB --remote

# Apply 0002_app_store.sql via Wrangler (tracks state in d1_migrations; NEVER re-run raw ALTER TABLE manually)
npx wrangler d1 migrations apply REGISTRY_DB --remote

# Post-apply verification
npx wrangler d1 execute REGISTRY_DB --remote --command \
  "SELECT version, applied_at FROM loom_schema_migrations ORDER BY version;"
npx wrangler d1 execute REGISTRY_DB --remote --command \
  "SELECT name FROM sqlite_master WHERE type IN ('table','trigger','index') AND name LIKE '%store%' ORDER BY type, name;"
```

### 2.2 Apply Supabase PostgreSQL Migration (`supabase/migrations/20261227190000_app_store.sql`)
What changes:
- Adds `revocation_type` (`IF NOT EXISTS`) to `public.loom_signing_keys`.
- Creates parity `public.store_*` tables, `prevent_published_store_version_mutation()`, `prevent_published_store_version_delete()`, partial unique index `idx_store_transfers_one_pending`, and enables Row-Level Security (RLS) on all 8 tables with read-only public policies for active public apps/versions only (private ACLs, invites, transfers, and reports are strictly `service_role`-only).

```bash
# Preferred (Supabase CLI linked to project):
npx supabase db push --dry-run
npx supabase db push

# Alternative (direct psql inside a single transaction):
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/20261227190000_app_store.sql

# Post-apply RLS & trigger verification:
psql "$SUPABASE_DB_URL" -c \
  "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'store_%' ORDER BY tablename;"
psql "$SUPABASE_DB_URL" -c \
  "SELECT tgname FROM pg_trigger WHERE tgname LIKE 'trg_store_%' ORDER BY tgname;"
```
**Expected verification:** All 8 `store_*` tables report `rowsecurity = t`, and both `trg_store_app_versions_immutable` and `trg_store_app_versions_no_delete` exist.

---

## 3. Platform Lease Signing-Secret Generation & Provisioning

Private App Offline Authorization Leases (`toolbox.private-lease.v1`, max 24h TTL) are signed server-side by the Cloudflare Worker using an Ed25519 private key and verified client-side against **build-time pinned public keys** (`VITE_TOOLBOX_LEASE_PUBLIC_KEYS`).

### 3.1 Generate an Ed25519 Platform Lease Key Pair Offline
Run locally in an ephemeral shell (do **not** commit output files to Git; clear terminal history or write to a `0600` temp file and shred after vaulting):

```bash
node --input-type=module -e "
const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
const hex = [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
const fingerprint = 'ed25519:' + hex;
const publicKeySpkiBase64 = Buffer.from(spki).toString('base64');
const privateKeyPkcs8Base64 = Buffer.from(pkcs8).toString('base64');
console.log(JSON.stringify({
  fingerprint,
  publicKeySpkiBase64,
  privateKeyPkcs8Base64,
  vitePinnedPublicKeysJson: JSON.stringify([{ fingerprint, publicKeySpkiBase64 }])
}, null, 2));
"
```

### 3.2 Vault Backup (Mandatory Before Provisioning)
Store the generated JSON record (`fingerprint`, `publicKeySpkiBase64`, `privateKeyPkcs8Base64`, creation UTC timestamp, key label e.g. `platform-lease-2026-12`) in an encrypted secrets vault (e.g., 1Password / Bitwarden hardware-backed vault with offline recovery). **Never commit `privateKeyPkcs8Base64` to Git, `.env` files in the repo, or CI logs.**

### 3.3 Provision Cloudflare Worker Secrets & Build Variable
```bash
# 1. Provision private key & matching fingerprint as encrypted Cloudflare Worker secrets
#    (wrangler reads from stdin so values stay out of shell argv / ps)
printf '%s' "$PRIVATE_KEY_PKCS8_BASE64" | npx wrangler secret put STORE_LEASE_SIGNING_KEY_PKCS8
printf '%s' "$FINGERPRINT"              | npx wrangler secret put STORE_LEASE_SIGNING_KEY_FINGERPRINT

# 2. Ensure Supabase Auth URL & anon key are available to the Worker for end-user JWT verification
#    (verify existing Worker vars/secrets first with `npx wrangler secret list`)
npx wrangler secret list
```
3. Set `VITE_TOOLBOX_LEASE_PUBLIC_KEYS` in the Cloudflare Workers Builds / GitHub Actions build environment to `[{"fingerprint":"ed25519:...","publicKeySpkiBase64":"..."}]` (public key material ONLY — safe for client bundle pinning).

---

## 4. Key Backup, Routine Rotation & Compromise Recovery

### 4.1 Zero-Downtime Routine Key Rotation (24-Hour Dual-Pin Overlap)
Because offline devices may hold valid leases signed by Key $N$ for up to 24 hours, **never remove Key $N$ from client pinning before switching the server to Key $N+1$**:

1. **T+0h (Generate & Dual-Pin Public Keys):**
   - Generate Key $N+1$ offline and back it up to the encrypted vault.
   - Update `VITE_TOOLBOX_LEASE_PUBLIC_KEYS` to pin **both** keys: `[Key N, Key N+1]`.
   - Deploy client build so clients recognize both Key $N$ and Key $N+1$.
2. **T+1h (Switch Worker Signing Key):**
   - Update Worker secrets `STORE_LEASE_SIGNING_KEY_PKCS8` and `STORE_LEASE_SIGNING_KEY_FINGERPRINT` to Key $N+1$.
   - All newly issued leases are now signed by Key $N+1$; existing offline leases signed by Key $N$ remain valid until their natural 24-hour expiry.
3. **T+26h (Retire Key $N$):**
   - After >24 hours (plus buffer), mark Key $N$ removed (or `revokedAt` + `revocationType: "rotation"`) in `VITE_TOOLBOX_LEASE_PUBLIC_KEYS`, leaving `[Key N+1]`, and deploy.
   - Archive Key $N$ metadata in vault as `retired`.

### 4.2 Emergency Key Compromise Recovery
If `STORE_LEASE_SIGNING_KEY_PKCS8` is suspected compromised:
1. **Immediately** generate Key $N+1$ offline and vault it.
2. **Immediately** update `STORE_LEASE_SIGNING_KEY_PKCS8` and `STORE_LEASE_SIGNING_KEY_FINGERPRINT` on the Worker to Key $N+1$ (stops issuing leases under the compromised key within seconds).
3. **Immediately** update `VITE_TOOLBOX_LEASE_PUBLIC_KEYS` to remove Key $N$ (or set `revokedAt` on Key $N$ with `revocationType: "compromise"`) and include only active Key $N+1$, then trigger an expedited build/deploy.
4. Any client carrying a lease signed by compromised Key $N$ is immediately rejected (`PRIVATE_LEASE_INVALID` / `PRIVATE_ACCESS_DENIED`) and must call `GET /api/app-store/v1/access/check` online to receive a fresh Key $N+1$ lease.
5. Audit `loom_audit_logs` for any suspicious Store mutations during the exposure window.

---

## 5. Strict Zero-Downtime Deployment Order

Follow this exact sequence so no user ever hits a broken endpoint or unverifiable lease:

1. **Step 1 — Backups:** Run Section 1 backups (D1 export + Supabase `pg_dump`) and verify non-empty files.
2. **Step 2 — Database Migrations:** Apply D1 `0002_app_store.sql` and Supabase `20261227190000_app_store.sql`; verify tables, triggers, indexes, and RLS.
3. **Step 3 — Pin Public Keys & Provision Secrets:** Generate Key 1, back up to vault, set `VITE_TOOLBOX_LEASE_PUBLIC_KEYS` in build config, and provision `STORE_LEASE_SIGNING_KEY_PKCS8` + `STORE_LEASE_SIGNING_KEY_FINGERPRINT` Worker secrets.
4. **Step 4 — Merge / Push & CI Gate:** Push Batch 2C commit to `origin/main` and wait for all **7/7 GitHub Actions CI jobs + Workers Builds** to pass.
5. **Step 5 — Live Health Checks & Smoke Tests:** Run Section 6 verification against `https://tlbox.app`.

---

## 6. Live Health Checks & Post-Deploy Smoke Tests

Run against `https://tlbox.app` immediately after Step 4 completes:

```bash
# 1. App Store health check (verifies Worker route, API version header, schema versions)
curl -i https://tlbox.app/api/app-store/v1/health
# Expected: HTTP 200, X-Store-Api-Version: 1, X-Content-Type-Options: nosniff,
#           {"ok":true,"apiVersion":"1","maxPackageBytes":2097152,"signatureSchema":"toolbox.app.sig.v1","leaseSchema":"toolbox.private-lease.v1",...}

# 2. Public catalog query (verifies D1 read + ETag + Cache-Control)
curl -i "https://tlbox.app/api/app-store/v1/apps?visibility=public"
# Expected: HTTP 200, ETag present, Cache-Control: public, max-age=30, {"ok":true,"items":[...]}

# 3. Private catalog unauthenticated check (must reject with 401 + private, no-store)
curl -i "https://tlbox.app/api/app-store/v1/apps?visibility=private"
# Expected: HTTP 401, Cache-Control: private, no-store, {"ok":false,"code":"AUTH_REQUIRED",...}

# 4. Anti-enumeration check on nonexistent / private app
curl -i "https://tlbox.app/api/app-store/v1/apps/priv.nonexistent.probe"
# Expected: HTTP 404, {"ok":false,"code":"NOT_FOUND",...}

# 5. Unauthenticated publish check (must reject with 401)
curl -i -X POST https://tlbox.app/api/app-store/v1/apps/dev.probe.test/publish \
  -H "Content-Type: application/json" -d '{}'
# Expected: HTTP 401, {"ok":false,"code":"AUTH_REQUIRED",...}

# 6. Regression check: existing Loom Package Registry & Toolbox app still healthy
curl -i https://tlbox.app/api/loom-registry/v1/health
curl -I https://tlbox.app/
```

---

## 7. Rollback Procedures & Database Compatibility

### 7.1 Application / Worker Rollback (Zero-Data-Loss, 100% DB-Compatible)
Because `0002_app_store.sql` and `20261227190000_app_store.sql` are **strictly additive**:
- Existing `/api/loom-registry/v1/*`, `/api/storage/*`, and `/api/*` endpoints continue working identically whether or not the new `store_*` tables exist.
- Rolling back the Cloudflare Worker to the previous deployment (commit `003a8490`) via Cloudflare Dashboard (**Workers & Pages → toolbox → Deployments → Rollback**) or `git revert` is **100% database-compatible** with zero schema changes required.
- Client `MarketplaceService` degrades gracefully to built-in + cached public listings whenever `/api/app-store/v1/*` is absent or returns `503`.

### 7.2 Emergency Disable of Private Leases Only
If private lease signing must be halted immediately without rolling back the entire Worker:
```bash
npx wrangler secret delete STORE_LEASE_SIGNING_KEY_PKCS8
```
The Worker fails closed on `/api/app-store/v1/access/check` (`503 LEASE_SIGNING_NOT_CONFIGURED`) while public Store browsing and all existing Toolbox endpoints remain unaffected.

### 7.3 Full Schema Rollback (ONLY if Zero Production Store Data Was Written)
Do **not** drop tables once real publishers have published packages or ACLs; use application rollback instead. If rolling back an empty/failed staging or pre-traffic rollout:
- **D1:** Restore from the pre-migration export (`backups/batch-2c/d1-loom-registry-prod-pre-2c-*.sql`) or drop only the 8 `store_*` tables and triggers (`DROP TRIGGER IF EXISTS trg_store_app_versions_no_delete; DROP TRIGGER IF EXISTS trg_store_app_versions_immutable; DROP TABLE IF EXISTS store_app_reports; DROP TABLE IF EXISTS store_ownership_transfers; DROP TABLE IF EXISTS store_app_invites; DROP TABLE IF EXISTS store_app_acl; DROP TABLE IF EXISTS store_org_members; DROP TABLE IF EXISTS store_orgs; DROP TABLE IF EXISTS store_app_versions; DROP TABLE IF EXISTS store_apps; DELETE FROM loom_schema_migrations WHERE version = '0002_app_store';`). Note: SQLite's nullable `loom_signing_keys.revocation_type` column is harmless to retain and avoids destructive table rebuilds.
- **Supabase:** Run inside a single transaction (`DROP TRIGGER IF EXISTS ...; DROP FUNCTION IF EXISTS public.prevent_published_store_version_delete(); DROP FUNCTION IF EXISTS public.prevent_published_store_version_mutation(); DROP TABLE IF EXISTS public.store_app_reports, public.store_ownership_transfers, public.store_app_invites, public.store_app_acl, public.store_org_members, public.store_orgs, public.store_app_versions, public.store_apps; ALTER TABLE public.loom_signing_keys DROP COLUMN IF EXISTS revocation_type; DELETE FROM public.loom_schema_migrations WHERE version = '20261227190000_app_store';`).
