-- =============================================================================
-- Cloudflare D1 (SQLite) Migration: 0002_app_store.sql
-- Toolbox Remote App Store & Private Distribution Schema (Phase 2 — Batch 2C)
-- =============================================================================
-- Additive, non-destructive migration. Reuses shared loom_publishers,
-- loom_signing_keys, loom_auth_tokens, and loom_audit_logs from 0001_loom_registry.sql.
-- Note: SQLite ALTER TABLE ADD COLUMN does not support IF NOT EXISTS; apply via
-- `wrangler d1 migrations apply REGISTRY_DB --remote` so D1 tracks migration state.
-- =============================================================================
PRAGMA foreign_keys = ON;

-- Distinguish key rotation vs key compromise (NULL defaults fail-closed to 'compromise')
ALTER TABLE loom_signing_keys ADD COLUMN revocation_type TEXT
  CHECK (revocation_type IS NULL OR revocation_type IN ('rotation', 'compromise'));

CREATE TABLE IF NOT EXISTS store_apps (
  app_id TEXT PRIMARY KEY CHECK (
    length(app_id) BETWEEN 3 AND 64
    AND app_id NOT LIKE 'com.toolbox.%'
    AND app_id = lower(app_id)
  ),
  owner_publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unpublished', 'takedown')),
  deprecated INTEGER NOT NULL DEFAULT 0,
  deprecation_reason TEXT,
  replacement_app_id TEXT,
  deprecated_at TEXT,
  deprecated_by TEXT,
  acl_version INTEGER NOT NULL DEFAULT 1,
  screenshots_json TEXT NOT NULL DEFAULT '[]',
  pricing_json TEXT NOT NULL DEFAULT '{"model":"free"}',
  authorized_successors_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_store_apps_owner ON store_apps(owner_publisher);
CREATE INDEX IF NOT EXISTS idx_d1_store_apps_vis_status ON store_apps(visibility, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS store_app_versions (
  app_id TEXT NOT NULL REFERENCES store_apps(app_id) ON DELETE RESTRICT,
  version TEXT NOT NULL,
  publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  manifest_json TEXT NOT NULL,
  min_sdk_version TEXT NOT NULL,
  package_sha256 TEXT NOT NULL CHECK (package_sha256 LIKE 'sha256-%' AND length(package_sha256) = 71),
  manifest_sha256 TEXT NOT NULL CHECK (manifest_sha256 LIKE 'sha256-%' AND length(manifest_sha256) = 71),
  package_bytes INTEGER NOT NULL CHECK (package_bytes > 0 AND package_bytes <= 2097152),
  r2_object_key TEXT NOT NULL UNIQUE,
  signature_schema TEXT NOT NULL DEFAULT 'toolbox.app.sig.v1' CHECK (signature_schema = 'toolbox.app.sig.v1'),
  signature_scope TEXT NOT NULL DEFAULT 'toolbox-app' CHECK (signature_scope = 'toolbox-app'),
  signature_key_fingerprint TEXT NOT NULL REFERENCES loom_signing_keys(fingerprint) ON DELETE RESTRICT,
  signature_base64 TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  published_at TEXT NOT NULL,
  changelog TEXT NOT NULL DEFAULT '',
  security_takedown INTEGER NOT NULL DEFAULT 0,
  yanked_reason TEXT,
  yanked_at TEXT,
  downloads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (app_id, version)
);
CREATE INDEX IF NOT EXISTS idx_d1_store_versions_app ON store_app_versions(app_id, published_at DESC);

-- Enforce immutability of published versions against both UPDATE and DELETE at the DB boundary
CREATE TRIGGER IF NOT EXISTS trg_store_app_versions_immutable
BEFORE UPDATE ON store_app_versions
WHEN
  OLD.app_id != NEW.app_id OR
  OLD.version != NEW.version OR
  OLD.publisher != NEW.publisher OR
  OLD.manifest_json != NEW.manifest_json OR
  OLD.min_sdk_version != NEW.min_sdk_version OR
  OLD.package_sha256 != NEW.package_sha256 OR
  OLD.manifest_sha256 != NEW.manifest_sha256 OR
  OLD.package_bytes != NEW.package_bytes OR
  OLD.r2_object_key != NEW.r2_object_key OR
  OLD.signature_schema != NEW.signature_schema OR
  OLD.signature_scope != NEW.signature_scope OR
  OLD.signature_key_fingerprint != NEW.signature_key_fingerprint OR
  OLD.signature_base64 != NEW.signature_base64 OR
  OLD.signed_at != NEW.signed_at
BEGIN
  SELECT RAISE(ABORT, 'Published Toolbox Store application versions are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_store_app_versions_no_delete
BEFORE DELETE ON store_app_versions
BEGIN
  SELECT RAISE(ABORT, 'Published Toolbox Store application versions cannot be deleted; use security_takedown instead');
END;

CREATE TABLE IF NOT EXISTS store_orgs (
  org_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner_account_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS store_org_members (
  org_id TEXT NOT NULL REFERENCES store_orgs(org_id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_d1_store_org_members_acct ON store_org_members(account_id);

CREATE TABLE IF NOT EXISTS store_app_acl (
  app_id TEXT NOT NULL REFERENCES store_apps(app_id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('account', 'org')),
  subject_id TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (app_id, subject_type, subject_id)
);
CREATE INDEX IF NOT EXISTS idx_d1_store_acl_subject ON store_app_acl(subject_type, subject_id);

CREATE TABLE IF NOT EXISTS store_app_invites (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES store_apps(app_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  target_email TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  uses_count INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_store_invites_app ON store_app_invites(app_id);

CREATE TABLE IF NOT EXISTS store_ownership_transfers (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES store_apps(app_id) ON DELETE CASCADE,
  from_publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  to_publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_d1_store_transfers_app ON store_ownership_transfers(app_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_d1_store_transfers_one_pending
  ON store_ownership_transfers(app_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS store_app_reports (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES store_apps(app_id) ON DELETE CASCADE,
  version TEXT,
  reporter_account_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'security',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_store_reports_reporter ON store_app_reports(reporter_account_id, created_at DESC);

INSERT OR IGNORE INTO loom_schema_migrations (version, applied_at, description)
VALUES ('0002_app_store', datetime('now'), 'Toolbox Remote App Store, Private ACLs, Orgs, Invites & Ownership Transfers');
