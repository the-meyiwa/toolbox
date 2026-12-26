import type { Block, Expr, FnDecl, Program, Stmt } from '../lang-core/ast';
import type { CheckedModule, CheckedProgram } from '../lang-core/checker';
import type { SourceSpan } from '../lang-core/diagnostics';
import { formatType, type Type } from '../lang-core/types';
import type {
  DocumentSymbolItem,
  LocationResult,
  SymbolKind,
  TextRange,
} from './protocol';

export interface IndexedSymbol {
  /** Unique canonical identity distinguishing identically named symbols in different scopes */
  symbolId: string;
  name: string;
  kind: SymbolKind;
  file: string;
  range: TextRange;
  signature?: string;
  detail?: string;
  isPublic?: boolean;
  mutable?: boolean;
  type?: Type;
  /** Scope span in which a local binding is visible (undefined for top-level module declarations) */
  scopeRange?: { start: number; end: number };
}

export interface SymbolOccurrence {
  symbolId: string;
  name: string;
  file: string;
  range: TextRange;
  isDeclaration: boolean;
}

export interface WorkspaceSymbolIndex {
  declarations: Map<string, IndexedSymbol>;
  byFile: Map<string, IndexedSymbol[]>;
  occurrencesByFile: Map<string, SymbolOccurrence[]>;
  occurrencesBySymbol: Map<string, SymbolOccurrence[]>;
}

export function spanToRange(span: SourceSpan): TextRange {
  return {
    file: span.file,
    startLine: span.line,
    startCol: span.col,
    endLine: span.endLine ?? span.line,
    endCol: span.endCol ?? span.col + Math.max(1, span.end - span.start),
    startOffset: span.start,
    endOffset: Math.max(span.end, span.start + 1),
  };
}

function getLinePreview(source: string, line: number): string {
  return (source.split('\n')[line - 1] ?? '').trim();
}

export function indexWorkspaceSymbols(checked: CheckedProgram): WorkspaceSymbolIndex {
  const declarations = new Map<string, IndexedSymbol>();
  const byFile = new Map<string, IndexedSymbol[]>();
  const occurrencesByFile = new Map<string, SymbolOccurrence[]>();
  const occurrencesBySymbol = new Map<string, SymbolOccurrence[]>();

  const addDecl = (sym: IndexedSymbol) => {
    declarations.set(sym.symbolId, sym);
    const fileList = byFile.get(sym.file) ?? [];
    fileList.push(sym);
    byFile.set(sym.file, fileList);
    addOcc({
      symbolId: sym.symbolId,
      name: sym.name,
      file: sym.file,
      range: sym.range,
      isDeclaration: true,
    });
  };

  const addOcc = (occ: SymbolOccurrence) => {
    const fl = occurrencesByFile.get(occ.file) ?? [];
    fl.push(occ);
    occurrencesByFile.set(occ.file, fl);
    const sl = occurrencesBySymbol.get(occ.symbolId) ?? [];
    sl.push(occ);
    occurrencesBySymbol.set(occ.symbolId, sl);
  };

  // Pass 1: Index all top-level declarations across all modules in deterministic order
  for (const modId of checked.graph.orderedIds) {
    const mod = checked.modules.get(modId);
    if (!mod) continue;
    const prog = mod.parsed.program;
    indexTopLevelDecls(mod, prog, addDecl);
  }

  // Pass 2: Walk bodies to index local bindings + symbol references (distinguishing scopes & modules!)
  for (const modId of checked.graph.orderedIds) {
    const mod = checked.modules.get(modId);
    if (!mod) continue;
    indexModuleBody(mod, checked, declarations, addDecl, addOcc);
  }

  return { declarations, byFile, occurrencesByFile, occurrencesBySymbol };
}

function indexTopLevelDecls(
  mod: CheckedModule,
  prog: Program,
  addDecl: (sym: IndexedSymbol) => void,
): void {
  for (const decl of prog.declarations) {
    if (decl.kind === 'FnDecl') {
      const fnTy = mod.functions.get(decl.name);
      const paramsSig = decl.params
        .map((p, idx) => `${p.name}: ${fnTy?.params[idx] ? formatType(fnTy.params[idx]!) : '?'}`)
        .join(', ');
      const retSig = fnTy ? formatType(fnTy.ret) : 'Void';
      const prefix = `${decl.isPublic ? 'pub ' : ''}${decl.isWorker ? 'worker ' : decl.isAsync ? 'async ' : ''}fn`;
      addDecl({
        symbolId: `${mod.id}::fn::${decl.name}`,
        name: decl.name,
        kind: decl.isWorker ? 'worker' : 'function',
        file: mod.id,
        range: spanToRange(decl.span),
        signature: `${prefix} ${decl.name}(${paramsSig}) -> ${retSig}`,
        detail: `${prefix} -> ${retSig}`,
        isPublic: decl.isPublic,
        type: fnTy,
      });
    } else if (decl.kind === 'RecordDecl') {
      const recTy = mod.records.get(decl.name);
      const fieldsSig = decl.fields
        .map((f) => `${f.name}: ${recTy?.fields[f.name] ? formatType(recTy.fields[f.name]!) : '?'}`)
        .join(', ');
      addDecl({
        symbolId: `${mod.id}::type::${decl.name}`,
        name: decl.name,
        kind: 'record',
        file: mod.id,
        range: spanToRange(decl.span),
        signature: `${decl.isPublic ? 'pub ' : ''}record ${decl.name} { ${fieldsSig} }`,
        detail: `record (${decl.fields.length} fields)`,
        isPublic: decl.isPublic,
        type: recTy,
      });
    } else if (decl.kind === 'ChoiceDecl') {
      const chTy = mod.choices.get(decl.name);
      const varsSig = decl.variants.map((v) => v.name).join(' | ');
      addDecl({
        symbolId: `${mod.id}::type::${decl.name}`,
        name: decl.name,
        kind: 'choice',
        file: mod.id,
        range: spanToRange(decl.span),
        signature: `${decl.isPublic ? 'pub ' : ''}choice ${decl.name} { ${varsSig} }`,
        detail: `choice (${decl.variants.length} variants)`,
        isPublic: decl.isPublic,
        type: chTy,
      });
      for (const v of decl.variants) {
        addDecl({
          symbolId: `${mod.id}::variant::${v.name}`,
          name: v.name,
          kind: 'variant',
          file: mod.id,
          range: spanToRange(v.span),
          signature: `${decl.name}.${v.name}`,
          detail: `variant of ${decl.name}`,
          isPublic: decl.isPublic,
          type: chTy,
        });
      }
    } else if (decl.kind === 'TraitDecl') {
      const trTy = mod.traits.get(decl.name);
      addDecl({
        symbolId: `${mod.id}::type::${decl.name}`,
        name: decl.name,
        kind: 'trait',
        file: mod.id,
        range: spanToRange(decl.span),
        signature: `${decl.isPublic ? 'pub ' : ''}trait ${decl.name}`,
        detail: `trait (${decl.methods.length} methods)`,
        isPublic: decl.isPublic,
        type: trTy,
      });
    }
  }
}

function indexModuleBody(
  mod: CheckedModule,
  checked: CheckedProgram,
  declarations: Map<string, IndexedSymbol>,
  addDecl: (sym: IndexedSymbol) => void,
  addOcc: (occ: SymbolOccurrence) => void,
): void {
  const importTargetByAlias = new Map<string, string>();
  for (const imp of mod.parsed.imports) {
    importTargetByAlias.set(imp.decl.alias, imp.resolvedTarget);
  }

  const resolveTopLevelInModule = (targetModId: string, name: string): string | undefined => {
    for (const prefix of ['fn', 'type', 'variant']) {
      const id = `${targetModId}::${prefix}::${name}`;
      if (declarations.has(id)) return id;
    }
    return undefined;
  };

  let localCounter = 0;

  const walkBlock = (block: Block, scope: Map<string, string>) => {
    const inner = new Map(scope);
    for (const stmt of block.statements) {
      walkStmt(stmt, inner, block.span);
    }
  };

  const walkStmt = (stmt: Stmt, scope: Map<string, string>, blockSpan: SourceSpan) => {
    switch (stmt.kind) {
      case 'LetStmt': {
        walkExpr(stmt.init, scope);
        const inferredTy = mod.exprTypes.get(stmt.init);
        const symId = `${mod.id}::local::${stmt.name}#${++localCounter}`;
        const nameStart = stmt.span.start;
        const sym: IndexedSymbol = {
          symbolId: symId,
          name: stmt.name,
          kind: 'variable',
          file: mod.id,
          range: spanToRange({
            ...stmt.span,
            end: Math.min(stmt.span.end, nameStart + 4 + stmt.name.length),
          }),
          signature: `${stmt.mutable ? 'var' : 'let'} ${stmt.name}: ${inferredTy ? formatType(inferredTy) : 'Unknown'}`,
          detail: inferredTy ? formatType(inferredTy) : undefined,
          mutable: stmt.mutable,
          type: inferredTy,
          scopeRange: { start: stmt.span.start, end: blockSpan.end },
        };
        addDecl(sym);
        scope.set(stmt.name, symId);
        return;
      }
      case 'AssignStmt':
        walkExpr(stmt.target, scope);
        walkExpr(stmt.value, scope);
        return;
      case 'DeferStmt':
        if (stmt.body.kind === 'Block') walkBlock(stmt.body, scope);
        else walkExpr(stmt.body, scope);
        return;
      case 'IfStmt':
        walkExpr(stmt.condition, scope);
        walkBlock(stmt.thenBlock, scope);
        if (stmt.elseBranch) {
          if (stmt.elseBranch.kind === 'Block') walkBlock(stmt.elseBranch, scope);
          else walkStmt(stmt.elseBranch, scope, blockSpan);
        }
        return;
      case 'ForStmt': {
        walkExpr(stmt.iterable, scope);
        const loopScope = new Map(scope);
        const iterTy = mod.exprTypes.get(stmt.iterable);
        const elemTy = iterTy?.kind === 'list' || iterTy?.kind === 'set' ? iterTy.elem : undefined;
        const symId = `${mod.id}::local::${stmt.binding}#${++localCounter}`;
        addDecl({
          symbolId: symId,
          name: stmt.binding,
          kind: 'variable',
          file: mod.id,
          range: spanToRange(stmt.span),
          signature: `let ${stmt.binding}: ${elemTy ? formatType(elemTy) : 'Unknown'}`,
          mutable: false,
          type: elemTy,
          scopeRange: { start: stmt.span.start, end: stmt.body.span.end },
        });
        loopScope.set(stmt.binding, symId);
        walkBlock(stmt.body, loopScope);
        return;
      }
      case 'WhileStmt':
        walkExpr(stmt.condition, scope);
        walkBlock(stmt.body, scope);
        return;
      case 'ReturnStmt':
        if (stmt.value) walkExpr(stmt.value, scope);
        return;
      case 'ExprStmt':
        walkExpr(stmt.expr, scope);
        return;
    }
  };

  const walkExpr = (expr: Expr, scope: Map<string, string>) => {
    switch (expr.kind) {
      case 'Identifier': {
        const localId = scope.get(expr.name);
        if (localId) {
          addOcc({
            symbolId: localId,
            name: expr.name,
            file: mod.id,
            range: spanToRange(expr.span),
            isDeclaration: false,
          });
          return;
        }
        const topId = resolveTopLevelInModule(mod.id, expr.name);
        if (topId) {
          addOcc({
            symbolId: topId,
            name: expr.name,
            file: mod.id,
            range: spanToRange(expr.span),
            isDeclaration: false,
          });
        }
        return;
      }
      case 'MemberExpr': {
        walkExpr(expr.object, scope);
        const resolved = mod.resolvedModuleCalls.get(expr);
        if (resolved && checked.modules.has(resolved.modulePath)) {
          const targetId = resolveTopLevelInModule(resolved.modulePath, resolved.member);
          if (targetId) {
            const memberSpan: SourceSpan = {
              ...expr.span,
              start: Math.max(expr.span.start, expr.span.end - resolved.member.length),
              col: Math.max(1, (expr.span.endCol ?? expr.span.col) - resolved.member.length),
            };
            addOcc({
              symbolId: targetId,
              name: resolved.member,
              file: mod.id,
              range: spanToRange(memberSpan),
              isDeclaration: false,
            });
          }
        }
        return;
      }
      case 'RecordInitExpr': {
        const targetModId = expr.moduleAlias
          ? importTargetByAlias.get(expr.moduleAlias) ?? mod.id
          : mod.id;
        const targetId = resolveTopLevelInModule(targetModId, expr.typeName);
        if (targetId) {
          addOcc({
            symbolId: targetId,
            name: expr.typeName,
            file: mod.id,
            range: spanToRange({
              ...expr.span,
              end: expr.span.start + (expr.moduleAlias ? expr.moduleAlias.length + 1 : 0) + expr.typeName.length,
            }),
            isDeclaration: false,
          });
        }
        for (const f of expr.fields) walkExpr(f.value, scope);
        return;
      }
      case 'WithExpr':
        walkExpr(expr.base, scope);
        for (const u of expr.updates) walkExpr(u.value, scope);
        return;
      case 'TemplateExpr':
        for (const p of expr.parts) if (p.kind === 'expr') walkExpr(p.expr, scope);
        return;
      case 'ListExpr':
        for (const e of expr.elements) walkExpr(e, scope);
        return;
      case 'MapExpr':
        for (const e of expr.entries) {
          walkExpr(e.key, scope);
          walkExpr(e.value, scope);
        }
        return;
      case 'UnaryExpr':
        walkExpr(expr.operand, scope);
        return;
      case 'BinaryExpr':
        walkExpr(expr.left, scope);
        walkExpr(expr.right, scope);
        return;
      case 'IndexExpr':
        walkExpr(expr.object, scope);
        walkExpr(expr.index, scope);
        return;
      case 'CallExpr':
        walkExpr(expr.callee, scope);
        for (const a of expr.args) walkExpr(a, scope);
        return;
      case 'AwaitExpr':
      case 'TryExpr':
        walkExpr(expr.expr, scope);
        return;
      case 'OkExpr':
        if (expr.value) walkExpr(expr.value, scope);
        return;
      case 'ErrExpr':
      case 'SomeExpr':
        walkExpr(expr.value, scope);
        return;
      case 'IfExpr':
        walkExpr(expr.condition, scope);
        walkBlock(expr.thenBlock, scope);
        walkBlock(expr.elseBlock, scope);
        return;
      case 'MatchExpr':
        walkExpr(expr.subject, scope);
        for (const arm of expr.arms) {
          const armScope = new Map(scope);
          const p = arm.pattern;
          const addPatBind = (bName: string) => {
            if (!bName || bName === '_') return;
            const sid = `${mod.id}::local::${bName}#${++localCounter}`;
            addDecl({
              symbolId: sid,
              name: bName,
              kind: 'variable',
              file: mod.id,
              range: spanToRange(arm.span),
              signature: `let ${bName}`,
              mutable: false,
              scopeRange: { start: arm.span.start, end: arm.span.end },
            });
            armScope.set(bName, sid);
          };
          if (p.kind === 'OkPattern' || p.kind === 'ErrPattern' || p.kind === 'SomePattern') {
            addPatBind(p.binding);
          } else if (p.kind === 'WildcardPattern' && p.binding) {
            addPatBind(p.binding);
          } else if (p.kind === 'VariantPattern') {
            for (const b of p.bindings) addPatBind(b);
          }
          if (arm.body.kind === 'Block') walkBlock(arm.body, armScope);
          else walkExpr(arm.body, armScope);
        }
        return;
      case 'LambdaExpr': {
        const lScope = new Map(scope);
        for (const p of expr.params) {
          const sid = `${mod.id}::param::${p.name}#${++localCounter}`;
          addDecl({
            symbolId: sid,
            name: p.name,
            kind: 'parameter',
            file: mod.id,
            range: spanToRange(p.span),
            signature: `param ${p.name}`,
            mutable: false,
            scopeRange: { start: expr.span.start, end: expr.span.end },
          });
          lScope.set(p.name, sid);
        }
        if (expr.body.kind === 'Block') walkBlock(expr.body, lScope);
        else walkExpr(expr.body, lScope);
        return;
      }
      default:
        return;
    }
  };

  const walkFn = (fd: FnDecl) => {
    const fnScope = new Map<string, string>();
    const fnTy = mod.functions.get(fd.name);
    fd.params.forEach((p, idx) => {
      const pTy = fnTy?.params[idx];
      const sid = `${mod.id}::param::${fd.name}.${p.name}#${++localCounter}`;
      addDecl({
        symbolId: sid,
        name: p.name,
        kind: 'parameter',
        file: mod.id,
        range: spanToRange(p.span),
        signature: `${p.name}: ${pTy ? formatType(pTy) : 'Unknown'}`,
        detail: pTy ? formatType(pTy) : undefined,
        mutable: false,
        type: pTy,
        scopeRange: { start: fd.span.start, end: fd.body.span.end },
      });
      fnScope.set(p.name, sid);
    });
    walkBlock(fd.body, fnScope);
  };

  for (const decl of mod.parsed.program.declarations) {
    if (decl.kind === 'FnDecl') walkFn(decl);
    else if (decl.kind === 'ImplementDecl') {
      for (const m of decl.methods) walkFn(m);
    }
  }
}

export function findOccurrenceAtOffset(
  index: WorkspaceSymbolIndex,
  file: string,
  offset: number,
): SymbolOccurrence | null {
  const list = index.occurrencesByFile.get(file);
  if (!list) return null;
  let best: SymbolOccurrence | null = null;
  for (const occ of list) {
    if (offset >= occ.range.startOffset && offset <= occ.range.endOffset) {
      if (
        !best ||
        occ.range.endOffset - occ.range.startOffset < best.range.endOffset - best.range.startOffset
      ) {
        best = occ;
      }
    }
  }
  return best;
}

export function getDocumentSymbols(index: WorkspaceSymbolIndex, file: string): DocumentSymbolItem[] {
  const syms = index.byFile.get(file) ?? [];
  return syms
    .filter((s) => !s.scopeRange) // Top-level outline symbols
    .map((s) => ({
      name: s.name,
      kind: s.kind,
      detail: s.detail,
      isPublic: s.isPublic,
      file: s.file,
      range: s.range,
    }));
}

export function getWorkspaceSymbols(
  index: WorkspaceSymbolIndex,
  query = '',
): DocumentSymbolItem[] {
  const q = query.trim().toLowerCase();
  const out: DocumentSymbolItem[] = [];
  for (const s of index.declarations.values()) {
    if (s.scopeRange) continue;
    if (!q || s.name.toLowerCase().includes(q) || (s.signature?.toLowerCase().includes(q) ?? false)) {
      out.push({
        name: s.name,
        kind: s.kind,
        detail: s.detail,
        isPublic: s.isPublic,
        file: s.file,
        range: s.range,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function getReferencesForSymbol(
  index: WorkspaceSymbolIndex,
  checked: CheckedProgram,
  symbolId: string,
): LocationResult[] {
  const occs = index.occurrencesBySymbol.get(symbolId) ?? [];
  return occs.map((o) => {
    const src = checked.graph.modules.get(o.file)?.source ?? '';
    return {
      file: o.file,
      line: o.range.startLine,
      col: o.range.startCol,
      endLine: o.range.endLine,
      endCol: o.range.endCol,
      preview: getLinePreview(src, o.range.startLine),
    };
  });
}
