import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runLoomCli } from '../../packages/lang-cli/cli';
import { parseLockfile } from '../../packages/lang-cli/packages';
import {
  encodeBase64,
  generatePublisherKeyPair,
  HttpRegistryProvider,
  InMemoryArchiveBlobStore,
  InMemoryRegistryMetadataStore,
  LoomRegistryServer,
  packDeterministicArchive,
  redactForLogs,
  signPackagePublication,
  SupabaseRegistryMetadataStore,
  validateArchiveFilePath,
  validateEd25519PublicKeySpki,
  validateRegistryConfig,
  VersionConflictError,
  type RegistryLogEvent,
} from '../../packages/lang-registry';

function startNodeHttpRegistry(server: LoomRegistryServer): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const httpServer = http.createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (Array.isArray(v)) headers.set(k, v.join(', '));
          else if (v !== undefined) headers.set(k, v);
        }
        const addr = httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const webReq = new Request(`http://127.0.0.1:${port}${req.url || '/'}`, {
          method: req.method || 'GET',
          headers,
          body: req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' ? undefined : body,
        });
        const webRes = await server.handleRequest(webReq);
        res.statusCode = webRes.status;
        webRes.headers.forEach((val, key) => res.setHeader(key, val));
        const resBuf = Buffer.from(await webRes.arrayBuffer());
        res.end(resBuf);
      } catch {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, code: 'INTERNAL_ERROR' }));
      }
    });
    httpServer.on('error', reject);
    httpServer.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port.'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((r) => httpServer.close(() => r())),
      });
    });
  });
}

describe('Phase 6 — Production Config Validation, Security Hardening, Transactions & Real HTTP E2E', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('validates staging/production startup config and scrubs secrets from structured logs', () => {
    // Rejects localhost & missing secrets in production
    const badProd = validateRegistryConfig({
      REGISTRY_ENVIRONMENT: 'production',
      SUPABASE_URL: 'http://localhost:54321',
      SUPABASE_SERVICE_ROLE_KEY: 'short',
      REGISTRY_PUBLIC_URL: 'http://localhost:3000',
    });
    expect(badProd.ok).toBe(false);
    expect(badProd.errors.length).toBeGreaterThanOrEqual(4);

    // Accepts properly configured staging environment
    const okStaging = validateRegistryConfig({
      REGISTRY_ENVIRONMENT: 'staging',
      SUPABASE_URL: 'https://staging-proj.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid-server-key',
      REGISTRY_PUBLIC_URL: 'https://toolbox-staging.workers.dev/api/loom-registry',
      REGISTRY_ALLOWED_ORIGINS: 'https://toolbox-staging.workers.dev',
      FILES: {},
    });
    expect(okStaging.ok).toBe(true);
    expect(okStaging.config?.environment).toBe('staging');

    // Secret redaction scrubs tokens, headers, passwords, and private keys
    const redacted = redactForLogs({
      authorization: 'Bearer ltok_0123456789abcdef',
      secret: 'top-secret-password',
      privateKeyPkcs8Base64: 'MIIEvAIBADANBg...',
      note: 'Saw ltok_deadbeef0123 in string',
    }) as Record<string, string>;
    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.secret).toBe('[REDACTED]');
    expect(redacted.privateKeyPkcs8Base64).toBe('[REDACTED]');
    expect(redacted.note).not.toContain('ltok_deadbeef0123');
    expect(redacted.note).toContain('ltok_[REDACTED]');
  });

  it('hardens archive Unicode paths, SPKI key validation, Content-Type, IDOR, and suspended accounts', async () => {
    // Unicode bidi override & non-NFC path confusion rejected
    expect(validateArchiveFilePath('src/\u202Eevil.loom').ok).toBe(false);
    expect(validateArchiveFilePath('src/cafe\u0301.loom').ok).toBe(false);
    expect(validateArchiveFilePath('src/valid.loom').ok).toBe(true);

    // Non-Ed25519 / garbage SPKI key rejected cryptographically
    expect((await validateEd25519PublicKeySpki('bm90LWEta2V5')).ok).toBe(false);
    const validKey = await generatePublisherKeyPair('valid');
    expect((await validateEd25519PublicKeySpki(validKey.publicKeySpkiBase64)).ok).toBe(true);

    const logs: RegistryLogEvent[] = [];
    const srv = new LoomRegistryServer({
      environment: 'staging',
      allowedOrigins: ['https://toolbox-staging.workers.dev'],
      onLog: (ev) => logs.push(ev),
    });
    await srv.seedPublisher({ handle: 'alice', displayName: 'Alice', secret: 'alice-secret-1234' });
    await srv.seedPublisher({ handle: 'bob', displayName: 'Bob', secret: 'bob-secret-5678' });

    // Content-Type confusion -> 415
    const ctRes = await srv.handleRequest(
      new Request('https://reg.test/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '{"handle":"alice","secret":"alice-secret-1234"}',
      }),
    );
    expect(ctRes.status).toBe(415);
    expect(ctRes.headers.get('X-Request-Id')).toMatch(/^req_/);
    expect(ctRes.headers.get('X-Content-Type-Options')).toBe('nosniff');

    // CORS allowlist verified
    const corsOk = await srv.handleRequest(
      new Request('https://reg.test/v1/packages', {
        method: 'OPTIONS',
        headers: { Origin: 'https://toolbox-staging.workers.dev' },
      }),
    );
    expect(corsOk.status).toBe(204);
    expect(corsOk.headers.get('Access-Control-Allow-Origin')).toBe('https://toolbox-staging.workers.dev');

    const corsDenied = await srv.handleRequest(
      new Request('https://reg.test/v1/packages', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      }),
    );
    expect(corsDenied.headers.get('Access-Control-Allow-Origin')).toBeNull();

    // Login Alice & Bob
    const provider = new HttpRegistryProvider({ baseUrl: 'https://reg.test', fetchImpl: srv.createFetch() });
    const aliceSess = await provider.login({ handle: 'alice', secret: 'alice-secret-1234' });
    const bobSess = await provider.login({ handle: 'bob', secret: 'bob-secret-5678' });

    // Garbage SPKI key rejected on registration (400)
    await expect(
      provider.registerPublicKey('alice', { publicKeySpkiBase64: 'bm90LWEta2V5' }, aliceSess.token),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_KEY' });

    // Valid key registered for Alice
    const regKey = await provider.registerPublicKey(
      'alice',
      { publicKeySpkiBase64: validKey.publicKeySpkiBase64 },
      aliceSess.token,
    );

    // IDOR: Bob CANNOT revoke Alice's key (403)
    await expect(
      provider.revokePublicKey('alice', regKey.fingerprint, 'hijack', bobSess.token),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Suspending Alice immediately blocks active token AND new logins!
    await srv.setPublisherStatus('alice', 'suspended');
    const whoSuspended = await srv.handleRequest(
      new Request('https://reg.test/v1/auth/whoami', {
        headers: { Authorization: `Bearer ${aliceSess.token}` },
      }),
    );
    expect(whoSuspended.status).toBe(403);
    await expect(
      provider.login({ handle: 'alice', secret: 'alice-secret-1234' }),
    ).rejects.toMatchObject({ status: 403, code: 'PUBLISHER_INACTIVE' });

    // Logout revokes Bob's token immediately
    await provider.logout(bobSess.token);
    expect(await provider.whoami(bobSess.token)).toBeNull();

    // Structured logs must NEVER contain raw tokens or secrets
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(aliceSess.token);
    expect(serializedLogs).not.toContain(bobSess.token);
    expect(serializedLogs).not.toContain('alice-secret-1234');
  });

  it('performs compensating R2/blob cleanup on DB commit failure and prevents concurrent duplicate publishes', async () => {
    const blobs = new InMemoryArchiveBlobStore();
    const baseStore = new InMemoryRegistryMetadataStore();
    let failNextCommit = true;

    const flakyStore = Object.assign(Object.create(Object.getPrototypeOf(baseStore)), baseStore, {
      async publishPackageVersion(params: Parameters<InMemoryRegistryMetadataStore['publishPackageVersion']>[0]) {
        if (failNextCommit) {
          failNextCommit = false;
          throw new Error('Simulated Postgres timeout');
        }
        return baseStore.publishPackageVersion(params);
      },
    }) as InMemoryRegistryMetadataStore;

    const srv = new LoomRegistryServer({ metadataStore: flakyStore, blobStore: blobs });
    await srv.seedPublisher({ handle: 'madselkie', displayName: 'Madselkie', secret: 'secret-123456' });
    const provider = new HttpRegistryProvider({ baseUrl: 'https://reg.test', fetchImpl: srv.createFetch() });
    const sess = await provider.login({ handle: 'madselkie', secret: 'secret-123456' });
    const key = await generatePublisherKeyPair('tx');
    await provider.registerPublicKey('madselkie', { publicKeySpkiBase64: key.publicKeySpkiBase64 }, sess.token);

    const packed = await packDeterministicArchive('@madselkie/tx-lib', '1.0.0', {
      'project.loom': 'project { name: "@madselkie/tx-lib", version: "1.0.0", target: "library", entry: "src/lib.loom" }',
      'src/lib.loom': 'pub fn id(n: Int) -> Int { return n }',
    });
    const sig = await signPackagePublication(
      {
        packageName: '@madselkie/tx-lib',
        version: '1.0.0',
        publisher: 'madselkie',
        integrity: packed.integrity,
        dependencies: {},
      },
      key,
    );
    const reqBody = {
      name: '@madselkie/tx-lib',
      version: '1.0.0',
      description: 'Tx test',
      entry: 'src/lib.loom',
      target: 'library' as const,
      license: 'MIT',
      dependencies: {},
      integrity: packed.integrity,
      archiveBase64: encodeBase64(packed.bytes),
      signature: sig,
    };

    // 1. DB failure triggers compensating blob deletion -> ZERO orphaned blobs!
    await expect(provider.publishVersion(reqBody, sess.token)).rejects.toMatchObject({
      status: 503,
      code: 'DATABASE_ERROR',
    });
    expect(await blobs.head('@madselkie/tx-lib@1.0.0')).toBeNull();
    expect(srv.getMetrics().dbErrorsTotal).toBeGreaterThanOrEqual(1);

    // 2. Concurrent parallel publishes of same version -> exactly 1 succeeds, 1 gets 409!
    const [r1, r2] = await Promise.allSettled([
      provider.publishVersion(reqBody, sess.token),
      provider.publishVersion(reqBody, sess.token),
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      status: 409,
      code: 'VERSION_IMMUTABLE',
    });
    expect(await blobs.head('@madselkie/tx-lib@1.0.0')).not.toBeNull();
  });

  it('verifies SupabaseRegistryMetadataStore PostgREST contract and 23505 immutability mapping', async () => {
    const calls: Array<{ method: string; url: string; hasAuth: boolean }> = [];
    const mockPostgrest: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        method: init?.method || 'GET',
        url,
        hasAuth: Boolean(headers.get('apikey') && headers.get('Authorization')?.startsWith('Bearer ')),
      });
      if (url.includes('loom_publishers?handle=eq.madselkie')) {
        return new Response(
          JSON.stringify([
            {
              id: 'pub-uuid-1',
              handle: 'madselkie',
              display_name: 'Madselkie',
              verified: true,
              status: 'active',
              created_at: '2026-12-26T00:00:00Z',
              loom_signing_keys: [
                {
                  id: 'key-uuid-1',
                  fingerprint: 'ed25519:0000000000000000000000000000000000000000000000000000000000000000',
                  public_key_spki_base64: 'AA==',
                  label: 'k1',
                  created_at: '2026-12-26T00:00:00Z',
                },
              ],
              loom_publisher_credentials: [{ secret_hash: 'abcd' }],
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('loom_packages?name=eq.')) {
        return new Response(JSON.stringify([{ id: 'pkg-uuid-1' }]), { status: 200 });
      }
      if (url.includes('loom_package_versions') && init?.method === 'POST') {
        return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value' }), {
          status: 409,
        });
      }
      return new Response('[]', { status: 200 });
    }) as typeof fetch;

    const supaStore = new SupabaseRegistryMetadataStore({
      supabaseUrl: 'https://staging-proj.supabase.co',
      serviceRoleKey: 'service-role-secret-value-1234567890',
      fetchImpl: mockPostgrest,
    });

    const pub = await supaStore.getPublisher('madselkie');
    expect(pub?.handle).toBe('madselkie');
    expect(pub?.secretHash).toBe('abcd');
    expect(calls[0]?.hasAuth).toBe(true);

    await expect(
      supaStore.publishPackageVersion({
        name: '@madselkie/demo',
        scope: 'madselkie',
        ownerPublisher: 'madselkie',
        r2ObjectKey: 'loom-packages/@madselkie/demo@1.0.0.loompkg',
        nowIso: '2026-12-26T00:00:00Z',
        versionRecord: {
          packageName: '@madselkie/demo',
          version: '1.0.0',
          publisher: 'madselkie',
          description: 'Demo',
          entry: 'src/lib.loom',
          target: 'library',
          license: 'MIT',
          dependencies: {},
          integrity: 'sha256-0000000000000000000000000000000000000000000000000000000000000000',
          archiveBytes: 100,
          extractedBytes: 80,
          fileCount: 2,
          signature: {
            schema: 'loom.sig.v1',
            publisher: 'madselkie',
            keyFingerprint: 'ed25519:0000000000000000000000000000000000000000000000000000000000000000',
            publishedAt: '2026-12-26T00:00:00Z',
            signatureBase64: 'AA==',
          },
          publishedAt: '2026-12-26T00:00:00Z',
          downloads: 0,
          yanked: false,
        },
      }),
    ).rejects.toBeInstanceOf(VersionConflictError);
  });

  it('executes real TCP HTTP socket smoke tests, full CLI E2E publish/install, and lockfile reproducibility', async () => {
    const srv = new LoomRegistryServer({ environment: 'staging' });
    await srv.seedPublisher({
      handle: 'madselkie',
      displayName: 'Madselkie',
      secret: 'staging-secret-9999',
      verified: true,
    });

    const { baseUrl, close } = await startNodeHttpRegistry(srv);
    cleanups.push(close);

    // 1. Real HTTP GET /v1/health & /v1/metrics over TCP
    const healthRes = await fetch(`${baseUrl}/v1/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-request-id')).toMatch(/^req_/);
    const healthJson = (await healthRes.json()) as { ok: boolean; environment: string };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.environment).toBe('staging');

    // 2. Real CLI E2E over real TCP HTTP (`--registry http://127.0.0.1:<port>`)
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-phase6-http-'));
    const loomHome = path.join(tmpRoot, '.loom-home');
    cleanups.push(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

    const runCliHttp = async (cwd: string, argv: string[]) => {
      const out: string[] = [];
      const err: string[] = [];
      const res = await runLoomCli([...argv, '--registry', baseUrl], {
        cwd,
        stdout: (l) => out.push(l),
        stderr: (l) => err.push(l),
        loomHome,
      });
      return { ...res, out: out.join('\n'), err: err.join('\n') };
    };

    expect((await runCliHttp(tmpRoot, ['login', '--handle', 'madselkie', '--secret', 'staging-secret-9999'])).exitCode).toBe(0);
    expect((await runCliHttp(tmpRoot, ['publisher', 'keygen', '--label', 'staging-key'])).exitCode).toBe(0);

    // Publish example-library v1.0.0 over TCP HTTP
    const libDir = path.join(tmpRoot, 'example-library');
    fs.mkdirSync(path.join(libDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(libDir, 'tests'), { recursive: true });
    fs.writeFileSync(
      path.join(libDir, 'project.loom'),
      `project {\n  id: "dev.madselkie.examplelib",\n  name: "example-library",\n  version: "1.0.0",\n  description: "Phase 6 E2E library",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
    );
    fs.writeFileSync(path.join(libDir, 'src/lib.loom'), 'pub fn triple(n: Int) -> Int { return n * 3 }\n');
    fs.writeFileSync(
      path.join(libDir, 'tests/lib.test.loom'),
      'use std/test as t\nuse ../src/lib as lib\npub fn test_triple() -> Void { t.assert_eq(lib.triple(7), 21) }\n',
    );
    expect((await runCliHttp(libDir, ['publish'])).exitCode).toBe(0);

    // Consumer app adds example-library -> lockfile pins 1.0.0
    const appDir = path.join(tmpRoot, 'example-app');
    fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'project.loom'),
      `project {\n  id: "dev.local.exampleapp",\n  name: "example-app",\n  version: "0.1.0",\n  description: "Consuming app",\n  target: "script",\n  entry: "src/main.loom",\n}\n`,
    );
    fs.writeFileSync(
      path.join(appDir, 'src/main.loom'),
      'use "example-library" as lib\npub fn main() -> Result<Void, Error> {\n  print("${lib.triple(4)}")\n  return Ok()\n}\n',
    );
    expect((await runCliHttp(appDir, ['add', 'example-library'])).exitCode).toBe(0);
    const lockBefore = parseLockfile(fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8'));
    expect(lockBefore?.packages[0]?.version).toBe('1.0.0');

    // Publish newer 1.1.0 to registry -> delete local cache -> `loom install --verify-lock` MUST reproduce 1.0.0 (no silent upgrade!)
    fs.writeFileSync(
      path.join(libDir, 'project.loom'),
      fs.readFileSync(path.join(libDir, 'project.loom'), 'utf-8').replace('1.0.0', '1.1.0'),
    );
    expect((await runCliHttp(libDir, ['publish'])).exitCode).toBe(0);

    fs.rmSync(path.join(appDir, '.loom-cache'), { recursive: true, force: true });
    expect((await runCliHttp(appDir, ['install', '--verify-lock'])).exitCode).toBe(0);

    const lockAfter = parseLockfile(fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8'));
    expect(lockAfter?.packages[0]?.version).toBe('1.0.0');
    expect(lockAfter?.packages[0]?.integrity).toBe(lockBefore?.packages[0]?.integrity);
    expect(lockAfter?.packages[0]?.verified).toBe(true);

    // Consumer builds & runs cleanly from reproduced lockfile
    const runRes = await runCliHttp(appDir, ['run']);
    expect(runRes.exitCode, runRes.err).toBe(0);
    expect(runRes.out).toContain('12');

    // Verify real observed metrics over HTTP
    const metricsRes = await fetch(`${baseUrl}/v1/metrics`);
    const metrics = (await metricsRes.json()) as {
      requestsTotal: number;
      publishSuccessTotal: number;
      downloadsTotal: number;
    };
    expect(metrics.requestsTotal).toBeGreaterThan(5);
    expect(metrics.publishSuccessTotal).toBe(2);
    expect(metrics.downloadsTotal).toBeGreaterThanOrEqual(2);
  });
});
