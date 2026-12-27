# Security & Trust Model

## Application Trust Classes

| Class | Execution Mode | Privileges |
| --- | --- | --- |
| `system` | `native` (in-process) | Built-in Toolbox applications only; cannot be declared by third-party or private packages. |
| `community` | `sandbox-iframe` | Store/community packages; `sandbox="allow-scripts"` (no `allow-same-origin`), strict CSP, explicit permissions only. |
| `private` | `sandbox-iframe` | Developer-built or imported `.tbapp` packages; identical sandbox isolation to `community`. |

`validateAppManifest()` strictly rejects:
- Non-system packages requesting `class: "system"`, `runtime.mode: "native"`, or `SYSTEM_ONLY_PERMISSIONS` (`system:processes`, `system:apps`, `system:settings`).
- Manifests declaring `runtime.minSdkVersion` incompatible with `PLATFORM_SDK_VERSION` (`1.0.0`).
- Invalid or emoji-bearing names/icons, script/event-handler tags in custom SVGs (`sanitizeAppSvg`).

## Sandbox Isolation & RPC Protocol Hardening

1. **Iframe Sandbox & CSP (`src/runtime/bridge/sandbox-bootstrap.ts`, `src/runtime/hosts/iframe-host.tsx`)**:
   - `sandbox="allow-scripts"` without `allow-same-origin` ensures a `null` origin (no access to parent DOM, cookies, `localStorage`, or IndexedDB).
   - Strict CSP: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';`.
   - `MessageChannel` handshake validates a per-instance one-time `nonce` and detaches the `window` message listener immediately after binding.
   - `SandboxFrame` validates incoming `tb:rpc-req` (`finite numeric id`, `non-empty method <= 80 chars`) and `tb:app-intent-res` frames before touching `HostBridge`, returning sanitized `INVALID_PARAMS` errors on malformed input.
2. **Lifecycle & Rate-Limit Enforcement (`src/runtime/bridge/host-bridge.ts`)**:
   - Suspended, crashed, and closing instances are rejected with `INSTANCE_INACTIVE`.
   - Non-system apps are limited to `60 RPC calls/second` (`RATE_LIMITED`).
3. **Filesystem Traversal & Partition Isolation**:
   - `HostBridge.isAppDataPath()` normalizes paths via `normalizePath()` before deciding whether a request targets the app's private `/apps/<id>/data` partition, preventing traversal strings like `/apps/a/data/../../b/data/secret` from being misclassified under `storage`.
   - `ScopedVfs` independently enforces `normalizePath()` (forbidding `.` and `..` segments) and blocks all cross-app `/apps/<other>` reads and writes.
4. **Network SSRF & Same-Origin Controls**:
   - Both `normalizeHttpsOrigin()` (manifest validation) and `HostBridge` `net.fetch` enforce HTTPS-only origins and reject loopback, private, link-local, CGNAT, and internal hosts (`localhost`, `*.local`, `*.internal`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `100.64-127.*`, `::1`, `fe80:*`, `fc*/fd*`, `::ffff:*`).
   - Non-system apps are additionally blocked from issuing `net.fetch` requests to Toolbox's own host origin (`globalThis.location.origin`), always send `credentials: "omit"` and `redirect: "error"`, and are bounded by a `25s` timeout and `2 MiB` response cap.
5. **Intent Protocol Safety**:
   - Both `HostBridge` and `InteropService` reject `javascript:`, `vbscript:`, and `data:text/html` URLs in `open-url` intents and cap RPC intent payloads at `256 KiB`.

## Entitlement & Publishing Boundaries

- **Client-Enforced Runtime Gates**: `AppRuntime.launchApp('com.toolbox.studio')` enforces `dev.studio.local`, and `AppRuntime.publishStoreListing()` / `unpublishStoreListing()` enforce `dev.publish` (requiring a verified, active developer entitlement snapshot). Revoking `dev.studio.local` immediately closes open Developer Studio instances.
- **Honest Boundary Distinction**: Browser-side entitlement and permission checks protect local session state and sandbox boundaries; authoritative multi-user publishing, billing, and remote Loom package registry security (`https://tlbox.app/api/loom-registry`) are enforced server-side via Supabase authentication, PostgreSQL RLS, Cloudflare Workers, and Ed25519 signature verification.
