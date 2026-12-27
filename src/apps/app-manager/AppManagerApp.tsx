import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input, SelectMenu } from '@design/index';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { AppClass, AppPermission, InstalledAppRecord } from '@runtime/manifest';
import type { UpdateImpactAssessment } from '@runtime/app-registry';
import { AppPolicyError } from '@runtime/app-policy';
import type { MarketplaceListing } from '@runtime/marketplace';
import { MAX_PACKAGE_BYTES, parseAppPackage } from '@runtime/packaging';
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
type StoreFilter = 'all' | 'madselkie' | 'community' | 'installed' | 'not-installed' | 'updates';
type StoreSort = 'name' | 'updated';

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
    offline: false,
    lastSyncedAt: null,
    etag: null,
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
  const [installedDetailId, setInstalledDetailId] = useState<string | null>(
    typeof sdk.app.launchArgs?.selectedAppId === 'string' && sdk.app.launchArgs.selectedAppId
      ? sdk.app.launchArgs.selectedAppId
      : null,
  );
  const [selectedListingId, setSelectedListingId] = useState<string>(initialStoreAppId);
  const [appStorage, setAppStorage] = useState<AppStorageUsage | null>(null);
  const [uninstallConfirmId, setUninstallConfirmId] = useState<string | null>(null);
  const [forceUninstallConfirmed, setForceUninstallConfirmed] = useState(false);
  const [isUninstalling, setIsUninstalling] = useState(false);
  const [pendingTransition, setPendingTransition] = useState<{
    kind: 'update' | 'rollback';
    appId: string;
    assessment: UpdateImpactAssessment;
    listing?: MarketplaceListing;
    rollbackTarget?: string;
  } | null>(null);
  const [forceTransitionConfirmed, setForceTransitionConfirmed] = useState(false);
  const [isApplyingTransition, setIsApplyingTransition] = useState(false);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const installingIdsRef = useRef<Set<string>>(new Set());
  const uninstallingRef = useRef(false);
  const pkgBusyRef = useRef(false);

  // Store catalog browsing & detail state
  const [storeDetailId, setStoreDetailId] = useState<string | null>(
    typeof sdk.app.launchArgs?.storeAppId === 'string' && sdk.app.launchArgs.storeAppId
      ? sdk.app.launchArgs.storeAppId
      : null,
  );
  const [storeDetailSection, setStoreDetailSection] = useState<'overview' | 'permissions'>('overview');
  const [mpCategory, setMpCategory] = useState('all');
  const [mpDevFilter, setMpDevFilter] = useState<StoreFilter>('all');
  const [mpSort, setMpSort] = useState<StoreSort>('name');
  const [mpFeedback, setMpFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Package installer state
  const [vfsPkgPath, setVfsPkgPath] = useState(initialPackagePath || '');
  const [pkgPreview, setPkgPreview] = useState<Awaited<ReturnType<typeof parseAppPackage>> | null>(
    null,
  );
  const [pkgValidating, setPkgValidating] = useState(false);
  const [pkgInstalling, setPkgInstalling] = useState(false);
  const [pkgDragOver, setPkgDragOver] = useState(false);
  const [pkgError, setPkgError] = useState<string | null>(null);
  const [pkgStatus, setPkgStatus] = useState<string | null>(null);
  const [pkgStoreReplacePrompt, setPkgStoreReplacePrompt] = useState<string | null>(null);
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
        setInstalledDetailId(targetId);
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

  const selectedRecord =
    (installedDetailId ? registryState[installedDetailId] : null) ||
    registryState[selectedAppId] ||
    installedList[0] ||
    null;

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
        if (mpDevFilter === 'not-installed' && installed) return false;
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
        return a.manifest.name.localeCompare(b.manifest.name);
      });
  }, [marketplaceState.listings, mpCategory, mpDevFilter, mpSort, query, registryState]);

  const handleLaunchApp = async (appId: string, args?: Record<string, unknown>) => {
    setActionError(null);
    try {
      await sdk.system?.launchApp?.(appId, args);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to open application.');
    }
  };

  const handleInstallListing = async (listing: MarketplaceListing) => {
    const id = listing.appId;
    if (installingIdsRef.current.has(id) || registryState[id]) return;
    installingIdsRef.current.add(id);
    setBusyAppId(id);
    setActionError(null);
    setMpFeedback(null);
    try {
      await Promise.all([
        sdk.system?.installPackage?.(listing.manifest, listing.source, {
          installSource: isBuiltinRebirthStoreTool(listing.manifest)
            ? 'store-builtin'
            : 'store-remote',
        }),
        preloadLegacyTool(id),
      ]);
      setMpFeedback(`Installed ${listing.manifest.name}.`);
      await sdk.notifications.send({
        title: `Installed ${listing.manifest.name}`,
        body: 'Ready to launch right now.',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Installation failed.');
    } finally {
      installingIdsRef.current.delete(id);
      setBusyAppId((cur) => (cur === id ? null : cur));
    }
  };

  const selectedListing =
    marketplaceState.listings[selectedListingId] || storeListings[0] || null;

  const inspectPackageFile = async (file: File) => {
    if (pkgBusyRef.current) return;
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.tbapp') && !lowerName.endsWith('.json')) {
      setPkgPreview(null);
      setPkgError('Unsupported file format. Only .tbapp and .json package files are accepted.');
      return;
    }
    if (file.size === 0) {
      setPkgPreview(null);
      setPkgError('Package file is empty.');
      return;
    }
    if (file.size > MAX_PACKAGE_BYTES) {
      setPkgPreview(null);
      setPkgError(
        `Package exceeds maximum allowed size (${Math.round(MAX_PACKAGE_BYTES / (1024 * 1024))} MB).`,
      );
      return;
    }
    await inspectPackageText(await file.text());
  };

  const inspectPackageText = async (rawText: string) => {
    if (pkgBusyRef.current) return;
    pkgBusyRef.current = true;
    setPkgValidating(true);
    setPkgError(null);
    setPkgStatus(null);
    setPkgStoreReplacePrompt(null);
    try {
      const parsed = await parseAppPackage(rawText);
      setPkgPreview(parsed);
    } catch (err) {
      setPkgPreview(null);
      setPkgError(err instanceof Error ? err.message : 'Invalid application package.');
    } finally {
      pkgBusyRef.current = false;
      setPkgValidating(false);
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

  const uninstallImpact = useMemo(() => {
    if (!uninstallConfirmId) return null;
    return sdk.system?.getUninstallImpact?.(uninstallConfirmId) ?? {
      canUninstallWithoutForce: true,
      dependents: [],
    };
  }, [uninstallConfirmId, registryState, sdk.system]);

  useEffect(() => {
    setForceUninstallConfirmed(false);
  }, [uninstallConfirmId]);

  useEffect(() => {
    setForceTransitionConfirmed(false);
  }, [pendingTransition]);

  const applyPendingTransition = async (force = false) => {
    if (!pendingTransition || isApplyingTransition) return;
    setIsApplyingTransition(true);
    setActionError(null);
    try {
      if (pendingTransition.kind === 'update' && pendingTransition.listing) {
        await sdk.system?.updatePackage?.(
          pendingTransition.appId,
          pendingTransition.listing.manifest,
          pendingTransition.listing.source,
          {
            installSource: isBuiltinRebirthStoreTool(pendingTransition.listing.manifest)
              ? 'store-builtin'
              : 'store-remote',
            force,
          },
        );
        setMpFeedback(
          force
            ? `Force updated to v${pendingTransition.assessment.targetVersion}. Affected dependent apps remain installed.`
            : `Updated to v${pendingTransition.assessment.targetVersion}.`,
        );
      } else if (pendingTransition.kind === 'rollback' && pendingTransition.rollbackTarget) {
        await sdk.system?.rollbackPackage?.(
          pendingTransition.appId,
          pendingTransition.rollbackTarget,
          force ? { force: true } : undefined,
        );
        setMpFeedback(
          force
            ? `Force rolled back to v${pendingTransition.assessment.targetVersion}. Affected dependent apps remain installed.`
            : `Rolled back to v${pendingTransition.assessment.targetVersion}.`,
        );
      }
      setPendingTransition(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Operation failed.');
      setPendingTransition(null);
    } finally {
      setIsApplyingTransition(false);
    }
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
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Input
              type="search"
              placeholder="Search tools…"
              aria-label="Search applications"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              style={{ width: 200, height: 26 }}
            />
          </div>
        ) : null}
      </div>

      {tab === 'installed' ? (
        <div className="tb-app-main tb-tm-pane" style={{ padding: 16, gap: 14 }}>
          {installedDetailId && selectedRecord && selectedRecord.manifest.id === installedDetailId ? (
            <div className="tb-store-detail">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setInstalledDetailId(null);
                    setActionError(null);
                  }}
                >
                  <Icon name="arrowLeft" size={13} />
                  <span>Back to Installed</span>
                </Button>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap',
                  borderBottom: '1px solid var(--tb-border)',
                  paddingBottom: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <div className="tb-store-hero-icon">
                    <AppIconView appId={selectedRecord.manifest.id} icon={selectedRecord.manifest.icon} size={28} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                        {selectedRecord.manifest.name}
                      </h2>
                      <Badge>{selectedRecord.manifest.class}</Badge>
                      <Badge>v{selectedRecord.manifest.version}</Badge>
                      <Badge tone={selectedRecord.enabled ? 'ok' : 'warn'}>
                        {selectedRecord.enabled ? 'Installed' : 'Disabled'}
                      </Badge>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', marginTop: 3 }}>
                      {selectedRecord.manifest.developer.name}
                      {selectedRecord.manifest.developer.verified ? ' · Verified' : ''} ·{' '}
                      {selectedRecord.manifest.id} · {selectedRecord.manifest.runtime.mode}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!selectedRecord.enabled}
                    onClick={() => void handleLaunchApp(selectedRecord.manifest.id)}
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

              <p style={{ margin: 0, color: 'var(--tb-text-secondary)', lineHeight: 1.55 }}>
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
                          const targetKey = h.snapshotId || h.version;
                          try {
                            const assessment = sdk.system?.assessRollbackImpact?.(
                              selectedRecord.manifest.id,
                              targetKey,
                            );
                            if (
                              assessment &&
                              (!assessment.canApplyWithoutForce ||
                                assessment.permissionDelta.added.length > 0 ||
                                assessment.permissionDelta.removed.length > 0)
                            ) {
                              setPendingTransition({
                                kind: 'rollback',
                                appId: selectedRecord.manifest.id,
                                assessment,
                                rollbackTarget: targetKey,
                              });
                              return;
                            }
                            await sdk.system?.rollbackPackage?.(
                              selectedRecord.manifest.id,
                              targetKey,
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
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {(['all', 'system', 'community', 'private'] as const).map((cls) => (
                    <Button
                      key={cls}
                      size="sm"
                      variant={classFilter === cls ? 'primary' : 'ghost'}
                      onClick={() => setClassFilter(cls)}
                    >
                      {cls[0]!.toUpperCase() + cls.slice(1)}
                    </Button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--tb-text-muted)' }}>
                  <span>
                    {installedList.length} tool{installedList.length === 1 ? '' : 's'}
                  </span>
                  {query || classFilter !== 'all' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setQuery('');
                        setClassFilter('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </div>
              </div>

              {actionError ? <Badge tone="danger">{actionError}</Badge> : null}
              {mpFeedback ? <Badge tone="ok">{mpFeedback}</Badge> : null}

              {installedList.length === 0 ? (
                <div className="tb-tm-empty">
                  <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--tb-text)' }}>
                    {query || classFilter !== 'all'
                      ? 'No installed tools match your current filter.'
                      : 'No tools installed yet.'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
                    Browse the Tools Store to discover and install utilities into your workspace.
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {query || classFilter !== 'all' ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setQuery('');
                          setClassFilter('all');
                        }}
                      >
                        Clear Filters
                      </Button>
                    ) : null}
                    <Button size="sm" variant="primary" onClick={() => setTab('store')}>
                      Browse Tools Store
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="tb-store-grid">
                  {installedList.map((rec) => (
                    <div
                      key={rec.manifest.id}
                      className="tb-store-card tb-tm-card"
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedAppId(rec.manifest.id);
                        setInstalledDetailId(rec.manifest.id);
                        setActionError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedAppId(rec.manifest.id);
                          setInstalledDetailId(rec.manifest.id);
                        }
                      }}
                    >
                      <div className="tb-store-card-head">
                        <div className="tb-store-card-icon">
                          <AppIconView appId={rec.manifest.id} icon={rec.manifest.icon} size={22} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="tb-store-card-title" title={rec.manifest.name}>
                            {rec.manifest.name}
                          </div>
                          <div className="tb-store-card-dev" title={rec.manifest.developer.name}>
                            {rec.manifest.developer.name} · v{rec.manifest.version}
                          </div>
                        </div>
                        <Badge tone={rec.enabled ? 'ok' : 'warn'}>
                          {rec.enabled ? 'Installed' : 'Disabled'}
                        </Badge>
                      </div>
                      <div className="tb-store-card-desc">{rec.manifest.description}</div>
                      <div className="tb-tm-card-foot">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!rec.enabled}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleLaunchApp(rec.manifest.id);
                          }}
                        >
                          Open
                        </Button>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAppId(rec.manifest.id);
                              setInstalledDetailId(rec.manifest.id);
                            }}
                          >
                            Details
                          </Button>
                          {rec.manifest.class !== 'system' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={(e) => {
                                e.stopPropagation();
                                setUninstallConfirmId(rec.manifest.id);
                              }}
                            >
                              Uninstall
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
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
                        <AppIconView appId={selectedListing.appId} icon={selectedListing.manifest.icon} size={30} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h2 className="tb-truncate" style={{ margin: 0, fontSize: 18, fontWeight: 600 }} title={selectedListing.manifest.name}>
                            {selectedListing.manifest.name}
                          </h2>
                          <Badge>v{selectedListing.manifest.version}</Badge>
                          {selectedListing.deprecated ? <Badge tone="warn">Deprecated</Badge> : null}
                          {hasUpdate ? <Badge tone="warn">Update available</Badge> : null}
                          {isInstalled ? <Badge tone="ok">Installed</Badge> : null}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--tb-text-muted)', marginTop: 3 }}>
                          {selectedListing.manifest.developer.name}
                          {selectedListing.manifest.developer.verified ? ' · Verified' : ''} ·{' '}
                          {selectedListing.manifest.category} · {selectedListing.appId}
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
                                const installSource = isBuiltinRebirthStoreTool(
                                  selectedListing.manifest,
                                )
                                  ? ('store-builtin' as const)
                                  : ('store-remote' as const);
                                try {
                                  const assessment = sdk.system?.assessUpdateImpact?.(
                                    selectedListing.appId,
                                    selectedListing.manifest,
                                    { installSource },
                                  );
                                  if (
                                    assessment &&
                                    (!assessment.canApplyWithoutForce ||
                                      assessment.permissionDelta.added.length > 0 ||
                                      assessment.permissionDelta.removed.length > 0)
                                  ) {
                                    setPendingTransition({
                                      kind: 'update',
                                      appId: selectedListing.appId,
                                      assessment,
                                      listing: selectedListing,
                                    });
                                    return;
                                  }
                                  await sdk.system?.updatePackage?.(
                                    selectedListing.appId,
                                    selectedListing.manifest,
                                    selectedListing.source,
                                    { installSource },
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
                            onClick={() => void handleLaunchApp(selectedListing.appId)}
                          >
                            Open
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.settings?.toggleDockPin(selectedListing.appId)}
                          >
                            {isPinned ? 'Unpin from Dock' : 'Pin to Dock'}
                          </Button>
                          {isEditableInStudio && sdk.system?.entitlements?.can('dev.studio.local') ? (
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
                            disabled={busyAppId === selectedListing.appId}
                            onMouseEnter={() => void preloadLegacyTool(selectedListing.appId)}
                            onClick={() => void handleInstallListing(selectedListing)}
                          >
                            {busyAppId === selectedListing.appId ? 'Installing…' : 'Install'}
                          </Button>
                          {isEditableInStudio && sdk.system?.entitlements?.can('dev.studio.local') ? (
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
                  {selectedListing.deprecated ? (
                    <div
                      className="tb-settings-card"
                      style={{
                        borderColor: 'var(--tb-warn)',
                        fontSize: 12,
                        gap: 4,
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>Deprecated Application</div>
                      <div style={{ color: 'var(--tb-text-secondary)' }}>
                        {selectedListing.deprecated.reason}
                        {selectedListing.deprecated.replacementAppId
                          ? ` Suggested replacement: ${selectedListing.deprecated.replacementAppId}.`
                          : ''}
                      </div>
                    </div>
                  ) : null}
                  {actionError ? <Badge tone="danger">{actionError}</Badge> : null}

                  <div className="tb-app-tabs" role="tablist" aria-label="Application detail sections" style={{ padding: 0, background: 'transparent' }}>
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        { id: 'permissions', label: `Permissions (${selectedListing.manifest.permissions.length})` },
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
                      { id: 'not-installed', label: 'Not Installed' },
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
                    ]}
                    onChange={(val) => setMpSort(val)}
                  />
                  {query || mpCategory !== 'all' || mpDevFilter !== 'all' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setQuery('');
                        setMpCategory('all');
                        setMpDevFilter('all');
                      }}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              {actionError ? <Badge tone="danger">{actionError}</Badge> : null}
              {mpFeedback ? <Badge tone="ok">{mpFeedback}</Badge> : null}

              {storeListings.length === 0 ? (
                <div className="tb-tm-empty">
                  <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--tb-text)' }}>
                    No matching tools found.
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
                    Try adjusting your search query, category, or installation filter.
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setMpCategory('all');
                      setMpDevFilter('all');
                    }}
                  >
                    Reset Filters
                  </Button>
                </div>
              ) : (
                <div className="tb-store-grid">
                  {storeListings.map((item) => {
                    const installedRec = registryState[item.appId];
                    const isInstalled = Boolean(installedRec);
                    const hasUpdate = Boolean(
                      installedRec &&
                        compareSemver(item.manifest.version, installedRec.manifest.version) > 0,
                    );
                    const isBusy = busyAppId === item.appId;
                    return (
                      <div
                        key={item.appId}
                        role="button"
                        tabIndex={0}
                        className="tb-store-card tb-tm-card"
                        onClick={() => {
                          setSelectedListingId(item.appId);
                          setStoreDetailId(item.appId);
                          setStoreDetailSection('overview');
                          setMpFeedback(null);
                          setActionError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedListingId(item.appId);
                            setStoreDetailId(item.appId);
                            setStoreDetailSection('overview');
                          }
                        }}
                      >
                        <div className="tb-store-card-head">
                          <div className="tb-store-card-icon">
                            <AppIconView appId={item.appId} icon={item.manifest.icon} size={22} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="tb-store-card-title" title={item.manifest.name}>
                              {item.manifest.name}
                            </div>
                            <div className="tb-store-card-dev" title={item.manifest.developer.name}>
                              {item.manifest.developer.name} · v{item.manifest.version}
                            </div>
                          </div>
                          <Badge tone={hasUpdate ? 'warn' : isInstalled ? 'ok' : 'neutral'}>
                            {hasUpdate ? 'Update' : isInstalled ? 'Installed' : 'Available'}
                          </Badge>
                        </div>
                        <div className="tb-store-card-desc">{item.manifest.description}</div>
                        <div className="tb-tm-card-foot">
                          {isInstalled ? (
                            <Button
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleLaunchApp(item.appId);
                              }}
                            >
                              Open
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={isBusy}
                              onMouseEnter={() => void preloadLegacyTool(item.appId)}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleInstallListing(item);
                              }}
                            >
                              {isBusy ? 'Installing…' : 'Install'}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedListingId(item.appId);
                              setStoreDetailId(item.appId);
                              setStoreDetailSection('overview');
                            }}
                          >
                            Details
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {tab === 'package' ? (
        <div className="tb-app-main tb-tm-pane" style={{ padding: 16, gap: 12 }}>
          <div
            className={`tb-settings-card tb-pkg-dropzone ${pkgDragOver ? 'is-drag-over' : ''}`.trim()}
            onDragOver={(e) => {
              e.preventDefault();
              setPkgDragOver(true);
            }}
            onDragLeave={() => setPkgDragOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setPkgDragOver(false);
              const file = e.dataTransfer?.files?.[0];
              if (!file) return;
              await inspectPackageFile(file);
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontWeight: 600 }}>Install .tbapp Application Package</div>
              <Badge tone="neutral">SHA-256 Integrity Check</Badge>
            </div>
            <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
              Drop a <code>.tbapp</code> or <code>.json</code> package here (up to 2 MB), upload from your device, or load from Toolbox Files. Schema compliance, sandbox boundaries, and SHA-256 payload integrity are verified before installation. Publisher metadata is self-declared and not cryptographically signed.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Input
                aria-label="VFS package path"
                placeholder="/home/Downloads/app.tbapp"
                value={vfsPkgPath}
                onChange={(e) => setVfsPkgPath(e.target.value)}
                style={{ flex: 1, minWidth: 220 }}
              />
              <Button
                size="sm"
                disabled={pkgValidating || !vfsPkgPath.trim()}
                onClick={async () => {
                  setPkgValidating(true);
                  setPkgError(null);
                  try {
                    const text = await sdk.fs.readText(vfsPkgPath.trim());
                    await inspectPackageText(text);
                  } catch (err) {
                    setPkgError(
                      err instanceof Error ? err.message : 'Unable to read file from VFS.',
                    );
                    setPkgValidating(false);
                  }
                }}
              >
                {pkgValidating ? 'Validating…' : 'Load from VFS'}
              </Button>
              <Button size="sm" variant="primary" disabled={pkgValidating} onClick={() => fileInputRef.current?.click()}>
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
                  await inspectPackageFile(file);
                }}
              />
            </div>

            {pkgValidating ? <Badge tone="neutral">Inspecting &amp; verifying SHA-256 integrity…</Badge> : null}
            {pkgError ? <Badge tone="danger">{pkgError}</Badge> : null}
            {pkgStatus ? <Badge tone="ok">{pkgStatus}</Badge> : null}
            {pkgStoreReplacePrompt && pkgPreview ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: '10px 12px',
                  border: '1px solid var(--tb-border)',
                  borderRadius: 'var(--tb-radius-sm)',
                  background: 'var(--tb-surface-alt)',
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600 }}>Replace Store Application with Local Package?</div>
                <div style={{ color: 'var(--tb-text-secondary)' }}>{pkgStoreReplacePrompt}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={pkgInstalling}
                    onClick={async () => {
                      if (pkgBusyRef.current) return;
                      pkgBusyRef.current = true;
                      setPkgInstalling(true);
                      setPkgError(null);
                      try {
                        await sdk.system?.updatePackage?.(
                          pkgPreview.manifest.id,
                          pkgPreview.manifest,
                          pkgPreview.source,
                          {
                            installSource: 'package-file',
                            packageHash: pkgPreview.integrity,
                            allowStoreReplacement: true,
                          },
                        );
                        setPkgStoreReplacePrompt(null);
                        setPkgStatus(
                          `Replaced Store installation of ${pkgPreview.manifest.name} with local package v${pkgPreview.manifest.version}.`,
                        );
                      } catch (err) {
                        setPkgError(err instanceof Error ? err.message : 'Replacement failed.');
                      } finally {
                        pkgBusyRef.current = false;
                        setPkgInstalling(false);
                      }
                    }}
                  >
                    Confirm Replace Store App
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPkgStoreReplacePrompt(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          {pkgPreview ? (
            <div className="tb-settings-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Icon name="shield" size={16} />
                  <strong>{pkgPreview.manifest.name}</strong>
                  <Badge>v{pkgPreview.manifest.version}</Badge>
                  <Badge>{pkgPreview.manifest.class}</Badge>
                  <Badge tone="ok">SHA-256 Integrity Verified</Badge>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={pkgInstalling}
                  onClick={async () => {
                    if (pkgBusyRef.current) return;
                    pkgBusyRef.current = true;
                    setPkgInstalling(true);
                    setPkgError(null);
                    try {
                      const exists = Boolean(registryState[pkgPreview.manifest.id]);
                      const installOpts = {
                        installSource: 'package-file' as const,
                        packageHash: pkgPreview.integrity,
                      };
                      if (exists && sdk.system?.updatePackage) {
                        await sdk.system.updatePackage(
                          pkgPreview.manifest.id,
                          pkgPreview.manifest,
                          pkgPreview.source,
                          installOpts,
                        );
                      } else if (sdk.system?.installPackage) {
                        await sdk.system.installPackage(
                          pkgPreview.manifest,
                          pkgPreview.source,
                          installOpts,
                        );
                      }
                      setPkgStoreReplacePrompt(null);
                      setPkgStatus(
                        `${exists ? 'Updated' : 'Installed'} ${pkgPreview.manifest.name} v${pkgPreview.manifest.version} (${pkgPreview.manifest.id}).`,
                      );
                      setSelectedAppId(pkgPreview.manifest.id);
                    } catch (err) {
                      if (err instanceof AppPolicyError && err.code === 'SIDELOAD_OVER_STORE_BLOCKED') {
                        setPkgStoreReplacePrompt(err.message);
                      } else {
                        setPkgError(err instanceof Error ? err.message : 'Package installation failed.');
                      }
                    } finally {
                      pkgBusyRef.current = false;
                      setPkgInstalling(false);
                    }
                  }}
                >
                  {pkgInstalling
                    ? 'Installing…'
                    : registryState[pkgPreview.manifest.id]
                      ? 'Update Package'
                      : 'Install Package'}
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
        open={Boolean(pendingTransition)}
        title={
          pendingTransition?.kind === 'rollback'
            ? 'Review Rollback Impact'
            : 'Review Update Impact'
        }
        onClose={() => {
          if (!isApplyingTransition) setPendingTransition(null);
        }}
        footer={
          pendingTransition ? (
            <>
              <Button disabled={isApplyingTransition} onClick={() => setPendingTransition(null)}>
                Cancel
              </Button>
              {(() => {
                const a = pendingTransition.assessment;
                const needsForce = a.brokenDependents.length > 0;
                const hardBlocked = !a.canApplyWithForce;
                const disabled =
                  isApplyingTransition ||
                  hardBlocked ||
                  (needsForce && !forceTransitionConfirmed);
                return (
                  <Button
                    variant={needsForce ? 'danger' : 'primary'}
                    disabled={disabled}
                    onClick={() => void applyPendingTransition(needsForce)}
                  >
                    {isApplyingTransition
                      ? 'Applying…'
                      : needsForce
                        ? pendingTransition.kind === 'rollback'
                          ? 'Force Rollback'
                          : 'Force Update'
                        : pendingTransition.kind === 'rollback'
                          ? `Roll back to v${a.targetVersion}`
                          : `Update to v${a.targetVersion}`}
                  </Button>
                );
              })()}
            </>
          ) : null
        }
      >
        {pendingTransition ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5 }}>
            <div>
              <strong>{pendingTransition.assessment.appName}</strong>: v
              {pendingTransition.assessment.currentVersion} → v
              {pendingTransition.assessment.targetVersion}
            </div>

            {!pendingTransition.assessment.sdkCompatible ? (
              <div style={{ color: 'var(--tb-danger)', fontWeight: 600 }}>
                Incompatible with this Toolbox runtime: requires SDK v
                {pendingTransition.assessment.requiredSdkVersion} (current runtime: v
                {pendingTransition.assessment.currentSdkVersion}).
              </div>
            ) : null}

            {!pendingTransition.assessment.outgoingDependencies.satisfied ? (
              <div style={{ color: 'var(--tb-danger)' }}>
                Missing or incompatible dependencies:{' '}
                {pendingTransition.assessment.outgoingDependencies.issues
                  .map((i) => `${i.appId} (${i.requiredVersion}: ${i.reason})`)
                  .join(', ')}
              </div>
            ) : null}

            {pendingTransition.assessment.policyIssues.length > 0 ? (
              <div style={{ color: 'var(--tb-danger)' }}>
                {pendingTransition.assessment.policyIssues.map((p) => (
                  <div key={p.code}>{p.message}</div>
                ))}
              </div>
            ) : null}

            {pendingTransition.assessment.permissionDelta.added.length > 0 ? (
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>New Permissions Requested</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {pendingTransition.assessment.permissionDelta.added.map((perm) => (
                    <Badge key={perm} tone={PERMISSION_META[perm]?.risk === 'high' ? 'danger' : 'warn'}>
                      + {PERMISSION_META[perm]?.label || perm}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {pendingTransition.assessment.permissionDelta.removed.length > 0 ? (
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Permissions Removed</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {pendingTransition.assessment.permissionDelta.removed.map((perm) => (
                    <Badge key={perm} tone="neutral">
                      - {PERMISSION_META[perm]?.label || perm}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {pendingTransition.assessment.brokenDependents.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 600, color: 'var(--tb-danger)' }}>
                  Dependent Applications Affected ({pendingTransition.assessment.brokenDependents.length})
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    padding: '8px 10px',
                    border: '1px solid var(--tb-border)',
                    borderRadius: 'var(--tb-radius-sm)',
                    background: 'var(--tb-surface-alt)',
                    fontSize: 12,
                  }}
                >
                  {pendingTransition.assessment.brokenDependents.map((dep) => (
                    <div
                      key={dep.appId}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                    >
                      <span>
                        <strong>{dep.appName}</strong> (v{dep.version})
                        {dep.transitive && dep.viaAppId ? ` · via ${dep.viaAppId}` : ''}
                      </span>
                      <Badge tone="warn">
                        {dep.transitive ? 'Transitive' : `Requires ${dep.requiredVersion}`}
                      </Badge>
                    </div>
                  ))}
                </div>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={forceTransitionConfirmed}
                    onChange={(e) => setForceTransitionConfirmed(e.target.checked)}
                    style={{ marginTop: 2 }}
                  />
                  <span>
                    I understand the dependent apps above may stop working until updated. They will not be uninstalled automatically.
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(uninstallConfirmId)}
        title={
          uninstallImpact && !uninstallImpact.canUninstallWithoutForce
            ? 'Uninstall Blocked by Dependent Apps'
            : 'Uninstall Tool'
        }
        onClose={() => {
          if (!uninstallingRef.current) setUninstallConfirmId(null);
        }}
        footer={
          <>
            <Button disabled={isUninstalling} onClick={() => setUninstallConfirmId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={
                isUninstalling ||
                Boolean(
                  uninstallImpact &&
                    !uninstallImpact.canUninstallWithoutForce &&
                    !forceUninstallConfirmed,
                )
              }
              onClick={async () => {
                if (!uninstallConfirmId || uninstallingRef.current) return;
                uninstallingRef.current = true;
                setIsUninstalling(true);
                const targetId = uninstallConfirmId;
                const removedName = registryState[targetId]?.manifest.name || targetId;
                const force = Boolean(uninstallImpact && !uninstallImpact.canUninstallWithoutForce);
                setActionError(null);
                try {
                  await sdk.system?.uninstallApp?.(targetId, force ? { force: true } : undefined);
                  if (installedDetailId === targetId) setInstalledDetailId(null);
                  setUninstallConfirmId(null);
                  setMpFeedback(
                    force
                      ? `Uninstalled ${removedName}. Dependent apps remain installed and may not work until it is reinstalled.`
                      : `Uninstalled ${removedName}.`,
                  );
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Uninstall failed.');
                  setUninstallConfirmId(null);
                } finally {
                  uninstallingRef.current = false;
                  setIsUninstalling(false);
                }
              }}
            >
              {isUninstalling
                ? 'Uninstalling…'
                : uninstallImpact && !uninstallImpact.canUninstallWithoutForce
                  ? 'Force Uninstall'
                  : 'Uninstall'}
            </Button>
          </>
        }
      >
        {uninstallImpact && !uninstallImpact.canUninstallWithoutForce ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, lineHeight: 1.55 }}>
              <strong>
                {uninstallConfirmId ? registryState[uninstallConfirmId]?.manifest.name || uninstallConfirmId : ''}
              </strong>{' '}
              is required by {uninstallImpact.dependents.length}{' '}
              {uninstallImpact.dependents.length === 1 ? 'installed app' : 'installed apps'}. Removing it will leave{' '}
              {uninstallImpact.dependents.length === 1 ? 'that app' : 'those apps'} unusable until this dependency is reinstalled. They will not be uninstalled automatically.
            </p>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '8px 10px',
                border: '1px solid var(--tb-border)',
                borderRadius: 'var(--tb-radius-sm)',
                background: 'var(--tb-surface-alt)',
                fontSize: 12,
              }}
            >
              {uninstallImpact.dependents.map((dep) => (
                <div
                  key={dep.appId}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                >
                  <span>
                    <strong>{dep.appName}</strong> (v{dep.version})
                  </span>
                  <Badge tone="warn">Requires {dep.requiredVersion}</Badge>
                </div>
              ))}
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={forceUninstallConfirmed}
                onChange={(e) => setForceUninstallConfirmed(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                I understand the dependent {uninstallImpact.dependents.length === 1 ? 'app' : 'apps'} above will become unusable and want to force uninstall anyway.
              </span>
            </label>
          </div>
        ) : (
          <p style={{ margin: 0, lineHeight: 1.55 }}>
            Remove <strong>{uninstallConfirmId ? registryState[uninstallConfirmId]?.manifest.name || uninstallConfirmId : ''}</strong> from your installed tools collection? Its app data and permissions will be cleared; your files in Toolbox Files will not be affected.
          </p>
        )}
      </Dialog>
    </div>
  );
}
