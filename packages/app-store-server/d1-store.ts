/**
 * Cloudflare D1 (SQLite) & Cloudflare R2 adapters for Toolbox Remote App Store.
 *
 * Uses parameterized SQL queries against the shared Loom publisher identity tables
 * (`0001_loom_registry.sql`) and additive App Store tables (`0002_app_store.sql`).
 */

import type { AppManifest } from '../../src/runtime/manifest';
import { VersionImmutableConflictError } from './memory-store';
import type {
  AppStoreBlobStore,
  AppStoreMetadataStore,
  StoreAclEntry,
  StoreAppRecord,
  StoreAuthTokenRecord,
  StoreInviteRecord,
  StoreOwnershipTransferRecord,
  StorePublisherRecord,
  StoreReportRecord,
  StoreScreenshot,
  StoreVersionRecord,
} from './types';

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

export interface R2BucketLike {
  put(
    key: string,
    value: Uint8Array | ArrayBuffer | string,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
}

export class R2AppStoreBlobStore implements AppStoreBlobStore {
  constructor(private readonly bucket: R2BucketLike) {}

  async put(
    key: string,
    bytes: Uint8Array,
    metadata?: { contentType?: string; sha256?: string },
  ): Promise<void> {
    await this.bucket.put(key, bytes, {
      httpMetadata: {
        contentType: metadata?.contentType || 'application/vnd.toolbox.app+json',
      },
      customMetadata: metadata?.sha256 ? { sha256: metadata.sha256 } : undefined,
    });
  }

  async get(key: string): Promise<Uint8Array | null> {
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
}

interface D1PublisherRow {
  handle: string;
  display_name: string;
  verified: number;
  status: 'active' | 'suspended';
  bio: string | null;
  website: string | null;
  created_at: string;
}

interface D1KeyRow {
  fingerprint: string;
  public_key_spki_base64: string;
  revoked_at: string | null;
  revocation_type: 'rotation' | 'compromise' | null;
  revocation_reason: string | null;
}

interface D1TokenRow {
  token_hash: string;
  publisher_handle: string;
  scopes_json: string;
  expires_at: string;
  revoked_at: string | null;
}

interface D1StoreAppRow {
  app_id: string;
  owner_publisher: string;
  visibility: 'public' | 'private';
  status: 'active' | 'unpublished' | 'takedown';
  deprecated: number;
  deprecation_reason: string | null;
  replacement_app_id: string | null;
  deprecated_at: string | null;
  deprecated_by: string | null;
  acl_version: number;
  screenshots_json: string;
  pricing_json: string;
  authorized_successors_json: string;
  created_at: string;
  updated_at: string;
}

interface D1StoreVersionRow {
  app_id: string;
  version: string;
  publisher: string;
  manifest_json: string;
  min_sdk_version: string;
  package_sha256: string;
  manifest_sha256: string;
  package_bytes: number;
  r2_object_key: string;
  signature_schema: 'toolbox.app.sig.v1';
  signature_scope: 'toolbox-app';
  signature_key_fingerprint: string;
  signature_base64: string;
  signed_at: string;
  published_at: string;
  changelog: string;
  security_takedown: number;
  yanked_reason: string | null;
  yanked_at: string | null;
  downloads: number;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapAppRow(row: D1StoreAppRow): StoreAppRecord {
  return {
    appId: row.app_id,
    ownerPublisher: row.owner_publisher,
    visibility: row.visibility,
    status: row.status,
    deprecated: Boolean(row.deprecated),
    deprecationReason: row.deprecation_reason,
    replacementAppId: row.replacement_app_id,
    deprecatedAt: row.deprecated_at,
    deprecatedBy: row.deprecated_by,
    aclVersion: Number(row.acl_version || 1),
    screenshots: parseJsonSafe<StoreScreenshot[]>(row.screenshots_json, []),
    pricing: parseJsonSafe<StoreAppRecord['pricing']>(row.pricing_json, { model: 'free' }),
    authorizedSuccessors: parseJsonSafe<string[]>(row.authorized_successors_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapVersionRow(row: D1StoreVersionRow): StoreVersionRecord {
  return {
    appId: row.app_id,
    version: row.version,
    publisher: row.publisher,
    manifest: JSON.parse(row.manifest_json) as AppManifest,
    minSdkVersion: row.min_sdk_version,
    packageSha256: row.package_sha256,
    manifestSha256: row.manifest_sha256,
    packageBytes: Number(row.package_bytes),
    r2ObjectKey: row.r2_object_key,
    signature: {
      schema: row.signature_schema || 'toolbox.app.sig.v1',
      scope: row.signature_scope || 'toolbox-app',
      publisher: row.publisher,
      keyFingerprint: row.signature_key_fingerprint,
      signedAt: row.signed_at,
      signatureBase64: row.signature_base64,
    },
    publishedAt: row.published_at,
    changelog: row.changelog || '',
    securityTakedown: Boolean(row.security_takedown),
    yankedReason: row.yanked_reason,
    yankedAt: row.yanked_at,
    downloads: Number(row.downloads || 0),
  };
}

export class D1AppStoreMetadataStore implements AppStoreMetadataStore {
  constructor(private readonly db: D1DatabaseLike) {}

  async getPublisher(handle: string): Promise<StorePublisherRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT handle, display_name, verified, status, bio, website, created_at
           FROM loom_publishers
          WHERE handle = ?`,
      )
      .bind(handle)
      .first<D1PublisherRow>();
    if (!row) return null;
    const keysRes = await this.db
      .prepare(
        `SELECT fingerprint, public_key_spki_base64, revoked_at, revocation_type, revocation_reason
           FROM loom_signing_keys
          WHERE publisher_handle = ?
          ORDER BY created_at ASC`,
      )
      .bind(handle)
      .all<D1KeyRow>();
    return {
      handle: row.handle,
      displayName: row.display_name,
      verified: Boolean(row.verified),
      status: row.status,
      bio: row.bio,
      website: row.website,
      createdAt: row.created_at,
      keys: (keysRes.results || []).map((k) => ({
        fingerprint: k.fingerprint,
        publicKeySpkiBase64: k.public_key_spki_base64,
        revokedAt: k.revoked_at,
        revocationType: k.revocation_type,
        revocationReason: k.revocation_reason,
      })),
    };
  }

  async getAuthTokenByHash(tokenHash: string): Promise<StoreAuthTokenRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT token_hash, publisher_handle, scopes_json, expires_at, revoked_at
           FROM loom_auth_tokens
          WHERE token_hash = ?`,
      )
      .bind(tokenHash)
      .first<D1TokenRow>();
    if (!row) return null;
    return {
      tokenHash: row.token_hash,
      publisherHandle: row.publisher_handle,
      scopes: parseJsonSafe<string[]>(row.scopes_json, []),
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
    };
  }

  async appendAuditLog(entry: {
    action: string;
    actor: string;
    target?: string;
    outcome: 'success' | 'denied' | 'error';
    detail?: string;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO loom_audit_logs (at, action, actor, target, outcome, detail)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        new Date().toISOString(),
        entry.action,
        entry.actor,
        entry.target ?? null,
        entry.outcome,
        entry.detail ?? null,
      )
      .run();
  }

  async getApp(appId: string): Promise<StoreAppRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM store_apps WHERE app_id = ?`)
      .bind(appId)
      .first<D1StoreAppRow>();
    return row ? mapAppRow(row) : null;
  }

  async listApps(): Promise<StoreAppRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM store_apps ORDER BY updated_at DESC`)
      .all<D1StoreAppRow>();
    return (res.results || []).map(mapAppRow);
  }

  private prepareUpsertApp(app: StoreAppRecord): D1PreparedStatementLike {
    return this.db
      .prepare(
        `INSERT INTO store_apps (
           app_id, owner_publisher, visibility, status, deprecated,
           deprecation_reason, replacement_app_id, deprecated_at, deprecated_by,
           acl_version, screenshots_json, pricing_json, authorized_successors_json,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(app_id) DO UPDATE SET
           owner_publisher = excluded.owner_publisher,
           visibility = excluded.visibility,
           status = excluded.status,
           deprecated = excluded.deprecated,
           deprecation_reason = excluded.deprecation_reason,
           replacement_app_id = excluded.replacement_app_id,
           deprecated_at = excluded.deprecated_at,
           deprecated_by = excluded.deprecated_by,
           acl_version = excluded.acl_version,
           screenshots_json = excluded.screenshots_json,
           pricing_json = excluded.pricing_json,
           authorized_successors_json = excluded.authorized_successors_json,
           updated_at = excluded.updated_at`,
      )
      .bind(
        app.appId,
        app.ownerPublisher,
        app.visibility,
        app.status,
        app.deprecated ? 1 : 0,
        app.deprecationReason ?? null,
        app.replacementAppId ?? null,
        app.deprecatedAt ?? null,
        app.deprecatedBy ?? null,
        app.aclVersion,
        JSON.stringify(app.screenshots),
        JSON.stringify(app.pricing),
        JSON.stringify(app.authorizedSuccessors),
        app.createdAt,
        app.updatedAt,
      );
  }

  async upsertApp(app: StoreAppRecord): Promise<void> {
    await this.prepareUpsertApp(app).run();
  }

  private prepareInsertVersion(ver: StoreVersionRecord): D1PreparedStatementLike {
    return this.db
      .prepare(
        `INSERT INTO store_app_versions (
           app_id, version, publisher, manifest_json, min_sdk_version,
           package_sha256, manifest_sha256, package_bytes, r2_object_key,
           signature_schema, signature_scope, signature_key_fingerprint,
           signature_base64, signed_at, published_at, changelog,
           security_takedown, yanked_reason, yanked_at, downloads
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        ver.appId,
        ver.version,
        ver.publisher,
        JSON.stringify(ver.manifest),
        ver.minSdkVersion,
        ver.packageSha256,
        ver.manifestSha256,
        ver.packageBytes,
        ver.r2ObjectKey,
        ver.signature.schema,
        ver.signature.scope,
        ver.signature.keyFingerprint,
        ver.signature.signatureBase64,
        ver.signature.signedAt,
        ver.publishedAt,
        ver.changelog,
        ver.securityTakedown ? 1 : 0,
        ver.yankedReason ?? null,
        ver.yankedAt ?? null,
        ver.downloads,
      );
  }

  async getVersion(appId: string, version: string): Promise<StoreVersionRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM store_app_versions WHERE app_id = ? AND version = ?`)
      .bind(appId, version)
      .first<D1StoreVersionRow>();
    return row ? mapVersionRow(row) : null;
  }

  async listVersions(appId: string): Promise<StoreVersionRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT * FROM store_app_versions WHERE app_id = ? ORDER BY published_at DESC`,
      )
      .bind(appId)
      .all<D1StoreVersionRow>();
    return (res.results || []).map(mapVersionRow);
  }

  async insertVersion(ver: StoreVersionRecord): Promise<void> {
    try {
      await this.prepareInsertVersion(ver).run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|constraint/i.test(msg)) {
        throw new VersionImmutableConflictError(ver.appId, ver.version);
      }
      throw err;
    }
  }

  async publishAppVersion(app: StoreAppRecord, ver: StoreVersionRecord): Promise<void> {
    try {
      await this.db.batch([this.prepareUpsertApp(app), this.prepareInsertVersion(ver)]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/UNIQUE|PRIMARY KEY|constraint/i.test(msg)) {
        throw new VersionImmutableConflictError(ver.appId, ver.version);
      }
      throw err;
    }
  }

  async markVersionTakedown(appId: string, version: string, reason: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE store_app_versions
            SET security_takedown = 1, yanked_reason = ?, yanked_at = ?
          WHERE app_id = ? AND version = ?`,
      )
      .bind(reason, new Date().toISOString(), appId, version)
      .run();
  }

  async incrementVersionDownloads(appId: string, version: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE store_app_versions
            SET downloads = downloads + 1
          WHERE app_id = ? AND version = ?`,
      )
      .bind(appId, version)
      .run();
  }

  async getUserOrgIds(accountId: string): Promise<string[]> {
    const res = await this.db
      .prepare(`SELECT org_id FROM store_org_members WHERE account_id = ?`)
      .bind(accountId)
      .all<{ org_id: string }>();
    return (res.results || []).map((r) => r.org_id);
  }

  async listAppAcl(appId: string): Promise<StoreAclEntry[]> {
    const res = await this.db
      .prepare(
        `SELECT app_id, subject_type, subject_id, granted_by, created_at
           FROM store_app_acl
          WHERE app_id = ?
          ORDER BY created_at ASC`,
      )
      .bind(appId)
      .all<{
        app_id: string;
        subject_type: 'account' | 'org';
        subject_id: string;
        granted_by: string;
        created_at: string;
      }>();
    return (res.results || []).map((r) => ({
      appId: r.app_id,
      subjectType: r.subject_type,
      subjectId: r.subject_id,
      grantedBy: r.granted_by,
      createdAt: r.created_at,
    }));
  }

  async replaceAppAcl(appId: string, entries: StoreAclEntry[]): Promise<number> {
    const now = new Date().toISOString();
    const stmts: D1PreparedStatementLike[] = [
      this.db.prepare(`DELETE FROM store_app_acl WHERE app_id = ?`).bind(appId),
    ];
    for (const e of entries) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR REPLACE INTO store_app_acl (app_id, subject_type, subject_id, granted_by, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(appId, e.subjectType, e.subjectId, e.grantedBy, e.createdAt || now),
      );
    }
    stmts.push(
      this.db
        .prepare(
          `UPDATE store_apps SET acl_version = acl_version + 1, updated_at = ? WHERE app_id = ?`,
        )
        .bind(now, appId),
    );
    await this.db.batch(stmts);
    const updated = await this.db
      .prepare(`SELECT acl_version FROM store_apps WHERE app_id = ?`)
      .bind(appId)
      .first<{ acl_version: number }>();
    return Number(updated?.acl_version ?? 1);
  }

  async addAppAclEntry(entry: StoreAclEntry): Promise<number> {
    const now = new Date().toISOString();
    await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO store_app_acl (app_id, subject_type, subject_id, granted_by, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(entry.appId, entry.subjectType, entry.subjectId, entry.grantedBy, entry.createdAt || now),
      this.db
        .prepare(
          `UPDATE store_apps SET acl_version = acl_version + 1, updated_at = ? WHERE app_id = ?`,
        )
        .bind(now, entry.appId),
    ]);
    const updated = await this.db
      .prepare(`SELECT acl_version FROM store_apps WHERE app_id = ?`)
      .bind(entry.appId)
      .first<{ acl_version: number }>();
    return Number(updated?.acl_version ?? 1);
  }

  async hasAppAccess(appId: string, accountId: string, orgIds: string[]): Promise<boolean> {
    const direct = await this.db
      .prepare(
        `SELECT 1 AS ok FROM store_app_acl
          WHERE app_id = ? AND subject_type = 'account' AND subject_id = ?
          LIMIT 1`,
      )
      .bind(appId, accountId)
      .first<{ ok: number }>();
    if (direct) return true;
    if (orgIds.length === 0) return false;
    const placeholders = orgIds.map(() => '?').join(', ');
    const orgRow = await this.db
      .prepare(
        `SELECT 1 AS ok FROM store_app_acl
          WHERE app_id = ? AND subject_type = 'org' AND subject_id IN (${placeholders})
          LIMIT 1`,
      )
      .bind(appId, ...orgIds)
      .first<{ ok: number }>();
    return Boolean(orgRow);
  }

  async createInvite(invite: StoreInviteRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO store_app_invites (
           id, app_id, token_hash, target_email, max_uses, uses_count,
           expires_at, revoked_at, created_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        invite.id,
        invite.appId,
        invite.tokenHash,
        invite.targetEmail ?? null,
        invite.maxUses,
        invite.usesCount,
        invite.expiresAt,
        invite.revokedAt ?? null,
        invite.createdBy,
        invite.createdAt,
      )
      .run();
  }

  async listInvites(appId: string): Promise<StoreInviteRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM store_app_invites WHERE app_id = ? ORDER BY created_at DESC`)
      .bind(appId)
      .all<{
        id: string;
        app_id: string;
        token_hash: string;
        target_email: string | null;
        max_uses: number;
        uses_count: number;
        expires_at: string;
        revoked_at: string | null;
        created_by: string;
        created_at: string;
      }>();
    return (res.results || []).map((r) => ({
      id: r.id,
      appId: r.app_id,
      tokenHash: r.token_hash,
      targetEmail: r.target_email,
      maxUses: Number(r.max_uses),
      usesCount: Number(r.uses_count),
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      createdBy: r.created_by,
      createdAt: r.created_at,
    }));
  }

  async getInviteByTokenHash(tokenHash: string): Promise<StoreInviteRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM store_app_invites WHERE token_hash = ?`)
      .bind(tokenHash)
      .first<{
        id: string;
        app_id: string;
        token_hash: string;
        target_email: string | null;
        max_uses: number;
        uses_count: number;
        expires_at: string;
        revoked_at: string | null;
        created_by: string;
        created_at: string;
      }>();
    if (!r) return null;
    return {
      id: r.id,
      appId: r.app_id,
      tokenHash: r.token_hash,
      targetEmail: r.target_email,
      maxUses: Number(r.max_uses),
      usesCount: Number(r.uses_count),
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      createdBy: r.created_by,
      createdAt: r.created_at,
    };
  }

  async incrementInviteUses(inviteId: string): Promise<void> {
    await this.db
      .prepare(`UPDATE store_app_invites SET uses_count = uses_count + 1 WHERE id = ?`)
      .bind(inviteId)
      .run();
  }

  async createTransfer(transfer: StoreOwnershipTransferRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO store_ownership_transfers (
           id, app_id, from_publisher, to_publisher, status, expires_at, created_at, resolved_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        transfer.id,
        transfer.appId,
        transfer.fromPublisher,
        transfer.toPublisher,
        transfer.status,
        transfer.expiresAt,
        transfer.createdAt,
        transfer.resolvedAt ?? null,
      )
      .run();
  }

  async getTransfer(transferId: string): Promise<StoreOwnershipTransferRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM store_ownership_transfers WHERE id = ?`)
      .bind(transferId)
      .first<{
        id: string;
        app_id: string;
        from_publisher: string;
        to_publisher: string;
        status: StoreOwnershipTransferRecord['status'];
        expires_at: string;
        created_at: string;
        resolved_at: string | null;
      }>();
    if (!r) return null;
    return {
      id: r.id,
      appId: r.app_id,
      fromPublisher: r.from_publisher,
      toPublisher: r.to_publisher,
      status: r.status,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    };
  }

  async getPendingTransferForApp(appId: string): Promise<StoreOwnershipTransferRecord | null> {
    const r = await this.db
      .prepare(
        `SELECT * FROM store_ownership_transfers
          WHERE app_id = ? AND status = 'pending'
          ORDER BY created_at DESC
          LIMIT 1`,
      )
      .bind(appId)
      .first<{
        id: string;
        app_id: string;
        from_publisher: string;
        to_publisher: string;
        status: StoreOwnershipTransferRecord['status'];
        expires_at: string;
        created_at: string;
        resolved_at: string | null;
      }>();
    if (!r) return null;
    return {
      id: r.id,
      appId: r.app_id,
      fromPublisher: r.from_publisher,
      toPublisher: r.to_publisher,
      status: r.status,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    };
  }

  async updateTransfer(transfer: StoreOwnershipTransferRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE store_ownership_transfers
            SET status = ?, resolved_at = ?
          WHERE id = ?`,
      )
      .bind(transfer.status, transfer.resolvedAt ?? null, transfer.id)
      .run();
  }

  async createReport(report: StoreReportRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO store_app_reports (
           id, app_id, version, reporter_account_id, category, reason, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        report.id,
        report.appId,
        report.version ?? null,
        report.reporterAccountId,
        report.category,
        report.reason,
        report.status,
        report.createdAt,
      )
      .run();
  }

  async countRecentReportsByAccount(accountId: string, sinceIso: string): Promise<number> {
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM store_app_reports
          WHERE reporter_account_id = ? AND created_at >= ?`,
      )
      .bind(accountId, sinceIso)
      .first<{ cnt: number }>();
    return Number(r?.cnt ?? 0);
  }
}
