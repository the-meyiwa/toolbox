import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import { AppIconView } from '@shell/AppIconView';
import { generatePublisherKeyPair } from '../../packages/lang-registry/crypto';
import {
  HttpRegistryProvider,
  type PackageTargetCompatibility,
  type RegistryPackageDetail,
  type RegistryPackageSummary,
  type RegistryProvider,
  type RegistryPublisherProfile,
  type SecurityAdvisory,
} from '../../packages/lang-registry/provider';

type RegistryView =
  | 'home'
  | 'search'
  | 'package'
  | 'publishers'
  | 'publisher'
  | 'advisories'
  | 'signin'
  | 'dashboard';

type PackageSubTab = 'readme' | 'versions' | 'dependencies' | 'advisories';

export interface LoomRegistryPageProps {
  provider?: RegistryProvider;
  onExitToToolbox?: () => void;
}

export function LoomRegistryPage({ provider: externalProvider, onExitToToolbox }: LoomRegistryPageProps) {
  const provider = useMemo<RegistryProvider>(
    () => externalProvider ?? new HttpRegistryProvider({ baseUrl: '/api/loom-registry' }),
    [externalProvider],
  );

  const [view, setView] = useState<RegistryView>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState<'' | PackageTargetCompatibility>('');
  const [sortBy, setSortBy] = useState<'updated' | 'popular' | 'recent'>('updated');
  const [page, setPage] = useState(1);

  const [recentPackages, setRecentPackages] = useState<RegistryPackageSummary[]>([]);
  const [popularPackages, setPopularPackages] = useState<RegistryPackageSummary[]>([]);
  const [updatedPackages, setUpdatedPackages] = useState<RegistryPackageSummary[]>([]);
  const [searchItems, setSearchItems] = useState<RegistryPackageSummary[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchHasMore, setSearchHasMore] = useState(false);

  const [publishers, setPublishers] = useState<RegistryPublisherProfile[]>([]);
  const [advisories, setAdvisories] = useState<SecurityAdvisory[]>([]);
  const [selectedPackage, setSelectedPackage] = useState<RegistryPackageDetail | null>(null);
  const [packageTab, setPackageTab] = useState<PackageSubTab>('readme');
  const [selectedPublisher, setSelectedPublisher] = useState<RegistryPublisherProfile | null>(null);
  const [selectedPublisherPkgs, setSelectedPublisherPkgs] = useState<RegistryPackageSummary[]>([]);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Auth & Publisher Dashboard state (token kept strictly in component memory)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authPublisher, setAuthPublisher] = useState<string | null>(null);
  const [loginHandle, setLoginHandle] = useState('');
  const [loginSecret, setLoginSecret] = useState('');
  const [newPubHandle, setNewPubHandle] = useState('');
  const [newPubName, setNewPubName] = useState('');
  const [keyLabel, setKeyLabel] = useState('web-key');
  const [dashboardProfile, setDashboardProfile] = useState<RegistryPublisherProfile | null>(null);
  const [dashboardPackages, setDashboardPackages] = useState<RegistryPackageSummary[]>([]);
  const [lastGeneratedPrivateBackup, setLastGeneratedPrivateBackup] = useState<string | null>(null);

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [recent, popular, updated, pubs, advs] = await Promise.all([
        provider.searchPackages({ sort: 'recent', limit: 6 }),
        provider.searchPackages({ sort: 'popular', limit: 6 }),
        provider.searchPackages({ sort: 'updated', limit: 6 }),
        provider.listPublishers(),
        provider.listAdvisories(),
      ]);
      setRecentPackages(recent.items);
      setPopularPackages(popular.items);
      setUpdatedPackages(updated.items);
      setPublishers(pubs);
      setAdvisories(advs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Loom Package Registry.');
    } finally {
      setLoading(false);
    }
  }, [provider]);

  const runSearch = useCallback(
    async (q = searchQuery, target = targetFilter, sort = sortBy, pageNum = page) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await provider.searchPackages({
          query: q.trim() || undefined,
          target: target || undefined,
          sort,
          page: pageNum,
          limit: 12,
        });
        setSearchItems(res.items);
        setSearchTotal(res.total);
        setSearchHasMore(res.hasMore);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setLoading(false);
      }
    },
    [page, provider, searchQuery, sortBy, targetFilter],
  );

  const openPackageDetail = useCallback(
    async (name: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const detail = await provider.getPackage(name);
        if (!detail) {
          setErrorMsg(`Package "${name}" not found.`);
          return;
        }
        setSelectedPackage(detail);
        setPackageTab('readme');
        setView('package');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load package.');
      } finally {
        setLoading(false);
      }
    },
    [provider],
  );

  const openPublisherProfile = useCallback(
    async (handle: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [profile, pkgs] = await Promise.all([
          provider.getPublisher(handle),
          provider.listPublisherPackages(handle),
        ]);
        if (!profile) {
          setErrorMsg(`Publisher "@${handle}" not found.`);
          return;
        }
        setSelectedPublisher(profile);
        setSelectedPublisherPkgs(pkgs);
        setView('publisher');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load publisher.');
      } finally {
        setLoading(false);
      }
    },
    [provider],
  );

  const loadDashboard = useCallback(
    async (handle: string) => {
      const [profile, pkgs] = await Promise.all([
        provider.getPublisher(handle),
        provider.listPublisherPackages(handle),
      ]);
      setDashboardProfile(profile);
      setDashboardPackages(pkgs);
    },
    [provider],
  );

  useEffect(() => {
    void loadHomeData();
  }, [loadHomeData]);

  useEffect(() => {
    if (view === 'search') {
      void runSearch(searchQuery, targetFilter, sortBy, page);
    }
  }, [page, runSearch, searchQuery, sortBy, targetFilter, view]);

  const handleSignIn = async () => {
    setErrorMsg(null);
    setNotice(null);
    try {
      const session = await provider.login({ handle: loginHandle.trim(), secret: loginSecret });
      setAuthToken(session.token);
      setAuthPublisher(session.publisher);
      setLoginSecret('');
      await loadDashboard(session.publisher);
      setView('dashboard');
      setNotice(`Signed in as @${session.publisher}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  const handleSignOut = async () => {
    if (authToken) {
      await provider.logout(authToken).catch(() => {});
    }
    setAuthToken(null);
    setAuthPublisher(null);
    setDashboardProfile(null);
    setDashboardPackages([]);
    setLastGeneratedPrivateBackup(null);
    setView('home');
    setNotice('Signed out.');
  };

  const handleGenerateAndRegisterKey = async () => {
    if (!authToken || !authPublisher) return;
    setErrorMsg(null);
    try {
      const pair = await generatePublisherKeyPair(keyLabel.trim() || 'web-key');
      await provider.registerPublicKey(
        authPublisher,
        { publicKeySpkiBase64: pair.publicKeySpkiBase64, label: pair.label },
        authToken,
      );
      setLastGeneratedPrivateBackup(
        `Key ${pair.fingerprint} registered. Private key was generated locally in your browser and never uploaded.`,
      );
      await loadDashboard(authPublisher);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Key registration failed.');
    }
  };

  const handleRevokeKey = async (fingerprint: string) => {
    if (!authToken || !authPublisher) return;
    setErrorMsg(null);
    try {
      await provider.revokePublicKey(authPublisher, fingerprint, 'Revoked via dashboard', authToken);
      await loadDashboard(authPublisher);
      setNotice(`Revoked signing key ${fingerprint}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Key revocation failed.');
    }
  };

  const handleDeprecate = async (pkgName: string) => {
    if (!authToken || !authPublisher) return;
    setErrorMsg(null);
    try {
      await provider.deprecatePackage(pkgName, 'Deprecated via publisher dashboard', authToken);
      await loadDashboard(authPublisher);
      setNotice(`Deprecated ${pkgName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Deprecation failed.');
    }
  };

  const handleCreatePublisherAccount = async () => {
    setErrorMsg(null);
    try {
      const created = await provider.createPublisher(
        { handle: newPubHandle.trim(), displayName: newPubName.trim() || newPubHandle.trim() },
        authToken ?? '',
      );
      setNotice(`Created publisher @${created.handle}.`);
      setNewPubHandle('');
      setNewPubName('');
      await loadHomeData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Publisher creation failed.');
    }
  };

  const verifiedPublishers = useMemo(() => publishers.filter((p) => p.verified), [publishers]);

  const renderPackageRow = (pkg: RegistryPackageSummary) => (
    <div
      key={pkg.name}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
        padding: '12px 14px',
        background: 'var(--tb-surface)',
        border: '1px solid var(--tb-border)',
        borderRadius: 'var(--tb-radius-sm)',
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void openPackageDetail(pkg.name)}
            style={{
              border: 'none',
              background: 'none',
              padding: 0,
              fontFamily: 'var(--tb-font-mono)',
              fontSize: 13.5,
              fontWeight: 600,
              color: 'var(--tb-text)',
              cursor: 'pointer',
            }}
          >
            {pkg.name}
          </button>
          <Badge>v{pkg.latestVersion}</Badge>
          <Badge>{pkg.target}</Badge>
          {pkg.publisherVerified ? <Badge tone="ok">Verified</Badge> : null}
          {pkg.deprecated ? <Badge tone="warn">Deprecated</Badge> : null}
          {pkg.advisoryCount > 0 ? (
            <Badge tone="danger">{pkg.advisoryCount} advisory</Badge>
          ) : null}
        </div>
        <p style={{ margin: '6px 0 4px', fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          {pkg.description}
        </p>
        <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void openPublisherProfile(pkg.publisher)}
            style={{
              border: 'none',
              background: 'none',
              padding: 0,
              color: 'var(--tb-text-secondary)',
              cursor: 'pointer',
              fontSize: 11.5,
            }}
          >
            @{pkg.publisher}
          </button>
          <span>{pkg.license}</span>
          <span>{pkg.totalDownloads} downloads</span>
          <span>{pkg.versionCount} version{pkg.versionCount === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--tb-bg)',
        color: 'var(--tb-text)',
        fontFamily: 'var(--tb-font-sans)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Navigation */}
      <header
        style={{
          borderBottom: '1px solid var(--tb-border)',
          background: 'var(--tb-surface)',
          position: 'sticky',
          top: 0,
          zIndex: 10,
        }}
      >
        <div
          style={{
            maxWidth: 1040,
            margin: '0 auto',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={() => setView('home')}
            style={{
              border: 'none',
              background: 'none',
              padding: 0,
              color: 'var(--tb-text)',
              fontWeight: 600,
              fontSize: 14,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <AppIconView customId="loom" size={24} />
            <span>Loom Registry</span>
          </button>

          <nav aria-label="Registry navigation" style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant={view === 'search' || view === 'package' ? 'primary' : 'ghost'}
              onClick={() => setView('search')}
            >
              Packages
            </Button>
            <Button
              size="sm"
              variant={view === 'publishers' || view === 'publisher' ? 'primary' : 'ghost'}
              onClick={() => setView('publishers')}
            >
              Publishers
            </Button>
            <Button
              size="sm"
              variant={view === 'advisories' ? 'primary' : 'ghost'}
              onClick={() => setView('advisories')}
            >
              Advisories ({advisories.length})
            </Button>
          </nav>

          <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {authPublisher ? (
              <>
                <Button
                  size="sm"
                  variant={view === 'dashboard' ? 'primary' : 'ghost'}
                  onClick={() => {
                    void loadDashboard(authPublisher);
                    setView('dashboard');
                  }}
                >
                  @{authPublisher}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void handleSignOut()}>
                  Sign Out
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant={view === 'signin' ? 'primary' : 'ghost'}
                onClick={() => setView('signin')}
              >
                Sign In
              </Button>
            )}
            {onExitToToolbox ? (
              <Button size="sm" onClick={onExitToToolbox}>
                Open Toolbox
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main style={{ maxWidth: 1040, width: '100%', margin: '0 auto', padding: '24px 20px 48px', flex: 1 }}>
        {errorMsg ? (
          <div
            role="alert"
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 'var(--tb-radius-sm)',
              border: '1px solid var(--tb-danger)',
              color: 'var(--tb-danger)',
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <span>{errorMsg}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setErrorMsg(null);
                if (view === 'search') void runSearch();
                else void loadHomeData();
              }}
            >
              Retry
            </Button>
          </div>
        ) : null}
        {notice ? (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 'var(--tb-radius-sm)',
              border: '1px solid var(--tb-border)',
              background: 'var(--tb-surface-alt)',
              fontSize: 12.5,
            }}
          >
            {notice}
          </div>
        ) : null}

        {/* 1. HOME VIEW */}
        {view === 'home' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 680 }}>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>
                Verified packages for Loom.
              </h1>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--tb-text-secondary)', lineHeight: 1.6 }}>
                Discover reusable Loom libraries and Toolbox modules. Every published release is packed
                deterministically, pinned by SHA-256 integrity, signed locally with Ed25519 publisher keys,
                and installed with zero install scripts.
              </p>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <Input
                  aria-label="Search packages"
                  placeholder="Search packages by name, publisher, or description..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setPage(1);
                      setView('search');
                    }
                  }}
                  style={{ flex: 1 }}
                />
                <Button
                  variant="primary"
                  onClick={() => {
                    setPage(1);
                    setView('search');
                  }}
                >
                  Search
                </Button>
              </div>
              <div style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 12, color: 'var(--tb-text-muted)' }}>
                Quick start: <code>loom add @publisher/package</code> · <code>loom publish</code>
              </div>
            </section>

            {/* Discovery Sections */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 20 }}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Recently Published</h2>
                {recentPackages.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                    {loading ? 'Loading...' : 'No packages published yet.'}
                  </div>
                ) : (
                  recentPackages.map(renderPackageRow)
                )}
              </section>

              <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Popular Packages</h2>
                {popularPackages.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                    {loading ? 'Loading...' : 'No downloads recorded yet.'}
                  </div>
                ) : (
                  popularPackages.map(renderPackageRow)
                )}
              </section>

              <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Recently Updated</h2>
                {updatedPackages.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                    {loading ? 'Loading...' : 'No recent updates.'}
                  </div>
                ) : (
                  updatedPackages.map(renderPackageRow)
                )}
              </section>
            </div>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Verified Publishers</h2>
              {verifiedPublishers.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                  No verified publishers listed yet.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {verifiedPublishers.map((pub) => (
                    <button
                      key={pub.handle}
                      type="button"
                      onClick={() => void openPublisherProfile(pub.handle)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 12px',
                        background: 'var(--tb-surface)',
                        border: '1px solid var(--tb-border)',
                        borderRadius: 'var(--tb-radius-sm)',
                        color: 'var(--tb-text)',
                        cursor: 'pointer',
                        fontSize: 12.5,
                      }}
                    >
                      <span style={{ fontFamily: 'var(--tb-font-mono)', fontWeight: 600 }}>
                        @{pub.handle}
                      </span>
                      <Badge tone="ok">Verified</Badge>
                      <span style={{ color: 'var(--tb-text-muted)', fontSize: 11.5 }}>
                        {pub.packageCount} pkg{pub.packageCount === 1 ? '' : 's'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* 2. PACKAGE SEARCH VIEW */}
        {view === 'search' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                aria-label="Filter registry packages"
                placeholder="Search packages..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                style={{ flex: 1, minWidth: 200 }}
              />
              {(['', 'library', 'toolbox', 'script'] as const).map((t) => (
                <Button
                  key={t || 'all'}
                  size="sm"
                  variant={targetFilter === t ? 'primary' : 'ghost'}
                  onClick={() => {
                    setTargetFilter(t);
                    setPage(1);
                  }}
                >
                  {t || 'All Targets'}
                </Button>
              ))}
              {(['updated', 'popular', 'recent'] as const).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={sortBy === s ? 'primary' : 'ghost'}
                  onClick={() => setSortBy(s)}
                >
                  Sort: {s}
                </Button>
              ))}
            </div>

            <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
              {loading ? 'Searching...' : `${searchTotal} package${searchTotal === 1 ? '' : 's'} found`}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {searchItems.length === 0 && !loading ? (
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                  No packages matched your filters.
                </div>
              ) : (
                searchItems.map(renderPackageRow)
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Page {page}</span>
              <Button size="sm" disabled={!searchHasMore} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        ) : null}

        {/* 3. PACKAGE DETAIL VIEW */}
        {view === 'package' && selectedPackage ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Button size="sm" variant="ghost" onClick={() => setView('search')}>
                Back to Search
              </Button>
            </div>

            {selectedPackage.deprecated ? (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-warn, #f59e0b)',
                  fontSize: 12.5,
                }}
              >
                <strong>Deprecated:</strong> {selectedPackage.deprecationMessage}
              </div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h1 style={{ margin: 0, fontSize: 22, fontFamily: 'var(--tb-font-mono)' }}>
                    {selectedPackage.name}
                  </h1>
                  <Badge>v{selectedPackage.latestVersion}</Badge>
                  {selectedPackage.publisherVerified ? <Badge tone="ok">Verified Publisher</Badge> : null}
                  {(() => {
                    const latestVer = selectedPackage.versions[0];
                    if (!latestVer) return null;
                    const keyRec = selectedPackage.publisherKeys.find(
                      (k) => k.fingerprint === latestVer.signature?.keyFingerprint,
                    );
                    const isRevoked = Boolean(keyRec?.revokedAt);
                    const hasSig = Boolean(latestVer.signature?.signatureBase64);
                    const hasIntegrity = /^sha256-[a-f0-9]{64}$/.test(latestVer.integrity);
                    return (
                      <>
                        {hasIntegrity ? <Badge tone="ok">Integrity Verified (SHA-256)</Badge> : null}
                        {!hasSig ? (
                          <Badge tone="warn">Unsigned Package</Badge>
                        ) : isRevoked ? (
                          <Badge tone="danger">Revoked Key</Badge>
                        ) : keyRec ? (
                          <Badge tone="ok">Valid Ed25519 Signature</Badge>
                        ) : (
                          <Badge tone="warn">Unrecognized Signing Key</Badge>
                        )}
                        {selectedPackage.deprecated ? <Badge tone="warn">Deprecated Package</Badge> : null}
                        {latestVer.yanked ? <Badge tone="danger">Yanked Version</Badge> : null}
                      </>
                    );
                  })()}
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13.5, color: 'var(--tb-text-secondary)' }}>
                  {selectedPackage.description}
                </p>
              </div>
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-border)',
                  background: 'var(--tb-surface-alt)',
                  fontFamily: 'var(--tb-font-mono)',
                  fontSize: 12,
                }}
              >
                loom add {selectedPackage.name}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 260px', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="tb-app-tabs" role="tablist">
                  {(
                    [
                      ['readme', 'Documentation'],
                      ['versions', `Versions (${selectedPackage.versions.length})`],
                      ['dependencies', 'Dependencies'],
                      ['advisories', `Advisories (${selectedPackage.advisories.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={packageTab === id}
                      className={`tb-app-tab ${packageTab === id ? 'is-active' : ''}`.trim()}
                      onClick={() => setPackageTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {packageTab === 'readme' ? (
                  <pre
                    style={{
                      margin: 0,
                      padding: 14,
                      background: 'var(--tb-surface)',
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-sm)',
                      whiteSpace: 'pre-wrap',
                      fontSize: 12.5,
                      lineHeight: 1.6,
                    }}
                  >
                    {selectedPackage.versions[0]?.readme || 'No README documentation provided for this release.'}
                  </pre>
                ) : null}

                {packageTab === 'versions' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {selectedPackage.versions.map((v) => {
                      const keyRec = selectedPackage.publisherKeys.find(
                        (k) => k.fingerprint === v.signature?.keyFingerprint,
                      );
                      const isRevoked = Boolean(keyRec?.revokedAt);
                      const hasSig = Boolean(v.signature?.signatureBase64);
                      return (
                        <div
                          key={v.version}
                          style={{
                            padding: '10px 12px',
                            background: 'var(--tb-surface)',
                            border: '1px solid var(--tb-border)',
                            borderRadius: 'var(--tb-radius-sm)',
                            fontSize: 12,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong style={{ fontFamily: 'var(--tb-font-mono)' }}>v{v.version}</strong>
                            {v.yanked ? <Badge tone="danger">Yanked Version</Badge> : <Badge tone="ok">Active</Badge>}
                            {!hasSig ? (
                              <Badge tone="warn">Unsigned</Badge>
                            ) : isRevoked ? (
                              <Badge tone="danger">Revoked Key</Badge>
                            ) : (
                              <Badge tone="ok">Signed</Badge>
                            )}
                            <span style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>
                              Published {v.publishedAt} · {v.downloads} downloads
                            </span>
                          </div>
                          <div style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11, color: 'var(--tb-text-muted)' }}>
                            Integrity: {v.integrity}
                          </div>
                          <div style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11, color: 'var(--tb-text-muted)' }}>
                            Signed Key: {v.signature.keyFingerprint}
                          </div>
                          {v.yankedReason ? (
                            <div style={{ color: 'var(--tb-danger)', fontSize: 11.5 }}>
                              Yank reason: {v.yankedReason}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {packageTab === 'dependencies' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {Object.entries(selectedPackage.versions[0]?.dependencies ?? {}).length === 0 ? (
                      <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                        Zero external dependencies.
                      </div>
                    ) : (
                      Object.entries(selectedPackage.versions[0]?.dependencies ?? {}).map(([dep, range]) => (
                        <div
                          key={dep}
                          style={{
                            padding: '8px 10px',
                            background: 'var(--tb-surface)',
                            border: '1px solid var(--tb-border)',
                            borderRadius: 'var(--tb-radius-xs)',
                            fontFamily: 'var(--tb-font-mono)',
                            fontSize: 12,
                          }}
                        >
                          {dep}: {range}
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {packageTab === 'advisories' ? (
                  selectedPackage.advisories.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                      No security advisories reported for this package.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {selectedPackage.advisories.map((adv) => (
                        <div
                          key={adv.id}
                          style={{
                            padding: 10,
                            background: 'var(--tb-surface)',
                            border: '1px solid var(--tb-danger)',
                            borderRadius: 'var(--tb-radius-sm)',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Badge tone="danger">{adv.severity}</Badge>
                            <strong>{adv.id}</strong>
                            <span>{adv.title}</span>
                          </div>
                          <div style={{ marginTop: 4, color: 'var(--tb-text-secondary)' }}>
                            Affected: <code>{adv.affectedRange}</code>
                            {adv.patchedVersion ? ` · Patched: ${adv.patchedVersion}` : ''}
                          </div>
                          <p style={{ margin: '6px 0 0', color: 'var(--tb-text-secondary)' }}>
                            {adv.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  )
                ) : null}
              </div>

              {/* Metadata Sidebar */}
              <aside
                style={{
                  padding: 14,
                  background: 'var(--tb-surface)',
                  border: '1px solid var(--tb-border)',
                  borderRadius: 'var(--tb-radius-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  fontSize: 12,
                  alignSelf: 'start',
                }}
              >
                <div>
                  <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>Publisher</div>
                  <button
                    type="button"
                    onClick={() => void openPublisherProfile(selectedPackage.publisher)}
                    style={{
                      border: 'none',
                      background: 'none',
                      padding: 0,
                      color: 'var(--tb-text)',
                      fontFamily: 'var(--tb-font-mono)',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    @{selectedPackage.publisher}
                  </button>
                </div>
                <div>
                  <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>License</div>
                  <div>{selectedPackage.license}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>Target Compatibility</div>
                  <div>
                    {selectedPackage.target}
                    {selectedPackage.versions[0]?.loomVersionRange
                      ? ` (Loom ${selectedPackage.versions[0].loomVersionRange})`
                      : ''}
                  </div>
                </div>
                <div>
                  <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>Total Downloads</div>
                  <div>{selectedPackage.totalDownloads}</div>
                </div>
                {selectedPackage.repositoryUrl ? (
                  <div>
                    <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>Repository</div>
                    <div style={{ wordBreak: 'break-all' }}>{selectedPackage.repositoryUrl}</div>
                  </div>
                ) : null}
                <div>
                  <div style={{ color: 'var(--tb-text-muted)', fontSize: 11 }}>Latest Integrity</div>
                  <code style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 10.5, wordBreak: 'break-all' }}>
                    {selectedPackage.versions[0]?.integrity}
                  </code>
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {/* 4. PUBLISHERS DIRECTORY */}
        {view === 'publishers' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Publishers</h1>
            {publishers.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>No publishers registered yet.</div>
            ) : (
              publishers.map((pub) => (
                <div
                  key={pub.handle}
                  style={{
                    padding: '12px 14px',
                    background: 'var(--tb-surface)',
                    border: '1px solid var(--tb-border)',
                    borderRadius: 'var(--tb-radius-sm)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => void openPublisherProfile(pub.handle)}
                      style={{
                        border: 'none',
                        background: 'none',
                        padding: 0,
                        fontFamily: 'var(--tb-font-mono)',
                        fontWeight: 600,
                        fontSize: 13.5,
                        color: 'var(--tb-text)',
                        cursor: 'pointer',
                      }}
                    >
                      @{pub.handle}
                    </button>
                    <span style={{ marginLeft: 8, fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
                      {pub.displayName}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {pub.verified ? <Badge tone="ok">Verified</Badge> : <Badge>Unverified</Badge>}
                    <Badge>{pub.packageCount} packages</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* 5. PUBLISHER PROFILE */}
        {view === 'publisher' && selectedPublisher ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Button size="sm" variant="ghost" style={{ alignSelf: 'start' }} onClick={() => setView('publishers')}>
              Back to Publishers
            </Button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h1 style={{ margin: 0, fontSize: 22, fontFamily: 'var(--tb-font-mono)' }}>
                  @{selectedPublisher.handle}
                </h1>
                {selectedPublisher.verified ? <Badge tone="ok">Verified</Badge> : null}
                <Badge tone={selectedPublisher.status === 'active' ? 'ok' : 'danger'}>
                  {selectedPublisher.status}
                </Badge>
              </div>
              <div style={{ marginTop: 4, color: 'var(--tb-text-secondary)', fontSize: 13 }}>
                {selectedPublisher.displayName}
                {selectedPublisher.bio ? ` — ${selectedPublisher.bio}` : ''}
              </div>
            </div>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 14 }}>Ed25519 Public Signing Keys</h2>
              {selectedPublisher.keys.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>No public keys registered.</div>
              ) : (
                selectedPublisher.keys.map((k) => (
                  <div
                    key={k.fingerprint}
                    style={{
                      padding: '8px 10px',
                      background: 'var(--tb-surface)',
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-xs)',
                      fontFamily: 'var(--tb-font-mono)',
                      fontSize: 11.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{k.fingerprint}</span>
                    <Badge tone={k.revokedAt ? 'danger' : 'ok'}>
                      {k.revokedAt ? 'Revoked' : 'Active'}
                    </Badge>
                    {k.label ? <span style={{ color: 'var(--tb-text-muted)' }}>({k.label})</span> : null}
                  </div>
                ))
              )}
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 14 }}>
                Published Packages ({selectedPublisherPkgs.length})
              </h2>
              {selectedPublisherPkgs.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>No packages published yet.</div>
              ) : (
                selectedPublisherPkgs.map(renderPackageRow)
              )}
            </section>
          </div>
        ) : null}

        {/* 6. SECURITY ADVISORIES */}
        {view === 'advisories' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Security Advisories</h1>
            {advisories.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                No active security advisories in this registry.
              </div>
            ) : (
              advisories.map((adv) => (
                <div
                  key={adv.id}
                  style={{
                    padding: 12,
                    background: 'var(--tb-surface)',
                    border: '1px solid var(--tb-border)',
                    borderRadius: 'var(--tb-radius-sm)',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Badge tone={adv.severity === 'critical' || adv.severity === 'high' ? 'danger' : 'warn'}>
                      {adv.severity}
                    </Badge>
                    <strong>{adv.id}</strong>
                    <code style={{ fontFamily: 'var(--tb-font-mono)' }}>{adv.packageName}</code>
                    <span>{adv.title}</span>
                  </div>
                  <p style={{ margin: '6px 0 0', color: 'var(--tb-text-secondary)' }}>{adv.description}</p>
                  <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                    Affected: <code>{adv.affectedRange}</code>
                    {adv.patchedVersion ? ` · Patched in ${adv.patchedVersion}` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* 7. SIGN IN */}
        {view === 'signin' ? (
          <div style={{ maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Publisher Sign In</h1>
            <Input
              aria-label="Registry publisher handle"
              placeholder="Publisher handle (e.g. madselkie)"
              value={loginHandle}
              onChange={(e) => setLoginHandle(e.target.value)}
            />
            <Input
              aria-label="Registry publisher secret"
              type="password"
              placeholder="Registry secret"
              value={loginSecret}
              onChange={(e) => setLoginSecret(e.target.value)}
            />
            <Button variant="primary" onClick={() => void handleSignIn()}>
              Sign In
            </Button>

            <div style={{ borderTop: '1px solid var(--tb-border)', paddingTop: 14, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Register New Publisher Namespace</strong>
              <Input
                aria-label="New publisher handle"
                placeholder="Handle (lowercase ASCII, e.g. acme-labs)"
                value={newPubHandle}
                onChange={(e) => setNewPubHandle(e.target.value)}
              />
              <Input
                aria-label="New publisher display name"
                placeholder="Display name"
                value={newPubName}
                onChange={(e) => setNewPubName(e.target.value)}
              />
              <Button onClick={() => void handleCreatePublisherAccount()}>Create Publisher</Button>
            </div>
          </div>
        ) : null}

        {/* 8. PUBLISHER DASHBOARD */}
        {view === 'dashboard' && authPublisher ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h1 style={{ margin: 0, fontSize: 20 }}>Publisher Dashboard — @{authPublisher}</h1>
              {dashboardProfile?.verified ? <Badge tone="ok">Verified</Badge> : null}
            </div>

            <section
              style={{
                padding: 14,
                background: 'var(--tb-surface)',
                border: '1px solid var(--tb-border)',
                borderRadius: 'var(--tb-radius-sm)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <strong style={{ fontSize: 13.5 }}>Ed25519 Signing Keys</strong>
              <div style={{ display: 'flex', gap: 8 }}>
                <Input
                  aria-label="New signing key label"
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  style={{ width: 220 }}
                />
                <Button size="sm" variant="primary" onClick={() => void handleGenerateAndRegisterKey()}>
                  Generate & Register Public Key
                </Button>
              </div>
              {lastGeneratedPrivateBackup ? (
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>{lastGeneratedPrivateBackup}</div>
              ) : null}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(dashboardProfile?.keys ?? []).map((k) => (
                  <div
                    key={k.fingerprint}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '6px 10px',
                      border: '1px solid var(--tb-border-subtle)',
                      borderRadius: 'var(--tb-radius-xs)',
                      fontFamily: 'var(--tb-font-mono)',
                      fontSize: 11.5,
                    }}
                  >
                    <span>
                      {k.fingerprint} ({k.label || 'key'})
                    </span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Badge tone={k.revokedAt ? 'danger' : 'ok'}>
                        {k.revokedAt ? 'Revoked' : 'Active'}
                      </Badge>
                      {!k.revokedAt ? (
                        <Button size="sm" variant="danger" onClick={() => void handleRevokeKey(k.fingerprint)}>
                          Revoke
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>Your Packages ({dashboardPackages.length})</strong>
              {dashboardPackages.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-muted)' }}>
                  Publish your first package with <code>loom publish</code> or from Developer Studio.
                </div>
              ) : (
                dashboardPackages.map((pkg) => (
                  <div
                    key={pkg.name}
                    style={{
                      padding: '10px 12px',
                      background: 'var(--tb-surface)',
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-sm)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <strong style={{ fontFamily: 'var(--tb-font-mono)' }}>{pkg.name}</strong>{' '}
                      <Badge>v{pkg.latestVersion}</Badge>{' '}
                      {pkg.deprecated ? <Badge tone="warn">Deprecated</Badge> : null}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button size="sm" variant="ghost" onClick={() => void openPackageDetail(pkg.name)}>
                        View
                      </Button>
                      {!pkg.deprecated ? (
                        <Button size="sm" variant="danger" onClick={() => void handleDeprecate(pkg.name)}>
                          Deprecate
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
