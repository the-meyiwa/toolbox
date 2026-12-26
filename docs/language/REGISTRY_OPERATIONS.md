# Loom Registry — Operations & Observability Runbook

---

## 1. Observability Endpoints & Signals

* **Health Check**: `GET /api/loom-registry/v1/health`
  * Returns `{ ok, service, version, environment, packages, publishers }` and `X-Request-Id`.
* **Operational Metrics**: `GET /api/loom-registry/v1/metrics`
  * Exposes live observed counters (never fabricated):
    * `requestsTotal`, `errorsTotal`, `avgLatencyMs`
    * `publishSuccessTotal`, `publishFailureTotal`
    * `downloadsTotal`
    * `authFailuresTotal`, `rateLimitEventsTotal`
    * `storageErrorsTotal`, `dbErrorsTotal`
* **Structured Logs**:
  * Emitted by `worker/loom-registry.js` via `onLog` as JSON lines tagged with `requestId`, `method`, `path`, `status`, `latencyMs`, and `actor`.
  * All log payloads pass through `redactForLogs()` (`packages/lang-registry/config-validator.ts`), which scrubs `Authorization`, `token`, `secret`, `password`, `privateKeyPkcs8Base64`, `SUPABASE_SERVICE_ROLE_KEY`, `Bearer ...`, and `ltok_...` strings.

---

## 2. Operational Protections

* **Rate Limiting**: Per-IP request window (`200/min`), per-IP/handle authentication failure throttle (`10/min` -> `429 AUTH_THROTTLED`), per-publisher publish throttle (`30/min` -> `429 PUBLISH_RATE_LIMITED`), and publisher creation throttle (`10/min`).
* **Transactional Publish Rollback**: If a PostgreSQL commit fails after an archive uploads to R2, `LoomRegistryServer` immediately deletes the uploaded R2 object and records a `storage.rollback` audit event.
* **Concurrent Publish Protection**: In-flight per-`name@version` lock plus PostgreSQL `unique (package_id, version)` (`23505` -> `409 VERSION_IMMUTABLE`) guarantees no race condition can overwrite a published release.

---

## 3. Incident Troubleshooting

| Symptom | Diagnosis | Remediation |
| --- | --- | --- |
| `503 REGISTRY_NOT_CONFIGURED` | Missing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REGISTRY_PUBLIC_URL`, or `FILES` R2 binding | Run `wrangler secret list` and verify `wrangler.jsonc` / `wrangler.staging.jsonc` bindings. |
| `503 STORAGE_ERROR` / `STORAGE_UNAVAILABLE` | R2 bucket write/read failure | Check Cloudflare R2 status, bucket name (`toolbox-files`), and `storageErrorsTotal` in `/v1/metrics`. |
| `503 DATABASE_ERROR` | Supabase PostgREST unreachable or schema out of date | Check Supabase health and confirm `loom_schema_migrations` includes `20261226160000`. |
| `403 PUBLISHER_INACTIVE` | Publisher account suspended | Inspect `loom_publishers.status`; reactivate only after security review. |
| `E606` on install | Signing key revoked or signature tampered | Inspect publisher's key status on `/registry`; upgrade to a release signed by an active key. |
