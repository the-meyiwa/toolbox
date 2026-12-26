/**
 * Persistent Cloudflare D1 (SQLite) implementation of `RegistryMetadataStore`.
 *
 * Uses Cloudflare's native Worker D1 binding (`env.REGISTRY_DB`) with parameterized SQL queries,
 * foreign-key integrity, and SQLite `UNIQUE` / `PRIMARY KEY` conflict mapping to `VersionConflictError`
 * and `PublisherExistsError`.
 */

import type { RegisteredPublicKey } from './crypto';
import type {
  PackageTargetCompatibility,
  RegistryAuditLogEntry,
  RegistryVersionRecord,
  SecurityAdvisory,
} from './provider';
import {
  PublisherExistsError,
  VersionConflictError,
  type RegistryMetadataStore,
  type StoredPackageRecord,
  type StoredPublisherRecord,
  type StoredSessionRecord,
} from './store';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number; last_row_id?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

interface D1PublisherRow {
  handle: string;
  display_name: string;
  verified: number;
  status: 'active' | 'suspended';
  bio: string | null;
  website: string | null;
  created_at: string;
  secret_hash: string | null;
}

interface D1KeyRow {
  fingerprint: string;
  publisher_handle: string;
  public_key_spki_base64: string;
  label: string;
  created_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
}

interface D1PackageRow {
  name: string;
  scope: string | null;
  owner_publisher: string;
  deprecated: number;
  deprecation_message: string | null;
  created_at: string;
  updated_at: string;
}

interface D1VersionRow {
  package_name: string;
  version: string;
  publisher: string;
  description: string;
  entry: string;
  target: PackageTargetCompatibility;
  license: string;
  loom_version_range: string | null;
  repository_url: string | null;
  documentation_url: string | null;
  readme: string | null;
  dependencies_json: string;
  integrity: string;
  archive_bytes: number;
  extracted_bytes: number;
  file_count: number;
  signature_schema: 'loom.sig.v1';
  signature_key_fingerprint: string;
  signature_base64: string;
  signed_at: string;
  published_at: string;
  downloads: number;
  yanked: number;
  yanked_reason: string | null;
  yanked_at: string | null;
}

function mapVersionRow(v: D1VersionRow): RegistryVersionRecord {
  let deps: Record<string, string> = {};
  try {
    deps = JSON.parse(v.dependencies_json || '{}') as Record<string, string>;
  } catch {
    deps = {};
  }
  return {
    packageName: v.package_name,
    version: v.version,
    publisher: v.publisher,
    description: v.description,
    entry: v.entry,
    target: v.target,
    license: v.license,
    loomVersionRange: v.loom_version_range ?? undefined,
    repositoryUrl: v.repository_url ?? undefined,
    documentationUrl: v.documentation_url ?? undefined,
    readme: v.readme ?? undefined,
    dependencies: deps,
    integrity: v.integrity,
    archiveBytes: Number(v.archive_bytes),
    extractedBytes: Number(v.extracted_bytes),
    fileCount: Number(v.file_count),
    signature: {
      schema: v.signature_schema || 'loom.sig.v1',
      publisher: v.publisher,
      keyFingerprint: v.signature_key_fingerprint,
      publishedAt: v.signed_at,
      signatureBase64: v.signature_base64,
    },
    publishedAt: v.published_at,
    downloads: Number(v.downloads ?? 0),
    yanked: Boolean(v.yanked),
    yankedReason: v.yanked_reason ?? null,
    yankedAt: v.yanked_at ?? null,
  };
}

export class D1RegistryMetadataStore implements RegistryMetadataStore {
  constructor(private readonly db: D1DatabaseLike) {}

  async getPublisher(handle: string): Promise<StoredPublisherRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT p.handle, p.display_name, p.verified, p.status, p.bio, p.website, p.created_at, c.secret_hash
           FROM loom_publishers p
           LEFT JOIN loom_publisher_credentials c ON c.publisher_handle = p.handle
          WHERE p.handle = ?`,
      )
      .bind(handle)
      .first<D1PublisherRow>();
    if (!row) return null;
    const keysRes = await this.db
      .prepare(`SELECT * FROM loom_signing_keys WHERE publisher_handle = ? ORDER BY created_at ASC`)
      .bind(handle)
      .all<D1KeyRow>();
    return {
      handle: row.handle,
      displayName: row.display_name,
      verified: Boolean(row.verified),
      status: row.status,
      bio: row.bio ?? undefined,
      website: row.website ?? undefined,
      secretHash: row.secret_hash ?? '',
      createdAt: row.created_at,
      keys: (keysRes.results || []).map((k) => ({
        fingerprint: k.fingerprint,
        publicKeySpkiBase64: k.public_key_spki_base64,
        label: k.label,
        createdAt: k.created_at,
        revokedAt: k.revoked_at ?? null,
        revocationReason: k.revocation_reason ?? null,
      })),
    };
  }

  async listPublishers(): Promise<StoredPublisherRecord[]> {
    const [pubsRes, keysRes] = await Promise.all([
      this.db
        .prepare(`SELECT handle, display_name, verified, status, bio, website, created_at, NULL as secret_hash FROM loom_publishers ORDER BY handle ASC`)
        .all<D1PublisherRow>(),
      this.db.prepare(`SELECT * FROM loom_signing_keys ORDER BY created_at ASC`).all<D1KeyRow>(),
    ]);
    const keysByPub = new Map<string, RegisteredPublicKey[]>();
    for (const k of keysRes.results || []) {
      const list = keysByPub.get(k.publisher_handle) ?? [];
      list.push({
        fingerprint: k.fingerprint,
        publicKeySpkiBase64: k.public_key_spki_base64,
        label: k.label,
        createdAt: k.created_at,
        revokedAt: k.revoked_at ?? null,
        revocationReason: k.revocation_reason ?? null,
      });
      keysByPub.set(k.publisher_handle, list);
    }
    return (pubsRes.results || []).map((row) => ({
      handle: row.handle,
      displayName: row.display_name,
      verified: Boolean(row.verified),
      status: row.status,
      bio: row.bio ?? undefined,
      website: row.website ?? undefined,
      secretHash: '',
      createdAt: row.created_at,
      keys: keysByPub.get(row.handle) ?? [],
    }));
  }

  async createPublisher(record: StoredPublisherRecord): Promise<StoredPublisherRecord> {
    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO loom_publishers (handle, display_name, verified, status, bio, website, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            record.handle,
            record.displayName,
            record.verified ? 1 : 0,
            record.status,
            record.bio ?? null,
            record.website ?? null,
            record.createdAt,
          ),
        this.db
          .prepare(
            `INSERT INTO loom_publisher_credentials (publisher_handle, secret_hash, rotated_at)
             VALUES (?, ?, ?)`,
          )
          .bind(record.handle, record.secretHash, record.createdAt),
      ]);
      for (const k of record.keys) {
        await this.registerSigningKey(record.handle, k);
      }
      return { ...record };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|CONSTRAINT/i.test(msg)) {
        throw new PublisherExistsError(record.handle);
      }
      throw err;
    }
  }

  async setPublisherStatus(handle: string, status: 'active' | 'suspended'): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE loom_publishers SET status = ? WHERE handle = ?`)
      .bind(status, handle)
      .run();
    return Boolean(res.meta?.changes && res.meta.changes > 0);
  }

  async registerSigningKey(handle: string, key: RegisteredPublicKey): Promise<RegisteredPublicKey> {
    const existing = await this.db
      .prepare(`SELECT * FROM loom_signing_keys WHERE fingerprint = ?`)
      .bind(key.fingerprint)
      .first<D1KeyRow>();
    if (existing) {
      return {
        fingerprint: existing.fingerprint,
        publicKeySpkiBase64: existing.public_key_spki_base64,
        label: existing.label,
        createdAt: existing.created_at,
        revokedAt: existing.revoked_at ?? null,
        revocationReason: existing.revocation_reason ?? null,
      };
    }
    await this.db
      .prepare(
        `INSERT INTO loom_signing_keys (fingerprint, publisher_handle, public_key_spki_base64, label, created_at, revoked_at, revocation_reason)
         VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .bind(key.fingerprint, handle, key.publicKeySpkiBase64, key.label ?? 'signing-key', key.createdAt)
      .run();
    return { ...key, revokedAt: null, revocationReason: null };
  }

  async revokeSigningKey(
    handle: string,
    fingerprint: string,
    revokedAt: string,
    reason: string,
  ): Promise<RegisteredPublicKey | null> {
    const res = await this.db
      .prepare(
        `UPDATE loom_signing_keys SET revoked_at = ?, revocation_reason = ?
          WHERE publisher_handle = ? AND fingerprint = ?`,
      )
      .bind(revokedAt, reason, handle, fingerprint)
      .run();
    if (!res.meta?.changes) return null;
    const row = await this.db
      .prepare(`SELECT * FROM loom_signing_keys WHERE fingerprint = ?`)
      .bind(fingerprint)
      .first<D1KeyRow>();
    if (!row) return null;
    return {
      fingerprint: row.fingerprint,
      publicKeySpkiBase64: row.public_key_spki_base64,
      label: row.label,
      createdAt: row.created_at,
      revokedAt: row.revoked_at ?? null,
      revocationReason: row.revocation_reason ?? null,
    };
  }

  async createSession(session: StoredSessionRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO loom_auth_tokens (token_hash, publisher_handle, scopes_json, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, ?, NULL, ?)`,
      )
      .bind(
        session.tokenHash,
        session.publisher,
        JSON.stringify(session.scopes),
        session.expiresAt,
        new Date().toISOString(),
      )
      .run();
  }

  async getSession(tokenHash: string): Promise<StoredSessionRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM loom_auth_tokens WHERE token_hash = ? AND revoked_at IS NULL`)
      .bind(tokenHash)
      .first<{
        token_hash: string;
        publisher_handle: string;
        scopes_json: string;
        expires_at: string;
        revoked_at: string | null;
      }>();
    if (!row) return null;
    let scopes: string[] = [];
    try {
      scopes = JSON.parse(row.scopes_json) as string[];
    } catch {
      scopes = [];
    }
    return {
      tokenHash: row.token_hash,
      publisher: row.publisher_handle,
      expiresAt: row.expires_at,
      scopes,
      revokedAt: row.revoked_at,
    };
  }

  async revokeSession(tokenHash: string, revokedAt: string): Promise<void> {
    await this.db
      .prepare(`UPDATE loom_auth_tokens SET revoked_at = ? WHERE token_hash = ?`)
      .bind(revokedAt, tokenHash)
      .run();
  }

  async getPackage(name: string): Promise<StoredPackageRecord | null> {
    const pkgRow = await this.db
      .prepare(`SELECT * FROM loom_packages WHERE name = ?`)
      .bind(name)
      .first<D1PackageRow>();
    if (!pkgRow) return null;
    const versRes = await this.db
      .prepare(`SELECT * FROM loom_package_versions WHERE package_name = ? ORDER BY published_at DESC`)
      .bind(name)
      .all<D1VersionRow>();
    const versions = new Map<string, RegistryVersionRecord>();
    for (const v of versRes.results || []) {
      versions.set(v.version, mapVersionRow(v));
    }
    return {
      name: pkgRow.name,
      scope: pkgRow.scope,
      ownerPublisher: pkgRow.owner_publisher,
      deprecated: Boolean(pkgRow.deprecated),
      deprecationMessage: pkgRow.deprecation_message ?? null,
      createdAt: pkgRow.created_at,
      updatedAt: pkgRow.updated_at,
      versions,
    };
  }

  async listPackages(): Promise<StoredPackageRecord[]> {
    const [pkgsRes, versRes] = await Promise.all([
      this.db.prepare(`SELECT * FROM loom_packages ORDER BY updated_at DESC`).all<D1PackageRow>(),
      this.db.prepare(`SELECT * FROM loom_package_versions ORDER BY published_at DESC`).all<D1VersionRow>(),
    ]);
    const versByPkg = new Map<string, Map<string, RegistryVersionRecord>>();
    for (const v of versRes.results || []) {
      let map = versByPkg.get(v.package_name);
      if (!map) {
        map = new Map();
        versByPkg.set(v.package_name, map);
      }
      map.set(v.version, mapVersionRow(v));
    }
    return (pkgsRes.results || []).map((pkgRow) => ({
      name: pkgRow.name,
      scope: pkgRow.scope,
      ownerPublisher: pkgRow.owner_publisher,
      deprecated: Boolean(pkgRow.deprecated),
      deprecationMessage: pkgRow.deprecation_message ?? null,
      createdAt: pkgRow.created_at,
      updatedAt: pkgRow.updated_at,
      versions: versByPkg.get(pkgRow.name) ?? new Map(),
    }));
  }

  async publishPackageVersion(params: {
    name: string;
    scope: string | null;
    ownerPublisher: string;
    versionRecord: RegistryVersionRecord;
    r2ObjectKey: string;
    nowIso: string;
  }): Promise<RegistryVersionRecord> {
    const v = params.versionRecord;
    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO loom_packages (name, scope, owner_publisher, deprecated, deprecation_message, created_at, updated_at)
             VALUES (?, ?, ?, 0, NULL, ?, ?)
             ON CONFLICT(name) DO UPDATE SET updated_at = excluded.updated_at`,
          )
          .bind(params.name, params.scope, params.ownerPublisher, params.nowIso, params.nowIso),
        this.db
          .prepare(
            `INSERT INTO loom_package_versions (
               package_name, version, publisher, description, entry, target, license,
               loom_version_range, repository_url, documentation_url, readme,
               dependencies_json, integrity, archive_bytes, extracted_bytes, file_count,
               r2_object_key, signature_schema, signature_key_fingerprint, signature_base64,
               signed_at, published_at, downloads, yanked
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
          )
          .bind(
            params.name,
            v.version,
            v.publisher,
            v.description,
            v.entry,
            v.target,
            v.license,
            v.loomVersionRange ?? null,
            v.repositoryUrl ?? null,
            v.documentationUrl ?? null,
            v.readme ?? null,
            JSON.stringify(v.dependencies ?? {}),
            v.integrity,
            v.archiveBytes,
            v.extractedBytes,
            v.fileCount,
            params.r2ObjectKey,
            v.signature.schema,
            v.signature.keyFingerprint,
            v.signature.signatureBase64,
            v.signature.publishedAt,
            v.publishedAt,
          ),
      ]);
      return { ...v };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|CONSTRAINT/i.test(msg)) {
        throw new VersionConflictError(params.name, v.version);
      }
      throw err;
    }
  }

  async deprecatePackage(name: string, message: string, updatedAt: string): Promise<StoredPackageRecord | null> {
    const res = await this.db
      .prepare(`UPDATE loom_packages SET deprecated = 1, deprecation_message = ?, updated_at = ? WHERE name = ?`)
      .bind(message, updatedAt, name)
      .run();
    if (!res.meta?.changes) return null;
    return this.getPackage(name);
  }

  async yankVersion(
    name: string,
    version: string,
    reason: string,
    yankedAt: string,
  ): Promise<RegistryVersionRecord | null> {
    const res = await this.db
      .prepare(
        `UPDATE loom_package_versions SET yanked = 1, yanked_reason = ?, yanked_at = ?
          WHERE package_name = ? AND version = ?`,
      )
      .bind(reason, yankedAt, name, version)
      .run();
    if (!res.meta?.changes) return null;
    await this.db
      .prepare(`UPDATE loom_packages SET updated_at = ? WHERE name = ?`)
      .bind(yankedAt, name)
      .run();
    const row = await this.db
      .prepare(`SELECT * FROM loom_package_versions WHERE package_name = ? AND version = ?`)
      .bind(name, version)
      .first<D1VersionRow>();
    return row ? mapVersionRow(row) : null;
  }

  async incrementDownload(name: string, version: string): Promise<void> {
    await this.db
      .prepare(`UPDATE loom_package_versions SET downloads = downloads + 1 WHERE package_name = ? AND version = ?`)
      .bind(name, version)
      .run();
  }

  async listAdvisories(packageName?: string): Promise<SecurityAdvisory[]> {
    const stmt = packageName
      ? this.db.prepare(`SELECT * FROM loom_security_advisories WHERE package_name = ? ORDER BY published_at DESC`).bind(packageName)
      : this.db.prepare(`SELECT * FROM loom_security_advisories ORDER BY published_at DESC`);
    const res = await stmt.all<{
      id: string;
      package_name: string;
      affected_range: string;
      severity: SecurityAdvisory['severity'];
      title: string;
      description: string;
      patched_version: string | null;
      url: string | null;
      published_at: string;
    }>();
    return (res.results || []).map((r) => ({
      id: r.id,
      packageName: r.package_name,
      affectedRange: r.affected_range,
      severity: r.severity,
      title: r.title,
      description: r.description,
      patchedVersion: r.patched_version ?? undefined,
      url: r.url ?? undefined,
      publishedAt: r.published_at,
    }));
  }

  async addAdvisory(advisory: SecurityAdvisory): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO loom_security_advisories (id, package_name, affected_range, severity, title, description, patched_version, url, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        advisory.id,
        advisory.packageName,
        advisory.affectedRange,
        advisory.severity,
        advisory.title,
        advisory.description,
        advisory.patchedVersion ?? null,
        advisory.url ?? null,
        advisory.publishedAt,
      )
      .run();
  }

  async appendAuditLog(entry: Omit<RegistryAuditLogEntry, 'id'>): Promise<RegistryAuditLogEntry> {
    const res = await this.db
      .prepare(`INSERT INTO loom_audit_logs (at, action, actor, target, outcome, detail) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(entry.at, entry.action, entry.actor, entry.target ?? null, entry.outcome, entry.detail ?? null)
      .run();
    return {
      id: `aud_${res.meta?.last_row_id ?? Date.now()}`,
      ...entry,
    };
  }

  async listAuditLogs(actor?: string): Promise<RegistryAuditLogEntry[]> {
    const stmt = actor
      ? this.db.prepare(`SELECT * FROM loom_audit_logs WHERE actor = ? ORDER BY at DESC LIMIT 200`).bind(actor)
      : this.db.prepare(`SELECT * FROM loom_audit_logs ORDER BY at DESC LIMIT 200`);
    const res = await stmt.all<{
      id: number;
      at: string;
      action: string;
      actor: string;
      target: string | null;
      outcome: 'success' | 'denied' | 'error';
      detail: string | null;
    }>();
    return (res.results || []).map((r) => ({
      id: `aud_${r.id}`,
      at: r.at,
      action: r.action,
      actor: r.actor,
      outcome: r.outcome,
      ...(r.target ? { target: r.target } : {}),
      ...(r.detail ? { detail: r.detail } : {}),
    }));
  }
}
