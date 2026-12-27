# Batch 2C: Remote Store API & Multi-User Distribution — Architecture, Migration Plan & Threat Model

**Status:** COMPLETE (Locally Verified — Stages 2C.1, 2C.2, 2C.3 & 2C.4 All Green; Awaiting Commit & Remote Deploy Approval)  
**Prerequisite Baseline:** Phase 1 (`50d2bc35`), Batch 2A (`f05e4b67`), Batch 2B (`003a8490`) — all verified 8/8 green on `origin/main` and live at `https://tlbox.app/`.  
**Parallel Workstream Note:** The custom Toolbox Icon System remains tracked as a separate independent workstream so visual identity progresses in parallel without blocking or being blocked by Batch 2C infrastructure.

---

## 0. Recorded Owner Decisions (2026-12-27)

### Decision 1 — Mandatory Ed25519 Signatures for Remote Store Publishing
- Every remote Store publication (`/api/app-store/v1/apps/:appId/publish`) **must** carry a valid Ed25519 `toolbox.app.sig.v1` signature.
- Signature validity, publisher identity, signing scope (`toolbox-app`), key status, and effective trust level are verified **independently** — never collapsed into one boolean.
- Revoked, compromised, unknown, and suspended publisher keys are **hard-rejected** on both publish and download/install.
- Strict cryptographic domain separation is enforced between `loom.sig.v1` (Loom packages) and `toolbox.app.sig.v1` (Toolbox applications).
- Unsigned packages remain permitted **only** via local sideloading (`.tbapp` file / local Developer Studio) with `trustLevel: 'self-declared'` (or `'local-developer'`).
- Downloading a package from the Store **never** automatically elevates its trust level.

### Decision 2 — Private App Offline Authorization (24-Hour Lease)
- An installed `private-distribution` app may launch offline for up to **24 hours (`86,400,000 ms`)** after its last successful server-side ACL authorization, **only if**:
  1. The user remains signed in to the exact same account (`auth.store.user.userId === provenance.ownerAccountId`).
  2. `now <= privateAuthLease.expiresAt` and `privateAuthLease.expiresAt <= privateAuthLease.authorizedAt + 86_400_000`.
  3. The app is enabled locally and has not been revoked (`privateAuthLease.revoked !== true`).
- Sign-out or account switching locks private apps and closes running instances **immediately** (regardless of remaining lease time).
- Online ACL revocation takes effect **immediately** (sets `revoked: true`, closes running instances, blocks relaunch).
- After the 24-hour lease expires, offline launch is blocked (`PRIVATE_LEASE_EXPIRED`) until a fresh online ACL authorization succeeds.
- Local `/home/*` user files are **always preserved** when access is revoked or expires.
- Cached lease metadata is strictly treated as a bounded offline grace period, **never** as proof of current org/ACL membership.

---

## 1. Auth & Session Lifecycle Integration Verification (Zero Competing Session Systems)

Audited `src/kernel/auth/auth-service.ts`, `src/kernel/kernel.ts`, `src/kernel/entitlements/entitlement-service.ts`, and `src/runtime/lifecycle.ts`:

### Existing Authoritative Lifecycle
1. **`AuthService` (`src/kernel/auth/auth-service.ts`)** is the single authoritative user session manager (`auth.store`, `getAccessToken()`, `ensureValidAccessToken(force)`). `ExecutionService` in `src/kernel/kernel.ts` already consumes it via `{ getAccessToken, ensureAccessToken }`.
2. **`EntitlementService` (`src/kernel/entitlements/entitlement-service.ts`)** is the single authoritative account-role and developer-entitlement store (`entitlements.store`).
3. **`AppRuntime` (`src/runtime/lifecycle.ts`)** already subscribes to `entitlements.store` and immediately closes Developer Studio and foreign-owned Private app instances whenever account/entitlement state changes.
4. **Gap found during audit (`src/kernel/kernel.ts` & `src/shell/FirstTimeSetup.tsx`):** `createKernel()` currently syncs `auth.store` → `entitlements.setAuthenticatedUser()` only once at boot, relying on UI callers (`StandardShell`, `SystemMenu`, `SettingsApp`) to remember to call `entitlements.setAuthenticatedUser(null)` on sign-out (`FirstTimeSetup.tsx:1051` omits it).

### Clean Batch 2C Integration (Single Session Authority)
- **No second session store or auth token cache will be created.**
- **Kernel-level live sync:** `createKernel()` adds a single `auth.store.subscribe(...)` listener that automatically updates `entitlements.setAuthenticatedUser(user?.userId ?? null, ...)` whenever `AuthService` signs in, switches accounts, or signs out — closing the `FirstTimeSetup.tsx` gap automatically.
- **Token injection:** `MarketplaceService` / remote Store client receives `{ getAccessToken: () => kernel.auth.getAccessToken(), ensureAccessToken: (force) => kernel.auth.ensureValidAccessToken(force) }` — reusing the exact pattern `ExecutionService` already uses.
- **Tamper-evident signed lease storage inside existing `AppRegistry`:** The 24-hour private authorization lease is issued and **Ed25519-signed by the server** (`schema: 'toolbox.private-lease.v1'`, `scope: 'toolbox-private-lease'`), stored as an untrusted candidate in `InstalledAppRecord.provenance.privateAuthLease`, and **cryptographically verified locally against a pinned platform public key** before every launch — never trusting raw IndexedDB fields:
  ```ts
  export interface PrivateAuthLeasePayload {
    schema: 'toolbox.private-lease.v1';
    scope: 'toolbox-private-lease';
    leaseId: string;      // unique lease identifier
    accountId: string;    // must equal live AuthService userId
    appId: string;        // must equal target appId
    authorizedAt: number; // epoch ms of server ACL check
    expiresAt: number;    // strictly bounded <= authorizedAt + 86_400_000
    aclVersion: number;   // server store_apps.acl_version at authorization
  }
  export interface SignedPrivateAuthLease {
    payload: PrivateAuthLeasePayload;
    keyFingerprint: string;  // ed25519:<sha256(spki)> pinned via trusted platform config
    signatureBase64: string; // Ed25519 signature over canonical JSON of payload
    revoked?: boolean;       // local immediate revocation tombstone (only restricts, never grants)
  }
  ```
- **Sign-out / account-switch cascade (driven by existing `auth.store` → `entitlements.store`):**
  1. `AppRuntime` closes all running private app instances not owned by the new account.
  2. `MarketplaceService` purges all cached `visibility === 'private'` remote listings from `toolbox_marketplace_v2`.
  3. `evaluatePrivateAccessPolicy()` rejects any subsequent `launchApp()` attempt for the prior account's private apps with `PRIVATE_ACCESS_DENIED`.
  4. User files under `/home/*` remain untouched.

---

## 2. Database Migration Plan (D1 + Supabase Parity)

All migrations are **additive, idempotent, and non-destructive** — zero modifications or drops to existing `loom_*` tables. Both Cloudflare D1 (`worker/d1-migrations/0002_app_store.sql`) and Supabase PostgreSQL (`supabase/migrations/20261227190000_app_store.sql`) mirror the exact same relational schema and constraints:

### 2.1 Existing Shared Tables Reused (Unified Publisher Identity)
- `loom_publishers(handle, display_name, verified, status, bio, website, created_at)`
- `loom_publisher_credentials` (strictly server-only secret hashes)
- `loom_signing_keys(fingerprint, publisher_handle, public_key_spki_base64, label, created_at, revoked_at, revocation_reason)` — add nullable column `revocation_type TEXT CHECK (revocation_type IN ('rotation', 'compromise'))` via safe `ALTER TABLE ... ADD COLUMN` (defaults to `'compromise'` when `revoked_at IS NOT NULL AND revocation_type IS NULL` for fail-closed safety!).
- `loom_auth_tokens(token_hash, publisher_handle, scopes_json, expires_at, revoked_at, created_at)` — reuse directly with independent `app-store:*` scopes (`app-store:publish`, `app-store:manage`, `app-store:private-acl`, `app-store:transfer`).
- `loom_audit_logs` — record every Store publish, deprecation, unpublish, ACL grant/revoke, invite redemption, ownership transfer, and security takedown.

### 2.2 New App Store Tables (`0002_app_store.sql` & `20261227190000_app_store.sql`)

| Table | Primary Key / Foreign Keys | Key Constraints & Security Guarantees |
| --- | --- | --- |
| `store_apps` | `app_id` PK; `owner_publisher` → `loom_publishers(handle)` `ON DELETE RESTRICT` | `visibility IN ('public','private')`, `status IN ('active','unpublished','takedown')`, `acl_version INTEGER NOT NULL DEFAULT 1`, `deprecated`, `deprecation_reason`, `replacement_app_id`, `screenshots_json`, `pricing_json`. |
| `store_app_versions` | `(app_id, version)` PK; `app_id` → `store_apps`, `publisher` → `loom_publishers`, `signature_key_fingerprint` → `loom_signing_keys` `ON DELETE RESTRICT` | `manifest_json`, `min_sdk_version`, `package_sha256`, `manifest_sha256`, `package_bytes <= 2097152`, `r2_object_key UNIQUE`, `signature_schema = 'toolbox.app.sig.v1'`, `signature_base64`, `signed_at`, `published_at`, `changelog`, `security_takedown`, `yanked_reason`, `downloads`. **`BEFORE UPDATE` immutability trigger** aborts mutation of any immutable column (only `downloads`, `security_takedown`, `yanked_reason`, `yanked_at` may update). |
| `store_orgs` | `org_id` PK (`slug UNIQUE`) | `name`, `owner_account_id`, `created_at`. |
| `store_org_members` | `(org_id, account_id)` PK; `org_id` → `store_orgs` `ON DELETE CASCADE` | `role IN ('owner','admin','member')`, `created_at`. Index on `account_id`. |
| `store_app_acl` | `(app_id, subject_type, subject_id)` PK; `app_id` → `store_apps` `ON DELETE CASCADE` | `subject_type IN ('account','org')`, `granted_by`, `created_at`. Index on `(subject_type, subject_id)`. |
| `store_app_invites` | `id` PK; `app_id` → `store_apps` `ON DELETE CASCADE` | `token_hash UNIQUE` (SHA-256 hex only — raw invite token never persisted), `target_email`, `max_uses >= 1`, `uses_count >= 0`, `expires_at`, `revoked_at`, `created_by`. |
| `store_ownership_transfers` | `id` PK; `app_id` → `store_apps`, `from_publisher`/`to_publisher` → `loom_publishers` | `status IN ('pending','accepted','declined','cancelled','expired')`, `expires_at`, `created_at`, `resolved_at`. Partial/checked uniqueness: at most one active pending transfer per `app_id`. |
| `store_app_reports` | `id` PK; `app_id` → `store_apps` `ON DELETE CASCADE` | `version`, `reporter_account_id`, `category`, `reason`, `status IN ('open','reviewing','resolved','dismissed')`, `created_at`. |

### 2.3 Rollback & Deployment Safety
- **Zero-downtime deploy order:** Apply D1 migration (`wrangler d1 migrations apply REGISTRY_DB --remote`) and Supabase migration first; existing `/api/loom-registry/v1/*` and `/api/storage/*` routes continue untouched; deploy Worker with `worker/app-store.js`; finally roll out client Store sync.
- **Fail-closed fallback:** If `REGISTRY_DB` / `FILES` bindings are absent or unreachable, `/api/app-store/v1/*` returns `503 STORE_NOT_CONFIGURED` and client `MarketplaceService` degrades cleanly to built-in + cached listings.

---

## 3. Finalized Remote Store API Contracts (`/api/app-store/v1/*`)

All endpoints emit `X-Store-Api-Version: 1`, `X-Content-Type-Options: nosniff`, and structured error envelopes `{ ok: false, code, error, details? }`. Clients send `X-Toolbox-Sdk-Version: 1.0.0`.

| Method & Endpoint | Auth / Scope | Request / Response Contract & Edge Rules |
| --- | --- | --- |
| `GET /v1/health` | Public | `{ ok: true, apiVersion: "1", maxPackageBytes: 2097152, signatureSchema: "toolbox.app.sig.v1", storeTime }` |
| `GET /v1/apps` | Optional User JWT | Query: `q`, `category`, `publisher`, `visibility=public\|private\|all`, `sort=name\|updated\|downloads`, `cursor`, `limit<=50`. Returns `{ ok: true, items, nextCursor, syncedAt }` + `ETag`. Unauthenticated requests receive public active apps only. |
| `GET /v1/apps/:appId` | Optional User JWT (Required if Private) | Full listing, publisher profile summary, version summaries, deprecation, screenshots. Unauthorized private lookup returns `404 NOT_FOUND` (anti-enumeration). |
| `GET /v1/apps/:appId/versions/:version` | Optional User JWT (Required if Private) | Exact version metadata: `manifest`, `packageSha256`, `manifestSha256`, `packageBytes`, `signature` (`toolbox.app.sig.v1`), `signingKey` (`fingerprint`, `publicKeySpkiBase64`, `revokedAt`, `revocationType`), `publisher` (`handle`, `verified`, `status`), `securityTakedown`, `downloadUrl`. |
| `GET /v1/apps/:appId/versions/:version/package` | Optional User JWT (Required if Private) | Streams immutable `.tbapp` bytes from R2 (`app-store-packages/<appId>/<version>/<sha256>.tbapp`). Public: `Cache-Control: public, max-age=31536000, immutable`; Private: `Cache-Control: private, no-store`. Emits `X-Package-SHA256`, `X-Signature-Key`, `X-App-Visibility`. Returns `410 GONE` if `security_takedown = 1`. |
| `GET /v1/apps/:appId/access/check` | Authenticated User JWT | Lightweight private-app authorization check for 24h lease refresh & instant revocation propagation. Returns `{ ok: true, authorized: true, accountId, aclVersion, leaseExpiresAt }` if authorized, or `404 NOT_FOUND` (`{ ok: false, code: "PRIVATE_ACCESS_REVOKED" }` for callers holding an existing lease flag) if revoked. `Cache-Control: private, no-store`. |
| `POST /v1/apps/:appId/publish` | Publisher Token (`app-store:publish`) or Verified Owner Session | Body: `{ packageJson, signature, changelog, visibility, screenshots?, allowSameVersionDraft? }`. **Requires valid Ed25519 `toolbox.app.sig.v1` signature** from non-revoked registered key owned by authenticated publisher. Enforces namespace, non-system, monotonic SemVer, immutable stable releases, `<= 2 MiB`. Writes R2 blob then D1 row (compensating R2 delete on DB error). |
| `PATCH /v1/apps/:appId` | Publisher (`app-store:manage`) | Mutable listing operations: `deprecate` (validates `replacementAppId`), `clearDeprecation`, `unpublish`, `screenshots`. Audit-logged. |
| `GET /v1/publishers/:handle` | Public | Public publisher profile, `verified`, `status`, active + revoked public signing keys (with `revocationType`), public apps. Never exposes credentials or private apps. |
| `POST /v1/apps/:appId/transfers` | Owner (`app-store:transfer`) | Initiates 72h ownership transfer to `targetPublisherHandle`. |
| `POST /v1/apps/:appId/transfers/:id/accept` | Target (`app-store:transfer`) | Completes transfer atomically, records successor authorization & audit log. |
| `GET / PUT /v1/apps/:appId/access` | Owner (`app-store:private-acl`) | Inspects or mutates account/org ACL entries; increments `acl_version` immediately. |
| `POST /v1/apps/:appId/invites` | Owner (`app-store:private-acl`) | Creates hashed expiring invite (`maxUses`, `expiresInHours`, optional `targetEmail`); returns raw token once. |
| `POST /v1/invites/redeem` | Authenticated User JWT | Atomically verifies hash/expiry/email/uses, grants ACL entry, increments `acl_version`, audit-logs. |
| `POST /v1/apps/:appId/reports` | Authenticated User JWT | Rate-limited (`5/hr/account`) abuse/security report submission. |
| `POST /v1/apps/:appId/takedown` | Platform Admin only | Emergency app/version security takedown (`status='takedown'`, `security_takedown=1`). |

---

## 4. Signature, Identity, Trust & Integrity Rules (Summary)

1. **Canonical Signature Payload (`toolbox.app.sig.v1`):** Binds `schema`, `scope: 'toolbox-app'`, `appId`, `version`, `publisher`, `keyFingerprint`, `packageSha256`, `manifestSha256`, `minSdkVersion`, `visibility`, `signedAt`.
2. **Independent Decisions:**
   - `signatureStatus`: `'valid' | 'revoked-key' | 'invalid' | 'missing' | 'unknown-key'`
   - `publisherStatus`: `'verified-active' | 'unverified-active' | 'suspended' | 'unknown'`
   - `trustLevel`: `'platform' | 'verified-publisher' | 'signed-publisher' | 'local-developer' | 'self-declared'`
   - Downloading from the Store never elevates trust; an unverified publisher with a valid signature yields `trustLevel: 'signed-publisher'`, never `'verified-publisher'`.
3. **5-Stage Atomic Client Install Pipeline:** Metadata fetch → bounded in-memory `.tbapp` download (`AbortController` + `ActivityService`) → dual SHA-256 + `parseAppPackage` + `(appId, version)` match → independent client-side Ed25519 verification + revocation check → `evaluateInstallPolicy` / `evaluateUpdatePolicy` / Rule #3 & #4 validation → atomic `AppRegistry` commit.

---

## 5. Security & End-to-End Verification Matrix (`tests/integration/phase2c-remote-store.test.tsx`)

Every threat vector and owner requirement maps to an unmocked end-to-end test using an in-process `AppStoreServer` + real Web Crypto Ed25519 keys + two isolated `Kernel/AppRuntime` user environments (Publisher A & User B):

| Test ID | Area / Threat | Exact Automated Verification |
| --- | --- | --- |
| `SEC-2C-01` | **Multi-User End-to-End Happy Path** | Publisher A generates Ed25519 key pair, registers public key, signs `.tbapp` (`toolbox.app.sig.v1`), publishes to Store; User B (separate runtime) discovers app, verifies signature/hashes, installs, runs, receives update, verifies trust tier (`signed-publisher` vs `verified-publisher`). |
| `SEC-2C-02` | **Mandatory Signature & Domain Separation (`T2`)** | Unsigned publish rejected (`400 SIGNATURE_REQUIRED`); valid `loom.sig.v1` Loom package signature replayed to App Store rejected (`400 SIGNATURE_INVALID`); `loom:publish`-only token rejected (`403 INSUFFICIENT_SCOPE`). |
| `SEC-2C-03` | **Package Substitution / Tampered R2 Blob (`T1`)** | Corrupting 1 byte in R2 blob after publish causes client Stage 3/4 verification to abort before touching `AppRegistry`, leaving existing installed version and KV storage intact. |
| `SEC-2C-04` | **Downgrade / Cross-App Substitution (`T3`)** | Serving a legitimately signed older version or different `appId` from download endpoint is rejected by client `(appId, version)` and monotonic checks. |
| `SEC-2C-05` | **Decoupled Signature vs Trust (`T4`)** | Valid signature from an unverified publisher installs as `trustLevel: 'signed-publisher'` (NOT `'verified-publisher'` or `'platform'`); suspended publisher is hard-rejected even with valid signature. |
| `SEC-2C-06` | **Key Rotation vs Compromise Revocation (`T5`)** | `'rotation'` revocation blocks new publishes with old key while prior releases (`signedAt < revokedAt`) stay valid; `'compromise'` revocation retroactively invalidates existing releases (`revoked-key`), blocks new installs, and flags installed clients. |
| `SEC-2C-07` | **Private ACL, Org, Invite & Zero-Enumeration (`T6`, `T9`)** | Unauthorized user gets `404` on discovery & download; private download sets `Cache-Control: private, no-store`; invite redemption grants access & single-use token cannot be reused; removing user from ACL/org immediately blocks server check and closes running instance on sync while preserving `/home/*`. |
| `SEC-2C-08` | **24-Hour Private Offline Lease & Single Auth Authority** | Authorized user launches private app offline at `t + 12h` (PASS); at `t + 24h + 1s` offline launch blocks with `PRIVATE_LEASE_EXPIRED` until online `/access/check` refreshes lease; sign-out or account switch via `AuthService` immediately closes running instance, purges private Store cache, and blocks launch at `t + 1m`. |
| `SEC-2C-09` | **Two-Step Ownership Transfer (`T7`)** | Unapproved publisher update fails `OWNERSHIP_MISMATCH`; two-step initiate + target accept transfers ownership, records audit log, and allows successor updates without wiping User B's isolated storage. |
| `SEC-2C-10` | **Emergency Security Takedown & Abuse Reporting (`T8`)** | Admin takedown returns `410 GONE` on download and blocks new installs; report endpoint enforces rate limit (`5/hr`). |
| `SEC-2C-11` | **Offline Catalog Cache & Interrupted Download Recovery (`T10`)** | Network outage serves cached public + built-in Store catalog cleanly with `offline: true`; mid-download abort/failure releases staging buffer, fails `ActivityService` task cleanly, and leaves existing installed version untouched. |
| `SEC-2C-12` | **Private Key Never Leaves Client** | Verifies publish/key-registration HTTP payloads never contain PKCS#8 private key material and `localStorage` never stores plaintext private keys. |

---

## 6. Stage-by-Stage Implementation & Verification Evidence (Completed 2026-12-27)

1. **Stage 2C.1 — Auth Sync, Ed25519 Signing & Signed Private Leases (VERIFIED):**
   - `src/kernel/kernel.ts`: Added live `auth.store.subscribe(...)` → `entitlements.setAuthenticatedUser(...)` sync (closing `FirstTimeSetup.tsx` sign-out gap automatically) with `dispose()` cleanup.
   - `src/runtime/app-signing.ts`: Portable Web Crypto Ed25519 signing/verification for `toolbox.app.sig.v1` (`scope: 'toolbox-app'`) and tamper-evident 24h `toolbox.private-lease.v1` (`scope: 'toolbox-private-lease'`), with strict `loom.sig.v1` domain separation and `'rotation'` vs `'compromise'` key revocation semantics.
   - `src/runtime/manifest.ts`, `src/runtime/app-policy.ts`, `src/runtime/app-registry.ts`, `src/runtime/lifecycle.ts`: Integrated `SignedPrivateAuthLease` provenance candidate, `PRIVATE_LEASE_EXPIRED` / `PRIVATE_LEASE_INVALID` enforcement, and pinned platform public key verification in `launchApp()`.
   - Gate tests: `tests/unit/phase2c1-auth-signing-lease.test.tsx` (3/3 passed).

2. **Stage 2C.2 — Additive Migrations, Provider-Neutral Store Server & Edge Worker Adapter (VERIFIED):**
   - `worker/d1-migrations/0002_app_store.sql` & `supabase/migrations/20261227190000_app_store.sql`: Additive D1 + Supabase PostgreSQL parity migrations reusing `loom_publishers` / `loom_signing_keys` / `loom_auth_tokens` / `loom_audit_logs`, adding `revocation_type`, `store_apps`, `store_app_versions` (with `BEFORE UPDATE` immutability trigger), `store_orgs`, `store_org_members`, `store_app_acl`, `store_app_invites`, `store_ownership_transfers`, `store_app_reports`, and strict RLS.
   - `packages/app-store-server/` (`types.ts`, `memory-store.ts`, `d1-store.ts`, `server.ts`, `index.ts`): Zero `node:` imports; implements all 16 `/v1/*` routes, capability scope isolation (`app-store:*` vs `loom:*`), mandatory Ed25519 signatures, monotonic SemVer, immutable releases, R2 rollback on DB error, `404` anti-enumeration, org/account ACLs, SHA-256 hashed invites, Ed25519-signed 24h leases, two-step ownership transfer, `5/hr` report rate limit, and `410 GONE` admin takedown.
   - `worker/app-store.js` & `worker/index.js`: Mounted at `/api/app-store/v1/*` with D1 + R2 + Supabase user verification + fail-closed `503 STORE_NOT_CONFIGURED` / `503 LEASE_SIGNING_NOT_CONFIGURED`.
   - Gate tests: `tests/unit/phase2c2-app-store-server.test.ts` (6/6 passed).

3. **Stage 2C.3 — Hybrid Offline-First Store Client & 5-Stage Atomic Installer (VERIFIED):**
   - `src/runtime/marketplace.ts`: Added `configureRemoteStore`, `syncRemoteCatalog` (with `ETag` + offline fallback + session-memory-only private listings), `purgePrivateCache`, `fetchRemoteVersionMeta`, `fetchRemotePublisher`, bounded streaming `downloadRemotePackage`, and `checkPrivateAccess`.
   - `src/runtime/lifecycle.ts`: Wired `AuthService` as sole session authority, immediate `purgePrivateCache()` on sign-out / account switch, 5-stage atomic `installFromRemoteStore` & `updateFromRemoteStore` (bounded in-memory download with `AbortController` + `ActivityService`, dual SHA-256 + `parseAppPackage` + `(appId, version)` match, client-side Ed25519 signature + decoupled trust verification, signed 24h private lease check, atomic `AppRegistry` commit), `refreshPrivateAppAccess`, and `verifyInstalledAppKeyStatus`.

4. **Stage 2C.4 — Full 12-Scenario Adversarial Security Suite & Full Repository Verification (VERIFIED):**
   - `tests/integration/phase2c-remote-store.test.tsx`: All 12 scenarios (`SEC-2C-01` through `SEC-2C-12`) PASSED with real Web Crypto Ed25519 keys, real in-process `AppStoreServer`, and isolated multi-user `Kernel/AppRuntime` instances.
   - `npx tsc --noEmit`: 0 errors.
   - Full Vitest suite: **58/59 files passed (1 skipped), 312/321 tests passed (9 skipped)**.
   - Layer & package boundaries: `src/kernel/` has 0 `@runtime/` or `react` imports; `packages/app-store-server/` has 0 `node:` imports.
   - `npm run build` & `npm run perf:check`: Production build succeeded (`3810 modules`) and **All performance budgets PASSED**.
   - **Production Rollout Prerequisites (before live `/api/app-store/v1/*` traffic):** Apply `worker/d1-migrations/0002_app_store.sql` to D1 `loom-registry-prod`, apply `supabase/migrations/20261227190000_app_store.sql` to Supabase, and configure `STORE_LEASE_SIGNING_KEY_PKCS8` + `STORE_LEASE_SIGNING_KEY_FINGERPRINT` Worker secrets (until configured, `/api/app-store/v1/*` fails closed cleanly without affecting existing routes).
