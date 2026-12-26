import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_OFFICIAL_REGISTRY_URL,
  LOOM_MIN_NODE_VERSION,
  LOOM_PACKAGE_NAME,
  LOOM_VERSION,
  createTerminalStyle,
  formatLoomSource,
  getEffectiveDefaultRegistry,
  resolveProjectDependenciesAsync,
  runLoomCli,
  loadProject,
} from '../../packages/lang-cli/index';
import {
  encodeBase64,
  generatePublisherKeyPair,
  HttpRegistryProvider,
  LoomRegistryServer,
  packDeterministicArchive,
  signPackagePublication,
} from '../../packages/lang-registry/index';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'loom-phase7-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.LOOM_REGISTRY_URL;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on locked handles
    }
  }
});

async function execCli(argv: string[], cwd: string, loomHome?: string) {
  const out: string[] = [];
  const err: string[] = [];
  const res = await runLoomCli(argv, {
    cwd,
    loomHome,
    interactive: false,
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
  });
  return { exitCode: res.exitCode, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('Loom Phase 7 — Standalone CLI Distribution, UX, Config & Signature Security', () => {
  it('keeps single-source version alignment and zero runtime deps in packages/loom-cli/package.json', () => {
    const pkgPath = path.resolve(process.cwd(), 'packages/loom-cli/package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
      name: string;
      version: string;
      bin: Record<string, string>;
      engines: { node: string };
      dependencies: Record<string, string>;
    };
    expect(pkg.name).toBe(LOOM_PACKAGE_NAME);
    expect(pkg.version).toBe(LOOM_VERSION);
    expect(pkg.bin.loom).toBe('./dist/loom.mjs');
    expect(pkg.engines.node).toBe(`>=${LOOM_MIN_NODE_VERSION}`);
    expect(Object.keys(pkg.dependencies ?? {})).toHaveLength(0);
    expect(DEFAULT_OFFICIAL_REGISTRY_URL).toBe('https://tlbox.app/api/loom-registry');
  });

  it('supports --version, per-command --help, config get/set/path, LOOM_REGISTRY_URL, and NO_COLOR', async () => {
    const ws = makeTempDir();
    const loomHome = makeTempDir('loom-home-');

    const vText = await execCli(['--version'], ws, loomHome);
    expect(vText.exitCode).toBe(0);
    expect(vText.stdout).toContain(`loom ${LOOM_VERSION}`);

    const vJson = await execCli(['--version', '--json'], ws, loomHome);
    expect(vJson.exitCode).toBe(0);
    const parsed = JSON.parse(vJson.stdout) as { version: string; defaultRegistry: string; configDir: string };
    expect(parsed.version).toBe(LOOM_VERSION);
    expect(parsed.defaultRegistry).toBe('https://tlbox.app/api/loom-registry');
    expect(parsed.configDir).toBe(path.resolve(loomHome));

    const runHelp = await execCli(['run', '--help'], ws, loomHome);
    expect(runHelp.exitCode).toBe(0);
    expect(runHelp.stdout).toContain('Usage: loom run');

    // Default config & update via `loom config set`
    const cfg1 = await execCli(['config', 'get', 'defaultRegistry'], ws, loomHome);
    expect(cfg1.exitCode).toBe(0);
    expect(cfg1.stdout.trim()).toBe('https://tlbox.app/api/loom-registry');

    const setRes = await execCli(['config', 'set', 'defaultRegistry', 'https://staging.example.test/api'], ws, loomHome);
    expect(setRes.exitCode).toBe(0);
    expect(getEffectiveDefaultRegistry(loomHome)).toBe('https://staging.example.test/api');

    // Env override takes precedence over config.json
    process.env.LOOM_REGISTRY_URL = 'https://env-override.example.test/api/';
    expect(getEffectiveDefaultRegistry(loomHome)).toBe('https://env-override.example.test/api');

    // Terminal color suppression in JSON / noColor / non-TTY mode
    expect(createTerminalStyle({ noColorFlag: true, isTTY: true }).red('err')).toBe('err');
    expect(createTerminalStyle({ json: true, isTTY: true }).green('ok')).toBe('ok');
  });

  it('defaults `loom new` to a standalone runnable project with spaces/Unicode support and canonical formatting', async () => {
    const ws = makeTempDir();
    const created = await execCli(['new', 'Hello Café'], ws);
    expect(created.exitCode, created.stderr).toBe(0);

    const projDir = path.join(ws, 'Hello Café');
    for (const rel of ['project.loom', 'project.lock', '.gitignore', 'README.md', 'src/main.loom', 'tests/main.test.loom']) {
      expect(fs.existsSync(path.join(projDir, rel)), `missing ${rel}`).toBe(true);
    }

    // Regression: formatter must preserve space after `use` before relative paths (`use ../...`)
    const fmtCheck = await execCli(['fmt', '--check'], projDir);
    expect(fmtCheck.exitCode, fmtCheck.stderr).toBe(0);
    const formattedRel = formatLoomSource('use ../src/main as app\n', 'test.loom');
    expect(formattedRel.ok).toBe(true);
    expect(formattedRel.formatted).toBe('use ../src/main as app\n');

    expect((await execCli(['check'], projDir)).exitCode).toBe(0);
    expect((await execCli(['test'], projDir)).exitCode).toBe(0);

    const runRes = await execCli(['run'], projDir);
    expect(runRes.exitCode, runRes.stderr).toBe(0);
    expect(runRes.stdout).toContain('Hello, World!');

    // Relocate project directory and confirm portability
    const movedDir = path.join(ws, 'Moved Project Ω');
    fs.renameSync(projDir, movedDir);
    expect((await execCli(['run'], movedDir)).stdout).toContain('Hello, World!');
  });

  it('propagates numeric exit codes and structured JSON diagnostics in `loom run`', async () => {
    const ws = makeTempDir();
    fs.writeFileSync(path.join(ws, 'exit42.loom'), 'pub fn main() -> Int {\n  return 42\n}\n', 'utf-8');
    const res = await execCli(['run', 'exit42.loom'], ws);
    expect(res.exitCode).toBe(42);

    fs.writeFileSync(path.join(ws, 'broken.loom'), 'pub fn main() -> Int {\n  return "oops"\n}\n', 'utf-8');
    const errJson = await execCli(['run', 'broken.loom', '--json'], ws);
    expect(errJson.exitCode).toBe(1);
    const parsed = JSON.parse(errJson.stdout) as { schema: string; ok: boolean; errorCount: number };
    expect(parsed.schema).toBe('loom.diagnostics.v1');
    expect(parsed.ok).toBe(false);
    expect(parsed.errorCount).toBeGreaterThanOrEqual(1);
  });

  it('rejects deliberately invalid Ed25519 signatures at both registry publish and client install verification', async () => {
    const srv = new LoomRegistryServer({ environment: 'staging' });
    await srv.seedPublisher({
      handle: 'sigtester',
      displayName: 'Sig Tester',
      secret: 'strong-test-secret-777',
    });
    const provider = new HttpRegistryProvider({ baseUrl: 'https://reg.test', fetchImpl: srv.createFetch() });
    const sess = await provider.login({ handle: 'sigtester', secret: 'strong-test-secret-777' });
    const key = await generatePublisherKeyPair('sig-key');
    await provider.registerPublicKey('sigtester', { publicKeySpkiBase64: key.publicKeySpkiBase64 }, sess.token);

    const packed = await packDeterministicArchive('@sigtester/mathx', '1.0.0', {
      'project.loom': 'project {\n  name: "@sigtester/mathx",\n  version: "1.0.0",\n  target: "library",\n  entry: "src/lib.loom",\n}\n',
      'src/lib.loom': 'pub fn dbl(n: Int) -> Int {\n  return n * 2\n}\n',
    });

    const realSig = await signPackagePublication(
      {
        packageName: '@sigtester/mathx',
        version: '1.0.0',
        publisher: 'sigtester',
        integrity: packed.integrity,
        dependencies: {},
      },
      key,
    );

    // 1. Server-side rejection of tampered Ed25519 signature
    const tamperedSig = {
      ...realSig,
      signatureBase64: encodeBase64(new Uint8Array(64).fill(0xaa)),
    };
    await expect(
      provider.publishVersion(
        {
          name: '@sigtester/mathx',
          version: '1.0.0',
          description: 'Tampered sig test',
          entry: 'src/lib.loom',
          target: 'library',
          license: 'MIT',
          dependencies: {},
          integrity: packed.integrity,
          archiveBase64: encodeBase64(packed.bytes),
          signature: tamperedSig,
        },
        sess.token,
      ),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_SIGNATURE' });

    // 2. Client-side rejection if a rogue/MITM registry returns a bad signature on download
    await provider.publishVersion(
      {
        name: '@sigtester/mathx',
        version: '1.0.0',
        description: 'Valid sig test',
        entry: 'src/lib.loom',
        target: 'library',
        license: 'MIT',
        dependencies: {},
        integrity: packed.integrity,
        archiveBase64: encodeBase64(packed.bytes),
        signature: realSig,
      },
      sess.token,
    );

    const rogueProvider: typeof provider = Object.assign(Object.create(Object.getPrototypeOf(provider)), provider, {
      async getPackage(name: string) {
        const detail = await provider.getPackage(name);
        if (!detail) return null;
        return {
          ...detail,
          versions: detail.versions.map((v) => ({
            ...v,
            signature: { ...v.signature, signatureBase64: encodeBase64(new Uint8Array(64).fill(0x55)) },
          })),
        };
      },
    });

    const consumerDir = makeTempDir('loom-consumer-');
    fs.mkdirSync(path.join(consumerDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(consumerDir, 'project.loom'),
      'project {\n  name: "consumer",\n  version: "0.1.0",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: {\n    "@sigtester/mathx": "^1.0.0",\n  },\n}\n',
    );
    fs.writeFileSync(path.join(consumerDir, 'src/main.loom'), 'pub fn main() -> Void {}\n');
    const loaded = loadProject(consumerDir);
    const resolved = await resolveProjectDependenciesAsync(loaded.config!, {
      remoteRegistry: rogueProvider,
      trustPolicy: 'strict',
    });
    expect(resolved.ok).toBe(false);
    expect(resolved.diagnostics.some((d) => d.code === 'E606')).toBe(true);
  });
});
