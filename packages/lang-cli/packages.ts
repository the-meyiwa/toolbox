import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Diagnostic } from '../lang-core/diagnostics';
import { unpackAndVerifyArchive } from '../lang-registry/archive';
import {
  type PackageSignatureRecord,
  type SignatureTrustPolicy,
  verifyPackageSignature,
} from '../lang-registry/crypto';
import { validatePackageName } from '../lang-registry/identity';
import type { RegistryProvider, SecurityAdvisory } from '../lang-registry/provider';
import { isValidRange, isValidSemver, maxSatisfyingSemver, satisfiesSemver } from '../lang-registry/semver';
import { type PackageResolutionRoot, toPosixPath } from './host';
import { loadProject, type LoomProjectConfig } from './project';

export const LOCKFILE_SCHEMA = 'loom.lock.v1' as const;
export const MAX_PACKAGE_BYTES = 2 * 1024 * 1024; // 2 MiB per dependency package
export const MAX_PACKAGE_FILES = 256;
export const MAX_DEPENDENCY_DEPTH = 32;
export const MAX_DEPENDENCY_COUNT = 128;

export interface ResolvedRegistryPackage {
  name: string;
  version: string;
  rootDir: string;
  source: string; // e.g. "registry:local/mathlib@1.0.0"
}

/**
 * Registry-neutral synchronous local package lookup interface (Phase 3 baseline).
 */
export interface PackageRegistry {
  resolve(name: string, versionOrRange: string): ResolvedRegistryPackage | null;
}

/**
 * Local filesystem registry organized as `<registryRoot>/<name>/<version>/project.loom`
 * or `<registryRoot>/@scope/<name>/<version>/project.loom`.
 * Supports both exact SemVer and SemVer ranges (`^1.2.0`, `~1.4.0`, `>=1.0.0 <2.0.0`).
 */
export class LocalFsRegistry implements PackageRegistry {
  constructor(private readonly registryRoot: string) {}

  resolve(name: string, versionOrRange: string): ResolvedRegistryPackage | null {
    const idCheck = validatePackageName(name, { allowReserved: true });
    if (!idCheck.ok || !idCheck.identity) {
      if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(name)) return null;
    }
    const base = path.resolve(this.registryRoot);
    const pkgBaseDir = name.startsWith('@')
      ? path.resolve(base, ...name.split('/'))
      : path.resolve(base, name);
    const baseRel = path.relative(base, pkgBaseDir);
    if (baseRel.startsWith('..') || path.isAbsolute(baseRel)) return null;
    if (!fs.existsSync(pkgBaseDir) || !fs.statSync(pkgBaseDir).isDirectory()) return null;

    let chosenVersion: string | null = null;
    if (isValidSemver(versionOrRange)) {
      const candidate = path.resolve(pkgBaseDir, versionOrRange);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        chosenVersion = versionOrRange;
      }
    } else if (isValidRange(versionOrRange)) {
      const available = fs
        .readdirSync(pkgBaseDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && isValidSemver(d.name))
        .map((d) => d.name);
      chosenVersion = maxSatisfyingSemver(available, versionOrRange);
    }

    if (!chosenVersion) return null;
    const pkgDir = path.resolve(pkgBaseDir, chosenVersion);
    const rel = path.relative(base, pkgDir);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    if (!fs.existsSync(pkgDir) || !fs.statSync(pkgDir).isDirectory()) return null;

    return {
      name,
      version: chosenVersion,
      rootDir: pkgDir,
      source: `registry:local/${name}@${chosenVersion}`,
    };
  }
}

export interface LockfilePackageEntry {
  name: string;
  version: string;
  source: string;
  entry: string;
  integrity: string; // "sha256-<hex>"
  dependencies: Record<string, string>;
  /** Phase 5 optional fields (backwards-compatible with Phase 3 `loom.lock.v1`) */
  registry?: string;
  publisher?: string;
  keyFingerprint?: string;
  signature?: PackageSignatureRecord;
  verified?: boolean;
}

export interface LoomLockfile {
  schema: typeof LOCKFILE_SCHEMA;
  packages: LockfilePackageEntry[];
}

export interface ResolveDependenciesResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  roots: PackageResolutionRoot[];
  lockfile: LoomLockfile;
  advisories?: SecurityAdvisory[];
}

const LEGACY_PKG_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function isValidDependencyName(depName: string): boolean {
  if (validatePackageName(depName, { allowReserved: true }).ok) return true;
  return LEGACY_PKG_NAME_RE.test(depName);
}

/**
 * Computes a deterministic SHA-256 integrity hash over all `.loom` files inside a package directory,
 * enforcing path traversal protection, file-count caps, and total size caps.
 */
export function computePackageDirectoryIntegrity(
  pkgDir: string,
  pkgName: string,
): { ok: true; integrity: string; totalBytes: number } | { ok: false; error: string } {
  const absRoot = path.resolve(pkgDir);
  const files: string[] = [];

  const walk = (cur: string): string | null => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return `Cannot read package directory "${pkgDir}".`;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.name === 'dist' || ent.name === '.git' || ent.name === 'node_modules' || ent.name === '.loom-cache') {
        continue;
      }
      if (ent.isSymbolicLink()) {
        return `Package "${pkgName}" contains disallowed symbolic link "${ent.name}".`;
      }
      const full = path.join(cur, ent.name);
      const rel = path.relative(absRoot, full);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return `Package "${pkgName}" attempted path traversal via "${ent.name}".`;
      }
      if (ent.isDirectory()) {
        const err = walk(full);
        if (err) return err;
      } else if (ent.isFile() && ent.name.endsWith('.loom')) {
        files.push(full);
        if (files.length > MAX_PACKAGE_FILES) {
          return `Package "${pkgName}" exceeds maximum allowed file count (${MAX_PACKAGE_FILES}).`;
        }
      }
    }
    return null;
  };

  const walkErr = walk(absRoot);
  if (walkErr) return { ok: false, error: walkErr };

  files.sort((a, b) => toPosixPath(path.relative(absRoot, a)).localeCompare(toPosixPath(path.relative(absRoot, b))));

  const hasher = crypto.createHash('sha256');
  let totalBytes = 0;

  for (const absFile of files) {
    const relPosix = toPosixPath(path.relative(absRoot, absFile));
    const buf = fs.readFileSync(absFile);
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_PACKAGE_BYTES) {
      return {
        ok: false,
        error: `Package "${pkgName}" exceeds maximum size limit (${MAX_PACKAGE_BYTES} bytes).`,
      };
    }
    hasher.update(`${relPosix}\0`);
    hasher.update(buf);
    hasher.update('\0');
  }

  return { ok: true, integrity: `sha256-${hasher.digest('hex')}`, totalBytes };
}

export function serializeLockfile(lock: LoomLockfile): string {
  const sorted: LoomLockfile = {
    schema: LOCKFILE_SCHEMA,
    packages: [...lock.packages]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({
        name: p.name,
        version: p.version,
        source: p.source,
        entry: p.entry,
        integrity: p.integrity,
        ...(p.registry ? { registry: p.registry } : {}),
        ...(p.publisher ? { publisher: p.publisher } : {}),
        ...(p.keyFingerprint ? { keyFingerprint: p.keyFingerprint } : {}),
        ...(p.signature ? { signature: p.signature } : {}),
        ...(p.verified !== undefined ? { verified: p.verified } : {}),
        dependencies: Object.fromEntries(
          Object.entries(p.dependencies).sort(([a], [b]) => a.localeCompare(b)),
        ),
      })),
  };
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

export function parseLockfile(raw: string): LoomLockfile | null {
  try {
    const parsed = JSON.parse(raw) as LoomLockfile;
    if (parsed && parsed.schema === LOCKFILE_SCHEMA && Array.isArray(parsed.packages)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export interface ResolveOptions {
  registry?: PackageRegistry;
  /** If true, verify every resolved package against existing `project.lock` hashes (E604 on mismatch) */
  verifyLockfile?: boolean;
  /** If true, write updated deterministic `project.lock` when dependencies exist */
  writeLockfile?: boolean;
}

export interface AsyncResolveOptions extends ResolveOptions {
  remoteRegistry?: RegistryProvider;
  /** Directory where verified remote packages are extracted (defaults to `<project.rootDir>/.loom-cache`) */
  cacheDir?: string;
  /** Trust policy for Ed25519 signature checks (defaults to `'strict'` for remote packages) */
  trustPolicy?: SignatureTrustPolicy;
  /** When true, ignore pinned lockfile versions and re-resolve highest satisfying versions */
  update?: boolean;
}

/**
 * Synchronous local/filesystem dependency resolver (Phase 3 compatible, offline-safe).
 */
export function resolveProjectDependencies(
  project: LoomProjectConfig,
  options: ResolveOptions = {},
): ResolveDependenciesResult {
  const diagnostics: Diagnostic[] = [];
  const resolvedMap = new Map<string, { root: PackageResolutionRoot; lock: LockfilePackageEntry }>();
  const visitingStack: string[] = [];
  const manifestSpan = project.metaBlock?.span ?? {
    file: project.hasProjectManifest ? 'project.loom' : project.entry,
    start: 0,
    end: 0,
    line: 1,
    col: 1,
  };

  const lockPath = path.join(project.rootDir, 'project.lock');
  let existingLock: Map<string, LockfilePackageEntry> | null = null;
  if (fs.existsSync(lockPath)) {
    const parsedLock = parseLockfile(fs.readFileSync(lockPath, 'utf-8'));
    if (!parsedLock && options.verifyLockfile) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: 'Corrupted or invalid project.lock file.',
        span: { file: 'project.lock', start: 0, end: 0, line: 1, col: 1 },
      });
    } else if (parsedLock) {
      existingLock = new Map(parsedLock.packages.map((p) => [p.name, p]));
    }
  }

  const resolveOne = (depName: string, spec: string, requesterDir: string, depth: number): void => {
    if (depth > MAX_DEPENDENCY_DEPTH) {
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Dependency depth limit (${MAX_DEPENDENCY_DEPTH}) exceeded while resolving "${depName}".`,
        span: manifestSpan,
      });
      return;
    }
    if (resolvedMap.size >= MAX_DEPENDENCY_COUNT) {
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Maximum dependency count (${MAX_DEPENDENCY_COUNT}) exceeded.`,
        span: manifestSpan,
      });
      return;
    }

    if (!isValidDependencyName(depName)) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Invalid dependency package name "${depName}".`,
        span: manifestSpan,
      });
      return;
    }

    if (visitingStack.includes(depName)) {
      const cycleStart = visitingStack.indexOf(depName);
      const trace = [...visitingStack.slice(cycleStart), depName].join(' -> ');
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Circular package dependency detected: ${trace}.`,
        span: manifestSpan,
      });
      return;
    }

    const already = resolvedMap.get(depName);
    if (already) {
      if (!spec.startsWith('path:') && !spec.startsWith('./') && !spec.startsWith('../')) {
        if (!satisfiesSemver(already.lock.version, spec.trim())) {
          diagnostics.push({
            code: 'E605',
            severity: 'error',
            message: `Version conflict for "${depName}": resolved ${already.lock.version} does not satisfy "${spec}".`,
            span: manifestSpan,
          });
        }
      }
      return;
    }

    let pkgDir = '';
    let sourceLabel = '';
    let expectedVersion = '';

    if (spec.startsWith('path:') || spec.startsWith('./') || spec.startsWith('../')) {
      const relSpec = spec.startsWith('path:') ? spec.slice('path:'.length).trim() : spec.trim();
      pkgDir = path.resolve(requesterDir, relSpec);
      sourceLabel = `path:${toPosixPath(path.relative(project.rootDir, pkgDir))}`;
    } else if (options.registry) {
      const found = options.registry.resolve(depName, spec.trim());
      if (!found) {
        diagnostics.push({
          code: 'E601',
          severity: 'error',
          message: `Package "${depName}@${spec}" could not be found in the configured registry.`,
          span: manifestSpan,
        });
        return;
      }
      pkgDir = found.rootDir;
      sourceLabel = found.source;
      expectedVersion = found.version;
    } else {
      // Check if previously cached from a remote `loom install`
      const locked = existingLock?.get(depName);
      const cacheCandidate = locked
        ? path.join(project.rootDir, '.loom-cache', `${depName.replace('/', '__')}@${locked.version}`)
        : '';
      if (locked && cacheCandidate && fs.existsSync(cacheCandidate)) {
        pkgDir = cacheCandidate;
        sourceLabel = locked.source;
        expectedVersion = locked.version;
      } else {
        diagnostics.push({
          code: 'E601',
          severity: 'error',
          message: `Cannot resolve registry dependency "${depName}: ${spec}" without a configured package registry.`,
          span: manifestSpan,
          hint: 'Run `loom install`, use a local path dependency (`path:../my-lib`), or pass `--registry <dir>`.',
        });
        return;
      }
    }

    if (!fs.existsSync(pkgDir) || !fs.statSync(pkgDir).isDirectory()) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Dependency "${depName}" directory "${pkgDir}" does not exist.`,
        span: manifestSpan,
      });
      return;
    }

    const loaded = loadProject(pkgDir);
    if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
      diagnostics.push({
        code: 'E603',
        severity: 'error',
        message: `Invalid metadata in dependency package "${depName}" (${pkgDir}).`,
        span: manifestSpan,
      });
      return;
    }

    const entryDisk = path.resolve(pkgDir, loaded.config.entry);
    const entryRel = path.relative(pkgDir, entryDisk);
    if (entryRel.startsWith('..') || path.isAbsolute(entryRel) || !fs.existsSync(entryDisk)) {
      diagnostics.push({
        code: 'E603',
        severity: 'error',
        message: `Dependency "${depName}" entry file "${loaded.config.entry}" is missing or escapes package directory.`,
        span: manifestSpan,
      });
      return;
    }

    const integrityRes = computePackageDirectoryIntegrity(pkgDir, depName);
    if (!integrityRes.ok) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: integrityRes.error,
        span: manifestSpan,
      });
      return;
    }

    const lockedEntry = existingLock?.get(depName);
    if (options.verifyLockfile && lockedEntry && !lockedEntry.registry) {
      if (lockedEntry.integrity !== integrityRes.integrity) {
        diagnostics.push({
          code: 'E604',
          severity: 'error',
          message: `Integrity mismatch for dependency "${depName}": expected ${lockedEntry.integrity}, computed ${integrityRes.integrity}.`,
          span: { file: 'project.lock', start: 0, end: 0, line: 1, col: 1 },
          hint: 'Package contents changed since project.lock was generated. Audit the package or regenerate project.lock.',
        });
        return;
      }
    }

    visitingStack.push(depName);
    const depNames = Object.keys(loaded.config.dependencies).sort((a, b) => a.localeCompare(b));
    for (const subName of depNames) {
      resolveOne(subName, loaded.config.dependencies[subName]!, pkgDir, depth + 1);
    }
    visitingStack.pop();

    resolvedMap.set(depName, {
      root: {
        name: depName,
        rootDir: pkgDir,
        entryFile: loaded.config.entry,
      },
      lock: {
        name: depName,
        version: expectedVersion || loaded.config.version,
        source: sourceLabel,
        entry: loaded.config.entry,
        integrity: lockedEntry?.registry ? lockedEntry.integrity : integrityRes.integrity,
        ...(lockedEntry?.registry ? { registry: lockedEntry.registry } : {}),
        ...(lockedEntry?.publisher ? { publisher: lockedEntry.publisher } : {}),
        ...(lockedEntry?.keyFingerprint ? { keyFingerprint: lockedEntry.keyFingerprint } : {}),
        ...(lockedEntry?.signature ? { signature: lockedEntry.signature } : {}),
        ...(lockedEntry?.verified !== undefined ? { verified: lockedEntry.verified } : {}),
        dependencies: loaded.config.dependencies,
      },
    });
  };

  const topDeps = Object.keys(project.dependencies).sort((a, b) => a.localeCompare(b));
  for (const depName of topDeps) {
    resolveOne(depName, project.dependencies[depName]!, project.rootDir, 0);
  }

  const lockfile: LoomLockfile = {
    schema: LOCKFILE_SCHEMA,
    packages: [...resolvedMap.values()]
      .map((v) => v.lock)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };

  const ok = diagnostics.every((d) => d.severity !== 'error');
  if (ok && options.writeLockfile && lockfile.packages.length > 0 && project.hasProjectManifest) {
    fs.writeFileSync(lockPath, serializeLockfile(lockfile), 'utf-8');
  }

  return {
    ok,
    diagnostics,
    roots: [...resolvedMap.values()]
      .map((v) => v.root)
      .sort((a, b) => a.name.localeCompare(b.name)),
    lockfile,
  };
}

/**
 * Asynchronous dependency resolver supporting BOTH local `path:` / `LocalFsRegistry`
 * AND remote HTTPS registries (`RegistryProvider`) with:
 * - Full SemVer range resolution & conflict detection
 * - Deterministic archive unpacking & SHA-256 verification
 * - Ed25519 publisher signature & key revocation verification
 * - Yanked version, deprecation, and security advisory checks
 * - Safe local extraction into `<project.rootDir>/.loom-cache/` (zero install scripts, zero traversal)
 */
export async function resolveProjectDependenciesAsync(
  project: LoomProjectConfig,
  options: AsyncResolveOptions = {},
): Promise<ResolveDependenciesResult> {
  const diagnostics: Diagnostic[] = [];
  const collectedAdvisories: SecurityAdvisory[] = [];
  const resolvedMap = new Map<string, { root: PackageResolutionRoot; lock: LockfilePackageEntry }>();
  const visitingStack: string[] = [];
  const cacheBase = path.resolve(options.cacheDir ?? path.join(project.rootDir, '.loom-cache'));
  const trustPolicy: SignatureTrustPolicy = options.trustPolicy ?? 'strict';

  const manifestSpan = project.metaBlock?.span ?? {
    file: project.hasProjectManifest ? 'project.loom' : project.entry,
    start: 0,
    end: 0,
    line: 1,
    col: 1,
  };

  const lockPath = path.join(project.rootDir, 'project.lock');
  let existingLock: Map<string, LockfilePackageEntry> | null = null;
  if (fs.existsSync(lockPath)) {
    const parsedLock = parseLockfile(fs.readFileSync(lockPath, 'utf-8'));
    if (!parsedLock && options.verifyLockfile) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: 'Corrupted or invalid project.lock file.',
        span: { file: 'project.lock', start: 0, end: 0, line: 1, col: 1 },
      });
    } else if (parsedLock) {
      existingLock = new Map(parsedLock.packages.map((p) => [p.name, p]));
    }
  }

  const resolveOne = async (
    depName: string,
    spec: string,
    requesterDir: string,
    depth: number,
  ): Promise<void> => {
    if (depth > MAX_DEPENDENCY_DEPTH) {
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Maximum dependency depth (${MAX_DEPENDENCY_DEPTH}) exceeded at "${depName}".`,
        span: manifestSpan,
      });
      return;
    }
    if (resolvedMap.size >= MAX_DEPENDENCY_COUNT) {
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Maximum dependency count (${MAX_DEPENDENCY_COUNT}) exceeded.`,
        span: manifestSpan,
      });
      return;
    }

    if (!isValidDependencyName(depName)) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Invalid dependency package name "${depName}".`,
        span: manifestSpan,
      });
      return;
    }

    if (visitingStack.includes(depName)) {
      const cycleStart = visitingStack.indexOf(depName);
      const trace = [...visitingStack.slice(cycleStart), depName].join(' -> ');
      diagnostics.push({
        code: 'E602',
        severity: 'error',
        message: `Circular package dependency detected: ${trace}.`,
        span: manifestSpan,
      });
      return;
    }

    const already = resolvedMap.get(depName);
    if (already) {
      if (!spec.startsWith('path:') && !spec.startsWith('./') && !spec.startsWith('../')) {
        if (!satisfiesSemver(already.lock.version, spec.trim())) {
          diagnostics.push({
            code: 'E605',
            severity: 'error',
            message: `Dependency version conflict for "${depName}": resolved ${already.lock.version} does not satisfy "${spec}".`,
            span: manifestSpan,
          });
        }
      }
      return;
    }

    // 1. Local path dependency (always works offline)
    if (spec.startsWith('path:') || spec.startsWith('./') || spec.startsWith('../')) {
      const relSpec = spec.startsWith('path:') ? spec.slice('path:'.length).trim() : spec.trim();
      const pkgDir = path.resolve(requesterDir, relSpec);
      if (!fs.existsSync(pkgDir) || !fs.statSync(pkgDir).isDirectory()) {
        diagnostics.push({
          code: 'E601',
          severity: 'error',
          message: `Local dependency "${depName}" directory "${pkgDir}" does not exist.`,
          span: manifestSpan,
        });
        return;
      }
      const loaded = loadProject(pkgDir);
      if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
        diagnostics.push({
          code: 'E603',
          severity: 'error',
          message: `Invalid metadata in local dependency "${depName}".`,
          span: manifestSpan,
        });
        return;
      }
      const integrityRes = computePackageDirectoryIntegrity(pkgDir, depName);
      if (!integrityRes.ok) {
        diagnostics.push({ code: 'E604', severity: 'error', message: integrityRes.error, span: manifestSpan });
        return;
      }
      if (options.verifyLockfile && existingLock) {
        const locked = existingLock.get(depName);
        if (locked && locked.integrity !== integrityRes.integrity) {
          diagnostics.push({
            code: 'E604',
            severity: 'error',
            message: `Integrity mismatch for "${depName}": expected ${locked.integrity}, computed ${integrityRes.integrity}.`,
            span: { file: 'project.lock', start: 0, end: 0, line: 1, col: 1 },
          });
          return;
        }
      }

      visitingStack.push(depName);
      for (const subName of Object.keys(loaded.config.dependencies).sort()) {
        await resolveOne(subName, loaded.config.dependencies[subName]!, pkgDir, depth + 1);
      }
      visitingStack.pop();

      resolvedMap.set(depName, {
        root: { name: depName, rootDir: pkgDir, entryFile: loaded.config.entry },
        lock: {
          name: depName,
          version: loaded.config.version,
          source: `path:${toPosixPath(path.relative(project.rootDir, pkgDir))}`,
          entry: loaded.config.entry,
          integrity: integrityRes.integrity,
          verified: false,
          dependencies: loaded.config.dependencies,
        },
      });
      return;
    }

    // 2. LocalFsRegistry (if provided and matches)
    if (options.registry) {
      const found = options.registry.resolve(depName, spec.trim());
      if (found) {
        const loaded = loadProject(found.rootDir);
        if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
          diagnostics.push({
            code: 'E603',
            severity: 'error',
            message: `Invalid metadata in local registry package "${depName}@${found.version}".`,
            span: manifestSpan,
          });
          return;
        }
        const integrityRes = computePackageDirectoryIntegrity(found.rootDir, depName);
        if (!integrityRes.ok) {
          diagnostics.push({ code: 'E604', severity: 'error', message: integrityRes.error, span: manifestSpan });
          return;
        }
        visitingStack.push(depName);
        for (const subName of Object.keys(loaded.config.dependencies).sort()) {
          await resolveOne(subName, loaded.config.dependencies[subName]!, found.rootDir, depth + 1);
        }
        visitingStack.pop();
        resolvedMap.set(depName, {
          root: { name: depName, rootDir: found.rootDir, entryFile: loaded.config.entry },
          lock: {
            name: depName,
            version: found.version,
            source: found.source,
            entry: loaded.config.entry,
            integrity: integrityRes.integrity,
            verified: false,
            dependencies: loaded.config.dependencies,
          },
        });
        return;
      }
    }

    // 3. Remote HTTPS RegistryProvider
    if (!options.remoteRegistry) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Cannot resolve remote dependency "${depName}: ${spec}" without a configured registry.`,
        span: manifestSpan,
      });
      return;
    }

    let detail;
    try {
      detail = await options.remoteRegistry.getPackage(depName);
    } catch (err) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Registry unavailable while resolving "${depName}": ${err instanceof Error ? err.message : String(err)}`,
        span: manifestSpan,
      });
      return;
    }

    if (!detail) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Package "${depName}" was not found in registry "${options.remoteRegistry.baseUrl}".`,
        span: manifestSpan,
      });
      return;
    }

    if (detail.deprecated) {
      diagnostics.push({
        code: 'W601',
        severity: 'warning',
        message: `Package "${depName}" is deprecated: ${detail.deprecationMessage || 'No replacement specified.'}`,
        span: manifestSpan,
      });
    }

    // Prefer pinned lockfile version if not updating and still satisfies spec
    const locked = !options.update ? existingLock?.get(depName) : undefined;
    let chosenVersion: string | null = null;
    if (locked && satisfiesSemver(locked.version, spec.trim())) {
      const lockedVerRec = detail.versions.find((v) => v.version === locked.version);
      if (lockedVerRec) {
        chosenVersion = lockedVerRec.version;
      }
    }

    if (!chosenVersion) {
      const nonYanked = detail.versions.filter((v) => !v.yanked).map((v) => v.version);
      chosenVersion = maxSatisfyingSemver(nonYanked, spec.trim());
    }

    if (!chosenVersion) {
      const yankedMatch = maxSatisfyingSemver(
        detail.versions.filter((v) => v.yanked).map((v) => v.version),
        spec.trim(),
      );
      if (yankedMatch) {
        diagnostics.push({
          code: 'E607',
          severity: 'error',
          message: `All matching versions of "${depName}" (${spec}) have been yanked (latest yanked: ${yankedMatch}).`,
          span: manifestSpan,
        });
      } else {
        diagnostics.push({
          code: 'E601',
          severity: 'error',
          message: `No version of "${depName}" satisfies range "${spec}".`,
          span: manifestSpan,
        });
      }
      return;
    }

    const verRec = detail.versions.find((v) => v.version === chosenVersion)!;
    if (verRec.yanked) {
      diagnostics.push({
        code: 'W603',
        severity: 'warning',
        message: `Pinned version ${depName}@${verRec.version} has been yanked: ${verRec.yankedReason || 'No reason given.'}`,
        span: manifestSpan,
      });
    }

    // Check security advisories affecting this resolved version
    for (const adv of detail.advisories) {
      if (satisfiesSemver(verRec.version, adv.affectedRange)) {
        collectedAdvisories.push(adv);
        diagnostics.push({
          code: 'W602',
          severity: 'warning',
          message: `Security advisory ${adv.id} (${adv.severity}) affects ${depName}@${verRec.version}: ${adv.title}${adv.patchedVersion ? ` (patched in ${adv.patchedVersion})` : ''}.`,
          span: manifestSpan,
        });
      }
    }

    // Check lockfile integrity pin before extraction
    if (options.verifyLockfile && locked && locked.integrity !== verRec.integrity) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: `Lockfile integrity mismatch for "${depName}@${verRec.version}": lockfile expects ${locked.integrity}, registry reported ${verRec.integrity}.`,
        span: { file: 'project.lock', start: 0, end: 0, line: 1, col: 1 },
      });
      return;
    }

    // Download archive bytes & verify SHA-256 integrity + archive safety
    let downloaded: { bytes: Uint8Array; integrity: string };
    try {
      downloaded = await options.remoteRegistry.downloadArchive(depName, verRec.version);
    } catch (err) {
      diagnostics.push({
        code: 'E601',
        severity: 'error',
        message: `Failed to download "${depName}@${verRec.version}": ${err instanceof Error ? err.message : String(err)}`,
        span: manifestSpan,
      });
      return;
    }

    const expectedIntegrity = options.verifyLockfile && locked ? locked.integrity : verRec.integrity;
    const unpacked = await unpackAndVerifyArchive(downloaded.bytes, expectedIntegrity);
    if (!unpacked.ok) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: `Archive validation failed for "${depName}@${verRec.version}": ${unpacked.error}`,
        span: manifestSpan,
      });
      return;
    }

    // Verify Ed25519 publisher signature & key revocation
    const sigCheck = await verifyPackageSignature({
      packageName: depName,
      version: verRec.version,
      expectedPublisher: detail.publisher,
      integrity: unpacked.integrity,
      dependencies: verRec.dependencies,
      signature: verRec.signature,
      publisherKeys: detail.publisherKeys,
      trustPolicy,
    });
    if (!sigCheck.ok) {
      diagnostics.push({
        code: 'E606',
        severity: 'error',
        message: sigCheck.error ?? `Ed25519 signature verification failed for "${depName}@${verRec.version}".`,
        span: manifestSpan,
      });
      return;
    }

    // Safely extract verified archive into isolated `.loom-cache/<safe-name>@<version>`
    const safeDirName = `${depName.replace('/', '__')}@${verRec.version}`;
    const destDir = path.resolve(cacheBase, safeDirName);
    const cacheRel = path.relative(cacheBase, destDir);
    if (cacheRel.startsWith('..') || path.isAbsolute(cacheRel)) {
      diagnostics.push({
        code: 'E604',
        severity: 'error',
        message: `Refused unsafe cache path for "${depName}@${verRec.version}".`,
        span: manifestSpan,
      });
      return;
    }

    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
    for (const [relFile, rawBytes] of Object.entries(unpacked.files)) {
      const target = path.resolve(destDir, relFile);
      const rel = path.relative(destDir, target);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        diagnostics.push({
          code: 'E604',
          severity: 'error',
          message: `Path traversal rejected while extracting "${relFile}".`,
          span: manifestSpan,
        });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, rawBytes);
    }

    visitingStack.push(depName);
    for (const subName of Object.keys(verRec.dependencies).sort()) {
      await resolveOne(subName, verRec.dependencies[subName]!, destDir, depth + 1);
    }
    visitingStack.pop();

    resolvedMap.set(depName, {
      root: {
        name: depName,
        rootDir: destDir,
        entryFile: verRec.entry,
      },
      lock: {
        name: depName,
        version: verRec.version,
        source: `registry:${options.remoteRegistry.baseUrl}/${depName}@${verRec.version}`,
        registry: options.remoteRegistry.baseUrl,
        entry: verRec.entry,
        integrity: unpacked.integrity,
        publisher: verRec.publisher,
        keyFingerprint: verRec.signature.keyFingerprint,
        signature: verRec.signature,
        verified: sigCheck.verified,
        dependencies: verRec.dependencies,
      },
    });
  };

  for (const depName of Object.keys(project.dependencies).sort()) {
    await resolveOne(depName, project.dependencies[depName]!, project.rootDir, 0);
  }

  const lockfile: LoomLockfile = {
    schema: LOCKFILE_SCHEMA,
    packages: [...resolvedMap.values()]
      .map((v) => v.lock)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };

  const ok = diagnostics.every((d) => d.severity !== 'error');
  if (ok && options.writeLockfile && project.hasProjectManifest) {
    fs.writeFileSync(lockPath, serializeLockfile(lockfile), 'utf-8');
  }

  return {
    ok,
    diagnostics,
    roots: [...resolvedMap.values()]
      .map((v) => v.root)
      .sort((a, b) => a.name.localeCompare(b.name)),
    lockfile,
    advisories: collectedAdvisories,
  };
}
