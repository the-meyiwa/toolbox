import type {
  PinnedPublicKey,
  SignedPrivateAuthLease,
  ToolboxAppSignatureRecord,
} from '../../src/runtime/app-signing';
import type { AppManifest } from '../../src/runtime/manifest';

export type AppStoreScope =
  | 'app-store:publish'
  | 'app-store:manage'
  | 'app-store:private-acl'
  | 'app-store:transfer'
  | 'app-store:admin';

export interface StorePublisherRecord {
  handle: string;
  displayName: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string | null;
  website?: string | null;
  createdAt: string;
  keys: PinnedPublicKey[];
}

export interface StoreAuthTokenRecord {
  tokenHash: string;
  publisherHandle: string;
  scopes: string[];
  expiresAt: string;
  revokedAt?: string | null;
}

export interface StoreScreenshot {
  url: string;
  alt: string;
  width?: number;
  height?: number;
}

export interface StoreAppRecord {
  appId: string;
  ownerPublisher: string;
  visibility: 'public' | 'private';
  status: 'active' | 'unpublished' | 'takedown';
  deprecated: boolean;
  deprecationReason?: string | null;
  replacementAppId?: string | null;
  deprecatedAt?: string | null;
  deprecatedBy?: string | null;
  aclVersion: number;
  screenshots: StoreScreenshot[];
  pricing: { model: 'free' } | { model: 'paid'; amountMinorUnits: number; currency: string; revenueShareBps: number };
  authorizedSuccessors: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StoreVersionRecord {
  appId: string;
  version: string;
  publisher: string;
  manifest: AppManifest;
  minSdkVersion: string;
  packageSha256: string;
  manifestSha256: string;
  packageBytes: number;
  r2ObjectKey: string;
  signature: ToolboxAppSignatureRecord;
  publishedAt: string;
  changelog: string;
  securityTakedown: boolean;
  yankedReason?: string | null;
  yankedAt?: string | null;
  downloads: number;
}

export interface StoreOrgRecord {
  orgId: string;
  slug: string;
  name: string;
  ownerAccountId: string;
  createdAt: string;
}

export interface StoreOrgMemberRecord {
  orgId: string;
  accountId: string;
  role: 'owner' | 'admin' | 'member';
  createdAt: string;
}

export interface StoreAclEntry {
  appId: string;
  subjectType: 'account' | 'org';
  subjectId: string;
  grantedBy: string;
  createdAt: string;
}

export interface StoreInviteRecord {
  id: string;
  appId: string;
  tokenHash: string;
  targetEmail?: string | null;
  maxUses: number;
  usesCount: number;
  expiresAt: string;
  revokedAt?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface StoreOwnershipTransferRecord {
  id: string;
  appId: string;
  fromPublisher: string;
  toPublisher: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  expiresAt: string;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface StoreReportRecord {
  id: string;
  appId: string;
  version?: string | null;
  reporterAccountId: string;
  category: string;
  reason: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface VerifiedEndUser {
  accountId: string;
  email: string;
  isAdmin?: boolean;
  publisherHandle?: string | null;
}

export type EndUserTokenVerifier = (bearerToken: string) => Promise<VerifiedEndUser | null>;

export interface AppStoreBlobStore {
  put(key: string, bytes: Uint8Array, metadata?: { contentType?: string; sha256?: string }): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

export interface AppStoreMetadataStore {
  // Unified Publisher Identity (shared loom_publishers / loom_signing_keys / loom_auth_tokens)
  getPublisher(handle: string): Promise<StorePublisherRecord | null>;
  getAuthTokenByHash(tokenHash: string): Promise<StoreAuthTokenRecord | null>;
  appendAuditLog(entry: {
    action: string;
    actor: string;
    target?: string;
    outcome: 'success' | 'denied' | 'error';
    detail?: string;
  }): Promise<void>;

  // Store apps & immutable versions
  getApp(appId: string): Promise<StoreAppRecord | null>;
  listApps(): Promise<StoreAppRecord[]>;
  upsertApp(app: StoreAppRecord): Promise<void>;

  getVersion(appId: string, version: string): Promise<StoreVersionRecord | null>;
  listVersions(appId: string): Promise<StoreVersionRecord[]>;
  insertVersion(ver: StoreVersionRecord): Promise<void>;
  /** Atomically upserts store_apps and inserts store_app_versions in one transaction. */
  publishAppVersion(app: StoreAppRecord, ver: StoreVersionRecord): Promise<void>;
  markVersionTakedown(appId: string, version: string, reason: string): Promise<void>;
  incrementVersionDownloads(appId: string, version: string): Promise<void>;

  // Orgs, Private ACLs & Hashed Invites
  getUserOrgIds(accountId: string): Promise<string[]>;
  listAppAcl(appId: string): Promise<StoreAclEntry[]>;
  replaceAppAcl(appId: string, entries: StoreAclEntry[]): Promise<number>; // returns new aclVersion
  addAppAclEntry(entry: StoreAclEntry): Promise<number>;
  hasAppAccess(appId: string, accountId: string, orgIds: string[]): Promise<boolean>;

  createInvite(invite: StoreInviteRecord): Promise<void>;
  listInvites(appId: string): Promise<StoreInviteRecord[]>;
  getInviteByTokenHash(tokenHash: string): Promise<StoreInviteRecord | null>;
  incrementInviteUses(inviteId: string): Promise<void>;

  // Two-step Ownership Transfers
  createTransfer(transfer: StoreOwnershipTransferRecord): Promise<void>;
  getTransfer(transferId: string): Promise<StoreOwnershipTransferRecord | null>;
  getPendingTransferForApp(appId: string): Promise<StoreOwnershipTransferRecord | null>;
  updateTransfer(transfer: StoreOwnershipTransferRecord): Promise<void>;

  // Security / Abuse Reports
  createReport(report: StoreReportRecord): Promise<void>;
  countRecentReportsByAccount(accountId: string, sinceIso: string): Promise<number>;
}

export interface RemoteAccessCheckResponse {
  ok: true;
  authorized: true;
  accountId: string;
  aclVersion: number;
  lease: SignedPrivateAuthLease;
}
