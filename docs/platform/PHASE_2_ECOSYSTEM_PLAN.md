# Phase 2: Toolbox Application Ecosystem — Comprehensive Architectural Plan

**Status:** Batches 2A (`f05e4b67`) & 2B (`003a8490`) Verified & Deployed — Ready for Batch 2C  
**Owner Approvals Recorded (2026-12-27):**
- **Unified Publisher Identity:** Approved — reuse the Ed25519 publisher identity from the Loom Package Registry under one publisher identity across both ecosystems, with separate product-specific permissions/entitlements, independent package (`loom-package`) and application (`toolbox-app`) signing scopes, verifiable publisher ownership, propagating key rotation/revocation, and zero client exposure or plaintext storage of private signing keys.
- **Policy Rules #3 & #4:** Approved — block sideloading over an existing Store installation by default (allow only when publisher IDs match and the user explicitly confirms), and block dependent-breaking updates/rollbacks by default with affected-app disclosure and explicit `{ force: true }` override without cascading removals.
- **Batch Execution Sequence:** Approved (`2A → 2B → 2C → 2D → 2E`).  
**Prerequisite Baseline:** Phase 1 System Integrity (`50d2bc35`, 8/8 CI & production deploy green, 35 formal invariants in `docs/platform/PLATFORM_INVARIANTS.md`).  
**North-Star Goal:** Evolve Toolbox from a self-contained environment with built-in tools into a coherent, trustworthy platform where **third-party developers who have never seen Toolbox's source code** can read the SDK documentation, build an application (in Developer Studio or externally via CLI/Loom), package it (`.tbapp`), publish it, and have **another person** discover, verify, install, and update it safely.

---

## 0. Architectural Non-Negotiables

1. **One Authoritative Registry, Not Four Parallel App Systems:** Every application — whether `System`, `Store`, `Developer`, or `Private` — lives in the single existing `AppRegistry` (`src/runtime/app-registry.ts`), validates through `src/runtime/manifest.ts`, packages via `src/runtime/packaging.ts` (`.tbapp`), and executes through `AppRuntime` (`src/runtime/lifecycle.ts`) + `HostBridge` (`src/runtime/bridge/host-bridge.ts`).
2. **Kernel Purity Preserved:** `src/kernel/` remains strictly React-free and independent of `src/runtime/`.
3. **Honest Trust Boundaries:** Never conflate SHA-256 payload integrity (proves bytes weren't altered) with cryptographic publisher authenticity (Ed25519 signature bound to a registered publisher key) or platform verification (Madselkie review/verified publisher status).
4. **Backward Compatibility:** Existing persisted IndexedDB records (`toolbox_apps_v2`, `toolbox_marketplace_v2`), `.tbapp` packages (`format: 'toolbox.app.v1'`), and workspace snapshots (`toolbox.snapshot.v1`) carrying `class: 'community'` must migrate and validate seamlessly with zero data loss.
5. **Preserve All Phase 1 Invariants:** Every Phase 2 change must uphold all 35 invariants in `docs/platform/PLATFORM_INVARIANTS.md` and formalize the four approved platform rules below.

---

## 1. Grounded Codebase Audit (What Exists Today vs What Is Missing)

| Existing System | Current Implementation | Exact Gaps to Close in Phase 2 |
| --- | --- | --- |
| **Manifest & Packaging** (`src/runtime/manifest.ts`, `src/runtime/packaging.ts`) | `AppClass = 'system' \| 'community' \| 'private'`; `validateAppManifest`, `validateAppSource`, `serializeAppPackage` / `parseAppPackage` (`.tbapp`, SHA-256 integrity, 2 MiB limit). | Conflates `Store` and `Developer` under `'community'`; no formal `provenance` or `trustLevel`; no optional cryptographic signature envelope (`signature` / `publisherKeyId`); no deprecation/visibility/ownership fields. |
| **Application Registry** (`src/runtime/app-registry.ts`) | IndexedDB-backed single source of truth; SemVer dependency checks; `getDependents()`; 10-entry `versionHistory`; `getInstalledPackagesByteSize()`. | Does not enforce publisher ownership continuity on `update()`; does not check incoming dependent compatibility on `update()` / `rollback()`; does not track `installSource`, `ecosystemCategory`, or `ownerAccountId`; no sideload-over-Store guard. |
| **Store / Marketplace** (`src/runtime/marketplace.ts`, `src/runtime/store-catalog.ts`) | **Client-local IndexedDB only** (`toolbox_marketplace_v2`), seeded with 182 Madselkie tools + 3 templates; has `publishListing`, `unpublishListing`, `reviews`, `reports`, `changelog`. | Publishing only mutates the author's local browser IndexedDB — **another user cannot discover or install published apps**; `publishListing` doesn't enforce publisher ownership or monotonic versioning; `unpublishListing` only protects `'madselkie'`; no publisher profile directory, deprecation, ownership transfer, or remote Store API sync. |
| **Lifecycle & Policy** (`src/runtime/lifecycle.ts`, `src/kernel/entitlements/entitlement-service.ts`) | Serialized `withAppLock`, `DependentAppsError`, `getUninstallImpact`, `dev.studio.local` & `dev.publish` entitlement checks, permission pruning on update. | Policy rules are scattered across `lifecycle.ts`, `app-registry.ts`, and `marketplace.ts` instead of one centralized policy module; no private-app access enforcement or deprecation surfacing. |
| **Developer Studio** (`src/apps/developer-studio/DeveloperStudioApp.tsx`, `LoomWorkspacePanel.tsx`) | Classic Web + Loom IDE, live preview, local install/update, `.tbapp` export, basic Store publish button. | Publish flow is a bare single action without pre-flight validation, screenshot/metadata editor, changelog preview, Public Store vs Private target selection, version bump guard, or Loom-to-Store seamless `Create → Build → Test → Package → Publish → Update` pipeline. |
| **SDK & External Developer Tooling** (`src/sdk/types.ts`, `src/sdk/docs.ts`, `src/sdk/templates.ts`, `packages/lang-cli/`, `packages/lang-target-toolbox/`) | In-app SDK docs (`SDK_DOCS`), 3 templates, standalone Loom CLI (`packages/lang-cli`), `.tbapp` compiler target (`packages/lang-target-toolbox`). | No standalone external-developer SDK package/docs (`@toolbox/sdk` types + external Developer Guide + `toolbox-app` / `loom app` CLI workflow to build, test, validate, sign, and publish `.tbapp` without cloning the Toolbox repo). |
| **Edge Backend Infrastructure** (`worker/index.js`, `worker/loom-registry.js`, `packages/lang-registry/`, `supabase/migrations/20261226160000_loom_registry.sql`) | Live Cloudflare Worker + D1/Supabase + R2 blob storage + Ed25519 publisher key verification already running at `/api/loom-registry/v1/*`! | No `/api/app-store/v1/*` Store Registry endpoints yet — but the exact edge architecture (D1/Supabase metadata + R2 `.tbapp` blobs + Ed25519 publisher keys) is already proven in production and directly reusable! |

---

## 2. Pillar 1 — Application Identity & Classification

Formalize four canonical ecosystem categories inside the single `AppRegistry` without breaking existing `'community'` manifests:

```ts
export type AppEcosystemCategory = 'system' | 'store' | 'developer' | 'private';

export type AppInstallSource =
  | 'system-builtin'
  | 'store-builtin'
  | 'store-remote'
  | 'developer-studio'
  | 'package-file'
  | 'private-distribution'
  | 'snapshot';

export type AppTrustLevel =
  | 'platform'           // System apps & official Madselkie built-in Store apps
  | 'verified-publisher' // Store apps signed/published by a verified developer
  | 'signed-publisher'   // Cryptographically signed by a registered (unverified) publisher
  | 'local-developer'    // Built/installed directly from the user's own Developer Studio
  | 'self-declared';     // Sideloaded .tbapp with SHA-256 payload integrity only
```

### Category Policy Matrix (Single Source of Truth: `src/runtime/app-policy.ts`)

| Dimension | **System** | **Store** | **Developer** | **Private** |
| --- | --- | --- | --- | --- |
| **Manifest `class`** | `'system'` | `'store'` (accepts legacy `'community'`) | `'developer'` (or sideloaded `'community'`) | `'private'` |
| **Namespace Rules** | `com.toolbox.*` reserved exclusively for System | Publisher-scoped ID (e.g. `dev.<publisher>.*` or reverse-DNS); cannot claim `com.toolbox.*` | Any valid non-`com.toolbox.*` ID | Publisher/org-scoped ID; never listed in public Store |
| **Execution Mode** | `native` | `sandbox-iframe` (or official built-in Store bridge) | `sandbox-iframe` only | `sandbox-iframe` only |
| **System Permissions** | Allowed (`SYSTEM_ONLY_PERMISSIONS`) | Prohibited | Prohibited | Prohibited |
| **Install Eligibility** | Pre-installed by platform | Any user (`app.install.community`) | Local Studio requires `dev.studio.local`; `.tbapp` sideload allowed with explicit trust disclosure | Authorized owner account, org member, or explicit private invite/grant |
| **Disable / Uninstall** | Blocked (`INV-REG-07`) | Allowed (enforces `INV-REG-06`) | Allowed (enforces `INV-REG-06`) | Allowed (enforces `INV-REG-06`) |
| **Default Trust Tier** | `platform` | `verified-publisher` / `signed-publisher` / `platform` | `local-developer` / `self-declared` | `local-developer` / `signed-publisher` / `self-declared` |
| **Visibility** | Installed / Launcher | Public Store catalog & Installed | Local workspace only (never public Store unless published) | Private catalog / owner & designated accounts only |

*Backward compatibility rule:* `validateAppManifest()` accepts `class: 'system' | 'store' | 'developer' | 'private' | 'community'`. Legacy `'community'` resolves via `resolveEcosystemCategory(manifest, installSource)` to `'store'` when coming from `store-builtin` / `store-remote`, or `'developer'` when coming from `developer-studio` / `package-file`.

---

## 3. Pillar 2 — Application Distribution (Local + Real Multi-User Store)

To fulfill the goal that **a third-party developer publishes an app and another person installs it**, `MarketplaceService` must evolve from an IndexedDB-only local store into a **provider-backed Store Registry client** (mirroring `packages/lang-registry/`'s proven local + remote architecture):

### 3.1 Edge Store API (`/api/app-store/v1/*` on existing Cloudflare Worker + D1/Supabase + R2)
Reuses the exact existing deployment topology in `worker/index.js` (`env.REGISTRY_DB` / Supabase + `env.FILES` R2 bucket under `app-store-packages/` prefix):
- `GET /api/app-store/v1/health` — Store availability & schema version.
- `GET /api/app-store/v1/apps` — Search & discovery (`q`, `category`, `publisher`, `trust`, `visibility`, `sort`, `cursor`). Returns public Store listings + authenticated user's authorized Private listings.
- `GET /api/app-store/v1/apps/:appId` — Full listing detail: manifest summary, publisher profile, screenshots, version history, changelog, deprecation banner, permissions, ratings/review summary, compatibility (`minSdkVersion`).
- `GET /api/app-store/v1/apps/:appId/versions/:version/package` — Downloads the immutable `.tbapp` archive from R2 with `X-Package-SHA256` & optional signature metadata.
- `POST /api/app-store/v1/apps/:appId/publish` — Authenticated (`dev.publish` + publisher ownership check), validates manifest, `.tbapp` SHA-256, optional Ed25519 signature, monotonic SemVer (`newVersion > latestVersion`), screenshot/asset limits, stores immutable `.tbapp` in R2, upserts metadata in D1/Supabase.
- `PATCH /api/app-store/v1/apps/:appId` — Metadata updates, **deprecate** (`deprecated: { message, replacementAppId? }`), **unpublish** (soft-delist so existing installs keep working without breaking, new installs blocked), **private access list** (designated emails/account IDs or orgs), and **ownership transfer** (two-step initiate → accept).
- `GET /api/app-store/v1/publishers/:publisherId` — Public publisher profile (display name, verified badge, website, published apps, signing key fingerprint).
- `POST /api/app-store/v1/apps/:appId/reports` — Authenticated abuse/security reporting linked to server moderation queue (replacing local-only reports).

### 3.2 Client-Side `MarketplaceService` Sync (Offline-First, Never Breaks Offline Mode)
- `MarketplaceService` keeps the 182 built-in Madselkie Store listings + local cache in IndexedDB (`toolbox_marketplace_v2`), and merges remote Store listings from `/api/app-store/v1/apps` when online.
- If the remote Store API is unreachable or unconfigured (e.g. offline mode / local unit tests), `MarketplaceService` degrades gracefully to built-in + cached listings without errors.
- Publishing from Developer Studio publishes to the remote Store API when authenticated with `dev.publish` (and syncs back into local `MarketplaceService` cache immediately), while local offline/unauthenticated testing stays cleanly scoped as a **Developer** install rather than pretending to publish globally.

### 3.3 Rich Listing Metadata & Publisher Profiles
- Extend `MarketplaceListing` with:
  - `visibility: 'public' | 'private'`
  - `ecosystemCategory: 'store' | 'private'`
  - `trustLevel: AppTrustLevel`
  - `screenshots: Array<{ url: string; alt: string; width?: number; height?: number }>` (validated data URL / R2 URL, capped count & size)
  - `publisher: DeveloperProfile` (verified status, website, bio, public key fingerprint)
  - `deprecated?: { reason: string; replacementAppId?: string; deprecatedAt: number }`
  - `accessControl?: { allowedAccounts: string[]; allowedDomains?: string[] }` (for `Private` apps)
- Add a **Publisher Profile view** in Tools Manager so clicking a publisher name shows their verification status, website, and all apps they maintain.

---

## 4. Pillar 3 — Installation & Lifecycle (Formal Platform Rules)

Centralize all lifecycle policy checks in `src/runtime/app-policy.ts` and enforce the **four formal platform rules** uniformly across UI, Runtime, CLI, and Snapshot Import:

1. **Rule 1 — Dependent-App Uninstall Protection (Approved in Phase 1, `INV-REG-06`):**
   - Block uninstall by default when installed apps depend on `appId`.
   - Return structured dependent list (`DependentAppsError` / `getUninstallImpact`).
   - Require explicit `{ force: true }` override with impact disclosure; never silently cascade-uninstall dependents.
2. **Rule 2 — Uninstalled-App Notification History (Approved in Phase 1, `INV-NOTIF-01/03`):**
   - Clear active toasts immediately on uninstall; preserve historical entries & timestamps; strip/disable actions referencing uninstalled or disabled apps.
3. **Rule 3 — Sideloading Over an Existing Store App (Approved for Phase 2):**
   - Block by default if a `developer` / `package-file` install targets an `appId` currently installed from the `store` category.
   - Allow replacement **only** when `incoming.developer.id === existing.manifest.developer.id` **AND** the caller passes `{ allowStoreReplacement: true }` after explicit user confirmation in the UI (never allow a different publisher to hijack an installed app's ID or isolated storage!).
4. **Rule 4 — Dependent-Safe Updates & Rollbacks (Approved for Phase 2):**
   - Before applying `updatePackage()` or `rollbackPackage()`, run `registry.checkDependentCompatibility(appId, targetVersion)`.
   - If any installed dependent's SemVer constraint would become unsatisfied, block by default with `DependentCompatibilityError` listing affected dependents and their version requirements.
   - Permit explicit `{ force: true }` override with impact disclosure; never cascade-uninstall dependents.

### Additional Lifecycle Completeness
- **Update Inspection Before Applying:** `getAvailableUpdates()` returns `{ appId, installedVersion, availableVersion, changelogSummary, sdkCompatible, requiredSdkVersion, addedPermissions, removedPermissions, dependentImpact }`. Tools Manager displays new permissions and compatibility warnings **before** the user clicks **Update**.
- **Pre-Install Dependency Resolution:** When installing an app whose dependencies are missing from `AppRegistry` but available in `MarketplaceService`, Tools Manager clearly lists the required dependencies and offers one-click dependency installation (with explicit user consent, never silent background installs).
- **Atomic Integrity Verification:** Every `.tbapp` install or remote Store download verifies SHA-256 digest before touching `AppRegistry`, and verifies Ed25519 signature whenever publisher signing metadata is present.

---

## 5. Pillar 4 — Developer Experience (`Create → Build → Test → Package → Publish → Update`)

Make Developer Studio a cohesive, end-to-end publishing workbench for both **Loom** and **Classic Web** projects — without requiring developers to understand `AppRegistry`, `MarketplaceService`, or IndexedDB internals:

### 5.1 Unified Release Pipeline Inside Developer Studio
Add a guided **Release & Publish** drawer/tab in `DeveloperStudioApp.tsx` (consuming both `LoomWorkspacePanel` compiled output and Classic Web drafts):
1. **Create:** Project templates (Loom App, Classic Utility, File Handler, Assistant-Integrated Tool) with auto-populated valid manifest + publisher namespace (`dev.<publisherId>.<slug>`).
2. **Build & Test:** Automated **Pre-Flight Check** panel running real runtime validators:
   - Manifest schema & reserved namespace check
   - SDK compatibility (`minSdkVersion <= PLATFORM_SDK_VERSION`)
   - Permission audit (flags high-risk permissions & verifies network allowlist origins)
   - Dependency resolution check
   - Sandbox preview boot & `Toolbox.lifecycle.ready()` handshake check (plus Loom `loom test` pass for Loom projects)
   - Package size check (`<= 2 MiB`)
3. **Package:** One-click deterministic `.tbapp` export (with SHA-256 digest and optional publisher Ed25519 signature) + local **Test Install** (installs cleanly as category `developer`, clearly badged `Local Dev`).
4. **Publish:** Choose target (**Public Store** or **Private Distribution**), enter release notes/changelog, attach screenshots, review permission diff against previous published version, and publish directly to `/api/app-store/v1/apps/:appId/publish`.
5. **Update / Deprecate / Unpublish:** Automatic SemVer bump suggestions (`patch` / `minor` / `major`), diff against live published version, deprecation notice editor (with optional replacement app link), and safe unpublish.

### 5.2 External Third-Party Developer Experience (Zero Toolbox Source Required)
To let developers build for Toolbox **without ever cloning the Toolbox repository**:
1. **Publishable TypeScript SDK Types & Documentation (`packages/toolbox-app-sdk/` + public docs page `/docs/sdk`):**
   - Extract/re-export the canonical `ToolboxSDK` ambient TypeScript declarations (`toolbox.d.ts`), manifest JSON Schema (`toolbox-app.manifest.schema.json`), and permission reference directly from `src/sdk/types.ts` and `src/sdk/docs.ts` (single source of truth — zero duplicated docs!).
   - Publish a clear public **Toolbox Developer Guide** (Quickstart, Manifest Reference, Sandbox & Permissions, Files & Storage, Intents & Interop, Packaging `.tbapp`, Signing & Publishing, Testing in Preview).
2. **External CLI Workflow (extending existing `packages/lang-cli/` — no duplicate CLI):**
   - Extend the standalone Loom CLI (`loom`) with first-class Toolbox app packaging & publishing commands (already has `loom build --target toolbox` and Ed25519 key management from Phases 5–7!):
     - `loom app init` — scaffold a standalone Toolbox app project
     - `loom app check` — run manifest, permission, SDK compatibility, and `.tbapp` size pre-flight checks
     - `loom app pack` — emit a deterministic signed `.tbapp` archive
     - `loom app publish [--private]` — authenticate via publisher token/key and publish directly to `https://tlbox.app/api/app-store/v1`
   - Any external developer (using Loom OR plain HTML/CSS/JS with a `manifest.json`) can build, validate, package, sign, and publish from their own terminal, and another user can immediately discover and install it in Toolbox Store!

---

## 6. Pillar 5 — Trust & Governance

1. **Publisher Verification & Signing:**
   - Reuse the Ed25519 publisher key architecture already built in `packages/lang-registry/` (`publisher_keys`, key registration, revocation, audit logs) so a developer has **one** unified Madselkie Publisher Identity across both Loom packages and Toolbox Store apps.
   - Visually distinguish 5 honest trust tiers (`Platform`, `Verified Publisher`, `Signed Publisher`, `Local Developer`, `Self-Declared Package`) across Tools Manager, Install Package, and Permission prompts.
2. **Ownership Continuity & Ownership Transfer:**
   - Every app ID is owned by a `developerId` once registered/published.
   - **Ownership Transfer Protocol:** Current owner initiates transfer to target `developerId` (creates pending transfer record with expiry); target publisher explicitly accepts (and signs/authenticates); audit log records the transfer; `AppRegistry` recognizes the authorized successor on future Store updates without wiping users' isolated app storage.
3. **Private Distribution:**
   - Private apps (`category: 'private'`) require explicit `accessControl` (owner account, designated account emails/IDs, or domain/org).
   - Server enforces authorization on both listing discovery (`GET /api/app-store/v1/apps`) and package download (`GET .../package`).
   - Private apps never appear in public search or unauthenticated catalog responses, and losing access cleanly prevents new installs/updates (while preserving user `/home/*` files).
4. **Application Deprecation & Unpublishing:**
   - **Deprecate:** App remains installable/runnable with a clear non-intrusive deprecation notice and optional link to a replacement app.
   - **Unpublish / Delist:** Removes app from Store discovery and blocks new installs; existing installations remain locally usable (or uninstallable) rather than silently deleted from users' workspaces.
   - **Security Takedown (Admin):** Reserved for confirmed malicious apps; flags installed instances with a security warning and blocks re-launch/re-install.
5. **Security Review & Reporting:**
   - Wire `MarketplaceService.reportListing()` to `POST /api/app-store/v1/apps/:appId/reports` (rate-limited, authenticated, stored in D1/Supabase with status `open | reviewing | resolved | dismissed`) and expose a clean Report dialog in Tools Manager Store detail view.

---

## 7. Phased Implementation Roadmap (5 Controlled Batches)

Each batch has an explicit exit gate (`tsc --noEmit`, Vitest, `npm run build`, `npm run perf:check`, plus E2E proof — never unit tests alone):

| Batch | Focus | Key Modules Touched | Exit Gate |
| --- | --- | --- | --- |
| **Batch 2A** | **Classification, Provenance & Policy Engine** | `src/runtime/manifest.ts`, `src/runtime/app-policy.ts`, `src/runtime/app-registry.ts`, `src/runtime/lifecycle.ts`, `src/runtime/snapshot.ts`, `src/kernel/process-monitor/process-monitor.ts` | **DONE & VERIFIED (`f05e4b67`)** — 8/8 CI & Cloudflare deploy checks passed ([run 52148843679](https://github.com/the-meyiwa/toolbox/actions/runs/52148843679)); live `https://tlbox.app/` bundle `assets/index-DFAt2Wno.js` verified. |
| **Batch 2B** | **Versioning, Dependent-Safe Updates & Governance Rules** | `src/runtime/app-registry.ts`, `src/runtime/lifecycle.ts`, `src/runtime/marketplace.ts`, `src/sdk/types.ts`, `src/apps/app-manager/AppManagerApp.tsx` | **DONE & VERIFIED (`003a8490`)** — 8/8 CI & Cloudflare deploy checks passed on first run ([run 52152063172](https://github.com/the-meyiwa/toolbox/actions/runs/52152063172)); live `https://tlbox.app/` bundle `assets/index-BQvYNeFI.js` verified. |
| **Batch 2C** | **Edge Store API & Multi-User Distribution** | `src/kernel/kernel.ts`, `src/runtime/app-signing.ts`, `src/runtime/app-policy.ts`, `src/runtime/app-registry.ts`, `src/runtime/marketplace.ts`, `src/runtime/lifecycle.ts`, `packages/app-store-server/`, `worker/app-store.js`, `worker/index.js`, `worker/d1-migrations/0002_app_store.sql`, `supabase/migrations/20261227190000_app_store.sql` | **IMPLEMENTED & LOCALLY VERIFIED (Stages 2C.1–2C.4 Green)** — 312/312 active Vitest tests (incl. `SEC-2C-01..12`), `tsc --noEmit`, `npm run build`, `npm run perf:check`, and Worker bundle verification all passed. Awaiting commit/push & D1/Supabase migration rollout. |
| **Batch 2D** | **Tools Manager & Developer Studio UX** | `src/apps/app-manager/AppManagerApp.tsx`, `src/apps/developer-studio/DeveloperStudioApp.tsx`, `src/apps/developer-studio/LoomWorkspacePanel.tsx`, `src/shell/PermissionDialog.tsx` | 4-category filtering & trust badges in Tools Manager, publisher profile view, permission-diff update confirmation, Report dialog, and full Developer Studio `Create → Build → Test → Package → Publish → Update` workflow. |
| **Batch 2E** | **External Third-Party Developer SDK & CLI** | `packages/toolbox-app-sdk/` (generated from `src/sdk/types.ts`), `packages/lang-cli/` (`loom app init/check/pack/publish`), `docs/developer/THIRD_PARTY_SDK.md`, E2E multi-user acceptance suite | Clean-room proof: an external project outside the Toolbox repo builds, validates, packs, signs, and publishes a `.tbapp`, and a separate user account discovers, verifies, installs, runs, and updates it cleanly. |

---

## 8. Explicit Scoping Questions Before Starting Batch 2A

Everything in Batches 2A & 2B is self-contained on the client runtime and already aligned with your approved policies. Before we begin implementation, confirm two architectural choices for Batches 2C & 2E:

1. **Unified Publisher Identity (Recommended):** Should Toolbox Store publishers reuse the exact same Ed25519 publisher identity & key registry already deployed for the Loom Package Registry (`/api/loom-registry/v1/*`), so a developer registers once and can publish both Loom libraries and Toolbox Store apps?
---

## 9. Batch 2A Release Checkpoint & Outstanding Risks

- **Commit:** `f05e4b675c10882aff6084b905fe4480ced94d95` (`origin/main`)
- **GitHub Actions CI ([run 52148843679](https://github.com/the-meyiwa/toolbox/actions/runs/52148843679)):** **7/7 CI jobs PASSED** (TypeScript & Package Isolation `41s`, Unit/Integration/Security Tests `59s`, Production Build & Performance Budgets `1m26s`, Standalone Loom CLI on Ubuntu Node 20 `22s` / Node 22 `34s`, Windows Node 22 `1m2s`, and retried macOS Node 22 `53s`).
- **Production Deployment (`https://tlbox.app/`):** `Workers Builds: toolbox` build `d6477b16-b4c4-4d71-b659-42e442892540` succeeded (`2026-12-27T18:01:33Z`). Confirmed live bundle `assets/index-DFAt2Wno.js` serves Batch 2A policy symbols (`AppPolicyError`, `PRIVATE_ACCESS_DENIED`, `SIDELOAD_OVER_STORE_BLOCKED`, `UNVERIFIED_PUBLISHER_OWNERSHIP`).
- **Outstanding Risks / Dependencies Carrying Forward into Batch 2C:**
  1. **Cryptographic Signature Verification & Key Revocation (Batch 2C):** `AppProvenance` and `evaluateInstallPolicy()` support `verifiedSignature` (`signingScope: 'toolbox-app'`), but live Ed25519 signature verification, key rotation, and revocation propagation against the shared Loom publisher key registry require Batch 2C's remote Store endpoints.
  2. **Multi-User Remote Store & Private ACL Persistence (Batch 2C):** Store publishing, deprecation, unpublishing, and private distribution currently persist in client IndexedDB (`MarketplaceService`); cross-user discovery, immutable R2 `.tbapp` hosting, ownership transfer, and server-side ACL enforcement begin in Batch 2C.
  3. **GitHub Hosted macOS Runner Queue Latency:** Hosted `macos-latest` runners still exhibit variable queue times (queued ~10m on `003a8490` before passing in `45s`).

## 10. Batch 2B Release Checkpoint

- **Commit:** `003a8490fb057619c80aa6cd3a81d72fde28b97f` (`origin/main`)
- **GitHub Actions CI ([run 52152063172](https://github.com/the-meyiwa/toolbox/actions/runs/52152063172)):** **7/7 CI jobs PASSED on first run** (TypeScript & Package Isolation `39s`, Unit/Integration/Security Tests `56s`, Production Build & Performance Budgets `1m23s`, Standalone Loom CLI on Ubuntu Node 20 `29s` / Node 22 `25s`, Windows Node 22 `1m15s`, and macOS Node 22 `45s`).
- **Production Deployment (`https://tlbox.app/`):** `Workers Builds: toolbox` build `604e1f72-821b-4688-a113-084683681771` succeeded (`2026-12-27T18:26:54Z`). Confirmed live bundle `assets/index-BQvYNeFI.js` serves Batch 2B symbols (`DependentCompatibilityError`, `assessUpdateImpact`, `assessRollbackImpact`, `deprecateStoreListing`).
- **Adversarial Gaps Repaired Prior to Release:** Strict SemVer ranges (`~`, `^0.x`, exact pins, comparator conjunctions, prerelease isolation), cycle-safe BFS transitive dependent impact, immutability of already-published stable releases under `allowSameVersionDraft`, server-authoritative (`source === 'server'`) entitlement enforcement on publish/deprecate/unpublish, deprecation `replacementAppId` validation, and persisted Store sanitization stripping tampered `private`/`system` listings.

## 11. Batch 2C Verification Summary (Ready for Checkpoint Review)

- **Stages Completed Sequentially:** `2C.1` (Auth→Entitlements live sync + Web Crypto Ed25519 `toolbox.app.sig.v1` & tamper-evident 24h `toolbox.private-lease.v1`) → `2C.2` (D1 + Supabase parity migrations + provider-neutral `packages/app-store-server/` + `worker/app-store.js`) → `2C.3` (Hybrid offline-first `MarketplaceService` + 5-stage atomic `installFromRemoteStore`/`updateFromRemoteStore` + `refreshPrivateAppAccess`) → `2C.4` (`SEC-2C-01`–`SEC-2C-12` multi-user adversarial suite).
- **Local Verification:** `tsc --noEmit` (0 errors), Vitest **58/59 files / 312/321 tests passed** (9 skipped Daytona live integration tests), `npm run build` passed, `npm run perf:check` **All performance budgets PASSED**, `src/kernel/` & `packages/app-store-server/` isolation verified.
- **Full Threat Model & Evidence:** See [`docs/platform/BATCH_2C_ARCHITECTURE_AND_THREAT_MODEL.md`](./BATCH_2C_ARCHITECTURE_AND_THREAT_MODEL.md).



