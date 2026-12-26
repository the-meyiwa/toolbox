-- =============================================================================
-- Cloudflare D1 (SQLite) Migration: 0001_loom_registry.sql
-- Loom Package Registry — Persistent Edge Schema (Phase 6)
-- =============================================================================
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS loom_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loom_publishers (
  handle TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  bio TEXT,
  website TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loom_publisher_credentials (
  publisher_handle TEXT PRIMARY KEY REFERENCES loom_publishers(handle) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL,
  rotated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loom_signing_keys (
  fingerprint TEXT PRIMARY KEY,
  publisher_handle TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE CASCADE,
  public_key_spki_base64 TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'signing-key',
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  revocation_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_d1_signing_keys_pub ON loom_signing_keys(publisher_handle);

CREATE TABLE IF NOT EXISTS loom_auth_tokens (
  token_hash TEXT PRIMARY KEY,
  publisher_handle TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE CASCADE,
  scopes_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_auth_tokens_pub ON loom_auth_tokens(publisher_handle);

CREATE TABLE IF NOT EXISTS loom_packages (
  name TEXT PRIMARY KEY,
  scope TEXT,
  owner_publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  deprecated INTEGER NOT NULL DEFAULT 0,
  deprecation_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_packages_owner ON loom_packages(owner_publisher);
CREATE INDEX IF NOT EXISTS idx_d1_packages_updated ON loom_packages(updated_at DESC);

CREATE TABLE IF NOT EXISTS loom_package_versions (
  package_name TEXT NOT NULL REFERENCES loom_packages(name) ON DELETE RESTRICT,
  version TEXT NOT NULL,
  publisher TEXT NOT NULL REFERENCES loom_publishers(handle) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  entry TEXT NOT NULL,
  target TEXT NOT NULL CHECK (target IN ('toolbox', 'script', 'library')),
  license TEXT NOT NULL,
  loom_version_range TEXT,
  repository_url TEXT,
  documentation_url TEXT,
  readme TEXT,
  dependencies_json TEXT NOT NULL DEFAULT '{}',
  integrity TEXT NOT NULL,
  archive_bytes INTEGER NOT NULL,
  extracted_bytes INTEGER NOT NULL,
  file_count INTEGER NOT NULL,
  r2_object_key TEXT NOT NULL,
  signature_schema TEXT NOT NULL DEFAULT 'loom.sig.v1',
  signature_key_fingerprint TEXT NOT NULL REFERENCES loom_signing_keys(fingerprint) ON DELETE RESTRICT,
  signature_base64 TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  published_at TEXT NOT NULL,
  downloads INTEGER NOT NULL DEFAULT 0,
  yanked INTEGER NOT NULL DEFAULT 0,
  yanked_reason TEXT,
  yanked_at TEXT,
  PRIMARY KEY (package_name, version)
);
CREATE INDEX IF NOT EXISTS idx_d1_pkg_versions_pkg ON loom_package_versions(package_name, published_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_loom_package_versions_immutable
BEFORE UPDATE ON loom_package_versions
WHEN
  OLD.package_name != NEW.package_name OR
  OLD.version != NEW.version OR
  OLD.publisher != NEW.publisher OR
  OLD.integrity != NEW.integrity OR
  OLD.entry != NEW.entry OR
  OLD.target != NEW.target OR
  OLD.archive_bytes != NEW.archive_bytes OR
  OLD.signature_base64 != NEW.signature_base64
BEGIN
  SELECT RAISE(ABORT, 'Published Loom package versions are immutable');
END;

CREATE TABLE IF NOT EXISTS loom_security_advisories (
  id TEXT PRIMARY KEY,
  package_name TEXT NOT NULL REFERENCES loom_packages(name) ON DELETE CASCADE,
  affected_range TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'moderate', 'high', 'critical')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  patched_version TEXT,
  url TEXT,
  published_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_advisories_pkg ON loom_security_advisories(package_name);

CREATE TABLE IF NOT EXISTS loom_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  target TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'error')),
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_d1_audit_actor_at ON loom_audit_logs(actor, at DESC);

INSERT OR IGNORE INTO loom_schema_migrations (version, applied_at, description)
VALUES ('0001_loom_registry', datetime('now'), 'Initial Cloudflare D1 Loom Package Registry schema');
