import fs from 'node:fs';
import path from 'node:path';
import type { SourceHost } from '../lang-core/module-graph';

export interface PackageResolutionRoot {
  name: string;
  rootDir: string; // absolute path on disk
  entryFile: string; // relative POSIX path inside rootDir, e.g. "src/lib.loom"
}

export function toPosixPath(p: string): string {
  return p.split(path.sep).join('/').replace(/\\/g, '/');
}

function normalizePosix(raw: string): string {
  const parts = raw.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

function isWithinDir(baseDir: string, candidatePath: string): boolean {
  const rel = path.relative(path.resolve(baseDir), path.resolve(candidatePath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Cross-platform filesystem-backed SourceHost for `packages/lang-cli/`.
 * - Maps canonical POSIX virtual module IDs (e.g. `src/main.loom` or `@pkg/<name>/src/lib.loom`)
 *   to validated paths inside the project root or resolved package roots.
 * - Strictly prevents directory traversal (`..`) outside authorized roots.
 */
export class NodeSourceHost implements SourceHost {
  readonly rootDir: string;
  private readonly packages = new Map<string, PackageResolutionRoot>();
  private readonly virtualFiles = new Map<string, string>();

  constructor(rootDir: string, resolvedPackages: PackageResolutionRoot[] = []) {
    this.rootDir = path.resolve(rootDir);
    for (const pkg of resolvedPackages) {
      this.packages.set(pkg.name, {
        ...pkg,
        rootDir: path.resolve(pkg.rootDir),
        entryFile: normalizePosix(pkg.entryFile),
      });
    }
  }

  /** Optional in-memory override (used e.g. when injecting synthetic test runner entries) */
  setVirtualFile(virtualPath: string, content: string): void {
    this.virtualFiles.set(normalizePosix(virtualPath), content);
  }

  private resolveDiskPath(virtualPath: string): string | null {
    const norm = normalizePosix(virtualPath);
    if (norm.startsWith('@pkg/')) {
      const rest = norm.slice('@pkg/'.length);
      let pkgName: string;
      let subPath: string;
      if (rest.startsWith('@')) {
        const parts = rest.split('/');
        if (parts.length < 2) return null;
        pkgName = `${parts[0]}/${parts[1]}`;
        subPath = parts.slice(2).join('/');
      } else {
        const slash = rest.indexOf('/');
        pkgName = slash >= 0 ? rest.slice(0, slash) : rest;
        subPath = slash >= 0 ? rest.slice(slash + 1) : '';
      }
      const pkg = this.packages.get(pkgName);
      if (!pkg) return null;
      const disk = path.resolve(pkg.rootDir, subPath || pkg.entryFile);
      return isWithinDir(pkg.rootDir, disk) ? disk : null;
    }
    const disk = path.resolve(this.rootDir, norm);
    return isWithinDir(this.rootDir, disk) ? disk : null;
  }

  readFile(filePath: string): string | null {
    const norm = normalizePosix(filePath);
    if (this.virtualFiles.has(norm)) return this.virtualFiles.get(norm)!;
    const disk = this.resolveDiskPath(norm);
    if (!disk) return null;
    try {
      if (!fs.statSync(disk).isFile()) return null;
      return fs.readFileSync(disk, 'utf-8');
    } catch {
      return null;
    }
  }

  exists(filePath: string): boolean {
    const norm = normalizePosix(filePath);
    if (this.virtualFiles.has(norm)) return true;
    const disk = this.resolveDiskPath(norm);
    if (!disk) return false;
    try {
      return fs.statSync(disk).isFile();
    } catch {
      return false;
    }
  }

  resolveImport(fromFile: string, specifier: string): string | null {
    const normFrom = normalizePosix(fromFile);

    // 1. Relative imports (`./foo`, `../bar`)
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const slash = normFrom.lastIndexOf('/');
      const baseDir = slash >= 0 ? normFrom.slice(0, slash) : '';
      const joined = normalizePosix(baseDir ? `${baseDir}/${specifier}` : specifier);
      // Preserve package boundary: a module inside `@pkg/<name>/...` or `@pkg/@scope/<name>/...` cannot escape
      if (normFrom.startsWith('@pkg/')) {
        const parts = normFrom.split('/');
        const prefixLen = parts[1]?.startsWith('@') ? 3 : 2;
        const pkgPrefix = parts.slice(0, prefixLen).join('/');
        if (!joined.startsWith(`${pkgPrefix}/`)) return null;
      }
      const candidates = joined.endsWith('.loom')
        ? [joined]
        : [`${joined}.loom`, `${joined}/mod.loom`];
      for (const c of candidates) {
        if (this.exists(c)) return c;
      }
      return null;
    }

    // 2. Package imports (`use mathlib`, `use mathlib/stats`, `use "@madselkie/collections"`, `use "@madselkie/collections/list"`)
    if (!specifier.startsWith('std/') && !specifier.startsWith('toolbox/')) {
      let pkgName: string;
      let subSpec: string;
      if (specifier.startsWith('@')) {
        const parts = specifier.split('/');
        if (parts.length < 2) return null;
        pkgName = `${parts[0]}/${parts[1]}`;
        subSpec = parts.slice(2).join('/');
      } else {
        const slash = specifier.indexOf('/');
        pkgName = slash >= 0 ? specifier.slice(0, slash) : specifier;
        subSpec = slash >= 0 ? specifier.slice(slash + 1) : '';
      }
      const pkg = this.packages.get(pkgName);
      if (!pkg) return null;
      if (!subSpec) {
        const entryVirtual = `@pkg/${pkg.name}/${pkg.entryFile}`;
        return this.exists(entryVirtual) ? entryVirtual : null;
      }
      const cleanSub = normalizePosix(subSpec);
      const candidates = cleanSub.endsWith('.loom')
        ? [`@pkg/${pkg.name}/${cleanSub}`, `@pkg/${pkg.name}/src/${cleanSub}`]
        : [
            `@pkg/${pkg.name}/src/${cleanSub}.loom`,
            `@pkg/${pkg.name}/${cleanSub}.loom`,
            `@pkg/${pkg.name}/src/${cleanSub}/mod.loom`,
          ];
      for (const c of candidates) {
        if (this.exists(c)) return c;
      }
      return null;
    }

    return null;
  }
}
