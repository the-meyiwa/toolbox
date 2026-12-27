import { useMemo, useState } from 'react';
import { Icon } from '@design/index';
import type { AppRuntime } from '@runtime/lifecycle';
import type { InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { isLegacyToolListedInDirectory } from '@apps/store-tools/legacy-tool-catalog';
import { DeveloperPluginsStoreView } from '@apps/shared/DeveloperPluginsStoreView';
import { AppIconView } from '../AppIconView';

export interface MobileExploreViewProps {
  runtime: AppRuntime;
  installedApps: Record<string, InstalledAppRecord>;
  storeListings: MarketplaceListing[];
  signedIn: boolean;
  onOpenTool: (appId: string) => void;
  onInstallTool: (listing: MarketplaceListing) => Promise<void>;
  onPreloadTool?: (appId: string) => void;
  busyInstallId: string | null;
}

interface OutcomeGroup {
  id: string;
  label: string;
  match: (listing: MarketplaceListing) => boolean;
}

/**
 * Outcome-oriented Explore collections in plain everyday language.
 * Technical add-ons (modular engines) are tucked cleanly under a secondary view deeper in Explore.
 */
const OUTCOME_GROUPS: readonly OutcomeGroup[] = [
  { id: 'all', label: 'All', match: () => true },
  {
    id: 'write',
    label: 'Write & Notes',
    match: (l) =>
      l.manifest.category === 'productivity' &&
      /(note|scribe|word|text|markdown|book|slug|lorem|diff|clean|list)/i.test(
        `${l.appId} ${l.manifest.name}`,
      ),
  },
  {
    id: 'files-pdf',
    label: 'Files & PDF',
    match: (l) =>
      l.manifest.category === 'files' ||
      /(pdf|file|archive|compress|decompress|drop)/i.test(`${l.appId} ${l.manifest.name}`),
  },
  {
    id: 'images-media',
    label: 'Images & Media',
    match: (l) =>
      l.manifest.category === 'media' ||
      /(image|color|colour|contrast|aspect|qr|video|audio|music|beat|tuner|metronome|chord|sound)/i.test(
        `${l.appId} ${l.manifest.name}`,
      ),
  },
  {
    id: 'numbers',
    label: 'Finance & Math',
    match: (l) =>
      /(calc|math|invoice|vat|margin|break-even|amort|interest|npv|cap-table|runway|unit-econ|payroll|salary|timesheet|pto|currency|financial|cost|date|business-days|ohms|beam|concrete)/i.test(
        `${l.appId} ${l.manifest.name}`,
      ),
  },
  {
    id: 'code',
    label: 'Code & Data',
    match: (l) => l.manifest.category === 'development',
  },
  {
    id: 'everyday',
    label: 'Everyday',
    match: (l) =>
      l.manifest.category === 'utilities' || l.manifest.category === 'communication',
  },
];

export function MobileExploreView({
  runtime,
  installedApps,
  storeListings,
  signedIn,
  onOpenTool,
  onInstallTool,
  onPreloadTool,
  busyInstallId,
}: MobileExploreViewProps) {
  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState('all');
  const [detailListing, setDetailListing] = useState<MarketplaceListing | null>(null);
  const [enginesOpen, setEnginesOpen] = useState(false);

  const mobileListings = useMemo(
    () =>
      storeListings.filter((l) =>
        isLegacyToolListedInDirectory(l.appId, { mobile: true, signedIn }),
      ),
    [storeListings, signedIn],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeGroup = OUTCOME_GROUPS.find((g) => g.id === groupId) ?? OUTCOME_GROUPS[0]!;
    return mobileListings
      .filter((l) => activeGroup.match(l))
      .filter((l) => {
        if (!q) return true;
        return `${l.manifest.name} ${l.manifest.description} ${l.appId}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }, [mobileListings, groupId, search]);

  return (
    <section aria-label="Explore tools">
      <header className="tb-mob-page-head">
        <h1 className="tb-mob-page-title">Explore</h1>
      </header>

      <div className="tb-mob-section">
        <label className="tb-mob-filter-bar">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            placeholder="Search tools…"
            aria-label="Search tools in Explore"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button
              type="button"
              className="tb-mob-attach-remove"
              aria-label="Clear filter"
              onClick={() => setSearch('')}
            >
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </label>

        <div className="tb-mob-cat-strip" role="tablist" aria-label="Explore collections">
          {OUTCOME_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={groupId === g.id}
              className={`tb-mob-cat-pill ${groupId === g.id ? 'is-active' : ''}`}
              onClick={() => setGroupId(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: '24px 8px', textAlign: 'center', color: 'var(--tb-text-secondary)', fontSize: 14 }}>
            No tools matched &ldquo;{search}&rdquo;. Try another keyword or switch collections.
          </div>
        ) : (
          <div className="tb-mob-card-list">
            {filtered.map((listing) => {
              const isInstalled = Boolean(installedApps[listing.appId]);
              const isBusy = busyInstallId === listing.appId;
              return (
                <div key={listing.appId} className="tb-mob-row">
                  <button
                    type="button"
                    className="tb-mob-row-left"
                    style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                    onPointerDown={() => {
                      if (isInstalled) onPreloadTool?.(listing.appId);
                    }}
                    onClick={() => setDetailListing(listing)}
                  >
                    <span className="tb-mob-tool-icon">
                      <AppIconView appId={listing.appId} icon={listing.manifest.icon} size={20} />
                    </span>
                    <span className="tb-mob-row-text">
                      <span className="tb-mob-row-title">{listing.manifest.name}</span>
                      <span className="tb-mob-row-sub">{listing.manifest.description}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`tb-mob-action-pill ${isInstalled ? '' : 'is-primary'}`}
                    disabled={isBusy}
                    onClick={() => {
                      if (isInstalled) {
                        onOpenTool(listing.appId);
                      } else {
                        void onInstallTool(listing);
                      }
                    }}
                  >
                    {isBusy ? 'Installing…' : isInstalled ? 'Open' : 'Get'}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <button
          type="button"
          className="tb-mob-quiet-link"
          onClick={() => setEnginesOpen(true)}
        >
          <span>Optional engines &amp; add-ons</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>

      {/* Tool Detail Bottom Sheet */}
      {detailListing ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label={detailListing.manifest.name}
          onClick={() => setDetailListing(null)}
        >
          <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tb-mob-sheet-handle" />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="tb-mob-tool-icon" style={{ width: 44, height: 44 }}>
                <AppIconView appId={detailListing.appId} icon={detailListing.manifest.icon} size={24} />
              </span>
              <div>
                <h3 className="tb-mob-sheet-title">{detailListing.manifest.name}</h3>
                <p className="tb-mob-sheet-copy" style={{ fontSize: 13 }}>
                  By {detailListing.manifest.developer.name} · v{detailListing.manifest.version}
                </p>
              </div>
            </div>

            <p className="tb-mob-sheet-copy">{detailListing.manifest.description}</p>

            {detailListing.manifest.permissions.length > 0 ? (
              <div>
                <div className="tb-mob-section-lbl" style={{ paddingInline: 0 }}>
                  Capabilities Used
                </div>
                <p className="tb-mob-sheet-copy" style={{ fontSize: 13 }}>
                  {detailListing.manifest.permissions.join(', ')}
                </p>
              </div>
            ) : null}

            <div className="tb-mob-sheet-actions">
              {installedApps[detailListing.appId] ? (
                <button
                  type="button"
                  className="tb-mob-btn is-primary"
                  onClick={() => {
                    const id = detailListing.appId;
                    setDetailListing(null);
                    onOpenTool(id);
                  }}
                >
                  Open {detailListing.manifest.name}
                </button>
              ) : (
                <button
                  type="button"
                  className="tb-mob-btn is-primary"
                  disabled={busyInstallId === detailListing.appId}
                  onClick={async () => {
                    const target = detailListing;
                    await onInstallTool(target);
                    setDetailListing(null);
                  }}
                >
                  {busyInstallId === detailListing.appId ? 'Installing…' : 'Install'}
                </button>
              )}
              <button
                type="button"
                className="tb-mob-btn"
                onClick={() => setDetailListing(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Deeper Technical Add-ons Sheet (Optional Engines) */}
      {enginesOpen ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Optional engines and add-ons"
          onClick={() => setEnginesOpen(false)}
        >
          <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tb-mob-sheet-handle" />
            <div>
              <h3 className="tb-mob-sheet-title">Optional engines &amp; add-ons</h3>
              <p className="tb-mob-sheet-copy" style={{ marginTop: 4 }}>
                Specialised engines that extend Assistant and creative tools.
              </p>
            </div>
            <DeveloperPluginsStoreView plugins={runtime.plugins} />
            <button
              type="button"
              className="tb-mob-btn"
              onClick={() => setEnginesOpen(false)}
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
