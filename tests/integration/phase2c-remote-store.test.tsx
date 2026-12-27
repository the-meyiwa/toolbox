import { beforeEach, describe, expect, it } from 'vitest';
import { createKernel } from '@kernel/kernel';
import { AppPolicyError, AppRuntime, RemoteInstallError } from '@runtime/lifecycle';
import type { AppManifest, AppSourceBundle } from '@runtime/manifest';
import { serializeAppPackage } from '@runtime/packaging';
import { exportWorkspaceSnapshot, importWorkspaceSnapshot } from '@runtime/snapshot';
import {
  generateEd25519KeyPair,
  sha256Integrity,
  signPrivateAuthLease,
  signToolboxAppPublication,
  type Ed25519KeyPair,
  type ToolboxAppSignatureRecord,
} from '@runtime/app-signing';
import {
  AppStoreServer,
  InMemoryAppStoreBlobStore,
  InMemoryAppStoreMetadataStore,
  type VerifiedEndUser,
} from '../../packages/app-store-server';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: overrides.id ?? 'dev.acme.canvas',
    name: overrides.name ?? 'Acme Canvas',
    shortName: overrides.shortName ?? 'Canvas',
    version: overrides.version ?? '1.0.0',
    description: overrides.description ?? 'Collaborative drawing canvas for Toolbox.',
    class: overrides.class ?? 'store',
    category: overrides.category ?? 'productivity',
    developer: overrides.developer ?? { id: 'acme', name: 'Acme Labs' },
    icon: overrides.icon ?? {
      kind: 'svg',
      svg: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>',
    },
    runtime: overrides.runtime ?? { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: overrides.window ?? {
      defaultWidth: 640,
      defaultHeight: 460,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: overrides.permissions ?? ['storage'],
  };
}

const SOURCE_V1: AppSourceBundle = {
  html: '<main>v1</main>',
  css: 'main { color: #111; }',
  js: 'console.log("v1");',
};

const SOURCE_V2: AppSourceBundle = {
  html: '<main>v2</main>',
  css: 'main { color: #222; }',
  js: 'console.log("v2");',
};

async function createSignedPublishPayload(
  manifest: AppManifest,
  source: AppSourceBundle,
  keyPair: Ed25519KeyPair,
  opts: { visibility?: 'public' | 'private'; changelog?: string; signedAt?: string } = {},
) {
  const packageJson = await serializeAppPackage(manifest, source);
  const bytes = new TextEncoder().encode(packageJson);
  const parsed = JSON.parse(packageJson) as { manifest: AppManifest };
  const packageSha256 = await sha256Integrity(bytes);
  const manifestSha256 = await sha256Integrity(JSON.stringify(parsed.manifest));
  const visibility = opts.visibility ?? (manifest.class === 'private' ? 'private' : 'public');
  const signature = await signToolboxAppPublication(
    {
      appId: manifest.id,
      version: manifest.version,
      publisher: manifest.developer.id,
      packageSha256,
      manifestSha256,
      minSdkVersion: manifest.runtime.minSdkVersion,
      visibility,
      signedAt: opts.signedAt,
    },
    keyPair,
  );
  return {
    packageJson,
    signature,
    visibility,
    changelog: opts.changelog ?? `Release ${manifest.version}`,
    packageSha256,
    manifestSha256,
  };
}

async function createEnvironment() {
  const store = new InMemoryAppStoreMetadataStore();
  const blobs = new InMemoryAppStoreBlobStore();
  const platformLeaseKey = await generateEd25519KeyPair('platform-lease-key');
  const acmeKey = await generateEd25519KeyPair('acme-key-1');
  const indieKey = await generateEd25519KeyPair('indie-key-1');
  const betaKey = await generateEd25519KeyPair('beta-key-1');

  store.seedPublisher({
    handle: 'acme',
    displayName: 'Acme Labs',
    verified: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    keys: [{ fingerprint: acmeKey.fingerprint, publicKeySpkiBase64: acmeKey.publicKeySpkiBase64 }],
  });
  store.seedPublisher({
    handle: 'indie',
    displayName: 'Indie Dev',
    verified: false,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    keys: [{ fingerprint: indieKey.fingerprint, publicKeySpkiBase64: indieKey.publicKeySpkiBase64 }],
  });
  store.seedPublisher({
    handle: 'beta',
    displayName: 'Beta Studio',
    verified: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    keys: [{ fingerprint: betaKey.fingerprint, publicKeySpkiBase64: betaKey.publicKeySpkiBase64 }],
  });

  const farFuture = '2030-01-01T00:00:00.000Z';
  await store.seedAuthToken('tok_acme_store', {
    publisherHandle: 'acme',
    scopes: ['app-store:publish', 'app-store:manage', 'app-store:private-acl', 'app-store:transfer'],
    expiresAt: farFuture,
  });
  await store.seedAuthToken('tok_acme_loom_only', {
    publisherHandle: 'acme',
    scopes: ['loom:publish'],
    expiresAt: farFuture,
  });
  await store.seedAuthToken('tok_indie_store', {
    publisherHandle: 'indie',
    scopes: ['app-store:publish', 'app-store:manage'],
    expiresAt: farFuture,
  });
  await store.seedAuthToken('tok_beta_store', {
    publisherHandle: 'beta',
    scopes: ['app-store:publish', 'app-store:manage', 'app-store:transfer'],
    expiresAt: farFuture,
  });

  const users: Record<string, VerifiedEndUser> = {
    jwt_pubA: { accountId: 'acct-pubA', email: 'puba@acme.dev', publisherHandle: 'acme' },
    jwt_userB: { accountId: 'acct-userB', email: 'userb@example.com' },
    jwt_userC: { accountId: 'acct-userC', email: 'userc@example.com' },
    jwt_admin: { accountId: 'acct-admin', email: 'admin@tlbox.app', isAdmin: true },
  };

  let nowMs = Date.now();
  const capturedRequestBodies: string[] = [];

  const server = new AppStoreServer({
    metadataStore: store,
    blobStore: blobs,
    platformLeaseSigningKey: platformLeaseKey,
    verifyUserToken: async (tok) => users[tok] ?? null,
    now: () => nowMs,
  });

  const baseUrl = 'https://store.tlbox.test/api/app-store';

  const makeFetcher = (
    override?: (
      input: RequestInfo | URL,
      init: RequestInit | undefined,
      next: () => Promise<Response>,
    ) => Promise<Response>,
  ): typeof fetch => {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (typeof init?.body === 'string') {
        capturedRequestBodies.push(init.body);
      }
      const invokeServer = async () => {
        if (init?.signal?.aborted) {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const parsedUrl = new URL(urlStr);
        parsedUrl.pathname = parsedUrl.pathname.replace(/^\/api\/app-store/, '');
        return server.handleRequest(
          new Request(parsedUrl.toString(), {
            method: init?.method,
            headers: init?.headers,
            body: init?.body,
          }),
        );
      };
      if (override) {
        return override(input, init, invokeServer);
      }
      return invokeServer();
    }) as typeof fetch;
  };

  const apiCall = async (
    method: string,
    pathUrl: string,
    opts: { token?: string; body?: unknown } = {},
  ) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const bodyStr = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    if (bodyStr) capturedRequestBodies.push(bodyStr);
    return server.handleRequest(
      new Request(`https://store.tlbox.test${pathUrl}`, { method, headers, body: bodyStr }),
    );
  };

  async function bootUserRuntime(opts: {
    userId: string;
    email: string;
    jwt: string;
    fetcher?: typeof fetch;
  }) {
    const kernel = createKernel();
    await kernel.boot();
    const runtime = new AppRuntime(kernel);
    await runtime.boot();
    runtime.setClock(() => nowMs);
    runtime.setPlatformLeasePublicKeys([
      {
        fingerprint: platformLeaseKey.fingerprint,
        publicKeySpkiBase64: platformLeaseKey.publicKeySpkiBase64,
      },
    ]);

    // Wire AuthService as the sole session authority (mimicking authenticated user session)
    let activeToken: string | null = opts.jwt;
    kernel.auth.getAccessToken = () => activeToken;
    kernel.auth.ensureValidAccessToken = async () => activeToken;
    kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: {
        userId: opts.userId,
        email: opts.email,
        displayName: opts.userId,
        accessToken: opts.jwt,
      },
      error: null,
    });
    runtime.configureRemoteStore({
      baseUrl,
      fetcher: opts.fetcher ?? makeFetcher(),
    });

    return {
      kernel,
      runtime,
      setToken: (tok: string | null) => {
        activeToken = tok;
      },
    };
  }

  return {
    store,
    blobs,
    server,
    baseUrl,
    platformLeaseKey,
    acmeKey,
    indieKey,
    betaKey,
    capturedRequestBodies,
    makeFetcher,
    apiCall,
    bootUserRuntime,
    getNow: () => nowMs,
    advanceMs: (ms: number) => {
      nowMs += ms;
    },
  };
}

describe('Phase 2C.4 — Full 12-Scenario Remote Store Security Suite (SEC-2C-01..12)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('SEC-2C-01: Multi-user end-to-end happy path (publish, discover, verify, install, run, update, preserve KV)', async () => {
    const env = await createEnvironment();

    // Publisher A signs and publishes v1.0.0
    const m1 = makeManifest({ id: 'dev.acme.canvas', version: '1.0.0' });
    const pub1 = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey),
    });
    expect(pub1.status).toBe(201);

    // User B (isolated runtime) discovers, installs, launches, and stores KV data
    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });

    const sync = await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'public' });
    expect(sync.ok).toBe(true);
    expect(sync.offline).toBe(false);
    expect(userB.runtime.marketplace.get(m1.id)?.manifest.version).toBe('1.0.0');

    const installed = await userB.runtime.installFromRemoteStore(m1.id);
    expect(installed.manifest.version).toBe('1.0.0');
    expect(installed.provenance?.installSource).toBe('store-remote');
    expect(installed.provenance?.trustLevel).toBe('verified-publisher');
    expect(installed.provenance?.signatureKeyId).toBe(env.acmeKey.fingerprint);

    const inst = await userB.runtime.launchApp(m1.id);
    expect(inst.status).toBe('running');
    await userB.kernel.isolatedStorage.set(m1.id, 'doc', { title: 'My Canvas' });

    // Publisher A publishes v1.1.0; User B syncs and updates atomically
    const m2 = makeManifest({ id: 'dev.acme.canvas', version: '1.1.0' });
    const pub2 = await env.apiCall('POST', `/v1/apps/${m2.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m2, SOURCE_V2, env.acmeKey),
    });
    expect(pub2.status).toBe(201);

    await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'public' });
    const updated = await userB.runtime.updateFromRemoteStore(m1.id, '1.1.0');
    expect(updated.manifest.version).toBe('1.1.0');
    expect(await userB.kernel.isolatedStorage.get(m1.id, 'doc')).toEqual({ title: 'My Canvas' });

    userB.kernel.dispose();
  });

  it('SEC-2C-02: Mandatory Ed25519 signature & domain/scope separation (T2)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.domaincheck', version: '1.0.0' });
    const signed = await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey);

    // Unsigned publish rejected
    const unsigned = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: { packageJson: signed.packageJson },
    });
    expect(unsigned.status).toBe(400);
    expect((await unsigned.json()).code).toBe('SIGNATURE_REQUIRED');

    // Replayed loom.sig.v1 signature rejected
    const loomSig = {
      ...signed.signature,
      schema: 'loom.sig.v1',
      scope: 'loom-package',
    } as unknown as ToolboxAppSignatureRecord;
    const replay = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: { ...signed, signature: loomSig },
    });
    expect(replay.status).toBe(400);
    expect((await replay.json()).code).toBe('SIGNATURE_INVALID');

    // Loom-only scope token rejected
    const wrongScope = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_loom_only',
      body: signed,
    });
    expect(wrongScope.status).toBe(403);
    expect((await wrongScope.json()).code).toBe('INSUFFICIENT_SCOPE');
  });

  it('SEC-2C-03: Package substitution / tampered R2 blob aborts atomically before AppRegistry mutation (T1)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.tampertest', version: '1.0.0' });
    const m2 = makeManifest({ id: 'dev.acme.tampertest', version: '1.1.0' });
    await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey),
    });
    await env.apiCall('POST', `/v1/apps/${m2.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m2, SOURCE_V2, env.acmeKey),
    });

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');
    await userB.kernel.isolatedStorage.set(m1.id, 'saved', 'important-data');

    // Attacker corrupts 1 byte of the v1.1.0 R2 blob after publish
    const v2Key = env.blobs.keys().find((k) => k.includes('/1.1.0/'))!;
    const orig = (await env.blobs.get(v2Key))!;
    orig[orig.length - 2] = orig[orig.length - 2]! ^ 0xff;
    await env.blobs.put(v2Key, orig);

    await expect(userB.runtime.updateFromRemoteStore(m1.id, '1.1.0')).rejects.toMatchObject({
      name: 'RemoteInstallError',
      code: 'PACKAGE_TAMPERED',
    });

    // Existing v1.0.0 and KV storage remain completely intact
    expect(userB.runtime.registry.get(m1.id)?.manifest.version).toBe('1.0.0');
    expect(await userB.kernel.isolatedStorage.get(m1.id, 'saved')).toBe('important-data');
    userB.kernel.dispose();
  });

  it('SEC-2C-04: Downgrade & cross-app substitution rejected by client verification (T3)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.subapp', version: '1.0.0' });
    const m2 = makeManifest({ id: 'dev.acme.subapp', version: '1.1.0' });
    const other = makeManifest({ id: 'dev.acme.otherapp', version: '1.0.0' });
    const p1 = await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey);
    const p2 = await createSignedPublishPayload(m2, SOURCE_V2, env.acmeKey);
    const pOther = await createSignedPublishPayload(other, SOURCE_V1, env.acmeKey);

    await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, { token: 'tok_acme_store', body: p1 });
    await env.apiCall('POST', `/v1/apps/${m2.id}/publish`, { token: 'tok_acme_store', body: p2 });
    await env.apiCall('POST', `/v1/apps/${other.id}/publish`, { token: 'tok_acme_store', body: pOther });

    // MITM CDN serves legitimately signed v1.0.0 bytes when v1.1.0 is requested
    const mitmFetcher = env.makeFetcher(async (input, _init, next) => {
      const u = typeof input === 'string' ? input : input.toString();
      if (u.endsWith('/versions/1.1.0/package')) {
        return new Response(new TextEncoder().encode(p1.packageJson), { status: 200 });
      }
      if (u.includes('dev.acme.otherapp/versions/1.0.0/package')) {
        return new Response(new TextEncoder().encode(p1.packageJson), { status: 200 });
      }
      return next();
    });

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
      fetcher: mitmFetcher,
    });
    await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');

    await expect(userB.runtime.updateFromRemoteStore(m1.id, '1.1.0')).rejects.toMatchObject({
      code: 'PACKAGE_TAMPERED',
    });
    await expect(userB.runtime.installFromRemoteStore(other.id, '1.0.0')).rejects.toMatchObject({
      code: 'PACKAGE_TAMPERED',
    });

    // Also confirm direct monotonic downgrade check on both updateFromRemoteStore AND installFromRemoteStore
    await expect(userB.runtime.updateFromRemoteStore(m1.id, '1.0.0')).rejects.toMatchObject({
      code: 'VERSION_DOWNGRADE',
    });

    // Install v1.1.0 cleanly, then attempt downgrade via installFromRemoteStore(m1.id, '1.0.0')
    userB.runtime.configureRemoteStore({ baseUrl: env.baseUrl, fetcher: env.makeFetcher() });
    await userB.runtime.updateFromRemoteStore(m1.id, '1.1.0');
    await expect(userB.runtime.installFromRemoteStore(m1.id, '1.0.0')).rejects.toMatchObject({
      code: 'VERSION_DOWNGRADE',
    });

    // Even if a rogue server altered version metadata packageSha256 to match another app's bytes
    // (or older version bytes), Stage 3 independently parses the .tbapp and rejects APP_MISMATCH / VERSION_MISMATCH!
    const rogueMetaFetcher = env.makeFetcher(async (input, _init, next) => {
      const u = typeof input === 'string' ? input : input.toString();
      if (u.endsWith(`/v1/apps/${other.id}/versions/1.0.0`)) {
        const origRes = await next();
        const json = await origRes.json();
        return new Response(JSON.stringify({ ...json, packageSha256: p1.packageSha256 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.endsWith(`/v1/apps/${other.id}/versions/1.0.0/package`)) {
        return new Response(new TextEncoder().encode(p1.packageJson), { status: 200 });
      }
      return next();
    });
    userB.runtime.configureRemoteStore({ baseUrl: env.baseUrl, fetcher: rogueMetaFetcher });
    await expect(userB.runtime.installFromRemoteStore(other.id, '1.0.0')).rejects.toMatchObject({
      code: 'APP_MISMATCH',
    });
    userB.kernel.dispose();
  });

  it('SEC-2C-05: Decoupled signature vs trust tier & suspended publisher rejection (T4)', async () => {
    const env = await createEnvironment();
    // Unverified publisher 'indie' even attempts to self-declare verified: true in manifest
    const indieManifest = makeManifest({
      id: 'dev.indie.widget',
      version: '1.0.0',
      developer: { id: 'indie', name: 'Indie Dev', verified: true },
    });
    const pub = await env.apiCall('POST', `/v1/apps/${indieManifest.id}/publish`, {
      token: 'tok_indie_store',
      body: await createSignedPublishPayload(indieManifest, SOURCE_V1, env.indieKey),
    });
    expect(pub.status).toBe(201);

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    const installed = await userB.runtime.installFromRemoteStore(indieManifest.id, '1.0.0');
    // Valid signature from unverified publisher -> signed-publisher (NEVER verified-publisher or platform)
    expect(installed.provenance?.trustLevel).toBe('signed-publisher');
    expect(installed.manifest.developer.verified).toBe(false);

    // Suspend publisher 'indie' -> new install hard-rejected even though signature is valid
    env.store.setPublisherStatus('indie', 'suspended');
    await userB.runtime.uninstallApp(indieManifest.id);
    await expect(
      userB.runtime.installFromRemoteStore(indieManifest.id, '1.0.0'),
    ).rejects.toMatchObject({
      code: 'PUBLISHER_SUSPENDED',
    });
    userB.kernel.dispose();
  });

  it('SEC-2C-06: Key rotation preserves pre-revocation releases while compromise revokes retroactively (T5)', async () => {
    const env = await createEnvironment();
    const signedAtBefore = new Date(env.getNow() - 60_000).toISOString();
    const revokedAtLater = new Date(env.getNow()).toISOString();

    const m1 = makeManifest({ id: 'dev.acme.keytest', version: '1.0.0' });
    const res1 = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey, { signedAt: signedAtBefore }),
    });
    expect(res1.status).toBe(201);

    // 1. Rotate key -> new publish with old key fails, but historic v1.0.0 STILL installs cleanly
    env.store.revokeSigningKey(env.acmeKey.fingerprint, 'rotation', 'Routine rotation', revokedAtLater);

    const m2 = makeManifest({ id: 'dev.acme.keytest', version: '1.1.0' });
    const res2 = await env.apiCall('POST', `/v1/apps/${m2.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m2, SOURCE_V2, env.acmeKey),
    });
    expect(res2.status).toBe(403);
    expect((await res2.json()).code).toBe('SIGNING_KEY_REVOKED');

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    const historicInstall = await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');
    expect(historicInstall.manifest.version).toBe('1.0.0');
    expect((await userB.runtime.verifyInstalledAppKeyStatus(m1.id)).status).toBe('valid');

    // 2. Escalate revocation to 'compromise' -> flags installed client AND blocks fresh install
    env.store.revokeSigningKey(env.acmeKey.fingerprint, 'compromise', 'Key leaked', revokedAtLater);
    expect((await userB.runtime.verifyInstalledAppKeyStatus(m1.id)).status).toBe('compromised');

    await userB.runtime.uninstallApp(m1.id);
    await expect(userB.runtime.installFromRemoteStore(m1.id, '1.0.0')).rejects.toMatchObject({
      code: 'SIGNING_KEY_REVOKED',
    });
    userB.kernel.dispose();
  });

  it('SEC-2C-07: Private ACL, org, invite redemption, zero-enumeration & instant online revocation preserving /home/* (T6, T9)', async () => {
    const env = await createEnvironment();
    const privManifest = makeManifest({
      id: 'priv.acme.vault',
      name: 'Acme Vault',
      class: 'private',
    });
    const pub = await env.apiCall('POST', `/v1/apps/${privManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(privManifest, SOURCE_V1, env.acmeKey, {
        visibility: 'private',
      }),
    });
    expect(pub.status).toBe(201);

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });

    // Zero-enumeration: unauthorized User B gets 404 and sees nothing in catalog sync
    expect((await env.apiCall('GET', `/v1/apps/${privManifest.id}`, { token: 'jwt_userB' })).status).toBe(404);
    await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'all' });
    expect(userB.runtime.marketplace.get(privManifest.id)).toBeUndefined();

    // Publisher A creates single-use invite; User B redeems it once; reuse fails (410)
    const inv = await (
      await env.apiCall('POST', `/v1/apps/${privManifest.id}/invites`, {
        token: 'tok_acme_store',
        body: { maxUses: 1, expiresInHours: 12 },
      })
    ).json();
    expect(
      (await env.apiCall('POST', '/v1/invites/redeem', { token: 'jwt_userB', body: { inviteToken: inv.inviteToken } }))
        .status,
    ).toBe(200);
    expect(
      (await env.apiCall('POST', '/v1/invites/redeem', { token: 'jwt_userB', body: { inviteToken: inv.inviteToken } }))
        .status,
    ).toBe(410);

    // Private package download enforces Cache-Control: private, no-store
    const dlRes = await env.apiCall('GET', `/v1/apps/${privManifest.id}/versions/1.0.0/package`, {
      token: 'jwt_userB',
    });
    expect(dlRes.headers.get('Cache-Control')).toBe('private, no-store');

    // User B installs, launches, and saves user files in /home/vault-note.txt
    const rec = await userB.runtime.installFromRemoteStore(privManifest.id, '1.0.0');
    expect(rec.provenance?.category).toBe('private');
    expect(rec.provenance?.privateAuthLease).toBeDefined();
    const inst = await userB.runtime.launchApp(privManifest.id);
    expect(inst.status).toBe('running');
    await userB.kernel.vfs.writeFile('/home/vault-note.txt', 'keep-user-data-safe');

    // Publisher A revokes User B from ACL -> online refresh immediately closes running instance & blocks relaunch
    await env.apiCall('PUT', `/v1/apps/${privManifest.id}/access`, {
      token: 'tok_acme_store',
      body: { entries: [] },
    });
    const refresh = await userB.runtime.refreshPrivateAppAccess(privManifest.id);
    expect(refresh.revoked).toBe(true);
    expect(userB.runtime.instancesStore.getState()[inst.instanceId]).toBeUndefined();

    await expect(userB.runtime.launchApp(privManifest.id)).rejects.toThrow(AppPolicyError);
    // /home/* user files are strictly preserved
    const savedBytes = await userB.kernel.vfs.readFile('/home/vault-note.txt');
    expect(new TextDecoder().decode(savedBytes)).toBe('keep-user-data-safe');
    userB.kernel.dispose();
  });

  it('SEC-2C-08: 24-hour signed private offline lease, tamper rejection, online refresh & immediate AuthService sign-out lock', async () => {
    const env = await createEnvironment();
    const privManifest = makeManifest({
      id: 'priv.acme.field',
      name: 'Acme Field Ops',
      class: 'private',
    });
    await env.apiCall('POST', `/v1/apps/${privManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(privManifest, SOURCE_V1, env.acmeKey, {
        visibility: 'private',
      }),
    });
    await env.apiCall('PUT', `/v1/apps/${privManifest.id}/access`, {
      token: 'tok_acme_store',
      body: { entries: [{ subjectType: 'account', subjectId: 'acct-userB' }] },
    });

    let offline = false;
    const toggleFetcher = env.makeFetcher(async (_input, _init, next) => {
      if (offline) throw new Error('Simulated offline network');
      return next();
    });

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
      fetcher: toggleFetcher,
    });
    await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'all' });
    expect(userB.runtime.marketplace.get(privManifest.id)).toBeDefined();

    await userB.runtime.installFromRemoteStore(privManifest.id, '1.0.0');

    // Go offline; launch at t + 12h SUCCEEDS
    offline = true;
    env.advanceMs(12 * 3_600_000);
    const inst12h = await userB.runtime.launchApp(privManifest.id);
    expect(inst12h.status).toBe('running');
    await userB.runtime.closeInstance(inst12h.instanceId);

    // At t + 24h + 1s: offline launch BLOCKS with PRIVATE_LEASE_EXPIRED
    env.advanceMs(12 * 3_600_000 + 1000);
    await expect(userB.runtime.launchApp(privManifest.id)).rejects.toMatchObject({
      code: 'PRIVATE_LEASE_EXPIRED',
    });

    // Attempting to tamper with local stored lease expiry fails signature check (PRIVATE_LEASE_INVALID)
    const storedRec = userB.runtime.registry.get(privManifest.id)!;
    const tamperedLease = {
      ...storedRec.provenance!.privateAuthLease!,
      payload: {
        ...storedRec.provenance!.privateAuthLease!.payload,
        expiresAt: env.getNow() + 12 * 3_600_000,
      },
    };
    await userB.runtime.registry.setPrivateAuthLease(privManifest.id, tamperedLease);
    await expect(userB.runtime.launchApp(privManifest.id)).rejects.toMatchObject({
      code: 'PRIVATE_LEASE_INVALID',
    });

    // Reconnect online -> refreshPrivateAppAccess issues a fresh signed 24h lease -> launch succeeds
    offline = false;
    const refreshed = await userB.runtime.refreshPrivateAppAccess(privManifest.id);
    expect(refreshed.authorized).toBe(true);
    const instFresh = await userB.runtime.launchApp(privManifest.id);
    expect(instFresh.status).toBe('running');

    // Sign out via AuthService (single session authority) -> immediately closes running instance,
    // purges cached private Store listings, and blocks relaunch even at t + 1m!
    env.advanceMs(60_000);
    userB.setToken(null);
    userB.kernel.auth.store.setState({
      status: 'guest',
      configured: true,
      user: null,
      error: null,
    });

    // Wait one microtask for async closeInstance
    await new Promise((r) => setTimeout(r, 20));
    expect(userB.runtime.instancesStore.getState()[instFresh.instanceId]).toBeUndefined();
    expect(userB.runtime.marketplace.get(privManifest.id)).toBeUndefined();
    await expect(userB.runtime.launchApp(privManifest.id)).rejects.toMatchObject({
      code: 'PRIVATE_ACCESS_DENIED',
    });

    // Cross-device verification + multi-key platform rotation + fail-closed missing-lease + snapshot anti-bypass:
    // Re-sign in User B, export workspace snapshot -> must strip privateAuthLease!
    userB.setToken('jwt_userB');
    userB.kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: { userId: 'acct-userB', email: 'userb@example.com', displayName: 'userB', accessToken: 'jwt_userB' },
      error: null,
    });
    await userB.runtime.refreshPrivateAppAccess(privManifest.id);
    const snapJson = await exportWorkspaceSnapshot(userB.kernel, userB.runtime);
    expect(snapJson).not.toContain('toolbox.private-lease.v1');

    // Device 2 imports the snapshot as User B: restored private-distribution app has NO lease and MUST fail closed
    // even if pinnedPlatformKeys is empty!
    const device2 = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    device2.runtime.setPlatformLeasePublicKeys([]);
    await importWorkspaceSnapshot(snapJson, device2.kernel, device2.runtime);
    await expect(device2.runtime.launchApp(privManifest.id)).rejects.toMatchObject({
      code: 'PRIVATE_LEASE_INVALID',
    });

    // Platform key rotation across devices: Device 2 pins [Key 1, Key 2] -> verifies lease signed by Key 2 cleanly
    const rotatedPlatformKey = await generateEd25519KeyPair('platform-lease-key-2');
    device2.runtime.setPlatformLeasePublicKeys([
      {
        fingerprint: env.platformLeaseKey.fingerprint,
        publicKeySpkiBase64: env.platformLeaseKey.publicKeySpkiBase64,
      },
      {
        fingerprint: rotatedPlatformKey.fingerprint,
        publicKeySpkiBase64: rotatedPlatformKey.publicKeySpkiBase64,
      },
    ]);
    const leaseFromKey2 = await signPrivateAuthLease(
      {
        leaseId: 'lease-rotated-key2',
        accountId: 'acct-userB',
        appId: privManifest.id,
        aclVersion: 2,
        authorizedAt: env.getNow(),
      },
      rotatedPlatformKey,
    );
    await device2.runtime.registry.setPrivateAuthLease(privManifest.id, leaseFromKey2);
    const instDev2 = await device2.runtime.launchApp(privManifest.id);
    expect(instDev2.status).toBe('running');

    // Account switch (User B -> User C) on Device 2 immediately closes User B's running private app & blocks launch
    device2.setToken('jwt_userC');
    device2.kernel.auth.store.setState({
      status: 'authenticated',
      configured: true,
      user: { userId: 'acct-userC', email: 'userc@example.com', displayName: 'userC', accessToken: 'jwt_userC' },
      error: null,
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(device2.runtime.instancesStore.getState()[instDev2.instanceId]).toBeUndefined();
    await expect(device2.runtime.launchApp(privManifest.id)).rejects.toMatchObject({
      code: 'PRIVATE_ACCESS_DENIED',
    });

    device2.kernel.dispose();
    userB.kernel.dispose();
  });

  it('SEC-2C-09: Two-step ownership transfer allows verified successor updates without wiping KV storage (T7)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.handoff', version: '1.0.0' });
    await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey),
    });

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');
    await userB.kernel.isolatedStorage.set(m1.id, 'prefs', { theme: 'dark' });

    // Unapproved Beta publish fails OWNERSHIP_MISMATCH
    const mBeta = makeManifest({
      id: m1.id,
      version: '1.1.0',
      developer: { id: 'beta', name: 'Beta Studio' },
    });
    const betaPayload = await createSignedPublishPayload(mBeta, SOURCE_V2, env.betaKey);
    const hijack = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_beta_store',
      body: betaPayload,
    });
    expect(hijack.status).toBe(403);
    expect((await hijack.json()).code).toBe('OWNERSHIP_MISMATCH');

    // Two-step transfer: acme initiates -> beta accepts -> audit logged
    const init = await (
      await env.apiCall('POST', `/v1/apps/${m1.id}/transfers`, {
        token: 'tok_acme_store',
        body: { targetPublisherHandle: 'beta' },
      })
    ).json();
    const acc = await env.apiCall('POST', `/v1/apps/${m1.id}/transfers/${init.transfer.id}/accept`, {
      token: 'tok_beta_store',
    });
    expect(acc.status).toBe(200);
    expect(env.store.getAuditLogs().some((l) => l.action === 'store.transfer.accept')).toBe(true);

    // Beta publishes v1.1.0; User B updates cleanly and keeps isolated KV data
    const pubSucc = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_beta_store',
      body: betaPayload,
    });
    expect(pubSucc.status).toBe(201);

    const updated = await userB.runtime.updateFromRemoteStore(m1.id, '1.1.0');
    expect(updated.manifest.version).toBe('1.1.0');
    expect(updated.provenance?.publisherId).toBe('beta');
    expect(await userB.kernel.isolatedStorage.get(m1.id, 'prefs')).toEqual({ theme: 'dark' });
    userB.kernel.dispose();
  });

  it('SEC-2C-10: Emergency security takedown (410 GONE) & abuse reporting 5/hr rate limit (T8)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.takedownapp', version: '1.0.0' });
    await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey),
    });

    // Abuse reporting enforces 5/hr rate limit
    for (let i = 0; i < 5; i++) {
      const r = await env.apiCall('POST', `/v1/apps/${m1.id}/reports`, {
        token: 'jwt_userB',
        body: { category: 'security', reason: `Report number ${i} with details` },
      });
      expect(r.status).toBe(201);
    }
    const r6 = await env.apiCall('POST', `/v1/apps/${m1.id}/reports`, {
      token: 'jwt_userB',
      body: { category: 'security', reason: 'Sixth report within one hour' },
    });
    expect(r6.status).toBe(429);

    // Admin executes emergency takedown
    const td = await env.apiCall('POST', `/v1/apps/${m1.id}/takedown`, {
      token: 'jwt_admin',
      body: { reason: 'Critical vulnerability detected' },
    });
    expect(td.status).toBe(200);

    const dl = await env.apiCall('GET', `/v1/apps/${m1.id}/versions/1.0.0/package`);
    expect(dl.status).toBe(410);

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    await expect(userB.runtime.installFromRemoteStore(m1.id, '1.0.0')).rejects.toMatchObject({
      code: 'SECURITY_TAKEDOWN',
    });
    userB.kernel.dispose();
  });

  it('SEC-2C-11: Offline catalog cache fallback & interrupted download leaves zero partial state (T10)', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.resilient', version: '1.0.0' });
    const m2 = makeManifest({ id: 'dev.acme.resilient', version: '1.1.0' });
    await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey),
    });
    await env.apiCall('POST', `/v1/apps/${m2.id}/publish`, {
      token: 'tok_acme_store',
      body: await createSignedPublishPayload(m2, SOURCE_V2, env.acmeKey),
    });

    let offline = false;
    let abortOnDownload = false;
    const ctrl = new AbortController();

    const customFetcher = env.makeFetcher(async (input, init, next) => {
      if (offline) throw new Error('Offline');
      const u = typeof input === 'string' ? input : input.toString();
      if (abortOnDownload && u.endsWith('/versions/1.1.0/package')) {
        ctrl.abort();
        if (init?.signal?.aborted) {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          throw e;
        }
      }
      return next();
    });

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
      fetcher: customFetcher,
    });

    // Online sync caches public catalog; install v1.0.0
    const syncOnline = await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'public' });
    expect(syncOnline.ok).toBe(true);
    await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');

    // Network outage serves cached public + built-in catalog cleanly with offline: true
    offline = true;
    const syncOffline = await userB.runtime.marketplace.syncRemoteCatalog({ visibility: 'public' });
    expect(syncOffline.offline).toBe(true);
    expect(userB.runtime.marketplace.getSyncStatus().offline).toBe(true);
    expect(userB.runtime.marketplace.get(m1.id)).toBeDefined();

    // Reconnect and abort mid-download on v1.1.0 update -> ActivityService marks cancelled, v1.0.0 untouched
    offline = false;
    abortOnDownload = true;
    await expect(
      userB.runtime.updateFromRemoteStore(m1.id, '1.1.0', { signal: ctrl.signal }),
    ).rejects.toMatchObject({
      name: 'RemoteInstallError',
      code: 'DOWNLOAD_ABORTED',
    });

    expect(userB.runtime.registry.get(m1.id)?.manifest.version).toBe('1.0.0');
    const latestTask = userB.kernel.activity.list()[0];
    expect(latestTask?.status).toBe('cancelled');

    // Also verify mid-stream network failure (ReadableStream error after chunk 1) fails cleanly with zero partial state
    abortOnDownload = false;
    const streamDropFetcher = env.makeFetcher(async (input, _init, next) => {
      const u = typeof input === 'string' ? input : input.toString();
      if (u.endsWith('/versions/1.1.0/package')) {
        let sentFirst = false;
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!sentFirst) {
              sentFirst = true;
              controller.enqueue(new TextEncoder().encode('{"format":"toolbox.app.v1",'));
            } else {
              controller.error(new Error('TCP connection reset mid-download'));
            }
          },
        });
        return new Response(body, { status: 200 });
      }
      return next();
    });
    userB.runtime.configureRemoteStore({ baseUrl: env.baseUrl, fetcher: streamDropFetcher });
    await expect(userB.runtime.updateFromRemoteStore(m1.id, '1.1.0')).rejects.toMatchObject({
      name: 'RemoteInstallError',
      code: 'DOWNLOAD_INTERRUPTED',
    });
    expect(userB.runtime.registry.get(m1.id)?.manifest.version).toBe('1.0.0');
    expect(userB.kernel.activity.list()[0]?.status).toBe('failed');
    userB.kernel.dispose();
  });

  it('SEC-2C-12: Private signing keys (PKCS#8) never leave client HTTP payloads or enter localStorage/AppRegistry', async () => {
    const env = await createEnvironment();
    const m1 = makeManifest({ id: 'dev.acme.keyprivacy', version: '1.0.0' });
    const payload = await createSignedPublishPayload(m1, SOURCE_V1, env.acmeKey);
    const pub = await env.apiCall('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: payload,
    });
    expect(pub.status).toBe(201);

    const userB = await env.bootUserRuntime({
      userId: 'acct-userB',
      email: 'userb@example.com',
      jwt: 'jwt_userB',
    });
    await userB.runtime.installFromRemoteStore(m1.id, '1.0.0');

    // Assert neither publisher private key nor platform lease private key appears in HTTP payloads, localStorage, or AppRegistry
    const secrets = [
      env.acmeKey.privateKeyPkcs8Base64,
      env.platformLeaseKey.privateKeyPkcs8Base64,
    ];
    const allHttp = env.capturedRequestBodies.join('\n');
    const allRegistry = JSON.stringify(userB.runtime.registry.store.getState());
    let allLocalStorage = '';
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) allLocalStorage += `${k}:${localStorage.getItem(k) || ''}\n`;
    }

    for (const secret of secrets) {
      expect(allHttp).not.toContain(secret);
      expect(allRegistry).not.toContain(secret);
      expect(allLocalStorage).not.toContain(secret);
    }
    userB.kernel.dispose();
  });
});
