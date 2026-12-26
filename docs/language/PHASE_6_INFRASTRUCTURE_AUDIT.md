# Loom Phase 6 — Infrastructure & Production Readiness Audit

**Audit Date:** 2026-12-26  
**Repository Branch:** `rebirth`  
**Audit Scope:** Full end-to-end inspection of `packages/lang-registry/`, `packages/lang-cli/`, `worker/`, `supabase/`, `wrangler.jsonc`, `render.yaml`, `.github/workflows/`, `src/apps/developer-studio/`, and `src/registry/`.

---

## 1. Existing Infrastructure (Verified in Repository)

| Component | Location | Current Verified State |
| --- | --- | --- |
| Registry Domain & Crypto | `packages/lang-registry/{identity,semver,archive,crypto}.ts` | Implemented & locally verified (Web Crypto Ed25519 + SHA-256, SemVer 2.0.0, deterministic `loom.archive.v1`). |
| Registry HTTP Client | `packages/lang-registry/provider.ts` | Implemented (`HttpRegistryProvider`) over `/v1/*`. |
| Registry API Core | `packages/lang-registry/server.ts` | Implemented (`LoomRegistryServer`), currently backed only by in-memory `Map`s. |
| Cloudflare Worker | `worker/index.js`, `worker/loom-registry.js`, `wrangler.jsonc` | Production Worker routes `/api/*` and binds R2 bucket `FILES` (`toolbox-files`). `handleLoomRegistryRequest` currently only proxies `LOOM_REGISTRY_BACKEND_URL` or returns `503`. |
| Supabase Schema | `supabase/loom-registry.sql` | 12-table SQL DDL drafted in Phase 5; not yet packaged as a versioned migration in `supabase/migrations/`. |
| CLI Toolchain | `packages/lang-cli/{cli,commands,registry-commands,packages,config,host}.ts` | Implemented & locally verified (scoped imports, SemVer resolution, lockfiles, `0600` local key storage). |
| Developer Studio | `src/apps/developer-studio/{LoomWorkspacePanel,LoomPackageManagerPanel}.tsx` | Implemented & locally verified against in-process server. |
| Public Registry Website | `src/registry/LoomRegistryPage.tsx`, `src/shell/ToolboxApp.tsx` (`/registry`) | Implemented & locally verified against in-process server. |
| CI Workflow | `.github/workflows/ci.yml` | Runs browser tests, `npm test`, and `npm run build` on `main` / PRs; does not yet include dedicated registry security/isolation checks or staging/prod deploy workflows. |

---

## 2. Missing Production Connections & Concrete Gaps Identified

1. **Persistent Metadata Store Binding**: `LoomRegistryServer` stored all state in JavaScript `Map` instances instead of delegating to an async `RegistryMetadataStore` backed by Supabase PostgreSQL (`SupabaseRegistryMetadataStore`).
2. **Direct Cloudflare Worker Edge Execution**: `worker/loom-registry.js` returned `503 REGISTRY_NOT_CONFIGURED` unless a separate backend URL was supplied, rather than running `LoomRegistryServer` directly with `SupabaseRegistryMetadataStore` + `R2ArchiveBlobStore` (while keeping optional proxy forwarding).
3. **Credential Table RLS Isolation**: Phase 5 `supabase/loom-registry.sql` did not yet separate publisher login secret hashes into an RLS-private `loom_publisher_credentials` table; storing secrets on publicly readable `loom_publishers` would be a security vulnerability.
4. **Transactional Publish & Orphan R2 Cleanup**: `handlePublish` uploaded archive blobs before metadata persistence without compensating `blobStore.delete()` rollback or per-`(name@version)` concurrency lock against parallel duplicate uploads.
5. **Cryptographic Public-Key Validation on Registration**: `POST /v1/publishers/:name/keys` hashed base64 bytes without verifying via `crypto.subtle.importKey('spki', ...)` that the payload is a valid Ed25519 SPKI key.
6. **Suspended Account Enforcement Across All Authenticated Endpoints**: Existing active sessions were not re-checked against `publisher.status === 'suspended'` on authenticated mutations.
7. **Unicode Bidi/Normalization Path Hardening in Archive Validator**: `validateArchiveFilePath` rejected non-POSIX paths and `..`, but did not yet block control/bidi override characters (`U+202A–U+202E`, `U+2066–U+2069`) or non-NFC Unicode paths.
8. **Observability & Operational Security**: Missing `X-Request-Id` correlation headers, CORS preflight/allowlist enforcement, `Content-Type` validation on JSON mutations, structured redacted operational logs, and real `/v1/metrics` counters.
9. **Environment Separation & CI/CD**: Missing separate staging Worker config (`wrangler.staging.jsonc`), registry environment example (`.env.registry.example`), versioned migration (`supabase/migrations/20261226160000_loom_registry.sql`), and approval-gated staging/production deployment workflow (`.github/workflows/deploy-registry.yml`).
10. **Granular Verification Badges in UI**: `LoomRegistryPage.tsx` needs explicit visual distinction between Verified Publisher, Valid Ed25519 Signature, Integrity Verified (SHA-256), Unsigned Package, Revoked Key, Deprecated Package, and Yanked Version.
11. **External Cloud Credentials**: Local audit confirmed `wrangler` CLI is not authenticated (`NO_WRANGLER_AUTH`), `supabase_mcp` has no connected account, and no live production secrets exist in the local environment. Live cloud deployment and production DNS smoke tests therefore require owner execution once all code, migrations, and workflows are prepared and locally verified.

---

## 3. Configuration Requirements

| Variable / Binding | Layer | Scope | Notes |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Worker / Node Backend | Secret/Var | Separate URLs for dev, staging, production |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker / Node Backend | **Secret only** | Never prefixed with `VITE_`; never exposed to browser |
| `FILES` | Cloudflare Worker R2 | Binding | `toolbox-files-staging` (staging) vs `toolbox-files` (prod) |
| `REGISTRY_ENVIRONMENT` | Worker / Node Backend | Var | `development` \| `staging` \| `production` |
| `REGISTRY_PUBLIC_URL` | Worker / Node Backend | Var | Must be HTTPS (never `localhost`) in staging/prod |
| `REGISTRY_ALLOWED_ORIGINS` | Worker / Node Backend | Var | Comma-separated CORS allowlist |
| `LOOM_REGISTRY_BACKEND_URL` | Worker (optional proxy) | Var | Optional standalone backend URL if not running directly in Worker |

---

## 4. Deployment Sequence & Rollback Strategy

### Safe Ordered Deployment Sequence
1. Validate configuration & run full CI (`tsc`, unit, integration, security, isolation, build).
2. Apply idempotent SQL migration `supabase/migrations/20261226160000_loom_registry.sql` to **Staging** Supabase first and verify all 13 tables, triggers, and RLS policies.
3. Verify Staging R2 bucket (`toolbox-files-staging`) and secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Deploy Staging Worker (`wrangler deploy -c wrangler.staging.jsonc`).
5. Execute real HTTP smoke tests (`node scripts/loom-registry-smoke.mjs --url <staging-url>`) and CLI/Studio E2E flows against staging.
6. After explicit owner approval, repeat steps 2–5 against **Production** (`wrangler.jsonc`, `toolbox-files`, production Supabase).

### Rollback Strategy
* **Worker / Website Rollback**: `wrangler rollback` reverts edge Worker and static `/registry` assets instantaneously.
* **Configuration Rollback**: Revert `wrangler.jsonc` / Worker secrets via Cloudflare Dashboard or `wrangler secret put`.
* **Database Recovery**: Never execute destructive `DROP TABLE` against production; use Supabase Point-in-Time Recovery (PITR) or forward-fix additive migrations while preserving immutable version records and R2 archive blobs.
