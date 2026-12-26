/**
 * Persistent Supabase PostgreSQL implementation of `RegistryMetadataStore`.
 *
 * Speaks Supabase PostgREST (`/rest/v1/*`) using standard Web `fetch` + `SUPABASE_SERVICE_ROLE_KEY`.
 * Portable across Cloudflare Workers and Node.js with zero native database driver dependencies.
 *
 * Security Guarantees:
 * - Service-role key is ONLY sent server-side over HTTPS; never logged or returned in errors.
 * - Publisher login secret hashes live in the RLS-private `loom_publisher_credentials` table.
 * - Maps PostgreSQL unique constraint violations (`23505`) to `VersionConflictError` / `PublisherExistsError`.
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

export interface SupabaseStoreOptions {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface PgPublisherRow {
  id: string;
  handle: string;
  display_name: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string | null;
  website?: string | null;
  created_at: string;
  loom_signing_keys?: Array<{
    id: string;
    fingerprint: string;
    public_key_spki_base64: string;
    label: string;
    created_at: string;
    revoked_at?: string | null;
    revocation_reason?: string | null;
  }>;
  loom_publisher_credentials?: Array<{ secret_hash: string }> | { secret_hash: string } | null;
}

interface PgPackageRow {
  id: string;
  name: string;
  scope: string | null;
  owner_publisher_id: string;
  deprecated: boolean;
  deprecation_message: string | null;
  created_at: string;
  updated_at: string;
  owner?: { handle: string } | null;
  loom_package_versions?: Array<{
    id: string;
    version: string;
    description: string;
    entry: string;
    target: PackageTargetCompatibility;
    license: string;
    loom_version_range?: string | null;
    repository_url?: string | null;
    documentation_url?: string | null;
    readme?: string | null;
    integrity: string;
    archive_bytes: number;
    extracted_bytes: number;
    file_count: number;
    published_at: string;
    downloads: number;
    yanked: boolean;
    yanked_reason?: string | null;
    yanked_at?: string | null;
    loom_package_dependencies?: Array<{ dependency_name: string; version_range: string }>;
    loom_package_signatures?:
      | Array<{
          schema_version: 'loom.sig.v1';
          signature_base64: string;
          signed_at: string;
          loom_signing_keys?: { fingerprint: string } | null;
        }>
      | {
          schema_version: 'loom.sig.v1';
          signature_base64: string;
          signed_at: string;
          loom_signing_keys?: { fingerprint: string } | null;
        }
      | null;
  }>;
}

export class SupabaseRegistryMetadataStore implements RegistryMetadataStore {
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: SupabaseStoreOptions) {
    this.baseUrl = options.supabaseUrl.replace(/\/+$/, '');
    this.serviceKey = options.serviceRoleKey;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  private async rest<T>(
    method: string,
    pathAndQuery: string,
    opts: { body?: unknown; prefer?: string } = {},
  ): Promise<{ status: number; data: T }> {
    const useAbortSignal = !(typeof window !== 'undefined' && typeof process !== 'undefined' && process.versions?.node);
    const controller = useAbortSignal ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    try {
      const headers: Record<string, string> = {
        apikey: this.serviceKey,
        Authorization: `Bearer ${this.serviceKey}`,
        Accept: 'application/json',
      };
      if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (opts.prefer) {
        headers.Prefer = opts.prefer;
      }
      const res = await this.fetchImpl(`${this.baseUrl}/rest/v1/${pathAndQuery}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        ...(controller ? { signal: controller.signal } : {}),
      });
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // empty or non-JSON
      }
      if (!res.ok) {
        const pgErr = (parsed && typeof parsed === 'object' ? parsed : {}) as {
          code?: string;
          message?: string;
        };
        const err = new Error('Registry database operation failed.');
        (err as { pgCode?: string; status?: number }).pgCode = pgErr.code;
        (err as { status?: number }).status = res.status;
        throw err;
      }
      return { status: res.status, data: parsed as T };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private mapPublisher(row: PgPublisherRow): StoredPublisherRecord {
    const cred = Array.isArray(row.loom_publisher_credentials)
      ? row.loom_publisher_credentials[0]
      : row.loom_publisher_credentials;
    return {
      handle: row.handle,
      displayName: row.display_name,
      verified: Boolean(row.verified),
      status: row.status,
      bio: row.bio ?? undefined,
      website: row.website ?? undefined,
      secretHash: cred?.secret_hash ?? '',
      createdAt: row.created_at,
      keys: (row.loom_signing_keys ?? []).map((k) => ({
        fingerprint: k.fingerprint,
        publicKeySpkiBase64: k.public_key_spki_base64,
        label: k.label,
        createdAt: k.created_at,
        revokedAt: k.revoked_at ?? null,
        revocationReason: k.revocation_reason ?? null,
      })),
    };
  }

  private mapPackage(row: PgPackageRow): StoredPackageRecord {
    const ownerHandle = row.owner?.handle ?? '';
    const versions = new Map<string, RegistryVersionRecord>();
    for (const v of row.loom_package_versions ?? []) {
      const deps: Record<string, string> = {};
      for (const d of v.loom_package_dependencies ?? []) {
        deps[d.dependency_name] = d.version_range;
      }
      const sigRow = Array.isArray(v.loom_package_signatures)
        ? v.loom_package_signatures[0]
        : v.loom_package_signatures;
      versions.set(v.version, {
        packageName: row.name,
        version: v.version,
        publisher: ownerHandle,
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
        archiveBytes: v.archive_bytes,
        extractedBytes: v.extracted_bytes,
        fileCount: v.file_count,
        signature: {
          schema: sigRow?.schema_version ?? 'loom.sig.v1',
          publisher: ownerHandle,
          keyFingerprint: sigRow?.loom_signing_keys?.fingerprint ?? '',
          publishedAt: sigRow?.signed_at ?? v.published_at,
          signatureBase64: sigRow?.signature_base64 ?? '',
        },
        publishedAt: v.published_at,
        downloads: Number(v.downloads ?? 0),
        yanked: Boolean(v.yanked),
        yankedReason: v.yanked_reason ?? null,
        yankedAt: v.yanked_at ?? null,
      });
    }
    return {
      name: row.name,
      scope: row.scope,
      ownerPublisher: ownerHandle,
      deprecated: Boolean(row.deprecated),
      deprecationMessage: row.deprecation_message ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      versions,
    };
  }

  private async getPublisherRow(handle: string): Promise<PgPublisherRow | null> {
    const select = encodeURIComponent(
      'id,handle,display_name,verified,status,bio,website,created_at,loom_signing_keys(*),loom_publisher_credentials(secret_hash)',
    );
    const { data } = await this.rest<PgPublisherRow[]>(
      'GET',
      `loom_publishers?handle=eq.${encodeURIComponent(handle)}&select=${select}`,
    );
    return data[0] ?? null;
  }

  async getPublisher(handle: string): Promise<StoredPublisherRecord | null> {
    const row = await this.getPublisherRow(handle);
    return row ? this.mapPublisher(row) : null;
  }

  async listPublishers(): Promise<StoredPublisherRecord[]> {
    const select = encodeURIComponent(
      'id,handle,display_name,verified,status,bio,website,created_at,loom_signing_keys(*)',
    );
    const { data } = await this.rest<PgPublisherRow[]>(
      'GET',
      `loom_publishers?select=${select}&order=handle.asc`,
    );
    return data.map((r) => this.mapPublisher(r));
  }

  async createPublisher(record: StoredPublisherRecord): Promise<StoredPublisherRecord> {
    try {
      const { data } = await this.rest<PgPublisherRow[]>('POST', 'loom_publishers', {
        prefer: 'return=representation',
        body: {
          handle: record.handle,
          display_name: record.displayName,
          verified: record.verified,
          status: record.status,
          bio: record.bio ?? null,
          website: record.website ?? null,
        },
      });
      const created = data[0]!;
      await this.rest('POST', 'loom_publisher_credentials', {
        body: {
          publisher_id: created.id,
          secret_hash: record.secretHash,
        },
      });
      return { ...record, createdAt: created.created_at };
    } catch (err) {
      if ((err as { pgCode?: string }).pgCode === '23505') {
        throw new PublisherExistsError(record.handle);
      }
      throw err;
    }
  }

  async setPublisherStatus(handle: string, status: 'active' | 'suspended'): Promise<boolean> {
    const { data } = await this.rest<Array<{ id: string }>>(
      'PATCH',
      `loom_publishers?handle=eq.${encodeURIComponent(handle)}`,
      { prefer: 'return=representation', body: { status } },
    );
    return data.length > 0;
  }

  async registerSigningKey(handle: string, key: RegisteredPublicKey): Promise<RegisteredPublicKey> {
    const pub = await this.getPublisherRow(handle);
    if (!pub) throw new Error('Publisher not found.');
    const existing = pub.loom_signing_keys?.find((k) => k.fingerprint === key.fingerprint);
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
    const { data } = await this.rest<
      Array<{
        fingerprint: string;
        public_key_spki_base64: string;
        label: string;
        created_at: string;
        revoked_at?: string | null;
        revocation_reason?: string | null;
      }>
    >('POST', 'loom_signing_keys', {
      prefer: 'return=representation',
      body: {
        publisher_id: pub.id,
        fingerprint: key.fingerprint,
        public_key_spki_base64: key.publicKeySpkiBase64,
        label: key.label ?? 'signing-key',
      },
    });
    const row = data[0]!;
    return {
      fingerprint: row.fingerprint,
      publicKeySpkiBase64: row.public_key_spki_base64,
      label: row.label,
      createdAt: row.created_at,
      revokedAt: row.revoked_at ?? null,
      revocationReason: row.revocation_reason ?? null,
    };
  }

  async revokeSigningKey(
    handle: string,
    fingerprint: string,
    revokedAt: string,
    reason: string,
  ): Promise<RegisteredPublicKey | null> {
    const pub = await this.getPublisherRow(handle);
    if (!pub) return null;
    const { data } = await this.rest<
      Array<{
        fingerprint: string;
        public_key_spki_base64: string;
        label: string;
        created_at: string;
        revoked_at: string;
        revocation_reason: string;
      }>
    >(
      'PATCH',
      `loom_signing_keys?publisher_id=eq.${encodeURIComponent(pub.id)}&fingerprint=eq.${encodeURIComponent(fingerprint)}`,
      {
        prefer: 'return=representation',
        body: { revoked_at: revokedAt, revocation_reason: reason },
      },
    );
    const row = data[0];
    if (!row) return null;
    return {
      fingerprint: row.fingerprint,
      publicKeySpkiBase64: row.public_key_spki_base64,
      label: row.label,
      createdAt: row.created_at,
      revokedAt: row.revoked_at,
      revocationReason: row.revocation_reason,
    };
  }

  async createSession(session: StoredSessionRecord): Promise<void> {
    const pub = await this.getPublisherRow(session.publisher);
    if (!pub) throw new Error('Publisher not found.');
    await this.rest('POST', 'loom_auth_tokens', {
      body: {
        publisher_id: pub.id,
        token_hash: session.tokenHash,
        scopes: session.scopes,
        expires_at: session.expiresAt,
      },
    });
  }

  async getSession(tokenHash: string): Promise<StoredSessionRecord | null> {
    const select = encodeURIComponent('token_hash,scopes,expires_at,revoked_at,loom_publishers(handle)');
    const { data } = await this.rest<
      Array<{
        token_hash: string;
        scopes: string[];
        expires_at: string;
        revoked_at: string | null;
        loom_publishers: { handle: string } | null;
      }>
    >('GET', `loom_auth_tokens?token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null&select=${select}`);
    const row = data[0];
    if (!row || !row.loom_publishers?.handle) return null;
    return {
      tokenHash: row.token_hash,
      publisher: row.loom_publishers.handle,
      expiresAt: row.expires_at,
      scopes: row.scopes,
      revokedAt: row.revoked_at,
    };
  }

  async revokeSession(tokenHash: string, revokedAt: string): Promise<void> {
    await this.rest('PATCH', `loom_auth_tokens?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
      body: { revoked_at: revokedAt },
    });
  }

  private packageSelect(): string {
    return encodeURIComponent(
      'id,name,scope,owner_publisher_id,deprecated,deprecation_message,created_at,updated_at,owner:loom_publishers!owner_publisher_id(handle),loom_package_versions(*,loom_package_dependencies(*),loom_package_signatures(*,loom_signing_keys(fingerprint)))',
    );
  }

  async getPackage(name: string): Promise<StoredPackageRecord | null> {
    const { data } = await this.rest<PgPackageRow[]>(
      'GET',
      `loom_packages?name=eq.${encodeURIComponent(name)}&select=${this.packageSelect()}`,
    );
    return data[0] ? this.mapPackage(data[0]) : null;
  }

  async listPackages(): Promise<StoredPackageRecord[]> {
    const { data } = await this.rest<PgPackageRow[]>(
      'GET',
      `loom_packages?select=${this.packageSelect()}&order=updated_at.desc`,
    );
    return data.map((r) => this.mapPackage(r));
  }

  async publishPackageVersion(params: {
    name: string;
    scope: string | null;
    ownerPublisher: string;
    versionRecord: RegistryVersionRecord;
    r2ObjectKey: string;
    nowIso: string;
  }): Promise<RegistryVersionRecord> {
    const pub = await this.getPublisherRow(params.ownerPublisher);
    if (!pub) throw new Error('Publisher not found.');
    const keyRow = pub.loom_signing_keys?.find(
      (k) => k.fingerprint === params.versionRecord.signature.keyFingerprint,
    );
    if (!keyRow) throw new Error('Signing key not found.');

    // Upsert or lookup package row
    const { data: existingPkgs } = await this.rest<Array<{ id: string }>>(
      'GET',
      `loom_packages?name=eq.${encodeURIComponent(params.name)}&select=id`,
    );
    let packageId = existingPkgs[0]?.id;
    if (!packageId) {
      const { data: createdPkgs } = await this.rest<Array<{ id: string }>>('POST', 'loom_packages', {
        prefer: 'return=representation',
        body: {
          name: params.name,
          scope: params.scope,
          owner_publisher_id: pub.id,
          updated_at: params.nowIso,
        },
      });
      packageId = createdPkgs[0]!.id;
    }

    const v = params.versionRecord;
    let versionId: string;
    try {
      const { data: verRows } = await this.rest<Array<{ id: string }>>(
        'POST',
        'loom_package_versions',
        {
          prefer: 'return=representation',
          body: {
            package_id: packageId,
            version: v.version,
            publisher_id: pub.id,
            description: v.description,
            entry: v.entry,
            target: v.target,
            license: v.license,
            loom_version_range: v.loomVersionRange ?? null,
            repository_url: v.repositoryUrl ?? null,
            documentation_url: v.documentationUrl ?? null,
            readme: v.readme ?? null,
            integrity: v.integrity,
            archive_bytes: v.archiveBytes,
            extracted_bytes: v.extractedBytes,
            file_count: v.fileCount,
            published_at: v.publishedAt,
          },
        },
      );
      versionId = verRows[0]!.id;
    } catch (err) {
      if ((err as { pgCode?: string }).pgCode === '23505') {
        throw new VersionConflictError(params.name, v.version);
      }
      throw err;
    }

    const depRows = Object.entries(v.dependencies).map(([depName, range]) => ({
      version_id: versionId,
      dependency_name: depName,
      version_range: range,
    }));
    if (depRows.length > 0) {
      await this.rest('POST', 'loom_package_dependencies', { body: depRows });
    }

    await this.rest('POST', 'loom_package_archives', {
      body: {
        version_id: versionId,
        r2_object_key: params.r2ObjectKey,
        size_bytes: v.archiveBytes,
        sha256_integrity: v.integrity,
      },
    });

    await this.rest('POST', 'loom_package_signatures', {
      body: {
        version_id: versionId,
        signing_key_id: keyRow.id,
        schema_version: v.signature.schema,
        signature_base64: v.signature.signatureBase64,
        signed_at: v.signature.publishedAt,
      },
    });

    await this.rest('PATCH', `loom_packages?id=eq.${encodeURIComponent(packageId)}`, {
      body: { updated_at: params.nowIso },
    });

    return { ...v };
  }

  async deprecatePackage(name: string, message: string, updatedAt: string): Promise<StoredPackageRecord | null> {
    await this.rest('PATCH', `loom_packages?name=eq.${encodeURIComponent(name)}`, {
      body: { deprecated: true, deprecation_message: message, updated_at: updatedAt },
    });
    return this.getPackage(name);
  }

  async yankVersion(
    name: string,
    version: string,
    reason: string,
    yankedAt: string,
  ): Promise<RegistryVersionRecord | null> {
    const { data: pkgs } = await this.rest<Array<{ id: string }>>(
      'GET',
      `loom_packages?name=eq.${encodeURIComponent(name)}&select=id`,
    );
    const pkgId = pkgs[0]?.id;
    if (!pkgId) return null;
    await this.rest(
      'PATCH',
      `loom_package_versions?package_id=eq.${encodeURIComponent(pkgId)}&version=eq.${encodeURIComponent(version)}`,
      { body: { yanked: true, yanked_reason: reason, yanked_at: yankedAt } },
    );
    await this.rest('PATCH', `loom_packages?id=eq.${encodeURIComponent(pkgId)}`, {
      body: { updated_at: yankedAt },
    });
    const pkg = await this.getPackage(name);
    return pkg?.versions.get(version) ?? null;
  }

  async incrementDownload(name: string, version: string): Promise<void> {
    await this.rest('POST', 'rpc/loom_increment_package_download', {
      body: { p_package_name: name, p_version: version },
    }).catch(() => {});
  }

  async listAdvisories(packageName?: string): Promise<SecurityAdvisory[]> {
    const select = encodeURIComponent(
      'id,affected_range,severity,title,description,patched_version,advisory_url,published_at,loom_packages(name)',
    );
    const { data } = await this.rest<
      Array<{
        id: string;
        affected_range: string;
        severity: SecurityAdvisory['severity'];
        title: string;
        description: string;
        patched_version?: string | null;
        advisory_url?: string | null;
        published_at: string;
        loom_packages: { name: string } | null;
      }>
    >('GET', `loom_security_advisories?select=${select}`);
    const mapped: SecurityAdvisory[] = data
      .filter((r) => Boolean(r.loom_packages?.name))
      .map((r) => ({
        id: r.id,
        packageName: r.loom_packages!.name,
        affectedRange: r.affected_range,
        severity: r.severity,
        title: r.title,
        description: r.description,
        patchedVersion: r.patched_version ?? undefined,
        url: r.advisory_url ?? undefined,
        publishedAt: r.published_at,
      }));
    return packageName ? mapped.filter((a) => a.packageName === packageName) : mapped;
  }

  async addAdvisory(advisory: SecurityAdvisory): Promise<void> {
    const { data: pkgs } = await this.rest<Array<{ id: string }>>(
      'GET',
      `loom_packages?name=eq.${encodeURIComponent(advisory.packageName)}&select=id`,
    );
    const pkgId = pkgs[0]?.id;
    if (!pkgId) throw new Error(`Package "${advisory.packageName}" not found.`);
    await this.rest('POST', 'loom_security_advisories', {
      body: {
        id: advisory.id,
        package_id: pkgId,
        affected_range: advisory.affectedRange,
        severity: advisory.severity,
        title: advisory.title,
        description: advisory.description,
        patched_version: advisory.patchedVersion ?? null,
        advisory_url: advisory.url ?? null,
        published_at: advisory.publishedAt,
      },
    });
  }

  async appendAuditLog(entry: Omit<RegistryAuditLogEntry, 'id'>): Promise<RegistryAuditLogEntry> {
    const { data } = await this.rest<Array<{ id: number; at: string }>>('POST', 'loom_audit_logs', {
      prefer: 'return=representation',
      body: {
        at: entry.at,
        action: entry.action,
        actor: entry.actor,
        target: entry.target ?? null,
        outcome: entry.outcome,
        detail: entry.detail ?? null,
      },
    });
    return {
      id: `aud_${data[0]?.id ?? Date.now()}`,
      ...entry,
    };
  }

  async listAuditLogs(actor?: string): Promise<RegistryAuditLogEntry[]> {
    const filter = actor ? `actor=eq.${encodeURIComponent(actor)}&` : '';
    const { data } = await this.rest<
      Array<{
        id: number;
        at: string;
        action: string;
        actor: string;
        target?: string | null;
        outcome: 'success' | 'denied' | 'error';
        detail?: string | null;
      }>
    >('GET', `loom_audit_logs?${filter}order=at.desc&limit=200`);
    return data.map((r) => ({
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
