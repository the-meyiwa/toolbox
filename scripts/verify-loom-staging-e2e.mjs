#!/usr/bin/env node
/**
 * Controlled End-to-End Live Registry Verification using the Standalone Installed `loom` CLI.
 *
 * Installs the packed `@madselkie/loom` tarball into a clean temporary directory outside the
 * monorepo and verifies all 12 authenticated lifecycle steps against isolated Cloudflare Staging
 * (`https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry`), plus read-only Production
 * registry discovery (`https://tlbox.app/api/loom-registry`) without publishing test artefacts
 * into Production.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const STAGING_URL =
  process.env.LOOM_STAGING_REGISTRY_URL ||
  'https://toolbox-staging.meyigbenee.workers.dev/api/loom-registry';
const PROD_URL = 'https://tlbox.app/api/loom-registry';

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

async function main() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-p7-staging-e2e-'));
  const packDir = path.join(tmpBase, 'pack');
  const installPrefix = path.join(tmpBase, 'install-prefix');
  const loomHome = path.join(tmpBase, 'loom-home');
  const workDir = path.join(tmpBase, 'work');
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(installPrefix, { recursive: true });
  fs.mkdirSync(loomHome, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  const env = { ...process.env, LOOM_HOME: loomHome, NO_COLOR: '1' };
  const suffix = crypto.randomBytes(3).toString('hex');
  const handle = `p7bot-${suffix}`;
  const secret = `P7Staging!${crypto.randomBytes(12).toString('hex')}`;
  const pkgName = `@${handle}/mathkit`;

  try {
    // 0. Build, pack, and install standalone `loom` outside the monorepo
    runCmd(process.execPath, [path.join(ROOT, 'scripts', 'build-loom-cli.mjs'), '--pack', '--out', packDir], {
      cwd: ROOT,
      env,
    });
    const tgz = fs.readdirSync(packDir).find((f) => f.endsWith('.tgz'));
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    runCmd(npmBin, ['install', '--prefix', installPrefix, '--no-audit', '--no-fund', path.join(packDir, tgz)], {
      cwd: installPrefix,
      env,
    });
    const loomBin = path.join(
      installPrefix,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'loom.cmd' : 'loom',
    );

    const loom = (args, cwd = workDir) => runCmd(loomBin, args, { cwd, env });

    // Read-only Production registry check via default registry URL (zero writes to prod!)
    const prodSearch = loom(['search', 'loom']);
    assert.ok(prodSearch.includes('Showing') || prodSearch.includes('No packages found'));
    console.log('[OK] Read-only Production default registry check (`https://tlbox.app/api/loom-registry`)');

    // 1. Publisher creation & authentication against isolated Staging
    loom(['publisher', 'create', handle, '--name', 'Phase 7 Staging Bot', '--secret', secret, '--registry', STAGING_URL]);
    loom(['login', '--handle', handle, '--secret', secret, '--registry', STAGING_URL]);
    const who = loom(['whoami', '--registry', STAGING_URL]);
    assert.ok(who.includes(`@${handle}`));
    console.log(`[OK] 1. Publisher authentication (@${handle})`);

    // 2. Signing key generation & registration
    const keyOut = loom(['publisher', 'keygen', '--label', 'p7-standalone', '--registry', STAGING_URL]);
    assert.ok(keyOut.includes('ed25519:'));
    const fpMatch = keyOut.match(/ed25519:[a-f0-9]+/);
    assert.ok(fpMatch, 'Expected Ed25519 fingerprint');
    const fingerprint = fpMatch[0];
    console.log(`[OK] 2. Signing key registration (${fingerprint.slice(0, 24)}...)`);

    // 3. Package creation via standalone CLI
    loom(['new', 'mathkit', '--template', 'library']);
    const libDir = path.join(workDir, 'mathkit');
    fs.writeFileSync(
      path.join(libDir, 'project.loom'),
      `project {\n  id: "dev.${handle}.mathkit",\n  name: "${pkgName}",\n  version: "1.0.0",\n  description: "Phase 7 standalone CLI staging E2E library",\n  target: "library",\n  entry: "src/lib.loom",\n  license: "MIT",\n}\n`,
    );
    console.log(`[OK] 3. Package creation (${pkgName}@1.0.0)`);

    // 4 & 5. Package signing & publication
    const pubOut = loom(['publish', '--registry', STAGING_URL], libDir);
    assert.ok(pubOut.includes(`Published ${pkgName}@1.0.0`));
    console.log('[OK] 4-5. Package signing & publication');

    // 6. Package discovery
    const searchOut = loom(['search', handle, '--registry', STAGING_URL]);
    assert.ok(searchOut.includes(pkgName));
    const infoOut = loom(['info', pkgName, '--registry', STAGING_URL]);
    assert.ok(infoOut.includes(`${pkgName}@1.0.0`));
    console.log('[OK] 6. Package discovery (search & info)');

    // 7, 8, 9, 10, 11. Download, signature verification, integrity verification, install, resolution & run
    loom(['new', 'consumer']);
    const appDir = path.join(workDir, 'consumer');
    fs.writeFileSync(
      path.join(appDir, 'src', 'main.loom'),
      `use "${pkgName}" as mk\npub fn main() -> Result<Void, Error> {\n  print("P7_SUM=\${mk.add(17, 25)}")\n  return Ok()\n}\n`,
    );
    const addOut = loom(['add', `${pkgName}@^1.0.0`, '--registry', STAGING_URL], appDir);
    assert.ok(addOut.includes('Installed 1 package(s)'));
    const listOut = loom(['list'], appDir);
    assert.ok(listOut.includes('[verified]'));
    const run1 = loom(['run'], appDir);
    assert.ok(run1.includes('P7_SUM=42'));

    // Reproducibility: wipe cache & reinstall with --verify-lock
    fs.rmSync(path.join(appDir, '.loom-cache'), { recursive: true, force: true });
    loom(['install', '--verify-lock', '--registry', STAGING_URL], appDir);
    const run2 = loom(['run'], appDir);
    assert.ok(run2.includes('P7_SUM=42'));
    console.log('[OK] 7-11. Download, Ed25519 & SHA-256 verification, standalone install, resolution & run');

    // 12. Deliberately invalid Ed25519 signature MUST be rejected by live Staging (400 INVALID_SIGNATURE)
    const creds = JSON.parse(fs.readFileSync(path.join(loomHome, 'credentials.json'), 'utf-8'));
    const token = creds.credentials[STAGING_URL]?.token;
    assert.ok(token, 'Expected stored session token in isolated loomHome');

    const makeEntry = (filePath, text) => {
      const buf = Buffer.from(text, 'utf-8');
      return {
        path: filePath,
        bytes: buf.length,
        contentBase64: buf.toString('base64'),
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      };
    };
    const badArchivePayload = `${JSON.stringify(
      {
        schema: 'loom.archive.v1',
        name: pkgName,
        version: '1.0.1',
        files: [
          makeEntry(
            'project.loom',
            `project {\n  name: "${pkgName}",\n  version: "1.0.1",\n  target: "library",\n  entry: "src/lib.loom",\n}\n`,
          ),
          makeEntry('src/lib.loom', 'pub fn add(a: Int, b: Int) -> Int { return a + b }\n'),
        ],
      },
      null,
      2,
    )}\n`;
    const badArchiveBytes = Buffer.from(badArchivePayload, 'utf-8');
    const badIntegrity = `sha256-${crypto.createHash('sha256').update(badArchiveBytes).digest('hex')}`;
    const tamperedResp = await fetch(`${STAGING_URL}/v1/packages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: pkgName,
        version: '1.0.1',
        description: 'Tampered signature check',
        entry: 'src/lib.loom',
        target: 'library',
        license: 'MIT',
        dependencies: {},
        integrity: badIntegrity,
        archiveBase64: badArchiveBytes.toString('base64'),
        signature: {
          schema: 'loom.sig.v1',
          publisher: handle,
          keyFingerprint: fingerprint,
          publishedAt: new Date().toISOString(),
          signatureBase64: Buffer.alloc(64, 0xaa).toString('base64'),
        },
      }),
    });
    const tamperedJson = await tamperedResp.json();
    assert.equal(tamperedResp.status, 400, `Expected 400 INVALID_SIGNATURE, got ${tamperedResp.status}: ${JSON.stringify(tamperedJson)}`);
    assert.equal(tamperedJson.code, 'INVALID_SIGNATURE');
    console.log(`[OK] 12. Live Staging rejected deliberately invalid Ed25519 signature (HTTP 400 ${tamperedJson.code}, reqId=${tamperedResp.headers.get('x-request-id')})`);

    // Clean logout
    loom(['logout', '--registry', STAGING_URL]);
    console.log(`\nPHASE7_STAGING_E2E_12_OF_12_PASSED (${pkgName}@1.0.0)`);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Staging E2E failed:', err);
  process.exit(1);
});
