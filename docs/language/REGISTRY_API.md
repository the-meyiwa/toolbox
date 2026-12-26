# Loom Package Registry — `/v1` API Reference & Operations Guide

## 1. Base URL & Versioning

All endpoints are versioned under `/v1` (exposed behind Cloudflare Worker edge routing at `/api/loom-registry/v1/*` or directly on a standalone registry host). Every response includes `X-Loom-Registry-API: v1`.

Error envelopes use a uniform, non-leaking structure:

```json
{
  "ok": false,
  "code": "VERSION_IMMUTABLE",
  "error": "Version @madselkie/collections@1.0.0 already exists and cannot be overwritten."
}
```

Internal database errors and stack traces are never returned to clients.

---

## 2. Endpoints

### Health & Observability
| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | Public | Service status, API version, package & publisher counts |
| `GET` | `/v1/audit-logs` | Bearer | Authenticated publisher's own audit event stream (zero secrets logged) |

### Authentication
| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/v1/auth/login` | Public | Exchanges `{ handle, secret }` for a time-limited Bearer session token (SHA-256 hashed server-side; throttled on repeated failures) |
| `POST` | `/v1/auth/logout` | Bearer | Revokes active session token |
| `GET` | `/v1/auth/whoami` | Bearer | Returns `{ publisher, verified, expiresAt }` |

### Packages & Archives
| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/v1/packages` | Public | Search & discover (`?q=&publisher=&target=&sort=updated\|popular\|recent&page=1&limit=20`) |
| `GET` | `/v1/packages/:name` | Public | Full package details, versions, advisories, and publisher public keys (`@scope/name` URL-encoded) |
| `GET` | `/v1/packages/:name/versions` | Public | SemVer-descending version history (including yanked records) |
| `GET` | `/v1/packages/:name/:version` | Public | Immutable version metadata, integrity digest, and Ed25519 signature |
| `GET` | `/v1/packages/:name/:version/download` | Public | Downloads canonical `loom.archive.v1` bytes with `X-Loom-Integrity` & `Cache-Control: immutable` |
| `POST` | `/v1/packages` | Bearer | Publishes an initial package version (alias of `POST /v1/packages/:name/versions`) |
| `POST` | `/v1/packages/:name/versions` | Bearer | Publishes a new immutable version (validates identity, scope ownership, SemVer, archive safety, SHA-256, and Ed25519 signature against an active non-revoked publisher key) |
| `POST` | `/v1/packages/:name/deprecate` | Bearer | Marks package deprecated with `{ message }` |
| `POST` | `/v1/packages/:name/yank` | Bearer | Marks `{ version, reason }` yanked while preserving immutable historical metadata & archive integrity |

### Publishers & Ed25519 Public Keys
| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/v1/publishers` | Public | Lists registered publishers |
| `POST` | `/v1/publishers` | Public/Auth | Registers a new publisher namespace (`handle`, `displayName`) |
| `GET` | `/v1/publishers/:name` | Public | Publisher profile, verification badge, and Ed25519 public key fingerprints |
| `GET` | `/v1/publishers/:name/packages` | Public | Lists packages owned by publisher |
| `POST` | `/v1/publishers/:name/keys` | Bearer (self) | Registers a public Ed25519 SPKI key (`publicKeySpkiBase64`, `label`) |
| `POST` | `/v1/publishers/:name/keys/:fingerprint/revoke` | Bearer (self) | Revokes a signing key (`{ reason }`); blocks future verification of that key |

### Security Advisories
| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/v1/advisories` | Public | Lists advisories (optionally filtered by `?package=`) |

---

## 3. Operational Protections & Key Recovery

* **Rate Limiting**: Sliding-window per-IP request limiter (`429 RATE_LIMITED`), per-publisher publish throttle (`429 PUBLISH_RATE_LIMITED`), and per-IP/handle authentication failure throttle (`429 AUTH_THROTTLED`).
* **Request Size Caps**: Enforced at `MAX_ARCHIVE_SERIALIZED_BYTES + 256 KiB` (`413 PAYLOAD_TOO_LARGE`).
* **Key Rotation & Recovery**:
  1. Generate a replacement key locally: `loom publisher keygen --label "2027-key"` (saves private key to `~/.loom/keys/<publisher>/` with `0600` permissions and registers the public SPKI key).
  2. Back up `~/.loom/keys/` into an encrypted password manager or offline hardware vault (never commit to Git or place in a project directory).
  3. If a key is compromised or lost, immediately run `loom publisher revoke-key <fingerprint> --reason "Compromised"` (or revoke from the Registry Publisher Dashboard) and publish a fresh patch version signed by your active replacement key.
