import type { MetaBlockDecl } from '../lang-core/ast';
import { checkModuleGraph, type CheckedProgram } from '../lang-core/checker';
import { lowerToHir } from '../lang-core/hir';
import { buildModuleGraph } from '../lang-core/module-graph';
import type { ModuleSignature } from '../lang-core/types';
import { emitJavaScript } from '../lang-codegen-js/emitter';
import { formatLoomSource } from '../lang-cli/formatter';
import { getStdModuleSignatures } from '../lang-stdlib/signatures';
import { compileLoomProject } from '../lang-target-toolbox/compiler';
import { getToolboxModuleSignatures } from '../lang-target-toolbox/signatures';
import type { AppPermission } from '../../src/runtime/manifest';
import { provideCompletions } from './completion';
import { normalizeWorkspacePath, WorkspaceDocumentStore } from './documents';
import { provideHover } from './hover';
import {
  toDiagnosticItem,
  type BrowserBuildResult,
  type BrowserScriptRunResult,
  type BrowserTestCase,
  type BrowserTestRunResult,
  type CompletionItem,
  type DiagnosticItem,
  type DocumentSymbolItem,
  type FormatResponse,
  type HoverResult,
  type LocationResult,
  type PermissionInspectionItem,
  type PermissionInspectionReport,
  type ProjectInfo,
  type WorkspaceFileSnapshot,
} from './protocol';
import {
  findOccurrenceAtOffset,
  getDocumentSymbols,
  getReferencesForSymbol,
  getWorkspaceSymbols,
  indexWorkspaceSymbols,
  type WorkspaceSymbolIndex,
} from './symbols';

interface WorkspaceAnalysisCache {
  generation: number;
  entryPath: string;
  checked: CheckedProgram;
  symbols: WorkspaceSymbolIndex;
}

interface WorkspaceState {
  id: string;
  store: WorkspaceDocumentStore;
  cache?: WorkspaceAnalysisCache;
}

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

/**
 * Compiler-backed Loom Language Service.
 * Reuses `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox`,
 * and `lang-cli/formatter` directly — zero duplicate parser/checker/formatter logic.
 * Supports multiple isolated workspaces and incremental generation-based caching.
 */
export class LoomLanguageService {
  private readonly workspaces = new Map<string, WorkspaceState>();
  private readonly externalModules: Map<string, ModuleSignature>;

  constructor() {
    const ext = getStdModuleSignatures();
    for (const [k, v] of getToolboxModuleSignatures().entries()) {
      ext.set(k, v);
    }
    this.externalModules = ext;
  }

  private getOrCreateWorkspace(workspaceId: string): WorkspaceState {
    let ws = this.workspaces.get(workspaceId);
    if (!ws) {
      ws = { id: workspaceId, store: new WorkspaceDocumentStore() };
      this.workspaces.set(workspaceId, ws);
    }
    return ws;
  }

  openWorkspace(workspaceId: string, files: WorkspaceFileSnapshot[]): ProjectInfo {
    const ws = this.getOrCreateWorkspace(workspaceId);
    ws.store.loadSnapshot(files);
    ws.cache = undefined;
    return this.getProjectInfo(workspaceId);
  }

  openDocument(workspaceId: string, filePath: string, content: string, version: number): void {
    const ws = this.getOrCreateWorkspace(workspaceId);
    ws.store.openDocument(filePath, content, version);
  }

  changeDocument(workspaceId: string, filePath: string, content: string, version: number): void {
    const ws = this.getOrCreateWorkspace(workspaceId);
    ws.store.changeDocument(filePath, content, version);
  }

  closeDocument(workspaceId: string, filePath: string): void {
    const ws = this.workspaces.get(workspaceId);
    ws?.store.closeDocument(filePath);
  }

  deleteDocument(workspaceId: string, filePath: string): void {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return;
    ws.store.deleteDocument(filePath);
    ws.cache = undefined;
  }

  renameDocument(workspaceId: string, oldPath: string, newPath: string): void {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return;
    ws.store.renameDocument(oldPath, newPath);
    ws.cache = undefined;
  }

  getDocumentVersion(workspaceId: string, filePath: string): number | undefined {
    return this.workspaces.get(workspaceId)?.store.getVersion(filePath);
  }

  private readProjectMeta(store: WorkspaceDocumentStore): {
    meta?: MetaBlockDecl;
    fromProjectFile: boolean;
    parseDiagnostics: DiagnosticItem[];
  } {
    const projParsed = store.getParsed('project.loom');
    if (projParsed) {
      const meta = projParsed.program.declarations.find(
        (d): d is MetaBlockDecl =>
          d.kind === 'MetaBlockDecl' && (d.header === 'project' || d.header === 'app'),
      );
      return {
        meta,
        fromProjectFile: true,
        parseDiagnostics: projParsed.diagnostics.map(toDiagnosticItem),
      };
    }
    for (const p of store.listLoomPaths()) {
      const parsed = store.getParsed(p);
      const inlineApp = parsed?.program.declarations.find(
        (d): d is MetaBlockDecl => d.kind === 'MetaBlockDecl' && d.header === 'app',
      );
      if (inlineApp) {
        return { meta: inlineApp, fromProjectFile: false, parseDiagnostics: [] };
      }
    }
    return { fromProjectFile: false, parseDiagnostics: [] };
  }

  getProjectInfo(workspaceId: string): ProjectInfo {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const { meta, fromProjectFile } = this.readProjectMeta(ws.store);
    const entry =
      asStr(meta?.fields.entry) ??
      (ws.store.exists('src/main.loom')
        ? 'src/main.loom'
        : ws.store.exists('src/lib.loom')
          ? 'src/lib.loom'
          : ws.store.listLoomPaths()[0] ?? 'src/main.loom');

    const rawTarget = asStr(meta?.fields.target);
    let target: 'toolbox' | 'script' | 'library' = 'toolbox';
    if (rawTarget === 'toolbox' || rawTarget === 'script' || rawTarget === 'library') {
      target = rawTarget;
    } else if (entry.endsWith('lib.loom')) {
      target = 'library';
    } else {
      const entrySrc = ws.store.readFile(entry) ?? '';
      if (
        meta?.fields.category ||
        meta?.fields.window ||
        meta?.fields.allow_origins ||
        entrySrc.includes('toolbox/') ||
        /^\s*app\s*\{/m.test(entrySrc)
      ) {
        target = 'toolbox';
      } else {
        target = 'script';
      }
    }

    return {
      id: asStr(meta?.fields.id) ?? 'dev.local.loomapp',
      name: asStr(meta?.fields.name) ?? 'Loom Project',
      version: asStr(meta?.fields.version) ?? '0.1.0',
      target,
      entry: normalizeWorkspacePath(entry),
      hasProjectManifest: fromProjectFile,
      dependencies: asMap(meta?.fields.dependencies),
    };
  }

  private analyze(workspaceId: string, focusPath?: string): WorkspaceAnalysisCache {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const info = this.getProjectInfo(workspaceId);
    const normFocus = focusPath ? normalizeWorkspacePath(focusPath) : undefined;
    // Choose entry module: prefer project entry unless focusing a standalone/test file not imported by entry
    const entryPath = info.entry;

    if (
      ws.cache &&
      ws.cache.generation === ws.store.generation &&
      ws.cache.entryPath === entryPath &&
      (!normFocus || ws.cache.checked.modules.has(normFocus) || normFocus === 'project.loom')
    ) {
      return ws.cache;
    }

    const graph = buildModuleGraph(entryPath, ws.store, this.externalModules);
    // If focusing a file outside the main entry graph (e.g. a test file or unimported helper),
    // analyze it alongside the project so diagnostics/completion/hover work seamlessly there too!
    if (normFocus && normFocus.endsWith('.loom') && normFocus !== 'project.loom' && !graph.modules.has(normFocus) && ws.store.exists(normFocus)) {
      const focusGraph = buildModuleGraph(normFocus, ws.store, this.externalModules);
      for (const [k, v] of focusGraph.modules.entries()) {
        if (!graph.modules.has(k)) {
          graph.modules.set(k, v);
          graph.orderedIds.push(k);
        }
      }
      graph.diagnostics.push(...focusGraph.diagnostics);
    }

    const checked = checkModuleGraph(graph, this.externalModules);
    const symbols = indexWorkspaceSymbols(checked);
    ws.cache = {
      generation: ws.store.generation,
      entryPath,
      checked,
      symbols,
    };
    return ws.cache;
  }

  async getDiagnostics(workspaceId: string, filePath?: string): Promise<DiagnosticItem[]> {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const info = this.getProjectInfo(workspaceId);
    const analysis = this.analyze(workspaceId, filePath);
    const { parseDiagnostics } = this.readProjectMeta(ws.store);

    const all: DiagnosticItem[] = [...parseDiagnostics, ...analysis.checked.diagnostics.map(toDiagnosticItem)];

    // For toolbox projects, include Toolbox target diagnostics (E401-E409) without duplicating parse/type errors
    if (info.target === 'toolbox') {
      const tbRes = await compileLoomProject(ws.store, { entryPath: info.entry });
      const seen = new Set(all.map((d) => `${d.file}:${d.startLine}:${d.startCol}:${d.code}:${d.message}`));
      for (const d of tbRes.diagnostics) {
        const item = toDiagnosticItem(d);
        const key = `${item.file}:${item.startLine}:${item.startCol}:${item.code}:${item.message}`;
        if (!seen.has(key)) {
          seen.add(key);
          all.push(item);
        }
      }
    }

    if (filePath) {
      const norm = normalizeWorkspacePath(filePath);
      return all.filter((d) => d.file === norm);
    }
    return all;
  }

  getCompletions(workspaceId: string, filePath: string, offset: number): CompletionItem[] {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const norm = normalizeWorkspacePath(filePath);
    const analysis = this.analyze(workspaceId, norm);
    return provideCompletions(ws.store, analysis.checked, analysis.symbols, this.externalModules, norm, offset);
  }

  getHover(workspaceId: string, filePath: string, offset: number): HoverResult | null {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const norm = normalizeWorkspacePath(filePath);
    const analysis = this.analyze(workspaceId, norm);
    return provideHover(ws.store, analysis.checked, analysis.symbols, this.externalModules, norm, offset);
  }

  getDefinition(workspaceId: string, filePath: string, offset: number): LocationResult | null {
    const norm = normalizeWorkspacePath(filePath);
    const analysis = this.analyze(workspaceId, norm);
    const occ = findOccurrenceAtOffset(analysis.symbols, norm, offset);
    if (!occ) return null;
    const decl = analysis.symbols.declarations.get(occ.symbolId);
    if (!decl) return null;
    const src = analysis.checked.graph.modules.get(decl.file)?.source ?? '';
    return {
      file: decl.file,
      line: decl.range.startLine,
      col: decl.range.startCol,
      endLine: decl.range.endLine,
      endCol: decl.range.endCol,
      preview: (src.split('\n')[decl.range.startLine - 1] ?? '').trim(),
    };
  }

  getReferences(workspaceId: string, filePath: string, offset: number): LocationResult[] {
    const norm = normalizeWorkspacePath(filePath);
    const analysis = this.analyze(workspaceId, norm);
    const occ = findOccurrenceAtOffset(analysis.symbols, norm, offset);
    if (!occ) return [];
    return getReferencesForSymbol(analysis.symbols, analysis.checked, occ.symbolId);
  }

  getDocumentSymbols(workspaceId: string, filePath: string): DocumentSymbolItem[] {
    const norm = normalizeWorkspacePath(filePath);
    const analysis = this.analyze(workspaceId, norm);
    return getDocumentSymbols(analysis.symbols, norm);
  }

  getWorkspaceSymbols(workspaceId: string, query = ''): DocumentSymbolItem[] {
    const analysis = this.analyze(workspaceId);
    return getWorkspaceSymbols(analysis.symbols, query);
  }

  formatDocument(workspaceId: string, filePath: string, contentOverride?: string): FormatResponse {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const norm = normalizeWorkspacePath(filePath);
    const src = contentOverride ?? ws.store.readFile(norm) ?? '';
    const res = formatLoomSource(src, norm);
    return {
      ok: res.ok,
      changed: res.changed,
      formatted: res.formatted,
      diagnostics: res.diagnostics.map(toDiagnosticItem),
    };
  }

  async inspectPermissions(workspaceId: string): Promise<PermissionInspectionReport> {
    const ws = this.getOrCreateWorkspace(workspaceId);
    const info = this.getProjectInfo(workspaceId);
    const analysis = this.analyze(workspaceId);
    const { meta } = this.readProjectMeta(ws.store);

    const extraDeclared = asList(meta?.fields.extra_permissions);
    const denied = asList(meta?.fields.deny_permissions);
    const allowOrigins = asList(meta?.fields.allow_origins);

    const sitesByPerm = new Map<string, Array<{ file: string; line: number; col: number; api: string }>>();
    const seenSites = new Set<string>();
    for (const use of analysis.checked.permissionUses) {
      const api = `${use.modulePath}.${use.member}`;
      const dedupeKey = `${use.permission}::${use.span.file}:${use.span.line}:${use.span.col}:${api}`;
      if (seenSites.has(dedupeKey)) continue;
      seenSites.add(dedupeKey);
      const list = sitesByPerm.get(use.permission) ?? [];
      list.push({
        file: use.span.file,
        line: use.span.line,
        col: use.span.col,
        api,
      });
      sitesByPerm.set(use.permission, list);
    }

    const tbRes = await compileLoomProject(ws.store, { entryPath: info.entry });
    const conflicts = tbRes.diagnostics
      .filter((d) => ['E401', 'E402', 'E403', 'E408', 'E409'].includes(d.code))
      .map(toDiagnosticItem);

    const allPerms = new Set<string>([...sitesByPerm.keys(), ...extraDeclared, ...denied]);
    const items: PermissionInspectionItem[] = [...allPerms]
      .sort((a, b) => a.localeCompare(b))
      .map((perm) => {
        const sites = sitesByPerm.get(perm) ?? [];
        const isDenied = denied.includes(perm);
        const isInferred = sites.length > 0;
        const source: 'inferred' | 'declared' | 'denied' = isDenied
          ? 'denied'
          : isInferred
            ? 'inferred'
            : 'declared';
        const conflict =
          isDenied && isInferred
            ? `Used in ${sites.length} location(s) but blocked by deny_permissions (E409).`
            : perm === 'network' && isInferred && allowOrigins.length === 0
              ? 'Network API used without allow_origins in project metadata (E401).'
              : undefined;
        return { permission: perm, source, sites, ...(conflict ? { conflict } : {}) };
      });

    const inferred = [...sitesByPerm.keys()].sort() as AppPermission[];
    return {
      required: tbRes.inferredPermissions,
      inferred,
      extraDeclared,
      denied,
      allowOrigins,
      items,
      conflicts,
    };
  }

  async buildProject(
    workspaceId: string,
    targetOverride?: 'toolbox' | 'script' | 'library',
  ): Promise<BrowserBuildResult> {
    const t0 = performance.now();
    const ws = this.getOrCreateWorkspace(workspaceId);
    const info = this.getProjectInfo(workspaceId);
    const target = targetOverride ?? info.target;

    if (target === 'toolbox') {
      const compiled = await compileLoomProject(ws.store, { entryPath: info.entry });
      return {
        ok: compiled.ok,
        target: 'toolbox',
        diagnostics: compiled.diagnostics.map(toDiagnosticItem),
        manifest: compiled.manifest,
        source: compiled.source,
        tbappJson: compiled.tbappJson,
        inferredPermissions: compiled.inferredPermissions,
        metrics: compiled.metrics,
        durationMs: Number((performance.now() - t0).toFixed(2)),
      };
    }

    const ext = getStdModuleSignatures();
    const graph = buildModuleGraph(info.entry, ws.store, ext);
    const checked = checkModuleGraph(graph, ext);
    if (checked.diagnostics.some((d) => d.severity === 'error')) {
      return {
        ok: false,
        target,
        diagnostics: checked.diagnostics.map(toDiagnosticItem),
        inferredPermissions: [],
        durationMs: Number((performance.now() - t0).toFixed(2)),
      };
    }

    const hir = lowerToHir(checked, { treeShake: true });
    const emitted = emitJavaScript(hir, {
      mode: target === 'library' ? 'factory' : 'iife',
      generatedFile: `${info.id}.js`,
    });

    return {
      ok: true,
      target,
      diagnostics: checked.diagnostics.map(toDiagnosticItem),
      jsOutput: emitted.js,
      inferredPermissions: [],
      durationMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  async runPortableScript(workspaceId: string, entryOverride?: string): Promise<BrowserScriptRunResult> {
    const t0 = performance.now();
    const ws = this.getOrCreateWorkspace(workspaceId);
    const info = this.getProjectInfo(workspaceId);
    const entry = entryOverride ? normalizeWorkspacePath(entryOverride) : info.entry;

    const ext = getStdModuleSignatures();
    const graph = buildModuleGraph(entry, ws.store, ext);
    const checked = checkModuleGraph(graph, ext);
    if (checked.diagnostics.some((d) => d.severity === 'error')) {
      return {
        ok: false,
        stdout: [],
        stderr: [],
        durationMs: Number((performance.now() - t0).toFixed(2)),
        diagnostics: checked.diagnostics.map(toDiagnosticItem),
      };
    }

    const hir = lowerToHir(checked, { treeShake: true });
    const emitted = emitJavaScript(hir, { mode: 'factory', generatedFile: 'script.js' });
    const stdout: string[] = [];
    const stderr: string[] = [];

    try {
      const factory = new Function(`return (${emitted.js});`)() as (
        hostObj?: unknown,
      ) => Record<string, (...args: unknown[]) => unknown>;
      const exports = factory({
        print: (...args: unknown[]) => stdout.push(args.map(String).join(' ')),
        log: (e: { scope: string; level: string; message: string }) =>
          stdout.push(`[${e.scope}][${e.level}] ${e.message}`),
      });
      if (typeof exports.main !== 'function') {
        stderr.push(`Module "${entry}" has no \`main()\` function.`);
        return { ok: false, stdout, stderr, durationMs: Number((performance.now() - t0).toFixed(2)), diagnostics: [] };
      }
      const res = await exports.main();
      if (res && typeof res === 'object' && (res as { __tag?: string }).__tag === 'Err') {
        const val = (res as { value?: { code?: string; message?: string } }).value;
        stderr.push(`Error (${val?.code ?? 'err'}): ${val?.message ?? String(val)}`);
        return { ok: false, stdout, stderr, durationMs: Number((performance.now() - t0).toFixed(2)), diagnostics: [] };
      }
      return { ok: true, stdout, stderr, durationMs: Number((performance.now() - t0).toFixed(2)), diagnostics: [] };
    } catch (err) {
      stderr.push(err instanceof Error ? err.message : String(err));
      return { ok: false, stdout, stderr, durationMs: Number((performance.now() - t0).toFixed(2)), diagnostics: [] };
    }
  }

  async runTests(workspaceId: string, specificFiles?: string[]): Promise<BrowserTestRunResult> {
    const t0 = performance.now();
    const ws = this.getOrCreateWorkspace(workspaceId);
    const allFiles =
      specificFiles && specificFiles.length > 0
        ? specificFiles.map(normalizeWorkspacePath)
        : ws.store
            .listLoomPaths()
            .filter((p) => p.startsWith('tests/') || p.endsWith('.test.loom'));

    const cases: BrowserTestCase[] = [];
    const diagnostics: DiagnosticItem[] = [];
    let total = 0;
    let passed = 0;
    let failed = 0;
    const ext = getStdModuleSignatures();

    for (const file of allFiles) {
      const graph = buildModuleGraph(file, ws.store, ext);
      const checked = checkModuleGraph(graph, ext);
      if (checked.diagnostics.some((d) => d.severity === 'error')) {
        diagnostics.push(...checked.diagnostics.map(toDiagnosticItem));
        continue;
      }

      const entryMod = checked.modules.get(file);
      const fnDecls = entryMod
        ? entryMod.parsed.program.declarations.filter((d) => d.kind === 'FnDecl')
        : [];
      const fnLineMap = new Map(fnDecls.map((f) => [f.name, { line: f.span.line, col: f.span.col }]));
      const testFnNames = fnDecls.map((f) => f.name).filter((n) => n.startsWith('test_'));
      const entryRoots = [
        ...fnDecls.map((f) => f.name).filter((n) => n === 'run_tests' || n === 'main'),
        ...testFnNames,
      ];

      const hir = lowerToHir(checked, { treeShake: true, entryRoots });
      const emitted = emitJavaScript(hir, { mode: 'factory', generatedFile: `${file}.js` });

      const factory = new Function(`return (${emitted.js});`)() as (
        hostObj?: unknown,
      ) => Record<string, (...args: unknown[]) => unknown>;
      const exports = factory({ print: () => {}, log: () => {} });

      (globalThis as unknown as { __loom_test_registry?: unknown }).__loom_test_registry = {
        suite: file,
        cases: [],
      };

      try {
        if (typeof exports.run_tests === 'function') {
          const rep = (await exports.run_tests()) as {
            cases?: Array<{
              suite: string;
              name: string;
              passed: boolean;
              error?: { __tag: string; value?: string };
              duration_ms: number;
            }>;
          };
          if (rep && Array.isArray(rep.cases)) {
            for (const c of rep.cases) {
              total++;
              if (c.passed) passed++;
              else failed++;
              cases.push({
                file,
                suite: c.suite || file,
                name: c.name,
                passed: Boolean(c.passed),
                error: c.error && c.error.__tag === 'Some' ? String(c.error.value) : undefined,
                line: fnLineMap.get('run_tests')?.line ?? 1,
                col: 1,
                durationMs: Number(c.duration_ms || 0),
              });
            }
            continue;
          }
        }

        for (const fnName of testFnNames) {
          const fn = exports[fnName];
          if (typeof fn !== 'function') continue;
          const loc = fnLineMap.get(fnName);
          const start = Date.now();
          total++;
          try {
            const out = await fn();
            if (out && typeof out === 'object' && (out as { __tag?: string }).__tag === 'Err') {
              const ev = (out as { value?: { message?: string } }).value;
              throw new Error(ev?.message || JSON.stringify(ev));
            }
            passed++;
            cases.push({
              file,
              suite: file,
              name: fnName,
              passed: true,
              line: loc?.line ?? 1,
              col: loc?.col ?? 1,
              durationMs: Date.now() - start,
            });
          } catch (err) {
            failed++;
            cases.push({
              file,
              suite: file,
              name: fnName,
              passed: false,
              error: err instanceof Error ? err.message : String(err),
              line: loc?.line ?? 1,
              col: loc?.col ?? 1,
              durationMs: Date.now() - start,
            });
          }
        }
      } catch (err) {
        total++;
        failed++;
        cases.push({
          file,
          suite: file,
          name: '<module execution>',
          passed: false,
          error: err instanceof Error ? err.message : String(err),
          line: 1,
          col: 1,
          durationMs: 0,
        });
      }
    }

    return {
      ok: diagnostics.every((d) => d.severity !== 'error') && failed === 0,
      files: allFiles,
      total,
      passed,
      failed,
      skipped: 0,
      durationMs: Number((performance.now() - t0).toFixed(2)),
      cases,
      diagnostics,
    };
  }
}
