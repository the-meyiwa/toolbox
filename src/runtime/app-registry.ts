import { createStore, type Store } from '@kernel/store';
import {
  AppPolicyError,
  buildAppProvenance,
  evaluateInstallPolicy,
  evaluateUpdatePolicy,
  getEffectiveCategory,
  sanitizePersistedProvenance,
  type AppPolicyErrorCode,
  type PolicyEntitlementCheck,
  type TrustResolutionOptions,
} from './app-policy';
import {
  compareSemver,
  isSdkCompatible,
  ManifestValidationError,
  PLATFORM_SDK_VERSION,
  validateAppManifest,
  validateAppSource,
  type AppEcosystemCategory,
  type AppInstallSource,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from './manifest';
import { REMOVED_HARDCODED_GAME_APP_IDS } from '@apps/store-tools/legacy-tool-catalog';
import { isBuiltinStoreAppId } from './store-catalog';

import type { PinnedPublicKey, SignedPrivateAuthLease } from './app-signing';

export interface AppInstallOptions {
  installSource?: AppInstallSource;
  ownerAccountId?: string | null;
  packageHash?: string;
  allowStoreReplacement?: boolean;
  force?: boolean;
  verifiedSignature?: TrustResolutionOptions['verifiedSignature'];
  entitlements?: PolicyEntitlementCheck;
  authorizedSuccessorPublisherId?: string;
  privateAuthLease?: SignedPrivateAuthLease;
}

export interface DependentCompatibilityIssue {
  appId: string;
  appName: string;
  version: string;
  requiredVersion: string;
  targetVersion: string;
  transitive?: boolean;
  viaAppId?: string;
}

export interface PermissionDelta {
  added: AppPermission[];
  removed: AppPermission[];
  unchanged: AppPermission[];
}

export interface UpdateImpactAssessment {
  appId: string;
  appName: string;
  currentVersion: string;
  targetVersion: string;
  direction: 'upgrade' | 'downgrade' | 'reinstall';
  sdkCompatible: boolean;
  requiredSdkVersion: string;
  currentSdkVersion: string;
  outgoingDependencies: DependencyCheckResult;
  brokenDependents: DependentCompatibilityIssue[];
  permissionDelta: PermissionDelta;
  policyIssues: Array<{ code: AppPolicyErrorCode; message: string }>;
  canApplyWithoutForce: boolean;
  canApplyWithForce: boolean;
}

export class DependentCompatibilityError extends Error {
  readonly appId: string;
  readonly targetVersion: string;
  readonly brokenDependents: DependentCompatibilityIssue[];

  constructor(
    appId: string,
    targetVersion: string,
    brokenDependents: DependentCompatibilityIssue[],
  ) {
    const list = brokenDependents
      .map((d) => `${d.appName} (${d.appId} requires ${d.requiredVersion})`)
      .join(', ');
    super(
      `Changing "${appId}" to v${targetVersion} would break ${brokenDependents.length} dependent ${brokenDependents.length === 1 ? 'application' : 'applications'}: ${list}.`,
    );
    this.name = 'DependentCompatibilityError';
    this.appId = appId;
    this.targetVersion = targetVersion;
    this.brokenDependents = brokenDependents;
  }
}

export interface AppUpdateInfo {
  appId: string;
  appName: string;
  installedVersion: string;
  availableVersion: string;
  changelogSummary?: string;
  sdkCompatible: boolean;
  requiredSdkVersion: string;
  addedPermissions: AppPermission[];
  removedPermissions: AppPermission[];
  brokenDependents: DependentCompatibilityIssue[];
  impact: UpdateImpactAssessment;
}

export interface DependencyIssue {
  appId: string;
  requiredVersion: string;
  installedVersion?: string;
  reason: 'missing' | 'disabled' | 'incompatible';
}

export interface DependencyCheckResult {
  satisfied: boolean;
  issues: DependencyIssue[];
}

const SEMVER_PARTS_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemverParts(v: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
} | null {
  const m = SEMVER_PARTS_RE.exec(v.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4],
  };
}

function sameCoreTuple(
  a: { major: number; minor: number; patch: number },
  b: { major: number; minor: number; patch: number },
): boolean {
  return a.major === b.major && a.minor === b.minor && a.patch === b.patch;
}

function satisfiesSingleComparator(
  installedVersion: string,
  inst: { major: number; minor: number; patch: number; prerelease?: string },
  rawComp: string,
): boolean {
  const c = rawComp.trim();
  if (!c) return false;
  if (c === '*' || c === 'latest') {
    return !inst.prerelease;
  }

  let op = '=';
  let verStr = c;
  if (c.startsWith('>=')) {
    op = '>=';
    verStr = c.slice(2).trim();
  } else if (c.startsWith('<=')) {
    op = '<=';
    verStr = c.slice(2).trim();
  } else if (c.startsWith('>')) {
    op = '>';
    verStr = c.slice(1).trim();
  } else if (c.startsWith('<')) {
    op = '<';
    verStr = c.slice(1).trim();
  } else if (c.startsWith('^')) {
    op = '^';
    verStr = c.slice(1).trim();
  } else if (c.startsWith('~')) {
    op = '~';
    verStr = c.slice(1).trim();
  } else if (c.startsWith('=')) {
    op = '=';
    verStr = c.slice(1).trim();
  }

  const req = parseSemverParts(verStr);
  if (!req) return false;

  // SemVer prerelease isolation: prerelease candidates only match comparators
  // that explicitly carry a prerelease tag on the exact same major.minor.patch tuple.
  if (inst.prerelease && (!req.prerelease || !sameCoreTuple(inst, req))) {
    return false;
  }

  const cmp = compareSemver(installedVersion, verStr);
  switch (op) {
    case '=':
      return cmp === 0;
    case '>=':
      return cmp >= 0;
    case '<=':
      return cmp <= 0;
    case '>':
      return cmp > 0;
    case '<':
      return cmp < 0;
    case '~': {
      if (cmp < 0) return false;
      return inst.major === req.major && inst.minor === req.minor;
    }
    case '^': {
      if (cmp < 0) return false;
      if (req.major > 0) return inst.major === req.major;
      if (req.minor > 0) return inst.major === 0 && inst.minor === req.minor;
      return inst.major === 0 && inst.minor === 0 && inst.patch === req.patch;
    }
    default:
      return false;
  }
}

export function satisfiesVersionConstraint(installedVersion: string, constraint: string): boolean {
  const trimmed = constraint.trim();
  if (!trimmed) return false;
  const inst = parseSemverParts(installedVersion);
  if (!inst) return false;
  if (trimmed === '*' || trimmed === 'latest') {
    return !inst.prerelease;
  }
  const comparators = trimmed.split(/\s+/).filter(Boolean);
  if (comparators.length === 0) return false;
  try {
    return comparators.every((comp) => satisfiesSingleComparator(installedVersion, inst, comp));
  } catch {
    return false;
  }
}

const DB_NAME = 'toolbox_apps_v2';
const STORE_NAME = 'installed_apps';
const DB_VERSION = 1;
const MAX_VERSION_HISTORY = 10;

interface StoredPackageEntry {
  id: string;
  record: InstalledAppRecord;
}

class AppRegistryDriver {
  private readonly memory = new Map<string, InstalledAppRecord>();
  private dbPromise: Promise<IDBDatabase> | null = null;
  private useMemory = false;

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.useMemory || typeof indexedDB === 'undefined') {
      this.useMemory = true;
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Apps DB failed'));
        } catch (err) {
          reject(err);
        }
      }).catch(() => {
        this.useMemory = true;
        this.dbPromise = null;
        throw new Error('fallback');
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  async listAll(): Promise<InstalledAppRecord[]> {
    const db = await this.openDb();
    if (!db) return [...this.memory.values()];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredPackageEntry[] | undefined) || [];
        resolve(rows.map((r) => r.record));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async put(record: InstalledAppRecord): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.memory.set(record.manifest.id, record);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      tx.objectStore(STORE_NAME).put({ id: record.manifest.id, record });
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.memory.delete(id);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      tx.objectStore(STORE_NAME).delete(id);
    });
  }
}

export class AppRegistry {
  readonly store: Store<Record<string, InstalledAppRecord>>;
  private readonly driver = new AppRegistryDriver();

  constructor() {
    this.store = createStore<Record<string, InstalledAppRecord>>({});
  }

  async boot(systemManifests: AppManifest[]): Promise<void> {
    const now = Date.now();
    const map: Record<string, InstalledAppRecord> = {};

    for (const manifest of systemManifests) {
      map[manifest.id] = {
        manifest,
        installedAt: 1,
        updatedAt: 1,
        enabled: true,
        versionHistory: [],
        provenance: buildAppProvenance(manifest, 'system-builtin'),
      };
    }

    const saved = await this.driver.listAll();
    for (const rec of saved) {
      try {
        const rawId =
          rec.manifest && typeof rec.manifest === 'object'
            ? String((rec.manifest as { id?: unknown }).id || '')
            : '';
        if (REMOVED_HARDCODED_GAME_APP_IDS.has(rawId)) {
          await this.driver.delete(rawId).catch(() => {});
          continue;
        }
        const builtinStore = isBuiltinStoreAppId(rawId);
        const validated = validateAppManifest(rec.manifest, {
          allowSystem: false,
          allowVerified: builtinStore,
        });
        if (validated.id in map && map[validated.id]!.manifest.class === 'system') continue;
        map[validated.id] = {
          manifest: validated,
          source: rec.source ? validateAppSource(rec.source) : undefined,
          installedAt: rec.installedAt || now,
          updatedAt: rec.updatedAt || now,
          enabled: rec.enabled !== false,
          versionHistory: Array.isArray(rec.versionHistory) ? rec.versionHistory : [],
          provenance: sanitizePersistedProvenance(validated, rec.provenance, {
            isBuiltinStore: builtinStore,
            defaultSource: validated.class === 'store' ? 'store-remote' : 'package-file',
          }),
        };
      } catch {
        /* ignore corrupted persisted package entry */
      }
    }

    this.store.setState(map);
  }

  list(opts: { includeDisabled?: boolean; category?: AppEcosystemCategory } = {}): InstalledAppRecord[] {
    const all = Object.values(this.store.getState());
    const filtered = all.filter((r) => {
      if (!opts.includeDisabled && !r.enabled) return false;
      if (opts.category && getEffectiveCategory(r) !== opts.category) return false;
      return true;
    });
    return filtered.sort((a, b) => {
      if (a.manifest.class === 'system' && b.manifest.class !== 'system') return -1;
      if (a.manifest.class !== 'system' && b.manifest.class === 'system') return 1;
      return a.manifest.name.localeCompare(b.manifest.name);
    });
  }

  get(appId: string): InstalledAppRecord | undefined {
    return this.store.getState()[appId];
  }

  getInstalledPackagesByteSize(): number {
    const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
    let total = 0;
    for (const rec of Object.values(this.store.getState())) {
      if (rec.manifest.class === 'system') continue;
      try {
        const serialized = JSON.stringify(rec);
        total += encoder ? encoder.encode(serialized).byteLength : serialized.length;
      } catch {
        /* ignore unserializable entries */
      }
    }
    return total;
  }

  checkDependencies(manifest: AppManifest): DependencyCheckResult {
    const deps = manifest.dependencies;
    if (!deps || Object.keys(deps).length === 0) {
      return { satisfied: true, issues: [] };
    }
    const issues: DependencyIssue[] = [];
    const state = this.store.getState();
    for (const [depId, requiredVersion] of Object.entries(deps)) {
      if (depId === manifest.id) continue;
      const depRec = state[depId];
      if (!depRec) {
        issues.push({ appId: depId, requiredVersion, reason: 'missing' });
      } else if (!depRec.enabled) {
        issues.push({
          appId: depId,
          requiredVersion,
          installedVersion: depRec.manifest.version,
          reason: 'disabled',
        });
      } else if (!satisfiesVersionConstraint(depRec.manifest.version, requiredVersion)) {
        issues.push({
          appId: depId,
          requiredVersion,
          installedVersion: depRec.manifest.version,
          reason: 'incompatible',
        });
      }
    }
    return { satisfied: issues.length === 0, issues };
  }

  getDependents(appId: string): InstalledAppRecord[] {
    return Object.values(this.store.getState()).filter(
      (rec) => rec.manifest.id !== appId && Boolean(rec.manifest.dependencies?.[appId]),
    );
  }

  /**
   * Pure pre-mutation check: determines which installed direct AND transitive dependent
   * applications would be broken if `appId` transitions to `targetVersion`.
   */
  checkDependentCompatibility(
    appId: string,
    targetVersion: string,
  ): DependentCompatibilityIssue[] {
    const directDependents = this.getDependents(appId);
    const broken: DependentCompatibilityIssue[] = [];
    const seen = new Set<string>([appId]);
    const queue: string[] = [];

    for (const dep of directDependents) {
      const requiredVersion = dep.manifest.dependencies?.[appId];
      if (!requiredVersion) continue;
      if (!satisfiesVersionConstraint(targetVersion, requiredVersion)) {
        seen.add(dep.manifest.id);
        queue.push(dep.manifest.id);
        broken.push({
          appId: dep.manifest.id,
          appName: dep.manifest.name,
          version: dep.manifest.version,
          requiredVersion,
          targetVersion,
          transitive: false,
        });
      }
    }

    // BFS over downstream dependents of broken direct dependents (cycle-safe)
    while (queue.length > 0) {
      const brokenParentId = queue.shift()!;
      const downstream = this.getDependents(brokenParentId);
      for (const child of downstream) {
        if (seen.has(child.manifest.id)) continue;
        seen.add(child.manifest.id);
        queue.push(child.manifest.id);
        broken.push({
          appId: child.manifest.id,
          appName: child.manifest.name,
          version: child.manifest.version,
          requiredVersion: child.manifest.dependencies?.[brokenParentId] || '*',
          targetVersion,
          transitive: true,
          viaAppId: brokenParentId,
        });
      }
    }

    return broken;
  }

  /**
   * Pure pre-mutation update impact assessment. Evaluates permissions, SDK compatibility,
   * outgoing dependencies, incoming dependent compatibility, and policy rules without
   * mutating registry state, storage, or running instances.
   */
  assessUpdateImpact(
    appId: string,
    rawManifest: unknown,
    opts: AppInstallOptions = {},
  ): UpdateImpactAssessment {
    const existing = this.store.getState()[appId];
    if (!existing) {
      throw new ManifestValidationError(`Application "${appId}" is not installed.`);
    }

    const builtinStore = isBuiltinStoreAppId(appId);
    const installSource: AppInstallSource =
      opts.installSource ??
      existing.provenance?.installSource ??
      (builtinStore ? 'store-builtin' : 'package-file');
    const allowVerified =
      builtinStore ||
      installSource === 'store-remote' ||
      Boolean(opts.verifiedSignature?.publisherVerified);

    const manifest = validateAppManifest(rawManifest, {
      allowSystem: false,
      allowVerified,
      skipSdkCompatibilityCheck: true,
    });
    if (manifest.id !== appId) {
      throw new ManifestValidationError(
        `Update manifest id "${manifest.id}" must match "${appId}".`,
      );
    }

    const cmp = compareSemver(manifest.version, existing.manifest.version);
    const direction: UpdateImpactAssessment['direction'] =
      cmp > 0 ? 'upgrade' : cmp < 0 ? 'downgrade' : 'reinstall';
    const sdkCompatible = isSdkCompatible(manifest.runtime.minSdkVersion, PLATFORM_SDK_VERSION);
    const outgoingDependencies = this.checkDependencies(manifest);
    const brokenDependents = this.checkDependentCompatibility(appId, manifest.version);

    const oldPerms = new Set(existing.manifest.permissions);
    const newPerms = new Set(manifest.permissions);
    const added = manifest.permissions.filter((p) => !oldPerms.has(p));
    const removed = existing.manifest.permissions.filter((p) => !newPerms.has(p));
    const unchanged = manifest.permissions.filter((p) => oldPerms.has(p));

    const policyIssues: Array<{ code: AppPolicyErrorCode; message: string }> = [];
    try {
      evaluateUpdatePolicy({
        existing,
        incoming: manifest,
        installSource,
        entitlements: opts.entitlements,
        allowStoreReplacement: opts.allowStoreReplacement,
        verifiedSignature: opts.verifiedSignature,
        authorizedSuccessorPublisherId: opts.authorizedSuccessorPublisherId,
      });
    } catch (err) {
      if (err instanceof AppPolicyError) {
        policyIssues.push({ code: err.code, message: err.message });
      } else {
        throw err;
      }
    }

    const hasHardPolicyBlocker = policyIssues.some(
      (issue) => issue.code !== 'SIDELOAD_OVER_STORE_BLOCKED',
    );
    const canApplyWithoutForce =
      sdkCompatible &&
      outgoingDependencies.satisfied &&
      brokenDependents.length === 0 &&
      policyIssues.length === 0;
    const canApplyWithForce =
      sdkCompatible &&
      outgoingDependencies.satisfied &&
      !hasHardPolicyBlocker &&
      (policyIssues.length === 0 || Boolean(opts.allowStoreReplacement));

    return {
      appId,
      appName: manifest.name,
      currentVersion: existing.manifest.version,
      targetVersion: manifest.version,
      direction,
      sdkCompatible,
      requiredSdkVersion: manifest.runtime.minSdkVersion,
      currentSdkVersion: PLATFORM_SDK_VERSION,
      outgoingDependencies,
      brokenDependents,
      permissionDelta: { added, removed, unchanged },
      policyIssues,
      canApplyWithoutForce,
      canApplyWithForce,
    };
  }

  /**
   * Pure pre-mutation rollback impact assessment for a recorded versionHistory snapshot.
   */
  assessRollbackImpact(
    appId: string,
    versionOrSnapshotId: string,
    opts: AppInstallOptions = {},
  ): UpdateImpactAssessment {
    const existing = this.store.getState()[appId];
    if (!existing || existing.manifest.class === 'system') {
      throw new ManifestValidationError(`Cannot roll back "${appId}".`);
    }
    const target =
      existing.versionHistory.find((v) => v.snapshotId === versionOrSnapshotId) ||
      existing.versionHistory.find((v) => v.version === versionOrSnapshotId);
    if (!target || !target.source) {
      throw new ManifestValidationError(
        `Version "${versionOrSnapshotId}" is not available for rollback.`,
      );
    }
    return this.assessUpdateImpact(appId, target.manifest, {
      ...opts,
      installSource: existing.provenance?.installSource,
      ownerAccountId: existing.provenance?.ownerAccountId,
    });
  }

  getAvailableUpdates(
    listings: Array<{
      appId: string;
      manifest: AppManifest;
      changelog?: Array<{ version: string; summary: string }>;
    }>,
  ): AppUpdateInfo[] {
    const state = this.store.getState();
    const updates: AppUpdateInfo[] = [];
    for (const listing of listings) {
      const installed = state[listing.appId];
      if (!installed || installed.manifest.class === 'system') continue;
      try {
        if (compareSemver(listing.manifest.version, installed.manifest.version) > 0) {
          const impact = this.assessUpdateImpact(listing.appId, listing.manifest, {
            installSource: isBuiltinStoreAppId(listing.appId) ? 'store-builtin' : 'store-remote',
          });
          updates.push({
            appId: listing.appId,
            appName: listing.manifest.name,
            installedVersion: installed.manifest.version,
            availableVersion: listing.manifest.version,
            changelogSummary: listing.changelog?.[0]?.summary,
            sdkCompatible: impact.sdkCompatible,
            requiredSdkVersion: impact.requiredSdkVersion,
            addedPermissions: impact.permissionDelta.added,
            removedPermissions: impact.permissionDelta.removed,
            brokenDependents: impact.brokenDependents,
            impact,
          });
        }
      } catch {
        /* ignore non-semver or invalid catalog entries */
      }
    }
    return updates.sort((a, b) => a.appName.localeCompare(b.appName));
  }

  async install(
    rawManifest: unknown,
    rawSource: unknown,
    opts: AppInstallOptions = {},
  ): Promise<InstalledAppRecord> {
    const rawId =
      rawManifest && typeof rawManifest === 'object'
        ? String((rawManifest as { id?: unknown }).id || '')
        : '';
    const builtinStore = isBuiltinStoreAppId(rawId);
    const allowVerified =
      builtinStore ||
      opts.installSource === 'store-remote' ||
      Boolean(opts.verifiedSignature?.publisherVerified);
    const manifest = validateAppManifest(rawManifest, {
      allowSystem: false,
      allowVerified,
    });
    const source = validateAppSource(rawSource);
    const installSource: AppInstallSource =
      opts.installSource ??
      (builtinStore
        ? 'store-builtin'
        : manifest.class === 'store'
          ? 'store-remote'
          : 'package-file');

    const existing = this.store.getState()[manifest.id];
    evaluateInstallPolicy({
      incoming: manifest,
      existing,
      installSource,
      entitlements: opts.entitlements,
      allowStoreReplacement: opts.allowStoreReplacement,
      verifiedSignature: opts.verifiedSignature,
      authorizedSuccessorPublisherId: opts.authorizedSuccessorPublisherId,
    });

    const depCheck = this.checkDependencies(manifest);
    if (!depCheck.satisfied) {
      const summary = depCheck.issues
        .map((i) => `${i.appId} (${i.requiredVersion}: ${i.reason})`)
        .join(', ');
      throw new ManifestValidationError(
        `Unmet application dependencies for "${manifest.name}": ${summary}.`,
      );
    }

    if (existing) {
      return this.update(manifest.id, manifest, source, { ...opts, installSource });
    }

    const now = Date.now();
    const record: InstalledAppRecord = {
      manifest,
      source,
      installedAt: now,
      updatedAt: now,
      enabled: true,
      versionHistory: [],
      provenance: buildAppProvenance(manifest, installSource, {
        isBuiltinStore: builtinStore,
        ownerAccountId: opts.ownerAccountId ?? opts.entitlements?.accountId,
        packageHash: opts.packageHash,
        verifiedSignature: opts.verifiedSignature,
        privateAuthLease: opts.privateAuthLease,
      }),
    };
    await this.driver.put(record);
    this.store.setState((prev) => ({ ...prev, [manifest.id]: record }));
    return record;
  }

  async update(
    appId: string,
    rawManifest: unknown,
    rawSource: unknown,
    opts: AppInstallOptions = {},
  ): Promise<InstalledAppRecord> {
    const existing = this.store.getState()[appId];
    if (!existing) {
      throw new ManifestValidationError(`Application "${appId}" is not installed.`);
    }

    const builtinStore = isBuiltinStoreAppId(appId);
    const installSource: AppInstallSource =
      opts.installSource ??
      existing.provenance?.installSource ??
      (builtinStore ? 'store-builtin' : 'package-file');
    const allowVerified =
      builtinStore ||
      installSource === 'store-remote' ||
      Boolean(opts.verifiedSignature?.publisherVerified);

    const manifest = validateAppManifest(rawManifest, {
      allowSystem: false,
      allowVerified,
    });
    if (manifest.id !== appId) {
      throw new ManifestValidationError(`Update manifest id "${manifest.id}" must match "${appId}".`);
    }

    evaluateUpdatePolicy({
      existing,
      incoming: manifest,
      installSource,
      entitlements: opts.entitlements,
      allowStoreReplacement: opts.allowStoreReplacement,
      verifiedSignature: opts.verifiedSignature,
      authorizedSuccessorPublisherId: opts.authorizedSuccessorPublisherId,
    });

    const source = validateAppSource(rawSource);
    const depCheck = this.checkDependencies(manifest);
    if (!depCheck.satisfied) {
      const summary = depCheck.issues
        .map((i) => `${i.appId} (${i.requiredVersion}: ${i.reason})`)
        .join(', ');
      throw new ManifestValidationError(
        `Unmet application dependencies for "${manifest.name}": ${summary}.`,
      );
    }

    // Rule #4: Pre-mutation incoming dependent compatibility check (blocks by default, allows force: true)
    const brokenDependents = this.checkDependentCompatibility(appId, manifest.version);
    if (brokenDependents.length > 0 && !opts.force) {
      throw new DependentCompatibilityError(appId, manifest.version, brokenDependents);
    }
    const now = Date.now();

    const history = [
      {
        snapshotId: `${existing.manifest.version}-${existing.updatedAt}-${Math.random().toString(36).slice(2, 6)}`,
        version: existing.manifest.version,
        updatedAt: existing.updatedAt,
        manifest: existing.manifest,
        source: existing.source,
      },
      ...existing.versionHistory,
    ].slice(0, MAX_VERSION_HISTORY);

    const updated: InstalledAppRecord = {
      manifest,
      source,
      installedAt: existing.installedAt,
      updatedAt: now,
      enabled: existing.enabled,
      versionHistory: history,
      provenance: buildAppProvenance(manifest, installSource, {
        isBuiltinStore: builtinStore && installSource === 'store-builtin',
        ownerAccountId:
          opts.ownerAccountId ?? existing.provenance?.ownerAccountId ?? opts.entitlements?.accountId,
        packageHash: opts.packageHash,
        verifiedSignature: opts.verifiedSignature,
        privateAuthLease: opts.privateAuthLease ?? existing.provenance?.privateAuthLease,
      }),
    };
    await this.driver.put(updated);
    this.store.setState((prev) => ({ ...prev, [appId]: updated }));
    return updated;
  }

  async rollback(
    appId: string,
    versionOrSnapshotId: string,
    opts: { force?: boolean; entitlements?: PolicyEntitlementCheck } = {},
  ): Promise<InstalledAppRecord> {
    const existing = this.store.getState()[appId];
    if (!existing || existing.manifest.class === 'system') {
      throw new ManifestValidationError(`Cannot roll back "${appId}".`);
    }
    const target =
      existing.versionHistory.find((v) => v.snapshotId === versionOrSnapshotId) ||
      existing.versionHistory.find((v) => v.version === versionOrSnapshotId);
    if (!target || !target.source) {
      throw new ManifestValidationError(`Version "${versionOrSnapshotId}" is not available for rollback.`);
    }
    return this.update(appId, target.manifest, target.source, {
      installSource: existing.provenance?.installSource,
      ownerAccountId: existing.provenance?.ownerAccountId,
      force: opts.force,
      entitlements: opts.entitlements,
    });
  }

  async setEnabled(appId: string, enabled: boolean): Promise<InstalledAppRecord> {
    const existing = this.store.getState()[appId];
    if (!existing) throw new ManifestValidationError(`Application "${appId}" is not installed.`);
    if (existing.manifest.class === 'system' && !enabled) {
      throw new ManifestValidationError('System Applications cannot be disabled.');
    }
    const updated: InstalledAppRecord = { ...existing, enabled };
    if (existing.manifest.class !== 'system') {
      await this.driver.put(updated);
    }
    this.store.setState((prev) => ({ ...prev, [appId]: updated }));
    return updated;
  }

  async setPrivateAuthLease(
    appId: string,
    lease: SignedPrivateAuthLease,
  ): Promise<InstalledAppRecord | null> {
    const existing = this.store.getState()[appId];
    if (!existing || getEffectiveCategory(existing) !== 'private') return null;
    const baseProv =
      existing.provenance ??
      buildAppProvenance(existing.manifest, 'private-distribution', {
        ownerAccountId: lease.payload.accountId,
      });
    const updated: InstalledAppRecord = {
      ...existing,
      provenance: {
        ...baseProv,
        privateAuthLease: lease,
      },
    };
    await this.driver.put(updated);
    this.store.setState((prev) => ({ ...prev, [appId]: updated }));
    return updated;
  }

  async markPrivateAuthLeaseRevoked(appId: string): Promise<InstalledAppRecord | null> {
    const existing = this.store.getState()[appId];
    if (!existing || getEffectiveCategory(existing) !== 'private') return null;
    const existingLease = existing.provenance?.privateAuthLease;
    const nextLease: SignedPrivateAuthLease = existingLease
      ? { ...existingLease, revoked: true }
      : {
          payload: {
            schema: 'toolbox.private-lease.v1',
            scope: 'toolbox-private-lease',
            leaseId: 'revoked',
            accountId: existing.provenance?.ownerAccountId || '',
            appId,
            authorizedAt: 0,
            expiresAt: 0,
            aclVersion: 0,
          },
          keyFingerprint: '',
          signatureBase64: '',
          revoked: true,
        };
    return this.setPrivateAuthLease(appId, nextLease);
  }

  async uninstall(appId: string): Promise<void> {
    const existing = this.store.getState()[appId];
    if (!existing) return;
    if (existing.manifest.class === 'system') {
      throw new ManifestValidationError('Built-in System Applications cannot be uninstalled.');
    }
    await this.driver.delete(appId);
    this.store.setState((prev) => {
      const { [appId]: _removed, ...rest } = prev;
      return rest;
    });
  }
}
