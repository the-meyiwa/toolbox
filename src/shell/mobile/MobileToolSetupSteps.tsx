import { useMemo, useState } from 'react';
import type { InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing, MarketplaceService } from '@runtime/marketplace';
import {
  ONBOARDING_PROFILES,
  resolveOnboardingRecommendations,
} from '@runtime/onboarding-profiles';
import { isLegacyToolListedInDirectory } from '@apps/store-tools/legacy-tool-catalog';
import { AppIconView } from '../AppIconView';

export interface MobileFocusStepProps {
  selectedProfiles: string[];
  onToggleProfile: (id: string) => void;
  recommendedCount: number;
  onBack: () => void;
  onSkipTools: () => void;
  onContinue: () => void;
}

export function MobileFocusStep({
  selectedProfiles,
  onToggleProfile,
  recommendedCount,
  onBack,
  onSkipTools,
  onContinue,
}: MobileFocusStepProps) {
  return (
    <div className="tb-setup-card is-centered" style={{ maxWidth: 560 }}>
      <div className="tb-setup-left">
        <div>
          <div className="tb-setup-kicker">Step 1 of 4</div>
          <h2 className="tb-setup-heading">What will you use Toolbox for?</h2>
          <p className="tb-setup-desc">
            Select everything that fits. We will recommend tools to install and you can customise
            every pick next.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
            gap: 8,
            maxHeight: '56svh',
            overflowY: 'auto',
            paddingRight: 2,
          }}
          role="group"
          aria-label="Toolbox focus areas"
        >
          {ONBOARDING_PROFILES.map((profile) => {
            const active = selectedProfiles.includes(profile.id);
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleProfile(profile.id)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 4,
                  padding: '11px 12px',
                  borderRadius: 12,
                  textAlign: 'left',
                  cursor: 'pointer',
                  border: active
                    ? '1.5px solid var(--tb-accent)'
                    : '1px solid var(--tb-border-strong)',
                  background: active ? 'var(--tb-surface-subtle)' : 'var(--tb-surface)',
                  color: 'var(--tb-text)',
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 600, lineHeight: '18px' }}>
                  {profile.title}
                </span>
                <span style={{ fontSize: 11.5, lineHeight: '15px', color: 'var(--tb-text-secondary)' }}>
                  {profile.description}
                </span>
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          {selectedProfiles.length > 0
            ? `${selectedProfiles.length} selected · ${recommendedCount} recommended tools`
            : 'Select one or more focus areas, or skip to pick tools manually later.'}
        </div>

        <div className="tb-setup-footer">
          <button type="button" className="tb-sbtn tb-setup-desktop-back" onClick={onBack}>
            Back
          </button>
          <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
            <button type="button" className="tb-sbtn" onClick={onSkipTools}>
              Skip tools
            </button>
            <button
              type="button"
              className="tb-sbtn tb-sbtn-primary"
              onClick={onContinue}
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface MobileReviewToolsStepProps {
  selectedProfiles: string[];
  selectedToolIds: string[];
  onToggleTool: (appId: string) => void;
  onClearAll: () => void;
  onResetRecommended: () => void;
  marketplace: MarketplaceService;
  installedApps: Record<string, InstalledAppRecord>;
  signedIn: boolean;
  onBack: () => void;
  onSkipTools: () => void;
  onContinue: () => void;
}

export function MobileReviewToolsStep({
  selectedProfiles,
  selectedToolIds,
  onToggleTool,
  onClearAll,
  onResetRecommended,
  marketplace,
  installedApps,
  signedIn,
  onBack,
  onSkipTools,
  onContinue,
}: MobileReviewToolsStepProps) {
  const [search, setSearch] = useState('');

  const { grouped } = useMemo(
    () =>
      resolveOnboardingRecommendations(selectedProfiles, marketplace, {
        mobile: true,
        signedIn,
      }),
    [selectedProfiles, marketplace, signedIn],
  );

  const searchMatches = useMemo<MarketplaceListing[]>(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return marketplace
      .list({ query: q })
      .filter((l) => isLegacyToolListedInDirectory(l.appId, { mobile: true, signedIn }))
      .slice(0, 12);
  }, [marketplace, search, signedIn]);

  const selectedSet = useMemo(() => new Set(selectedToolIds), [selectedToolIds]);

  const renderToolRow = (listing: MarketplaceListing) => {
    const alreadyInstalled = Boolean(installedApps[listing.appId]);
    const checked = alreadyInstalled || selectedSet.has(listing.appId);
    return (
      <label
        key={listing.appId}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '9px 10px',
          borderRadius: 10,
          border: '1px solid var(--tb-border)',
          background: 'var(--tb-surface)',
          cursor: alreadyInstalled ? 'default' : 'pointer',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: 'var(--tb-surface-alt)',
              border: '1px solid var(--tb-border)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AppIconView appId={listing.appId} icon={listing.manifest.icon} size={17} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--tb-text)' }}>
              {listing.manifest.name}
            </span>
            <span
              style={{
                fontSize: 11.5,
                color: 'var(--tb-text-secondary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 230,
              }}
            >
              {listing.manifest.description}
            </span>
          </span>
        </span>
        {alreadyInstalled ? (
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--tb-text-muted)' }}>
            Installed
          </span>
        ) : (
          <input
            type="checkbox"
            checked={checked}
            aria-label={`Select ${listing.manifest.name}`}
            onChange={() => onToggleTool(listing.appId)}
          />
        )}
      </label>
    );
  };

  return (
    <div className="tb-setup-card is-centered" style={{ maxWidth: 560 }}>
      <div className="tb-setup-left">
        <div>
          <div className="tb-setup-kicker">Step 2 of 4</div>
          <h2 className="tb-setup-heading">Review your tools</h2>
          <p className="tb-setup-desc">
            {selectedToolIds.length} {selectedToolIds.length === 1 ? 'tool' : 'tools'} selected to
            install. Core apps (Assistant, Files, Calculator, Settings) are already built in.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="search"
            className="tb-setup-input"
            placeholder="Search more tools to add…"
            aria-label="Search more tools to add"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, height: 38, fontSize: 16 }}
          />
          {selectedToolIds.length > 0 ? (
            <button type="button" className="tb-sbtn tb-sbtn-sm" onClick={onClearAll}>
              Clear
            </button>
          ) : (
            <button type="button" className="tb-sbtn tb-sbtn-sm" onClick={onResetRecommended}>
              Reset
            </button>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            maxHeight: '48svh',
            overflowY: 'auto',
            paddingRight: 2,
          }}
        >
          {search.trim() ? (
            searchMatches.length > 0 ? (
              searchMatches.map(renderToolRow)
            ) : (
              <div style={{ fontSize: 13, color: 'var(--tb-text-secondary)', padding: '12px 4px' }}>
                No mobile tools matched &ldquo;{search}&rdquo;.
              </div>
            )
          ) : grouped.length > 0 ? (
            grouped.map(({ profile, listings }) => (
              <div key={profile.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: 'var(--tb-text-muted)',
                  }}
                >
                  {profile.title}
                </div>
                {listings.map(renderToolRow)}
              </div>
            ))
          ) : (
            <div style={{ fontSize: 13, color: 'var(--tb-text-secondary)', padding: '8px 2px' }}>
              No focus areas selected. Search above to pick individual tools, or continue to set up
              manually later in Explore.
            </div>
          )}
        </div>

        <div className="tb-setup-footer">
          <button type="button" className="tb-sbtn tb-setup-desktop-back" onClick={onBack}>
            Back
          </button>
          <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
            <button type="button" className="tb-sbtn" onClick={onSkipTools}>
              Skip installing
            </button>
            <button type="button" className="tb-sbtn tb-sbtn-primary" onClick={onContinue}>
              Continue{selectedToolIds.length > 0 ? ` (${selectedToolIds.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
