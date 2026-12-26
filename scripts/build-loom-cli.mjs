#!/usr/bin/env node
/**
 * Builds the standalone, zero-dependency Loom CLI distribution package (`packages/loom-cli/`).
 *
 * Usage:
 *   node scripts/build-loom-cli.mjs [--pack] [--out <dir>]
 *
 * Guarantees:
 * - Verifies single-source version alignment between `packages/lang-cli/version.ts`
 *   and `packages/loom-cli/package.json`.
 * - Bundles `packages/lang-cli/bin.ts` into a single ESM executable (`packages/loom-cli/dist/loom.mjs`)
 *   requiring only Node.js >= 20 built-ins (zero third-party runtime dependencies).
 * - Optionally creates a reproducible npm tarball (`npm pack`) and `SHA256SUMS.txt`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PKG_DIR = path.join(ROOT, 'packages', 'loom-cli');
const DIST_DIR = path.join(PKG_DIR, 'dist');
const OUT_FILE = path.join(DIST_DIR, 'loom.mjs');

const args = process.argv.slice(2);
const shouldPack = args.includes('--pack');
const outIdx = args.indexOf('--out');
const packOutDir =
  outIdx >= 0 && args[outIdx + 1]
    ? path.resolve(process.cwd(), args[outIdx + 1])
    : path.join(ROOT, 'dist-loom');

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function verifyVersionAlignment() {
  const versionTs = fs.readFileSync(path.join(ROOT, 'packages', 'lang-cli', 'version.ts'), 'utf-8');
  const pkgJson = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf-8'));
  const verMatch = versionTs.match(/LOOM_VERSION\s*=\s*'([^']+)'/);
  const nameMatch = versionTs.match(/LOOM_PACKAGE_NAME\s*=\s*'([^']+)'/);
  const minNodeMatch = versionTs.match(/LOOM_MIN_NODE_VERSION\s*=\s*'([^']+)'/);

  if (!verMatch || !nameMatch || !minNodeMatch) {
    throw new Error('Could not parse version constants from packages/lang-cli/version.ts');
  }
  if (pkgJson.version !== verMatch[1]) {
    throw new Error(
      `Version mismatch: packages/lang-cli/version.ts=${verMatch[1]} vs packages/loom-cli/package.json=${pkgJson.version}`,
    );
  }
  if (pkgJson.name !== nameMatch[1]) {
    throw new Error(
      `Package name mismatch: packages/lang-cli/version.ts=${nameMatch[1]} vs packages/loom-cli/package.json=${pkgJson.name}`,
    );
  }
  if (pkgJson.engines?.node !== `>=${minNodeMatch[1]}`) {
    throw new Error(
      `Node engine mismatch: expected ">=${minNodeMatch[1]}", got "${pkgJson.engines?.node}"`,
    );
  }
  if (Object.keys(pkgJson.dependencies || {}).length > 0) {
    throw new Error('packages/loom-cli/package.json must remain zero-dependency at runtime.');
  }
  return { name: pkgJson.name, version: pkgJson.version };
}

async function main() {
  const { name, version } = verifyVersionAlignment();
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const result = await esbuild.build({
    entryPoints: [path.join(ROOT, 'packages', 'lang-cli', 'bin.ts')],
    outfile: OUT_FILE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    charset: 'utf8',
    legalComments: 'none',
    metafile: true,
    define: {
      'process.env.LOOM_BUILD_TARGET': '"standalone"',
    },
  });

  // Ensure executable permission on POSIX (shebang comes from packages/lang-cli/bin.ts)
  let raw = fs.readFileSync(OUT_FILE, 'utf-8');
  if (!raw.startsWith('#!/usr/bin/env node\n')) {
    raw = `#!/usr/bin/env node\n${raw}`;
    fs.writeFileSync(OUT_FILE, raw, 'utf-8');
  }
  try {
    fs.chmodSync(OUT_FILE, 0o755);
  } catch {
    // Windows ignores POSIX mode bits
  }

  // Verify zero non-builtin external imports leaked into the bundle
  const outputs = Object.values(result.metafile.outputs);
  const externalImports = outputs.flatMap((o) =>
    (o.imports || []).filter((i) => i.external && !i.path.startsWith('node:')),
  );
  if (externalImports.length > 0) {
    throw new Error(
      `Standalone CLI bundle has unexpected external dependencies: ${externalImports.map((i) => i.path).join(', ')}`,
    );
  }

  const bundleBytes = fs.statSync(OUT_FILE).size;
  const bundleSha = sha256File(OUT_FILE);
  console.log(`Built ${name}@${version} -> packages/loom-cli/dist/loom.mjs (${bundleBytes} bytes)`);
  console.log(`SHA-256 (loom.mjs): ${bundleSha}`);

  if (shouldPack) {
    fs.mkdirSync(packOutDir, { recursive: true });
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const packedOutput = execFileSync(
      npmBin,
      ['pack', '--pack-destination', packOutDir],
      {
        cwd: PKG_DIR,
        encoding: 'utf-8',
        shell: process.platform === 'win32',
      },
    ).trim();
    const tgzName = packedOutput.split(/\r?\n/).filter(Boolean).pop();
    const tgzPath = path.join(packOutDir, tgzName);
    if (!fs.existsSync(tgzPath)) {
      throw new Error(`Expected packed tarball not found at ${tgzPath}`);
    }
    const tgzSha = sha256File(tgzPath);
    const sumsPath = path.join(packOutDir, 'SHA256SUMS.txt');
    const sumsContent = [
      `${tgzSha}  ${tgzName}`,
      `${bundleSha}  loom.mjs`,
      '',
    ].join('\n');
    fs.writeFileSync(sumsPath, sumsContent, 'utf-8');
    fs.copyFileSync(OUT_FILE, path.join(packOutDir, 'loom.mjs'));
    console.log(`Packed tarball: ${path.relative(ROOT, tgzPath)} (${fs.statSync(tgzPath).size} bytes)`);
    console.log(`SHA-256 (${tgzName}): ${tgzSha}`);
    console.log(`Checksums written to: ${path.relative(ROOT, sumsPath)}`);
  }
}

main().catch((err) => {
  console.error('build-loom-cli failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
