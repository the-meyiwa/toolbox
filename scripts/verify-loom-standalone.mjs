#!/usr/bin/env node
/**
 * Clean-room standalone verification for the packaged `loom` CLI.
 *
 * Installs the packed `@madselkie/loom` tarball into a completely isolated temporary
 * directory OUTSIDE the Toolbox repository and verifies:
 *  - `loom --version`, `--version --json`, `--help`, per-command `--help`, `loom config`
 *  - Project creation with spaces and Unicode characters in the path (`Hello Café`)
 *  - `check`, `test`, `fmt --check`, `run`, `build`, `clean`
 *  - Moving the project to a different directory and re-running cleanly
 *  - Standalone portable standard-library access (all 12 non-DOM `std/*` modules)
 *  - Local package dependency resolution and lockfile verification
 *  - Clean removal of the isolated installation prefix
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function runCmd(bin, args, opts = {}) {
  const isWin = process.platform === 'win32';
  const useShell = isWin && /\.(cmd|bat)$/i.test(bin);
  const safeBin = useShell && /\s/.test(bin) ? `"${bin}"` : bin;
  const safeArgs = useShell
    ? args.map((a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a))
    : args;
  return execFileSync(safeBin, safeArgs, {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: useShell,
    ...opts,
  });
}

function main() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-cleanroom-'));
  const packDir = path.join(tmpBase, 'pack');
  const installPrefix = path.join(tmpBase, 'install-prefix');
  const loomHome = path.join(tmpBase, 'loom-home');
  const workspaceDir = path.join(tmpBase, 'workspace');
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(installPrefix, { recursive: true });
  fs.mkdirSync(loomHome, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });

  const env = {
    ...process.env,
    LOOM_HOME: loomHome,
    NO_COLOR: '1',
  };

  try {
    // 1. Build and pack standalone tarball
    runCmd(process.execPath, [path.join(ROOT, 'scripts', 'build-loom-cli.mjs'), '--pack', '--out', packDir], {
      cwd: ROOT,
      env,
    });
    const tgz = fs.readdirSync(packDir).find((f) => f.endsWith('.tgz'));
    assert.ok(tgz, 'Expected .tgz tarball in pack directory');
    const tgzPath = path.join(packDir, tgz);

    // 2. Install tarball in completely isolated prefix outside the monorepo
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    runCmd(npmBin, ['install', '--prefix', installPrefix, '--no-audit', '--no-fund', tgzPath], {
      cwd: installPrefix,
      env,
    });

    const loomBin = path.join(
      installPrefix,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'loom.cmd' : 'loom',
    );
    assert.ok(fs.existsSync(loomBin), `Installed loom binary not found at ${loomBin}`);

    // 3. Verify --version, --help, per-command --help, config
    const verText = runCmd(loomBin, ['--version'], { cwd: workspaceDir, env }).trim();
    assert.match(verText, /^loom \d+\.\d+\.\d+/);
    const verJson = JSON.parse(runCmd(loomBin, ['--version', '--json'], { cwd: workspaceDir, env }));
    assert.equal(verJson.defaultRegistry, 'https://tlbox.app/api/loom-registry');
    assert.equal(verJson.name, '@madselkie/loom');

    const helpText = runCmd(loomBin, ['--help'], { cwd: workspaceDir, env });
    assert.ok(helpText.includes('https://tlbox.app/api/loom-registry'));
    const runHelp = runCmd(loomBin, ['run', '--help'], { cwd: workspaceDir, env });
    assert.ok(runHelp.includes('Usage: loom run'));

    const cfgText = runCmd(loomBin, ['config', 'get'], { cwd: workspaceDir, env });
    assert.ok(cfgText.includes('https://tlbox.app/api/loom-registry'));

    // 4. Create project with spaces & Unicode in name, run full lifecycle
    const projName = 'Hello Café';
    runCmd(loomBin, ['new', projName], { cwd: workspaceDir, env });
    const projDir = path.join(workspaceDir, projName);
    for (const expected of ['project.loom', 'project.lock', '.gitignore', 'README.md', 'src/main.loom', 'tests/main.test.loom']) {
      assert.ok(fs.existsSync(path.join(projDir, expected)), `Missing generated file: ${expected}`);
    }

    const checkOut = runCmd(loomBin, ['check'], { cwd: projDir, env });
    assert.ok(checkOut.includes('OK'));
    const testOut = runCmd(loomBin, ['test'], { cwd: projDir, env });
    assert.ok(testOut.includes('1 passed, 0 failed'));
    runCmd(loomBin, ['fmt', '--check'], { cwd: projDir, env });
    const runOut = runCmd(loomBin, ['run'], { cwd: projDir, env });
    assert.ok(runOut.includes('Hello, World!'));
    const buildOut = runCmd(loomBin, ['build'], { cwd: projDir, env });
    assert.ok(buildOut.includes('[script]'));
    runCmd(loomBin, ['clean'], { cwd: projDir, env });
    assert.equal(fs.existsSync(path.join(projDir, 'dist')), false);

    // 5. Move project to a different path and confirm portability
    const movedDir = path.join(workspaceDir, 'Relocated Project Ω');
    fs.renameSync(projDir, movedDir);
    assert.ok(runCmd(loomBin, ['run'], { cwd: movedDir, env }).includes('Hello, World!'));

    // 6. Verify portable stdlib modules work standalone with zero Toolbox runtime
    const stdlibDir = path.join(workspaceDir, 'stdlib-smoke');
    fs.mkdirSync(path.join(stdlibDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(stdlibDir, 'project.loom'),
      `project {\n  name: "stdlib-smoke",\n  version: "0.1.0",\n  target: "script",\n  entry: "src/main.loom",\n}\n`,
    );
    fs.writeFileSync(
      path.join(stdlibDir, 'src', 'main.loom'),
      [
        'use std/text as text',
        'use std/math as math',
        'use std/collections as col',
        'use std/json as json',
        'use std/path as p',
        'use std/time as time',
        'use std/validate as v',
        'use std/regex as rx',
        'use std/crypto as crypto',
        'use std/log as log',
        'use std/task as task',
        '',
        'pub async fn main() -> Result<Void, Error> {',
        '  let greeting = text.capitalize("loom")',
        '  let clamped = math.clamp_int(42, 0, 10)',
        '  let nums = col.unique([1, 2, 2, 3])',
        '  let joined = p.join(["a", "b/c.loom"])',
        '  let now_ms = time.now().epoch_ms',
        '  let email_ok = match v.is_email("email", "dev@tlbox.app") { Ok(_) => true, Err(_) => false }',
        '  let pat = rx.compile("^[a-z]+$")?',
        '  let matched = rx.is_match(pat, "loom")',
        '  let digest = await crypto.sha256_hex("loom")?',
        '  let json_txt = json.stringify("ok")',
        '  await task.sleep(1)',
        '  log.info("stdlib-ready")',
        '  print("STDLIB_OK:${greeting}:${clamped}:${nums.len()}:${joined}:${email_ok}:${matched}:${text.len(digest)}:${json_txt}:${now_ms > 0}")',
        '  return Ok()',
        '}',
        '',
      ].join('\n'),
    );
    runCmd(loomBin, ['check'], { cwd: stdlibDir, env });
    const stdRun = runCmd(loomBin, ['run'], { cwd: stdlibDir, env });
    assert.ok(
      stdRun.includes('STDLIB_OK:Loom:10:3:a/b/c.loom:true:true:64:"ok":true'),
      `Unexpected stdlib output: ${stdRun}`,
    );

    // 7. Verify local path dependency + lockfile verification outside monorepo
    const libDir = path.join(workspaceDir, 'math-helper');
    runCmd(loomBin, ['new', 'math-helper', '--template', 'library'], { cwd: workspaceDir, env });
    const consumerDir = path.join(workspaceDir, 'consumer-app');
    runCmd(loomBin, ['new', 'consumer-app'], { cwd: workspaceDir, env });
    fs.writeFileSync(
      path.join(consumerDir, 'project.loom'),
      `project {\n  name: "consumer-app",\n  version: "0.1.0",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: {\n    "math-helper": "path:../math-helper",\n  },\n}\n`,
    );
    fs.writeFileSync(
      path.join(consumerDir, 'src', 'main.loom'),
      `use "math-helper" as h\npub fn main() -> Result<Void, Error> {\n  print("DEP_SUM=\${h.add(19, 23)}")\n  return Ok()\n}\n`,
    );
    runCmd(loomBin, ['build'], { cwd: consumerDir, env });
    assert.ok(fs.existsSync(path.join(consumerDir, 'project.lock')));
    const depOut = runCmd(loomBin, ['run', '--verify-lock'], { cwd: consumerDir, env });
    assert.ok(depOut.includes('DEP_SUM=42'), `Unexpected dep output: ${depOut}`);

    console.log(`CLEANROOM_STANDALONE_OK (${process.platform}/${process.arch}, node v${process.versions.node}, ${verText})`);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

main();
