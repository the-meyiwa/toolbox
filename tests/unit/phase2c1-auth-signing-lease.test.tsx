import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest, AppSourceBundle } from '@runtime/manifest';
import {
  generateEd25519KeyPair,
  PRIVATE_LEASE_MAX_TTL_MS,
  signPrivateAuthLease,
  signToolboxAppPublication,
  verifyPrivateAuthLease,
  verifyToolboxAppSignature,
  type PinnedPublicKey,
} from '@runtime/app-signing';
import { FirstTimeSetup } from '@shell/FirstTimeSetup';

function makePrivateManifest(id = 'priv.acme.vault'): AppManifest {
  return {
    schemaVersion: 1,
    id,
    name: 'Acme Private Vault',
    shortName: 'Vault',
    version: '1.0.0',
    description: 'Private distributed application guarded by signed lease.',
    class: 'private',
    category: 'utilities',
    developer: { id: 'acme-dev', name: 'Acme Labs' },
    icon: { kind: 'builtin', name: 'shield' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: {
      defaultWidth: 520,
      defaultHeight: 380,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: ['storage'],
  };
}

function makeSource(): AppSourceBundle {
  return {
    html: '<main><h1>Vault</h1></main>',
    css: 'body { margin: 0; }',
    js: 'Toolbox.lifecycle.ready();',
  };
}

describe('Batch 2C.1 — Auth Lifecycle Sync, Ed25519 App Signatures & Signed Private Leases', () => {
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

  it('synchronizes AuthService to EntitlementService on initial boot, sign-in, account switch, FirstTimeSetup sign-out, and cleans up on kernel.dispose()', async () => {
    // 1. Seed persisted session BEFORE creating a fresh kernel -> initial sync hydrates entitlements
    kernel.dispose();
    localStorage.setItem(
      'toolbox.v2.auth_session',
      JSON.stringify({
        userId: 'acct-initial-1',
        email: 'alice@acme.test',
        displayName: 'Alice',
        accessToken: 'tok-alice',
      }),
    );
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();

    expect(kernel.entitlements.store.getState().user.authenticated).toBe(true);
    expect(kernel.entitlements.store.getState().user.accountId).toBe('acct-initial-1');

    // Install & launch a private app owned by Alice with a valid signed lease
    const platformKey = await generateEd25519KeyPair('platform-lease-1');
    const pinnedPlatform: PinnedPublicKey[] = [
      { fingerprint: platformKey.fingerprint, publicKeySpkiBase64: platformKey.publicKeySpkiBase64 },
    ];
    runtime.setPlatformLeasePublicKeys(pinnedPlatform);

    const lease = await signPrivateAuthLease(
      {
        leaseId: 'lease-alice-001',
        accountId: 'acct-initial-1',
        appId: 'priv.acme.vault',
        aclVersion: 1,
      },
      platformKey,
    );
    await runtime.installPackage(makePrivateManifest(), makeSource(), {
      installSource: 'private-distribution',
      ownerAccountId: 'acct-initial-1',
      privateAuthLease: lease,
    });
    const inst = await runtime.launchApp('priv.acme.vault');
    expect(Object.keys(runtime.instancesStore.getState())).toContain(inst.instanceId);

    // 2. Test the FirstTimeSetup Sign Out path specifically: clicking Sign out in FirstTimeSetup
    // calls ONLY kernel.auth.signOut(), which must sync entitlements AND close the running private app!
    render(<FirstTimeSetup kernel={kernel} onComplete={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Quick Setup/i }));
    // Advance through setup steps until the Account / Sign out panel is active
    for (let i = 0; i < 4 && !screen.queryByRole('button', { name: /^Sign out$/i }); i++) {
      const nextBtns = screen.queryAllByRole('button', { name: /^Continue$/i });
      if (nextBtns.length > 0) fireEvent.click(nextBtns[0]!);
    }

    const signOutBtn = await screen.findByRole('button', { name: /^Sign out$/i });
    fireEvent.click(signOutBtn);

    expect(kernel.auth.store.getState().status).toBe('guest');
    expect(kernel.entitlements.store.getState().user.authenticated).toBe(false);
    expect(kernel.entitlements.store.getState().user.accountId).toBeNull();

    await waitFor(() => {
      expect(Object.keys(runtime.instancesStore.getState())).not.toContain(inst.instanceId);
    });
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // 3. Account switch sync: sign in as Bob -> entitlements switch cleanly
    kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: {
        userId: 'acct-bob-2',
        email: 'bob@acme.test',
        displayName: 'Bob',
        accessToken: 'tok-bob',
      },
      error: null,
    });
    expect(kernel.entitlements.store.getState().user.accountId).toBe('acct-bob-2');
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // 4. Kernel teardown cleans up auth subscription (no post-dispose sync leaks)
    kernel.dispose();
    kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: {
        userId: 'acct-after-dispose',
        email: 'ghost@acme.test',
        displayName: 'Ghost',
        accessToken: 'tok-ghost',
      },
      error: null,
    });
    expect(kernel.entitlements.store.getState().user.accountId).toBe('acct-bob-2');
  });

  it('verifies toolbox.app.sig.v1 Ed25519 signatures with domain separation, tamper detection, and rotation vs compromise key revocation', async () => {
    const pubKey = await generateEd25519KeyPair('acme-app-key');
    const signedAt = '2026-12-27T12:00:00.000Z';
    const sig = await signToolboxAppPublication(
      {
        appId: 'dev.acme.editor',
        version: '1.0.0',
        publisher: 'acme-dev',
        packageSha256: 'sha256-' + 'a'.repeat(64),
        manifestSha256: 'sha256-' + 'b'.repeat(64),
        minSdkVersion: '1.0.0',
        visibility: 'public',
        signedAt,
      },
      pubKey,
    );

    const activeKeys: PinnedPublicKey[] = [
      { fingerprint: pubKey.fingerprint, publicKeySpkiBase64: pubKey.publicKeySpkiBase64 },
    ];

    // Valid signature passes
    const okRes = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'a'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: sig,
      publisherKeys: activeKeys,
    });
    expect(okRes).toMatchObject({ ok: true, status: 'valid', publisher: 'acme-dev' });

    // Tampered packageSha256 fails
    const tampered = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'c'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: sig,
      publisherKeys: activeKeys,
    });
    expect(tampered).toMatchObject({ ok: false, status: 'invalid' });

    // Loom package signature domain replay rejected
    const loomReplay = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'a'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: { ...sig, schema: 'loom.sig.v1' as unknown as typeof sig.schema },
      publisherKeys: activeKeys,
    });
    expect(loomReplay).toMatchObject({ ok: false, status: 'invalid' });

    // Rotation revocation: prior release (signedAt < revokedAt) stays valid on install,
    // but new publish (rejectRotatedKeys: true) is rejected
    const rotatedKeys: PinnedPublicKey[] = [
      {
        fingerprint: pubKey.fingerprint,
        publicKeySpkiBase64: pubKey.publicKeySpkiBase64,
        revokedAt: '2026-12-27T18:00:00.000Z',
        revocationType: 'rotation',
      },
    ];
    const installAfterRotation = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'a'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: sig,
      publisherKeys: rotatedKeys,
      rejectRotatedKeys: false,
    });
    expect(installAfterRotation.ok).toBe(true);

    const publishAfterRotation = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'a'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: sig,
      publisherKeys: rotatedKeys,
      rejectRotatedKeys: true,
    });
    expect(publishAfterRotation).toMatchObject({ ok: false, status: 'revoked-key' });

    // Compromise revocation retroactively invalidates existing releases too
    const compromisedKeys: PinnedPublicKey[] = [
      {
        fingerprint: pubKey.fingerprint,
        publicKeySpkiBase64: pubKey.publicKeySpkiBase64,
        revokedAt: '2026-12-27T18:00:00.000Z',
        revocationType: 'compromise',
      },
    ];
    const installAfterCompromise = await verifyToolboxAppSignature({
      appId: 'dev.acme.editor',
      version: '1.0.0',
      publisher: 'acme-dev',
      packageSha256: 'sha256-' + 'a'.repeat(64),
      manifestSha256: 'sha256-' + 'b'.repeat(64),
      minSdkVersion: '1.0.0',
      visibility: 'public',
      signature: sig,
      publisherKeys: compromisedKeys,
      rejectRotatedKeys: false,
    });
    expect(installAfterCompromise).toMatchObject({ ok: false, status: 'revoked-key' });
  });

  it('rejects locally edited, expired, wrongly scoped, untrusted-key, and revoked PrivateAuthLeases at runtime', async () => {
    const platformKey = await generateEd25519KeyPair('platform-lease-prod');
    const rogueKey = await generateEd25519KeyPair('rogue-key');
    const pinned: PinnedPublicKey[] = [
      { fingerprint: platformKey.fingerprint, publicKeySpkiBase64: platformKey.publicKeySpkiBase64 },
    ];
    runtime.setPlatformLeasePublicKeys(pinned);

    kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: {
        userId: 'acct-user-1',
        email: 'user1@acme.test',
        displayName: 'User One',
        accessToken: 'tok-1',
      },
      error: null,
    });

    const now = Date.now();
    const validLease = await signPrivateAuthLease(
      {
        leaseId: 'lease-100',
        accountId: 'acct-user-1',
        appId: 'priv.acme.vault',
        aclVersion: 3,
        authorizedAt: now,
        ttlMs: PRIVATE_LEASE_MAX_TTL_MS,
      },
      platformKey,
    );

    await runtime.installPackage(makePrivateManifest(), makeSource(), {
      installSource: 'private-distribution',
      ownerAccountId: 'acct-user-1',
      privateAuthLease: validLease,
    });

    // 1. Valid lease allows offline launch within 24h
    const okLaunch = await runtime.launchApp('priv.acme.vault');
    await runtime.closeInstance(okLaunch.instanceId);

    // 2. Locally editing expiresAt in IndexedDB/store fails Ed25519 signature check!
    await runtime.registry.setPrivateAuthLease('priv.acme.vault', {
      ...validLease,
      payload: {
        ...validLease.payload,
        expiresAt: validLease.payload.expiresAt + 3_600_000, // attacker extends expiry by 1 hour
      },
    });
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_LEASE_INVALID',
    });

    // 3. Lease signed by an untrusted/unpinned key is rejected
    const rogueLease = await signPrivateAuthLease(
      {
        leaseId: 'lease-rogue',
        accountId: 'acct-user-1',
        appId: 'priv.acme.vault',
        aclVersion: 3,
      },
      rogueKey,
    );
    await runtime.registry.setPrivateAuthLease('priv.acme.vault', rogueLease);
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_LEASE_INVALID',
    });

    // 4. Expired lease (> 24h) rejected with PRIVATE_LEASE_EXPIRED
    const expiredLease = await signPrivateAuthLease(
      {
        leaseId: 'lease-expired',
        accountId: 'acct-user-1',
        appId: 'priv.acme.vault',
        aclVersion: 3,
        authorizedAt: now - PRIVATE_LEASE_MAX_TTL_MS - 10_000,
        ttlMs: PRIVATE_LEASE_MAX_TTL_MS,
      },
      platformKey,
    );
    await runtime.registry.setPrivateAuthLease('priv.acme.vault', expiredLease);
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_LEASE_EXPIRED',
    });

    // 5. Wrong appId scope rejected
    const wrongAppLease = await signPrivateAuthLease(
      {
        leaseId: 'lease-other-app',
        accountId: 'acct-user-1',
        appId: 'priv.acme.other',
        aclVersion: 1,
      },
      platformKey,
    );
    const scopeCheck = await verifyPrivateAuthLease({
      lease: wrongAppLease,
      expectedAccountId: 'acct-user-1',
      expectedAppId: 'priv.acme.vault',
      pinnedPlatformKeys: pinned,
    });
    expect(scopeCheck).toMatchObject({ ok: false, status: 'scope-mismatch' });

    // 6. Local revocation tombstone immediately blocks launch
    await runtime.registry.setPrivateAuthLease('priv.acme.vault', validLease);
    await runtime.registry.markPrivateAuthLeaseRevoked('priv.acme.vault');
    await expect(runtime.launchApp('priv.acme.vault')).rejects.toMatchObject({
      name: 'AppPolicyError',
      code: 'PRIVATE_ACCESS_DENIED',
    });
  });
});
