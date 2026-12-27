import { REMOVED_HARDCODED_GAME_APP_IDS } from '@apps/store-tools/legacy-tool-catalog';
import { createStore, type Store } from '@kernel/store';
import { SDK_TEMPLATES } from '@sdk/templates';
import { AppPolicyError } from './app-policy';
import { createMadselkieStoreListings } from './store-catalog';
import {
  compareSemver,
  ManifestValidationError,
  validateAppManifest,
  validateAppSource,
  type AppManifest,
  type AppSourceBundle,
} from './manifest';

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
}

interface MarketplaceState {
  listings: Record<string, MarketplaceListing>;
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
  return { listings: merged };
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

  constructor() {
    this.store = createStore<MarketplaceState>(createInitialState());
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
      return { listings: rest };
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
