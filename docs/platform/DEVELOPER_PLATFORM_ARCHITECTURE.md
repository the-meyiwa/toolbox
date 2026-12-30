# Toolbox Developer Platform — Architectural Audit & Implementation Specification

> **Target Domain:** `https://developers.tlbox.app`  
> **Parent Ecosystem:** Toolbox (`https://tlbox.app`)  
> **Application Directory:** `apps/developers` (independently deployable Next.js App Router application)  
> **Audit Date:** 2026-12-30

---

## 1. Existing Toolbox Ecosystem Audit

Before writing any code for the Developer Platform, the existing repository (`/Users/Meyiwa/Documents/GitHub/toolbox`) was audited across all ten areas.

### 1.1 Existing Frontend & Runtime Architecture
- **Core Toolbox App (`tlbox.app`)**: Vite 6 + React 19 + TypeScript SPA built into `./dist` and served by a Cloudflare Worker (`worker/index.js`, `wrangler.jsonc`). It is **not** Next.js.
- **Kernel & Runtime (`src/kernel/`, `src/runtime/`)**: Cleanly separated React-free kernel (`AuthService`, `EntitlementService`, `VfsService`, `WindowManager`) and sandboxed app runtime (`AppRegistry`, `AppRuntime`, `HostBridge` with `<iframe sandbox="allow-scripts">`).
- **Sibling Next.js Standards**: Recent MADSELKIE web apps (`madselkie-site`, `ccr-forms-app`) use Next.js 16 (App Router, `proxy.ts`, async `cookies()`/`params`/`searchParams`), React 19, Tailwind CSS v4, `@supabase/ssr`, `lucide-react`, and `zod`.

### 1.2 Shared Authentication (Supabase Auth)
- **Single Auth Source of Truth**: Supabase project `ssoruyruzbvgyondxlgj` (`https://ssoruyruzbvgyondxlgj.supabase.co`).
- **Supported Sign-In Methods**: Google OAuth, GitHub OAuth, Email/Password, and Passkeys (Microsoft/Outlook OAuth is explicitly removed and must not be added).
- **Identity Reuse**: `auth.users` and `public.profiles` (`id`, `email`, `display_name`, `username`, `avatar_url`, `profile_picture`) are the canonical user tables.
- **Authorization Separation**: Ordinary Toolbox users must not receive developer infrastructure access automatically. `EntitlementService` already distinguishes `guest | standard | developer | admin` and uses `toolbox_private.admin_owners` for platform owners. The Developer Platform extends this boundary server-side via `public.developer_profiles` and `public.developer_ai_entitlements`.

### 1.3 Existing PostgreSQL Schema & Cloudflare D1 Split
- **Supabase PostgreSQL (`supabase/`)**:
  - `public.profiles`, `public.saved_artifacts`, `public.user_quotas`, `public.user_settings` (`schema.sql`)
  - `toolbox_private.admin_owners`, `toolbox_private.admin_tool_grants`, `toolbox_private.is_admin_owner()` (`admin.sql`)
  - `toolbox_private.subscriptions`, `toolbox_private.subscription_events`, `toolbox_private.active_plan(uuid)` (`subscriptions.sql`)
  - `toolbox_private.assistant_credit_accounts`, `toolbox_private.assistant_credit_budgets`, `toolbox_private.assistant_credit_attempts` (`assistant-credits.sql`)
  - `toolbox_private.trusted_users`, `toolbox_private.assistant_provider_daily`, `toolbox_private.assistant_model_setting` (`assistant-provider-policy.sql`)
  - `public.loom_publishers`, `public.loom_packages`, `public.loom_package_versions`, `public.loom_signing_keys`, `public.loom_security_advisories` (`migrations/20261226160000_loom_registry.sql`)
  - `public.store_apps`, `public.store_app_versions`, `public.store_orgs`, `public.store_org_members`, `public.store_app_acl` (`migrations/20261227190000_app_store.sql`)
- **Cloudflare D1 + R2 (`worker/d1-migrations/`)**:
  - Production Loom Package Registry (`/api/loom-registry/v1/*`) and Remote App Store (`/api/app-store/v1/*`) run on Cloudflare Workers backed by D1 (`loom-registry-prod`) and R2 (`toolbox-files`), with Supabase Auth JWT verification for authenticated store requests.

### 1.4 Existing Design System (`src/design-system/tokens.css`)
- **Quiet Technical Luxury** aesthetic:
  - Dark surfaces: `#0a0a0c` (canvas), `#101013` (primary surface), `#141418` (secondary), `#18181d` (subtle), `#1f1f25` (hover)
  - Dark text: `#f3f3f5` (primary), `#a1a1aa` (secondary), `#8c8c96` (muted)
  - Dark borders: `#222229` (default), `#19191f` (subtle), `#32323b` (strong)
  - Accent: `#91b4e5` (dark accent) / `#466b9b` (light accent), status `#64c598` (ok), `#e7b45d` (warn), `#f07878` (danger)
  - Typography: Geist (`--tb-font-sans`) + JetBrains Mono (`--tb-font-mono`)
- The Developer Platform adopts these exact surface, border, typography, and status tokens in a **dark-first** developer console aesthetic.

### 1.5 Existing AI Infrastructure (`server-assistant-*.js`)
- Managed AI runs on the Render Node backend (`https://toolbox-signaling.onrender.com`) behind Cloudflare Worker `/api/*`.
- **Credit & Policy Model**: Nano-USD credit reservations (`assistant_credit_reserve` / `assistant_credit_settle`), per-provider daily limits, and platform monthly safety caps.
- **Configured Model Families**: Observed in `server-assistant-policy.js` & `server-assistant-credits.js` (e.g., `gpt-6-luna`, `gpt-6.1-sol`, `gpt-5-mini`, `gpt-4.1-mini`, `gpt-4.1-nano`, `gemini-3.8-flash`, `openrouter/free`).
- **Critical Boundary**: There is currently **no external developer-key AI gateway endpoint** deployed on Render yet. Therefore, the Developer Platform implements:
  1. The real database tables (`developer_ai_entitlements`, `developer_app_ai_policies`, `developer_ai_usage_events`),
  2. The server-side **Three-Identity Entitlement Verification Contract** (`apps/developers/src/lib/entitlements/ai-gateway.ts`),
  3. Live model catalogue loading from server configuration (`TOOLBOX_AI_MODELS_JSON` or gateway health probe), explicitly flagging integration boundaries rather than fabricating live model completions or fake metrics.

### 1.6 Existing Loom Ecosystem & Live Registry
- **Standalone CLI**: `@madselkie/loom` (`v0.7.0`, zero runtime dependencies), `project.loom` manifest, `project.lock` lockfile, `loom fmt`, `loom test`, `loom build`, `loom publish`.
- **Standard Library (`packages/lang-stdlib/`)**: 13 implemented Tier 1 portable modules (`std/text`, `std/collections`, `std/math`, `std/json`, `std/task`, `std/path`, `std/time`, `std/validate`, `std/regex`, `std/crypto`, `std/log`, `std/test`, `std/ui`).
- **Toolbox Application API (`packages/lang-target-toolbox/`)**: 13 `toolbox/*` modules with static symbol-level permission inference and compile-time `allow_origins` / `deny_permissions` guardrails.
- **Live Registry**:
  - Website: `https://tlbox.app/registry`
  - API Base: `https://tlbox.app/api/loom-registry/v1`
  - Verified read endpoints: `GET /v1/health`, `GET /v1/packages`, `GET /v1/packages/:name`, `GET /v1/publishers`, `GET /v1/publishers/:name`, `GET /v1/publishers/:name/packages`, `GET /v1/advisories`.

---

## 2. Target Architecture for `developers.tlbox.app`

### 2.1 Standalone Deployment Layout
- Located at `apps/developers` inside the `toolbox` repository so database migrations (`supabase/migrations/`) and ecosystem docs stay synchronized while Vercel deploys `apps/developers` independently as its own Next.js 16 project (`Root Directory: apps/developers`).
- Zero modifications to existing `tlbox.app` Vite/Worker bundles, authentication flows, or Loom Registry routes.

### 2.2 Three-Identity Security Model
Every privileged developer operation enforces three separate identities:
1. **Toolbox User (`auth.users.id`)**: Authenticated via shared Supabase Auth cookies (`@supabase/ssr`). Can use `tlbox.app`, holds optional user subscription (`toolbox_private.active_plan(user_id)`).
2. **Developer (`public.developer_profiles`)**: Explicitly onboarded developer identity (and optional `developer_organizations` membership) bound to `auth.users.id`. Controls workspace ownership, application lifecycle, API credentials, and AI access requests.
3. **Registered Application (`public.developer_applications`)**: Identified by unique `app_<id>` and authenticated via hashed API keys (`tlbox_live_...` / `tlbox_test_...`).

When an external application invokes Toolbox AI on behalf of an end user, the gateway contract requires verifying **all six checks independently**:
1. Application exists and is `active`
2. API key hash matches, is unrevoked, unexpired, and matches environment/scope
3. Developer holds `active` AI entitlement AND application has AI policy enabled
4. End user is authenticated (`end_user_id` verified via Supabase JWT — never trusted from client body alone)
5. End user holds required subscription/credit entitlement when `require_end_user_entitlement = true`
6. Per-key RPM rate limits, per-application monthly token budgets, and developer entitlement limits are within bounds

### 2.3 Database Migration (`supabase/migrations/20261230180000_developer_platform.sql`)
Additive, idempotent, RLS-enforced migration adding:
- `public.developer_profiles`
- `public.developer_organizations`
- `public.developer_organization_members`
- `public.developer_applications`
- `public.developer_api_keys` (stores `key_hash` SHA-256 only; plaintext never persisted)
- `public.developer_ai_entitlements`
- `public.developer_app_ai_policies`
- `public.developer_api_usage_events`
- `public.developer_ai_usage_events`
- `public.developer_audit_events`

All policies use `TO authenticated` with `(select auth.uid())` caching, explicit `USING` + `WITH CHECK` on updates, full foreign-key indexing, and append-only audit/usage integrity.


## Runtime Data Plane (`/api/developer/v1/*`)

Implemented in `toolbox/server-developer-gateway.js` and mounted in `toolbox/server-handler.js` (exposed through `https://tlbox.app/api/developer/v1/*` via the existing Cloudflare Worker `/api/*` proxy):

| Endpoint | Auth & Scope | Purpose |
| :--- | :--- | :--- |
| `GET /api/developer/v1/health` | Public | Reports gateway DB readiness, configured upstream AI providers, and live model count. |
| `GET /api/developer/v1/ai/models` | Public or API Key (`apps:read`) | Returns live configured AI models backed by server provider credentials (optionally filtered by caller entitlements/policy). Never fabricates unconfigured models. |
| `GET /api/developer/v1/apps/me` | API Key (`apps:read`) | Verifies SHA-256 key hash in constant time, app status, developer approval, origin rules, and RPM limits; returns application + credential metadata. |
| `GET /api/developer/v1/usage` | API Key (`usage:read`) | Returns real recorded API & AI usage summaries (`?days=7\|30\|90`) for the authenticated application. |
| `POST /api/developer/v1/ai/chat/completions` | API Key (`ai:invoke`) + End-User JWT (`X-Toolbox-User-Token` when required) | Enforces all six checks of the Three-Identity Entitlement Contract, routes to configured OpenAI-compatible upstream providers (JSON or SSE), and records real token/latency telemetry into `developer_ai_usage_events` and `developer_api_usage_events`. |
