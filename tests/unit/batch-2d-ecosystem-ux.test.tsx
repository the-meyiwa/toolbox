import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createStore } from '@kernel/store';
import { DEFAULT_SETTINGS } from '@kernel/settings/settings-service';
import type { AppManifest, InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing, RemotePublisherProfile } from '@runtime/marketplace';
import type { ToolboxSDK } from '@sdk/types';
import AppManagerApp from '@apps/app-manager/AppManagerApp';
import { ReleasePublishPanel } from '@apps/developer-studio/ReleasePublishPanel';
import { PermissionDialog } from '@shell/PermissionDialog';

afterEach(() => {
  cleanup();
});

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: 'dev.acme.widget',
    name: 'Acme Widget',
    shortName: 'Widget',
    version: '1.0.0',
    description: 'A test third-party application.',
    class: 'store',
    category: 'utilities',
    developer: { id: 'acme', name: 'Acme Labs', verified: true },
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: {
      defaultWidth: 640,
      defaultHeight: 440,
      minWidth: 320,
      minHeight: 220,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: ['storage'],
    ...overrides,
  };
}

function makeRecord(
  manifest: AppManifest,
  provenance: InstalledAppRecord['provenance'],
): InstalledAppRecord {
  return {
    manifest,
    source: { html: '<div/>', css: '', js: '' },
    installedAt: 1000,
    updatedAt: 1000,
    enabled: true,
    versionHistory: [],
    provenance,
  };
}

function makeListing(
  manifest: AppManifest,
  overrides: Partial<MarketplaceListing> = {},
): MarketplaceListing {
  return {
    appId: manifest.id,
    manifest,
    source: { html: '<div/>', css: '', js: '' },
    pricing: { model: 'free' },
    changelog: [{ version: manifest.version, date: '2026-12-30', summary: 'Initial release' }],
    reviews: [],
    reports: [],
    downloads: 12,
    publishedAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function createMockSdk(opts: {
  records?: Record<string, InstalledAppRecord>;
  listings?: Record<string, MarketplaceListing>;
  launchArgs?: Record<string, unknown>;
  remotePublisher?: RemotePublisherProfile | null;
  installPackage?: ReturnType<typeof vi.fn>;
  installFromRemoteStore?: ReturnType<typeof vi.fn>;
  updateFromRemoteStore?: ReturnType<typeof vi.fn>;
  submitStoreReport?: ReturnType<typeof vi.fn>;
  assessUpdateImpact?: ReturnType<typeof vi.fn>;
}) {
  const registryStore = createStore<Record<string, InstalledAppRecord>>(opts.records ?? {});
  const marketplaceStore = createStore({
    listings: opts.listings ?? {},
    offline: false,
    lastSyncedAt: 1000,
    etag: null as string | null,
  });
  const permissionsStore = createStore<Record<string, Record<string, 'granted' | 'denied' | 'prompt'>>>({});
  const settingsStore = createStore(DEFAULT_SETTINGS);

  const installPackage = opts.installPackage ?? vi.fn(async (m: AppManifest) => makeRecord(m, {
    category: 'store',
    installSource: 'store-remote',
    trustLevel: 'verified-publisher',
    publisherId: m.developer.id,
    installedVersion: m.version,
  }));
  const installFromRemoteStore = opts.installFromRemoteStore ?? vi.fn(async () => ({}) as InstalledAppRecord);
  const updateFromRemoteStore = opts.updateFromRemoteStore ?? vi.fn(async () => ({}) as InstalledAppRecord);
  const submitStoreReport = opts.submitStoreReport ?? vi.fn(async () => ({ syncedToServer: true, serverReportId: 'rep-1' }));
  const fetchRemotePublisher = vi.fn(async () => opts.remotePublisher ?? null);
  const syncRemoteCatalog = vi.fn(async () => ({ ok: true, offline: false, count: 1, syncedAt: Date.now() }));

  const sdk = {
    sdkVersion: '1.0.0',
    app: {
      id: 'com.toolbox.apps',
      name: 'Tools Manager',
      version: '1.0.0',
      instanceId: 'inst-1',
      launchArgs: opts.launchArgs,
    },
    lifecycle: {
      ready: vi.fn(),
      onSuspend: () => () => {},
      onResume: () => () => {},
      onBeforeClose: () => () => {},
    },
    window: {
      setTitle: vi.fn(async () => {}),
      setBadge: vi.fn(async () => {}),
      requestAttention: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      getBounds: vi.fn(async () => null),
    },
    menus: {
      setMenus: vi.fn(async () => {}),
      onAction: () => () => {},
    },
    fs: {
      readText: vi.fn(async () => ''),
    },
    storage: {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      keys: vi.fn(async () => []),
      clear: vi.fn(async () => {}),
      usage: vi.fn(async () => ({ appId: 'com.toolbox.apps', keyCount: 0, bytesUsed: 0, maxBytes: 1024 })),
    },
    clipboard: { readText: vi.fn(async () => ''), writeText: vi.fn(async () => {}) },
    notifications: { send: vi.fn(async () => {}) },
    theme: { get: () => 'light' as const, onChange: () => () => {} },
    intents: {
      dispatch: vi.fn(async () => null),
      onHandle: () => () => {},
      listHandlers: vi.fn(async () => []),
    },
    net: { fetch: vi.fn() },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    system: {
      registry: { store: registryStore, get: (id: string) => registryStore.getState()[id] },
      marketplace: {
        store: marketplaceStore,
        get: (id: string) => marketplaceStore.getState().listings[id],
        fetchRemotePublisher,
        syncRemoteCatalog,
      },
      permissions: {
        store: permissionsStore,
        getAppPermissions: () => [],
        revokePermission: vi.fn(),
      },
      settings: {
        store: settingsStore,
        toggleDockPin: vi.fn(),
      },
      plugins: { listCatalog: () => [] },
      isolatedStorage: {
        usage: vi.fn(async () => ({ appId: 'test', keyCount: 0, bytesUsed: 0, maxBytes: 1024 })),
      },
      installPackage,
      installFromRemoteStore,
      updateFromRemoteStore,
      submitStoreReport,
      assessUpdateImpact: opts.assessUpdateImpact,
      launchApp: vi.fn(async () => ({ instanceId: 'i', windowId: 'w' })),
    },
  } as unknown as ToolboxSDK;

  return {
    sdk,
    installPackage,
    installFromRemoteStore,
    updateFromRemoteStore,
    submitStoreReport,
    fetchRemotePublisher,
  };
}

describe('Batch 2D: Tools Manager UX', () => {
  it('filters installed apps across all 4 ecosystem categories and displays honest trust tiers', () => {
    const sysManifest = makeManifest({
      id: 'com.toolbox.files',
      name: 'Files',
      class: 'system',
      developer: { id: 'madselkie', name: 'Madselkie', verified: true },
      runtime: { mode: 'native', entry: 'builtin:files', minSdkVersion: '1.0.0' },
    });
    const storeManifest = makeManifest({ id: 'dev.acme.store-app', name: 'Store App', class: 'store' });
    const devManifest = makeManifest({
      id: 'dev.local.workbench',
      name: 'Local Workbench',
      class: 'developer',
      developer: { id: 'local', name: 'Workspace Developer', verified: false },
    });
    const privManifest = makeManifest({
      id: 'priv.org.internal',
      name: 'Org Internal Tool',
      class: 'private',
      developer: { id: 'org-pub', name: 'Org Publisher', verified: false },
    });

    const { sdk } = createMockSdk({
      records: {
        [sysManifest.id]: makeRecord(sysManifest, {
          category: 'system',
          installSource: 'system-builtin',
          trustLevel: 'platform',
          publisherId: 'madselkie',
          installedVersion: '1.0.0',
        }),
        [storeManifest.id]: makeRecord(storeManifest, {
          category: 'store',
          installSource: 'store-remote',
          trustLevel: 'verified-publisher',
          publisherId: 'acme',
          installedVersion: '1.0.0',
        }),
        [devManifest.id]: makeRecord(devManifest, {
          category: 'developer',
          installSource: 'developer-studio',
          trustLevel: 'local-developer',
          publisherId: 'local',
          installedVersion: '1.0.0',
        }),
        [privManifest.id]: makeRecord(privManifest, {
          category: 'private',
          installSource: 'private-distribution',
          trustLevel: 'self-declared',
          publisherId: 'org-pub',
          installedVersion: '1.0.0',
        }),
      },
    });

    render(<AppManagerApp sdk={sdk} />);

    const filtersToggle = screen.getByRole('button', { name: 'Filters' });
    expect(filtersToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(filtersToggle);
    expect(filtersToggle.getAttribute('aria-expanded')).toBe('true');

    expect(screen.getByRole('button', { name: 'All (4)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'System (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Store (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Developer (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Private (1)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Developer (1)' }));
    expect(screen.getByText('Local Workbench')).toBeTruthy();
    expect(screen.queryByText('Store App')).toBeNull();
    expect(screen.getByText('Local Dev')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Private (1)' }));
    expect(screen.getByText('Org Internal Tool')).toBeTruthy();
    expect(screen.getByText('Self-Declared')).toBeTruthy();
  });

  it('opens Publisher Profile view with remote signing keys and publisher listings', async () => {
    const manifest = makeManifest({ id: 'dev.acme.widget', name: 'Acme Widget' });
    const listing = makeListing(manifest, { remote: true, ownerPublisher: 'acme' });

    const { sdk, fetchRemotePublisher } = createMockSdk({
      listings: { [manifest.id]: listing },
      launchArgs: { tab: 'store', storeAppId: manifest.id },
      remotePublisher: {
        handle: 'acme',
        displayName: 'Acme Labs',
        verified: true,
        status: 'active',
        bio: 'Independent software tools.',
        website: 'https://acme.example.com',
        keys: [
          {
            fingerprint: 'ed25519:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            publicKeySpkiBase64: 'MCowBQYDK2VwAyEAzlSVon9pMS0+q91t1rAHmNASm2sH+AihFpbQTi39bUU=',
          },
        ],
      },
    });

    render(<AppManagerApp sdk={sdk} />);

    fireEvent.click(screen.getByRole('button', { name: 'Acme Labs' }));
    await waitFor(() => expect(fetchRemotePublisher).toHaveBeenCalledWith('acme'));
    expect(await screen.findByText('Independent software tools.')).toBeTruthy();
    expect(screen.getByText('Registered Signing Keys')).toBeTruthy();
    expect(screen.getByText('Applications by Acme Labs')).toBeTruthy();
    expect(screen.getByText('Acme Widget')).toBeTruthy();
  });

  it('requires explicit confirmation before installing missing Store dependencies and submits reports', async () => {
    const depManifest = makeManifest({ id: 'dev.acme.core', name: 'Acme Core', version: '1.2.0' });
    const appManifest = makeManifest({
      id: 'dev.acme.suite',
      name: 'Acme Suite',
      dependencies: { 'dev.acme.core': '^1.0.0' },
    });
    const depListing = makeListing(depManifest);
    const appListing = makeListing(appManifest);

    const { sdk, installPackage, submitStoreReport } = createMockSdk({
      listings: {
        [depManifest.id]: depListing,
        [appManifest.id]: appListing,
      },
      launchArgs: { tab: 'store', storeAppId: appManifest.id },
    });

    render(<AppManagerApp sdk={sdk} />);

    expect(screen.getByText('Required Dependencies')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(installPackage).not.toHaveBeenCalled();
    expect(screen.getByText('Install Required Dependencies')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Install Dependencies & App' }));
    await waitFor(() => expect(installPackage).toHaveBeenCalledTimes(2));

    // Report dialog
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(screen.getByText('Report Acme Suite')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Describe the issue clearly…'), {
      target: { value: 'Suspicious network access.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }));
    await waitFor(() =>
      expect(submitStoreReport).toHaveBeenCalledWith('dev.acme.suite', {
        category: 'security',
        reason: 'Suspicious network access.',
        version: '1.0.0',
      }),
    );
  });

  it('routes remote Store updates through permission-diff confirmation and updateFromRemoteStore', async () => {
    const installedManifest = makeManifest({ id: 'dev.acme.remote', name: 'Remote App', version: '1.0.0', permissions: ['storage'] });
    const updatedManifest = makeManifest({
      id: 'dev.acme.remote',
      name: 'Remote App',
      version: '2.0.0',
      permissions: ['storage', 'notifications'],
    });
    const listing = makeListing(updatedManifest, { remote: true });

    const assessUpdateImpact = vi.fn(() => ({
      appId: 'dev.acme.remote',
      appName: 'Remote App',
      currentVersion: '1.0.0',
      targetVersion: '2.0.0',
      sdkCompatible: true,
      requiredSdkVersion: '1.0.0',
      currentSdkVersion: '1.0.0',
      outgoingDependencies: { satisfied: true, issues: [] },
      brokenDependents: [],
      permissionDelta: { added: ['notifications'], removed: [] },
      policyIssues: [],
      canApplyWithoutForce: true,
      canApplyWithForce: true,
    }));

    const { sdk, updateFromRemoteStore } = createMockSdk({
      records: {
        'dev.acme.remote': makeRecord(installedManifest, {
          category: 'store',
          installSource: 'store-remote',
          trustLevel: 'verified-publisher',
          publisherId: 'acme',
          installedVersion: '1.0.0',
        }),
      },
      listings: { 'dev.acme.remote': listing },
      launchArgs: { tab: 'store', storeAppId: 'dev.acme.remote' },
      assessUpdateImpact,
    });

    render(<AppManagerApp sdk={sdk} />);

    fireEvent.click(screen.getByRole('button', { name: 'Update to v2.0.0' }));
    expect(assessUpdateImpact).toHaveBeenCalled();
    expect(screen.getByText('Review Update Impact')).toBeTruthy();
    expect(screen.getByText('New Permissions Requested')).toBeTruthy();
    expect(updateFromRemoteStore).not.toHaveBeenCalled();

    const confirmButtons = screen.getAllByRole('button', { name: 'Update to v2.0.0' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() =>
      expect(updateFromRemoteStore).toHaveBeenCalledWith('dev.acme.remote', '2.0.0', undefined),
    );
  });
});

describe('Batch 2D: PermissionDialog provenance context', () => {
  it('displays requesting app category, honest trust tier, and permission risk', () => {
    const onDecision = vi.fn();
    render(
      <PermissionDialog
        request={{
          id: 'req-1',
          appId: 'dev.unknown.tool',
          appName: 'Side Tool',
          permission: 'fs:write',
          appIcon: { kind: 'builtin', name: 'apps' },
          category: 'developer',
          trustLevel: 'self-declared',
          publisherName: 'Unknown Dev',
          reason: 'Save generated report',
        }}
        onDecision={onDecision}
      />,
    );

    expect(screen.getByText('Side Tool')).toBeTruthy();
    expect(screen.getByText('Developer')).toBeTruthy();
    expect(screen.getByText('Self-Declared')).toBeTruthy();
    expect(screen.getByText('Unknown Dev · dev.unknown.tool')).toBeTruthy();
    expect(screen.getByText('high risk')).toBeTruthy();
  });
});

describe('Batch 2D: Developer Studio ReleasePublishPanel', () => {
  it('surfaces pre-flight failures, version bump guard, permission diffs, and deprecation controls', () => {
    const prevManifest = makeManifest({
      id: 'dev.acme.calc',
      name: 'Calc',
      version: '1.0.0',
      permissions: ['storage', 'clipboard:read'],
    });
    const nextManifest = makeManifest({
      id: 'dev.acme.calc',
      name: 'Calc',
      version: '1.0.0',
      permissions: ['storage', 'notifications'],
    });
    const existingListing = makeListing(prevManifest);
    const onBumpVersion = vi.fn();
    const onDeprecateListing = vi.fn();

    render(
      <ReleasePublishPanel
        mode="loom"
        valid
        manifest={nextManifest}
        source={{ html: '<div/>', css: '', js: '' }}
        totalBytes={2048}
        publisherName="Acme Labs"
        existingListing={existingListing}
        registryState={{}}
        marketplaceListings={{ [prevManifest.id]: existingListing }}
        previewHealthy
        previewErrorCount={0}
        loomTestSummary={{ passed: 3, failed: 0, total: 3 }}
        changelog="Added notifications"
        onChangelogChange={vi.fn()}
        onBumpVersion={onBumpVersion}
        onInstallLocally={vi.fn()}
        onExportPackage={vi.fn()}
        onPublishToStore={vi.fn()}
        onDeprecateListing={onDeprecateListing}
        onUnpublishFromStore={vi.fn()}
        canPublishToStore
      />,
    );

    expect(screen.getByText('Pre-Flight Checks (Loom Bundle)')).toBeTruthy();
    expect(screen.getByText('3/3 tests passed')).toBeTruthy();
    expect(screen.getByText('Permission Changes vs v1.0.0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish Update to Store' })).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: '+patch' }));
    expect(onBumpVersion).toHaveBeenCalledWith('patch');

    fireEvent.click(screen.getByRole('button', { name: 'Deprecate Listing' }));
    fireEvent.change(screen.getByLabelText('Deprecation reason'), {
      target: { value: 'Replaced by Calc v2' },
    });
    fireEvent.change(screen.getByLabelText('Replacement app ID'), {
      target: { value: 'dev.acme.calc2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Deprecation' }));
    expect(onDeprecateListing).toHaveBeenCalledWith({
      reason: 'Replaced by Calc v2',
      replacementAppId: 'dev.acme.calc2',
    });
  });

  it('blocks pre-flight when network permission lacks allowlist and guides private apps cleanly', () => {
    const privateManifest = makeManifest({
      id: 'priv.acme.internal',
      name: 'Internal Ops',
      class: 'private',
      permissions: ['network'],
      networkAllowlist: [],
    });

    render(
      <ReleasePublishPanel
        mode="web"
        valid
        manifest={privateManifest}
        source={{ html: '<div/>', css: '', js: '' }}
        totalBytes={1024}
        publisherName="Acme Labs"
        registryState={{}}
        marketplaceListings={{}}
        previewHealthy={false}
        previewErrorCount={0}
        changelog="Initial"
        onChangelogChange={vi.fn()}
        onInstallLocally={vi.fn()}
        onExportPackage={vi.fn()}
        onPublishToStore={vi.fn()}
        onUnpublishFromStore={vi.fn()}
        canPublishToStore
      />,
    );

    expect(screen.getByText('Network permission declared without any allowed HTTPS origins.')).toBeTruthy();
    expect(screen.getByText('Private Application Distribution')).toBeTruthy();
    expect(screen.getByText('Private Only')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Install Locally' })).toHaveProperty('disabled', true);
  });
});
