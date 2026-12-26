# Loom Registry — Backup & Disaster Recovery Plan

---

## 1. Data Inventory & Backup Scope

| Asset | Storage | Backup Mechanism | Retention | Contains Private Keys? |
| --- | --- | --- | --- | --- |
| Registry metadata (publishers, public keys, packages, versions, dependencies, signatures, advisories, audit logs) | Supabase PostgreSQL | Automated daily backups + Point-in-Time Recovery (PITR) | 30 days daily / 7 days PITR | **No** (public SPKI keys & SHA-256 hashes only) |
| Immutable package archives (`loom-packages/<name>@<version>.loompkg`) | Cloudflare R2 (`toolbox-files`) | R2 Object Versioning / scheduled cross-bucket replication | Indefinite (immutable releases) | **No** |
| Publisher Ed25519 private signing keys | Publisher's local machine (`~/.loom/keys/`) | Publisher's own encrypted backup / password manager | Owner-managed | **Local only — NEVER backed up by registry** |

---

## 2. Recovery Procedures

### A. Database Recovery (Supabase PostgreSQL)
1. Pause write traffic (temporarily disable publish routes or switch Worker to read-only maintenance mode).
2. Restore PostgreSQL via Supabase Dashboard -> Database -> Backups / PITR to the target recovery timestamp.
3. Verify schema integrity:
   ```sql
   select count(*) from public.loom_packages;
   select count(*) from public.loom_package_versions;
   select count(*) from public.loom_signing_keys;
   ```
4. Reconcile against Cloudflare R2: for every row in `public.loom_package_archives`, verify `env.FILES.head(r2_object_key)` exists and archive bytes match `sha256_integrity` using `unpackAndVerifyArchive()`.
5. Re-enable traffic and run `node scripts/loom-registry-smoke.mjs --url <registry-url>`.

### B. R2 Archive Reconciliation
* Because every published archive is immutable and content-verified by `sha256_integrity` in PostgreSQL, missing R2 objects can be restored from the cross-bucket replica and verified byte-for-byte against `loom_package_archives.sha256_integrity` before serving.

### C. Publisher Private Key Loss
* The registry cannot recover a lost Ed25519 private key (by design). The publisher must:
  1. Authenticate via `loom login`.
  2. Revoke the lost key: `loom publisher revoke-key <old-fingerprint> --reason "Lost key"`.
  3. Generate & register a replacement key: `loom publisher keygen --label "recovery-key"`.
  4. Publish a new patch release signed by the replacement key.

---

## 3. Restoration Testing Status

* **Local Verification**: Archive integrity verification, compensating R2 rollback cleanup, and lockfile reproducibility are verified in `tests/integration/lang-phase6-production.test.ts`.
* **Staging Restoration Drill**: **Blocked by owner action** until Staging Supabase and Staging R2 (`toolbox-files-staging`) are provisioned and backed up in the owner's cloud accounts.
