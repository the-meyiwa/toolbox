import type { CheckedProgram } from '../lang-core/checker';
import { formatType, type ModuleSignature } from '../lang-core/types';
import type { WorkspaceDocumentStore } from './documents';
import type { CompletionItem } from './protocol';
import type { WorkspaceSymbolIndex } from './symbols';

const TOP_LEVEL_KEYWORDS: Array<{ label: string; detail: string; insertText?: string }> = [
  { label: 'use', detail: 'Import a module', insertText: 'use ' },
  { label: 'pub', detail: 'Export declaration', insertText: 'pub ' },
  { label: 'fn', detail: 'Function declaration', insertText: 'fn ' },
  { label: 'async fn', detail: 'Async function declaration', insertText: 'async fn ' },
  { label: 'worker fn', detail: 'Isolated worker function', insertText: 'worker fn ' },
  { label: 'record', detail: 'Immutable record type', insertText: 'record ' },
  { label: 'choice', detail: 'Algebraic data type (enum)', insertText: 'choice ' },
  { label: 'trait', detail: 'Trait interface', insertText: 'trait ' },
  { label: 'implement', detail: 'Implement trait for type', insertText: 'implement ' },
  { label: 'app', detail: 'Single-file Toolbox app metadata', insertText: 'app {\n  \n}' },
];

const BODY_KEYWORDS: Array<{ label: string; detail: string; insertText?: string }> = [
  { label: 'let', detail: 'Immutable binding', insertText: 'let ' },
  { label: 'var', detail: 'Mutable binding', insertText: 'var ' },
  { label: 'if', detail: 'Conditional branch', insertText: 'if ' },
  { label: 'else', detail: 'Alternative branch', insertText: 'else ' },
  { label: 'match', detail: 'Exhaustive pattern match', insertText: 'match ' },
  { label: 'for', detail: 'Iterate collection', insertText: 'for ' },
  { label: 'while', detail: 'Loop while condition holds', insertText: 'while ' },
  { label: 'return', detail: 'Return from function', insertText: 'return ' },
  { label: 'defer', detail: 'LIFO deferred cleanup', insertText: 'defer ' },
  { label: 'await', detail: 'Await async Task<T>', insertText: 'await ' },
  { label: 'with', detail: 'Immutable record copy-update', insertText: 'with { ' },
  { label: 'Ok', detail: 'Result success constructor', insertText: 'Ok(' },
  { label: 'Err', detail: 'Result error constructor', insertText: 'Err(' },
  { label: 'Some', detail: 'Option present constructor', insertText: 'Some(' },
  { label: 'None', detail: 'Option empty value', insertText: 'None' },
  { label: 'true', detail: 'Boolean true' },
  { label: 'false', detail: 'Boolean false' },
];

const BUILTIN_TYPES: Array<{ label: string; detail: string }> = [
  { label: 'Int', detail: 'Signed 53-bit safe integer' },
  { label: 'Float', detail: 'IEEE-754 64-bit floating-point' },
  { label: 'Text', detail: 'UTF-16 immutable string' },
  { label: 'Bool', detail: 'Boolean (true | false)' },
  { label: 'Bytes', detail: 'Byte buffer (Uint8Array)' },
  { label: 'Void', detail: 'No return value' },
  { label: 'Error', detail: 'Canonical Loom Error { code, message, detail }' },
  { label: 'List', detail: 'Read-only List<T>' },
  { label: 'MutList', detail: 'Mutable MutList<T>' },
  { label: 'Map', detail: 'Read-only Map<K, V>' },
  { label: 'MutMap', detail: 'Mutable MutMap<K, V>' },
  { label: 'Set', detail: 'Read-only Set<T>' },
  { label: 'MutSet', detail: 'Mutable MutSet<T>' },
  { label: 'Option', detail: 'Optional value Option<T> (or T?)' },
  { label: 'Result', detail: 'Fallible value Result<T, E>' },
  { label: 'Task', detail: 'Asynchronous computation Task<T>' },
];

function computeRelativeModuleSpec(fromFile: string, targetFile: string): string {
  const fromParts = fromFile.split('/').slice(0, -1);
  const toParts = targetFile.replace(/\.loom$/, '').split('/');
  let common = 0;
  while (common < fromParts.length && common < toParts.length && fromParts[common] === toParts[common]) {
    common++;
  }
  const ups = fromParts.length - common;
  const prefix = ups === 0 ? './' : '../'.repeat(ups);
  return `${prefix}${toParts.slice(common).join('/')}`;
}

function braceDepthAt(source: string, offset: number): number {
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < Math.min(offset, source.length); i++) {
    const ch = source[i]!;
    if (ch === '\\' && inStr) {
      i++;
      continue;
    }
    if (ch === '"') inStr = !inStr;
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
  }
  return depth;
}

export function provideCompletions(
  store: WorkspaceDocumentStore,
  checked: CheckedProgram | null,
  index: WorkspaceSymbolIndex | null,
  externalModules: Map<string, ModuleSignature>,
  file: string,
  offset: number,
): CompletionItem[] {
  const doc = store.getDocument(file);
  if (!doc) return [];

  const textBefore = doc.content.slice(0, offset);
  const lineStart = textBefore.lastIndexOf('\n') + 1;
  const linePrefix = textBefore.slice(lineStart);

  // 1. Import path completion: `use std/...`, `use toolbox/...`, `use ./...`
  const useMatch = linePrefix.match(/^\s*use\s+["']?([^\s"']*)$/);
  if (useMatch) {
    const typed = useMatch[1] ?? '';
    const items: CompletionItem[] = [];
    for (const [modPath, sig] of externalModules.entries()) {
      if (!typed || modPath.startsWith(typed)) {
        const defaultAlias = modPath.split('/').pop() || modPath;
        const memberCount = Object.keys(sig.exports).length;
        items.push({
          label: modPath,
          kind: 'module',
          detail: `${modPath.startsWith('toolbox/') ? 'Toolbox SDK' : 'Standard library'} (${memberCount} exports)`,
          insertText: `${modPath} as ${defaultAlias}`,
        });
      }
    }
    // Local relative `.loom` modules in workspace
    for (const candidate of store.listLoomPaths()) {
      if (candidate === file) continue;
      const relSpec = computeRelativeModuleSpec(file, candidate);
      if (!typed || relSpec.startsWith(typed)) {
        const alias = relSpec.split('/').pop() || 'mod';
        items.push({
          label: relSpec,
          kind: 'module',
          detail: `Local module (${candidate})`,
          insertText: `${relSpec} as ${alias}`,
        });
      }
    }
    return items.sort((a, b) => a.label.localeCompare(b.label));
  }

  // 2. Member completion: `<alias>.<prefix>` or `<expr>.<prefix>`
  const memberMatch = linePrefix.match(/([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z0-9_]*)$/);
  if (memberMatch) {
    const objName = memberMatch[1]!;
    const propPrefix = memberMatch[2] ?? '';
    const items: CompletionItem[] = [];

    // 2a. Prelude static namespaces (`Map.`, `MutList.`, `Int.`, `Float.`, `Error.`)
    const preludeMembers: Record<string, Array<{ label: string; detail: string; insertText: string }>> = {
      Map: [{ label: 'new', detail: 'fn() -> Map<K, V>', insertText: 'new()' }],
      MutMap: [{ label: 'new', detail: 'fn() -> MutMap<K, V>', insertText: 'new()' }],
      MutList: [
        { label: 'new', detail: 'fn() -> MutList<T>', insertText: 'new()' },
        { label: 'from', detail: 'fn(List<T>) -> MutList<T>', insertText: 'from(' },
      ],
      MutSet: [{ label: 'new', detail: 'fn() -> MutSet<T>', insertText: 'new()' }],
      Float: [
        { label: 'from_int', detail: 'fn(Int) -> Float', insertText: 'from_int(' },
        { label: 'parse', detail: 'fn(Text) -> Result<Float, Error>', insertText: 'parse(' },
      ],
      Int: [
        { label: 'truncate', detail: 'fn(Float) -> Int', insertText: 'truncate(' },
        { label: 'round', detail: 'fn(Float) -> Int', insertText: 'round(' },
        { label: 'floor', detail: 'fn(Float) -> Int', insertText: 'floor(' },
        { label: 'ceil', detail: 'fn(Float) -> Int', insertText: 'ceil(' },
        { label: 'parse', detail: 'fn(Text) -> Result<Int, Error>', insertText: 'parse(' },
        { label: 'checked_div', detail: 'fn(Int, Int) -> Int?', insertText: 'checked_div(' },
      ],
      Error: [{ label: 'new', detail: 'fn(code: Text, message: Text) -> Error', insertText: 'new(' }],
    };
    if (preludeMembers[objName]) {
      return preludeMembers[objName]!
        .filter((m) => m.label.startsWith(propPrefix))
        .map((m) => ({ label: m.label, kind: 'function', detail: m.detail, insertText: m.insertText }));
    }

    // 2b. Imported module alias (external `std/*` / `toolbox/*` or local workspace module)
    const mod = checked?.modules.get(file);
    const imp = mod?.parsed.imports.find((i) => i.decl.alias === objName);
    if (imp) {
      if (imp.isExternal) {
        const sig = externalModules.get(imp.resolvedTarget);
        if (sig) {
          for (const [mName, entry] of Object.entries(sig.exports)) {
            if (!entry.isPublic || (propPrefix && !mName.startsWith(propPrefix))) continue;
            items.push({
              label: mName,
              kind: entry.kind === 'fn' ? 'function' : entry.kind === 'choice' ? 'choice' : 'record',
              detail: formatType(entry.type),
              documentation: entry.requiredPermission
                ? `Requires Toolbox permission: \`${entry.requiredPermission}\``
                : `Exported from \`${sig.path}\``,
              permission: entry.requiredPermission,
              insertText: entry.kind === 'fn' ? `${mName}(` : mName,
            });
          }
          return items.sort((a, b) => a.label.localeCompare(b.label));
        }
      } else {
        const targetMod = checked?.modules.get(imp.resolvedTarget);
        if (targetMod) {
          for (const [mName, entry] of Object.entries(targetMod.exports)) {
            if (!entry.isPublic || (propPrefix && !mName.startsWith(propPrefix))) continue;
            items.push({
              label: mName,
              kind:
                entry.kind === 'fn'
                  ? 'function'
                  : entry.kind === 'choice'
                    ? 'choice'
                    : entry.kind === 'trait'
                      ? 'trait'
                      : 'record',
              detail: formatType(entry.type),
              documentation: `Public export from \`${targetMod.id}\``,
              insertText: entry.kind === 'fn' ? `${mName}(` : mName,
            });
          }
          return items.sort((a, b) => a.label.localeCompare(b.label));
        }
      }
    }

    // 2c. Local variable or parameter type members (record fields, collection methods, opaque handle methods)
    const fileSyms = index?.byFile.get(file) ?? [];
    const matchingVar = fileSyms.find(
      (s) =>
        s.name === objName &&
        s.type &&
        (!s.scopeRange || (offset >= s.scopeRange.start && offset <= s.scopeRange.end)),
    );
    if (matchingVar?.type) {
      const ty = matchingVar.type;
      if (ty.kind === 'record') {
        for (const [fName, fTy] of Object.entries(ty.fields)) {
          if (!propPrefix || fName.startsWith(propPrefix)) {
            items.push({ label: fName, kind: 'field', detail: formatType(fTy) });
          }
        }
      } else if (ty.kind === 'opaque' && ty.methods) {
        for (const [mName, mTy] of Object.entries(ty.methods)) {
          if (!propPrefix || mName.startsWith(propPrefix)) {
            items.push({
              label: mName,
              kind: 'function',
              detail: formatType(mTy),
              insertText: `${mName}(`,
            });
          }
        }
      } else if (ty.kind === 'list') {
        const methods = ty.mutable
          ? ['len', 'get', 'contains', 'to_readonly', 'push', 'pop', 'set', 'clear']
          : ['len', 'get', 'contains', 'to_mutable'];
        for (const m of methods) {
          if (!propPrefix || m.startsWith(propPrefix)) {
            items.push({ label: m, kind: 'function', detail: `${formatType(ty)}.${m}()`, insertText: `${m}(` });
          }
        }
      } else if (ty.kind === 'map') {
        const methods = ty.mutable
          ? ['len', 'get', 'has', 'keys', 'set', 'remove', 'clear']
          : ['len', 'get', 'has', 'keys', 'to_mutable'];
        for (const m of methods) {
          if (!propPrefix || m.startsWith(propPrefix)) {
            items.push({ label: m, kind: 'function', detail: `${formatType(ty)}.${m}()`, insertText: `${m}(` });
          }
        }
      } else if (ty.kind === 'prim' && ty.name === 'Text') {
        if (!propPrefix || 'len'.startsWith(propPrefix)) {
          items.push({ label: 'len', kind: 'function', detail: 'fn() -> Int', insertText: 'len()' });
        }
      }
      return items;
    }

    return items;
  }

  // 3. Type annotation context (`: Type`, `-> Type`, `<Type`)
  const typeCtx = /(?:->|:|<|,)\s*([A-Za-z_][A-Za-z0-9_]*)?$/.test(linePrefix);
  const wordMatch = linePrefix.match(/([A-Za-z_][A-Za-z0-9_]*)$/);
  const wordPrefix = wordMatch?.[1] ?? '';

  const out: CompletionItem[] = [];
  const seen = new Set<string>();
  const push = (item: CompletionItem) => {
    if (seen.has(item.label)) return;
    if (wordPrefix && !item.label.toLowerCase().startsWith(wordPrefix.toLowerCase())) return;
    seen.add(item.label);
    out.push(item);
  };

  if (typeCtx) {
    for (const bt of BUILTIN_TYPES) push({ label: bt.label, kind: 'record', detail: bt.detail });
    for (const s of index?.byFile.get(file) ?? []) {
      if (s.kind === 'record' || s.kind === 'choice' || s.kind === 'trait') {
        push({ label: s.name, kind: s.kind, detail: s.detail });
      }
    }
    const mod = checked?.modules.get(file);
    for (const imp of mod?.parsed.imports ?? []) {
      push({ label: imp.decl.alias, kind: 'module', detail: imp.resolvedTarget });
    }
    return out;
  }

  // 4. Context-aware identifier & keyword completions
  const depth = braceDepthAt(doc.content, offset);
  const kws = depth === 0 ? TOP_LEVEL_KEYWORDS : BODY_KEYWORDS;
  for (const kw of kws) {
    push({ label: kw.label, kind: 'keyword', detail: kw.detail, insertText: kw.insertText });
  }

  // In-scope local variables, parameters, and module declarations
  for (const s of index?.byFile.get(file) ?? []) {
    if (s.scopeRange && (offset < s.scopeRange.start || offset > s.scopeRange.end)) continue;
    push({
      label: s.name,
      kind: s.kind,
      detail: s.detail ?? s.signature,
      insertText: s.kind === 'function' || s.kind === 'worker' ? `${s.name}(` : s.name,
    });
  }

  // Imported module aliases
  const mod = checked?.modules.get(file);
  for (const imp of mod?.parsed.imports ?? []) {
    push({
      label: imp.decl.alias,
      kind: 'module',
      detail: `Imported module "${imp.decl.path}"`,
    });
  }

  // Built-in prelude types / constructors inside expressions
  if (depth > 0) {
    for (const bt of BUILTIN_TYPES) {
      if (['Map', 'MutList', 'MutMap', 'MutSet', 'Int', 'Float', 'Error'].includes(bt.label)) {
        push({ label: bt.label, kind: 'record', detail: bt.detail });
      }
    }
  }

  return out;
}
