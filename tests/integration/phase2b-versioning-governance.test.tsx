import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import AppManagerApp from '@apps/app-manager/AppManagerApp';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime, DependentCompatibilityError } from '@runtime/lifecycle';
import { satisfiesVersionConstraint } from '@runtime/app-registry';
import { MarketplaceService } from '@runtime/marketplace';
import type { AppManifest, AppSourceBundle } from '@runtime/manifest';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: 'dev.acme.corelib',
    name: 'Acme CoreLib',
    shortName: 'CoreLib',
    version: '1.2.0',
    description: 'Batch 2B versioning and governance test application.',
    class: 'store',
    category: 'utilities',
    developer: { id: 'acme-dev', name: 'Acme Labs', verified: true },
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: {
      defaultWidth: 540,
      defaultHeight: 400,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: ['storage', 'notifications'],
    ...overrides,
  };
}

function makeSource(label = 'v1'): AppSourceBundle {
  return {
    html: `<main><h1>${label}</h1></main>`,
    css: 'body { margin: 0; }',
    js: 'Toolbox.lifecycle.ready();',
  };
}

function grantPublisher(kernel: ToolboxKernel, developerId = 'acme-dev', accountId = 'acct-pub-1') {
  kernel.entitlements.applyServerSnapshot({
    user: {
      accountId,
      authenticated: true,
      email: `${developerId}@example.test`,
      role: 'developer',
      cloudSyncEnabled: true,
      cloudQuotaBytes: 128 * 1024 * 1024,
    },
    developer: {
      registered: true,
      developerId,
      publisherName: developerId,
      verified: true,
      subscriptionStatus: 'active',
      currentPeriodEnd: Date.now() + 86_400_000,
    },
    syncedAt: Date.now(),
    source: 'server',
  });
}

describe('Phase 2 — Batch 2B: Versioning, Pre-Mutation Update Impact, Rule #4 & Store Governance', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    kernel.dispose();
  });

  it('calculates pre-mutation update impact without mutating state, enforces Rule #4 in runtime & Tools Manager UI, and never cascade-uninstalls dependents', async () => {
    grantPublisher(kernel, 'acme-dev');

    const coreV1 = makeManifest({
      id: 'dev.acme.corelib',
      name: 'Acme CoreLib',
      version: '1.2.0',
      permissions: ['storage', 'notifications'],
    });
    const clientApp = makeManifest({
      id: 'dev.acme.client',
      name: 'Acme Client',
      version: '1.0.0',
      permissions: ['storage'],
      dependencies: { 'dev.acme.corelib': '^1.0.0' },
    });

    // Publish and install v1.2.0 + dependent client
    runtime.publishStoreListing(coreV1, makeSource('core-1.2'), {
      changelog: 'Initial 1.2 release',
      pricing: { model: 'free' },
    });
    await runtime.installPackage(coreV1, makeSource('core-1.2'), { installSource: 'store-remote' });
    await runtime.installPackage(clientApp, makeSource('client-1.0'), {
      installSource: 'store-remote',
    });
    runtime.permissions.setGrant(coreV1.id, 'notifications', 'granted');
    const runningCore = await runtime.launchApp(coreV1.id);
    await kernel.isolatedStorage.set(coreV1.id, 'saved', 'v1-data');

    // Publish breaking v2.0.0 that adds fs:write and drops notifications
    const coreV2 = makeManifest({
      ...coreV1,
      version: '2.0.0',
      permissions: ['storage', 'fs:write'],
    });
    runtime.publishStoreListing(coreV2, makeSource('core-2.0'), {
      changelog: 'Major breaking v2 release',
      pricing: { model: 'free' },
    });

    // 1. Pre-mutation assessment calculates full impact without modifying anything
    const impact = runtime.assessUpdateImpact(coreV1.id, coreV2, { installSource: 'store-remote' });
    expect(impact.direction).toBe('upgrade');
    expect(impact.sdkCompatible).toBe(true);
    expect(impact.permissionDelta.added).toEqual(['fs:write']);
    expect(impact.permissionDelta.removed).toEqual(['notifications']);
    expect(impact.brokenDependents).toHaveLength(1);
    expect(impact.brokenDependents[0]).toMatchObject({
      appId: clientApp.id,
      appName: clientApp.name,
      requiredVersion: '^1.0.0',
      targetVersion: '2.0.0',
    });
    expect(impact.canApplyWithoutForce).toBe(false);
    expect(impact.canApplyWithForce).toBe(true);

    // State was NOT mutated by assessment
    expect(runtime.registry.get(coreV1.id)?.manifest.version).toBe('1.2.0');
    expect(Object.keys(runtime.instancesStore.getState())).toContain(runningCore.instanceId);

    // Enriched getAvailableUpdates exposes the pre-mutation impact directly
    const updates = runtime.getAvailableUpdates();
    const coreUpdate = updates.find((u) => u.appId === coreV1.id)!;
    expect(coreUpdate.addedPermissions).toEqual(['fs:write']);
    expect(coreUpdate.removedPermissions).toEqual(['notifications']);
    expect(coreUpdate.brokenDependents).toHaveLength(1);
    expect(coreUpdate.sdkCompatible).toBe(true);

    // 2. Direct updatePackage blocks by default with DependentCompatibilityError
    let caught: unknown;
    try {
      await runtime.updatePackage(coreV1.id, coreV2, makeSource('core-2.0'), {
        installSource: 'store-remote',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DependentCompatibilityError);
    expect((caught as DependentCompatibilityError).brokenDependents).toHaveLength(1);
    expect(runtime.registry.get(coreV1.id)?.manifest.version).toBe('1.2.0');
    expect(Object.keys(runtime.instancesStore.getState())).toContain(runningCore.instanceId);
    expect(await kernel.isolatedStorage.get(coreV1.id, 'saved')).toBe('v1-data');

    // 3. Tools Manager UI opens Review Update Impact dialog BEFORE mutating, disables Force Update until acknowledged
    const managerInst = await runtime.launchApp('com.toolbox.apps', {
      tab: 'store',
      storeAppId: coreV1.id,
    });
    render(<AppManagerApp sdk={managerInst.bridge.createDirectSdk()} />);

    const updateBtn = await screen.findByRole('button', { name: /Update to v2\.0\.0/i });
    fireEvent.click(updateBtn);

    expect(await screen.findByText(/Review Update Impact/i)).toBeTruthy();
    expect(screen.getByText(/New Permissions Requested/i)).toBeTruthy();
    expect(screen.getByText(/Permissions Removed/i)).toBeTruthy();
    expect(screen.getByText(/Dependent Applications Affected \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Acme Client/i)).toBeTruthy();
    expect(screen.getByText(/Requires \^1\.0\.0/i)).toBeTruthy();

    // Still not mutated while dialog is open
    expect(runtime.registry.get(coreV1.id)?.manifest.version).toBe('1.2.0');

    const forceBtn = screen.getByRole('button', { name: /Force Update/i }) as HTMLButtonElement;
    expect(forceBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(forceBtn.disabled).toBe(false);
    fireEvent.click(forceBtn);

    await waitFor(() => {
      expect(runtime.registry.get(coreV1.id)?.manifest.version).toBe('2.0.0');
    });

    // Removed permission pruned; KV preserved; dependent app NOT cascade-uninstalled & shows incompatibility
    expect(runtime.permissions.getDecision(coreV1.id, 'notifications')).toBeUndefined();
    expect(await kernel.isolatedStorage.get(coreV1.id, 'saved')).toBe('v1-data');
    expect(runtime.registry.get(clientApp.id)).toBeTruthy();
    const depCheck = runtime.registry.checkDependencies(clientApp);
    expect(depCheck.satisfied).toBe(false);
    expect(depCheck.issues[0]).toMatchObject({
      appId: coreV1.id,
      reason: 'incompatible',
      installedVersion: '2.0.0',
    });
  });

  it('enforces Rule #4 on rollback with pre-mutation assessment, explicit force override, and permission pruning, while hard-blocking SDK-incompatible updates', async () => {
    const libV0 = makeManifest({
      id: 'dev.acme.lib-rb',
      name: 'Rollback Lib',
      version: '0.9.0',
      permissions: ['storage'],
    });
    const libV1 = makeManifest({
      ...libV0,
      version: '1.2.0',
      permissions: ['storage', 'fs:read'],
    });
    const consumer = makeManifest({
      id: 'dev.acme.consumer',
      name: 'Consumer App',
      version: '1.0.0',
      permissions: ['storage'],
      dependencies: { 'dev.acme.lib-rb': '^1.0.0' },
    });

    await runtime.installPackage(libV0, makeSource('0.9'), { installSource: 'package-file' });
    await runtime.updatePackage(libV0.id, libV1, makeSource('1.2'), {
      installSource: 'package-file',
    });
    runtime.permissions.setGrant(libV0.id, 'fs:read', 'granted');
    await runtime.installPackage(consumer, makeSource('consumer'), {
      installSource: 'package-file',
    });

    // 1. Pre-mutation rollback assessment detects downgrade, removed fs:read, and broken dependent
    const rbImpact = runtime.assessRollbackImpact(libV0.id, '0.9.0');
    expect(rbImpact.direction).toBe('downgrade');
    expect(rbImpact.permissionDelta.removed).toEqual(['fs:read']);
    expect(rbImpact.brokenDependents).toHaveLength(1);
    expect(rbImpact.canApplyWithoutForce).toBe(false);
    expect(rbImpact.canApplyWithForce).toBe(true);
    expect(runtime.registry.get(libV0.id)?.manifest.version).toBe('1.2.0');

    // 2. Default rollback blocks with DependentCompatibilityError
    await expect(runtime.rollbackPackage(libV0.id, '0.9.0')).rejects.toBeInstanceOf(
      DependentCompatibilityError,
    );
    expect(runtime.registry.get(libV0.id)?.manifest.version).toBe('1.2.0');

    // 3. Explicit force rollback applies 0.9.0, prunes fs:read, and keeps consumer installed
    await runtime.rollbackPackage(libV0.id, '0.9.0', { force: true });
    expect(runtime.registry.get(libV0.id)?.manifest.version).toBe('0.9.0');
    expect(runtime.permissions.getDecision(libV0.id, 'fs:read')).toBeUndefined();
    expect(runtime.registry.get(consumer.id)).toBeTruthy();

    // 4. SDK-incompatible update is a HARD BLOCK even with force: true
    const futureSdkManifest = makeManifest({
      ...libV0,
      version: '3.0.0',
      runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '99.0.0' },
    });
    const sdkImpact = runtime.assessUpdateImpact(libV0.id, futureSdkManifest, {
      installSource: 'package-file',
    });
    expect(sdkImpact.sdkCompatible).toBe(false);
    expect(sdkImpact.canApplyWithoutForce).toBe(false);
    expect(sdkImpact.canApplyWithForce).toBe(false);

    await expect(
      runtime.updatePackage(libV0.id, futureSdkManifest, makeSource('3.0'), {
        installSource: 'package-file',
        force: true,
      }),
    ).rejects.toThrow(/incompatible with Toolbox runtime SDK/i);
  });

  it('enforces Store monotonic versioning, publisher ownership, deprecation disclosure, and safe unpublish without removing installed copies', async () => {
    grantPublisher(kernel, 'acme-dev');

    const v1 = makeManifest({
      id: 'dev.acme.govtool',
      name: 'Governance Tool',
      version: '1.0.0',
    });
    runtime.publishStoreListing(v1, makeSource('1.0'), {
      changelog: 'Initial release',
      pricing: { model: 'free' },
    });

    // Duplicate version rejected without allowSameVersionDraft
    expect(() =>
      runtime.publishStoreListing(v1, makeSource('1.0-dup'), {
        changelog: 'Duplicate',
        pricing: { model: 'free' },
      }),
    ).toThrow(/already published/i);

    // Downgrade rejected unconditionally
    expect(() =>
      runtime.publishStoreListing(
        makeManifest({ ...v1, version: '0.9.0' }),
        makeSource('0.9'),
        { changelog: 'Downgrade', pricing: { model: 'free' }, allowSameVersionDraft: true },
      ),
    ).toThrow(/must be greater/i);

    // Higher SemVer succeeds
    const v11 = makeManifest({ ...v1, version: '1.1.0' });
    const published = runtime.publishStoreListing(v11, makeSource('1.1'), {
      changelog: 'Bug fixes and polish',
      pricing: { model: 'free' },
    });
    expect(published.manifest.version).toBe('1.1.0');
    expect(published.changelog[0]?.version).toBe('1.1.0');

    // Install into user's registry before deprecating/unpublishing
    await runtime.installPackage(v11, makeSource('1.1'), { installSource: 'store-remote' });

    // Foreign developer cannot deprecate another publisher's listing
    grantPublisher(kernel, 'other-dev', 'acct-other');
    expect(() =>
      runtime.deprecateStoreListing(v1.id, { reason: 'Hijack deprecation' }),
    ).toThrow(/owned by publisher/i);

    // Original owner deprecates listing with replacement guidance
    grantPublisher(kernel, 'acme-dev', 'acct-pub-1');
    const deprecated = runtime.deprecateStoreListing(v1.id, {
      reason: 'Superseded by Governance Suite',
      replacementAppId: 'dev.acme.govsuite',
    });
    expect(deprecated.deprecated?.reason).toBe('Superseded by Governance Suite');
    expect(deprecated.deprecated?.replacementAppId).toBe('dev.acme.govsuite');

    // Tools Manager Store detail surfaces Deprecated badge and notice
    const managerInst = await runtime.launchApp('com.toolbox.apps', {
      tab: 'store',
      storeAppId: v1.id,
    });
    render(<AppManagerApp sdk={managerInst.bridge.createDirectSdk()} />);
    expect(await screen.findByText(/Deprecated Application/i)).toBeTruthy();
    expect(screen.getByText(/Superseded by Governance Suite/i)).toBeTruthy();

    // Unpublishing removes listing from Store discovery while leaving installed user copy intact
    expect(runtime.unpublishStoreListing(v1.id)).toBe(true);
    expect(runtime.marketplace.get(v1.id)).toBeUndefined();
    expect(runtime.registry.get(v1.id)?.manifest.version).toBe('1.1.0');
  });

  it('adversarial: enforces TOCTOU revalidation, concurrent update serialization, transitive dependents, strict SemVer/prerelease semantics, and non-bypassable force boundaries', async () => {
    // 1. Strict SemVer range & prerelease isolation
    expect(satisfiesVersionConstraint('1.2.5', '~1.2.0')).toBe(true);
    expect(satisfiesVersionConstraint('1.3.0', '~1.2.0')).toBe(false);
    expect(satisfiesVersionConstraint('0.2.9', '^0.2.3')).toBe(true);
    expect(satisfiesVersionConstraint('0.3.0', '^0.2.3')).toBe(false);
    expect(satisfiesVersionConstraint('1.2.0', '1.2.0')).toBe(true);
    expect(satisfiesVersionConstraint('1.2.1', '1.2.0')).toBe(false);
    expect(satisfiesVersionConstraint('1.5.0', '>=1.0.0 <2.0.0')).toBe(true);
    expect(satisfiesVersionConstraint('2.0.0', '>=1.0.0 <2.0.0')).toBe(false);
    expect(satisfiesVersionConstraint('1.3.0-alpha.1', '^1.0.0')).toBe(false);
    expect(satisfiesVersionConstraint('1.3.0-alpha.1', '*')).toBe(false);
    expect(satisfiesVersionConstraint('1.3.0-alpha.2', '^1.3.0-alpha.1')).toBe(true);
    expect(satisfiesVersionConstraint('1.2.0', 'not-a-valid-range')).toBe(false);

    // 2. Transitive dependency graph: A (1.2.0) <- B (~1.2.0) <- C (^1.0.0 of B)
    const appA = makeManifest({
      id: 'dev.acme.base-a',
      name: 'Base A',
      version: '1.2.0',
      permissions: ['storage'],
    });
    const appB = makeManifest({
      id: 'dev.acme.mid-b',
      name: 'Mid B',
      version: '1.0.0',
      permissions: ['storage'],
      dependencies: { 'dev.acme.base-a': '~1.2.0' },
    });
    const appC = makeManifest({
      id: 'dev.acme.top-c',
      name: 'Top C',
      version: '1.0.0',
      permissions: ['storage'],
      dependencies: { 'dev.acme.mid-b': '^1.0.0' },
    });

    await runtime.installPackage(appA, makeSource('a-1.2'), { installSource: 'package-file' });

    // TOCTOU check: assess v1.3.0 BEFORE B & C exist -> looks clean
    const appAv13 = makeManifest({ ...appA, version: '1.3.0' });
    const preAssessment = runtime.assessUpdateImpact(appA.id, appAv13, {
      installSource: 'package-file',
    });
    expect(preAssessment.canApplyWithoutForce).toBe(true);

    // Now B & C are installed BEFORE updatePackage executes
    await runtime.installPackage(appB, makeSource('b-1.0'), { installSource: 'package-file' });
    await runtime.installPackage(appC, makeSource('c-1.0'), { installSource: 'package-file' });

    // Execution MUST revalidate immediately and catch BOTH direct B and transitive C
    let toctouErr: unknown;
    try {
      await runtime.updatePackage(appA.id, appAv13, makeSource('a-1.3'), {
        installSource: 'package-file',
      });
    } catch (err) {
      toctouErr = err;
    }
    expect(toctouErr).toBeInstanceOf(DependentCompatibilityError);
    const broken = (toctouErr as DependentCompatibilityError).brokenDependents;
    expect(broken).toHaveLength(2);
    expect(broken.find((d) => d.appId === appB.id)).toMatchObject({
      transitive: false,
      requiredVersion: '~1.2.0',
    });
    expect(broken.find((d) => d.appId === appC.id)).toMatchObject({
      transitive: true,
      viaAppId: appB.id,
    });
    expect(runtime.registry.get(appA.id)?.manifest.version).toBe('1.2.0');

    // 3. Concurrent updates serialize cleanly without partial state
    const v121 = makeManifest({ ...appA, version: '1.2.1' });
    const v122 = makeManifest({ ...appA, version: '1.2.2' });
    const [r1, r2] = await Promise.all([
      runtime.updatePackage(appA.id, v121, makeSource('1.2.1'), { installSource: 'package-file' }),
      runtime.updatePackage(appA.id, v122, makeSource('1.2.2'), { installSource: 'package-file' }),
    ]);
    expect(r1.manifest.version).toBe('1.2.1');
    expect(r2.manifest.version).toBe('1.2.2');
    expect(runtime.registry.get(appA.id)?.manifest.version).toBe('1.2.2');
    expect(runtime.registry.get(appA.id)?.versionHistory.length).toBeGreaterThanOrEqual(2);

    // 4. force: true CANNOT bypass ownership mismatch or unverified publisher identity
    await expect(
      runtime.updatePackage(
        appA.id,
        makeManifest({ ...appA, version: '1.2.3', developer: { id: 'attacker', name: 'Attacker' } }),
        makeSource('hijack'),
        { installSource: 'package-file', force: true },
      ),
    ).rejects.toMatchObject({ name: 'AppPolicyError', code: 'OWNERSHIP_MISMATCH' });

    // 5. Rollback never silently grants a permission that was never granted by the user
    const permAppV1 = makeManifest({
      id: 'dev.acme.perm-rb',
      name: 'Perm Rollback',
      version: '1.0.0',
      permissions: ['storage', 'clipboard:read'],
    });
    const permAppV2 = makeManifest({
      ...permAppV1,
      version: '1.1.0',
      permissions: ['storage'],
    });
    await runtime.installPackage(permAppV1, makeSource('p1'), { installSource: 'package-file' });
    await runtime.updatePackage(permAppV1.id, permAppV2, makeSource('p2'), {
      installSource: 'package-file',
    });
    await runtime.rollbackPackage(permAppV1.id, '1.0.0');
    // clipboard:read was never granted -> must remain ungranted (undefined / prompt), NOT auto-granted
    expect(runtime.permissions.getDecision(permAppV1.id, 'clipboard:read')).toBeUndefined();
  });

  it('adversarial: blocks overwriting stable releases via draft flag, enforces server-authoritative publisher identity, validates deprecation replacement IDs, and strips private/system Store tampering', async () => {
    grantPublisher(kernel, 'acme-dev');

    const stableV1 = makeManifest({
      id: 'dev.acme.immutable',
      name: 'Immutable Release',
      version: '1.0.0',
    });
    runtime.publishStoreListing(stableV1, makeSource('stable-1.0'), {
      changelog: 'Stable 1.0',
      pricing: { model: 'free' },
    });

    // Stable release CANNOT be overwritten even with allowSameVersionDraft: true
    expect(() =>
      runtime.publishStoreListing(stableV1, makeSource('tampered-1.0'), {
        changelog: 'Silent overwrite attempt',
        pricing: { model: 'free' },
        allowSameVersionDraft: true,
      }),
    ).toThrow(/already published and immutable/i);

    // Prerelease draft CAN be updated in-place when allowSameVersionDraft: true
    const preV11 = makeManifest({ ...stableV1, version: '1.1.0-alpha.1' });
    runtime.publishStoreListing(preV11, makeSource('alpha-1'), {
      changelog: 'Alpha 1',
      pricing: { model: 'free' },
    });
    const updatedPre = runtime.publishStoreListing(preV11, makeSource('alpha-1-rev2'), {
      changelog: 'Alpha 1 rev2',
      pricing: { model: 'free' },
      allowSameVersionDraft: true,
    });
    expect(updatedPre.manifest.version).toBe('1.1.0-alpha.1');

    // Deprecation replacementAppId validation: rejects invalid syntax, self-reference, and com.toolbox.*
    expect(() =>
      runtime.deprecateStoreListing(stableV1.id, {
        reason: 'Bad replacement',
        replacementAppId: stableV1.id,
      }),
    ).toThrow(/cannot reference the deprecated app itself/i);
    expect(() =>
      runtime.deprecateStoreListing(stableV1.id, {
        reason: 'Bad syntax',
        replacementAppId: 'INVALID ID!!',
      }),
    ).toThrow(/Invalid replacement app id/i);
    expect(() =>
      runtime.deprecateStoreListing(stableV1.id, {
        reason: 'System hijack',
        replacementAppId: 'com.toolbox.files',
      }),
    ).toThrow(/reserved System namespace/i);

    // Non-server entitlement source ('local-default') rejected on publish/deprecate/unpublish
    kernel.entitlements.store.setState((prev) => ({
      ...prev,
      source: 'local-default',
    }));
    expect(() =>
      runtime.publishStoreListing(
        makeManifest({ ...stableV1, version: '2.0.0' }),
        makeSource('2.0'),
        { changelog: 'Local spoof', pricing: { model: 'free' } },
      ),
    ).toThrow(/server-verified/i);
    expect(() =>
      runtime.deprecateStoreListing(stableV1.id, { reason: 'Local spoof' }),
    ).toThrow(/server-verified/i);
    expect(() => runtime.unpublishStoreListing(stableV1.id)).toThrow(/server-verified/i);

    // Tampered persisted Store data with a private app is stripped cleanly on MarketplaceService.boot()
    localStorage.setItem(
      'toolbox.v2.marketplace',
      JSON.stringify({
        listings: {
          'priv.tampered.leak': {
            appId: 'priv.tampered.leak',
            manifest: makeManifest({ id: 'priv.tampered.leak', class: 'private' }),
            source: makeSource('leaked'),
            pricing: { model: 'free' },
            changelog: [],
            reviews: [],
            reports: [],
            downloads: 0,
            publishedAt: Date.now(),
            updatedAt: Date.now(),
          },
        },
      }),
    );
    const freshMp = new MarketplaceService();
    await freshMp.boot();
    expect(freshMp.get('priv.tampered.leak')).toBeUndefined();
  });
});
