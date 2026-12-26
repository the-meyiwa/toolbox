# Loom Registry — Security Architecture & Audit Record

---

## 1. Security Boundaries Verified (Phase 6)

### Authentication & Authorization
* **Server-Derived Identity**: Every mutating endpoint resolves publisher identity strictly from SHA-256 hashed Bearer tokens in `loom_auth_tokens`; client-supplied publisher fields in request bodies or signatures are cross-checked against the authenticated session and rejected (`403` / `400`) on mismatch.
* **Immediate Suspension & Revocation**: `authenticate()` re-checks `publisher.status === 'active'` and `session.revokedAt === null` on every authenticated request. Suspending a publisher immediately invalidates active tokens and blocks logins (`403 PUBLISHER_INACTIVE`).
* **Private Credential Isolation**: Publisher login secret hashes live exclusively in `public.loom_publisher_credentials` with RLS enabled and zero public policies (service-role only).
* **IDOR Prevention**: Publishers can only manage keys, deprecate/yank packages, and read audit logs belonging to their own handle (`403 FORBIDDEN` on cross-publisher attempts).

### Cryptography (Ed25519 + SHA-256)
* Uses platform-native Web Crypto (`crypto.subtle` Ed25519 and SHA-256) with zero homemade cryptographic primitives.
* **SPKI Validation at Registration**: `validateEd25519PublicKeySpki` imports uploaded keys via `crypto.subtle.importKey('spki', ..., { name: 'Ed25519' })` before storing them, rejecting malformed or non-Ed25519 keys (`400 INVALID_KEY`).
* **Private Key Confinement**: Private keys are generated locally, saved with `0600` permissions in `~/.loom/keys/` (CLI) or kept strictly in volatile session memory (Studio/Web), and are never sent to or backed up by the registry backend. (Hardware-backed OS Keychain/HSM storage is not yet implemented and is not claimed.)
* **Strict Trust Policy**: Missing signatures, invalid signatures, publisher mismatches, tampered archives, and revoked keys all fail verification (`E606`) under the default `strict` trust policy.

### Archive & API Hardening
* **Zero Install Scripts**: Loom packages contain source/docs/assets only; installation never executes package code.
* **Path & Unicode Safety**: Rejects `..` traversal, absolute paths, Windows backslashes, null bytes, control characters, Unicode bidi override characters (`U+202A–U+202E`, `U+2066–U+2069`), non-NFC Unicode paths, symlinks, duplicate entries, and excluded secret files (`.env*`, `*.pem`, `*.key`, `id_ed25519`).
* **API Protections**: Enforces `Content-Type: application/json` (`415` on content-type confusion), JSON object root validation, body size caps (`413`), CORS origin allowlist, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` on auth responses, and rate limiting (`429`).

---

## 2. Unresolved & Deferred Risks (Tracked Transparently)

1. **Per-Isolate Rate Limiting**: In-memory sliding-window buckets in `LoomRegistryServer` operate per Cloudflare Worker isolate; under high distributed abuse, pairing with Cloudflare WAF Rate Limiting Rules or Durable Objects is recommended.
2. **OS Keychain / Hardware Key Storage**: CLI private keys use `0600` local filesystem storage (`~/.loom/keys/`); native macOS Keychain / Windows Credential Manager / YubiKey PIV support remains deferred.
3. **Malware / Static Source Scanning**: Zero install scripts prevents install-time code execution, not malicious runtime logic inside imported Loom functions. Toolbox's static permission inference (`E408`/`E409`) and `SandboxFrame` CSP mitigate runtime impact for Toolbox apps.
