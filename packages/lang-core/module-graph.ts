import type { Program, UseDecl } from './ast';
import type { Diagnostic } from './diagnostics';
import { parse } from './parser';
import type { ModuleSignature } from './types';

export interface SourceHost {
  readFile(filePath: string): string | null;
  exists(filePath: string): boolean;
  resolveImport(fromFile: string, specifier: string): string | null;
  /** Optional AST parse cache hook (used by incremental language services to skip re-parsing unchanged modules). */
  getParsed?(filePath: string): { program: Program; diagnostics: Diagnostic[] } | null;
}

function normalizePosix(raw: string): string {
  const parts = raw.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
    } else {
      out.push(p);
    }
  }
  return out.join('/');
}

function dirnamePosix(filePath: string): string {
  const norm = normalizePosix(filePath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

export class MemorySourceHost implements SourceHost {
  private readonly files = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) {
      this.files.set(normalizePosix(k), v);
    }
  }

  setFile(filePath: string, content: string): void {
    this.files.set(normalizePosix(filePath), content);
  }

  readFile(filePath: string): string | null {
    return this.files.get(normalizePosix(filePath)) ?? null;
  }

  exists(filePath: string): boolean {
    return this.files.has(normalizePosix(filePath));
  }

  resolveImport(fromFile: string, specifier: string): string | null {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
    const baseDir = dirnamePosix(fromFile);
    const joined = normalizePosix(baseDir ? `${baseDir}/${specifier}` : specifier);
    const candidates = joined.endsWith('.loom')
      ? [joined]
      : [`${joined}.loom`, `${joined}/mod.loom`];
    for (const c of candidates) {
      if (this.files.has(c)) return c;
    }
    return null;
  }
}

export interface ParsedModule {
  id: string; // normalized file path
  source: string;
  program: Program;
  imports: Array<{ decl: UseDecl; resolvedTarget: string; isExternal: boolean }>;
}

export interface ModuleGraph {
  entryId: string;
  modules: Map<string, ParsedModule>;
  orderedIds: string[]; // topological dependency order (dependencies before dependents)
  diagnostics: Diagnostic[];
}

export function buildModuleGraph(
  entryPath: string,
  host: SourceHost,
  externalModules: Map<string, ModuleSignature>,
): ModuleGraph {
  const entryId = normalizePosix(entryPath);
  const modules = new Map<string, ParsedModule>();
  const diagnostics: Diagnostic[] = [];

  const loadModule = (modId: string): void => {
    if (modules.has(modId)) return;
    const src = host.readFile(modId);
    if (src === null) {
      diagnostics.push({
        code: 'E206',
        severity: 'error',
        message: `Entry module "${modId}" could not be found.`,
        span: { file: modId, start: 0, end: 0, line: 1, col: 1 },
      });
      return;
    }

    const parsed = host.getParsed?.(modId) ?? parse(src, modId);
    diagnostics.push(...parsed.diagnostics);
    const imports: ParsedModule['imports'] = [];
    const parsedMod: ParsedModule = {
      id: modId,
      source: src,
      program: parsed.program,
      imports,
    };
    modules.set(modId, parsedMod);

    for (const decl of parsed.program.declarations) {
      if (decl.kind !== 'UseDecl') continue;
      if (externalModules.has(decl.path)) {
        imports.push({ decl, resolvedTarget: decl.path, isExternal: true });
        continue;
      }
      const resolved = host.resolveImport(modId, decl.path);
      if (!resolved) {
        diagnostics.push({
          code: 'E206',
          severity: 'error',
          message: `Cannot resolve module "${decl.path}" imported from "${modId}".`,
          span: decl.span,
          hint: decl.path.startsWith('std/') || decl.path.startsWith('toolbox/')
            ? `Check that "${decl.path}" is a supported standard or target library module.`
            : `Ensure "${decl.path}.loom" exists relative to "${modId}".`,
        });
        continue;
      }
      imports.push({ decl, resolvedTarget: resolved, isExternal: false });
      loadModule(resolved);
    }
  };

  loadModule(entryId);

  // 3-color DFS topological sort + deterministic lexicographical tie-breaking + cycle trace
  const color = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];
  const orderedIds: string[] = [];

  const visit = (modId: string): void => {
    const state = color.get(modId);
    if (state === 'visited') return;
    if (state === 'visiting') {
      const cycleStart = stack.indexOf(modId);
      const cycle = [...stack.slice(cycleStart), modId].join(' -> ');
      const mod = modules.get(stack[stack.length - 1] || modId);
      const offendingImport = mod?.imports.find((imp) => imp.resolvedTarget === modId);
      diagnostics.push({
        code: 'E204',
        severity: 'error',
        message: `Circular module dependency detected: ${cycle}.`,
        span: offendingImport?.decl.span ?? { file: modId, start: 0, end: 0, line: 1, col: 1 },
        why: 'Loom forbids circular module imports to preserve deterministic initialization and clean architecture.',
        hint: 'Extract shared types or helpers into a third module imported by both.',
      });
      return;
    }

    color.set(modId, 'visiting');
    stack.push(modId);

    const mod = modules.get(modId);
    if (mod) {
      const localDeps = mod.imports
        .filter((imp) => !imp.isExternal)
        .map((imp) => imp.resolvedTarget)
        .sort((a, b) => a.localeCompare(b));
      for (const dep of localDeps) {
        visit(dep);
      }
    }

    stack.pop();
    color.set(modId, 'visited');
    orderedIds.push(modId);
  };

  const allIds = [...modules.keys()].sort((a, b) => a.localeCompare(b));
  for (const id of allIds) {
    visit(id);
  }

  return { entryId, modules, orderedIds, diagnostics };
}
