import type { Program } from '../lang-core/ast';
import type { Diagnostic } from '../lang-core/diagnostics';
import { parse } from '../lang-core/parser';
import type { SourceHost } from '../lang-core/module-graph';
import type { WorkspaceFileSnapshot } from './protocol';

export function normalizeWorkspacePath(raw: string): string {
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

function dirnamePosix(p: string): string {
  const norm = normalizeWorkspacePath(p);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

export interface ManagedDocument {
  path: string;
  content: string;
  version: number;
  open: boolean;
  /** Cached AST & parse diagnostics keyed to `version` (reused when unchanged) */
  cachedVersion: number;
  cachedProgram?: Program;
  cachedParseDiagnostics?: Diagnostic[];
}

/**
 * Tracks all files in a single Loom workspace with document versions,
 * per-file parse caching, and reverse-dependency tracking for incremental invalidation.
 */
export class WorkspaceDocumentStore implements SourceHost {
  private readonly docs = new Map<string, ManagedDocument>();
  private workspaceGeneration = 0;

  get generation(): number {
    return this.workspaceGeneration;
  }

  loadSnapshot(files: WorkspaceFileSnapshot[]): void {
    this.docs.clear();
    for (const f of files) {
      const norm = normalizeWorkspacePath(f.path);
      this.docs.set(norm, {
        path: norm,
        content: f.content,
        version: f.version,
        open: false,
        cachedVersion: -1,
      });
    }
    this.workspaceGeneration++;
  }

  openDocument(filePath: string, content: string, version: number): ManagedDocument {
    const norm = normalizeWorkspacePath(filePath);
    const prev = this.docs.get(norm);
    const unchanged = prev && prev.content === content && prev.version === version;
    if (unchanged && prev) {
      prev.open = true;
      return prev;
    }
    const doc: ManagedDocument = {
      path: norm,
      content,
      version,
      open: true,
      cachedVersion: prev && prev.content === content ? prev.cachedVersion : -1,
      cachedProgram: prev && prev.content === content ? prev.cachedProgram : undefined,
      cachedParseDiagnostics: prev && prev.content === content ? prev.cachedParseDiagnostics : undefined,
    };
    this.docs.set(norm, doc);
    this.workspaceGeneration++;
    return doc;
  }

  changeDocument(filePath: string, content: string, version: number): ManagedDocument {
    const norm = normalizeWorkspacePath(filePath);
    const prev = this.docs.get(norm);
    if (prev && version < prev.version) {
      // Ignore out-of-order stale updates
      return prev;
    }
    const sameContent = prev && prev.content === content;
    const doc: ManagedDocument = {
      path: norm,
      content,
      version,
      open: true,
      cachedVersion: sameContent ? prev.cachedVersion : -1,
      cachedProgram: sameContent ? prev.cachedProgram : undefined,
      cachedParseDiagnostics: sameContent ? prev.cachedParseDiagnostics : undefined,
    };
    this.docs.set(norm, doc);
    if (!sameContent) this.workspaceGeneration++;
    return doc;
  }

  closeDocument(filePath: string): void {
    const norm = normalizeWorkspacePath(filePath);
    const doc = this.docs.get(norm);
    if (doc) doc.open = false;
  }

  deleteDocument(filePath: string): void {
    const norm = normalizeWorkspacePath(filePath);
    if (this.docs.delete(norm)) {
      this.workspaceGeneration++;
    }
  }

  renameDocument(oldPath: string, newPath: string): void {
    const normOld = normalizeWorkspacePath(oldPath);
    const normNew = normalizeWorkspacePath(newPath);
    const prev = this.docs.get(normOld);
    if (!prev) return;
    this.docs.delete(normOld);
    this.docs.set(normNew, {
      ...prev,
      path: normNew,
      cachedVersion: -1,
      cachedProgram: undefined,
      cachedParseDiagnostics: undefined,
    });
    this.workspaceGeneration++;
  }

  getDocument(filePath: string): ManagedDocument | undefined {
    return this.docs.get(normalizeWorkspacePath(filePath));
  }

  getVersion(filePath: string): number | undefined {
    return this.docs.get(normalizeWorkspacePath(filePath))?.version;
  }

  listPaths(): string[] {
    return [...this.docs.keys()].sort((a, b) => a.localeCompare(b));
  }

  listLoomPaths(): string[] {
    return this.listPaths().filter((p) => p.endsWith('.loom') && p !== 'project.loom');
  }

  /** Returns cached AST if document content/version has not changed. */
  getParsed(filePath: string): { program: Program; diagnostics: Diagnostic[] } | null {
    const doc = this.getDocument(filePath);
    if (!doc) return null;
    if (doc.cachedVersion === doc.version && doc.cachedProgram && doc.cachedParseDiagnostics) {
      return { program: doc.cachedProgram, diagnostics: doc.cachedParseDiagnostics };
    }
    const parsed = parse(doc.content, doc.path);
    doc.cachedVersion = doc.version;
    doc.cachedProgram = parsed.program;
    doc.cachedParseDiagnostics = parsed.diagnostics;
    return parsed;
  }

  // ===== SourceHost implementation =====

  readFile(filePath: string): string | null {
    return this.docs.get(normalizeWorkspacePath(filePath))?.content ?? null;
  }

  exists(filePath: string): boolean {
    return this.docs.has(normalizeWorkspacePath(filePath));
  }

  resolveImport(fromFile: string, specifier: string): string | null {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
    const baseDir = dirnamePosix(fromFile);
    const joined = normalizeWorkspacePath(baseDir ? `${baseDir}/${specifier}` : specifier);
    const candidates = joined.endsWith('.loom')
      ? [joined]
      : [`${joined}.loom`, `${joined}/mod.loom`];
    for (const c of candidates) {
      if (this.docs.has(c)) return c;
    }
    return null;
  }
}
