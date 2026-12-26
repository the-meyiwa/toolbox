/**
 * Storage-agnostic asynchronous persistence contracts for the Loom Package Registry.
 *
 * Implementations:
 * - `InMemoryRegistryMetadataStore` — zero-dependency store for local development & unit/CI tests.
 * - `SupabaseRegistryMetadataStore` — persistent PostgreSQL store via Supabase PostgREST.
 */

import type { RegisteredPublicKey } from './crypto';
import type {
  RegistryAuditLogEntry,
  RegistryVersionRecord,
  SecurityAdvisory,
} from './provider';

export interface StoredPublisherRecord {
  handle: string;
  displayName: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string;
  website?: string;
  secretHash: string;
  createdAt: string;
  keys: RegisteredPublicKey[];
}

export interface StoredPackageRecord {
  name: string;
  scope: string | null;
  ownerPublisher: string;
  deprecated: boolean;
  deprecationMessage: string | null;
  createdAt: string;
  updatedAt: string;
  versions: Map<string, RegistryVersionRecord>;
}

export interface StoredSessionRecord {
  tokenHash: string;
  publisher: string;
  expiresAt: string;
  scopes: string[];
  revokedAt?: string | null;
}

export class VersionConflictError extends Error {
  constructor(packageName: string, version: string) {
    super(
      `Version ${packageName}@${version} already exists and cannot be overwritten. Publish a new SemVer version instead.`,
    );
    this.name = 'VersionConflictError';
  }
}

export class PublisherExistsError extends Error {
  constructor(handle: string) {
    super(`Publisher "@${handle}" already exists.`);
    this.name = 'PublisherExistsError';
  }
}

export interface RegistryArchiveBlobStore {
  put(key: string, bytes: Uint8Array, metadata?: { integrity?: string; contentType?: string }): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
}

export class InMemoryArchiveBlobStore implements RegistryArchiveBlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<void> {
    this.blobs.set(key, new Uint8Array(bytes));
  }

  async get(key: string): Promise<Uint8Array | null> {
    const found = this.blobs.get(key);
    return found ? new Uint8Array(found) : null;
  }

  async head(key: string): Promise<{ size: number } | null> {
    const found = this.blobs.get(key);
    return found ? { size: found.byteLength } : null;
  }

  async delete(key: string): Promise<void> {
    this.blobs.delete(key);
  }
}

export interface RegistryMetadataStore {
  // Publishers & signing keys
  getPublisher(handle: string): Promise<StoredPublisherRecord | null>;
  listPublishers(): Promise<StoredPublisherRecord[]>;
  createPublisher(record: StoredPublisherRecord): Promise<StoredPublisherRecord>;
  setPublisherStatus(handle: string, status: 'active' | 'suspended'): Promise<boolean>;
  registerSigningKey(handle: string, key: RegisteredPublicKey): Promise<RegisteredPublicKey>;
  revokeSigningKey(
    handle: string,
    fingerprint: string,
    revokedAt: string,
    reason: string,
  ): Promise<RegisteredPublicKey | null>;

  // Auth sessions (hashed tokens only)
  createSession(session: StoredSessionRecord): Promise<void>;
  getSession(tokenHash: string): Promise<StoredSessionRecord | null>;
  revokeSession(tokenHash: string, revokedAt: string): Promise<void>;

  // Packages & immutable versions
  getPackage(name: string): Promise<StoredPackageRecord | null>;
  listPackages(): Promise<StoredPackageRecord[]>;
  publishPackageVersion(params: {
    name: string;
    scope: string | null;
    ownerPublisher: string;
    versionRecord: RegistryVersionRecord;
    r2ObjectKey: string;
    nowIso: string;
  }): Promise<RegistryVersionRecord>;
  deprecatePackage(name: string, message: string, updatedAt: string): Promise<StoredPackageRecord | null>;
  yankVersion(
    name: string,
    version: string,
    reason: string,
    yankedAt: string,
  ): Promise<RegistryVersionRecord | null>;
  incrementDownload(name: string, version: string): Promise<void>;

  // Security advisories
  listAdvisories(packageName?: string): Promise<SecurityAdvisory[]>;
  addAdvisory(advisory: SecurityAdvisory): Promise<void>;

  // Audit logs
  appendAuditLog(entry: Omit<RegistryAuditLogEntry, 'id'>): Promise<RegistryAuditLogEntry>;
  listAuditLogs(actor?: string): Promise<RegistryAuditLogEntry[]>;
}

/**
 * In-memory `RegistryMetadataStore` for deterministic local development and automated tests.
 */
export class InMemoryRegistryMetadataStore implements RegistryMetadataStore {
  private readonly publishers = new Map<string, StoredPublisherRecord>();
  private readonly packages = new Map<string, StoredPackageRecord>();
  private readonly sessions = new Map<string, StoredSessionRecord>();
  private readonly advisories: SecurityAdvisory[] = [];
  private readonly auditLogs: RegistryAuditLogEntry[] = [];

  async getPublisher(handle: string): Promise<StoredPublisherRecord | null> {
    const p = this.publishers.get(handle);
    return p ? { ...p, keys: p.keys.map((k) => ({ ...k })) } : null;
  }

  async listPublishers(): Promise<StoredPublisherRecord[]> {
    return [...this.publishers.values()].map((p) => ({
      ...p,
      keys: p.keys.map((k) => ({ ...k })),
    }));
  }

  async createPublisher(record: StoredPublisherRecord): Promise<StoredPublisherRecord> {
    if (this.publishers.has(record.handle)) {
      throw new PublisherExistsError(record.handle);
    }
    const copy: StoredPublisherRecord = { ...record, keys: record.keys.map((k) => ({ ...k })) };
    this.publishers.set(record.handle, copy);
    return { ...copy, keys: copy.keys.map((k) => ({ ...k })) };
  }

  async setPublisherStatus(handle: string, status: 'active' | 'suspended'): Promise<boolean> {
    const p = this.publishers.get(handle);
    if (!p) return false;
    p.status = status;
    return true;
  }

  async registerSigningKey(handle: string, key: RegisteredPublicKey): Promise<RegisteredPublicKey> {
    const p = this.publishers.get(handle);
    if (!p) throw new Error(`Publisher "${handle}" not found.`);
    const existing = p.keys.find((k) => k.fingerprint === key.fingerprint);
    if (existing) return { ...existing };
    const copy = { ...key };
    p.keys.push(copy);
    return { ...copy };
  }

  async revokeSigningKey(
    handle: string,
    fingerprint: string,
    revokedAt: string,
    reason: string,
  ): Promise<RegisteredPublicKey | null> {
    const p = this.publishers.get(handle);
    if (!p) return null;
    const keyRec = p.keys.find((k) => k.fingerprint === fingerprint);
    if (!keyRec) return null;
    keyRec.revokedAt = revokedAt;
    keyRec.revocationReason = reason;
    return { ...keyRec };
  }

  async createSession(session: StoredSessionRecord): Promise<void> {
    this.sessions.set(session.tokenHash, { ...session });
  }

  async getSession(tokenHash: string): Promise<StoredSessionRecord | null> {
    const s = this.sessions.get(tokenHash);
    if (!s || s.revokedAt) return null;
    return { ...s };
  }

  async revokeSession(tokenHash: string, revokedAt: string): Promise<void> {
    const s = this.sessions.get(tokenHash);
    if (s) s.revokedAt = revokedAt;
  }

  async getPackage(name: string): Promise<StoredPackageRecord | null> {
    const p = this.packages.get(name);
    if (!p) return null;
    return {
      ...p,
      versions: new Map([...p.versions.entries()].map(([k, v]) => [k, { ...v }])),
    };
  }

  async listPackages(): Promise<StoredPackageRecord[]> {
    return [...this.packages.values()].map((p) => ({
      ...p,
      versions: new Map([...p.versions.entries()].map(([k, v]) => [k, { ...v }])),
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
    const existing = this.packages.get(params.name);
    if (existing) {
      if (existing.versions.has(params.versionRecord.version)) {
        throw new VersionConflictError(params.name, params.versionRecord.version);
      }
      existing.versions.set(params.versionRecord.version, { ...params.versionRecord });
      existing.updatedAt = params.nowIso;
      return { ...params.versionRecord };
    }
    this.packages.set(params.name, {
      name: params.name,
      scope: params.scope,
      ownerPublisher: params.ownerPublisher,
      deprecated: false,
      deprecationMessage: null,
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
      versions: new Map([[params.versionRecord.version, { ...params.versionRecord }]]),
    });
    return { ...params.versionRecord };
  }

  async deprecatePackage(name: string, message: string, updatedAt: string): Promise<StoredPackageRecord | null> {
    const pkg = this.packages.get(name);
    if (!pkg) return null;
    pkg.deprecated = true;
    pkg.deprecationMessage = message;
    pkg.updatedAt = updatedAt;
    return this.getPackage(name);
  }

  async yankVersion(
    name: string,
    version: string,
    reason: string,
    yankedAt: string,
  ): Promise<RegistryVersionRecord | null> {
    const pkg = this.packages.get(name);
    const ver = pkg?.versions.get(version);
    if (!pkg || !ver) return null;
    ver.yanked = true;
    ver.yankedReason = reason;
    ver.yankedAt = yankedAt;
    pkg.updatedAt = yankedAt;
    return { ...ver };
  }

  async incrementDownload(name: string, version: string): Promise<void> {
    const ver = this.packages.get(name)?.versions.get(version);
    if (ver) ver.downloads += 1;
  }

  async listAdvisories(packageName?: string): Promise<SecurityAdvisory[]> {
    const items = packageName
      ? this.advisories.filter((a) => a.packageName === packageName)
      : this.advisories;
    return items.map((a) => ({ ...a }));
  }

  async addAdvisory(advisory: SecurityAdvisory): Promise<void> {
    this.advisories.push({ ...advisory });
  }

  async appendAuditLog(entry: Omit<RegistryAuditLogEntry, 'id'>): Promise<RegistryAuditLogEntry> {
    const saved: RegistryAuditLogEntry = {
      id: `aud_${this.auditLogs.length + 1}`,
      ...entry,
    };
    this.auditLogs.push(saved);
    if (this.auditLogs.length > 1000) {
      this.auditLogs.splice(0, this.auditLogs.length - 1000);
    }
    return saved;
  }

  async listAuditLogs(actor?: string): Promise<RegistryAuditLogEntry[]> {
    const items = actor ? this.auditLogs.filter((l) => l.actor === actor) : this.auditLogs;
    return items.map((l) => ({ ...l }));
  }
}
