# Authentication, Roles, Entitlements & Security Boundaries

## 1. Authentication Architecture (`IMPLEMENTED`)

Authentication is powered by **Supabase GoTrue** (`src/kernel/auth/auth-service.ts:1-646`):
* **Supported Flows**: Email/password sign-in (`/auth/v1/token?grant_type=password`), sign-up (`/auth/v1/signup`), OAuth redirect (`google`, `github` via `/auth/v1/authorize`), and JWT refresh (`/auth/v1/token?grant_type=refresh_token`).
* **Session Persistence & Legacy Mirroring**:
  * Stored in `localStorage` under `toolbox.v2.auth_session` via `createPersistedStore`.
  * Mirrored into legacy keys (`toolbox_supabase_session`, `toolbox_supabase_session` alt) by `mirrorLegacySupabaseSession()` (`auth-service.ts:73-164`) so bridged legacy tools and Cloud Files authenticate seamlessly.
  * `installAuthBridge()` (`src/runtime/legacy-bridge/auth-bridge.ts:16-80`) parses OAuth redirects on boot, installs `session-keeper` for proactive token refresh, and subscribes `kernel.auth.store` → `kernel.entitlements.setAuthenticatedUser()`.

---

## 2. Account Roles & Entitlements (`IMPLEMENTED` client-side, `PARTIALLY IMPLEMENTED` server-side)

`EntitlementService` (`src/kernel/entitlements/entitlement-service.ts:1-190`) evaluates account roles and capabilities:

| Role | Resolution Logic | `app.install.community` / `app.run` | `dev.studio.local` | `dev.publish` / `dev.monetize` |
| --- | --- | --- | --- | --- |
| `guest` | `user.authenticated === false` | Allowed | **Denied** | **Denied** |
| `standard` | Authenticated user without admin email, `role: 'developer'`, or `developer.registered` | Allowed | **Denied** | **Denied** |
| `developer` | Authenticated + (`user.role === 'developer'` or `developer.registered === true`) | Allowed | **Allowed** | Allowed only if `verified && subscriptionStatus in ('active','trialing') && not expired` |
| `admin` | Authenticated + `user.role === 'admin'` or hardcoded owner email set (`ADMIN_OWNER_EMAILS`) | Allowed | **Allowed** | Depends on developer subscription fields |

```mermaid
flowchart TD
  Auth["AuthService (Supabase JWT)"] --> Bridge["auth-bridge.ts"]
  Bridge --> Ent["EntitlementService (AccountRole: guest | standard | developer | admin)"]
  Ent -->|"can('dev.studio.local')"| Shell["DesktopShell (Filters Dock, Launcher, Surface)"]
  Ent -->|"can('dev.studio.local')"| Runtime["AppRuntime.launchApp('com.toolbox.studio')"]
  Ent -->|"store.subscribe() revocation"| Close["Auto-close active Studio instances"]
  Ent -->|"can('dev.studio.local')"| StudioUI["DeveloperStudioApp (Access Denied fallback)"]
```

---

## 3. Client-Enforced vs Server-Enforced Security Boundaries

> **Critical Architectural Distinction**: Do not treat client-side checks as server-enforced security.

| Security Control | Enforcement Location | Status & Evidence |
| --- | --- | --- |
| **Sandboxed App Isolation** | **Browser** (`<iframe sandbox="allow-scripts">` + CSP `connect-src 'none'`) | **IMPLEMENTED** (`iframe-host.tsx:166-181`, `sandbox-bootstrap.ts:4-5`). Prevents DOM, cookie, localStorage, IndexedDB, and direct network access. |
| **Runtime Permission Prompts** | **Browser** (`PermissionService` + `HostBridge`) | **IMPLEMENTED** (`permissions.ts:179-220`, `host-bridge.ts:124-135`). First-use prompt for non-system apps; rate limit 60 RPC/sec. |
| **Network Origin Allowlist** | **Browser** (`HostBridge` `net.fetch`) | **IMPLEMENTED** (`host-bridge.ts:459-502`). HTTPS-only, exact origin match, `credentials: 'omit'`, `redirect: 'error'`, 2 MiB cap. |
| **Developer Studio Access** | **Browser only** (`EntitlementService`, `AppRuntime`, `DesktopShell`, `DeveloperStudioApp`) | **IMPLEMENTED (Client-Only)**. There are currently **no** `/api/studio` or `/api/dev` server routes in `server-handler.js`. A user with browser DevTools could bypass client checks, though no server-side developer secrets or privileged backend APIs are exposed to them. |
| **Online File Storage (R2)** | **Server (Cloudflare Worker)** | **IMPLEMENTED** (`worker/storage.js:43-106`). Verifies Supabase Bearer JWT via `/auth/v1/user`, enforces `parts[1] === user.id`, checks PostgreSQL plan quotas via `toolbox_storage_limits` RPC, and uses HMAC-SHA256 60-second signed URLs. |
| **Remote Linux Sandboxes** | **Server (Render Node.js)** | **IMPLEMENTED** (`server-lib/environments/`, `server-security.js`). Verifies Supabase JWT and enforces per-user sandbox quotas (`TOOLBOX_ENV_MAX_PER_USER=2`, `MAX_RUNNING=1`). |
| **Assistant Quotas & Billing** | **Server (Render Node.js + Supabase)** | **IMPLEMENTED** (`server-assistant-quota.js`, `server-assistant-credits.js`, `server-billing.js`, `server-flutterwave.js`). |
| **Package Integrity vs Authenticity** | **Browser** (`packaging.ts`) | **PARTIALLY IMPLEMENTED**: SHA-256 verifies `.tbapp` payload integrity, **not** cryptographic publisher authenticity (no PKI / signing keys). |
