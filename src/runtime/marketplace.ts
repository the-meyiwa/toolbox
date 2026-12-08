import { createPersistedStore, type Store } from '@kernel/store';
import { SDK_TEMPLATES } from '@sdk/templates';
import {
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
    },
    { allowSystem: false },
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
  return {
    listings: {
      [scratchpad.appId]: scratchpad,
      [jsonFormatter.appId]: jsonFormatter,
      [vfsInspector.appId]: vfsInspector,
    },
  };
}

function sanitizeState(raw: unknown): MarketplaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.listings || typeof obj.listings !== 'object') return null;
  const seeded = createInitialState().listings;
  const merged: Record<string, MarketplaceListing> = { ...seeded };
  for (const [id, entry] of Object.entries(obj.listings as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as MarketplaceListing;
    try {
      const manifest = validateAppManifest(item.manifest, { allowSystem: false });
      const source = validateAppSource(item.source);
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
      };
    } catch {
      /* ignore corrupted entries */
    }
  }
  return { listings: merged };
}

export class MarketplaceService {
  readonly store: Store<MarketplaceState>;

  constructor() {
    this.store = createPersistedStore<MarketplaceState>(
      STORAGE_KEY,
      createInitialState(),
      sanitizeState,
    );
  }

  list(filter?: { query?: string; category?: string }): MarketplaceListing[] {
    const q = filter?.query?.trim().toLowerCase() || '';
    const cat = filter?.category?.trim().toLowerCase() || 'all';
    return Object.values(this.store.getState().listings)
      .filter((item) => {
        if (cat && cat !== 'all' && item.manifest.category !== cat) return false;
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
    meta: { changelog: string; pricing: MarketplacePricing },
  ): MarketplaceListing {
    const manifest = validateAppManifest(
      { ...rawManifest, class: 'community' },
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
    };

    this.store.setState((prev) => ({
      listings: {
        ...prev.listings,
        [manifest.id]: next,
      },
    }));

    return next;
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
