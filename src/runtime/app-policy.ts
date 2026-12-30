import type {
  AppEcosystemCategory,
  AppInstallSource,
  AppManifest,
  AppProvenance,
  AppTrustLevel,
  InstalledAppRecord,
} from './manifest';
import {
  verifyPrivateAuthLease,
  type PinnedPublicKey,
  type SignedPrivateAuthLease,
} from './app-signing';

export type AppPolicyErrorCode =
  | 'SYSTEM_PROTECTED'
  | 'NAMESPACE_RESERVED'
  | 'OWNERSHIP_MISMATCH'
  | 'UNVERIFIED_PUBLISHER_OWNERSHIP'
  | 'SIDELOAD_OVER_STORE_BLOCKED'
  | 'ENTITLEMENT_REQUIRED'
  | 'PRIVATE_ACCESS_DENIED'
  | 'PRIVATE_LEASE_EXPIRED'
  | 'PRIVATE_LEASE_INVALID'
  | 'INVALID_CATEGORY_TRANSITION';

export interface AppPolicyErrorDetails {
  appId: string;
  existingPublisherId?: string;
  incomingPublisherId?: string;
  existingCategory?: AppEcosystemCategory;
  installSource?: AppInstallSource;
}

export class AppPolicyError extends Error {
  readonly code: AppPolicyErrorCode;
  readonly details: AppPolicyErrorDetails;

  constructor(code: AppPolicyErrorCode, message: string, details: AppPolicyErrorDetails) {
    super(message);
    this.name = 'AppPolicyError';
    this.code = code;
    this.details = details;
  }
}

export interface CategoryCapabilities {
  readonly category: AppEcosystemCategory;
  readonly label: string;
  readonly removable: boolean;
  readonly disableable: boolean;
  readonly allowNativeRuntime: boolean;
  readonly publishableToPublicStore: boolean;
  readonly visibleInPublicStore: boolean;
}

const CATEGORY_CAPABILITIES: Record<AppEcosystemCategory, CategoryCapabilities> = {
  system: {
    category: 'system',
    label: 'System',
    removable: false,
    disableable: false,
    allowNativeRuntime: true,
    publishableToPublicStore: false,
    visibleInPublicStore: false,
  },
  store: {
    category: 'store',
    label: 'Store',
    removable: true,
    disableable: true,
    allowNativeRuntime: false,
    publishableToPublicStore: true,
    visibleInPublicStore: true,
  },
  developer: {
    category: 'developer',
    label: 'Developer',
    removable: true,
    disableable: true,
    allowNativeRuntime: false,
    publishableToPublicStore: true,
    visibleInPublicStore: false,
  },
  private: {
    category: 'private',
    label: 'Private',
    removable: true,
    disableable: true,
    allowNativeRuntime: false,
    publishableToPublicStore: false,
    visibleInPublicStore: false,
  },
};

export function getCategoryCapabilities(category: AppEcosystemCategory): CategoryCapabilities {
  return CATEGORY_CAPABILITIES[category];
}

export function isReservedSystemNamespace(appId: string): boolean {
  return appId.trim().startsWith('com.toolbox.');
}

/**
 * Resolves the canonical 4-category ecosystem classification from manifest class and install source.
 * Preserves full backward compatibility for legacy `class: 'community'` manifests.
 */
export function resolveEcosystemCategory(
  manifest: Pick<AppManifest, 'class'>,
  installSource: AppInstallSource,
): AppEcosystemCategory {
  if (manifest.class === 'system' || installSource === 'system-builtin') {
    return 'system';
  }
  if (manifest.class === 'private' || installSource === 'private-distribution') {
    return 'private';
  }
  if (manifest.class === 'developer') {
    return 'developer';
  }
  if (installSource === 'developer-studio' || installSource === 'package-file') {
    return 'developer';
  }
  if (
    manifest.class === 'store' ||
    installSource === 'store-builtin' ||
    installSource === 'store-remote'
  ) {
    return 'store';
  }
  // Legacy `class: 'community'` without explicit Store provenance defaults to 'developer'
  // when restored from an unverified snapshot, or 'store' if coming from Store.
  return installSource === 'snapshot' ? 'developer' : 'store';
}

export interface TrustResolutionOptions {
  isBuiltinStore?: boolean;
  verifiedSignature?: {
    keyId: string;
    publisherId: string;
    publisherVerified: boolean;
  };
}

/**
 * Computes an honest, non-spoofable trust tier based on actual provenance.
 * Never claims `verified-publisher` or `signed-publisher` from self-declared `.tbapp` metadata alone.
 */
export function resolveTrustLevel(
  manifest: Pick<AppManifest, 'class' | 'developer'>,
  installSource: AppInstallSource,
  opts: TrustResolutionOptions = {},
): AppTrustLevel {
  if (installSource === 'system-builtin' && manifest.class === 'system') {
    return 'platform';
  }
  if (installSource === 'store-builtin' && opts.isBuiltinStore) {
    return 'platform';
  }
  if (opts.verifiedSignature) {
    return opts.verifiedSignature.publisherVerified ? 'verified-publisher' : 'signed-publisher';
  }
  if (installSource === 'store-remote' && manifest.developer.verified) {
    return 'verified-publisher';
  }
  if (installSource === 'developer-studio') {
    return 'local-developer';
  }
  return 'self-declared';
}

export interface BuildProvenanceOptions extends TrustResolutionOptions {
  ownerAccountId?: string | null;
  packageHash?: string;
  privateAuthLease?: SignedPrivateAuthLease;
}

export function buildAppProvenance(
  manifest: AppManifest,
  installSource: AppInstallSource,
  opts: BuildProvenanceOptions = {},
): AppProvenance {
  const category = resolveEcosystemCategory(manifest, installSource);
  const trustLevel = resolveTrustLevel(manifest, installSource, opts);
  const provenance: AppProvenance = {
    category,
    installSource,
    trustLevel,
    publisherId: manifest.developer.id,
    installedVersion: manifest.version,
  };
  if (opts.ownerAccountId) {
    provenance.ownerAccountId = opts.ownerAccountId;
  }
  if (opts.packageHash || manifest.distribution?.packageHash) {
    provenance.packageHash = opts.packageHash || manifest.distribution?.packageHash;
  }
  if (opts.verifiedSignature) {
    provenance.signatureKeyId = opts.verifiedSignature.keyId;
    provenance.signingScope = 'toolbox-app';
  }
  if (opts.privateAuthLease && category === 'private') {
    provenance.privateAuthLease = opts.privateAuthLease;
  }
  return provenance;
}

const VALID_INSTALL_SOURCES = new Set<AppInstallSource>([
  'system-builtin',
  'store-builtin',
  'store-remote',
  'developer-studio',
  'package-file',
  'private-distribution',
  'snapshot',
]);

/**
 * Re-validates persisted or snapshot provenance on boot/import so trust levels and
 * system categories can never be spoofed via crafted IndexedDB or snapshot JSON.
 */
export function sanitizePersistedProvenance(
  manifest: AppManifest,
  raw: unknown,
  opts: {
    isBuiltinStore?: boolean;
    defaultSource?: AppInstallSource;
    allowLocalDeveloper?: boolean;
  } = {},
): AppProvenance {
  if (manifest.class === 'system') {
    return buildAppProvenance(manifest, 'system-builtin');
  }
  if (opts.isBuiltinStore) {
    return buildAppProvenance(manifest, 'store-builtin', { isBuiltinStore: true });
  }
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  let installSource: AppInstallSource = opts.defaultSource ?? 'package-file';
  if (
    obj &&
    typeof obj.installSource === 'string' &&
    VALID_INSTALL_SOURCES.has(obj.installSource as AppInstallSource) &&
    obj.installSource !== 'system-builtin' &&
    obj.installSource !== 'store-builtin'
  ) {
    if (obj.installSource === 'developer-studio' && !opts.allowLocalDeveloper) {
      installSource = 'package-file';
    } else {
      installSource = obj.installSource as AppInstallSource;
    }
  }
  const ownerAccountId =
    obj && typeof obj.ownerAccountId === 'string' && obj.ownerAccountId.trim()
      ? obj.ownerAccountId.trim()
      : undefined;
  const packageHash =
    obj && typeof obj.packageHash === 'string' && obj.packageHash.trim()
      ? obj.packageHash.trim()
      : manifest.distribution?.packageHash;

  const privateAuthLease =
    obj && obj.privateAuthLease && typeof obj.privateAuthLease === 'object'
      ? (obj.privateAuthLease as SignedPrivateAuthLease)
      : undefined;

  // Never trust unverified serialized `trustLevel` or `signatureKeyId` from snapshots/storage
  // without re-verification; derive honest trust from actual installSource + validated manifest.
  // `privateAuthLease` is preserved only as an untrusted candidate that MUST pass cryptographic
  // Ed25519 verification against pinned platform keys before every launch.
  return buildAppProvenance(manifest, installSource, {
    ownerAccountId,
    packageHash,
    privateAuthLease,
  });
}

export function getEffectiveCategory(record: InstalledAppRecord): AppEcosystemCategory {
  if (record.provenance?.category) return record.provenance.category;
  if (record.manifest.class === 'system') return 'system';
  if (record.manifest.class === 'private') return 'private';
  if (record.manifest.class === 'developer') return 'developer';
  return 'store';
}

export function getEffectiveTrustLevel(record: InstalledAppRecord): AppTrustLevel {
  if (record.provenance?.trustLevel) return record.provenance.trustLevel;
  if (record.manifest.class === 'system') return 'platform';
  if (record.manifest.developer.verified) return 'verified-publisher';
  return 'self-declared';
}

export interface TrustLevelDisplay {
  readonly trustLevel: AppTrustLevel;
  readonly label: string;
  readonly shortLabel: string;
  readonly tone: 'ok' | 'neutral' | 'warn';
  readonly description: string;
}

const TRUST_LEVEL_DISPLAY: Record<AppTrustLevel, TrustLevelDisplay> = {
  platform: {
    trustLevel: 'platform',
    label: 'Platform',
    shortLabel: 'Platform',
    tone: 'ok',
    description: 'Built-in and maintained by Toolbox.',
  },
  'verified-publisher': {
    trustLevel: 'verified-publisher',
    label: 'Verified Publisher',
    shortLabel: 'Verified',
    tone: 'ok',
    description: 'Published and signed by a verified Toolbox publisher.',
  },
  'signed-publisher': {
    trustLevel: 'signed-publisher',
    label: 'Signed Publisher',
    shortLabel: 'Signed',
    tone: 'neutral',
    description: 'Cryptographically signed by a registered publisher.',
  },
  'local-developer': {
    trustLevel: 'local-developer',
    label: 'Local Developer',
    shortLabel: 'Local Dev',
    tone: 'neutral',
    description: 'Built and installed directly from your Developer Studio.',
  },
  'self-declared': {
    trustLevel: 'self-declared',
    label: 'Self-Declared',
    shortLabel: 'Self-Declared',
    tone: 'warn',
    description: 'Package integrity verified via SHA-256 only; publisher identity is not cryptographically verified.',
  },
};

export function getTrustLevelDisplay(trustLevel: AppTrustLevel): TrustLevelDisplay {
  return TRUST_LEVEL_DISPLAY[trustLevel] ?? TRUST_LEVEL_DISPLAY['self-declared'];
}

export interface PolicyEntitlementCheck {
  canStudioLocal?: boolean;
  canPublish?: boolean;
  isAdmin?: boolean;
  accountId?: string | null;
  developerId?: string | null;
  developerVerified?: boolean;
}

export interface InstallPolicyInput {
  incoming: AppManifest;
  existing?: InstalledAppRecord;
  installSource: AppInstallSource;
  entitlements?: PolicyEntitlementCheck;
  allowStoreReplacement?: boolean;
  verifiedSignature?: TrustResolutionOptions['verifiedSignature'];
  /** Authorized successor publisher ID from a verified ownership transfer (Batch 2B/2C) */
  authorizedSuccessorPublisherId?: string;
}

export interface UpdatePolicyInput {
  existing: InstalledAppRecord;
  incoming: AppManifest;
  installSource: AppInstallSource;
  entitlements?: PolicyEntitlementCheck;
  allowStoreReplacement?: boolean;
  verifiedSignature?: TrustResolutionOptions['verifiedSignature'];
  authorizedSuccessorPublisherId?: string;
}

export function evaluatePrivateAccessPolicy(
  record: InstalledAppRecord,
  entitlements?: PolicyEntitlementCheck,
): void {
  if (getEffectiveCategory(record) !== 'private') return;
  if (record.provenance?.privateAuthLease?.revoked) {
    throw new AppPolicyError(
      'PRIVATE_ACCESS_DENIED',
      `Access to private application "${record.manifest.name}" has been revoked.`,
      { appId: record.manifest.id, existingCategory: 'private' },
    );
  }
  const ownerAccountId = record.provenance?.ownerAccountId;
  if (!ownerAccountId) return;
  if (entitlements?.isAdmin) return;
  if (!entitlements?.accountId || entitlements.accountId !== ownerAccountId) {
    throw new AppPolicyError(
      'PRIVATE_ACCESS_DENIED',
      `Access denied: "${record.manifest.name}" is a private application owned by another account.`,
      {
        appId: record.manifest.id,
        existingCategory: 'private',
      },
    );
  }
}

/**
 * Cryptographic private-app launch enforcement:
 * - For `private-distribution` apps carrying a signed server lease (or when pinned platform keys
 *   are configured), cryptographically verifies the Ed25519 `toolbox.private-lease.v1` signature,
 *   account binding, app binding, revocation flag, and 24-hour TTL ceiling.
 * - Locally edited IndexedDB fields (`expiresAt`, `accountId`, `aclVersion`) fail signature checks.
 */
export async function evaluatePrivateLaunchLeaseAsync(
  record: InstalledAppRecord,
  entitlements: PolicyEntitlementCheck,
  opts: {
    pinnedPlatformKeys: PinnedPublicKey[];
    now?: number;
  },
): Promise<void> {
  evaluatePrivateAccessPolicy(record, entitlements);
  if (getEffectiveCategory(record) !== 'private') return;

  const isDistributedPrivate = record.provenance?.installSource === 'private-distribution';
  const lease = record.provenance?.privateAuthLease;
  if (!isDistributedPrivate && !lease) return;

  // Fail closed: private-distribution apps ALWAYS require a verified signed lease
  // against pinned platform public keys (even if a local attacker deletes the lease
  // from IndexedDB or platform keys are unconfigured).
  if (!entitlements.accountId) {
    throw new AppPolicyError(
      'PRIVATE_ACCESS_DENIED',
      `Sign in to launch private application "${record.manifest.name}".`,
      { appId: record.manifest.id, existingCategory: 'private' },
    );
  }
  if (!lease) {
    throw new AppPolicyError(
      'PRIVATE_LEASE_INVALID',
      `Private application "${record.manifest.name}" requires an active signed authorization lease. Reconnect online to authorize.`,
      { appId: record.manifest.id, existingCategory: 'private' },
    );
  }
  if (opts.pinnedPlatformKeys.length === 0) {
    throw new AppPolicyError(
      'PRIVATE_LEASE_INVALID',
      `Private application "${record.manifest.name}" cannot verify its offline authorization lease because no trusted platform verification keys are pinned.`,
      { appId: record.manifest.id, existingCategory: 'private' },
    );
  }

  const verification = await verifyPrivateAuthLease({
    lease,
    expectedAccountId: entitlements.accountId,
    expectedAppId: record.manifest.id,
    pinnedPlatformKeys: opts.pinnedPlatformKeys,
    now: opts.now,
  });

  if (!verification.ok) {
    const code: AppPolicyErrorCode =
      verification.status === 'expired'
        ? 'PRIVATE_LEASE_EXPIRED'
        : verification.status === 'revoked' || verification.status === 'scope-mismatch'
          ? 'PRIVATE_ACCESS_DENIED'
          : 'PRIVATE_LEASE_INVALID';
    throw new AppPolicyError(
      code,
      verification.error || `Private authorization lease verification failed for "${record.manifest.name}".`,
      { appId: record.manifest.id, existingCategory: 'private' },
    );
  }
}

function assertPublisherContinuity(
  existing: InstalledAppRecord,
  incoming: AppManifest,
  installSource: AppInstallSource,
  opts: {
    entitlements?: PolicyEntitlementCheck;
    verifiedSignature?: TrustResolutionOptions['verifiedSignature'];
    authorizedSuccessorPublisherId?: string;
  } = {},
): void {
  const existingPub = existing.provenance?.publisherId || existing.manifest.developer.id;
  const incomingPub = incoming.developer.id;
  const pubMatches =
    existingPub === incomingPub ||
    Boolean(opts.authorizedSuccessorPublisherId && opts.authorizedSuccessorPublisherId === incomingPub);

  if (!pubMatches) {
    throw new AppPolicyError(
      'OWNERSHIP_MISMATCH',
      `Cannot replace "${existing.manifest.name}" (${existing.manifest.id}): publisher "${incomingPub}" does not match installed owner "${existingPub}".`,
      {
        appId: existing.manifest.id,
        existingPublisherId: existingPub,
        incomingPublisherId: incomingPub,
        existingCategory: getEffectiveCategory(existing),
        installSource,
      },
    );
  }

  // Matching a self-declared publisher ID string in an untrusted package alone does NOT prove
  // ownership over a platform, verified-publisher, or signed-publisher installation.
  const existingTrust = existing.provenance?.trustLevel;
  const requiresVerifiedOwnership =
    existingTrust === 'platform' ||
    existingTrust === 'verified-publisher' ||
    existingTrust === 'signed-publisher';
  const isTrustedStoreChannel =
    installSource === 'store-builtin' ||
    (installSource === 'store-remote' &&
      (Boolean(opts.verifiedSignature) || Boolean(incoming.developer.verified)));

  if (requiresVerifiedOwnership && !isTrustedStoreChannel) {
    const hasVerifiedSig = Boolean(
      opts.verifiedSignature && opts.verifiedSignature.publisherId === incomingPub,
    );
    const hasVerifiedDevIdentity = Boolean(
      opts.entitlements?.developerId &&
        opts.entitlements.developerId === incomingPub &&
        (existingTrust !== 'platform' || opts.entitlements.developerVerified || opts.entitlements.isAdmin),
    );
    if (!hasVerifiedSig && !hasVerifiedDevIdentity) {
      throw new AppPolicyError(
        'UNVERIFIED_PUBLISHER_OWNERSHIP',
        `Cannot replace "${existing.manifest.name}" (${existing.manifest.id}): matching publisher id "${incomingPub}" requires a verified publisher identity or valid cryptographic signature.`,
        {
          appId: existing.manifest.id,
          existingPublisherId: existingPub,
          incomingPublisherId: incomingPub,
          existingCategory: getEffectiveCategory(existing),
          installSource,
        },
      );
    }
  }
}

function assertSideloadOverStoreRule(
  existing: InstalledAppRecord,
  incoming: AppManifest,
  installSource: AppInstallSource,
  allowStoreReplacement?: boolean,
  opts: {
    entitlements?: PolicyEntitlementCheck;
    verifiedSignature?: TrustResolutionOptions['verifiedSignature'];
    authorizedSuccessorPublisherId?: string;
  } = {},
): void {
  const existingCategory = getEffectiveCategory(existing);
  const isSideloadSource =
    installSource === 'package-file' || installSource === 'developer-studio';
  if (existingCategory !== 'store' || !isSideloadSource) return;

  // Ownership mismatch & verified publisher identity are checked first
  // (cannot be bypassed by allowStoreReplacement)
  assertPublisherContinuity(existing, incoming, installSource, opts);

  if (!allowStoreReplacement) {
    throw new AppPolicyError(
      'SIDELOAD_OVER_STORE_BLOCKED',
      `"${existing.manifest.name}" is installed from the Toolbox Store. Confirm replacement to overwrite it with a local package from publisher "${incoming.developer.id}".`,
      {
        appId: existing.manifest.id,
        existingPublisherId: existing.manifest.developer.id,
        incomingPublisherId: incoming.developer.id,
        existingCategory,
        installSource,
      },
    );
  }
}

export function evaluateInstallPolicy(input: InstallPolicyInput): void {
  const { incoming, existing, installSource, entitlements, allowStoreReplacement } = input;

  if (existing?.manifest.class === 'system' || (incoming.class === 'system' && installSource !== 'system-builtin')) {
    throw new AppPolicyError(
      'SYSTEM_PROTECTED',
      `Built-in System Application "${incoming.id}" cannot be installed or overwritten.`,
      { appId: incoming.id, installSource },
    );
  }

  if (isReservedSystemNamespace(incoming.id) && installSource !== 'system-builtin') {
    throw new AppPolicyError(
      'NAMESPACE_RESERVED',
      `App id prefix "com.toolbox." is reserved for built-in System applications.`,
      { appId: incoming.id, installSource },
    );
  }

  if (installSource === 'developer-studio' && entitlements && entitlements.canStudioLocal === false) {
    throw new AppPolicyError(
      'ENTITLEMENT_REQUIRED',
      'Installing apps directly from Developer Studio requires an authorized developer account.',
      { appId: incoming.id, installSource },
    );
  }

  if (installSource === 'private-distribution' && entitlements && !entitlements.accountId) {
    throw new AppPolicyError(
      'PRIVATE_ACCESS_DENIED',
      'Sign in to an authorized account to install private distributed applications.',
      { appId: incoming.id, installSource },
    );
  }

  if (existing) {
    const continuityOpts = {
      entitlements,
      verifiedSignature: input.verifiedSignature,
      authorizedSuccessorPublisherId: input.authorizedSuccessorPublisherId,
    };
    assertPublisherContinuity(existing, incoming, installSource, continuityOpts);
    assertSideloadOverStoreRule(
      existing,
      incoming,
      installSource,
      allowStoreReplacement,
      continuityOpts,
    );
  }
}

export function evaluateUpdatePolicy(input: UpdatePolicyInput): void {
  const { existing, incoming, installSource, entitlements, allowStoreReplacement } = input;

  if (existing.manifest.class === 'system' || incoming.class === 'system') {
    throw new AppPolicyError(
      'SYSTEM_PROTECTED',
      `Built-in System Application "${existing.manifest.id}" cannot be modified via package updates.`,
      { appId: existing.manifest.id, existingCategory: 'system', installSource },
    );
  }

  const continuityOpts = {
    entitlements,
    verifiedSignature: input.verifiedSignature,
    authorizedSuccessorPublisherId: input.authorizedSuccessorPublisherId,
  };
  assertPublisherContinuity(existing, incoming, installSource, continuityOpts);
  assertSideloadOverStoreRule(
    existing,
    incoming,
    installSource,
    allowStoreReplacement,
    continuityOpts,
  );
}
