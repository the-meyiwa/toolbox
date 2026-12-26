import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SANDBOX_CSP } from '@runtime/bridge/sandbox-bootstrap';
import { parseAppPackage } from '@runtime/packaging';
import {
  DIAGNOSTIC_JSON_SCHEMA,
  formatLoomSource,
  LOCKFILE_SCHEMA,
  parseLockfile,
  runLoomCli,
} from '../../packages/lang-cli';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'loom-cli-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function execCli(argv: string[], cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  const res = await runLoomCli(argv, {
    cwd,
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
  });
  return { exitCode: res.exitCode, stdout: out.join('\n'), stderr: err.join('\n') };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Loom Phase 3 — Complete Developer Toolchain (`packages/lang-cli`)', () => {
  it('scaffolds projects with `loom new` (app, library, cli), checks, builds, runs, tests, and cleans cleanly', async () => {
    const ws = makeTempDir();

    // 1. `loom new my-app --template app` -> build valid .tbapp + preview.html + clean
    const createdApp = await execCli(['new', 'my-app', '--template', 'app'], ws);
    expect(createdApp.exitCode).toBe(0);
    const appDir = path.join(ws, 'my-app');

    const checkApp = await execCli(['check'], appDir);
    expect(checkApp.exitCode).toBe(0);

    const buildApp = await execCli(['build'], appDir);
    expect(buildApp.exitCode).toBe(0);
    const tbappPath = path.join(appDir, 'dist', 'dev.local.myapp.tbapp');
    expect(fs.existsSync(tbappPath)).toBe(true);
    const parsedPkg = await parseAppPackage(fs.readFileSync(tbappPath, 'utf-8'));
    expect(parsedPkg.manifest.name).toBe('my-app');

    // `loom run` on Toolbox app builds sandboxed preview.html preserving SANDBOX_CSP
    const runApp = await execCli(['run'], appDir);
    expect(runApp.exitCode).toBe(0);
    const previewHtml = fs.readFileSync(path.join(appDir, 'dist', 'preview.html'), 'utf-8');
    expect(previewHtml).toContain(SANDBOX_CSP.replace(/"/g, '&quot;'));

    // `loom clean` deletes dist/ while preserving src/ and project.loom
    const cleanApp = await execCli(['clean'], appDir);
    expect(cleanApp.exitCode).toBe(0);
    expect(fs.existsSync(path.join(appDir, 'dist'))).toBe(false);
    expect(fs.existsSync(path.join(appDir, 'project.loom'))).toBe(true);
    expect(fs.existsSync(path.join(appDir, 'src', 'main.loom'))).toBe(true);

    // 2. `loom new my-cli --template cli` -> run & test
    const createdCli = await execCli(['new', 'my-cli', '--template', 'cli'], ws);
    expect(createdCli.exitCode).toBe(0);
    const cliDir = path.join(ws, 'my-cli');
    const runCli = await execCli(['run'], cliDir);
    expect(runCli.exitCode).toBe(0);
    expect(runCli.stdout).toContain('Hello, World!');

    const testCli = await execCli(['test'], cliDir);
    expect(testCli.exitCode).toBe(0);
    expect(testCli.stdout).toContain('1 passed, 0 failed');

    // 3. `loom new my-lib --template library` -> test passes, run explains library limitation
    const createdLib = await execCli(['new', 'my-lib', '--template', 'library'], ws);
    expect(createdLib.exitCode).toBe(0);
    const libDir = path.join(ws, 'my-lib');
    const testLib = await execCli(['test'], libDir);
    expect(testLib.exitCode).toBe(0);
    const runLib = await execCli(['run'], libDir);
    expect(runLib.exitCode).toBe(1);
    expect(runLib.stderr).toContain('library');
  });

  it('initializes in existing directory via `loom init` without overwriting existing files', async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'main.loom'), '// keep me\nfn main() -> Void {}\n', 'utf-8');

    const init1 = await execCli(['init', '--template', 'cli'], dir);
    expect(init1.exitCode).toBe(0);
    expect(fs.existsSync(path.join(dir, 'project.loom'))).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'src', 'main.loom'), 'utf-8')).toContain('// keep me');

    // Second init refuses when project.loom exists
    const init2 = await execCli(['init'], dir);
    expect(init2.exitCode).toBe(1);
  });

  it('emits structured JSON diagnostics (`loom.diagnostics.v1`) and rejects unsupported targets cleanly', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'bad.loom'),
      'fn broken() -> Void {\n  let xs = [1, 2]\n  xs.push(3)\n}\n',
      'utf-8',
    );

    const checkBad = await execCli(['check', 'bad.loom', '--json'], dir);
    expect(checkBad.exitCode).toBe(1);
    const env = JSON.parse(checkBad.stdout) as {
      schema: string;
      ok: boolean;
      errorCount: number;
      diagnostics: Array<{ code: string; file: string; line: number }>;
    };
    expect(env.schema).toBe(DIAGNOSTIC_JSON_SCHEMA);
    expect(env.ok).toBe(false);
    expect(env.errorCount).toBeGreaterThan(0);
    expect(env.diagnostics[0]!.code).toBe('E314');
    expect(env.diagnostics[0]!.line).toBe(3);

    const badTarget = await execCli(['build', 'bad.loom', '--target', 'wasm'], dir);
    expect(badTarget.exitCode).toBe(1);
    expect(badTarget.stderr).toContain('Unsupported build target "wasm"');
  });

  it('formats Loom code deterministically and idempotently, preserves comments & interpolations, and never corrupts invalid syntax', async () => {
    const messy = `use std/text as text

// Leading comment
pub fn greet(name:Text,n:Int)->Text{
let m=#{ "a":1,"b":2 }
  let s="Hello \${name}, count=\${n+1}"
if n>0{
return text.trim(s)
}else{
return "none"
}
}
`;
    const r1 = formatLoomSource(messy, 'messy.loom');
    expect(r1.ok).toBe(true);
    expect(r1.changed).toBe(true);
    expect(r1.formatted).toContain('// Leading comment');
    expect(r1.formatted).toContain('"Hello ${name}, count=${n + 1}"');
    expect(r1.formatted).toContain('pub fn greet(name: Text, n: Int) -> Text {');
    expect(r1.formatted).toContain('  let m = #{ "a": 1, "b": 2 }');

    // Idempotence: fmt(fmt(x)) === fmt(x)
    const r2 = formatLoomSource(r1.formatted, 'messy.loom');
    expect(r2.ok).toBe(true);
    expect(r2.changed).toBe(false);
    expect(r2.formatted).toBe(r1.formatted);

    // Malformed syntax: formatter refuses and preserves original
    const broken = 'fn oops(x: Int {\n  let = 1\n}\n';
    const rBad = formatLoomSource(broken, 'broken.loom');
    expect(rBad.ok).toBe(false);
    expect(rBad.formatted).toBe(broken);

    // CLI `--check` and `--write`
    const dir = makeTempDir();
    const f = path.join(dir, 'sample.loom');
    fs.writeFileSync(f, messy, 'utf-8');
    const chk1 = await execCli(['fmt', '--check', 'sample.loom'], dir);
    expect(chk1.exitCode).toBe(1);

    const wr = await execCli(['fmt', '--write', 'sample.loom'], dir);
    expect(wr.exitCode).toBe(0);

    const chk2 = await execCli(['fmt', '--check', 'sample.loom'], dir);
    expect(chk2.exitCode).toBe(0);
  });

  it('resolves local registry & path dependencies, writes deterministic project.lock, detects cycles & tampering (E602/E604)', async () => {
    const ws = makeTempDir();
    const regDir = path.join(ws, 'registry');

    // Publish versioned package `calc@1.0.0` into LocalFsRegistry
    const calcDir = path.join(regDir, 'calc', '1.0.0');
    fs.mkdirSync(path.join(calcDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(calcDir, 'project.loom'),
      'project { id: "dev.reg.calc", name: "calc", version: "1.0.0", description: "Calc lib.", target: "library", entry: "src/lib.loom" }\n',
    );
    fs.writeFileSync(
      path.join(calcDir, 'src', 'lib.loom'),
      'pub fn triple(n: Int) -> Int {\n  return n * 3\n}\n',
    );

    // Consumer project depending on `calc: "1.0.0"`
    const appDir = path.join(ws, 'consumer');
    fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'project.loom'),
      'project {\n  id: "dev.local.consumer",\n  name: "consumer",\n  version: "0.1.0",\n  description: "Consumes calc from local registry.",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: { calc: "1.0.0" },\n}\n',
    );
    fs.writeFileSync(
      path.join(appDir, 'src', 'main.loom'),
      'use calc as calc\npub fn main() -> Result<Void, Error> {\n  print("Result: ${calc.triple(14)}")\n  return Ok()\n}\n',
    );

    // Build writes deterministic project.lock
    const b1 = await execCli(['build', '--registry', regDir], appDir);
    expect(b1.exitCode).toBe(0);
    const lock1 = fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8');
    const parsedLock = parseLockfile(lock1);
    expect(parsedLock?.schema).toBe(LOCKFILE_SCHEMA);
    expect(parsedLock?.packages[0]!.name).toBe('calc');
    expect(parsedLock?.packages[0]!.integrity).toMatch(/^sha256-[0-9a-f]{64}$/);

    // Second build produces byte-identical project.lock
    const b2 = await execCli(['build', '--registry', regDir], appDir);
    expect(b2.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(appDir, 'project.lock'), 'utf-8')).toBe(lock1);

    // Run executes dependency code cleanly
    const runRes = await execCli(['run', '--registry', regDir], appDir);
    expect(runRes.exitCode).toBe(0);
    expect(runRes.stdout).toContain('Result: 42');

    // Tamper with registry package -> `--verify-lock` rejects with E604!
    fs.writeFileSync(
      path.join(calcDir, 'src', 'lib.loom'),
      'pub fn triple(n: Int) -> Int {\n  return n * 999\n}\n',
    );
    const tampered = await execCli(['check', '--registry', regDir, '--verify-lock'], appDir);
    expect(tampered.exitCode).toBe(1);
    expect(tampered.stderr).toContain('E604');

    // Circular package dependency -> E602
    const cycA = path.join(ws, 'cyc-a');
    const cycB = path.join(ws, 'cyc-b');
    fs.mkdirSync(path.join(cycA, 'src'), { recursive: true });
    fs.mkdirSync(path.join(cycB, 'src'), { recursive: true });
    fs.writeFileSync(path.join(cycA, 'src', 'lib.loom'), 'pub fn a() -> Int { return 1 }\n');
    fs.writeFileSync(path.join(cycB, 'src', 'lib.loom'), 'pub fn b() -> Int { return 2 }\n');
    fs.writeFileSync(
      path.join(cycA, 'project.loom'),
      'project { id: "dev.c.a", name: "a", version: "1.0.0", description: "A", target: "library", entry: "src/lib.loom", dependencies: { b: "path:../cyc-b" } }\n',
    );
    fs.writeFileSync(
      path.join(cycB, 'project.loom'),
      'project { id: "dev.c.b", name: "b", version: "1.0.0", description: "B", target: "library", entry: "src/lib.loom", dependencies: { a: "path:../cyc-a" } }\n',
    );
    const cycRes = await execCli(['check'], cycA);
    expect(cycRes.exitCode).toBe(1);
    expect(cycRes.stderr).toContain('E602');
  });

  it('executes all Phase 3 examples (single-file, multi-file, money-lib tests, invoice-app with path dependency)', async () => {
    const p3 = path.resolve(process.cwd(), 'packages/lang-examples/phase3');

    // 1. Single-file example
    const singleRun = await execCli(['run', 'hello.loom'], path.join(p3, 'single-file'));
    expect(singleRun.exitCode).toBe(0);
    expect(singleRun.stdout).toContain('Hello from a single Loom file!');

    // 2. Multi-file example
    const multiRun = await execCli(['run'], path.join(p3, 'multi-file'));
    expect(multiRun.exitCode).toBe(0);
    expect(multiRun.stdout).toContain('== LOOM TOOLCHAIN READY ==');

    // 3. Reusable library (`money-lib`) sync + async tests
    const libTests = await execCli(['test'], path.join(p3, 'money-lib'));
    expect(libTests.exitCode).toBe(0);
    expect(libTests.stdout).toContain('3 passed, 0 failed');

    // 4. Dependency project (`invoice-app` -> `money-lib`) run & test
    const invRun = await execCli(['run'], path.join(p3, 'invoice-app'));
    expect(invRun.exitCode).toBe(0);
    expect(invRun.stdout).toContain('Invoice Total: USD 30.50');

    const invTests = await execCli(['test'], path.join(p3, 'invoice-app'));
    expect(invTests.exitCode).toBe(0);
    expect(invTests.stdout).toContain('1 passed, 0 failed');
  });

  it('enforces Toolbox permission inference and deny_permissions (E409) across dependency package boundaries', async () => {
    const ws = makeTempDir();
    const depDir = path.join(ws, 'storage-helper');
    const appDir = path.join(ws, 'secure-app');
    fs.mkdirSync(path.join(depDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });

    fs.writeFileSync(
      path.join(depDir, 'project.loom'),
      'project { id: "dev.dep.sh", name: "storage-helper", version: "1.0.0", description: "Helper", target: "library", entry: "src/lib.loom" }\n',
    );
    fs.writeFileSync(
      path.join(depDir, 'src', 'lib.loom'),
      'use toolbox/storage as storage\npub async fn save_note(k: Text, v: Text) -> Result<Void, Error> {\n  return await storage.set(k, v)\n}\n',
    );

    fs.writeFileSync(
      path.join(appDir, 'project.loom'),
      'project {\n  id: "dev.local.secureapp",\n  name: "Secure App",\n  version: "1.0.0",\n  description: "Denies storage permission.",\n  target: "toolbox",\n  category: "utilities",\n  entry: "src/main.loom",\n  deny_permissions: ["storage"],\n  dependencies: { helper: "path:../storage-helper" },\n}\n',
    );
    fs.writeFileSync(
      path.join(appDir, 'src', 'main.loom'),
      'use helper as helper\nasync fn main() -> Result<Void, Error> {\n  return await helper.save_note("a", "b")\n}\n',
    );

    const res = await execCli(['check'], appDir);
    expect(res.exitCode).toBe(1);
    expect(res.stderr).toContain('E409');
  });
});
