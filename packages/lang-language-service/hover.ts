import type { CheckedProgram } from '../lang-core/checker';
import { formatType, type ModuleSignature } from '../lang-core/types';
import type { WorkspaceDocumentStore } from './documents';
import type { HoverResult } from './protocol';
import { findOccurrenceAtOffset, type WorkspaceSymbolIndex } from './symbols';

const BUILTIN_DOCS: Record<string, { signature: string; doc: string }> = {
  Int: { signature: 'type Int', doc: 'Signed 53-bit safe integer (±2^53 - 1). Integer `/` truncates toward zero.' },
  Float: { signature: 'type Float', doc: 'IEEE-754 64-bit floating-point number. No implicit coercion from Int.' },
  Text: { signature: 'type Text', doc: 'Immutable string with `"${expr}"` interpolation.' },
  Bool: { signature: 'type Bool', doc: 'Boolean value (`true` or `false`).' },
  Bytes: { signature: 'type Bytes', doc: 'Binary byte buffer (`Uint8Array`).' },
  Void: { signature: 'type Void', doc: 'Absence of a return value.' },
  Error: { signature: 'record Error { code: Text, message: Text, detail: Text? }', doc: 'Canonical Loom error record used across `std/*` and `toolbox/*`.' },
  List: { signature: 'type List<T>', doc: 'Read-only list collection (ADR-005). Use `MutList<T>` or `.to_mutable()` to mutate.' },
  MutList: { signature: 'type MutList<T>', doc: 'Explicitly mutable list supporting `.push()`, `.pop()`, `.set()`, and `.clear()`.' },
  Map: { signature: 'type Map<K, V>', doc: 'Read-only key-value map. Construct empty maps with `Map.new()` or literals with `#{ key: value }`.' },
  MutMap: { signature: 'type MutMap<K, V>', doc: 'Explicitly mutable key-value map (`MutMap.new()`).' },
  Set: { signature: 'type Set<T>', doc: 'Read-only set collection.' },
  MutSet: { signature: 'type MutSet<T>', doc: 'Explicitly mutable set (`MutSet.new()`).' },
  Option: { signature: 'choice Option<T> { Some(v: T), None }', doc: 'Explicit optional value (also written `T?`).' },
  Result: { signature: 'choice Result<T, E> { Ok(v: T), Err(e: E) }', doc: 'Explicit fallible result supporting `?` early-return propagation.' },
  Task: { signature: 'type Task<T>', doc: 'Asynchronous computation awaited with `await` inside `async fn`.' },
};

function offsetToLineCol(source: string, offset: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < Math.min(offset, source.length); i++) {
    if (source[i] === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, col };
}

function wordRangeAt(source: string, offset: number): { word: string; start: number; end: number } | null {
  const isWord = (c: string | undefined) => Boolean(c && /[A-Za-z0-9_]/.test(c));
  let start = offset;
  while (start > 0 && isWord(source[start - 1])) start--;
  let end = offset;
  while (end < source.length && isWord(source[end])) end++;
  if (end <= start) return null;
  return { word: source.slice(start, end), start, end };
}

export function provideHover(
  store: WorkspaceDocumentStore,
  checked: CheckedProgram | null,
  index: WorkspaceSymbolIndex | null,
  externalModules: Map<string, ModuleSignature>,
  file: string,
  offset: number,
): HoverResult | null {
  const doc = store.getDocument(file);
  if (!doc) return null;

  // 1. Check external `std/*` or `toolbox/*` member hover (`alias.member`) first so Toolbox SDK permissions surface accurately
  const wordInfo = wordRangeAt(doc.content, offset);
  if (wordInfo) {
    const startLC = offsetToLineCol(doc.content, wordInfo.start);
    const endLC = offsetToLineCol(doc.content, wordInfo.end);
    const range = {
      file,
      startLine: startLC.line,
      startCol: startLC.col,
      endLine: endLC.line,
      endCol: endLC.col,
      startOffset: wordInfo.start,
      endOffset: wordInfo.end,
    };

    const beforeWord = doc.content.slice(0, wordInfo.start);
    const dotMatch = beforeWord.match(/([A-Za-z_][A-Za-z0-9_]*)\.$/);
    if (dotMatch) {
      const alias = dotMatch[1]!;
      const mod = checked?.modules.get(file);
      const imp = mod?.parsed.imports.find((i) => i.decl.alias === alias);
      if (imp?.isExternal) {
        const sig = externalModules.get(imp.resolvedTarget);
        const entry = sig?.exports[wordInfo.word];
        if (sig && entry) {
          return {
            title: `${sig.path}.${wordInfo.word}`,
            signature: `${wordInfo.word}: ${formatType(entry.type)}`,
            documentation: entry.requiredPermission
              ? `Toolbox SDK API from \`${sig.path}\`. Requires permission \`${entry.requiredPermission}\`.`
              : `Exported from \`${sig.path}\`.`,
            permission: entry.requiredPermission,
            range,
          };
        }
      }
    }
  }

  // 2. Check compiler-indexed symbol occurrence (accurate across scopes & cross-module imports)
  if (index) {
    const occ = findOccurrenceAtOffset(index, file, offset);
    if (occ) {
      const decl = index.declarations.get(occ.symbolId);
      if (decl) {
        const mutLabel =
          decl.kind === 'variable' ? (decl.mutable ? 'mutable (`var`)' : 'immutable (`let`)') : undefined;
        const visLabel = decl.isPublic ? 'public (`pub`)' : decl.scopeRange ? undefined : 'module-private';
        const parts = [visLabel, mutLabel].filter(Boolean);
        return {
          title: decl.name,
          signature: decl.signature ?? decl.name,
          documentation: parts.length > 0 ? parts.join(' · ') : undefined,
          declaredAt: {
            file: decl.file,
            line: decl.range.startLine,
            col: decl.range.startCol,
          },
          range: occ.range,
        };
      }
    }
  }

  if (!wordInfo) return null;

  const startLC = offsetToLineCol(doc.content, wordInfo.start);
  const endLC = offsetToLineCol(doc.content, wordInfo.end);
  const range = {
    file,
    startLine: startLC.line,
    startCol: startLC.col,
    endLine: endLC.line,
    endCol: endLC.col,
    startOffset: wordInfo.start,
    endOffset: wordInfo.end,
  };

  // 3. Imported module alias hover (`use toolbox/storage as storage`)
  const mod = checked?.modules.get(file);
  const imp = mod?.parsed.imports.find((i) => i.decl.alias === wordInfo.word);
  if (imp) {
    const sig = imp.isExternal ? externalModules.get(imp.resolvedTarget) : undefined;
    const count = sig ? Object.keys(sig.exports).length : checked?.modules.get(imp.resolvedTarget)?.functions.size ?? 0;
    return {
      title: imp.decl.alias,
      signature: `use ${imp.decl.path} as ${imp.decl.alias}`,
      documentation: imp.isExternal
        ? `${imp.decl.path.startsWith('toolbox/') ? 'Toolbox SDK module' : 'Portable standard library module'} (${count} exports).`
        : `Local workspace module \`${imp.resolvedTarget}\`.`,
      range,
    };
  }

  // 4. Built-in type documentation
  const builtin = BUILTIN_DOCS[wordInfo.word];
  if (builtin) {
    return {
      title: wordInfo.word,
      signature: builtin.signature,
      documentation: builtin.doc,
      range,
    };
  }

  return null;
}
