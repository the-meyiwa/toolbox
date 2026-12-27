import { sha256HexBytes, type PinnedPublicKey } from '../../src/runtime/app-signing';
import type {
  AppStoreBlobStore,
  AppStoreMetadataStore,
  StoreAclEntry,
  StoreAppRecord,
  StoreAuthTokenRecord,
  StoreInviteRecord,
  StoreOrgMemberRecord,
  StoreOrgRecord,
  StoreOwnershipTransferRecord,
  StorePublisherRecord,
  StoreReportRecord,
  StoreVersionRecord,
} from './types';

export class VersionImmutableConflictError extends Error {
  constructor(appId: string, version: string) {
    super(`Published Toolbox Store version "${appId}@${version}" is immutable and already exists.`);
    this.name = 'VersionImmutableConflictError';
  }
}

export interface InMemoryAuditLogEntry {
  action: string;
  actor: string;
  target?: string;
  outcome: 'success' | 'denied' | 'error';
  detail?: string;
  createdAt: string;
}

export class InMemoryAppStoreBlobStore implements AppStoreBlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<void> {
    this.blobs.set(key, new Uint8Array(bytes));
  }

  async get(key: string): Promise<Uint8Array | null> {
    const found = this.blobs.get(key);
    return found ? new Uint8Array(found) : null;
  }

  async delete(key: string): Promise<void> {
    this.blobs.delete(key);
  }

  has(key: string): boolean {
    return this.blobs.has(key);
  }

  keys(): string[] {
    return [...this.blobs.keys()];
  }
}

function clone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export class InMemoryAppStoreMetadataStore implements AppStoreMetadataStore {
  private readonly publishers = new Map<string, StorePublisherRecord>();
  private readonly authTokens = new Map<string, StoreAuthTokenRecord>();
  private readonly apps = new Map<string, StoreAppRecord>();
  private readonly versions = new Map<string, StoreVersionRecord>();
  private readonly orgs = new Map<string, StoreOrgRecord>();
  private readonly orgMembers = new Map<string, StoreOrgMemberRecord>();
  private readonly acls = new Map<string, StoreAclEntry[]>();
  private readonly invites = new Map<string, StoreInviteRecord>();
  private readonly transfers = new Map<string, StoreOwnershipTransferRecord>();
  private readonly reports: StoreReportRecord[] = [];
  private readonly auditLogs: InMemoryAuditLogEntry[] = [];

  // ── Seed & Management Helpers (for tests and local dev) ──────────────────

  seedPublisher(pub: StorePublisherRecord): void {
    this.publishers.set(pub.handle, clone(pub));
  }

  addSigningKey(publisherHandle: string, key: PinnedPublicKey): void {
    const pub = this.publishers.get(publisherHandle);
    if (!pub) throw new Error(`Publisher "${publisherHandle}" not found.`);
    pub.keys = [...pub.keys.filter((k) => k.fingerprint !== key.fingerprint), clone(key)];
  }

  revokeSigningKey(
    fingerprint: string,
    revocationType: 'rotation' | 'compromise',
    reason = 'Revoked by publisher',
    revokedAt = new Date().toISOString(),
  ): boolean {
    for (const pub of this.publishers.values()) {
      const idx = pub.keys.findIndex((k) => k.fingerprint === fingerprint);
      if (idx >= 0) {
        pub.keys[idx] = {
          ...pub.keys[idx]!,
          revokedAt,
          revocationType,
          revocationReason: reason,
        };
        return true;
      }
    }
    return false;
  }

  setPublisherStatus(handle: string, status: 'active' | 'suspended'): void {
    const pub = this.publishers.get(handle);
    if (!pub) throw new Error(`Publisher "${handle}" not found.`);
    pub.status = status;
  }

  async seedAuthToken(
    rawToken: string,
    record: Omit<StoreAuthTokenRecord, 'tokenHash'>,
  ): Promise<string> {
    const tokenHash = await sha256HexBytes(new TextEncoder().encode(rawToken));
    this.authTokens.set(tokenHash, { ...clone(record), tokenHash });
    return tokenHash;
  }

  seedAuthTokenRecord(record: StoreAuthTokenRecord): void {
    this.authTokens.set(record.tokenHash, clone(record));
  }

  seedOrg(org: StoreOrgRecord): void {
    this.orgs.set(org.orgId, clone(org));
  }

  addOrgMember(member: StoreOrgMemberRecord): void {
    this.orgMembers.set(`${member.orgId}::${member.accountId}`, clone(member));
  }

  removeOrgMember(orgId: string, accountId: string): void {
    this.orgMembers.delete(`${orgId}::${accountId}`);
  }

  getAuditLogs(): InMemoryAuditLogEntry[] {
    return clone(this.auditLogs);
  }

  // ── Unified Publisher Identity ───────────────────────────────────────────

  async getPublisher(handle: string): Promise<StorePublisherRecord | null> {
    const pub = this.publishers.get(handle);
    return pub ? clone(pub) : null;
  }

  async getAuthTokenByHash(tokenHash: string): Promise<StoreAuthTokenRecord | null> {
    const tok = this.authTokens.get(tokenHash);
    return tok ? clone(tok) : null;
  }

  async appendAuditLog(entry: {
    action: string;
    actor: string;
    target?: string;
    outcome: 'success' | 'denied' | 'error';
    detail?: string;
  }): Promise<void> {
    this.auditLogs.push({
      ...entry,
      createdAt: new Date().toISOString(),
    });
  }

  // ── Store Apps & Immutable Versions ──────────────────────────────────────

  async getApp(appId: string): Promise<StoreAppRecord | null> {
    const app = this.apps.get(appId);
    return app ? clone(app) : null;
  }

  async listApps(): Promise<StoreAppRecord[]> {
    return [...this.apps.values()].map((a) => clone(a));
  }

  async upsertApp(app: StoreAppRecord): Promise<void> {
    this.apps.set(app.appId, clone(app));
  }

  async getVersion(appId: string, version: string): Promise<StoreVersionRecord | null> {
    const v = this.versions.get(`${appId}@${version}`);
    return v ? clone(v) : null;
  }

  async listVersions(appId: string): Promise<StoreVersionRecord[]> {
    const out: StoreVersionRecord[] = [];
    for (const v of this.versions.values()) {
      if (v.appId === appId) out.push(clone(v));
    }
    return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }

  async insertVersion(ver: StoreVersionRecord): Promise<void> {
    const key = `${ver.appId}@${ver.version}`;
    if (this.versions.has(key)) {
      throw new VersionImmutableConflictError(ver.appId, ver.version);
    }
    this.versions.set(key, clone(ver));
  }

  async publishAppVersion(app: StoreAppRecord, ver: StoreVersionRecord): Promise<void> {
    const key = `${ver.appId}@${ver.version}`;
    if (this.versions.has(key)) {
      throw new VersionImmutableConflictError(ver.appId, ver.version);
    }
    const prevApp = this.apps.get(app.appId);
    try {
      this.apps.set(app.appId, clone(app));
      await this.insertVersion(ver);
    } catch (err) {
      if (prevApp) this.apps.set(app.appId, prevApp);
      else this.apps.delete(app.appId);
      throw err;
    }
  }

  async markVersionTakedown(appId: string, version: string, reason: string): Promise<void> {
    const key = `${appId}@${version}`;
    const existing = this.versions.get(key);
    if (!existing) return;
    existing.securityTakedown = true;
    existing.yankedReason = reason;
    existing.yankedAt = new Date().toISOString();
  }

  async incrementVersionDownloads(appId: string, version: string): Promise<void> {
    const existing = this.versions.get(`${appId}@${version}`);
    if (existing) {
      existing.downloads += 1;
    }
  }

  // ── Orgs, Private ACLs & Hashed Invites ──────────────────────────────────

  async getUserOrgIds(accountId: string): Promise<string[]> {
    const ids: string[] = [];
    for (const m of this.orgMembers.values()) {
      if (m.accountId === accountId) ids.push(m.orgId);
    }
    return ids;
  }

  async listAppAcl(appId: string): Promise<StoreAclEntry[]> {
    return clone(this.acls.get(appId) ?? []);
  }

  async replaceAppAcl(appId: string, entries: StoreAclEntry[]): Promise<number> {
    const deduped = new Map<string, StoreAclEntry>();
    for (const e of entries) {
      deduped.set(`${e.subjectType}:${e.subjectId}`, clone({ ...e, appId }));
    }
    this.acls.set(appId, [...deduped.values()]);
    const app = this.apps.get(appId);
    if (app) {
      app.aclVersion += 1;
      app.updatedAt = new Date().toISOString();
      return app.aclVersion;
    }
    return 1;
  }

  async addAppAclEntry(entry: StoreAclEntry): Promise<number> {
    const current = this.acls.get(entry.appId) ?? [];
    const exists = current.some(
      (e) => e.subjectType === entry.subjectType && e.subjectId === entry.subjectId,
    );
    if (!exists) {
      current.push(clone(entry));
      this.acls.set(entry.appId, current);
    }
    const app = this.apps.get(entry.appId);
    if (app) {
      app.aclVersion += 1;
      app.updatedAt = new Date().toISOString();
      return app.aclVersion;
    }
    return 1;
  }

  async hasAppAccess(appId: string, accountId: string, orgIds: string[]): Promise<boolean> {
    const entries = this.acls.get(appId) ?? [];
    for (const e of entries) {
      if (e.subjectType === 'account' && e.subjectId === accountId) return true;
      if (e.subjectType === 'org' && orgIds.includes(e.subjectId)) return true;
    }
    return false;
  }

  async createInvite(invite: StoreInviteRecord): Promise<void> {
    this.invites.set(invite.id, clone(invite));
  }

  async listInvites(appId: string): Promise<StoreInviteRecord[]> {
    return [...this.invites.values()]
      .filter((i) => i.appId === appId)
      .map((i) => clone(i));
  }

  async getInviteByTokenHash(tokenHash: string): Promise<StoreInviteRecord | null> {
    for (const inv of this.invites.values()) {
      if (inv.tokenHash === tokenHash) return clone(inv);
    }
    return null;
  }

  async incrementInviteUses(inviteId: string): Promise<void> {
    const inv = this.invites.get(inviteId);
    if (inv) {
      inv.usesCount += 1;
    }
  }

  // ── Two-step Ownership Transfers ─────────────────────────────────────────

  async createTransfer(transfer: StoreOwnershipTransferRecord): Promise<void> {
    this.transfers.set(transfer.id, clone(transfer));
  }

  async getTransfer(transferId: string): Promise<StoreOwnershipTransferRecord | null> {
    const t = this.transfers.get(transferId);
    return t ? clone(t) : null;
  }

  async getPendingTransferForApp(appId: string): Promise<StoreOwnershipTransferRecord | null> {
    for (const t of this.transfers.values()) {
      if (t.appId === appId && t.status === 'pending') return clone(t);
    }
    return null;
  }

  async updateTransfer(transfer: StoreOwnershipTransferRecord): Promise<void> {
    this.transfers.set(transfer.id, clone(transfer));
  }

  // ── Security / Abuse Reports ─────────────────────────────────────────────

  async createReport(report: StoreReportRecord): Promise<void> {
    this.reports.push(clone(report));
  }

  async countRecentReportsByAccount(accountId: string, sinceIso: string): Promise<number> {
    const sinceMs = Date.parse(sinceIso);
    return this.reports.filter(
      (r) => r.reporterAccountId === accountId && Date.parse(r.createdAt) >= sinceMs,
    ).length;
  }
}
