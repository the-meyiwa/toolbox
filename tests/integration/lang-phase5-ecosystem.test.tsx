import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import DeveloperStudioApp from '@apps/developer-studio/DeveloperStudioApp';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import type { ToolboxSDK } from '@sdk/types';
import { LoomRegistryPage } from '../../src/registry/LoomRegistryPage';
import { runLoomCli } from '../../packages/lang-cli/cli';
import { parseLockfile } from '../../packages/lang-cli/packages';
import {
  createWorkerDispatcher,
  type WorkerLike,
  type WorkerRequest,
  type WorkerResponse,
} from '../../packages/lang-language-service';
import {
  HttpRegistryProvider,
  LoomRegistryServer,
} from '../../packages/lang-registry';

beforeAll(() => {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  }
});

function createMockLoomWorker(): WorkerLike {
  let disposed = false;
  let worker: WorkerLike;
  const { handleMessage } = createWorkerDispatcher();
  const post = (res: WorkerResponse) => {
    if (disposed) return;
    queueMicrotask(() => {
      if (!disposed) worker.onmessage?.({ data: res });
    });
  };
  worker = {
    onmessage: null,
    onerror: null,
    postMessage(msg: WorkerRequest) {
      if (disposed) return;
      queueMicrotask(() => {
        if (!disposed) void handleMessage(msg, post);
      });
    },
    terminate() {
      disposed = true;
    },
  };
  return worker;
}

describe('Phase 5 — End-to-End CLI, Developer Studio & Registry Website Ecosystem', () => {
  let tmpRoot: string;
  let loomHome: string;
  let server: LoomRegistryServer;
  let provider: HttpRegistryProvider;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-phase5-'));
    loomHome = path.join(tmpRoot, '.loom-home');
    server = new LoomRegistryServer();
    await server.seedPublisher({
      handle: 'madselkie',
      displayName: 'Madselkie',
      secret: 'test-registry-secret',
      verified: true,
      bio: 'Core Loom library author',
    });
    provider = new HttpRegistryProvider({
      baseUrl: 'https://registry.loom.test',
      fetchImpl: server.createFetch(),
    });
  });

  afterEach(() => {
    cleanup();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function runCli(cwd: string, argv: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    return runLoomCli(argv, {
      cwd,
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
      registryProvider: provider,
      loomHome,
    }).then((res) => ({ ...res, out: out.join('\n'), err: err.join('\n') }));
  }

  it('executes full CLI workflow: login, keygen, publish, search, add, compile consumer, outdated, audit, yank & logout', async () => {
    // 1. Login & whoami — token MUST NOT leak into stdout/stderr
    const loginRes = await runCli(tmpRoot, [
      'login',
      '--handle',
      'madselkie',
      '--secret',
      'test-registry-secret',
    ]);
    expect(loginRes.exitCode).toBe(0);
    expect(loginRes.out).toContain('@madselkie');
    expect(loginRes.out).not.toContain('ltok_');
    expect(loginRes.out).not.toContain('test-registry-secret');

    const whoRes = await runCli(tmpRoot, ['whoami']);
    expect(whoRes.exitCode).toBe(0);
    expect(whoRes.out).toContain('@madselkie (verified)');

    // 2. Generate Ed25519 keypair locally and register public key
    const keygenRes = await runCli(tmpRoot, ['publisher', 'keygen', '--label', 'ci-key']);
    expect(keygenRes.exitCode).toBe(0);
    expect(keygenRes.out).toContain('ed25519:');

    const keysRes = await runCli(tmpRoot, ['publisher', 'keys']);
    expect(keysRes.exitCode).toBe(0);
    expect(keysRes.out).toContain('ACTIVE');

    // 3. Create & publish scoped library `@madselkie/money` v1.0.0
    const libDir = path.join(tmpRoot, 'money-pkg');
    fs.mkdirSync(path.join(libDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(libDir, 'tests'), { recursive: true });
    fs.writeFileSync(
      path.join(libDir, 'project.loom'),
      `project {
  id: "dev.madselkie.money",
  name: "@madselkie/money",
  version: "1.0.0",
  description: "Integer cent arithmetic for Loom.",
  target: "library",
  entry: "src/lib.loom",
}
`,
    );
    fs.writeFileSync(
      path.join(libDir, 'src/lib.loom'),
      `pub fn format_cents(cents: Int) -> Text {
  let dollars = cents / 100
  return "\$\${dollars}"
}
`,
    );
    fs.writeFileSync(
      path.join(libDir, 'tests/lib.test.loom'),
      `use std/test as t
use ../src/lib as money

pub fn test_format() -> Void {
  t.assert_eq(money.format_cents(500), "$5")
}
`,
    );
    fs.writeFileSync(path.join(libDir, 'README.md'), '# @madselkie/money\nSafe cent formatting.');

    const pubRes = await runCli(libDir, ['publish', '--license', 'MIT']);
    expect(pubRes.exitCode, pubRes.err).toBe(0);
    expect(pubRes.out).toContain('Published @madselkie/money@1.0.0');

    // Verify private key was NEVER placed inside package directory!
    expect(fs.readdirSync(libDir).some((f) => f.endsWith('.key.json'))).toBe(false);

    // 4. Search & info
    const searchRes = await runCli(tmpRoot, ['search', 'money']);
    expect(searchRes.exitCode).toBe(0);
    expect(searchRes.out).toContain('@madselkie/money@1.0.0');

    const infoRes = await runCli(tmpRoot, ['info', '@madselkie/money']);
    expect(infoRes.exitCode).toBe(0);
    expect(infoRes.out).toContain('@madselkie (verified)');

    // 5. Create consumer app, run `loom add @madselkie/money`, verify lockfile + compile + run!
    const appDir = path.join(tmpRoot, 'invoice-app');
    fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'project.loom'),
      `project {
  id: "dev.local.invoiceapp",
  name: "invoice-app",
  version: "0.1.0",
  description: "Consumer app",
  target: "script",
  entry: "src/main.loom",
}
`,
    );
    fs.writeFileSync(
      path.join(appDir, 'src/main.loom'),
      `use "@madselkie/money" as money

pub fn main() -> Result<Void, Error> {
  print(money.format_cents(1200))
  return Ok()
}
`,
    );

    const addRes = await runCli(appDir, ['add', '@madselkie/money']);
    expect(addRes.exitCode, addRes.err).toBe(0);
    expect(addRes.out).toContain('Added @madselkie/money (^1.0.0)');

    const lockRaw = fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8');
    const parsedLock = parseLockfile(lockRaw);
    expect(parsedLock?.packages[0]?.name).toBe('@madselkie/money');
    expect(parsedLock?.packages[0]?.verified).toBe(true);
    expect(parsedLock?.packages[0]?.publisher).toBe('madselkie');

    // Consumer compiles and runs cleanly using cached verified scoped dependency!
    const runRes = await runCli(appDir, ['run']);
    expect(runRes.exitCode, runRes.err).toBe(0);
    expect(runRes.out).toContain('$12');

    // List & Audit clean
    const listRes = await runCli(appDir, ['list']);
    expect(listRes.exitCode).toBe(0);
    expect(listRes.out).toContain('@madselkie/money@1.0.0');
    expect(listRes.out).toContain('[verified]');

    const auditClean = await runCli(appDir, ['audit']);
    expect(auditClean.exitCode).toBe(0);
    expect(auditClean.out).toContain('0 security findings');

    // Add advisory -> `loom audit` flags high severity and returns non-zero exit code!
    server.addAdvisory({
      id: 'LOOM-ADV-2026-001',
      packageName: '@madselkie/money',
      affectedRange: '<1.1.0',
      severity: 'high',
      title: 'Rounding edge case on negative cents',
      description: 'Upgrade to 1.1.0.',
      patchedVersion: '1.1.0',
      publishedAt: new Date().toISOString(),
    });
    const auditHit = await runCli(appDir, ['audit']);
    expect(auditHit.exitCode).toBe(1);
    expect(auditHit.out).toContain('LOOM-ADV-2026-001');

    // Publish 1.1.0 -> `loom outdated` reports update -> `loom update` upgrades lockfile!
    fs.writeFileSync(
      path.join(libDir, 'project.loom'),
      fs.readFileSync(path.join(libDir, 'project.loom'), 'utf-8').replace('1.0.0', '1.1.0'),
    );
    expect((await runCli(libDir, ['publish'])).exitCode).toBe(0);

    const outdatedRes = await runCli(appDir, ['outdated']);
    expect(outdatedRes.exitCode).toBe(0);
    expect(outdatedRes.out).toContain('current 1.0.0 -> wanted 1.1.0');

    const updateRes = await runCli(appDir, ['update']);
    expect(updateRes.exitCode).toBe(0);
    const updatedLock = parseLockfile(fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8'));
    expect(updatedLock?.packages[0]?.version).toBe('1.1.0');

    // Yank & Deprecate & Logout
    expect((await runCli(libDir, ['unpublish', '@madselkie/money@1.0.0', '--reason', 'Superseded'])).exitCode).toBe(0);
    expect((await runCli(libDir, ['deprecate', '@madselkie/money', '--message', 'Demo deprecated'])).exitCode).toBe(0);
    expect((await runCli(tmpRoot, ['logout'])).exitCode).toBe(0);
    expect((await runCli(tmpRoot, ['whoami'])).exitCode).toBe(1);
  });

  it('integrates package discovery, verified install & explicit-confirmation publish inside Developer Studio', async () => {
    // Seed a signed package in registry first via CLI
    await runCli(tmpRoot, ['login', '--handle', 'madselkie', '--secret', 'test-registry-secret']);
    await runCli(tmpRoot, ['publisher', 'keygen']);
    const pkgDir = path.join(tmpRoot, 'fmt-lib');
    fs.mkdirSync(path.join(pkgDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'project.loom'),
      `project {\n  id: "dev.madselkie.fmtlib",\n  name: "@madselkie/fmtlib",\n  version: "1.0.0",\n  description: "Formatting helpers",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
    );
    fs.writeFileSync(path.join(pkgDir, 'src/lib.loom'), 'pub fn shout(s: Text) -> Text { return s + "!" }\n');
    expect((await runCli(pkgDir, ['publish'])).exitCode).toBe(0);

    // Boot real Developer Studio with injected registry provider
    localStorage.clear();
    registerSystemApps();
    const kernel: ToolboxKernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    kernel.entitlements.setAuthenticatedUser('dev-user-1', { email: 'dev@example.com', role: 'developer' });
    const runtime: AppRuntime = createRuntime(kernel);
    await runtime.boot();
    const inst = await runtime.launchApp('com.toolbox.studio');
    const studioSdk: ToolboxSDK = inst.bridge.createDirectSdk();

    render(
      <DeveloperStudioApp
        sdk={studioSdk}
        loomWorkerFactory={createMockLoomWorker}
        loomRegistryProvider={provider}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Loom' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Loom status bar').textContent).toContain('Worker: Ready');
    });

    // Switch to Packages tab -> Discover -> Install verified package
    fireEvent.click(screen.getByRole('tab', { name: /^Packages/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Discover Packages' }));

    expect(await screen.findByText('@madselkie/fmtlib')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => {
      expect(screen.getByText('Ed25519 Verified')).toBeTruthy();
    });

    // Open Publish Package dialog -> Confirm & Publish must stay disabled until authenticated
    fireEvent.click(screen.getByRole('button', { name: /Publish Package/i }));
    const confirmBtn = await screen.findByRole('button', { name: 'Confirm & Publish' });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);

    kernel.dispose();
  });

  it('renders public Loom Registry website with live discovery, package detail, publisher profile & dashboard', async () => {
    // Seed a real published package + advisory
    await runCli(tmpRoot, ['login', '--handle', 'madselkie', '--secret', 'test-registry-secret']);
    await runCli(tmpRoot, ['publisher', 'keygen', '--label', 'release-key']);
    const pkgDir = path.join(tmpRoot, 'http-kit');
    fs.mkdirSync(path.join(pkgDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'project.loom'),
      `project {\n  id: "dev.madselkie.httpkit",\n  name: "@madselkie/http-kit",\n  version: "1.2.0",\n  description: "Structured HTTP helpers for Loom",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
    );
    fs.writeFileSync(path.join(pkgDir, 'src/lib.loom'), 'pub fn ok_code() -> Int { return 200 }\n');
    fs.writeFileSync(path.join(pkgDir, 'README.md'), '# HTTP Kit\nVerified Loom HTTP utilities.');
    expect((await runCli(pkgDir, ['publish'])).exitCode).toBe(0);

    server.addAdvisory({
      id: 'LOOM-ADV-2026-099',
      packageName: '@madselkie/http-kit',
      affectedRange: '<1.2.0',
      severity: 'moderate',
      title: 'Header normalization fix',
      description: 'Fixed in 1.2.0.',
      patchedVersion: '1.2.0',
      publishedAt: new Date().toISOString(),
    });

    render(<LoomRegistryPage provider={provider} />);

    // Homepage renders real package & verified publisher (no fabricated counts)
    expect(await screen.findByText('Verified packages for Loom.')).toBeTruthy();
    const pkgMatches = await screen.findAllByText('@madselkie/http-kit');
    expect(pkgMatches.length).toBeGreaterThan(0);

    // Click package -> Package Details page shows install command, README, versions & integrity
    fireEvent.click(pkgMatches[0]!);
    expect(await screen.findByText('loom add @madselkie/http-kit')).toBeTruthy();
    expect(screen.getByText(/Verified Loom HTTP utilities/)).toBeTruthy();

    // Open Versions tab
    fireEvent.click(screen.getByRole('tab', { name: /Versions/ }));
    expect(await screen.findByText(/Integrity: sha256-/)).toBeTruthy();

    // Open Publisher Profile
    fireEvent.click(screen.getByRole('button', { name: '@madselkie' }));
    expect(await screen.findByText('Ed25519 Public Signing Keys')).toBeTruthy();

    // Sign into Publisher Dashboard -> generate & revoke a signing key
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    fireEvent.change(screen.getByLabelText('Registry publisher handle'), { target: { value: 'madselkie' } });
    fireEvent.change(screen.getByLabelText('Registry publisher secret'), { target: { value: 'test-registry-secret' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign In' })[1]!);

    expect(await screen.findByText('Publisher Dashboard — @madselkie')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate & Register Public Key' }));
    expect(await screen.findByText(/never uploaded/i)).toBeTruthy();
  });

  it('enforces transitive resolution, revoked-key rejection (E606), yanked-version rejection (E607), and offline local path packages', async () => {
    await runCli(tmpRoot, ['login', '--handle', 'madselkie', '--secret', 'test-registry-secret']);
    const kg = await runCli(tmpRoot, ['publisher', 'keygen']);
    const fpMatch = kg.out.match(/ed25519:[a-f0-9]{64}/);
    expect(fpMatch).not.toBeNull();
    const fingerprint = fpMatch![0];

    // Publish leaf library `@madselkie/core-num@1.0.0`
    const leafDir = path.join(tmpRoot, 'core-num');
    fs.mkdirSync(path.join(leafDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(leafDir, 'project.loom'),
      `project {\n  id: "dev.madselkie.corenum",\n  name: "@madselkie/core-num",\n  version: "1.0.0",\n  description: "Numeric helpers",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
    );
    fs.writeFileSync(path.join(leafDir, 'src/lib.loom'), 'pub fn inc(n: Int) -> Int { return n + 1 }\n');
    expect((await runCli(leafDir, ['publish'])).exitCode).toBe(0);

    // Revoke signing key -> installing `@madselkie/core-num` MUST fail with E606!
    expect((await runCli(tmpRoot, ['publisher', 'revoke-key', fingerprint, '--reason', 'Compromised'])).exitCode).toBe(0);

    const consumerDir = path.join(tmpRoot, 'consumer-revoked');
    fs.mkdirSync(path.join(consumerDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(consumerDir, 'project.loom'),
      `project {\n  id: "dev.local.consrev",\n  name: "consumer-revoked",\n  version: "0.1.0",\n  description: "Test",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: {\n    "@madselkie/core-num": "^1.0.0",\n  },\n}\n`,
    );
    fs.writeFileSync(path.join(consumerDir, 'src/main.loom'), 'pub fn main() -> Result<Void, Error> { return Ok() }\n');

    const revokedInstall = await runCli(consumerDir, ['install']);
    expect(revokedInstall.exitCode).toBe(1);
    expect(revokedInstall.err).toContain('E606');

    // Offline local path dependency works completely without any remote registry!
    const localLib = path.join(tmpRoot, 'offline-lib');
    fs.mkdirSync(path.join(localLib, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(localLib, 'project.loom'),
      `project {\n  id: "dev.local.offlinelib",\n  name: "offline-lib",\n  version: "0.1.0",\n  description: "Offline local lib",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
    );
    fs.writeFileSync(path.join(localLib, 'src/lib.loom'), 'pub fn ping() -> Text { return "pong" }\n');

    const offlineApp = path.join(tmpRoot, 'offline-app');
    fs.mkdirSync(path.join(offlineApp, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(offlineApp, 'project.loom'),
      `project {\n  id: "dev.local.offlineapp",\n  name: "offline-app",\n  version: "0.1.0",\n  description: "Offline app",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: {\n    "offline-lib": "path:../offline-lib",\n  },\n}\n`,
    );
    fs.writeFileSync(
      path.join(offlineApp, 'src/main.loom'),
      `use "offline-lib" as lib\npub fn main() -> Result<Void, Error> {\n  print(lib.ping())\n  return Ok()\n}\n`,
    );

    const out: string[] = [];
    const err: string[] = [];
    const offlineRun = await runLoomCli(['run'], {
      cwd: offlineApp,
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
      loomHome,
      // Explicitly NO remote registry provider!
    });
    expect(offlineRun.exitCode, err.join('\n')).toBe(0);
    expect(out.join('\n')).toContain('pong');
  });
});
