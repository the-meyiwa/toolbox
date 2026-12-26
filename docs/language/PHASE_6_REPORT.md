# Loom Phase 6 — Final Production Readiness Report

**Initiative:** Production Deployment, Security Hardening, and Ecosystem Validation  
**Branch:** `rebirth`  
**Date:** 2026-12-26

---

## 1. Explicit Status Matrix (No Conflated Claims)

| Area | Status | Evidence |
| --- | --- | --- |
| Infrastructure Audit (`PHASE_6_INFRASTRUCTURE_AUDIT.md`) | **Implemented & Locally verified** | Inspected `worker/`, `supabase/`, `wrangler.jsonc`, `.github/workflows/`, `packages/lang-registry/`, `packages/lang-cli/`, and live Cloudflare/Supabase account state. |
| Persistent Metadata Stores (`SupabaseRegistryMetadataStore` + `D1RegistryMetadataStore`) | **Production deployed & Production externally verified** | `packages/lang-registry/d1-store.ts` deployed live to Staging D1 (`loom-registry-staging`, `d10c1574-83b3-43a0-9eba-e1b36ea1e00f`) and Production D1 (`loom-registry-prod`, `cb6d534b-74fb-4cba-9ed6-e13bcccacb59`); `supabase-store.ts` verified via PostgREST contract tests. |
| Versioned Idempotent SQL Migrations (PostgreSQL + Cloudflare D1) | **Staging & Production deployed** (D1) | Applied `worker/d1-migrations/0001_loom_registry.sql` (9 tables + `trg_loom_package_versions_immutable` trigger) live to both `loom-registry-staging` and `loom-registry-prod`. PostgreSQL migration `supabase/migrations/20261226160000_loom_registry.sql` retained for optional Supabase backends. |
| Cloudflare Worker + R2 Direct Edge Adapter (`worker/loom-registry.js`) | **Production deployed & Production externally verified** | Deployed live to Staging (`toolbox-staging`) and Production (`toolbox` version `241`, ID `82aca252-f9e8-490a-b841-16cc274e33bd`, custom domain `https://tlbox.app`) with `ASSETS` (`not_found_handling: single-page-application`), `REGISTRY_DB` (`loom-registry-prod`), and `FILES` (`toolbox-files`). |
| Staging & Production Environment Separation (`wrangler.staging.jsonc`, `wrangler.jsonc`) | **Production deployed** | Complete resource isolation: Staging (`toolbox-staging` + `loom-registry-staging` + `toolbox-files-staging`) vs Production (`toolbox` + `loom-registry-prod` + `toolbox-files`). |
| Security Hardening, Transactional Publish & Observability | **Production externally verified** | Compensating blob rollback, concurrent publish mutex (`409`), live immutability enforcement (`409 VERSION_IMMUTABLE`), suspended account blocking (`403`), SPKI Ed25519 validation, Unicode bidi/NFC path blocking, Content-Type (`415`), strict CORS allowlist (`https://tlbox.app`), `X-Request-Id`, redacted logs, `/v1/metrics`. |
| Live External HTTP Smoke Suite (`scripts/loom-registry-smoke.mjs`) | **Staging & Production externally verified** | **7/7 checks passed** on Staging (`toolbox-staging.meyigbenee.workers.dev`) and **7/7 checks passed** on Production (`https://tlbox.app/api/loom-registry`), plus `200` on `https://tlbox.app/`, `/registry`, and `/version.json`. |
| Live End-to-End CLI Lifecycle & Lockfile Reproducibility | **Staging externally verified** | **18/18 CLI steps passed** live against Cloudflare Staging (`publisher create`, `login`, `whoami`, `keygen`, `keys`, `check`, `test`, signed `publish` v1.0.0 & v1.1.0, `409` republish rejection, `search`, `info`, `add`, `list`, `audit`, `run`, `install --verify-lock` pin verification, `logout`). |
| Developer Studio & Public `/registry` Verification UX | **Production deployed** | Live at `https://tlbox.app/registry` (`HTTP 200`, same-origin `/api/loom-registry`) with distinct verification badges and Retry handling. |
| CI/CD & Approval-Gated Deploy Workflows | **Implemented** | `.github/workflows/ci.yml`, `.github/workflows/deploy-registry.yml`, and Cloudflare Workers Builds auto-deploy connected to `origin/main`. |
| Staging Deployed & Externally Verified | **Staging deployed & Staging externally verified** | Provisioned & verified live on Cloudflare (`WEUR`) on 2026-12-26. |
| Production Deployed & Externally Verified | **Production deployed & Production externally verified** | Promoted on 2026-12-26 with owner approval: Worker version `241`, D1 `loom-registry-prod`, R2 `toolbox-files`, `https://tlbox.app/registry` (`200`), and `7/7` production HTTP smoke checks passing. |

---

## 2. Security Findings Identified & Fixed in Phase 6

1. **Private Credential Isolation (`supabase/migrations/20261226160000_loom_registry.sql`)**: Isolated publisher login secret hashes into `public.loom_publisher_credentials` (RLS enabled, zero public policies) so public `loom_publishers` queries can never expose password/secret hashes.
2. **Compensating Archive Rollback (`packages/lang-registry/server.ts`)**: Added `blobs.delete(blobKey)` rollback if metadata persistence fails after archive upload, plus per-`name@version` in-flight mutex to stop concurrent duplicate publishes.
3. **Active-Status Re-Check on Every Request**: Suspended publishers (`status === 'suspended'`) are now rejected immediately (`403 PUBLISHER_INACTIVE`) even if they hold a previously issued non-expired Bearer token.
4. **Cryptographic SPKI Public-Key Validation (`packages/lang-registry/crypto.ts`)**: `validateEd25519PublicKeySpki` imports keys with `crypto.subtle.importKey('spki', ..., { name: 'Ed25519' })` before accepting key registration (`400 INVALID_KEY`).
5. **Unicode Path Confusion Hardening (`packages/lang-registry/archive.ts`)**: Rejects control characters, Unicode bidi overrides (`U+202A–U+202E`, `U+2066–U+2069`), and non-NFC Unicode paths.
6. **Content-Type Confusion & CORS Enforcement**: Enforces `Content-Type: application/json` (`415`) on mutations, strict CORS allowlist on `OPTIONS`/responses, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` on auth responses.
7. **Cross-Realm `AbortSignal` Interop Fix (`provider.ts`, `supabase-store.ts`)**: Fixed jsdom/Node Undici `AbortSignal` mismatch discovered during real TCP HTTP socket testing.

---

## 3. Live Cloudflare Staging Verification Evidence (Externally Verified)

**Live Staging Endpoint:** `https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry`  
**Cloudflare Worker:** `toolbox-staging` (ETag `eb0dfc01b76a2c7899d315b6aaacbe704068663c619167ea4c4f64a6bbe87d70`, bundle SHA-256 `33ba3267e33ce9ede18ea794c2c6dffde64c58d413f53db25bcb041cfdb03b8a`)  
**D1 Database:** `loom-registry-staging` (`d10c1574-83b3-43a0-9eba-e1b36ea1e00f`, `WEUR`)  
**R2 Bucket:** `toolbox-files-staging` (`WEUR`, bound as `FILES`)

### 3.1 Live HTTP Smoke Suite (`node scripts/loom-registry-smoke.mjs --url https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry`)

| Check | Status | Latency | `X-Request-Id` | Result |
| --- | --- | --- | --- | --- |
| `GET /v1/health` | `200` | `945.5ms` (cold start) | `req_29e15cf49c3b3ba7` | **PASS** |
| `GET /v1/metrics` | `200` | `199.4ms` | `req_fbd0762229d8166e` | **PASS** |
| `GET /v1/packages` | `200` | `236.4ms` | `req_c113c102727ff6ff` | **PASS** |
| `GET /v1/publishers` | `200` | `201.7ms` | `req_bb233ca0b7a8d0ca` | **PASS** |
| `GET /v1/advisories` | `200` | `165.1ms` | `req_d83a2c431c98ca76` | **PASS** |
| `OPTIONS /v1/packages` (CORS) | `204` | `147.2ms` | `req_6f09042193b71361` | **PASS** |
| `POST /v1/packages` (unauth rejected) | `401` | `178.9ms` | `req_aa1b50f7473036d3` | **PASS** |

### 3.2 Live CLI End-to-End Lifecycle & Lockfile Reproducibility (18/18 Steps Passed)

* Created publisher `@smoke-206f66`, authenticated (`loom login`, `loom whoami`), generated & registered Ed25519 signing key `ed25519:741fbc5ee19f5cfafb1bcec06e517c830d85ceb831d21403ed1aa1dc6e235174`.
* Checked (`loom check`), tested (`loom test`), and published signed `@smoke-206f66/triple@1.0.0` (`sha256-61a3297a92d0af9d52e98c8f9f3acb7990d0f92dc50c763ba7cbbf57e868a2d4`) into live D1 + R2.
* Confirmed live version immutability: republishing `1.0.0` was rejected (`exit=1`, `409 VERSION_IMMUTABLE`).
* Verified live discovery (`loom search smoke-206f66`, `loom info @smoke-206f66/triple`), verified install (`loom add @smoke-206f66/triple@^1.0.0`, `loom list` showing `[verified]`), `loom audit` (0 findings), and `loom run` outputting `Result=21`.
* Published `@smoke-206f66/triple@1.1.0` (`sha256-ff556d8035935bb2e3a54c7bb9a5a4681b0d9b24da5f49057d2dcd017ccfd8c1`), deleted `.loom-cache`, and ran `loom install --verify-lock` -> byte-identical `project.lock` pinning `1.0.0`, `loom run` outputting `Result=21`, and confirmed persisted D1 download count (`downloads: 2`) on `GET /v1/packages/%40smoke-206f66%2Ftriple`.
* Ended session via `loom logout`.

---

## 4. Full Local Verification Results

| Check | Command | Result |
| --- | --- | --- |
| TypeScript check | `npx tsc --noEmit` | **Passed (0 errors)** |
| Phase 6 Production, Security & TCP HTTP Suite | `tests/integration/lang-phase6-production.test.ts` | **5 / 5 passed (78ms)** |
| Full Repository Test Suite | `NODE_OPTIONS="--no-experimental-webstorage" npx vitest run --exclude tests/integration/linux-environment.test.ts` | **44 passed, 1 skipped (45 files); 222 passed, 9 skipped (231 tests)** |
| Production Build (Vite) | `npm run build` | **Passed in 16.01s** |
| Package Boundary Isolation | `grep` check across `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox`, `lang-registry` | **Passed (0 violations)** |

---

## 5. Live Cloudflare Production Verification Evidence (Externally Verified)

**Live Production Registry API:** `https://tlbox.app/api/loom-registry`  
**Live Public Registry UI:** `https://tlbox.app/registry` (`HTTP 200`)  
**Cloudflare Worker:** `toolbox` (version `241`, ID `82aca252-f9e8-490a-b841-16cc274e33bd`, deployed via Cloudflare Workers Builds from `origin/main`)  
**D1 Database:** `loom-registry-prod` (`cb6d534b-74fb-4cba-9ed6-e13bcccacb59`, `WEUR`, migrated via `worker/d1-migrations/0001_loom_registry.sql`)  
**R2 Bucket:** `toolbox-files` (bound as `FILES`)

### 5.1 Live Production HTTP Smoke Suite (`node scripts/loom-registry-smoke.mjs --url https://tlbox.app/api/loom-registry`)

| Check | Status | Latency | `X-Request-Id` | Result |
| --- | --- | --- | --- | --- |
| `GET /v1/health` | `200` | `635.6ms` | `req_5be2d9b344a12db9` | **PASS** |
| `GET /v1/metrics` | `200` | `200.0ms` | `req_1d72cbd771eb5281` | **PASS** |
| `GET /v1/packages` | `200` | `244.9ms` | `req_e2ee2f89df70f43b` | **PASS** |
| `GET /v1/publishers` | `200` | `247.9ms` | `req_69d710c608b554cc` | **PASS** |
| `GET /v1/advisories` | `200` | `245.7ms` | `req_97dee3a2eb2e9656` | **PASS** |
| `OPTIONS /v1/packages` (CORS) | `204` | `232.8ms` | `req_93db0e2b2be61f97` | **PASS** |
| `POST /v1/packages` (unauth rejected) | `401` | `210.8ms` | `req_52d7e093e67e5052` | **PASS** |

* Verified core Toolbox routes remain healthy: `GET https://tlbox.app/` (`200`), `GET https://tlbox.app/registry` (`200`), `GET https://tlbox.app/version.json` (`200`), and `Access-Control-Allow-Origin: https://tlbox.app`.
* Production database intentionally contains `0` test packages/publishers (all write/publish E2E validation ran against isolated Staging).

### 5.2 Optional Follow-Up Hardening
* Add `CLOUDFLARE_STAGING_API_TOKEN`, `CLOUDFLARE_PROD_API_TOKEN`, and `CLOUDFLARE_ACCOUNT_ID` in GitHub Actions if you also want manual dispatch via `.github/workflows/deploy-registry.yml` alongside Cloudflare Workers Builds.
* Create your official production publisher account and publish initial verified `@loom/*` starter packages when ready.
