import { describe, expect, it } from 'vitest';
import {
  encodeBase64,
  packDeterministicArchive,
  unpackAndVerifyArchive,
  validatePackageName,
  validatePublisherHandle,
  isPublisherAuthorizedForScope,
  parseSemver,
  compareSemver,
  satisfiesSemver,
  maxSatisfyingSemver,
  generatePublisherKeyPair,
  signPackagePublication,
  verifyPackageSignature,
  LoomRegistryServer,
  HttpRegistryProvider,
  RegistryHttpError,
} from '../../packages/lang-registry';

describe('Phase 5 — Package Identity & Anti-Spoofing Naming', () => {
  it('validates canonical unscoped and scoped package names and blocks spoofing/reserved namespaces', () => {
    const scoped = validatePackageName('@madselkie/collections');
    expect(scoped.ok).toBe(true);
    expect(scoped.identity).toEqual({
      canonical: '@madselkie/collections',
      scope: 'madselkie',
      name: 'collections',
    });

    const unscoped = validatePackageName('date-utils');
    expect(unscoped.ok).toBe(true);
    expect(unscoped.identity?.scope).toBeNull();

    // Case-sensitive collision rejected
    expect(validatePackageName('@Madselkie/Collections').ok).toBe(false);
    // Unicode Cyrillic homoglyph 'е' (U+0435) rejected
    expect(validatePackageName('@mads\u0435lkie/collections').ok).toBe(false);
    // Reserved namespaces rejected
    expect(validatePackageName('@std/collections').ok).toBe(false);
    expect(validatePackageName('@toolbox/storage').ok).toBe(false);
    expect(validatePackageName('@loom/core').ok).toBe(false);
    expect(validatePackageName('std').ok).toBe(false);
    // Path traversal & consecutive hyphens rejected
    expect(validatePackageName('../evil').ok).toBe(false);
    expect(validatePackageName('bad--name').ok).toBe(false);

    // Scope ownership check
    expect(isPublisherAuthorizedForScope(scoped.identity!, 'madselkie')).toBe(true);
    expect(isPublisherAuthorizedForScope(scoped.identity!, 'impostor')).toBe(false);

    // Publisher handles
    expect(validatePublisherHandle('madselkie').ok).toBe(true);
    expect(validatePublisherHandle('toolbox').ok).toBe(false);
    expect(validatePublisherHandle('Admin').ok).toBe(false);
  });
});

describe('Phase 5 — Semantic Versioning 2.0.0 & Range Resolution', () => {
  it('evaluates exact, caret, tilde, comparator, OR union, prerelease, and build metadata rules', () => {
    expect(parseSemver('1.5.2')?.patch).toBe(2);
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.2')).toBe(-1);
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0+build.1', '1.0.0+build.2')).toBe(0);

    // Caret semantics
    expect(satisfiesSemver('1.9.4', '^1.2.0')).toBe(true);
    expect(satisfiesSemver('2.0.0', '^1.2.0')).toBe(false);
    expect(satisfiesSemver('0.2.9', '^0.2.3')).toBe(true);
    expect(satisfiesSemver('0.3.0', '^0.2.3')).toBe(false);
    expect(satisfiesSemver('0.0.3', '^0.0.3')).toBe(true);
    expect(satisfiesSemver('0.0.4', '^0.0.3')).toBe(false);

    // Tilde semantics
    expect(satisfiesSemver('1.4.9', '~1.4.0')).toBe(true);
    expect(satisfiesSemver('1.5.0', '~1.4.0')).toBe(false);

    // Compound & union ranges
    expect(satisfiesSemver('2.4.1', '>=2.0.0 <3.0.0')).toBe(true);
    expect(satisfiesSemver('3.0.0', '>=2.0.0 <3.0.0')).toBe(false);
    expect(satisfiesSemver('2.1.0', '^1.0.0 || ^2.0.0')).toBe(true);

    // Prerelease hygiene: prereleases do not accidentally satisfy stable caret ranges
    expect(satisfiesSemver('1.3.0-alpha.1', '^1.2.0')).toBe(false);
    expect(satisfiesSemver('1.2.0-alpha.2', '>=1.2.0-alpha.1 <1.2.0')).toBe(true);

    expect(
      maxSatisfyingSemver(['1.0.0', '1.2.0', '1.9.3', '2.0.0', '1.9.4-rc.1'], '^1.2.0'),
    ).toBe('1.9.3');
  });
});

describe('Phase 5 — Deterministic Archive Format & Security Boundaries', () => {
  it('produces byte-for-byte identical archives regardless of input order and excludes secrets/artifacts', async () => {
    const manifest = 'project { name: "@madselkie/demo", version: "1.0.0", target: "library", entry: "src/lib.loom" }\n';
    const lib = 'pub fn add(a: Int, b: Int) -> Int { return a + b }\n';

    const p1 = await packDeterministicArchive('@madselkie/demo', '1.0.0', {
      'src/lib.loom': lib,
      'project.loom': manifest,
      '.env': 'SECRET=do-not-ship',
      'private.pem': 'PRIVATE KEY',
      'dist/out.js': 'compiled',
      'project.lock': '{}',
    });

    const p2 = await packDeterministicArchive('@madselkie/demo', '1.0.0', {
      'project.loom': manifest,
      'src/lib.loom': lib,
    });

    expect(p1.integrity).toBe(p2.integrity);
    expect(p1.serialized).toBe(p2.serialized);
    expect(p1.excludedPaths).toContain('.env');
    expect(p1.excludedPaths).toContain('private.pem');
    expect(p1.excludedPaths).toContain('dist/out.js');
    expect(p1.excludedPaths).toContain('project.lock');

    const unpacked = await unpackAndVerifyArchive(p1.bytes, p1.integrity);
    expect(unpacked.ok).toBe(true);
    if (unpacked.ok) {
      expect(Object.keys(unpacked.files)).toEqual(['project.loom', 'src/lib.loom']);
    }
  });

  it('rejects path traversal, absolute paths, tampered bytes, and sensitive files in archives', async () => {
    await expect(
      packDeterministicArchive('demo', '1.0.0', {
        'project.loom': 'project { name: "demo", version: "1.0.0" }',
        '../escape.loom': 'bad',
      }),
    ).rejects.toThrow(/traversal/i);

    await expect(
      packDeterministicArchive('demo', '1.0.0', {
        'project.loom': 'project { name: "demo", version: "1.0.0" }',
        '/etc/passwd': 'bad',
      }),
    ).rejects.toThrow(/absolute/i);

    // Tampered archive bytes fail SHA-256 check
    const packed = await packDeterministicArchive('demo', '1.0.0', {
      'project.loom': 'project { name: "demo", version: "1.0.0" }',
      'src/lib.loom': 'pub fn x() -> Int { return 1 }',
    });
    const tampered = `${packed.serialized} `;
    const unpackTampered = await unpackAndVerifyArchive(tampered, packed.integrity);
    expect(unpackTampered.ok).toBe(false);
    if (!unpackTampered.ok) {
      expect(unpackTampered.error).toMatch(/integrity mismatch/i);
    }

    // Crafted archive injecting `.env` or `../pwn` is rejected on unpack
    const crafted = JSON.stringify({
      schema: 'loom.archive.v1',
      name: 'demo',
      version: '1.0.0',
      files: [
        { path: '../pwn.loom', bytes: 1, contentBase64: 'YQ==', sha256: 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb' },
      ],
    });
    const unpackCrafted = await unpackAndVerifyArchive(crafted);
    expect(unpackCrafted.ok).toBe(false);
  });
});

describe('Phase 5 — Ed25519 Publisher Signing, Rotation & Revocation', () => {
  it('signs, verifies, detects tampering, enforces key revocation, and supports key rotation', async () => {
    const key1 = await generatePublisherKeyPair('primary-key');
    const key2 = await generatePublisherKeyPair('rotated-key');
    expect(key1.fingerprint).toMatch(/^ed25519:[a-f0-9]{64}$/);

    const packed = await packDeterministicArchive('@madselkie/math', '1.0.0', {
      'project.loom': 'project { name: "@madselkie/math", version: "1.0.0", target: "library", entry: "src/lib.loom" }',
      'src/lib.loom': 'pub fn sq(n: Int) -> Int { return n * n }',
    });

    const sig = await signPackagePublication(
      {
        packageName: '@madselkie/math',
        version: '1.0.0',
        publisher: 'madselkie',
        integrity: packed.integrity,
        dependencies: {},
      },
      key1,
    );

    const regKeys = [
      {
        fingerprint: key1.fingerprint,
        publicKeySpkiBase64: key1.publicKeySpkiBase64,
        createdAt: key1.createdAt,
        revokedAt: null as string | null,
      },
      {
        fingerprint: key2.fingerprint,
        publicKeySpkiBase64: key2.publicKeySpkiBase64,
        createdAt: key2.createdAt,
        revokedAt: null as string | null,
      },
    ];

    // 1. Valid signature verifies cleanly
    const okRes = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'madselkie',
      integrity: packed.integrity,
      dependencies: {},
      signature: sig,
      publisherKeys: regKeys,
      trustPolicy: 'strict',
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.verified).toBe(true);

    // 2. Tampered integrity hash fails verification
    const tamperRes = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'madselkie',
      integrity: 'sha256-0000000000000000000000000000000000000000000000000000000000000000',
      dependencies: {},
      signature: sig,
      publisherKeys: regKeys,
    });
    expect(tamperRes.ok).toBe(false);

    // 3. Publisher identity mismatch fails verification
    const mismatchRes = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'other-pub',
      integrity: packed.integrity,
      dependencies: {},
      signature: sig,
      publisherKeys: regKeys,
    });
    expect(mismatchRes.ok).toBe(false);

    // 4. Revoking key1 blocks verification of key1 signatures while key2 succeeds (key rotation!)
    regKeys[0]!.revokedAt = new Date().toISOString();
    const revokedRes = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'madselkie',
      integrity: packed.integrity,
      dependencies: {},
      signature: sig,
      publisherKeys: regKeys,
    });
    expect(revokedRes.ok).toBe(false);
    expect(revokedRes.error).toMatch(/revoked/i);

    const sig2 = await signPackagePublication(
      {
        packageName: '@madselkie/math',
        version: '1.0.1',
        publisher: 'madselkie',
        integrity: packed.integrity,
        dependencies: {},
      },
      key2,
    );
    const rotatedRes = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.1',
      expectedPublisher: 'madselkie',
      integrity: packed.integrity,
      dependencies: {},
      signature: sig2,
      publisherKeys: regKeys,
    });
    expect(rotatedRes.ok).toBe(true);
    expect(rotatedRes.verified).toBe(true);

    // 5. Missing signature rejected in strict mode; explicitly unverified in warn-unsigned
    const missingStrict = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'madselkie',
      integrity: packed.integrity,
      dependencies: {},
      signature: null,
      publisherKeys: regKeys,
      trustPolicy: 'strict',
    });
    expect(missingStrict.ok).toBe(false);

    const missingWarn = await verifyPackageSignature({
      packageName: '@madselkie/math',
      version: '1.0.0',
      expectedPublisher: 'madselkie',
      integrity: packed.integrity,
      dependencies: {},
      signature: null,
      publisherKeys: regKeys,
      trustPolicy: 'warn-unsigned',
    });
    expect(missingWarn.ok).toBe(true);
    expect(missingWarn.verified).toBe(false);
  });
});

describe('Phase 5 — Official Registry /v1 API Server, Immutability, Auth & Rate Limits', () => {
  it('enforces ownership, version immutability, Ed25519 verification, yanking, deprecation, pagination & rate limits', async () => {
    const server = new LoomRegistryServer({
      rateLimits: { maxAuthFailures: 3, maxRequests: 100 },
    });
    await server.seedPublisher({
      handle: 'madselkie',
      displayName: 'Madselkie',
      secret: 'super-secret-pass',
      verified: true,
    });
    await server.seedPublisher({
      handle: 'otherdev',
      displayName: 'Other Dev',
      secret: 'other-secret-pass',
    });

    const provider = new HttpRegistryProvider({
      baseUrl: 'https://registry.loom.test',
      fetchImpl: server.createFetch(),
    });

    // Auth throttling on repeated wrong secrets
    for (let i = 0; i < 3; i++) {
      await expect(provider.login({ handle: 'madselkie', secret: 'wrong' })).rejects.toMatchObject({
        status: 401,
      });
    }
    await expect(provider.login({ handle: 'madselkie', secret: 'wrong' })).rejects.toMatchObject({
      status: 429,
      code: 'AUTH_THROTTLED',
    });

    // Fresh server for full publish + lifecycle test
    const srv = new LoomRegistryServer();
    await srv.seedPublisher({ handle: 'madselkie', displayName: 'Madselkie', secret: 'sec-1', verified: true });
    await srv.seedPublisher({ handle: 'otherdev', displayName: 'Other Dev', secret: 'sec-2' });
    const client = new HttpRegistryProvider({ baseUrl: 'https://registry.loom.test', fetchImpl: srv.createFetch() });

    const sess1 = await client.login({ handle: 'madselkie', secret: 'sec-1' });
    const sess2 = await client.login({ handle: 'otherdev', secret: 'sec-2' });

    const key1 = await generatePublisherKeyPair('main');
    const key2 = await generatePublisherKeyPair('other');
    await client.registerPublicKey('madselkie', { publicKeySpkiBase64: key1.publicKeySpkiBase64 }, sess1.token);
    await client.registerPublicKey('otherdev', { publicKeySpkiBase64: key2.publicKeySpkiBase64 }, sess2.token);

    const packed = await packDeterministicArchive('@madselkie/collections', '1.0.0', {
      'project.loom': 'project { name: "@madselkie/collections", version: "1.0.0", target: "library", entry: "src/lib.loom" }',
      'src/lib.loom': 'pub fn double(n: Int) -> Int { return n * 2 }',
      'README.md': '# Collections\nUseful Loom helpers.',
    });
    const sig = await signPackagePublication(
      {
        packageName: '@madselkie/collections',
        version: '1.0.0',
        publisher: 'madselkie',
        integrity: packed.integrity,
        dependencies: {},
      },
      key1,
    );

    // 1. Unauthorized scope publish rejected (403)
    const badSig = await signPackagePublication(
      {
        packageName: '@madselkie/collections',
        version: '1.0.0',
        publisher: 'otherdev',
        integrity: packed.integrity,
        dependencies: {},
      },
      key2,
    );
    await expect(
      client.publishVersion(
        {
          name: '@madselkie/collections',
          version: '1.0.0',
          description: 'Spoof attempt',
          entry: 'src/lib.loom',
          target: 'library',
          license: 'MIT',
          dependencies: {},
          integrity: packed.integrity,
          archiveBase64: encodeBase64(packed.bytes),
          signature: badSig,
        },
        sess2.token,
      ),
    ).rejects.toBeInstanceOf(RegistryHttpError);

    // 2. Authorized signed publish succeeds (201)
    const published = await client.publishVersion(
      {
        name: '@madselkie/collections',
        version: '1.0.0',
        description: 'Collections utilities',
        entry: 'src/lib.loom',
        target: 'library',
        license: 'MIT',
        dependencies: {},
        integrity: packed.integrity,
        archiveBase64: encodeBase64(packed.bytes),
        signature: sig,
      },
      sess1.token,
    );
    expect(published.version).toBe('1.0.0');

    // 3. Version immutability: re-publishing 1.0.0 returns 409 VERSION_IMMUTABLE
    await expect(
      client.publishVersion(
        {
          name: '@madselkie/collections',
          version: '1.0.0',
          description: 'Overwrite attempt',
          entry: 'src/lib.loom',
          target: 'library',
          license: 'MIT',
          dependencies: {},
          integrity: packed.integrity,
          archiveBase64: encodeBase64(packed.bytes),
          signature: sig,
        },
        sess1.token,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'VERSION_IMMUTABLE' });

    // 4. Download increments real download count and returns exact integrity header
    const dl = await client.downloadArchive('@madselkie/collections', '1.0.0');
    expect(dl.integrity).toBe(packed.integrity);
    const detail = await client.getPackage('@madselkie/collections');
    expect(detail?.totalDownloads).toBe(1);

    // 5. Yank preserves historical version metadata & deprecation sets warning
    await client.yankVersion('@madselkie/collections', '1.0.0', 'Bug in edge case', sess1.token);
    await client.deprecatePackage('@madselkie/collections', 'Use @madselkie/collections-v2', sess1.token);
    const updatedDetail = await client.getPackage('@madselkie/collections');
    expect(updatedDetail?.deprecated).toBe(true);
    expect(updatedDetail?.versions[0]?.yanked).toBe(true);
    expect(updatedDetail?.versions[0]?.integrity).toBe(packed.integrity);

    // 6. Audit logs contain zero raw tokens or secrets
    const auditJson = JSON.stringify(srv.getAuditLogs());
    expect(auditJson).not.toContain(sess1.token);
    expect(auditJson).not.toContain('sec-1');
  });
});
