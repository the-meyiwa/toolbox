import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input } from '@design/index';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { AppClass, AppPermission, InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { parseAppPackage } from '@runtime/packaging';
import { AppIconView } from '@shell/AppIconView';
import type { ToolboxSDK } from '@sdk/types';
import { formatBytes } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';

import { DEFAULT_SETTINGS, type EnvironmentSettings } from '@kernel/settings/settings-service';

type TabId = 'installed' | 'store' | 'package';
type ClassFilter = 'all' | AppClass;

export default function AppManagerApp({ sdk }: { sdk: ToolboxSDK }) {
  const registryState = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );
  const _permissionsState = useOptionalStore(sdk.system?.permissions?.store, {});
  void _permissionsState;
  const marketplaceState = useOptionalStore(sdk.system?.marketplace?.store, {
    listings: {} as Record<string, MarketplaceListing>,
  });
  const settingsState = useOptionalStore<EnvironmentSettings>(
    sdk.system?.settings?.store,
    DEFAULT_SETTINGS,
  );

  const initialPackagePath =
    typeof sdk.app.launchArgs?.packagePath === 'string' && sdk.app.launchArgs.packagePath
      ? sdk.app.launchArgs.packagePath
      : null;

  const initialSelectedAppId =
    typeof sdk.app.launchArgs?.selectedAppId === 'string' && sdk.app.launchArgs.selectedAppId
      ? sdk.app.launchArgs.selectedAppId
      : 'com.toolbox.files';

  const initialStoreAppId =
    typeof sdk.app.launchArgs?.storeAppId === 'string' && sdk.app.launchArgs.storeAppId
      ? sdk.app.launchArgs.storeAppId
      : 'dev.madselkie.unit-converter';

  const initialTab: TabId = initialPackagePath
    ? 'package'
    : sdk.app.launchArgs?.tab === 'store'
      ? 'store'
      : 'installed';

  const [tab, setTab] = useState<TabId>(initialTab);
  const [classFilter, setClassFilter] = useState<ClassFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string>(initialSelectedAppId);
  const [selectedListingId, setSelectedListingId] = useState<string>(initialStoreAppId);
  const [appStorage, setAppStorage] = useState<AppStorageUsage | null>(null);
  const [uninstallConfirmId, setUninstallConfirmId] = useState<string | null>(null);

  // Store catalog browsing, detail progressive-disclosure, reviews & reports state
  const [storeDetailId, setStoreDetailId] = useState<string | null>(
    typeof sdk.app.launchArgs?.storeAppId === 'string' && sdk.app.launchArgs.storeAppId
      ? sdk.app.launchArgs.storeAppId
      : null,
  );
  const [storeDetailSection, setStoreDetailSection] = useState<'overview' | 'permissions' | 'reviews'>('overview');
  const [mpCategory, setMpCategory] = useState('all');
  const [mpDevFilter, setMpDevFilter] = useState<'all' | 'madselkie'>('all');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reportReason, setReportReason] = useState('');
  const [mpFeedback, setMpFeedback] = useState<string | null>(null);

  // Package installer state
  const [vfsPkgPath, setVfsPkgPath] = useState(initialPackagePath || '');
  const [pkgPreview, setPkgPreview] = useState<Awaited<ReturnType<typeof parseAppPackage>> | null>(
    null,
  );
  const [pkgError, setPkgError] = useState<string | null>(null);
  const [pkgStatus, setPkgStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const offInspect = sdk.intents.onHandle('inspect-app', (payload) => {
      const targetId =
        typeof payload === 'string'
          ? payload
          : payload &&
              typeof payload === 'object' &&
              typeof (payload as { appId?: unknown }).appId === 'string'
            ? (payload as { appId: string }).appId
            : null;
      if (targetId) {
        setTab('installed');
        setSelectedAppId(targetId);
      }
      return { appId: targetId };
    });
    const offStore = sdk.intents.onHandle('open-store', (payload) => {
      setTab('store');
      const targetId =
        typeof payload === 'string'
          ? payload
          : payload &&
              typeof payload === 'object' &&
              typeof (payload as { appId?: unknown }).appId === 'string'
            ? (payload as { appId: string }).appId
            : null;
      if (targetId) {
        setSelectedListingId(targetId);
      }
      return { tab: 'store', appId: targetId };
    });
    sdk.lifecycle.ready();
    return () => {
      offInspect();
      offStore();
    };
  }, [sdk]);

  const installedList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(registryState)
      .filter((rec) => {
        if (classFilter !== 'all' && rec.manifest.class !== classFilter) return false;
        if (!q) return true;
        return `${rec.manifest.name} ${rec.manifest.id} ${rec.manifest.description}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }, [classFilter, query, registryState]);

  const selectedRecord = registryState[selectedAppId] || installedList[0] || null;

  useEffect(() => {
    if (!selectedRecord || !sdk.system?.isolatedStorage) {
      setAppStorage(null);
      return;
    }
    let alive = true;
    void sdk.system.isolatedStorage.usage(selectedRecord.manifest.id).then((u) => {
      if (alive) setAppStorage(u);
    });
    return () => {
      alive = false;
    };
  }, [selectedRecord, sdk.system]);

  const storeListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(marketplaceState.listings)
      .filter((item) => {
        if (mpCategory !== 'all' && item.manifest.category !== mpCategory) return false;
        if (mpDevFilter === 'madselkie' && item.manifest.developer.id !== 'madselkie') return false;
        if (!q) return true;
        return `${item.manifest.name} ${item.manifest.description} ${item.manifest.developer.name} ${item.appId}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }, [marketplaceState.listings, mpCategory, mpDevFilter, query]);

  const selectedListing =
    marketplaceState.listings[selectedListingId] || storeListings[0] || null;

  const inspectPackageText = async (rawText: string) => {
    try {
      const parsed = await parseAppPackage(rawText);
      setPkgPreview(parsed);
      setPkgError(null);
      setPkgStatus(null);
    } catch (err) {
      setPkgPreview(null);
      setPkgError(err instanceof Error ? err.message : 'Invalid application package.');
    }
  };

  useEffect(() => {
    if (!initialPackagePath) return;
    void sdk.fs
      .readText(initialPackagePath)
      .then((text) => inspectPackageText(text))
      .catch((err) => {
        setPkgError(err instanceof Error ? err.message : 'Failed to read package from VFS.');
      });
  }, [initialPackagePath, sdk.fs]);

  const renderPermissionMatrix = (rec: InstalledAppRecord) => {
    const perms = sdk.system?.permissions?.getAppPermissions(rec.manifest) || [];
    if (perms.length === 0) {
      return <div style={{ color: 'var(--tb-text-muted)', fontSize: 12 }}>No special permissions declared.</div>;
    }
    const isSystem = rec.manifest.class === 'system';

    return (
      <div className="tb-app-list" style={{ gap: 6 }}>
        {perms.map((item) => (
          <div
            key={item.permission}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '8px 10px',
              border: '1px solid var(--tb-border)',
              borderRadius: 'var(--tb-radius-sm)',
              background: 'var(--tb-surface-alt)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600 }}>{item.meta.label}</span>
                <Badge>{item.permission}</Badge>
                <Badge tone={item.meta.risk === 'high' ? 'warn' : 'neutral'}>{item.meta.risk}</Badge>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                {item.meta.description}
              </div>
            </div>

            {isSystem ? (
              <Badge tone="ok">System Granted</Badge>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Button
                  size="sm"
                  variant={item.status === 'granted' ? 'primary' : 'default'}
                  onClick={() =>
                    sdk.system?.setPermissionGrant?.(
                      rec.manifest.id,
                      item.permission as AppPermission,
                      'granted',
                    )
                  }
                >
                  Allow
                </Button>
                <Button
                  size="sm"
                  variant={item.status === 'denied' ? 'danger' : 'default'}
                  onClick={() =>
                    sdk.system?.setPermissionGrant?.(
                      rec.manifest.id,
                      item.permission as AppPermission,
                      'denied',
                    )
                  }
                >
                  Deny
                </Button>
                <Button
                  size="sm"
                  variant={item.status === 'prompt' ? 'primary' : 'ghost'}
                  onClick={() =>
                    sdk.system?.permissions?.revokePermission(
                      rec.manifest.id,
                      item.permission as AppPermission,
                    )
                  }
                >
                  Ask
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="tb-app">
      <div className="tb-app-tabs" role="tablist" aria-label="Application Manager sections">
        {(
          [
            { id: 'installed', label: `Installed (${Object.keys(registryState).length})` },
            { id: 'store', label: `Store (${Object.keys(marketplaceState.listings).length})` },
            { id: 'package', label: 'Install Package' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tb-app-tab ${tab === item.id ? 'is-active' : ''}`.trim()}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}

        {tab !== 'package' ? (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center' }}>
            <Input
              placeholder="Search applications..."
              aria-label="Search applications"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ width: 190, height: 24 }}
            />
          </div>
        ) : null}
      </div>

      {tab === 'installed' ? (
        <div className="tb-app-split">
          <aside className="tb-app-sidebar" style={{ width: 240 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, paddingBottom: 6 }}>
              {(['all', 'system', 'community', 'private'] as const).map((cls) => (
                <Button
                  key={cls}
                  size="sm"
                  variant={classFilter === cls ? 'primary' : 'default'}
                  onClick={() => setClassFilter(cls)}
                >
                  {cls[0]!.toUpperCase() + cls.slice(1)}
                </Button>
              ))}
            </div>
            <div className="tb-app-list">
              {installedList.map((rec) => (
                <button
                  key={rec.manifest.id}
                  type="button"
                  className={`tb-app-list-item ${selectedRecord?.manifest.id === rec.manifest.id ? 'is-selected' : ''}`.trim()}
                  onClick={() => setSelectedAppId(rec.manifest.id)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <AppIconView icon={rec.manifest.icon} size={15} />
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {rec.manifest.name}
                    </span>
                  </span>
                  <Badge>{rec.enabled ? rec.manifest.class : 'disabled'}</Badge>
                </button>
              ))}
            </div>
          </aside>

          <div className="tb-app-main" style={{ padding: 16, gap: 16 }}>
            {selectedRecord ? (
              <>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    borderBottom: '1px solid var(--tb-border)',
                    paddingBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <AppIconView icon={selectedRecord.manifest.icon} size={28} />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                          {selectedRecord.manifest.name}
                        </h2>
                        <Badge>{selectedRecord.manifest.class}</Badge>
                        <Badge>v{selectedRecord.manifest.version}</Badge>
                        {!selectedRecord.enabled ? <Badge tone="warn">Disabled</Badge> : null}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', marginTop: 2 }}>
                        {selectedRecord.manifest.id} · {selectedRecord.manifest.developer.name}
                        {selectedRecord.manifest.developer.verified ? ' (Verified)' : ''} ·{' '}
                        {selectedRecord.manifest.runtime.mode}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!selectedRecord.enabled}
                      onClick={() => void sdk.system?.launchApp?.(selectedRecord.manifest.id)}
                    >
                      Open
                    </Button>
                    {selectedRecord.manifest.class !== 'system' ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() =>
                            void sdk.system?.setAppEnabled?.(
                              selectedRecord.manifest.id,
                              !selectedRecord.enabled,
                            )
                          }
                        >
                          {selectedRecord.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setUninstallConfirmId(selectedRecord.manifest.id)}
                        >
                          Uninstall
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>

                <p style={{ margin: 0, color: 'var(--tb-text-secondary)' }}>
                  {selectedRecord.manifest.description}
                </p>

                <div>
                  <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                    Permissions
                  </div>
                  {renderPermissionMatrix(selectedRecord)}
                </div>

                {selectedRecord.versionHistory.length > 0 ? (
                  <div>
                    <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                      Version Rollback
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selectedRecord.versionHistory.map((h) => (
                        <Button
                          key={h.version}
                          size="sm"
                          onClick={() =>
                            void sdk.system?.rollbackPackage?.(selectedRecord.manifest.id, h.version)
                          }
                        >
                          Roll back to v{h.version}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {appStorage ? (
                  <div className="tb-settings-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ fontWeight: 600 }}>Isolated App Storage</span>
                      <span>
                        {appStorage.keyCount} keys · {formatBytes(appStorage.bytesUsed)} /{' '}
                        {formatBytes(appStorage.maxBytes)}
                      </span>
                    </div>
                    <div className="tb-meter">
                      <div
                        className="tb-meter-fill"
                        style={{
                          width: `${Math.min(100, Math.round((appStorage.bytesUsed / Math.max(1, appStorage.maxBytes)) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="tb-app-empty">Select an installed application to inspect details.</div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'store' ? (
        <div className="tb-app-main" style={{ padding: 16, gap: 16 }}>
          {storeDetailId && selectedListing && selectedListing.appId === storeDetailId ? (
            (() => {
              const isInstalled = Boolean(registryState[selectedListing.appId]);
              const isPinned = settingsState.pinnedApps.includes(selectedListing.appId);
              const avg = sdk.system?.marketplace?.getAverageRating(selectedListing.appId) || {
                average: 0,
                count: 0,
              };
              return (
                <div className="tb-store-detail">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setStoreDetailId(null);
                        setMpFeedback(null);
                      }}
                    >
                      <Icon name="arrowLeft" size={13} />
                      <span>Back to Store</span>
                    </Button>
                  </div>

                  <div className="tb-store-hero">
                    <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0, flex: 1 }}>
                      <div className="tb-store-hero-icon">
                        <AppIconView icon={selectedListing.manifest.icon} size={30} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h2 className="tb-truncate" style={{ margin: 0, fontSize: 18, fontWeight: 600 }} title={selectedListing.manifest.name}>
                            {selectedListing.manifest.name}
                          </h2>
                          <Badge>v{selectedListing.manifest.version}</Badge>
                          <Badge>
                            {selectedListing.pricing.model === 'free'
                              ? 'Free'
                              : `${(selectedListing.pricing.amountMinorUnits / 100).toFixed(2)} ${selectedListing.pricing.currency}`}
                          </Badge>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--tb-text-muted)', marginTop: 3 }}>
                          {selectedListing.manifest.developer.name}
                          {selectedListing.manifest.developer.verified ? ' · Verified' : ''} ·{' '}
                          {selectedListing.manifest.category} ·{' '}
                          {avg.count > 0 ? `${avg.average}/5 (${avg.count})` : 'No ratings yet'}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
                      {isInstalled ? (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => void sdk.system?.launchApp?.(selectedListing.appId)}
                          >
                            Open
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.settings?.toggleDockPin(selectedListing.appId)}
                          >
                            {isPinned ? 'Unpin from Dock' : 'Pin to Dock'}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setUninstallConfirmId(selectedListing.appId)}
                          >
                            Uninstall
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={async () => {
                            await sdk.system?.installPackage?.(
                              selectedListing.manifest,
                              selectedListing.source,
                            );
                            await sdk.notifications.send({
                              title: `Installed ${selectedListing.manifest.name}`,
                              body: 'Ready to launch from Application Launcher or Pin to Dock.',
                            });
                          }}
                        >
                          Install
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="tb-app-tabs" role="tablist" aria-label="Application detail sections" style={{ padding: 0, background: 'transparent' }}>
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        { id: 'permissions', label: `Permissions (${selectedListing.manifest.permissions.length})` },
                        { id: 'reviews', label: `Reviews (${selectedListing.reviews.length})` },
                      ] as const
                    ).map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        role="tab"
                        aria-selected={storeDetailSection === sec.id}
                        className={`tb-app-tab ${storeDetailSection === sec.id ? 'is-active' : ''}`.trim()}
                        onClick={() => setStoreDetailSection(sec.id)}
                      >
                        {sec.label}
                      </button>
                    ))}
                  </div>

                  {storeDetailSection === 'overview' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: 'var(--tb-text)' }}>
                        {selectedListing.manifest.description}
                      </p>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                        Installing Store applications and creating Private apps are free. Publishing to
                        the Store requires a Developer License.
                      </div>
                      <div className="tb-settings-card">
                        <div style={{ fontWeight: 600 }}>Version History</div>
                        {selectedListing.changelog.map((c, idx) => (
                          <div key={`${c.version}-${idx}`} style={{ fontSize: 12 }}>
                            <strong>v{c.version}</strong> ({c.date}) — {c.summary}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {storeDetailSection === 'permissions' ? (
                    <div className="tb-settings-card">
                      <div style={{ fontWeight: 600 }}>Declared Runtime Permissions</div>
                      {selectedListing.manifest.permissions.length === 0 ? (
                        <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                          This application requests no elevated permissions.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {selectedListing.manifest.permissions.map((p) => (
                            <Badge key={p}>{p}</Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {storeDetailSection === 'reviews' ? (
                    <div className="tb-settings-card">
                      <div style={{ fontWeight: 600 }}>Reviews & Rating</div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <select
                          aria-label="Review rating"
                          value={reviewRating}
                          onChange={(e) => setReviewRating(Number(e.target.value))}
                          style={{
                            height: 28,
                            border: '1px solid var(--tb-border)',
                            borderRadius: 'var(--tb-radius-sm)',
                            background: 'var(--tb-surface)',
                            color: 'var(--tb-text)',
                            paddingInline: 6,
                          }}
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} / 5
                            </option>
                          ))}
                        </select>
                        <Input
                          placeholder="Write a concise review..."
                          aria-label="Review comment"
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <Button
                          size="sm"
                          onClick={() => {
                            if (!reviewComment.trim()) return;
                            sdk.system?.marketplace?.addReview(selectedListing.appId, {
                              author: sdk.system?.auth?.store.getState().user?.displayName || 'Local User',
                              rating: reviewRating,
                              comment: reviewComment,
                            });
                            setReviewComment('');
                            setMpFeedback('Review published.');
                          }}
                        >
                          Submit Review
                        </Button>
                      </div>

                      {selectedListing.reviews.map((rev) => (
                        <div
                          key={rev.id}
                          style={{
                            paddingTop: 6,
                            borderTop: '1px solid var(--tb-border-subtle)',
                            fontSize: 12,
                          }}
                        >
                          <strong>{rev.author}</strong> · {rev.rating}/5 — {rev.comment}
                        </div>
                      ))}

                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <Input
                          placeholder="Report an issue with this listing..."
                          aria-label="Report reason"
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <Button
                          size="sm"
                          onClick={() => {
                            if (!reportReason.trim()) return;
                            sdk.system?.marketplace?.reportListing(
                              selectedListing.appId,
                              reportReason,
                            );
                            setReportReason('');
                            setMpFeedback('Report recorded.');
                          }}
                        >
                          Report
                        </Button>
                      </div>
                      {mpFeedback ? <Badge tone="ok">{mpFeedback}</Badge> : null}
                    </div>
                  ) : null}
                </div>
              );
            })()
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {['all', 'productivity', 'development', 'files', 'utilities'].map((cat) => (
                    <Button
                      key={cat}
                      size="sm"
                      variant={mpCategory === cat ? 'primary' : 'ghost'}
                      onClick={() => setMpCategory(cat)}
                    >
                      {cat[0]!.toUpperCase() + cat.slice(1)}
                    </Button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button
                    size="sm"
                    variant={mpDevFilter === 'all' ? 'default' : 'ghost'}
                    onClick={() => setMpDevFilter('all')}
                  >
                    All Publishers
                  </Button>
                  <Button
                    size="sm"
                    variant={mpDevFilter === 'madselkie' ? 'default' : 'ghost'}
                    onClick={() => setMpDevFilter('madselkie')}
                  >
                    by madselkie
                  </Button>
                </div>
              </div>

              {storeListings.length === 0 ? (
                <div className="tb-app-empty">No matching Store applications.</div>
              ) : (
                <div className="tb-store-grid">
                  {storeListings.map((item) => {
                    const isInstalled = Boolean(registryState[item.appId]);
                    return (
                      <button
                        key={item.appId}
                        type="button"
                        className="tb-store-card"
                        onClick={() => {
                          setSelectedListingId(item.appId);
                          setStoreDetailId(item.appId);
                          setStoreDetailSection('overview');
                          setMpFeedback(null);
                        }}
                      >
                        <div className="tb-store-card-head">
                          <div className="tb-store-card-icon">
                            <AppIconView icon={item.manifest.icon} size={22} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="tb-store-card-title" title={item.manifest.name}>
                              {item.manifest.name}
                            </div>
                            <div className="tb-store-card-dev" title={item.manifest.developer.name}>
                              {item.manifest.developer.name}
                            </div>
                          </div>
                          <Badge tone={isInstalled ? 'ok' : 'neutral'}>
                            {isInstalled ? 'Installed' : `v${item.manifest.version}`}
                          </Badge>
                        </div>
                        <div className="tb-store-card-desc">{item.manifest.description}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {tab === 'package' ? (
        <div className="tb-app-main" style={{ padding: 16, gap: 12 }}>
          <div className="tb-settings-card">
            <div style={{ fontWeight: 600 }}>Install .tbapp Application Package</div>
            <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
              Every package is verified for strict schema compliance, sandbox isolation, and SHA-256
              integrity before installation.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Input
                placeholder="/home/Projects/my-app.tbapp"
                aria-label="VFS package path"
                value={vfsPkgPath}
                onChange={(e) => setVfsPkgPath(e.target.value)}
                style={{ flex: 1, minWidth: 220 }}
              />
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    const text = await sdk.fs.readText(vfsPkgPath.trim());
                    await inspectPackageText(text);
                  } catch (err) {
                    setPkgError(
                      err instanceof Error ? err.message : 'Unable to read file from VFS.',
                    );
                  }
                }}
              >
                Load from VFS
              </Button>
              <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                Upload .tbapp File
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".tbapp,.json"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  await inspectPackageText(await file.text());
                }}
              />
            </div>

            {pkgError ? <Badge tone="danger">{pkgError}</Badge> : null}
            {pkgStatus ? <Badge tone="ok">{pkgStatus}</Badge> : null}
          </div>

          {pkgPreview ? (
            <div className="tb-settings-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="shield" size={16} />
                  <strong>{pkgPreview.manifest.name}</strong>
                  <Badge>v{pkgPreview.manifest.version}</Badge>
                  <Badge>{pkgPreview.manifest.class}</Badge>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const exists = Boolean(registryState[pkgPreview.manifest.id]);
                    if (exists && sdk.system?.updatePackage) {
                      await sdk.system.updatePackage(
                        pkgPreview.manifest.id,
                        pkgPreview.manifest,
                        pkgPreview.source,
                      );
                    } else if (sdk.system?.installPackage) {
                      await sdk.system.installPackage(pkgPreview.manifest, pkgPreview.source);
                    }
                    setPkgStatus(`Installed ${pkgPreview.manifest.name} (${pkgPreview.manifest.id}).`);
                    setSelectedAppId(pkgPreview.manifest.id);
                  }}
                >
                  {registryState[pkgPreview.manifest.id] ? 'Update Package' : 'Install Package'}
                </Button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                {pkgPreview.manifest.description}
              </div>
              <div className="tb-app-kv-row">
                <span>SHA-256 Digest</span>
                <span style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11 }}>
                  {pkgPreview.integrity}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {pkgPreview.manifest.permissions.map((p) => (
                  <Badge key={p}>{p}</Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={Boolean(uninstallConfirmId)}
        title="Uninstall Application"
        onClose={() => setUninstallConfirmId(null)}
        footer={
          <>
            <Button onClick={() => setUninstallConfirmId(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!uninstallConfirmId) return;
                await sdk.system?.uninstallApp?.(uninstallConfirmId);
                setUninstallConfirmId(null);
              }}
            >
              Uninstall
            </Button>
          </>
        }
      >
        <p>
          Remove <strong>{uninstallConfirmId}</strong> and clear its isolated storage and
          permissions?
        </p>
      </Dialog>
    </div>
  );
}
