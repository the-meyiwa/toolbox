import fs from 'node:fs';
import path from 'node:path';
import {
  encodeBase64,
  packDeterministicArchive,
  shouldExcludeFromArchive,
} from '../lang-registry/archive';
import {
  generatePublisherKeyPair,
  signPackagePublication,
} from '../lang-registry/crypto';
import { validatePackageName, validatePublisherHandle } from '../lang-registry/identity';
import {
  HttpRegistryProvider,
  type RegistryProvider,
} from '../lang-registry/provider';
import { compareSemver, isValidRange, isValidSemver, maxSatisfyingSemver, satisfiesSemver } from '../lang-registry/semver';
import { cmdCheck, cmdTest, type CliCommandResult, type CliIo } from './commands';
import {
  getCredential,
  listLocalSigningKeys,
  loadActiveSigningKey,
  loadUserConfig,
  removeCredential,
  saveCredential,
  saveLocalSigningKey,
} from './config';
import { toPosixPath } from './host';
import {
  LocalFsRegistry,
  parseLockfile,
  resolveProjectDependenciesAsync,
  serializeLockfile,
} from './packages';
import { discoverProjectRoot, loadProject } from './project';

export interface RegistryCliContext {
  registryUrl?: string;
  registryDir?: string;
  provider?: RegistryProvider;
  loomHome?: string;
  json?: boolean;
}

function getProvider(ctx: RegistryCliContext): RegistryProvider {
  if (ctx.provider) return ctx.provider;
  const cfg = loadUserConfig(ctx.loomHome);
  const url = ctx.registryUrl || cfg.defaultRegistry;
  return new HttpRegistryProvider({ baseUrl: url });
}

function resolveRegistryUrl(ctx: RegistryCliContext): string {
  if (ctx.provider) return ctx.provider.baseUrl;
  const cfg = loadUserConfig(ctx.loomHome);
  return (ctx.registryUrl || cfg.defaultRegistry).replace(/\/+$/, '');
}

/**
 * Cleanly inserts, updates, or removes a dependency inside `project.loom`
 * without introducing a second manifest format.
 */
export function updateProjectManifestDependencies(
  manifestPath: string,
  updater: (deps: Record<string, string>) => Record<string, string>,
): void {
  const raw = fs.readFileSync(manifestPath, 'utf-8');
  const loaded = loadProject(path.dirname(manifestPath));
  const current = loaded.config?.dependencies ?? {};
  const next = updater({ ...current });
  const sortedKeys = Object.keys(next).sort((a, b) => a.localeCompare(b));

  const depsBlock =
    sortedKeys.length === 0
      ? ''
      : `  dependencies: {\n${sortedKeys.map((k) => `    "${k}": "${next[k]}",`).join('\n')}\n  },\n`;

  const existingDepsRe = /^[ \t]*dependencies\s*:\s*\{[\s\S]*?\},?\r?\n?/m;
  let updated: string;
  if (existingDepsRe.test(raw)) {
    updated = raw.replace(existingDepsRe, depsBlock);
  } else if (depsBlock) {
    const closeIdx = raw.lastIndexOf('}');
    if (closeIdx < 0) {
      throw new Error('Malformed project.loom: missing closing brace.');
    }
    const before = raw.slice(0, closeIdx);
    const needsNewline = before.length > 0 && !before.endsWith('\n');
    updated = `${before}${needsNewline ? '\n' : ''}${depsBlock}${raw.slice(closeIdx)}`;
  } else {
    updated = raw;
  }

  fs.writeFileSync(manifestPath, updated, 'utf-8');
}

function collectProjectFilesForArchive(rootDir: string): Record<string, Uint8Array> {
  const absRoot = path.resolve(rootDir);
  const out: Record<string, Uint8Array> = {};

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.isSymbolicLink()) {
        throw new Error(`Refusing to pack symbolic link "${ent.name}" in package directory.`);
      }
      const full = path.join(dir, ent.name);
      const rel = toPosixPath(path.relative(absRoot, full));
      if (shouldExcludeFromArchive(rel)) continue;
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        out[rel] = new Uint8Array(fs.readFileSync(full));
      }
    }
  };

  walk(absRoot);
  return out;
}

function parsePackageSpec(raw: string): { name: string; range?: string } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('@')) {
    const secondAt = trimmed.indexOf('@', 1);
    if (secondAt > 0) {
      return { name: trimmed.slice(0, secondAt), range: trimmed.slice(secondAt + 1) };
    }
    return { name: trimmed };
  }
  const atIdx = trimmed.indexOf('@');
  if (atIdx > 0) {
    return { name: trimmed.slice(0, atIdx), range: trimmed.slice(atIdx + 1) };
  }
  return { name: trimmed };
}

export async function cmdLogin(
  opts: { handle?: string; secret?: string },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const handle = opts.handle?.trim();
  const secret = opts.secret?.trim();
  if (!handle || !secret) {
    io.stderr('Usage: loom login --handle <publisher> --secret <secret>');
    return { exitCode: 1 };
  }
  const provider = getProvider(ctx);
  try {
    const session = await provider.login({ handle, secret });
    saveCredential(
      {
        registryUrl: resolveRegistryUrl(ctx),
        publisher: session.publisher,
        token: session.token,
        expiresAt: session.expiresAt,
      },
      ctx.loomHome,
    );
    // Security rule: NEVER print raw authentication tokens!
    io.stdout(`Authenticated as "@${session.publisher}" on ${resolveRegistryUrl(ctx)} (expires ${session.expiresAt}).`);
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Login failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdLogout(ctx: RegistryCliContext, io: CliIo): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const cred = getCredential(url, ctx.loomHome);
  if (cred) {
    try {
      await getProvider(ctx).logout(cred.token);
    } catch {
      // Always clear local credentials even if server is unreachable
    }
  }
  const removed = removeCredential(url, ctx.loomHome);
  io.stdout(removed ? `Logged out from ${url}.` : `No active session found for ${url}.`);
  return { exitCode: 0 };
}

export async function cmdWhoami(ctx: RegistryCliContext, io: CliIo): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const cred = getCredential(url, ctx.loomHome);
  if (!cred) {
    io.stderr(`Not logged in to ${url}. Run \`loom login\` to authenticate.`);
    return { exitCode: 1 };
  }
  try {
    const info = await getProvider(ctx).whoami(cred.token);
    if (!info) {
      io.stderr('Session expired or invalid. Run `loom login` again.');
      return { exitCode: 1 };
    }
    io.stdout(`@${info.publisher}${info.verified ? ' (verified)' : ''} — ${url}`);
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Authentication check failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdSearch(
  query: string,
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  try {
    const res = await getProvider(ctx).searchPackages({ query: query.trim() || undefined, limit: 25 });
    if (ctx.json) {
      io.stdout(JSON.stringify(res, null, 2));
      return { exitCode: 0 };
    }
    if (res.items.length === 0) {
      io.stdout(query ? `No packages found matching "${query}".` : 'No packages published in registry.');
      return { exitCode: 0 };
    }
    for (const item of res.items) {
      const badge = item.deprecated ? ' [DEPRECATED]' : item.publisherVerified ? ' [verified]' : '';
      io.stdout(`${item.name}@${item.latestVersion}  (@${item.publisher}${badge}) — ${item.description}`);
    }
    io.stdout(`\nShowing ${res.items.length} of ${res.total} package(s).`);
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Search failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdInfo(
  pkgName: string,
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  if (!pkgName.trim()) {
    io.stderr('Usage: loom info <package>');
    return { exitCode: 1 };
  }
  try {
    const detail = await getProvider(ctx).getPackage(pkgName.trim());
    if (!detail) {
      io.stderr(`Package "${pkgName}" not found.`);
      return { exitCode: 1 };
    }
    if (ctx.json) {
      io.stdout(JSON.stringify(detail, null, 2));
      return { exitCode: 0 };
    }
    io.stdout(`${detail.name}@${detail.latestVersion} (${detail.target}, ${detail.license})`);
    io.stdout(`Publisher: @${detail.publisher}${detail.publisherVerified ? ' (verified)' : ''}`);
    io.stdout(`Description: ${detail.description}`);
    io.stdout(`Downloads: ${detail.totalDownloads} · Versions: ${detail.versionCount}`);
    if (detail.deprecated) {
      io.stdout(`DEPRECATED: ${detail.deprecationMessage ?? 'This package is deprecated.'}`);
    }
    if (detail.advisories.length > 0) {
      io.stdout(`Advisories (${detail.advisories.length}):`);
      for (const adv of detail.advisories) {
        io.stdout(`  - [${adv.severity}] ${adv.id}: ${adv.title} (${adv.affectedRange})`);
      }
    }
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Info failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdInstall(
  opts: { update?: boolean; verifyLock?: boolean },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
    io.stderr('Could not load project.loom in the current directory.');
    return { exitCode: 1 };
  }

  const localReg = ctx.registryDir ? new LocalFsRegistry(ctx.registryDir) : undefined;
  const remoteReg = ctx.provider ?? (ctx.registryUrl ? new HttpRegistryProvider({ baseUrl: ctx.registryUrl }) : undefined);
  const cfg = loadUserConfig(ctx.loomHome);

  const res = await resolveProjectDependenciesAsync(loaded.config, {
    registry: localReg,
    remoteRegistry: remoteReg ?? new HttpRegistryProvider({ baseUrl: cfg.defaultRegistry }),
    verifyLockfile: opts.verifyLock ?? !opts.update,
    writeLockfile: true,
    update: opts.update,
    trustPolicy: cfg.trustPolicy,
  });

  for (const d of res.diagnostics) {
    if (d.severity === 'error') io.stderr(`[${d.code}] ${d.message}`);
    else io.stdout(`[${d.code}] ${d.message}`);
  }

  if (!res.ok) {
    return { exitCode: 1 };
  }

  io.stdout(
    `Installed ${res.lockfile.packages.length} package(s) and updated project.lock.`,
  );
  return { exitCode: 0 };
}

export async function cmdAdd(
  specArg: string,
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  if (!specArg.trim()) {
    io.stderr('Usage: loom add <package>[@range]');
    return { exitCode: 1 };
  }
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  if (!loaded.config?.manifestPath) {
    io.stderr('No project.loom found. Run `loom init` first.');
    return { exitCode: 1 };
  }

  const { name, range } = parsePackageSpec(specArg);
  const idCheck = validatePackageName(name);
  if (!idCheck.ok || !idCheck.identity) {
    io.stderr(idCheck.error ?? `Invalid package name "${name}".`);
    return { exitCode: 1 };
  }

  let versionRange = range;
  if (!versionRange) {
    const detail = await getProvider(ctx).getPackage(idCheck.identity.canonical);
    if (!detail) {
      io.stderr(`Package "${idCheck.identity.canonical}" was not found in the registry.`);
      return { exitCode: 1 };
    }
    versionRange = `^${detail.latestVersion}`;
  } else if (!versionRange.startsWith('path:') && !isValidRange(versionRange)) {
    io.stderr(`Invalid SemVer range "${versionRange}".`);
    return { exitCode: 1 };
  }

  const backupRaw = fs.readFileSync(loaded.config.manifestPath, 'utf-8');
  updateProjectManifestDependencies(loaded.config.manifestPath, (deps) => ({
    ...deps,
    [idCheck.identity!.canonical]: versionRange!,
  }));

  const installRes = await cmdInstall({ update: false, verifyLock: false }, ctx, io);
  if (installRes.exitCode !== 0) {
    // Roll back manifest on failed install so workspace stays clean!
    fs.writeFileSync(loaded.config.manifestPath, backupRaw, 'utf-8');
    return installRes;
  }
  io.stdout(`Added ${idCheck.identity.canonical} (${versionRange}) to project.loom.`);
  return { exitCode: 0 };
}

export async function cmdRemove(
  pkgName: string,
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const clean = pkgName.trim();
  if (!clean) {
    io.stderr('Usage: loom remove <package>');
    return { exitCode: 1 };
  }
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  if (!loaded.config?.manifestPath) {
    io.stderr('No project.loom found.');
    return { exitCode: 1 };
  }
  if (!(clean in loaded.config.dependencies)) {
    io.stderr(`Package "${clean}" is not listed in project.loom dependencies.`);
    return { exitCode: 1 };
  }

  updateProjectManifestDependencies(loaded.config.manifestPath, (deps) => {
    delete deps[clean];
    return deps;
  });

  const reloaded = loadProject(rootDir);
  if (reloaded.config && Object.keys(reloaded.config.dependencies).length === 0) {
    const lockPath = path.join(rootDir, 'project.lock');
    if (fs.existsSync(lockPath)) {
      fs.writeFileSync(lockPath, serializeLockfile({ schema: 'loom.lock.v1', packages: [] }), 'utf-8');
    }
    io.stdout(`Removed ${clean} from project.loom.`);
    return { exitCode: 0 };
  }

  const installRes = await cmdInstall({ update: false, verifyLock: false }, ctx, io);
  if (installRes.exitCode === 0) {
    io.stdout(`Removed ${clean} from project.loom.`);
  }
  return installRes;
}

export async function cmdList(ctx: RegistryCliContext, io: CliIo): Promise<CliCommandResult> {
  const rootDir = discoverProjectRoot(io.cwd);
  const lockPath = path.join(rootDir, 'project.lock');
  if (!fs.existsSync(lockPath)) {
    io.stdout('No dependencies installed (project.lock not found).');
    return { exitCode: 0 };
  }
  const lock = parseLockfile(fs.readFileSync(lockPath, 'utf-8'));
  if (!lock) {
    io.stderr('Invalid project.lock file.');
    return { exitCode: 1 };
  }
  if (ctx.json) {
    io.stdout(JSON.stringify(lock, null, 2));
    return { exitCode: 0 };
  }
  if (lock.packages.length === 0) {
    io.stdout('No installed packages.');
    return { exitCode: 0 };
  }
  for (const pkg of lock.packages) {
    const sigBadge = pkg.verified ? 'verified' : 'unverified';
    const pub = pkg.publisher ? ` @${pkg.publisher}` : '';
    io.stdout(`${pkg.name}@${pkg.version}${pub} [${sigBadge}] (${pkg.integrity.slice(0, 19)}...)`);
  }
  return { exitCode: 0 };
}

export async function cmdOutdated(ctx: RegistryCliContext, io: CliIo): Promise<CliCommandResult> {
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  const lockPath = path.join(rootDir, 'project.lock');
  const lock = fs.existsSync(lockPath) ? parseLockfile(fs.readFileSync(lockPath, 'utf-8')) : null;
  if (!loaded.config || !lock) {
    io.stdout('No locked dependencies to check.');
    return { exitCode: 0 };
  }

  const provider = getProvider(ctx);
  const outdated: Array<{ name: string; current: string; wanted: string; latest: string }> = [];

  for (const entry of lock.packages) {
    if (!entry.registry) continue;
    const detail = await provider.getPackage(entry.name);
    if (!detail) continue;
    const nonYanked = detail.versions.filter((v) => !v.yanked).map((v) => v.version);
    const spec = loaded.config.dependencies[entry.name] ?? '*';
    const wanted = maxSatisfyingSemver(nonYanked, spec) ?? entry.version;
    const latest = detail.latestVersion;
    if (compareSemver(entry.version, latest) < 0 || compareSemver(entry.version, wanted) < 0) {
      outdated.push({ name: entry.name, current: entry.version, wanted, latest });
    }
  }

  if (ctx.json) {
    io.stdout(JSON.stringify({ outdated }, null, 2));
    return { exitCode: 0 };
  }
  if (outdated.length === 0) {
    io.stdout('All dependencies are up to date.');
    return { exitCode: 0 };
  }
  for (const row of outdated) {
    io.stdout(`${row.name}: current ${row.current} -> wanted ${row.wanted} (latest ${row.latest})`);
  }
  return { exitCode: 0 };
}

export async function cmdAudit(ctx: RegistryCliContext, io: CliIo): Promise<CliCommandResult> {
  const rootDir = discoverProjectRoot(io.cwd);
  const lockPath = path.join(rootDir, 'project.lock');
  if (!fs.existsSync(lockPath)) {
    io.stdout('Audit clean: no project.lock found.');
    return { exitCode: 0 };
  }
  const lock = parseLockfile(fs.readFileSync(lockPath, 'utf-8'));
  if (!lock) {
    io.stderr('Audit failed: corrupted project.lock.');
    return { exitCode: 1 };
  }

  const provider = getProvider(ctx);
  const findings: Array<{ severity: string; package: string; message: string }> = [];

  for (const entry of lock.packages) {
    if (!entry.registry) {
      if (!entry.verified) {
        findings.push({
          severity: 'info',
          package: `${entry.name}@${entry.version}`,
          message: 'Local dependency is unsigned (SHA-256 integrity only).',
        });
      }
      continue;
    }

    const detail = await provider.getPackage(entry.name);
    if (!detail) {
      findings.push({
        severity: 'high',
        package: `${entry.name}@${entry.version}`,
        message: 'Package no longer exists in registry.',
      });
      continue;
    }

    if (detail.deprecated) {
      findings.push({
        severity: 'moderate',
        package: `${entry.name}@${entry.version}`,
        message: `Package deprecated: ${detail.deprecationMessage ?? 'no message'}`,
      });
    }

    const ver = detail.versions.find((v) => v.version === entry.version);
    if (ver?.yanked) {
      findings.push({
        severity: 'high',
        package: `${entry.name}@${entry.version}`,
        message: `Installed version was yanked: ${ver.yankedReason ?? 'no reason'}`,
      });
    }

    if (entry.keyFingerprint) {
      const key = detail.publisherKeys.find((k) => k.fingerprint === entry.keyFingerprint);
      if (!key || key.revokedAt) {
        findings.push({
          severity: 'critical',
          package: `${entry.name}@${entry.version}`,
          message: `Signing key ${entry.keyFingerprint} has been revoked or removed.`,
        });
      }
    }

    for (const adv of detail.advisories) {
      if (satisfiesSemver(entry.version, adv.affectedRange)) {
        findings.push({
          severity: adv.severity,
          package: `${entry.name}@${entry.version}`,
          message: `${adv.id}: ${adv.title}${adv.patchedVersion ? ` (upgrade to ${adv.patchedVersion})` : ''}`,
        });
      }
    }
  }

  const hasCriticalOrHigh = findings.some((f) => f.severity === 'critical' || f.severity === 'high');
  if (ctx.json) {
    io.stdout(JSON.stringify({ ok: !hasCriticalOrHigh, findings }, null, 2));
    return { exitCode: hasCriticalOrHigh ? 1 : 0 };
  }

  if (findings.length === 0) {
    io.stdout('Audit passed: 0 security findings across installed dependencies.');
    return { exitCode: 0 };
  }
  for (const f of findings) {
    io.stdout(`[${f.severity.toUpperCase()}] ${f.package}: ${f.message}`);
  }
  return { exitCode: hasCriticalOrHigh ? 1 : 0 };
}

export async function cmdPublish(
  opts: { license?: string; keyFingerprint?: string },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const cred = getCredential(url, ctx.loomHome);
  if (!cred) {
    io.stderr(`Authentication required to publish. Run \`loom login\` first.`);
    return { exitCode: 1 };
  }

  // 1. Locate & validate project manifest
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  if (!loaded.config || !loaded.config.hasProjectManifest || loaded.diagnostics.some((d) => d.severity === 'error')) {
    io.stderr('Publish requires a valid `project.loom` manifest.');
    return { exitCode: 1 };
  }
  const proj = loaded.config;

  const idCheck = validatePackageName(proj.name);
  if (!idCheck.ok || !idCheck.identity) {
    io.stderr(`Invalid package name "${proj.name}": ${idCheck.error}`);
    return { exitCode: 1 };
  }
  if (!isValidSemver(proj.version)) {
    io.stderr(`Invalid SemVer version "${proj.version}" in project.loom.`);
    return { exitCode: 1 };
  }

  // Reject local `path:` dependencies when publishing to a remote registry
  for (const [dep, spec] of Object.entries(proj.dependencies)) {
    if (spec.startsWith('path:') || spec.startsWith('./') || spec.startsWith('../')) {
      io.stderr(`Cannot publish package with local path dependency "${dep}: ${spec}". Replace with a published SemVer range.`);
      return { exitCode: 1 };
    }
  }

  // 2. Run compiler typecheck
  const checkRes = await cmdCheck(rootDir, { registryDir: ctx.registryDir }, io);
  if (checkRes.exitCode !== 0) {
    io.stderr('Publish aborted: type checking failed.');
    return { exitCode: 1 };
  }

  // 3. Run test suite if tests exist
  const testRes = await cmdTest([], { registryDir: ctx.registryDir }, { ...io, cwd: rootDir });
  if (testRes.exitCode !== 0) {
    io.stderr('Publish aborted: package tests failed.');
    return { exitCode: 1 };
  }

  // 4. Load local Ed25519 signing key (never uploaded!)
  const keyPair = loadActiveSigningKey(cred.publisher, opts.keyFingerprint, ctx.loomHome);
  if (!keyPair) {
    io.stderr(
      `No local Ed25519 signing key found for "@${cred.publisher}". Run \`loom publisher keygen\` first.`,
    );
    return { exitCode: 1 };
  }

  // 5. Pack deterministic archive & calculate SHA-256
  let packed;
  try {
    const rawFiles = collectProjectFilesForArchive(rootDir);
    packed = await packDeterministicArchive(idCheck.identity.canonical, proj.version, rawFiles);
  } catch (err) {
    io.stderr(`Archive packing failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }

  // 6. Sign canonical publication statement with local Ed25519 private key
  const signature = await signPackagePublication(
    {
      packageName: idCheck.identity.canonical,
      version: proj.version,
      publisher: cred.publisher,
      integrity: packed.integrity,
      dependencies: proj.dependencies,
    },
    keyPair,
  );

  const metaFields = proj.metaBlock?.fields ?? {};
  const license =
    opts.license ||
    (typeof metaFields.license === 'string' ? metaFields.license : 'MIT');
  const repositoryUrl =
    typeof metaFields.repository === 'string' ? metaFields.repository : undefined;
  const documentationUrl =
    typeof metaFields.documentation === 'string' ? metaFields.documentation : undefined;
  const loomVersionRange =
    typeof metaFields.loom === 'string' ? metaFields.loom : '^0.1.0';
  const readmePath = path.join(rootDir, 'README.md');
  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf-8') : undefined;

  // 7. Upload to registry & verify publication
  const provider = getProvider(ctx);
  try {
    const published = await provider.publishVersion(
      {
        name: idCheck.identity.canonical,
        version: proj.version,
        description: proj.description,
        entry: proj.entry,
        target: proj.target,
        license,
        loomVersionRange,
        repositoryUrl,
        documentationUrl,
        readme,
        dependencies: proj.dependencies,
        integrity: packed.integrity,
        archiveBase64: encodeBase64(packed.bytes),
        signature,
      },
      cred.token,
    );

    const verified = await provider.getVersion(published.packageName, published.version);
    if (!verified || verified.integrity !== packed.integrity) {
      io.stderr('Publication verification failed: registry metadata mismatch.');
      return { exitCode: 1 };
    }

    io.stdout(
      `Published ${published.packageName}@${published.version} (${packed.integrity}, signed by ${keyPair.fingerprint}).`,
    );
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Publish failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdUnpublish(
  specArg: string,
  opts: { reason?: string },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const cred = getCredential(url, ctx.loomHome);
  if (!cred) {
    io.stderr('Authentication required. Run `loom login` first.');
    return { exitCode: 1 };
  }
  const { name, range: version } = parsePackageSpec(specArg);
  if (!name || !version) {
    io.stderr('Usage: loom unpublish <package>@<version> [--reason "..."]');
    return { exitCode: 1 };
  }
  try {
    const yanked = await getProvider(ctx).yankVersion(
      name,
      version,
      opts.reason || 'Yanked via CLI',
      cred.token,
    );
    io.stdout(`Yanked ${yanked.packageName}@${yanked.version} (historical metadata preserved).`);
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Yank failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdDeprecate(
  pkgName: string,
  opts: { message?: string },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const cred = getCredential(url, ctx.loomHome);
  if (!cred) {
    io.stderr('Authentication required. Run `loom login` first.');
    return { exitCode: 1 };
  }
  if (!pkgName.trim()) {
    io.stderr('Usage: loom deprecate <package> [--message "..."]');
    return { exitCode: 1 };
  }
  try {
    const summary = await getProvider(ctx).deprecatePackage(
      pkgName.trim(),
      opts.message || 'Deprecated by publisher',
      cred.token,
    );
    io.stdout(`Deprecated ${summary.name}: ${summary.deprecationMessage}`);
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Deprecate failed: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdPublisher(
  subCmd: string,
  args: string[],
  opts: { name?: string; secret?: string; label?: string; reason?: string; bio?: string },
  ctx: RegistryCliContext,
  io: CliIo,
): Promise<CliCommandResult> {
  const url = resolveRegistryUrl(ctx);
  const provider = getProvider(ctx);

  if (subCmd === 'create') {
    const handle = args[0]?.trim() ?? '';
    const check = validatePublisherHandle(handle);
    if (!check.ok) {
      io.stderr(check.error);
      return { exitCode: 1 };
    }
    const cred = getCredential(url, ctx.loomHome);
    try {
      const profile = await provider.createPublisher(
        {
          handle: check.handle,
          displayName: opts.name?.trim() || check.handle,
          ...(opts.secret ? { secret: opts.secret } : {}),
          bio: opts.bio,
        },
        cred?.token ?? '',
      );
      io.stdout(`Created publisher @${profile.handle} (${profile.displayName}).`);
      return { exitCode: 0 };
    } catch (err) {
      io.stderr(`Publisher creation failed: ${err instanceof Error ? err.message : String(err)}`);
      return { exitCode: 1 };
    }
  }

  const cred = getCredential(url, ctx.loomHome);
  if (!cred) {
    io.stderr('Authentication required. Run `loom login` first.');
    return { exitCode: 1 };
  }

  if (subCmd === 'keygen') {
    const pair = await generatePublisherKeyPair(opts.label || 'cli-key');
    const savedPath = saveLocalSigningKey(cred.publisher, pair, ctx.loomHome);
    try {
      await provider.registerPublicKey(
        cred.publisher,
        { publicKeySpkiBase64: pair.publicKeySpkiBase64, label: pair.label },
        cred.token,
      );
      io.stdout(`Generated Ed25519 key ${pair.fingerprint}`);
      io.stdout(`Private key saved locally (0600): ${savedPath}`);
      io.stdout(`Public key registered for @${cred.publisher}.`);
      return { exitCode: 0 };
    } catch (err) {
      io.stderr(`Public key registration failed: ${err instanceof Error ? err.message : String(err)}`);
      return { exitCode: 1 };
    }
  }

  if (subCmd === 'keys') {
    const profile = await provider.getPublisher(cred.publisher);
    const localKeys = listLocalSigningKeys(cred.publisher, ctx.loomHome);
    const localSet = new Set(localKeys.map((k) => k.fingerprint));
    if (!profile || profile.keys.length === 0) {
      io.stdout(`No registered public signing keys for @${cred.publisher}.`);
      return { exitCode: 0 };
    }
    for (const k of profile.keys) {
      const status = k.revokedAt ? `REVOKED (${k.revokedAt})` : 'ACTIVE';
      const localTag = localSet.has(k.fingerprint) ? ' [local private key]' : '';
      io.stdout(`${k.fingerprint}  ${status}  ${k.label ?? ''}${localTag}`);
    }
    return { exitCode: 0 };
  }

  if (subCmd === 'revoke-key') {
    const fp = args[0]?.trim();
    if (!fp) {
      io.stderr('Usage: loom publisher revoke-key <fingerprint> [--reason "..."]');
      return { exitCode: 1 };
    }
    try {
      const revoked = await provider.revokePublicKey(
        cred.publisher,
        fp,
        opts.reason || 'Revoked via CLI',
        cred.token,
      );
      io.stdout(`Revoked signing key ${revoked.fingerprint} at ${revoked.revokedAt}.`);
      return { exitCode: 0 };
    } catch (err) {
      io.stderr(`Key revocation failed: ${err instanceof Error ? err.message : String(err)}`);
      return { exitCode: 1 };
    }
  }

  io.stderr('Usage: loom publisher <create|keygen|keys|revoke-key>');
  return { exitCode: 1 };
}
