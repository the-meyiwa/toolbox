import { REMOVED_HARDCODED_GAME_APP_IDS } from '@apps/store-tools/legacy-tool-catalog';
import { createStore, type Store } from '@kernel/store';
import { SDK_TEMPLATES } from '@sdk/templates';
import { AppPolicyError } from './app-policy';
import { createMadselkieStoreListings } from './store-catalog';
import {
  compareSemver,
  ManifestValidationError,
  PLATFORM_SDK_VERSION,
  validateAppManifest,
  validateAppSource,
  type AppManifest,
  type AppSourceBundle,
} from './manifest';
import type {
  PinnedPublicKey,
  SignedPrivateAuthLease,
  ToolboxAppSignatureRecord,
} from './app-signing';
import { MAX_PACKAGE_BYTES } from './packaging';

export class RemoteStoreError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = 'RemoteStoreError';
    this.code = code;
    this.status = status;
  }
}

export interface RemoteStoreConfig {
  baseUrl: string;
  fetcher?: typeof fetch;
  getAccessToken?: () => string | null;
  ensureAccessToken?: (force?: boolean) => Promise<string | null>;
}

export interface RemotePublisherProfile {
  handle: string;
  displayName: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string | null;
  website?: string | null;
  keys: PinnedPublicKey[];
}

export interface RemoteStoreVersionMeta {
  appId: string;
  version: string;
  visibility: 'public' | 'private';
  appStatus: 'active' | 'unpublished' | 'takedown';
  ownerPublisher: string;
  authorizedSuccessors: string[];
  manifest: AppManifest;
  minSdkVersion: string;
  packageSha256: string;
  manifestSha256: string;
  packageBytes: number;
  signature: ToolboxAppSignatureRecord;
  signingKey: PinnedPublicKey | null;
  publisher: RemotePublisherProfile | null;
  changelog: string;
  publishedAt: string;
  securityTakedown: boolean;
  yankedReason?: string | null;
  downloadUrl: string;
  privateAuthLease?: SignedPrivateAuthLease;
}

export type RemoteAccessCheckResult =
  | {
      ok: true;
      authorized: true;
      accountId: string;
      aclVersion: number;
      leaseExpiresAt: number;
      lease: SignedPrivateAuthLease;
    }
  | {
      ok: false;
      revoked: boolean;
      offline: boolean;
      status: number;
      code: string;
      error: string;
    };

export type MarketplacePricing =
  | { model: 'free' }
  | {
      model: 'paid';
      amountMinorUnits: number;
      currency: string;
      revenueShareBps: number;
    };

export interface DeveloperProfile {
  id: string;
  name: string;
  website?: string;
  verified: boolean;
}

export interface MarketplaceReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: number;
}

export interface MarketplaceReport {
  id: string;
  appId: string;
  reason: string;
  createdAt: number;
}

export interface MarketplaceChangelogEntry {
  version: string;
  date: string;
  summary: string;
}

export interface MarketplaceDeprecation {
  reason: string;
  replacementAppId?: string;
  deprecatedAt: number;
  deprecatedBy: string;
}

export interface MarketplaceListing {
  appId: string;
  manifest: AppManifest;
  source: AppSourceBundle;
  pricing: MarketplacePricing;
  changelog: MarketplaceChangelogEntry[];
  reviews: MarketplaceReview[];
  reports: MarketplaceReport[];
  downloads: number;
  publishedAt: number;
  updatedAt: number;
  deprecated?: MarketplaceDeprecation;
  /** True when synced from the Remote App Store API (metadata cached; package downloaded on install). */
  remote?: boolean;
  visibility?: 'public' | 'private';
  signatureKeyFingerprint?: string;
  packageSha256?: string;
  securityTakedown?: boolean;
  authorizedSuccessors?: string[];
  ownerPublisher?: string;
  publisherStatus?: 'active' | 'suspended';
}

interface MarketplaceState {
  listings: Record<string, MarketplaceListing>;
  offline: boolean;
  lastSyncedAt: number | null;
  etag: string | null;
}

const STORAGE_KEY = 'toolbox.v2.marketplace';

function seedFromTemplate(
  templateId: string,
  appId: string,
  name: string,
  shortName: string,
  summary: string,
): MarketplaceListing {
  const tpl = SDK_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) {
    throw new Error(`Missing SDK template "${templateId}" for marketplace seed.`);
  }
  const manifest = validateAppManifest(
    {
      schemaVersion: 1,
      id: appId,
      name,
      shortName,
      version: '1.0.0',
      description: tpl.description,
      class: 'community',
      category: tpl.category,
      developer: {
        id: 'toolbox-community',
        name: 'Toolbox Contributors',
        verified: true,
      },
      icon: { kind: 'svg', svg: tpl.svgIcon },
      runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
      window: {
        defaultWidth: 660,
        defaultHeight: 460,
        minWidth: 340,
        minHeight: 240,
        resizable: true,
        maximizable: true,
      },
      permissions: tpl.permissions,
      ...(templateId === 'json-inspector'
        ? {
            intents: {
              handles: [
                {
                  action: 'inspect-json',
                  description: 'Format and inspect JSON payloads.',
                  inputMimeTypes: ['application/json'],
                },
              ],
            },
          }
        : {}),
    },
    { allowSystem: false, allowVerified: true },
  );
  const source = validateAppSource(tpl.source);
  const now = 1700000000000;
  return {
    appId: manifest.id,
    manifest,
    source,
    pricing: { model: 'free' },
    changelog: [{ version: '1.0.0', date: '2026-01-01', summary }],
    reviews: [],
    reports: [],
    downloads: 0,
    publishedAt: now,
    updatedAt: now,
  };
}

function createInitialState(): MarketplaceState {
  const scratchpad = seedFromTemplate(
    'isolated-notes',
    'dev.toolbox.scratchpad',
    'Isolated Scratchpad',
    'Scratchpad',
    'Initial release backed by partitioned Toolbox.storage.',
  );
  const jsonFormatter = seedFromTemplate(
    'json-inspector',
    'dev.toolbox.json-formatter',
    'JSON Formatter & Validator',
    'JSON Tool',
    'Initial release with clipboard integration and inspect-json intent support.',
  );
  const vfsInspector = seedFromTemplate(
    'vfs-viewer',
    'dev.toolbox.vfs-inspector',
    'Workspace Directory Inspector',
    'Dir Inspector',
    'Initial release with permission-checked virtual filesystem browsing.',
  );
  const seeded: Record<string, MarketplaceListing> = {
    [scratchpad.appId]: scratchpad,
    [jsonFormatter.appId]: jsonFormatter,
    [vfsInspector.appId]: vfsInspector,
  };
  for (const item of createMadselkieStoreListings()) {
    seeded[item.appId] = item;
  }
  return {
    listings: seeded,
    offline: false,
    lastSyncedAt: null,
    etag: null,
  };
}

const APP_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SEMVER_PRERELEASE_RE = /^\d+\.\d+\.\d+-[0-9A-Za-z.-]+(?:\+[0-9A-Za-z.-]+)?$/;

function sanitizeDeprecation(
  appId: string,
  raw: unknown,
): MarketplaceDeprecation | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const reason = typeof obj.reason === 'string' ? obj.reason.trim().slice(0, 240) : '';
  if (!reason) return undefined;
  const rawRepl = typeof obj.replacementAppId === 'string' ? obj.replacementAppId.trim() : '';
  const replacementAppId =
    rawRepl && rawRepl !== appId && APP_ID_RE.test(rawRepl) && !rawRepl.startsWith('com.toolbox.')
      ? rawRepl
      : undefined;
  return {
    reason,
    replacementAppId,
    deprecatedAt: typeof obj.deprecatedAt === 'number' ? obj.deprecatedAt : Date.now(),
    deprecatedBy:
      typeof obj.deprecatedBy === 'string' && obj.deprecatedBy.trim()
        ? obj.deprecatedBy.trim().slice(0, 64)
        : 'publisher',
  };
}

function sanitizeState(raw: unknown): MarketplaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.listings || typeof obj.listings !== 'object') return null;
  const seeded = createInitialState().listings;
  const merged: Record<string, MarketplaceListing> = { ...seeded };
  for (const [id, entry] of Object.entries(obj.listings as Record<string, unknown>)) {
    if (REMOVED_HARDCODED_GAME_APP_IDS.has(id)) continue;
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as MarketplaceListing;
    try {
      const isSeeded = id in seeded;
      const manifest = isSeeded
        ? seeded[id]!.manifest
        : validateAppManifest(item.manifest, { allowSystem: false });
      // System and Private apps must never enter the public Store catalog via persisted state
      if (!isSeeded && (manifest.class === 'system' || manifest.class === 'private')) {
        continue;
      }
      const source = isSeeded ? seeded[id]!.source : validateAppSource(item.source);
      merged[id] = {
        ...item,
        appId: manifest.id,
        manifest,
        source,
        pricing: item.pricing || { model: 'free' },
        changelog: Array.isArray(item.changelog) ? item.changelog : [],
        reviews: Array.isArray(item.reviews) ? item.reviews : [],
        reports: Array.isArray(item.reports) ? item.reports : [],
        downloads: typeof item.downloads === 'number' ? item.downloads : 0,
        deprecated: sanitizeDeprecation(manifest.id, item.deprecated),
      };
    } catch {
      /* ignore corrupted entries */
    }
  }
  return {
    listings: merged,
    offline: false,
    lastSyncedAt: null,
    etag: null,
  };
}

const DB_NAME = 'toolbox_marketplace_v2';
const STORE_NAME = 'listings';
const DB_VERSION = 1;

class MarketplaceIdbDriver {
  private readonly memory = new Map<string, MarketplaceListing>();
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
              db.createObjectStore(STORE_NAME, { keyPath: 'appId' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Marketplace IDB open failed'));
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
      this.useMemory = true;
      return null;
    }
  }

  async listAll(): Promise<MarketplaceListing[]> {
    const db = await this.openDb();
    if (!db) return Array.from(this.memory.values());
    return new Promise<MarketplaceListing[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as MarketplaceListing[]);
      req.onerror = () => reject(req.error);
    });
  }

  async put(listing: MarketplaceListing): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.memory.set(listing.appId, listing);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      tx.objectStore(STORE_NAME).put(listing);
    });
  }

  async delete(appId: string): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.memory.delete(appId);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      tx.objectStore(STORE_NAME).delete(appId);
    });
  }
}

export class MarketplaceService {
  readonly store: Store<MarketplaceState>;
  private readonly driver = new MarketplaceIdbDriver();
  private booted = false;
  private remoteConfig: RemoteStoreConfig | null = null;

  constructor() {
    this.store = createStore<MarketplaceState>(createInitialState());
  }

  configureRemoteStore(config: RemoteStoreConfig | null): void {
    this.remoteConfig = config
      ? {
          ...config,
          baseUrl: config.baseUrl.replace(/\/+$/, ''),
        }
      : null;
  }

  isRemoteConfigured(): boolean {
    return this.remoteConfig !== null;
  }

  getSyncStatus(): { offline: boolean; lastSyncedAt: number | null; etag: string | null } {
    const s = this.store.getState();
    return {
      offline: s.offline,
      lastSyncedAt: s.lastSyncedAt,
      etag: s.etag,
    };
  }

  /**
   * Immediately removes all cached private Store listings from memory and IndexedDB.
   * Called on sign-out and account switching so private listings never leak across sessions.
   */
  purgePrivateCache(): void {
    const cur = this.store.getState();
    const removedIds: string[] = [];
    const nextListings: Record<string, MarketplaceListing> = {};
    for (const [id, listing] of Object.entries(cur.listings)) {
      if (listing.visibility === 'private' || listing.manifest.class === 'private') {
        removedIds.push(id);
        continue;
      }
      nextListings[id] = listing;
    }
    if (removedIds.length > 0) {
      this.store.setState((prev) => ({ ...prev, listings: nextListings }));
      for (const id of removedIds) {
        void this.driver.delete(id).catch(() => {});
      }
    }
  }

  private async resolveAuthHeader(): Promise<Record<string, string>> {
    if (!this.remoteConfig) return {};
    let token: string | null = null;
    if (this.remoteConfig.ensureAccessToken) {
      try {
        token = await this.remoteConfig.ensureAccessToken(false);
      } catch {
        token = this.remoteConfig.getAccessToken?.() ?? null;
      }
    } else if (this.remoteConfig.getAccessToken) {
      token = this.remoteConfig.getAccessToken();
    }
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private getFetcher(): typeof fetch {
    return this.remoteConfig?.fetcher ?? globalThis.fetch.bind(globalThis);
  }

  private requireRemoteConfig(): RemoteStoreConfig {
    if (!this.remoteConfig) {
      throw new RemoteStoreError(
        'REMOTE_STORE_NOT_CONFIGURED',
        'Remote Store endpoint is not configured.',
        0,
      );
    }
    return this.remoteConfig;
  }

  async syncRemoteCatalog(opts: {
    visibility?: 'public' | 'private' | 'all';
    query?: string;
    category?: string;
    limit?: number;
  } = {}): Promise<{ ok: boolean; offline: boolean; count: number; syncedAt: number | null }> {
    const cfg = this.remoteConfig;
    if (!cfg) {
      return {
        ok: false,
        offline: this.store.getState().offline,
        count: Object.keys(this.store.getState().listings).length,
        syncedAt: this.store.getState().lastSyncedAt,
      };
    }

    const visibility = opts.visibility ?? 'public';
    const params = new URLSearchParams();
    params.set('visibility', visibility);
    if (opts.query?.trim()) params.set('q', opts.query.trim());
    if (opts.category?.trim() && opts.category !== 'all') params.set('category', opts.category.trim());
    if (opts.limit) params.set('limit', String(opts.limit));

    const url = `${cfg.baseUrl}/v1/apps?${params.toString()}`;
    const authHeaders = await this.resolveAuthHeader();
    const headers: Record<string, string> = {
      'X-Toolbox-Sdk-Version': PLATFORM_SDK_VERSION,
      ...authHeaders,
    };
    const currentEtag = this.store.getState().etag;
    if (visibility === 'public' && !opts.query && !opts.category && currentEtag) {
      headers['If-None-Match'] = currentEtag;
    }

    try {
      const res = await this.getFetcher()(url, { method: 'GET', headers });
      if (res.status === 304) {
        const now = Date.now();
        this.store.setState((prev) => ({ ...prev, offline: false, lastSyncedAt: now }));
        return {
          ok: true,
          offline: false,
          count: Object.keys(this.store.getState().listings).length,
          syncedAt: now,
        };
      }
      if (!res.ok) {
        // 401 on visibility=private simply means not signed in; preserve public catalog
        if (res.status >= 500) {
          this.store.setState((prev) => ({ ...prev, offline: true }));
        }
        return {
          ok: false,
          offline: res.status >= 500,
          count: Object.keys(this.store.getState().listings).length,
          syncedAt: this.store.getState().lastSyncedAt,
        };
      }

      const data = (await res.json()) as {
        ok: boolean;
        items?: Array<{
          appId: string;
          visibility: 'public' | 'private';
          status: string;
          version: string;
          manifest: AppManifest;
          packageSha256: string;
          signature: ToolboxAppSignatureRecord;
          changelog: string;
          publishedAt: string;
          updatedAt: string;
          downloads: number;
          publisher: { handle: string; displayName: string; verified: boolean; status: 'active' | 'suspended' };
          pricing?: MarketplacePricing;
          authorizedSuccessors?: string[];
          deprecation?: { reason: string; replacementAppId?: string; deprecatedAt?: string };
        }>;
      };

      const now = Date.now();
      const nextEtag = res.headers.get('ETag') ?? this.store.getState().etag;
      const incoming = Array.isArray(data.items) ? data.items : [];
      const toPersistPublic: MarketplaceListing[] = [];

      this.store.setState((prev) => {
        const nextListings = { ...prev.listings };
        for (const item of incoming) {
          try {
            const validatedManifest = validateAppManifest(
              {
                ...item.manifest,
                class: item.visibility === 'private' ? 'private' : 'store',
                developer: {
                  ...item.manifest.developer,
                  id: item.publisher.handle,
                  verified: Boolean(item.publisher.verified),
                },
              },
              { allowSystem: false, allowVerified: Boolean(item.publisher.verified) },
            );
            const existing = nextListings[item.appId];
            const listing: MarketplaceListing = {
              appId: item.appId,
              manifest: validatedManifest,
              source: existing?.source ?? { html: '', css: '', js: '' },
              pricing: item.pricing ?? { model: 'free' },
              changelog: item.changelog
                ? [{ version: item.version, date: item.publishedAt.slice(0, 10), summary: item.changelog }]
                : existing?.changelog ?? [],
              reviews: existing?.reviews ?? [],
              reports: existing?.reports ?? [],
              downloads: typeof item.downloads === 'number' ? item.downloads : 0,
              publishedAt: Date.parse(item.publishedAt) || now,
              updatedAt: Date.parse(item.updatedAt) || now,
              deprecated: item.deprecation
                ? {
                    reason: item.deprecation.reason,
                    replacementAppId: item.deprecation.replacementAppId,
                    deprecatedAt: item.deprecation.deprecatedAt
                      ? Date.parse(item.deprecation.deprecatedAt) || now
                      : now,
                    deprecatedBy: item.publisher.handle,
                  }
                : undefined,
              remote: true,
              visibility: item.visibility,
              signatureKeyFingerprint: item.signature?.keyFingerprint,
              packageSha256: item.packageSha256,
              securityTakedown: item.status === 'takedown',
              authorizedSuccessors: item.authorizedSuccessors ?? [],
              ownerPublisher: item.publisher.handle,
              publisherStatus: item.publisher.status,
            };
            nextListings[item.appId] = listing;
            // Only cache public listings to IndexedDB; private listings remain session-memory only
            if (item.visibility === 'public') {
              toPersistPublic.push(listing);
            }
          } catch {
            /* skip malformed remote item */
          }
        }
        return {
          ...prev,
          listings: nextListings,
          offline: false,
          lastSyncedAt: now,
          etag: visibility === 'public' ? nextEtag : prev.etag,
        };
      });

      for (const pubListing of toPersistPublic) {
        void this.driver.put(pubListing).catch(() => {});
      }

      return {
        ok: true,
        offline: false,
        count: incoming.length,
        syncedAt: now,
      };
    } catch {
      // Network unreachable: degrade gracefully to cached public + built-in catalog
      this.store.setState((prev) => ({ ...prev, offline: true }));
      return {
        ok: false,
        offline: true,
        count: Object.keys(this.store.getState().listings).length,
        syncedAt: this.store.getState().lastSyncedAt,
      };
    }
  }

  async fetchRemoteVersionMeta(appId: string, version: string): Promise<RemoteStoreVersionMeta> {
    const cfg = this.requireRemoteConfig();
    const authHeaders = await this.resolveAuthHeader();
    const url = `${cfg.baseUrl}/v1/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(version)}`;
    let res: Response;
    try {
      res = await this.getFetcher()(url, {
        method: 'GET',
        headers: {
          'X-Toolbox-Sdk-Version': PLATFORM_SDK_VERSION,
          ...authHeaders,
        },
      });
    } catch (err) {
      this.store.setState((prev) => ({ ...prev, offline: true }));
      throw new RemoteStoreError(
        'NETWORK_ERROR',
        err instanceof Error ? err.message : 'Unable to reach remote Store.',
        0,
      );
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || body.ok !== true) {
      throw new RemoteStoreError(
        typeof body.code === 'string' ? body.code : 'REMOTE_STORE_ERROR',
        typeof body.error === 'string'
          ? body.error
          : `Failed to fetch version metadata for "${appId}@${version}".`,
        res.status,
      );
    }
    return body as unknown as RemoteStoreVersionMeta;
  }

  async fetchRemotePublisher(handle: string): Promise<RemotePublisherProfile | null> {
    const cfg = this.requireRemoteConfig();
    const url = `${cfg.baseUrl}/v1/publishers/${encodeURIComponent(handle)}`;
    try {
      const res = await this.getFetcher()(url, {
        method: 'GET',
        headers: { 'X-Toolbox-Sdk-Version': PLATFORM_SDK_VERSION },
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { ok?: boolean; publisher?: RemotePublisherProfile };
      return body.ok && body.publisher ? body.publisher : null;
    } catch {
      return null;
    }
  }

  async downloadRemotePackage(
    appId: string,
    version: string,
    opts: {
      signal?: AbortSignal;
      onProgress?: (receivedBytes: number, totalBytes?: number) => void;
    } = {},
  ): Promise<{
    bytes: Uint8Array;
    headerSha256: string | null;
    headerSignatureKey: string | null;
    headerVisibility: string | null;
  }> {
    const cfg = this.requireRemoteConfig();
    const authHeaders = await this.resolveAuthHeader();
    const url = `${cfg.baseUrl}/v1/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(version)}/package`;

    let res: Response;
    try {
      res = await this.getFetcher()(url, {
        method: 'GET',
        headers: {
          'X-Toolbox-Sdk-Version': PLATFORM_SDK_VERSION,
          ...authHeaders,
        },
        signal: opts.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new RemoteStoreError('DOWNLOAD_ABORTED', 'Package download was cancelled.', 0);
      }
      this.store.setState((prev) => ({ ...prev, offline: true }));
      throw new RemoteStoreError(
        'NETWORK_ERROR',
        err instanceof Error ? err.message : 'Package download failed.',
        0,
      );
    }

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const fallbackCode = res.status === 410 ? 'SECURITY_TAKEDOWN' : 'DOWNLOAD_FAILED';
      throw new RemoteStoreError(
        typeof errBody.code === 'string' ? errBody.code : fallbackCode,
        typeof errBody.error === 'string'
          ? errBody.error
          : `Package download failed (HTTP ${res.status}).`,
        res.status,
      );
    }

    const declaredLength = Number(res.headers.get('Content-Length') || 0);
    if (declaredLength > MAX_PACKAGE_BYTES) {
      throw new RemoteStoreError(
        'PACKAGE_TOO_LARGE',
        `Remote package exceeds maximum allowed size (${MAX_PACKAGE_BYTES} bytes).`,
        413,
      );
    }

    let bytes: Uint8Array;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          if (opts.signal?.aborted) {
            await reader.cancel().catch(() => {});
            throw new RemoteStoreError('DOWNLOAD_ABORTED', 'Package download was cancelled.', 0);
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > MAX_PACKAGE_BYTES) {
              await reader.cancel().catch(() => {});
              throw new RemoteStoreError(
                'PACKAGE_TOO_LARGE',
                `Remote package exceeds maximum allowed size (${MAX_PACKAGE_BYTES} bytes).`,
                413,
              );
            }
            chunks.push(value);
            opts.onProgress?.(total, declaredLength || undefined);
          }
        }
      } catch (err) {
        if (err instanceof RemoteStoreError) throw err;
        if (opts.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
          throw new RemoteStoreError('DOWNLOAD_ABORTED', 'Package download was cancelled.', 0);
        }
        throw new RemoteStoreError(
          'DOWNLOAD_INTERRUPTED',
          err instanceof Error ? err.message : 'Package download was interrupted.',
          0,
        );
      }
      bytes = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.byteLength;
      }
    } else {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > MAX_PACKAGE_BYTES) {
        throw new RemoteStoreError(
          'PACKAGE_TOO_LARGE',
          `Remote package exceeds maximum allowed size (${MAX_PACKAGE_BYTES} bytes).`,
          413,
        );
      }
      bytes = buf;
      opts.onProgress?.(bytes.byteLength, declaredLength || bytes.byteLength);
    }

    return {
      bytes,
      headerSha256: res.headers.get('X-Package-SHA256'),
      headerSignatureKey: res.headers.get('X-Signature-Key'),
      headerVisibility: res.headers.get('X-App-Visibility'),
    };
  }

  async checkPrivateAccess(
    appId: string,
    opts: { hasLease?: boolean } = {},
  ): Promise<RemoteAccessCheckResult> {
    if (!this.remoteConfig) {
      return {
        ok: false,
        revoked: false,
        offline: true,
        status: 0,
        code: 'REMOTE_STORE_NOT_CONFIGURED',
        error: 'Remote Store is not configured.',
      };
    }
    const authHeaders = await this.resolveAuthHeader();
    const qs = opts.hasLease ? '?hasLease=1' : '';
    const url = `${this.remoteConfig.baseUrl}/v1/apps/${encodeURIComponent(appId)}/access/check${qs}`;
    try {
      const res = await this.getFetcher()(url, {
        method: 'GET',
        headers: {
          'X-Toolbox-Sdk-Version': PLATFORM_SDK_VERSION,
          ...(opts.hasLease ? { 'X-Has-Lease': '1' } : {}),
          ...authHeaders,
        },
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && body.ok === true && body.authorized === true && body.lease) {
        this.store.setState((prev) => ({ ...prev, offline: false }));
        return {
          ok: true,
          authorized: true,
          accountId: String(body.accountId ?? ''),
          aclVersion: Number(body.aclVersion ?? 1),
          leaseExpiresAt: Number(body.leaseExpiresAt ?? 0),
          lease: body.lease as SignedPrivateAuthLease,
        };
      }
      const code = typeof body.code === 'string' ? body.code : 'PRIVATE_ACCESS_REVOKED';
      const revoked = res.status === 404 || res.status === 403 || code === 'PRIVATE_ACCESS_REVOKED';
      return {
        ok: false,
        revoked,
        offline: res.status >= 500,
        status: res.status,
        code,
        error:
          typeof body.error === 'string'
            ? body.error
            : 'Private application authorization was rejected.',
      };
    } catch (err) {
      this.store.setState((prev) => ({ ...prev, offline: true }));
      return {
        ok: false,
        revoked: false,
        offline: true,
        status: 0,
        code: 'NETWORK_ERROR',
        error: err instanceof Error ? err.message : 'Unable to reach Store server.',
      };
    }
  }

  async boot(): Promise<void> {
    if (this.booted) return;
    this.booted = true;
    try {
      const saved = await this.driver.listAll();
      if (saved.length > 0) {
        const rawMap: Record<string, unknown> = {};
        for (const item of saved) {
          if (item && typeof item.appId === 'string') {
            if (REMOVED_HARDCODED_GAME_APP_IDS.has(item.appId)) {
              await this.driver.delete(item.appId).catch(() => {});
              continue;
            }
            rawMap[item.appId] = item;
          }
        }
        const merged = sanitizeState({ listings: rawMap });
        if (merged) {
          this.store.setState(merged);
        }
        return;
      }

      if (typeof localStorage !== 'undefined') {
        const legacyRaw = localStorage.getItem(STORAGE_KEY);
        if (legacyRaw) {
          const parsed = sanitizeState(JSON.parse(legacyRaw));
          if (parsed) {
            this.store.setState(parsed);
            await Promise.all(Object.values(parsed.listings).map((item) => this.driver.put(item)));
          }
          localStorage.removeItem(STORAGE_KEY);
        }
      }
    } catch {
      /* fallback cleanly to seeded in-memory catalog */
    }
  }

  list(filter?: { query?: string; category?: string; developer?: string }): MarketplaceListing[] {
    const q = filter?.query?.trim().toLowerCase() || '';
    const cat = filter?.category?.trim().toLowerCase() || 'all';
    const dev = filter?.developer?.trim().toLowerCase() || '';
    return Object.values(this.store.getState().listings)
      .filter((item) => {
        if (cat && cat !== 'all' && item.manifest.category !== cat) return false;
        if (dev && item.manifest.developer.id.toLowerCase() !== dev && item.manifest.developer.name.toLowerCase() !== dev) {
          return false;
        }
        if (!q) return true;
        return `${item.manifest.name} ${item.manifest.description} ${item.manifest.developer.name} ${item.appId}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }

  get(appId: string): MarketplaceListing | undefined {
    return this.store.getState().listings[appId];
  }

  publishListing(
    rawManifest: AppManifest,
    rawSource: AppSourceBundle,
    meta: {
      changelog: string;
      pricing: MarketplacePricing;
      allowSameVersionDraft?: boolean;
      clearDeprecation?: boolean;
      authorizedSuccessorPublisherId?: string;
    },
  ): MarketplaceListing {
    if (rawManifest.class === 'system' || rawManifest.class === 'private') {
      throw new AppPolicyError(
        'INVALID_CATEGORY_TRANSITION',
        `${rawManifest.class === 'system' ? 'System' : 'Private'} applications cannot be published to the public Toolbox Store.`,
        { appId: rawManifest.id },
      );
    }
    const manifest = validateAppManifest(
      { ...rawManifest, class: 'store' },
      { allowSystem: false },
    );
    const source = validateAppSource(rawSource);
    if (
      meta.pricing.model === 'paid' &&
      (!Number.isFinite(meta.pricing.amountMinorUnits) || meta.pricing.amountMinorUnits <= 0)
    ) {
      throw new ManifestValidationError('Paid listings require a positive minor-unit amount.');
    }

    const now = Date.now();
    const existing = this.get(manifest.id);
    if (existing) {
      const ownerPub = existing.manifest.developer.id;
      const incomingPub = manifest.developer.id;
      const ownerMatches =
        ownerPub === incomingPub ||
        Boolean(
          meta.authorizedSuccessorPublisherId &&
            meta.authorizedSuccessorPublisherId === incomingPub,
        );
      if (!ownerMatches) {
        throw new AppPolicyError(
          'OWNERSHIP_MISMATCH',
          `Cannot publish "${manifest.id}": owned by publisher "${ownerPub}", not "${incomingPub}".`,
          {
            appId: manifest.id,
            existingPublisherId: ownerPub,
            incomingPublisherId: incomingPub,
          },
        );
      }

      const verCmp = compareSemver(manifest.version, existing.manifest.version);
      if (verCmp < 0) {
        throw new ManifestValidationError(
          `Cannot publish v${manifest.version} for "${manifest.id}": version must be greater than currently published v${existing.manifest.version}.`,
        );
      }
      if (verCmp === 0) {
        const isPrerelease = SEMVER_PRERELEASE_RE.test(manifest.version);
        if (!meta.allowSameVersionDraft || !isPrerelease) {
          throw new ManifestValidationError(
            isPrerelease
              ? `Prerelease v${manifest.version} of "${manifest.id}" already exists. Pass allowSameVersionDraft or bump the prerelease version.`
              : `Stable version v${manifest.version} of "${manifest.id}" is already published and immutable. Bump the SemVer version before publishing an update.`,
          );
        }
      }
    }

    const entry: MarketplaceChangelogEntry = {
      version: manifest.version,
      date: new Date(now).toISOString().slice(0, 10),
      summary: meta.changelog.trim() || `Release ${manifest.version}`,
    };

    const next: MarketplaceListing = {
      appId: manifest.id,
      manifest,
      source,
      pricing: meta.pricing,
      changelog: existing ? [entry, ...existing.changelog] : [entry],
      reviews: existing?.reviews || [],
      reports: existing?.reports || [],
      downloads: existing?.downloads || 0,
      publishedAt: existing?.publishedAt || now,
      updatedAt: now,
      deprecated: meta.clearDeprecation ? undefined : existing?.deprecated,
    };

    this.store.setState((prev) => ({
      ...prev,
      listings: {
        ...prev.listings,
        [manifest.id]: next,
      },
    }));
    void this.driver.put(next).catch(() => {});

    return next;
  }

  deprecateListing(
    appId: string,
    opts: { reason: string; replacementAppId?: string; deprecatedBy: string },
  ): MarketplaceListing {
    const existing = this.get(appId);
    if (!existing) {
      throw new ManifestValidationError(`Store listing "${appId}" not found.`);
    }
    const cleanReason = opts.reason.trim().slice(0, 240);
    if (!cleanReason) {
      throw new ManifestValidationError('A deprecation reason is required.');
    }
    let replacementAppId: string | undefined;
    if (opts.replacementAppId !== undefined && opts.replacementAppId.trim() !== '') {
      const candidate = opts.replacementAppId.trim();
      if (!APP_ID_RE.test(candidate)) {
        throw new ManifestValidationError(`Invalid replacement app id "${candidate}".`);
      }
      if (candidate === appId) {
        throw new ManifestValidationError(
          `Replacement app id "${candidate}" cannot reference the deprecated app itself.`,
        );
      }
      if (candidate.startsWith('com.toolbox.')) {
        throw new ManifestValidationError(
          `Replacement app id "${candidate}" cannot reference reserved System namespace "com.toolbox.".`,
        );
      }
      replacementAppId = candidate;
    }
    const deprecated: MarketplaceDeprecation = {
      reason: cleanReason,
      replacementAppId,
      deprecatedAt: Date.now(),
      deprecatedBy: opts.deprecatedBy.trim() || existing.manifest.developer.id,
    };
    const next: MarketplaceListing = {
      ...existing,
      deprecated,
      updatedAt: Date.now(),
    };
    this.store.setState((prev) => ({
      ...prev,
      listings: {
        ...prev.listings,
        [appId]: next,
      },
    }));
    void this.driver.put(next).catch(() => {});
    return next;
  }

  unpublishListing(appId: string): boolean {
    const existing = this.get(appId);
    if (!existing) return false;
    if (existing.manifest.developer.id === 'madselkie' && existing.manifest.developer.verified) {
      throw new ManifestValidationError('Built-in official Store applications cannot be unpublished.');
    }
    this.store.setState((prev) => {
      const { [appId]: _removed, ...rest } = prev.listings;
      return { ...prev, listings: rest };
    });
    void this.driver.delete(appId).catch(() => {});
    return true;
  }

  recordDownload(appId: string): void {
    const existing = this.get(appId);
    if (!existing) return;
    const nextListing: MarketplaceListing = {
      ...existing,
      downloads: (existing.downloads || 0) + 1,
    };
    this.store.setState((prev) => {
      const cur = prev.listings[appId];
      if (!cur) return prev;
      return {
        ...prev,
        listings: {
          ...prev.listings,
          [appId]: { ...cur, downloads: (cur.downloads || 0) + 1 },
        },
      };
    });
    void this.driver.put(nextListing).catch(() => {});
  }

  addReview(
    appId: string,
    review: { author: string; rating: number; comment: string },
  ): MarketplaceReview {
    const existing = this.get(appId);
    if (!existing) {
      throw new ManifestValidationError(`Marketplace listing "${appId}" not found.`);
    }
    const clamped = Math.max(1, Math.min(5, Math.round(review.rating)));
    const record: MarketplaceReview = {
      id: `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      author: review.author.trim().slice(0, 48) || 'Workspace User',
      rating: clamped,
      comment: review.comment.trim().slice(0, 400),
      createdAt: Date.now(),
    };

    const nextListing: MarketplaceListing = {
      ...existing,
      reviews: [record, ...existing.reviews],
    };

    this.store.setState((prev) => {
      const cur = prev.listings[appId];
      if (!cur) return prev;
      return {
        ...prev,
        listings: {
          ...prev.listings,
          [appId]: {
            ...cur,
            reviews: [record, ...cur.reviews],
          },
        },
      };
    });
    void this.driver.put(nextListing).catch(() => {});

    return record;
  }

  reportListing(appId: string, reason: string): MarketplaceReport {
    const existing = this.get(appId);
    if (!existing) {
      throw new ManifestValidationError(`Marketplace listing "${appId}" not found.`);
    }
    const cleanReason = reason.trim().slice(0, 400);
    if (!cleanReason) {
      throw new ManifestValidationError('Report reason is required.');
    }
    const record: MarketplaceReport = {
      id: `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      appId,
      reason: cleanReason,
      createdAt: Date.now(),
    };

    const nextListing: MarketplaceListing = {
      ...existing,
      reports: [record, ...existing.reports],
    };

    this.store.setState((prev) => {
      const cur = prev.listings[appId];
      if (!cur) return prev;
      return {
        ...prev,
        listings: {
          ...prev.listings,
          [appId]: {
            ...cur,
            reports: [record, ...cur.reports],
          },
        },
      };
    });
    void this.driver.put(nextListing).catch(() => {});

    return record;
  }

  /**
   * Submits an abuse/security report. When the listing is remote-backed and a remote
   * Store API is configured, posts to `POST /v1/apps/:appId/reports` first and mirrors
   * locally; otherwise records locally in MarketplaceService.
   */
  async submitReport(
    appId: string,
    input: { category?: string; reason: string; version?: string },
  ): Promise<{ report: MarketplaceReport; syncedToServer: boolean; serverReportId?: string }> {
    const existing = this.get(appId);
    if (!existing) {
      throw new ManifestValidationError(`Marketplace listing "${appId}" not found.`);
    }
    const cleanReason = input.reason.trim().slice(0, 400);
    if (!cleanReason) {
      throw new ManifestValidationError('Report reason is required.');
    }
    const category = (input.category || 'security').trim().slice(0, 48) || 'security';
    const labeledReason = `[${category}] ${cleanReason}`.slice(0, 400);

    if (existing.remote && this.remoteConfig) {
      const cfg = this.remoteConfig;
      const fetchFn = cfg.fetcher ?? globalThis.fetch.bind(globalThis);
      const authHeaders = await this.resolveAuthHeader();
      const res = await fetchFn(`${cfg.baseUrl}/v1/apps/${encodeURIComponent(appId)}/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          category,
          reason: cleanReason,
          version: input.version || existing.manifest.version,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        report?: { id?: string };
      };
      if (!res.ok || body.ok === false) {
        throw new RemoteStoreError(
          body.code || 'REPORT_FAILED',
          body.error || `Unable to submit report (HTTP ${res.status}).`,
          res.status,
        );
      }
      const localRecord = this.reportListing(appId, labeledReason);
      return {
        report: localRecord,
        syncedToServer: true,
        serverReportId: body.report?.id,
      };
    }

    const localRecord = this.reportListing(appId, labeledReason);
    return { report: localRecord, syncedToServer: false };
  }

  getAverageRating(appId: string): { average: number; count: number } {
    const existing = this.get(appId);
    if (!existing || existing.reviews.length === 0) {
      return { average: 0, count: 0 };
    }
    const total = existing.reviews.reduce((sum, r) => sum + r.rating, 0);
    return {
      average: Math.round((total / existing.reviews.length) * 10) / 10,
      count: existing.reviews.length,
    };
  }
}

export type StorePricing = MarketplacePricing;
export type StoreReview = MarketplaceReview;
export type StoreReport = MarketplaceReport;
export type StoreChangelogEntry = MarketplaceChangelogEntry;
export type StoreListing = MarketplaceListing;
export { MarketplaceService as StoreService };
