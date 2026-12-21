import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input, SelectMenu } from '@design/index';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { AppClass, AppPermission, InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { parseAppPackage } from '@runtime/packaging';
import { PERMISSION_META } from '@runtime/permissions';
import { isBuiltinRebirthStoreTool } from '@runtime/store-catalog';
import { AppIconView } from '@shell/AppIconView';
import type { ToolboxSDK } from '@sdk/types';
import { formatBytes } from '../shared/format';
import { DeveloperPluginsStoreView } from '../shared/DeveloperPluginsStoreView';
import { useOptionalStore } from '../shared/useExternalStore';
import { preloadLegacyTool } from '../store-tools/legacy-tool-registry';

import { DEFAULT_SETTINGS, type EnvironmentSettings } from '@kernel/settings/settings-service';

type TabId = 'installed' | 'store' | 'plugins' | 'package';
type ClassFilter = 'all' | AppClass;
type StoreFilter = 'all' | 'madselkie' | 'community' | 'installed' | 'updates';
type StoreSort = 'name' | 'updated' | 'downloads' | 'rating';

const STORE_CATEGORIES = [
  'all',
  'productivity',
  'development',
  'files',
  'media',
  'communication',
  'utilities',
  'experiments',
] as const;

function compareSemver(a: string, b: string): number {
  const pa = a.split('-')[0]!.split('.').map((n) => Number(n) || 0);
  const pb = b.split('-')[0]!.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a === b ? 0 : a.localeCompare(b);
}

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
    : sdk.app.launchArgs?.tab === 'plugins'
      ? 'plugins'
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
  const [mpDevFilter, setMpDevFilter] = useState<StoreFilter>('all');
  const [mpSort, setMpSort] = useState<StoreSort>('name');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reportReason, setReportReason] = useState('');
  const [mpFeedback, setMpFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
        setStoreDetailId(targetId);
        setStoreDetailSection('overview');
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

  const updatesAvailableCount = useMemo(() => {
    return Object.values(marketplaceState.listings).filter((item) => {
      const installed = registryState[item.appId];
      return installed && compareSemver(item.manifest.version, installed.manifest.version) > 0;
    }).length;
  }, [marketplaceState.listings, registryState]);

  const storeListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(marketplaceState.listings)
      .filter((item) => {
        if (mpCategory !== 'all' && item.manifest.category !== mpCategory) return false;
        const installed = registryState[item.appId];
        if (mpDevFilter === 'madselkie' && item.manifest.developer.id !== 'madselkie') return false;
        if (mpDevFilter === 'community' && item.manifest.developer.id === 'madselkie') return false;
        if (mpDevFilter === 'installed' && !installed) return false;
        if (
          mpDevFilter === 'updates' &&
          (!installed || compareSemver(item.manifest.version, installed.manifest.version) <= 0)
        ) {
          return false;
        }
        if (!q) return true;
        return `${item.manifest.name} ${item.manifest.description} ${item.manifest.developer.name} ${item.appId}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (mpSort === 'updated') return (b.updatedAt || 0) - (a.updatedAt || 0);
        if (mpSort === 'downloads') return (b.downloads || 0) - (a.downloads || 0);
        if (mpSort === 'rating') {
          const ra = sdk.system?.marketplace?.getAverageRating(a.appId).average ?? 0;
          const rb = sdk.system?.marketplace?.getAverageRating(b.appId).average ?? 0;
          if (rb !== ra) return rb - ra;
        }
        return a.manifest.name.localeCompare(b.manifest.name);
      });
  }, [marketplaceState.listings, mpCategory, mpDevFilter, mpSort, query, registryState, sdk.system?.marketplace]);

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
      <div className="tb-app-tabs" role="tablist" aria-label="Tools Manager sections">
        {(
          [
            { id: 'installed', label: `Installed (${Object.keys(registryState).length})` },
            { id: 'store', label: `Tools Store (${Object.keys(marketplaceState.listings).length})` },
            { id: 'plugins', label: `Developer Plugins (${sdk.system?.plugins?.listCatalog().length ?? 0})` },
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
                      {selectedRecord.versionHistory.map((h, idx) => (
                        <Button
                          key={h.snapshotId || `${h.version}-${h.updatedAt}-${idx}`}
                          size="sm"
                          onClick={async () => {
                            setActionError(null);
                            try {
                              await sdk.system?.rollbackPackage?.(
                                selectedRecord.manifest.id,
                                h.snapshotId || h.version,
                              );
                            } catch (err) {
                              setActionError(
                                err instanceof Error ? err.message : 'Rollback failed.',
                              );
                            }
                          }}
                        >
                          Roll back to v{h.version}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {actionError ? <Badge tone="danger">{actionError}</Badge> : null}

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
              const installedRec = registryState[selectedListing.appId];
              const isInstalled = Boolean(installedRec);
              const hasUpdate = Boolean(
                installedRec &&
                  compareSemver(selectedListing.manifest.version, installedRec.manifest.version) > 0,
              );
              const isEditableInStudio = !isBuiltinRebirthStoreTool(selectedListing.manifest);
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
                        setActionError(null);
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
                          {hasUpdate ? <Badge tone="warn">Update available</Badge> : null}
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
                          {selectedListing.downloads || 0} install{selectedListing.downloads === 1 ? '' : 's'} ·{' '}
                          {avg.count > 0 ? `${avg.average}/5 (${avg.count})` : 'No ratings yet'}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
                      {isInstalled ? (
                        <>
                          {hasUpdate ? (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={async () => {
                                setActionError(null);
                                try {
                                  await sdk.system?.updatePackage?.(
                                    selectedListing.appId,
                                    selectedListing.manifest,
                                    selectedListing.source,
                                  );
                                  setMpFeedback(`Updated to v${selectedListing.manifest.version}.`);
                                } catch (err) {
                                  setActionError(
                                    err instanceof Error ? err.message : 'Update failed.',
                                  );
                                }
                              }}
                            >
                              Update to v{selectedListing.manifest.version}
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant={hasUpdate ? 'default' : 'primary'}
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
                          {isEditableInStudio ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                void sdk.system?.launchApp?.('com.toolbox.studio', {
                                  loadAppId: selectedListing.appId,
                                })
                              }
                            >
                              Edit in Studio
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setUninstallConfirmId(selectedListing.appId)}
                          >
                            Uninstall
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            onMouseEnter={() => void preloadLegacyTool(selectedListing.appId)}
                            onClick={async () => {
                              setActionError(null);
                              try {
                                await Promise.all([
                                  sdk.system?.installPackage?.(
                                    selectedListing.manifest,
                                    selectedListing.source,
                                  ),
                                  preloadLegacyTool(selectedListing.appId),
                                ]);
                                sdk.system?.marketplace?.recordDownload(selectedListing.appId);
                                await sdk.notifications.send({
                                  title: `Installed ${selectedListing.manifest.name}`,
                                  body: 'Ready to launch right now.',
                                });
                              } catch (err) {
                                setActionError(
                                  err instanceof Error ? err.message : 'Installation failed.',
                                );
                              }
                            }}
                          >
                            Install
                          </Button>
                          {isEditableInStudio ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                void sdk.system?.launchApp?.('com.toolbox.studio', {
                                  loadAppId: selectedListing.appId,
                                })
                              }
                            >
                              Inspect in Studio
                            </Button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                  {actionError ? <Badge tone="danger">{actionError}</Badge> : null}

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
                        All Store apps, private tools, and local publishing in Developer Studio are available right in your workspace.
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
                    <div className="tb-settings-card" style={{ gap: 8 }}>
                      <div style={{ fontWeight: 600 }}>Declared Runtime Permissions</div>
                      {selectedListing.manifest.permissions.length === 0 ? (
                        <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                          This application requests no elevated permissions.
                        </div>
                      ) : (
                        <div className="tb-app-list" style={{ gap: 6 }}>
                          {selectedListing.manifest.permissions.map((p) => {
                            const meta = PERMISSION_META[p];
                            return (
                              <div
                                key={p}
                                style={{
                                  padding: '6px 9px',
                                  border: '1px solid var(--tb-border-subtle)',
                                  borderRadius: 'var(--tb-radius-sm)',
                                  background: 'var(--tb-surface)',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <strong style={{ fontSize: 12 }}>{meta?.label || p}</strong>
                                  <Badge>{p}</Badge>
                                  {meta ? (
                                    <Badge tone={meta.risk === 'high' ? 'danger' : meta.risk === 'medium' ? 'warn' : 'neutral'}>
                                      {meta.risk}
                                    </Badge>
                                  ) : null}
                                </div>
                                {meta ? (
                                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                                    {meta.description}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {selectedListing.manifest.networkAllowlist?.length ? (
                        <div style={{ marginTop: 4 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>
                            Allowed HTTPS Origins
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {selectedListing.manifest.networkAllowlist.map((origin) => (
                              <Badge key={origin}>{origin}</Badge>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {storeDetailSection === 'reviews' ? (
                    <div className="tb-settings-card">
                      <div style={{ fontWeight: 600 }}>Reviews & Rating</div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <SelectMenu
                          ariaLabel="Review rating"
                          variant="sm"
                          value={String(reviewRating)}
                          options={[5, 4, 3, 2, 1].map((n) => ({
                            value: String(n),
                            label: `${n} / 5`,
                          }))}
                          onChange={(val) => setReviewRating(Number(val))}
                        />
                        <Input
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
                  {STORE_CATEGORIES.map((cat) => (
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
                <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'all', label: 'All Publishers' },
                      { id: 'madselkie', label: 'by madselkie' },
                      { id: 'community', label: 'Community' },
                      { id: 'installed', label: 'Installed' },
                      {
                        id: 'updates',
                        label: updatesAvailableCount > 0 ? `Updates (${updatesAvailableCount})` : 'Updates',
                      },
                    ] as const
                  ).map((flt) => (
                    <Button
                      key={flt.id}
                      size="sm"
                      variant={mpDevFilter === flt.id ? 'default' : 'ghost'}
                      onClick={() => setMpDevFilter(flt.id)}
                    >
                      {flt.label}
                    </Button>
                  ))}
                  <SelectMenu
                    ariaLabel="Sort Store applications"
                    variant="sm"
                    align="right"
                    prefix="Sort:"
                    value={mpSort}
                    options={[
                      { value: 'name', label: 'A–Z' },
                      { value: 'updated', label: 'Recently Updated' },
                      { value: 'downloads', label: 'Most Installed' },
                      { value: 'rating', label: 'Top Rated' },
                    ]}
                    onChange={(val) => setMpSort(val)}
                  />
                </div>
              </div>

              {storeListings.length === 0 ? (
                <div className="tb-app-empty">No matching Store applications.</div>
              ) : (
                <div className="tb-store-grid">
                  {storeListings.map((item) => {
                    const installedRec = registryState[item.appId];
                    const isInstalled = Boolean(installedRec);
                    const hasUpdate = Boolean(
                      installedRec &&
                        compareSemver(item.manifest.version, installedRec.manifest.version) > 0,
                    );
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
                          setActionError(null);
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
                          <Badge tone={hasUpdate ? 'warn' : isInstalled ? 'ok' : 'neutral'}>
                            {hasUpdate ? 'Update' : isInstalled ? 'Installed' : `v${item.manifest.version}`}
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
                    setPkgError(null);
                    try {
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
                      setPkgStatus(
                        `${exists ? 'Updated' : 'Installed'} ${pkgPreview.manifest.name} v${pkgPreview.manifest.version} (${pkgPreview.manifest.id}).`,
                      );
                      setSelectedAppId(pkgPreview.manifest.id);
                    } catch (err) {
                      setPkgError(err instanceof Error ? err.message : 'Package installation failed.');
                    }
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
              <div className="tb-app-list" style={{ gap: 4 }}>
                {pkgPreview.manifest.permissions.map((p) => {
                  const meta = PERMISSION_META[p];
                  return (
                    <div
                      key={p}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 11.5,
                        padding: '4px 8px',
                        border: '1px solid var(--tb-border-subtle)',
                        borderRadius: 'var(--tb-radius-xs)',
                      }}
                    >
                      <span>
                        <strong>{meta?.label || p}</strong> — {meta?.description || p}
                      </span>
                      {meta ? (
                        <Badge tone={meta.risk === 'high' ? 'danger' : meta.risk === 'medium' ? 'warn' : 'neutral'}>
                          {meta.risk}
                        </Badge>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {pkgPreview.manifest.networkAllowlist?.length ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
                  <strong>Allowed Origins:</strong>
                  {pkgPreview.manifest.networkAllowlist.map((o) => (
                    <Badge key={o}>{o}</Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'plugins' ? (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 16 }}>
          <DeveloperPluginsStoreView
            plugins={sdk.system?.plugins}
            query={query}
            onTryInAssistant={(entry) => {
              const starter =
                entry.manifest.id === 'plugin.toolbox.chess-engine'
                  ? 'Play a game of chess'
                  : entry.manifest.id === 'plugin.toolbox.sketch-engine'
                    ? 'Open a sketch canvas'
                    : undefined;
              void sdk.system?.launchApp?.(
                'com.toolbox.assistant',
                starter ? { prompt: starter } : undefined,
              );
            }}
          />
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
                setActionError(null);
                try {
                  await sdk.system?.uninstallApp?.(uninstallConfirmId);
                  setUninstallConfirmId(null);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Uninstall failed.');
                  setUninstallConfirmId(null);
                }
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
