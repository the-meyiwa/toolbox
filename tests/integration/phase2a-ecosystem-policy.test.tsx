import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import AppManagerApp from '@apps/app-manager/AppManagerApp';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import {
  AppPolicyError,
  getCategoryCapabilities,
  getEffectiveCategory,
  sanitizePersistedProvenance,
} from '@runtime/app-policy';
import { AppRuntime } from '@runtime/lifecycle';
import { generateEd25519KeyPair, signPrivateAuthLease } from '@runtime/app-signing';
import {
  validateAppManifest,
  type AppManifest,
  type AppSourceBundle,
} from '@runtime/manifest';
import { serializeAppPackage } from '@runtime/packaging';
import { exportWorkspaceSnapshot, importWorkspaceSnapshot } from '@runtime/snapshot';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: 'dev.acme.widget',
    name: 'Acme Widget',
    shortName: 'Widget',
    version: '1.0.0',
    description: 'Batch 2A ecosystem classification and policy test app.',
    class: 'store',
    category: 'utilities',
    developer: { id: 'acme-dev', name: 'Acme Labs' },
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: {
      defaultWidth: 560,
      defaultHeight: 420,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: ['storage'],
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

function grantDeveloperEntitlement(kernel: ToolboxKernel, accountId = 'acct-dev-1') {
  kernel.entitlements.applyServerSnapshot({
    user: {
      accountId,
      authenticated: true,
      email: 'dev@acme.test',
      role: 'developer',
      cloudSyncEnabled: true,
      cloudQuotaBytes: 128 * 1024 * 1024,
    },
    developer: {
      registered: true,
      developerId: 'acme-dev',
      publisherName: 'Acme Labs',
      verified: true,
      subscriptionStatus: 'active',
      currentPeriodEnd: Date.now() + 86_400_000,
    },
    syncedAt: Date.now(),
    source: 'server',
  });
}

describe('Phase 2 — Batch 2A: Classification, Provenance & Application Policies', () => {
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

  it('classifies all four formal categories (System, Store, Developer, Private) inside the single AppRegistry with accurate provenance and honest trust tiers', async () => {
    grantDeveloperEntitlement(kernel, 'acct-owner-99');

    // 1. System
    const filesRec = runtime.registry.get('com.toolbox.files')!;
    expect(getEffectiveCategory(filesRec)).toBe('system');
    expect(filesRec.provenance).toMatchObject({
      category: 'system',
      installSource: 'system-builtin',
      trustLevel: 'platform',
    });
    expect(getCategoryCapabilities('system').removable).toBe(false);

    // 2. Store (built-in official Store tool + remote Store app with verified publisher)
    const storeListing = runtime.marketplace.get('dev.toolbox.scratchpad')!;
    const storeRec = await runtime.installPackage(storeListing.manifest, storeListing.source, {
      installSource: 'store-remote',
    });
    expect(getEffectiveCategory(storeRec)).toBe('store');
    expect(storeRec.provenance).toMatchObject({
      category: 'store',
      installSource: 'store-remote',
      trustLevel: 'verified-publisher',
      publisherId: 'toolbox-community',
    });

    // 3. Developer (local Developer Studio install vs sideloaded .tbapp package)
    const devManifest = makeManifest({
      id: 'dev.acme.studio-draft',
      name: 'Studio Draft',
      class: 'developer',
    });
    const studioRec = await runtime.installPackage(devManifest, makeSource('studio'), {
      installSource: 'developer-studio',
    });
    expect(getEffectiveCategory(studioRec)).toBe('developer');
    expect(studioRec.provenance).toMatchObject({
      category: 'developer',
      installSource: 'developer-studio',
      trustLevel: 'local-developer',
      publisherId: 'acme-dev',
    });

    const sideloadManifest = makeManifest({
      id: 'dev.acme.sideloaded',
      name: 'Sideloaded Utility',
      class: 'community', // legacy class backward compatibility
      developer: { id: 'acme-dev', name: 'Acme Labs', verified: true }, // self-declared verified MUST be stripped
    });
    const sideloadRec = await runtime.installPackage(sideloadManifest, makeSource('pkg'), {
      installSource: 'package-file',
      packageHash: 'sha256-test-digest',
    });
    expect(getEffectiveCategory(sideloadRec)).toBe('developer');
    expect(sideloadRec.manifest.developer.verified).toBe(false);
    expect(sideloadRec.provenance).toMatchObject({
      category: 'developer',
      installSource: 'package-file',
      trustLevel: 'self-declared',
      packageHash: 'sha256-test-digest',
    });

    // 4. Private (account-owned private app)
    const privateManifest = makeManifest({
      id: 'priv.acme.internal-ops',
      name: 'Internal Ops',
      class: 'private',
    });
    const privateRec = await runtime.installPackage(privateManifest, makeSource('private'), {
      installSource: 'private-distribution',
    });
    expect(getEffectiveCategory(privateRec)).toBe('private');
    expect(privateRec.provenance).toMatchObject({
      category: 'private',
      installSource: 'private-distribution',
      ownerAccountId: 'acct-owner-99',
    });

    // Single authoritative registry filters cleanly across all 4 categories
    expect(runtime.registry.list({ category: 'system' }).some((r) => r.manifest.id === 'com.toolbox.files')).toBe(true);
    expect(runtime.registry.list({ category: 'store' }).map((r) => r.manifest.id)).toContain('dev.toolbox.scratchpad');
    expect(runtime.registry.list({ category: 'developer' }).map((r) => r.manifest.id)).toEqual(
      expect.arrayContaining(['dev.acme.studio-draft', 'dev.acme.sideloaded']),
    );
    expect(runtime.registry.list({ category: 'private' }).map((r) => r.manifest.id)).toEqual([
      'priv.acme.internal-ops',
    ]);
  });

  it('enforces Rule #3 end-to-end: blocks sideloading over an installed Store app by default, rejects mismatched publisher IDs unconditionally, and allows explicit same-publisher replacement in runtime & Tools Manager', async () => {
    const storeManifest = makeManifest({
      id: 'dev.acme.store-app',
      name: 'Acme Notes',
      version: '1.0.0',
      class: 'store',
      developer: { id: 'acme-dev', name: 'Acme Labs', verified: true },
    });
    await runtime.installPackage(storeManifest, makeSource('store-v1'), {
      installSource: 'store-remote',
    });
    await kernel.isolatedStorage.set(storeManifest.id, 'user-note', 'keep-safe');

    // 1. Different publisher attempting to sideload over Store app is ALWAYS rejected (even with allowStoreReplacement: true)
    const attackerManifest = makeManifest({
      id: storeManifest.id,
      name: 'Acme Notes Hijack',
      version: '2.0.0',
      class: 'community',
      developer: { id: 'evil-publisher', name: 'Evil Corp' },
    });
    await expect(
      runtime.installPackage(attackerManifest, makeSource('hijack'), {
        installSource: 'package-file',
        allowStoreReplacement: true,
      }),
    ).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'OWNERSHIP_MISMATCH',
    });
    expect(runtime.registry.get(storeManifest.id)?.manifest.version).toBe('1.0.0');
    expect(await kernel.isolatedStorage.get(storeManifest.id, 'user-note')).toBe('keep-safe');

    // 2. Unauthenticated user putting matching publisher ID "acme-dev" in a local .tbapp
    // CANNOT establish ownership over a verified Store app (even with allowStoreReplacement: true)
    const sameDevLocal = makeManifest({
      id: storeManifest.id,
      name: 'Acme Notes',
      version: '1.1.0',
      class: 'developer',
      developer: { id: 'acme-dev', name: 'Acme Labs' },
    });
    await expect(
      runtime.installPackage(sameDevLocal, makeSource('spoofed-same-id'), {
        installSource: 'package-file',
        allowStoreReplacement: true,
      }),
    ).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'UNVERIFIED_PUBLISHER_OWNERSHIP',
    });
    expect(runtime.registry.get(storeManifest.id)?.manifest.version).toBe('1.0.0');

    // 3. Once signed in with a verified matching publisher identity ("acme-dev"),
    // sideloading without explicit confirmation is STILL blocked by Rule #3 (SIDELOAD_OVER_STORE_BLOCKED)
    grantDeveloperEntitlement(kernel, 'acct-acme-owner');
    await expect(
      runtime.installPackage(sameDevLocal, makeSource('local-v1.1'), {
        installSource: 'package-file',
      }),
    ).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'SIDELOAD_OVER_STORE_BLOCKED',
    });
    expect(runtime.registry.get(storeManifest.id)?.manifest.version).toBe('1.0.0');

    // 4. Tools Manager Install Package UI surfaces confirmation prompt and allows explicit verified-publisher replacement
    const pkgText = await serializeAppPackage(sameDevLocal, makeSource('local-v1.1'));
    await kernel.vfs.writeFile('/home/Downloads/acme-notes-1.1.0.tbapp', pkgText, 'application/json');

    const managerInst = await runtime.launchApp('com.toolbox.apps', {
      packagePath: '/home/Downloads/acme-notes-1.1.0.tbapp',
    });
    render(<AppManagerApp sdk={managerInst.bridge.createDirectSdk()} />);

    const updateBtn = await screen.findByRole('button', { name: /Update Package/i });
    fireEvent.click(updateBtn);

    expect(await screen.findByText(/Replace Store Application with Local Package/i)).toBeTruthy();
    const confirmBtn = screen.getByRole('button', { name: /Confirm Replace Store App/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(runtime.registry.get(storeManifest.id)?.manifest.version).toBe('1.1.0');
    });
    expect(getEffectiveCategory(runtime.registry.get(storeManifest.id)!)).toBe('developer');
    expect(runtime.registry.get(storeManifest.id)?.provenance?.trustLevel).toBe('self-declared');
    expect(await kernel.isolatedStorage.get(storeManifest.id, 'user-note')).toBe('keep-safe');
  });

  it('enforces ownership continuity on updates, reserved com.toolbox.* namespace, and developer/private entitlement boundaries', async () => {
    // 1. Reserved com.toolbox.* namespace rejected for non-system manifests
    expect(() =>
      validateAppManifest(
        makeManifest({ id: 'com.toolbox.impostor', class: 'developer' }),
        { allowSystem: false },
      ),
    ).toThrow(/reserved for built-in System/i);

    // 2. Developer Studio install requires dev.studio.local entitlement
    await expect(
      runtime.installPackage(
        makeManifest({ id: 'dev.unauth.local', class: 'developer' }),
        makeSource('unauth'),
        { installSource: 'developer-studio' },
      ),
    ).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'ENTITLEMENT_REQUIRED',
    });

    // 3. Private distribution install requires an authenticated account
    await expect(
      runtime.installPackage(
        makeManifest({ id: 'priv.acme.unauth', class: 'private' }),
        makeSource('priv'),
        { installSource: 'private-distribution' },
      ),
    ).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // 4. Ownership continuity enforced on direct updatePackage calls
    const orig = makeManifest({
      id: 'dev.acme.owned',
      version: '1.0.0',
      class: 'developer',
      developer: { id: 'acme-dev', name: 'Acme Labs' },
    });
    await runtime.installPackage(orig, makeSource('v1'), { installSource: 'package-file' });

    const spoofedUpdate = makeManifest({
      id: 'dev.acme.owned',
      version: '1.1.0',
      class: 'developer',
      developer: { id: 'other-dev', name: 'Other Dev' },
    });
    let errCaught: unknown;
    try {
      await runtime.updatePackage('dev.acme.owned', spoofedUpdate, makeSource('v2'), {
        installSource: 'package-file',
      });
    } catch (err) {
      errCaught = err;
    }
    expect(errCaught).toBeInstanceOf(AppPolicyError);
    expect((errCaught as AppPolicyError).code).toBe('OWNERSHIP_MISMATCH');
    expect(runtime.registry.get('dev.acme.owned')?.manifest.version).toBe('1.0.0');

    // 5. Runtime Private app access enforcement: launch with verified signed lease,
    // immediate revocation on account switch/logout, and rejection for foreign accounts
    grantDeveloperEntitlement(kernel, 'acct-owner-A');
    const platformKey = await generateEd25519KeyPair('test-platform-2a');
    runtime.setPlatformLeasePublicKeys([
      {
        fingerprint: platformKey.fingerprint,
        publicKeySpkiBase64: platformKey.publicKeySpkiBase64,
      },
    ]);
    const privApp = makeManifest({
      id: 'priv.acme.vault',
      name: 'Acme Vault',
      class: 'private',
    });
    const privLease = await signPrivateAuthLease(
      {
        leaseId: 'lease-2a-owner-a',
        accountId: 'acct-owner-A',
        appId: privApp.id,
        aclVersion: 1,
      },
      platformKey,
    );
    await runtime.installPackage(privApp, makeSource('vault'), {
      installSource: 'private-distribution',
      privateAuthLease: privLease,
    });
    const privInst = await runtime.launchApp(privApp.id);
    expect(Object.keys(runtime.instancesStore.getState())).toContain(privInst.instanceId);

    // Switch to a different account -> running private app instance closes immediately & relaunch is blocked
    kernel.entitlements.setAuthenticatedUser('acct-user-B', { email: 'other@example.com' });
    await waitFor(() => {
      expect(Object.keys(runtime.instancesStore.getState())).not.toContain(privInst.instanceId);
    });
    await expect(runtime.launchApp(privApp.id)).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // Sign out (guest) -> still blocked
    kernel.entitlements.reset();
    await expect(runtime.launchApp(privApp.id)).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // 6. Runtime publishing entitlement & publisher identity binding enforcement (not just in Developer Studio UI)
    expect(() =>
      runtime.publishStoreListing(
        makeManifest({ id: 'dev.acme.pub-unauth', class: 'store' }),
        makeSource('pub'),
        { changelog: 'v1', pricing: { model: 'free' } },
      ),
    ).toThrow(/requires an authorized developer account/i);

    grantDeveloperEntitlement(kernel, 'acct-acme-pub');
    // Private apps cannot be published to public Store
    expect(() =>
      runtime.publishStoreListing(privApp, makeSource('vault'), {
        changelog: 'v1',
        pricing: { model: 'free' },
      }),
    ).toThrow(/Private applications cannot be published/i);

    // Authenticated developer "acme-dev" cannot publish under spoofed developerId "other-dev"
    expect(() =>
      runtime.publishStoreListing(
        makeManifest({
          id: 'dev.other.spoof',
          class: 'store',
          developer: { id: 'other-dev', name: 'Other Dev' },
        }),
        makeSource('spoof'),
        { changelog: 'v1', pricing: { model: 'free' } },
      ),
    ).toThrow(/does not match authenticated developer identity/i);

    // Authenticated developer "acme-dev" cannot unpublish another publisher's listing
    expect(() => runtime.unpublishStoreListing('dev.toolbox.scratchpad')).toThrow(
      /owned by publisher/i,
    );
  });

  it('prevents provenance and trust spoofing on snapshot import and persisted registry sanitization', async () => {
    const manifest = makeManifest({
      id: 'dev.acme.snapshot-check',
      name: 'Snapshot Check',
      class: 'community',
      developer: { id: 'acme-dev', name: 'Acme Labs' },
    });
    await runtime.installPackage(manifest, makeSource('v1'), {
      installSource: 'package-file',
    });

    // Crafted persisted provenance trying to claim platform trust, system-builtin, or local-developer without authorization
    const sanitized = sanitizePersistedProvenance(manifest, {
      category: 'system',
      installSource: 'system-builtin',
      trustLevel: 'platform',
      signatureKeyId: 'fake-key',
    });
    expect(sanitized.category).toBe('developer');
    expect(sanitized.installSource).toBe('package-file');
    expect(sanitized.trustLevel).toBe('self-declared');
    expect(sanitized.signatureKeyId).toBeUndefined();

    const downgradedLocalDev = sanitizePersistedProvenance(manifest, {
      installSource: 'developer-studio',
      trustLevel: 'local-developer',
    });
    expect(downgradedLocalDev.installSource).toBe('package-file');
    expect(downgradedLocalDev.trustLevel).toBe('self-declared');

    // Tamper exported snapshot to spoof verified-publisher / platform trust and import into fresh runtime
    const rawSnapshot = await exportWorkspaceSnapshot(kernel, runtime);
    const parsed = JSON.parse(rawSnapshot) as {
      packages: Array<{ manifest: AppManifest; provenance?: Record<string, unknown> }>;
    };
    const pkgEntry = parsed.packages.find((p) => p.manifest.id === manifest.id)!;
    pkgEntry.manifest.developer.verified = true;
    pkgEntry.provenance = {
      category: 'store',
      installSource: 'store-builtin',
      trustLevel: 'platform',
      publisherId: 'acme-dev',
      installedVersion: '1.0.0',
    };

    kernel.dispose();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();

    const imported = await importWorkspaceSnapshot(JSON.stringify(parsed), kernel, runtime);
    expect(imported.importedPackages).toBe(1);
    const restored = runtime.registry.get(manifest.id)!;
    expect(restored.manifest.developer.verified).toBe(false);
    expect(restored.provenance?.installSource).toBe('snapshot');
    expect(restored.provenance?.trustLevel).toBe('self-declared');
    expect(getEffectiveCategory(restored)).toBe('developer');
  });
});
