import fs from 'node:fs';
import path from 'node:path';
import type { MetaBlockDecl } from '../lang-core/ast';
import type { Diagnostic } from '../lang-core/diagnostics';
import { parse } from '../lang-core/parser';

export type LoomTarget = 'toolbox' | 'script' | 'library';

export interface LoomProjectConfig {
  rootDir: string;
  manifestPath?: string; // absolute path to project.loom if present
  id: string;
  name: string;
  version: string;
  description: string;
  target: LoomTarget;
  entry: string; // POSIX relative path e.g. "src/main.loom" or "hello.loom"
  outDir: string;
  dependencies: Record<string, string>;
  assets: string[];
  hasProjectManifest: boolean;
  metaBlock?: MetaBlockDecl;
}

export interface LoadProjectResult {
  config?: LoomProjectConfig;
  diagnostics: Diagnostic[];
}

const VALID_TARGETS = new Set<LoomTarget>(['toolbox', 'script', 'library']);

function asStr(v: string | string[] | Record<string, string> | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asList(v: string | string[] | Record<string, string> | undefined): string[] {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return [v];
  return [];
}

function asMap(v: string | string[] | Record<string, string> | undefined): Record<string, string> {
  if (v && typeof v === 'object' && !Array.isArray(v)) return { ...v };
  return {};
}

export function discoverProjectRoot(startDir: string): string {
  let cur = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(cur, 'project.loom'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return path.resolve(startDir);
    cur = parent;
  }
}

/**
 * Loads a Loom project from either a directory (with or without `project.loom`)
 * or a single `.loom` source file.
 */
export function loadProject(targetPath: string): LoadProjectResult {
  const diagnostics: Diagnostic[] = [];
  const absTarget = path.resolve(targetPath);

  if (!fs.existsSync(absTarget)) {
    diagnostics.push({
      code: 'E501',
      severity: 'error',
      message: `Path "${targetPath}" does not exist.`,
      span: { file: targetPath, start: 0, end: 0, line: 1, col: 1 },
    });
    return { diagnostics };
  }

  const stat = fs.statSync(absTarget);

  // Single-file mode (`loom check hello.loom`, `loom run hello.loom`)
  if (stat.isFile()) {
    const rootDir = path.dirname(absTarget);
    const relEntry = path.basename(absTarget);
    const src = fs.readFileSync(absTarget, 'utf-8');
    const parsed = parse(src, relEntry);
    const inlineApp = parsed.program.declarations.find(
      (d): d is MetaBlockDecl => d.kind === 'MetaBlockDecl' && d.header === 'app',
    );
    const baseName = relEntry.replace(/\.loom$/, '');
    const inferredTarget: LoomTarget =
      inlineApp || src.includes('toolbox/') ? 'toolbox' : 'script';
    return {
      diagnostics: parsed.diagnostics,
      config: {
        rootDir,
        id: asStr(inlineApp?.fields.id) ?? `dev.local.${baseName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app'}`,
        name: asStr(inlineApp?.fields.name) ?? baseName,
        version: asStr(inlineApp?.fields.version) ?? '0.1.0',
        description: asStr(inlineApp?.fields.description) ?? `Single-file Loom program (${relEntry}).`,
        target: inferredTarget,
        entry: relEntry,
        outDir: 'dist',
        dependencies: {},
        assets: asList(inlineApp?.fields.assets),
        hasProjectManifest: false,
        metaBlock: inlineApp,
      },
    };
  }

  // Directory mode
  const rootDir = absTarget;
  const manifestPath = path.join(rootDir, 'project.loom');
  let metaBlock: MetaBlockDecl | undefined;

  if (fs.existsSync(manifestPath)) {
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = parse(raw, 'project.loom');
    diagnostics.push(...parsed.diagnostics);
    metaBlock = parsed.program.declarations.find(
      (d): d is MetaBlockDecl =>
        d.kind === 'MetaBlockDecl' && (d.header === 'project' || d.header === 'app'),
    );
    if (!metaBlock && diagnostics.length === 0) {
      diagnostics.push({
        code: 'E502',
        severity: 'error',
        message: 'project.loom must declare a `project { ... }` metadata block.',
        span: { file: 'project.loom', start: 0, end: 0, line: 1, col: 1 },
      });
      return { diagnostics };
    }
  }

  const rawTarget = asStr(metaBlock?.fields.target);
  if (rawTarget && !VALID_TARGETS.has(rawTarget as LoomTarget)) {
    diagnostics.push({
      code: 'E503',
      severity: 'error',
      message: `Unsupported target "${rawTarget}" in project.loom. Supported targets: toolbox, script, library.`,
      span: metaBlock?.span ?? { file: 'project.loom', start: 0, end: 0, line: 1, col: 1 },
    });
    return { diagnostics };
  }

  // Determine default entry point cleanly
  const defaultEntry =
    asStr(metaBlock?.fields.entry) ??
    (fs.existsSync(path.join(rootDir, 'src/main.loom'))
      ? 'src/main.loom'
      : fs.existsSync(path.join(rootDir, 'src/lib.loom'))
        ? 'src/lib.loom'
        : 'main.loom');

  // Detect target automatically if not explicitly set
  let target: LoomTarget = (rawTarget as LoomTarget | undefined) ?? 'script';
  if (!rawTarget) {
    if (metaBlock?.fields.category || metaBlock?.fields.window || metaBlock?.fields.allow_origins) {
      target = 'toolbox';
    } else if (defaultEntry.endsWith('lib.loom')) {
      target = 'library';
    } else {
      const entryDisk = path.join(rootDir, defaultEntry);
      if (fs.existsSync(entryDisk)) {
        const entrySrc = fs.readFileSync(entryDisk, 'utf-8');
        if (entrySrc.includes('toolbox/') || /^\s*app\s*\{/m.test(entrySrc)) {
          target = 'toolbox';
        }
      }
    }
  }

  const dirName = path.basename(rootDir);
  const safeId = `dev.local.${dirName.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'app'}`;

  return {
    diagnostics,
    config: {
      rootDir,
      manifestPath: fs.existsSync(manifestPath) ? manifestPath : undefined,
      id: asStr(metaBlock?.fields.id) ?? safeId,
      name: asStr(metaBlock?.fields.name) ?? dirName,
      version: asStr(metaBlock?.fields.version) ?? '0.1.0',
      description: asStr(metaBlock?.fields.description) ?? `${dirName} Loom project.`,
      target,
      entry: defaultEntry.replace(/\\/g, '/'),
      outDir: asStr(metaBlock?.fields.out_dir) ?? 'dist',
      dependencies: asMap(metaBlock?.fields.dependencies),
      assets: asList(metaBlock?.fields.assets),
      hasProjectManifest: fs.existsSync(manifestPath),
      metaBlock,
    },
  };
}
