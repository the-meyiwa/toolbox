import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppStoreServer,
  D1AppStoreMetadataStore,
  InMemoryAppStoreBlobStore,
  InMemoryAppStoreMetadataStore,
  VersionImmutableConflictError,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type VerifiedEndUser,
} from '../../packages/app-store-server';
import {
  generateEd25519KeyPair,
  sha256Integrity,
  signToolboxAppPublication,
  verifyPrivateAuthLease,
  type Ed25519KeyPair,
  type ToolboxAppSignatureRecord,
} from '../../src/runtime/app-signing';
import type { AppManifest, AppSourceBundle } from '../../src/runtime/manifest';
import { serializeAppPackage } from '../../src/runtime/packaging';
import { parsePinnedPlatformLeaseKeys } from '../../src/runtime/platform-keys';
// @ts-expect-error Worker adapter is a plain ES module consumed by Wrangler
import { handleAppStoreRequest } from '../../worker/app-store.js';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: overrides.id ?? 'dev.acme.notes',
    name: overrides.name ?? 'Acme Notes',
    shortName: overrides.shortName ?? 'Notes',
    version: overrides.version ?? '1.0.0',
    description: overrides.description ?? 'A clean note editor for Toolbox.',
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
      defaultHeight: 440,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: overrides.permissions ?? ['storage'],
  };
}

const SAMPLE_SOURCE: AppSourceBundle = {
  html: '<main><h1>Acme Notes</h1></main>',
  css: 'main { padding: 12px; }',
  js: 'console.log("acme notes");',
};

async function buildSignedPublishBody(
  manifest: AppManifest,
  keyPair: Ed25519KeyPair,
  opts: { visibility?: 'public' | 'private'; changelog?: string; signedAt?: string } = {},
) {
  const packageJson = await serializeAppPackage(manifest, SAMPLE_SOURCE);
  const rawBytes = new TextEncoder().encode(packageJson);
  const parsedPkg = JSON.parse(packageJson) as { manifest: AppManifest };
  const packageSha256 = await sha256Integrity(rawBytes);
  const manifestSha256 = await sha256Integrity(JSON.stringify(parsedPkg.manifest));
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
  };
}

async function setupFixture() {
  const store = new InMemoryAppStoreMetadataStore();
  const blobs = new InMemoryAppStoreBlobStore();
  const platformLeaseKey = await generateEd25519KeyPair('platform-lease-1');
  const acmeKey = await generateEd25519KeyPair('acme-key-1');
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
    handle: 'beta',
    displayName: 'Beta Indie',
    verified: false,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    keys: [{ fingerprint: betaKey.fingerprint, publicKeySpkiBase64: betaKey.publicKeySpkiBase64 }],
  });

  const expiresAt = new Date(Date.now() + 86_400_000 * 30).toISOString();
  await store.seedAuthToken('tok_acme_store', {
    publisherHandle: 'acme',
    scopes: ['app-store:publish', 'app-store:manage', 'app-store:private-acl', 'app-store:transfer'],
    expiresAt,
  });
  await store.seedAuthToken('tok_acme_loom_only', {
    publisherHandle: 'acme',
    scopes: ['loom:publish', 'loom:manage'],
    expiresAt,
  });
  await store.seedAuthToken('tok_beta_store', {
    publisherHandle: 'beta',
    scopes: ['app-store:publish', 'app-store:manage', 'app-store:transfer'],
    expiresAt,
  });

  const users: Record<string, VerifiedEndUser> = {
    jwt_alice: { accountId: 'acct-alice', email: 'alice@example.com', publisherHandle: 'acme' },
    jwt_bob: { accountId: 'acct-bob', email: 'bob@example.com' },
    jwt_carol: { accountId: 'acct-carol', email: 'carol@example.com' },
    jwt_admin: { accountId: 'acct-admin', email: 'admin@tlbox.app', isAdmin: true },
  };

  let nowMs = Date.now();
  const server = new AppStoreServer({
    metadataStore: store,
    blobStore: blobs,
    platformLeaseSigningKey: platformLeaseKey,
    verifyUserToken: async (token) => users[token] ?? null,
    now: () => nowMs,
  });

  const req = (
    method: string,
    pathUrl: string,
    opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    return server.handleRequest(
      new Request(`https://tlbox.app${pathUrl}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
    );
  };

  return {
    store,
    blobs,
    server,
    req,
    platformLeaseKey,
    acmeKey,
    betaKey,
    advanceMs: (ms: number) => {
      nowMs += ms;
    },
    getNow: () => nowMs,
  };
}

describe('Phase 2C.2 — Migrations, Server API & Worker Adapter', () => {
  it('validates both D1 and Supabase SQL migrations are additive, immutable, and RLS-protected', () => {
    const root = process.cwd();
    const d1Sql = fs.readFileSync(path.join(root, 'worker/d1-migrations/0002_app_store.sql'), 'utf8');
    const sbSql = fs.readFileSync(
      path.join(root, 'supabase/migrations/20261227190000_app_store.sql'),
      'utf8',
    );

    for (const sql of [d1Sql, sbSql]) {
      expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
      for (const tbl of [
        'store_apps',
        'store_app_versions',
        'store_orgs',
        'store_org_members',
        'store_app_acl',
        'store_app_invites',
        'store_ownership_transfers',
        'store_app_reports',
      ]) {
        expect(sql).toContain(tbl);
      }
      expect(sql).toMatch(/revocation_type/i);
      expect(sql).toMatch(/immutable/i);
    }
    expect(sbSql).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(d1Sql).toMatch(/trg_store_app_versions_immutable/);
    expect(d1Sql).toMatch(/trg_store_app_versions_no_delete/);
    expect(d1Sql).toMatch(/idx_d1_store_transfers_one_pending/);
    expect(sbSql).toMatch(/prevent_published_store_version_mutation/);
    expect(sbSql).toMatch(/prevent_published_store_version_delete/);
    expect(sbSql).toMatch(/idx_store_transfers_one_pending/);

    // Verify packages/app-store-server has zero node: imports
    const serverDir = path.join(root, 'packages/app-store-server');
    for (const file of fs.readdirSync(serverDir)) {
      if (!file.endsWith('.ts')) continue;
      const src = fs.readFileSync(path.join(serverDir, file), 'utf8');
      expect(src).not.toMatch(/from\s+['"]node:/);
    }
  });

  it('enforces scope isolation, mandatory Ed25519 signatures, domain separation, immutability, and monotonic SemVer', async () => {
    const fx = await setupFixture();

    const health = await fx.req('GET', '/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('X-Store-Api-Version')).toBe('1');

    const manifest = makeManifest();
    const signedBody = await buildSignedPublishBody(manifest, fx.acmeKey);

    // 1. Loom-only token rejected (strict capability scope isolation)
    const loomScopeRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_loom_only',
      body: signedBody,
    });
    expect(loomScopeRes.status).toBe(403);
    expect((await loomScopeRes.json()).code).toBe('INSUFFICIENT_SCOPE');

    // 2. Unsigned publish rejected
    const unsignedRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_store',
      body: { packageJson: signedBody.packageJson },
    });
    expect(unsignedRes.status).toBe(400);
    expect((await unsignedRes.json()).code).toBe('SIGNATURE_REQUIRED');

    // 3. Replayed loom.sig.v1 signature rejected
    const loomSigReplay = {
      ...signedBody.signature,
      schema: 'loom.sig.v1',
      scope: 'loom-package',
    } as unknown as ToolboxAppSignatureRecord;
    const replayRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_store',
      body: { ...signedBody, signature: loomSigReplay },
    });
    expect(replayRes.status).toBe(400);
    expect((await replayRes.json()).code).toBe('SIGNATURE_INVALID');

    // 4. Reserved com.toolbox.* namespace rejected
    const sysManifest = makeManifest({ id: 'com.toolbox.evil' });
    const sysRes = await fx.req('POST', `/v1/apps/${sysManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: { packageJson: JSON.stringify({ format: 'toolbox.app.v1' }), signature: signedBody.signature },
    });
    expect(sysRes.status).toBe(403);
    expect((await sysRes.json()).code).toBe('NAMESPACE_RESERVED');

    // 5. Valid signed publish succeeds (201)
    const okRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_store',
      body: signedBody,
    });
    expect(okRes.status).toBe(201);

    // 6. Duplicate version overwrite rejected (immutable release)
    const dupRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_store',
      body: signedBody,
    });
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe('VERSION_EXISTS');

    // 7. Version downgrade rejected
    const olderManifest = makeManifest({ version: '0.9.0' });
    const olderBody = await buildSignedPublishBody(olderManifest, fx.acmeKey);
    const downRes = await fx.req('POST', `/v1/apps/${manifest.id}/publish`, {
      token: 'tok_acme_store',
      body: olderBody,
    });
    expect(downRes.status).toBe(409);
    expect((await downRes.json()).code).toBe('VERSION_DOWNGRADE');

    // 8. ETag / 304 and immutable Cache-Control on public download
    const list1 = await fx.req('GET', '/v1/apps');
    expect(list1.status).toBe(200);
    const etag = list1.headers.get('ETag')!;
    expect(etag).toBeTruthy();
    const list304 = await fx.req('GET', '/v1/apps', { headers: { 'If-None-Match': etag } });
    expect(list304.status).toBe(304);

    const dl = await fx.req('GET', `/v1/apps/${manifest.id}/versions/1.0.0/package`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get('Cache-Control')).toContain('immutable');
    expect(dl.headers.get('X-Package-SHA256')).toMatch(/^sha256-/);
    expect(dl.headers.get('X-Signature-Key')).toBe(fx.acmeKey.fingerprint);
  });

  it('rejects revoked keys and suspended publishers on publish', async () => {
    const fx = await setupFixture();

    // Rotate key before publishing 1.0.0 -> must be rejected on publish
    fx.store.revokeSigningKey(fx.acmeKey.fingerprint, 'rotation', 'Key rotated');
    const body1 = await buildSignedPublishBody(makeManifest({ version: '1.0.0' }), fx.acmeKey);
    const revRes = await fx.req('POST', '/v1/apps/dev.acme.notes/publish', {
      token: 'tok_acme_store',
      body: body1,
    });
    expect(revRes.status).toBe(403);
    expect((await revRes.json()).code).toBe('SIGNING_KEY_REVOKED');

    // Suspend beta publisher -> rejected even with valid key
    fx.store.setPublisherStatus('beta', 'suspended');
    const betaManifest = makeManifest({
      id: 'dev.beta.tool',
      developer: { id: 'beta', name: 'Beta Indie' },
    });
    const betaBody = await buildSignedPublishBody(betaManifest, fx.betaKey);
    const suspRes = await fx.req('POST', '/v1/apps/dev.beta.tool/publish', {
      token: 'tok_beta_store',
      body: betaBody,
    });
    expect(suspRes.status).toBe(403);
    expect((await suspRes.json()).code).toBe('PUBLISHER_SUSPENDED');
  });

  it('enforces private app zero-enumeration, org/account ACLs, hashed invites, and signed 24h leases', async () => {
    const fx = await setupFixture();
    const privManifest = makeManifest({
      id: 'priv.acme.ledger',
      name: 'Acme Internal Ledger',
      class: 'private',
    });
    const body = await buildSignedPublishBody(privManifest, fx.acmeKey, { visibility: 'private' });
    const pubRes = await fx.req('POST', `/v1/apps/${privManifest.id}/publish`, {
      token: 'tok_acme_store',
      body,
    });
    expect(pubRes.status).toBe(201);

    // Public listing does not leak private app
    const pubList = await (await fx.req('GET', '/v1/apps?visibility=all')).json();
    expect(pubList.items).toHaveLength(0);

    // Unauthorized Bob gets 404 NOT_FOUND (identical to non-existent app)
    expect((await fx.req('GET', `/v1/apps/${privManifest.id}`, { token: 'jwt_bob' })).status).toBe(404);
    expect(
      (await fx.req('GET', `/v1/apps/${privManifest.id}/versions/1.0.0/package`, { token: 'jwt_bob' }))
        .status,
    ).toBe(404);

    // Owner creates email-bound single-use invite for Bob
    const invRes = await fx.req('POST', `/v1/apps/${privManifest.id}/invites`, {
      token: 'tok_acme_store',
      body: { targetEmail: 'bob@example.com', maxUses: 1, expiresInHours: 24 },
    });
    expect(invRes.status).toBe(201);
    const { inviteToken } = await invRes.json();
    expect(inviteToken).toMatch(/^tbi_/);

    // Carol cannot redeem Bob's email-bound invite
    const wrongEmailRes = await fx.req('POST', '/v1/invites/redeem', {
      token: 'jwt_carol',
      body: { inviteToken },
    });
    expect(wrongEmailRes.status).toBe(403);

    // Bob redeems invite successfully; second redemption fails (410 INVITE_EXHAUSTED)
    const redeemRes = await fx.req('POST', '/v1/invites/redeem', {
      token: 'jwt_bob',
      body: { inviteToken },
    });
    expect(redeemRes.status).toBe(200);
    const reuseRes = await fx.req('POST', '/v1/invites/redeem', {
      token: 'jwt_bob',
      body: { inviteToken },
    });
    expect(reuseRes.status).toBe(410);

    // Bob can now download private app with Cache-Control: private, no-store
    const dl = await fx.req('GET', `/v1/apps/${privManifest.id}/versions/1.0.0/package`, {
      token: 'jwt_bob',
    });
    expect(dl.status).toBe(200);
    expect(dl.headers.get('Cache-Control')).toBe('private, no-store');

    // Bob calls /access/check and receives cryptographically signed 24h lease
    const checkRes = await fx.req('GET', `/v1/apps/${privManifest.id}/access/check`, {
      token: 'jwt_bob',
    });
    expect(checkRes.status).toBe(200);
    const checkData = await checkRes.json();
    const verifiedLease = await verifyPrivateAuthLease({
      lease: checkData.lease,
      expectedAccountId: 'acct-bob',
      expectedAppId: privManifest.id,
      pinnedPlatformKeys: [
        {
          fingerprint: fx.platformLeaseKey.fingerprint,
          publicKeySpkiBase64: fx.platformLeaseKey.publicKeySpkiBase64,
        },
      ],
      now: fx.getNow(),
    });
    expect(verifiedLease.ok).toBe(true);

    // Revoke Bob via PUT /access (replace with org ACL for Carol)
    fx.store.seedOrg({
      orgId: 'org-eng',
      slug: 'eng',
      name: 'Engineering',
      ownerAccountId: 'acct-alice',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    fx.store.addOrgMember({
      orgId: 'org-eng',
      accountId: 'acct-carol',
      role: 'member',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const putAclRes = await fx.req('PUT', `/v1/apps/${privManifest.id}/access`, {
      token: 'tok_acme_store',
      body: { entries: [{ subjectType: 'org', subjectId: 'org-eng' }] },
    });
    expect(putAclRes.status).toBe(200);

    // Bob immediately receives 404 PRIVATE_ACCESS_REVOKED; Carol now has access via org
    const bobRevoked = await fx.req('GET', `/v1/apps/${privManifest.id}/access/check?hasLease=1`, {
      token: 'jwt_bob',
    });
    expect(bobRevoked.status).toBe(404);
    expect((await bobRevoked.json()).code).toBe('PRIVATE_ACCESS_REVOKED');

    const carolOk = await fx.req('GET', `/v1/apps/${privManifest.id}/access/check`, {
      token: 'jwt_carol',
    });
    expect(carolOk.status).toBe(200);
  });

  it('supports two-step ownership transfer, deprecation validation, admin takedown (410), and 5/hr report rate limits', async () => {
    const fx = await setupFixture();
    const m1 = makeManifest({ id: 'dev.acme.transferable', version: '1.0.0' });
    await fx.req('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_acme_store',
      body: await buildSignedPublishBody(m1, fx.acmeKey),
    });

    // Unapproved beta publish fails OWNERSHIP_MISMATCH
    const mBetaHijack = makeManifest({
      id: m1.id,
      version: '1.1.0',
      developer: { id: 'beta', name: 'Beta Indie' },
    });
    const hijackRes = await fx.req('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_beta_store',
      body: await buildSignedPublishBody(mBetaHijack, fx.betaKey),
    });
    expect(hijackRes.status).toBe(403);
    expect((await hijackRes.json()).code).toBe('OWNERSHIP_MISMATCH');

    // Two-step transfer: acme initiates -> beta accepts
    const initRes = await fx.req('POST', `/v1/apps/${m1.id}/transfers`, {
      token: 'tok_acme_store',
      body: { targetPublisherHandle: 'beta' },
    });
    expect(initRes.status).toBe(201);
    const { transfer } = await initRes.json();

    const acceptRes = await fx.req('POST', `/v1/apps/${m1.id}/transfers/${transfer.id}/accept`, {
      token: 'tok_beta_store',
    });
    expect(acceptRes.status).toBe(200);

    // Beta can now publish 1.1.0 and authorizedSuccessors includes 'beta'
    const succRes = await fx.req('POST', `/v1/apps/${m1.id}/publish`, {
      token: 'tok_beta_store',
      body: await buildSignedPublishBody(mBetaHijack, fx.betaKey),
    });
    expect(succRes.status).toBe(201);

    // Deprecation rejects non-existent replacementAppId
    const badDep = await fx.req('PATCH', `/v1/apps/${m1.id}`, {
      token: 'tok_beta_store',
      body: { action: 'deprecate', reason: 'Moving to v2', replacementAppId: 'dev.ghost.none' },
    });
    expect(badDep.status).toBe(400);

    // Abuse reports enforce 5/hr rate limit
    for (let i = 0; i < 5; i++) {
      const r = await fx.req('POST', `/v1/apps/${m1.id}/reports`, {
        token: 'jwt_bob',
        body: { category: 'security', reason: `Suspicious behavior report #${i}` },
      });
      expect(r.status).toBe(201);
    }
    const r6 = await fx.req('POST', `/v1/apps/${m1.id}/reports`, {
      token: 'jwt_bob',
      body: { category: 'security', reason: 'Sixth report within one hour should be rate limited' },
    });
    expect(r6.status).toBe(429);

    // Non-admin takedown forbidden; admin takedown returns 410 GONE on download
    const nonAdminTd = await fx.req('POST', `/v1/apps/${m1.id}/takedown`, {
      token: 'jwt_bob',
      body: { reason: 'Not admin' },
    });
    expect(nonAdminTd.status).toBe(403);

    const adminTd = await fx.req('POST', `/v1/apps/${m1.id}/takedown`, {
      token: 'jwt_admin',
      body: { reason: 'Confirmed malware payload' },
    });
    expect(adminTd.status).toBe(200);

    const dlGone = await fx.req('GET', `/v1/apps/${m1.id}/versions/1.1.0/package`);
    expect(dlGone.status).toBe(410);
    expect((await dlGone.json()).code).toBe('SECURITY_TAKEDOWN');
  });

  it('worker/app-store.js ignores non-store paths and fails closed (503) when bindings are missing', async () => {
    const ignored = await handleAppStoreRequest(new Request('https://tlbox.app/api/health'), {});
    expect(ignored).toBeNull();

    const unconfigured = await handleAppStoreRequest(
      new Request('https://tlbox.app/api/app-store/v1/health'),
      {},
    );
    expect(unconfigured).not.toBeNull();
    expect(unconfigured!.status).toBe(503);
    expect((await unconfigured!.json()).code).toBe('STORE_NOT_CONFIGURED');

    // Verify platform-keys parser accepts valid multi-key rotation JSON and rejects malformed entries
    const k1 = await generateEd25519KeyPair('pin-1');
    const k2 = await generateEd25519KeyPair('pin-2');
    const parsedKeys = parsePinnedPlatformLeaseKeys(
      JSON.stringify([
        { fingerprint: k1.fingerprint, publicKeySpkiBase64: k1.publicKeySpkiBase64 },
        { fingerprint: 'bad-fp', publicKeySpkiBase64: k2.publicKeySpkiBase64 },
        { fingerprint: k2.fingerprint, publicKeySpkiBase64: k2.publicKeySpkiBase64, revokedAt: '2026-12-27T00:00:00Z', revocationType: 'rotation' },
      ]),
    );
    expect(parsedKeys).toHaveLength(2);
    expect(parsedKeys[0]!.fingerprint).toBe(k1.fingerprint);
    expect(parsedKeys[1]!.revocationType).toBe('rotation');
  });

  it('enforces D1 SQL column parity against 0001 + 0002 migrations, atomic publish rollback, R2 race safety, timestamp bounds, and single pending transfer', async () => {
    const root = process.cwd();
    const sql1 = fs.readFileSync(path.join(root, 'worker/d1-migrations/0001_loom_registry.sql'), 'utf8');
    const sql2 = fs.readFileSync(path.join(root, 'worker/d1-migrations/0002_app_store.sql'), 'utf8');
    const combinedSql = `${sql1}\n${sql2}`;

    // Parse all table columns from actual D1 SQL migrations
    const schemaCols = new Map<string, Set<string>>();
    for (const m of combinedSql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\);/gi)) {
      const tbl = m[1]!;
      const body = m[2]!;
      const cols = new Set<string>();
      for (const line of body.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('--') || /^(PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(trimmed)) continue;
        const colMatch = /^([a-z_][a-z0-9_]*)\s+/i.exec(trimmed);
        if (colMatch) cols.add(colMatch[1]!);
      }
      schemaCols.set(tbl, cols);
    }
    for (const m of combinedSql.matchAll(/ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(\w+)/gi)) {
      schemaCols.get(m[1]!)?.add(m[2]!);
    }

    // Schema-validating D1 mock: verifies every INSERT column executed by D1AppStoreMetadataStore exists in D1 schema
    const executedSql: string[] = [];
    const mockD1: D1DatabaseLike = {
      prepare(query: string): D1PreparedStatementLike {
        executedSql.push(query);
        const insMatch = /INSERT(?:\s+OR\s+(?:IGNORE|REPLACE))?\s+INTO\s+(\w+)\s*\(([\s\S]*?)\)\s*VALUES/i.exec(query);
        if (insMatch) {
          const tbl = insMatch[1]!;
          const validCols = schemaCols.get(tbl);
          expect(validCols, `Unknown table ${tbl}`).toBeDefined();
          for (const rawCol of insMatch[2]!.split(',')) {
            const col = rawCol.trim();
            expect(validCols!.has(col), `Column "${tbl}.${col}" missing from D1 migrations`).toBe(true);
          }
        }
        const stmt: D1PreparedStatementLike = {
          bind: () => stmt,
          first: async () => null,
          all: async () => ({ results: [] }),
          run: async () => ({ success: true }),
        };
        return stmt;
      },
      batch: async () => [],
    };

    const d1Store = new D1AppStoreMetadataStore(mockD1);
    await d1Store.appendAuditLog({
      action: 'store.publish',
      actor: 'acme',
      target: 'dev.acme.test@1.0.0',
      outcome: 'success',
      detail: 'schema check',
    });
    expect(executedSql[0]).toContain('loom_audit_logs (at, action, actor, target, outcome, detail)');
    expect(executedSql[0]).not.toContain('created_at');

    // Test R2 cleanup on DB failure (no orphan R2 blob AND no orphan store_apps row)
    const fx = await setupFixture();
    const failManifest = makeManifest({ id: 'dev.acme.dbfail', version: '1.0.0' });
    const failBody = await buildSignedPublishBody(failManifest, fx.acmeKey);
    const origPublish = fx.store.publishAppVersion.bind(fx.store);
    fx.store.publishAppVersion = async () => {
      throw new Error('Simulated D1 write outage');
    };
    const errRes = await fx.req('POST', `/v1/apps/${failManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: failBody,
    });
    expect(errRes.status).toBe(500);
    expect(fx.blobs.keys()).toHaveLength(0);
    expect(await fx.store.getApp(failManifest.id)).toBeNull();
    fx.store.publishAppVersion = origPublish;

    // Test racing duplicate publish (VersionImmutableConflictError) NEVER deletes the committed R2 blob!
    const raceManifest = makeManifest({ id: 'dev.acme.race', version: '1.0.0' });
    const raceBody = await buildSignedPublishBody(raceManifest, fx.acmeKey);
    expect(
      (await fx.req('POST', `/v1/apps/${raceManifest.id}/publish`, { token: 'tok_acme_store', body: raceBody })).status,
    ).toBe(201);
    const committedKey = fx.blobs.keys()[0]!;
    expect(committedKey).toBeTruthy();

    // Simulate a race bypassing pre-check by stubbing listVersions empty once so publishAppVersion hits VersionImmutableConflictError
    const origListVersions = fx.store.listVersions.bind(fx.store);
    fx.store.listVersions = async () => [];
    const raceDup = await fx.req('POST', `/v1/apps/${raceManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: raceBody,
    });
    fx.store.listVersions = origListVersions;
    expect(raceDup.status).toBe(409);
    expect((await raceDup.json()).code).toBe('VERSION_EXISTS');
    // Committed immutable R2 blob MUST still exist!
    expect(fx.blobs.has(committedKey)).toBe(true);

    // Test backdated (>24h) signedAt rejected with 400 SIGNATURE_TIMESTAMP_INVALID
    const staleManifest = makeManifest({ id: 'dev.acme.stale', version: '1.0.0' });
    const staleBody = await buildSignedPublishBody(staleManifest, fx.acmeKey, {
      signedAt: new Date(fx.getNow() - 48 * 3_600_000).toISOString(),
    });
    const staleRes = await fx.req('POST', `/v1/apps/${staleManifest.id}/publish`, {
      token: 'tok_acme_store',
      body: staleBody,
    });
    expect(staleRes.status).toBe(400);
    expect((await staleRes.json()).code).toBe('SIGNATURE_TIMESTAMP_INVALID');

    // Test at most one active pending transfer per app & non-target rejection
    const init1 = await fx.req('POST', `/v1/apps/${raceManifest.id}/transfers`, {
      token: 'tok_acme_store',
      body: { targetPublisherHandle: 'beta' },
    });
    expect(init1.status).toBe(201);
    const { transfer } = await init1.json();

    const init2 = await fx.req('POST', `/v1/apps/${raceManifest.id}/transfers`, {
      token: 'tok_acme_store',
      body: { targetPublisherHandle: 'beta' },
    });
    expect(init2.status).toBe(409);
    expect((await init2.json()).code).toBe('TRANSFER_ALREADY_PENDING');

    // Owner (acme) cannot accept transfer meant for beta
    const wrongAccept = await fx.req(
      'POST',
      `/v1/apps/${raceManifest.id}/transfers/${transfer.id}/accept`,
      { token: 'tok_acme_store' },
    );
    expect(wrongAccept.status).toBe(403);
    expect((await wrongAccept.json()).code).toBe('TRANSFER_FORBIDDEN');
  });
});
