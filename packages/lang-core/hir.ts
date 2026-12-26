import type {
  Block,
  Expr,
  FnDecl,
  MatchPattern,
  MetaBlockDecl,
  Stmt,
} from './ast';
import type { CheckedModule, CheckedProgram, PermissionUseSite } from './checker';
import type { Diagnostic, SourceSpan } from './diagnostics';
import type { ChoiceType, RecordType, Type } from './types';

export type HirExpr =
  | { kind: 'HirIntLit'; value: number; span: SourceSpan }
  | { kind: 'HirFloatLit'; value: number; span: SourceSpan }
  | { kind: 'HirBoolLit'; value: boolean; span: SourceSpan }
  | { kind: 'HirTextLit'; value: string; span: SourceSpan }
  | { kind: 'HirUnitLit'; span: SourceSpan }
  | { kind: 'HirTemplate'; parts: Array<{ kind: 'text'; value: string } | { kind: 'expr'; expr: HirExpr }>; span: SourceSpan }
  | { kind: 'HirVar'; name: string; span: SourceSpan }
  | { kind: 'HirFnRef'; moduleId: string; name: string; span: SourceSpan }
  | { kind: 'HirExternalRef'; modulePath: string; member: string; span: SourceSpan }
  | { kind: 'HirVariantCtor'; choiceName: string; variant: string; fieldNames: string[]; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirList'; elements: HirExpr[]; mutable: boolean; span: SourceSpan }
  | { kind: 'HirMap'; entries: Array<{ key: HirExpr; value: HirExpr }>; mutable: boolean; span: SourceSpan }
  | { kind: 'HirRecordInit'; typeName: string; fields: Array<{ name: string; value: HirExpr }>; span: SourceSpan }
  | { kind: 'HirRecordWith'; base: HirExpr; updates: Array<{ name: string; value: HirExpr }>; span: SourceSpan }
  | { kind: 'HirUnary'; op: '!' | '-'; numericKind?: 'Int' | 'Float'; operand: HirExpr; span: SourceSpan }
  | { kind: 'HirBinary'; op: string; numericKind?: 'Int' | 'Float'; left: HirExpr; right: HirExpr; span: SourceSpan }
  | { kind: 'HirMember'; object: HirExpr; property: string; span: SourceSpan }
  | { kind: 'HirIndex'; object: HirExpr; index: HirExpr; receiverKind: 'list' | 'map' | 'other'; span: SourceSpan }
  | { kind: 'HirCall'; callee: HirExpr; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirPreludeCall'; namespace: string; method: string; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirCollectionCall'; collectionKind: 'list' | 'map' | 'set' | 'text'; method: string; receiver: HirExpr; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirTraitCall'; targetType: string; method: string; receiver: HirExpr; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirWorkerCall'; workerId: string; args: HirExpr[]; span: SourceSpan }
  | { kind: 'HirAwait'; expr: HirExpr; span: SourceSpan }
  | { kind: 'HirOk'; value?: HirExpr; span: SourceSpan }
  | { kind: 'HirErr'; value: HirExpr; promoteTextToError: boolean; span: SourceSpan }
  | { kind: 'HirSome'; value: HirExpr; span: SourceSpan }
  | { kind: 'HirNone'; span: SourceSpan }
  | { kind: 'HirLambda'; isAsync: boolean; params: string[]; body: HirStmt[]; span: SourceSpan };

export interface HirMatchArm {
  pattern: MatchPattern;
  variantFieldNames?: string[];
  body: HirStmt[];
  span: SourceSpan;
}

export type HirStmt =
  | { kind: 'HirLet'; name: string; mutable: boolean; init?: HirExpr; span: SourceSpan }
  | { kind: 'HirAssign'; target: HirExpr; value: HirExpr; span: SourceSpan }
  | { kind: 'HirIf'; condition: HirExpr; thenBody: HirStmt[]; elseBody?: HirStmt[]; span: SourceSpan }
  | { kind: 'HirMatchStmt'; subject: HirExpr; arms: HirMatchArm[]; span: SourceSpan }
  | { kind: 'HirFor'; binding: string; iterable: HirExpr; body: HirStmt[]; span: SourceSpan }
  | { kind: 'HirWhile'; conditionPrelude: HirStmt[]; condition: HirExpr; body: HirStmt[]; span: SourceSpan }
  | { kind: 'HirReturn'; value?: HirExpr; span: SourceSpan }
  | { kind: 'HirTryFinally'; body: HirStmt[]; finallyBody: HirStmt[]; span: SourceSpan }
  | { kind: 'HirExprStmt'; expr: HirExpr; span: SourceSpan };

export interface HirFn {
  id: string; // `${moduleId}::${name}`
  moduleId: string;
  name: string;
  isPublic: boolean;
  isAsync: boolean;
  isVoidReturn: boolean;
  params: string[];
  body: HirStmt[];
  span: SourceSpan;
}

export interface HirWorkerFn {
  workerId: string;
  moduleId: string;
  name: string;
  params: string[];
  body: HirStmt[];
  span: SourceSpan;
}

export interface HirTraitImpl {
  id: string; // `${targetType}::${method.name}`
  moduleId: string;
  traitName: string;
  targetType: string;
  methodName: string;
  isAsync: boolean;
  params: string[]; // includes 'self' as first param
  body: HirStmt[];
  span: SourceSpan;
}

export interface HirModule {
  id: string;
  source: string;
  metaBlocks: MetaBlockDecl[];
  functions: HirFn[];
  traitImpls: HirTraitImpl[];
}

export interface TreeShakeStats {
  totalFns: number;
  keptFns: number;
  removedFns: number;
  keptStdSymbols: string[];
  keptToolboxSymbols: string[];
}

export interface HirProgram {
  entryId: string;
  orderedModuleIds: string[];
  modules: Map<string, HirModule>;
  workerFns: HirWorkerFn[];
  workerHelperFnIds: Set<string>;
  workerReachableStdSymbols: Set<string>;
  reachableStdSymbols: Set<string>;
  reachableToolboxSymbols: Set<string>;
  permissionUses: PermissionUseSite[];
  diagnostics: Diagnostic[];
  treeShakeStats: TreeShakeStats;
}

export interface LowerOptions {
  /** Whether to run dead-code elimination / call-graph tree shaking (default true) */
  treeShake?: boolean;
  /** Additional root function names in entry module to preserve */
  entryRoots?: string[];
}

export function lowerToHir(checked: CheckedProgram, options: LowerOptions = {}): HirProgram {
  const { treeShake = true, entryRoots } = options;
  let tempCounter = 0;
  const freshTemp = (prefix = '__t') => `${prefix}_${++tempCounter}`;

  const hirModules = new Map<string, HirModule>();
  const workerFns: HirWorkerFn[] = [];
  const workerIdMap = new Map<string, string>(); // `${moduleId}::${name}` -> workerId

  // Pre-register all worker function IDs deterministically across modules
  checked.graph.orderedIds.forEach((modId, modIdx) => {
    const mod = checked.modules.get(modId);
    if (!mod) return;
    for (const decl of mod.parsed.program.declarations) {
      if (decl.kind === 'FnDecl' && decl.isWorker) {
        workerIdMap.set(`${modId}::${decl.name}`, `w${modIdx}_${decl.name}`);
      }
    }
  });

  // Helper to resolve record default fields for any RecordDecl across modules
  const recordDeclMap = new Map<string, Map<string, Expr>>(); // `${moduleId}::${name}` -> fieldName -> defaultExpr
  for (const modId of checked.graph.orderedIds) {
    const mod = checked.modules.get(modId);
    if (!mod) continue;
    for (const decl of mod.parsed.program.declarations) {
      if (decl.kind === 'RecordDecl') {
        const defaults = new Map<string, Expr>();
        for (const f of decl.fields) {
          if (f.defaultValue) defaults.set(f.name, f.defaultValue);
        }
        recordDeclMap.set(`${modId}::${decl.name}`, defaults);
      }
    }
  }

  for (const modId of checked.graph.orderedIds) {
    const mod = checked.modules.get(modId);
    if (!mod) continue;

    // Build quick lookup tables for this module
    const importAliasMap = new Map<string, { resolvedTarget: string; isExternal: boolean }>();
    for (const imp of mod.parsed.imports) {
      importAliasMap.set(imp.decl.alias, {
        resolvedTarget: imp.resolvedTarget,
        isExternal: imp.isExternal,
      });
    }

    const localFnNames = new Set<string>();
    const localVariantMap = new Map<string, { choiceName: string; fieldNames: string[] }>();
    for (const decl of mod.parsed.program.declarations) {
      if (decl.kind === 'FnDecl') localFnNames.add(decl.name);
      if (decl.kind === 'ChoiceDecl') {
        for (const v of decl.variants) {
          localVariantMap.set(v.name, {
            choiceName: decl.name,
            fieldNames: v.fields.map((f) => f.name),
          });
        }
      }
    }

    const lowerBlockToStmts = (
      block: Block,
      localVars: Set<string>,
      returnLastExpr: boolean,
    ): HirStmt[] => {
      const scope = new Set(localVars);
      const stmts = block.statements;
      return lowerStmtSlice(stmts, 0, scope, returnLastExpr);
    };

    const lowerStmtSlice = (
      stmts: Stmt[],
      startIdx: number,
      scope: Set<string>,
      returnLastExpr: boolean,
    ): HirStmt[] => {
      const out: HirStmt[] = [];
      for (let i = startIdx; i < stmts.length; i++) {
        const stmt = stmts[i]!;
        const isLast = i === stmts.length - 1;

        if (stmt.kind === 'DeferStmt') {
          // LIFO defer lowering: wrap all subsequent statements in try { ... } finally { deferBody }
          const rest = lowerStmtSlice(stmts, i + 1, scope, returnLastExpr);
          const finallyBody: HirStmt[] =
            stmt.body.kind === 'Block'
              ? lowerBlockToStmts(stmt.body, scope, false)
              : (() => {
                  const fStmts: HirStmt[] = [];
                  const fExpr = lowerExpr(stmt.body, scope, fStmts);
                  fStmts.push({ kind: 'HirExprStmt', expr: fExpr, span: stmt.body.span });
                  return fStmts;
                })();
          out.push({
            kind: 'HirTryFinally',
            body: rest,
            finallyBody,
            span: stmt.span,
          });
          return out;
        }

        lowerSingleStmt(stmt, scope, out, isLast && returnLastExpr);
      }
      return out;
    };

    const lowerSingleStmt = (
      stmt: Stmt,
      scope: Set<string>,
      out: HirStmt[],
      returnIfExpr: boolean,
    ): void => {
      switch (stmt.kind) {
        case 'LetStmt': {
          const init = lowerExpr(stmt.init, scope, out);
          scope.add(stmt.name);
          out.push({
            kind: 'HirLet',
            name: stmt.name,
            mutable: stmt.mutable,
            init,
            span: stmt.span,
          });
          return;
        }
        case 'AssignStmt': {
          const target = lowerExpr(stmt.target, scope, out);
          const value = lowerExpr(stmt.value, scope, out);
          out.push({ kind: 'HirAssign', target, value, span: stmt.span });
          return;
        }
        case 'IfStmt': {
          const condition = lowerExpr(stmt.condition, scope, out);
          const thenBody = lowerBlockToStmts(stmt.thenBlock, scope, false);
          let elseBody: HirStmt[] | undefined;
          if (stmt.elseBranch) {
            if (stmt.elseBranch.kind === 'Block') {
              elseBody = lowerBlockToStmts(stmt.elseBranch, scope, false);
            } else {
              elseBody = [];
              lowerSingleStmt(stmt.elseBranch, new Set(scope), elseBody, false);
            }
          }
          out.push({ kind: 'HirIf', condition, thenBody, elseBody, span: stmt.span });
          return;
        }
        case 'ForStmt': {
          const iterable = lowerExpr(stmt.iterable, scope, out);
          const innerScope = new Set(scope);
          innerScope.add(stmt.binding);
          const body = lowerBlockToStmts(stmt.body, innerScope, false);
          out.push({ kind: 'HirFor', binding: stmt.binding, iterable, body, span: stmt.span });
          return;
        }
        case 'WhileStmt': {
          const conditionPrelude: HirStmt[] = [];
          const condition = lowerExpr(stmt.condition, scope, conditionPrelude);
          const body = lowerBlockToStmts(stmt.body, scope, false);
          out.push({ kind: 'HirWhile', conditionPrelude, condition, body, span: stmt.span });
          return;
        }
        case 'ReturnStmt': {
          const value = stmt.value ? lowerExpr(stmt.value, scope, out) : undefined;
          out.push({ kind: 'HirReturn', value, span: stmt.span });
          return;
        }
        case 'ExprStmt': {
          const expr = lowerExpr(stmt.expr, scope, out);
          if (returnIfExpr) {
            out.push({ kind: 'HirReturn', value: expr, span: stmt.span });
          } else {
            out.push({ kind: 'HirExprStmt', expr, span: stmt.span });
          }
          return;
        }
        case 'DeferStmt':
          // Handled in lowerStmtSlice
          return;
      }
    };

    const lowerBlockValue = (
      block: Block,
      scope: Set<string>,
    ): { stmts: HirStmt[]; value: HirExpr } => {
      const innerScope = new Set(scope);
      const stmts = block.statements;
      if (stmts.length === 0) {
        return { stmts: [], value: { kind: 'HirUnitLit', span: block.span } };
      }
      const last = stmts[stmts.length - 1]!;
      if (last.kind === 'ExprStmt') {
        const prefix = lowerStmtSlice(stmts.slice(0, -1), 0, innerScope, false);
        const value = lowerExpr(last.expr, innerScope, prefix);
        return { stmts: prefix, value };
      }
      const all = lowerStmtSlice(stmts, 0, innerScope, false);
      return { stmts: all, value: { kind: 'HirUnitLit', span: block.span } };
    };

    const lowerExpr = (expr: Expr, scope: Set<string>, out: HirStmt[]): HirExpr => {
      const exprTy = mod.exprTypes.get(expr);

      switch (expr.kind) {
        case 'IntLiteral':
          return { kind: 'HirIntLit', value: expr.value, span: expr.span };
        case 'FloatLiteral':
          return { kind: 'HirFloatLit', value: expr.value, span: expr.span };
        case 'BoolLiteral':
          return { kind: 'HirBoolLit', value: expr.value, span: expr.span };
        case 'TextLiteral':
          return { kind: 'HirTextLit', value: expr.value, span: expr.span };
        case 'UnitLiteral':
          return { kind: 'HirUnitLit', span: expr.span };
        case 'TemplateExpr':
          return {
            kind: 'HirTemplate',
            parts: expr.parts.map((p) =>
              p.kind === 'text'
                ? { kind: 'text', value: p.value }
                : { kind: 'expr', expr: lowerExpr(p.expr, scope, out) },
            ),
            span: expr.span,
          };
        case 'Identifier': {
          if (!scope.has(expr.name)) {
            if (localVariantMap.has(expr.name)) {
              const v = localVariantMap.get(expr.name)!;
              if (v.fieldNames.length === 0) {
                return {
                  kind: 'HirVariantCtor',
                  choiceName: v.choiceName,
                  variant: expr.name,
                  fieldNames: [],
                  args: [],
                  span: expr.span,
                };
              }
            }
            if (localFnNames.has(expr.name)) {
              return { kind: 'HirFnRef', moduleId: modId, name: expr.name, span: expr.span };
            }
          }
          return { kind: 'HirVar', name: expr.name, span: expr.span };
        }
        case 'ListExpr': {
          const mutable = exprTy?.kind === 'list' ? exprTy.mutable : false;
          return {
            kind: 'HirList',
            elements: expr.elements.map((e) => lowerExpr(e, scope, out)),
            mutable,
            span: expr.span,
          };
        }
        case 'MapExpr': {
          const mutable = exprTy?.kind === 'map' ? exprTy.mutable : false;
          return {
            kind: 'HirMap',
            entries: expr.entries.map((e) => ({
              key: lowerExpr(e.key, scope, out),
              value: lowerExpr(e.value, scope, out),
            })),
            mutable,
            span: expr.span,
          };
        }
        case 'RecordInitExpr': {
          const fields: Array<{ name: string; value: HirExpr }> = [];
          const provided = new Set<string>();
          for (const f of expr.fields) {
            provided.add(f.name);
            fields.push({ name: f.name, value: lowerExpr(f.value, scope, out) });
          }
          // Populate default field values from RecordDecl if omitted
          let recModId = modId;
          if (expr.moduleAlias) {
            const imp = importAliasMap.get(expr.moduleAlias);
            if (imp && !imp.isExternal) recModId = imp.resolvedTarget;
          }
          const defaults = recordDeclMap.get(`${recModId}::${expr.typeName}`);
          if (defaults) {
            for (const [fName, defExpr] of defaults.entries()) {
              if (!provided.has(fName)) {
                fields.push({ name: fName, value: lowerExpr(defExpr, scope, out) });
              }
            }
          }
          return { kind: 'HirRecordInit', typeName: expr.typeName, fields, span: expr.span };
        }
        case 'WithExpr': {
          const base = lowerExpr(expr.base, scope, out);
          const updates = expr.updates.map((u) => ({
            name: u.name,
            value: lowerExpr(u.value, scope, out),
          }));
          return { kind: 'HirRecordWith', base, updates, span: expr.span };
        }
        case 'UnaryExpr': {
          const operand = lowerExpr(expr.operand, scope, out);
          const numericKind =
            expr.op === '-' && exprTy?.kind === 'prim' && (exprTy.name === 'Int' || exprTy.name === 'Float')
              ? exprTy.name
              : undefined;
          return { kind: 'HirUnary', op: expr.op, numericKind, operand, span: expr.span };
        }
        case 'BinaryExpr': {
          // For short-circuiting && and ||, keep right side safe if it has no try-expr prelude
          const left = lowerExpr(expr.left, scope, out);
          const right = lowerExpr(expr.right, scope, out);
          const leftTy = mod.exprTypes.get(expr.left);
          const numericKind =
            leftTy?.kind === 'prim' && (leftTy.name === 'Int' || leftTy.name === 'Float')
              ? leftTy.name
              : undefined;
          return { kind: 'HirBinary', op: expr.op, numericKind, left, right, span: expr.span };
        }
        case 'MemberExpr': {
          // Check if accessing an imported module symbol
          const resolved = mod.resolvedModuleCalls.get(expr);
          if (resolved) {
            const impTarget = checked.modules.get(resolved.modulePath);
            if (impTarget) {
              // Check if imported symbol is a 0-arg choice variant
              for (const ch of impTarget.choices.values()) {
                const vInfo = ch.variants[resolved.member];
                if (vInfo && vInfo.fields.length === 0) {
                  return {
                    kind: 'HirVariantCtor',
                    choiceName: ch.name,
                    variant: vInfo.name,
                    fieldNames: [],
                    args: [],
                    span: expr.span,
                  };
                }
              }
              return {
                kind: 'HirFnRef',
                moduleId: impTarget.id,
                name: resolved.member,
                span: expr.span,
              };
            }
            return {
              kind: 'HirExternalRef',
              modulePath: resolved.modulePath,
              member: resolved.member,
              span: expr.span,
            };
          }
          const object = lowerExpr(expr.object, scope, out);
          return { kind: 'HirMember', object, property: expr.property, span: expr.span };
        }
        case 'IndexExpr': {
          const objTy = mod.exprTypes.get(expr.object);
          const receiverKind =
            objTy?.kind === 'list' ? 'list' : objTy?.kind === 'map' ? 'map' : 'other';
          return {
            kind: 'HirIndex',
            object: lowerExpr(expr.object, scope, out),
            index: lowerExpr(expr.index, scope, out),
            receiverKind,
            span: expr.span,
          };
        }
        case 'CallExpr': {
          // 1. Choice variant constructor call: `Circle(5.0)`
          if (expr.callee.kind === 'Identifier' && !scope.has(expr.callee.name)) {
            const v = localVariantMap.get(expr.callee.name);
            if (v) {
              return {
                kind: 'HirVariantCtor',
                choiceName: v.choiceName,
                variant: expr.callee.name,
                fieldNames: v.fieldNames,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }
            // Direct local worker function call
            const localWorkerId = workerIdMap.get(`${modId}::${expr.callee.name}`);
            if (localWorkerId) {
              return {
                kind: 'HirWorkerCall',
                workerId: localWorkerId,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }
          }

          // 2. Member calls: prelude, collection methods, trait methods, cross-module worker calls
          if (expr.callee.kind === 'MemberExpr') {
            const objTy = mod.exprTypes.get(expr.callee.object);
            const prop = expr.callee.property;

            // Cross-module worker call or imported choice variant constructor call
            const resolved = mod.resolvedModuleCalls.get(expr.callee);
            if (resolved) {
              const targetWorkerId = workerIdMap.get(`${resolved.modulePath}::${resolved.member}`);
              if (targetWorkerId) {
                return {
                  kind: 'HirWorkerCall',
                  workerId: targetWorkerId,
                  args: expr.args.map((a) => lowerExpr(a, scope, out)),
                  span: expr.span,
                };
              }
              const impTarget = checked.modules.get(resolved.modulePath);
              if (impTarget) {
                for (const ch of impTarget.choices.values()) {
                  const vInfo = ch.variants[resolved.member];
                  if (vInfo) {
                    return {
                      kind: 'HirVariantCtor',
                      choiceName: ch.name,
                      variant: vInfo.name,
                      fieldNames: vInfo.fields.map((f) => f.name),
                      args: expr.args.map((a) => lowerExpr(a, scope, out)),
                      span: expr.span,
                    };
                  }
                }
              }
            }

            // Prelude static call: Map.new(), Float.from_int(), Int.parse(), Error.new(), etc.
            if (objTy?.kind === 'module' && objTy.moduleId === 'prelude') {
              const ns = objTy.path.slice('prelude/'.length);
              return {
                kind: 'HirPreludeCall',
                namespace: ns,
                method: prop,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }

            // Collection & Text built-in methods
            if (objTy?.kind === 'list' || objTy?.kind === 'map' || objTy?.kind === 'set') {
              const receiver = lowerExpr(expr.callee.object, scope, out);
              return {
                kind: 'HirCollectionCall',
                collectionKind: objTy.kind,
                method: prop,
                receiver,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }
            if (objTy?.kind === 'prim' && objTy.name === 'Text' && prop === 'len') {
              const receiver = lowerExpr(expr.callee.object, scope, out);
              return {
                kind: 'HirCollectionCall',
                collectionKind: 'text',
                method: 'len',
                receiver,
                args: [],
                span: expr.span,
              };
            }

            // Trait method call on a record or choice (when property is NOT a record field)
            if (objTy?.kind === 'record' && !objTy.fields[prop]) {
              const receiver = lowerExpr(expr.callee.object, scope, out);
              return {
                kind: 'HirTraitCall',
                targetType: objTy.name,
                method: prop,
                receiver,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }
            if (objTy?.kind === 'choice') {
              const receiver = lowerExpr(expr.callee.object, scope, out);
              return {
                kind: 'HirTraitCall',
                targetType: objTy.name,
                method: prop,
                receiver,
                args: expr.args.map((a) => lowerExpr(a, scope, out)),
                span: expr.span,
              };
            }
          }

          const callee = lowerExpr(expr.callee, scope, out);
          const args = expr.args.map((a) => lowerExpr(a, scope, out));
          return { kind: 'HirCall', callee, args, span: expr.span };
        }
        case 'AwaitExpr':
          return {
            kind: 'HirAwait',
            expr: lowerExpr(expr.expr, scope, out),
            span: expr.span,
          };
        case 'TryExpr': {
          // Explicit early-return control flow without exception sentinels!
          const inner = lowerExpr(expr.expr, scope, out);
          const tmpName = freshTemp('__try');
          out.push({
            kind: 'HirLet',
            name: tmpName,
            mutable: false,
            init: inner,
            span: expr.span,
          });
          out.push({
            kind: 'HirIf',
            condition: {
              kind: 'HirBinary',
              op: '==',
              left: {
                kind: 'HirMember',
                object: { kind: 'HirVar', name: tmpName, span: expr.span },
                property: '__tag',
                span: expr.span,
              },
              right: { kind: 'HirTextLit', value: 'Err', span: expr.span },
              span: expr.span,
            },
            thenBody: [
              {
                kind: 'HirReturn',
                value: { kind: 'HirVar', name: tmpName, span: expr.span },
                span: expr.span,
              },
            ],
            span: expr.span,
          });
          return {
            kind: 'HirMember',
            object: { kind: 'HirVar', name: tmpName, span: expr.span },
            property: 'value',
            span: expr.span,
          };
        }
        case 'OkExpr':
          return {
            kind: 'HirOk',
            value: expr.value ? lowerExpr(expr.value, scope, out) : undefined,
            span: expr.span,
          };
        case 'ErrExpr': {
          const valTy = mod.exprTypes.get(expr.value);
          const promoteTextToError =
            exprTy?.kind === 'result' &&
            exprTy.err.kind === 'record' &&
            exprTy.err.name === 'Error' &&
            valTy?.kind === 'prim' &&
            valTy.name === 'Text';
          return {
            kind: 'HirErr',
            value: lowerExpr(expr.value, scope, out),
            promoteTextToError,
            span: expr.span,
          };
        }
        case 'SomeExpr':
          return {
            kind: 'HirSome',
            value: lowerExpr(expr.value, scope, out),
            span: expr.span,
          };
        case 'NoneExpr':
          return { kind: 'HirNone', span: expr.span };
        case 'IfExpr': {
          const condition = lowerExpr(expr.condition, scope, out);
          const resName = freshTemp('__if');
          out.push({ kind: 'HirLet', name: resName, mutable: true, span: expr.span });
          const thenRes = lowerBlockValue(expr.thenBlock, scope);
          const elseRes = lowerBlockValue(expr.elseBlock, scope);
          out.push({
            kind: 'HirIf',
            condition,
            thenBody: [
              ...thenRes.stmts,
              {
                kind: 'HirAssign',
                target: { kind: 'HirVar', name: resName, span: expr.span },
                value: thenRes.value,
                span: expr.span,
              },
            ],
            elseBody: [
              ...elseRes.stmts,
              {
                kind: 'HirAssign',
                target: { kind: 'HirVar', name: resName, span: expr.span },
                value: elseRes.value,
                span: expr.span,
              },
            ],
            span: expr.span,
          });
          return { kind: 'HirVar', name: resName, span: expr.span };
        }
        case 'MatchExpr': {
          const subject = lowerExpr(expr.subject, scope, out);
          const subjTy = mod.exprTypes.get(expr.subject);
          const resName = freshTemp('__match');
          out.push({ kind: 'HirLet', name: resName, mutable: true, span: expr.span });
          const arms: HirMatchArm[] = expr.arms.map((arm) => {
            const armScope = new Set(scope);
            let variantFieldNames: string[] | undefined;
            const p = arm.pattern;
            if (p.kind === 'OkPattern' || p.kind === 'ErrPattern' || p.kind === 'SomePattern') {
              if (p.binding !== '_') armScope.add(p.binding);
            } else if (p.kind === 'WildcardPattern' && p.binding) {
              armScope.add(p.binding);
            } else if (p.kind === 'VariantPattern') {
              for (const b of p.bindings) armScope.add(b);
              if (subjTy?.kind === 'choice') {
                const vInfo = subjTy.variants[p.variant];
                if (vInfo) variantFieldNames = vInfo.fields.map((f) => f.name);
              }
            }
            if (arm.body.kind === 'Block') {
              const res = lowerBlockValue(arm.body, armScope);
              return {
                pattern: p,
                variantFieldNames,
                body: [
                  ...res.stmts,
                  {
                    kind: 'HirAssign',
                    target: { kind: 'HirVar', name: resName, span: arm.span },
                    value: res.value,
                    span: arm.span,
                  },
                ],
                span: arm.span,
              };
            }
            const armStmts: HirStmt[] = [];
            const val = lowerExpr(arm.body, armScope, armStmts);
            armStmts.push({
              kind: 'HirAssign',
              target: { kind: 'HirVar', name: resName, span: arm.span },
              value: val,
              span: arm.span,
            });
            return {
              pattern: p,
              variantFieldNames,
              body: armStmts,
              span: arm.span,
            };
          });
          out.push({ kind: 'HirMatchStmt', subject, arms, span: expr.span });
          return { kind: 'HirVar', name: resName, span: expr.span };
        }
        case 'LambdaExpr': {
          const innerScope = new Set(scope);
          const params = expr.params.map((p) => {
            innerScope.add(p.name);
            return p.name;
          });
          let body: HirStmt[];
          if (expr.body.kind === 'Block') {
            body = lowerBlockToStmts(expr.body, innerScope, true);
          } else {
            const stmts: HirStmt[] = [];
            const val = lowerExpr(expr.body, innerScope, stmts);
            stmts.push({ kind: 'HirReturn', value: val, span: expr.body.span });
            body = stmts;
          }
          return { kind: 'HirLambda', isAsync: expr.isAsync, params, body, span: expr.span };
        }
      }
    };

    const metaBlocks: MetaBlockDecl[] = [];
    const functions: HirFn[] = [];
    const traitImpls: HirTraitImpl[] = [];

    const lowerFnDecl = (fd: FnDecl, isVoid: boolean, extraParam?: string): HirStmt[] => {
      const fnScope = new Set<string>();
      if (extraParam) fnScope.add(extraParam);
      for (const p of fd.params) fnScope.add(p.name);
      return lowerBlockToStmts(fd.body, fnScope, !isVoid);
    };

    for (const decl of mod.parsed.program.declarations) {
      if (decl.kind === 'MetaBlockDecl') {
        metaBlocks.push(decl);
      } else if (decl.kind === 'FnDecl') {
        const fnTy = mod.functions.get(decl.name);
        const isVoid = !decl.returnType || (fnTy?.ret.kind === 'prim' && fnTy.ret.name === 'Void');
        if (decl.isWorker) {
          const workerId = workerIdMap.get(`${modId}::${decl.name}`)!;
          const body = lowerFnDecl(decl, false);
          workerFns.push({
            workerId,
            moduleId: modId,
            name: decl.name,
            params: decl.params.map((p) => p.name),
            body,
            span: decl.span,
          });
        } else {
          const body = lowerFnDecl(decl, isVoid);
          functions.push({
            id: `${modId}::${decl.name}`,
            moduleId: modId,
            name: decl.name,
            isPublic: decl.isPublic,
            isAsync: decl.isAsync,
            isVoidReturn: isVoid,
            params: decl.params.map((p) => p.name),
            body,
            span: decl.span,
          });
        }
      } else if (decl.kind === 'ImplementDecl') {
        for (const m of decl.methods) {
          const isVoid = !m.returnType;
          const params = m.params.map((p) => p.name);
          const body = lowerFnDecl(m, isVoid, 'self');
          traitImpls.push({
            id: `${decl.targetType}::${m.name}`,
            moduleId: modId,
            traitName: decl.traitName,
            targetType: decl.targetType,
            methodName: m.name,
            isAsync: m.isAsync,
            params: params.includes('self') ? params : ['self', ...params],
            body,
            span: m.span,
          });
        }
      }
    }

    hirModules.set(modId, {
      id: modId,
      source: mod.parsed.source,
      metaBlocks,
      functions,
      traitImpls,
    });
  }

  // Call-graph reachability & tree-shaking
  const fnIndex = new Map<string, HirFn>();
  const traitIndex = new Map<string, HirTraitImpl>();
  const workerIndex = new Map<string, HirWorkerFn>();
  for (const mod of hirModules.values()) {
    for (const fn of mod.functions) fnIndex.set(fn.id, fn);
    for (const impl of mod.traitImpls) traitIndex.set(impl.id, impl);
  }
  for (const wf of workerFns) workerIndex.set(wf.workerId, wf);

  const reachableFns = new Set<string>();
  const reachableTraits = new Set<string>();
  const reachableWorkers = new Set<string>();
  const workerHelperFnIds = new Set<string>();
  const workerReachableStdSymbols = new Set<string>();
  const reachableStdSymbols = new Set<string>();
  const reachableToolboxSymbols = new Set<string>();

  const walkExpr = (expr: HirExpr, inWorkerContext: boolean): void => {
    switch (expr.kind) {
      case 'HirFnRef': {
        const id = `${expr.moduleId}::${expr.name}`;
        if (inWorkerContext) workerHelperFnIds.add(id);
        visitFn(id, inWorkerContext);
        return;
      }
      case 'HirExternalRef': {
        const key = `${expr.modulePath}.${expr.member}`;
        if (expr.modulePath.startsWith('std/')) {
          if (inWorkerContext) workerReachableStdSymbols.add(key);
          else reachableStdSymbols.add(key);
        } else if (expr.modulePath.startsWith('toolbox/')) {
          reachableToolboxSymbols.add(key);
        }
        return;
      }
      case 'HirWorkerCall': {
        visitWorker(expr.workerId);
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      }
      case 'HirTraitCall': {
        const tid = `${expr.targetType}::${expr.method}`;
        visitTrait(tid, inWorkerContext);
        walkExpr(expr.receiver, inWorkerContext);
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      }
      case 'HirTemplate':
        for (const p of expr.parts) if (p.kind === 'expr') walkExpr(p.expr, inWorkerContext);
        return;
      case 'HirVariantCtor':
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      case 'HirList':
        for (const e of expr.elements) walkExpr(e, inWorkerContext);
        return;
      case 'HirMap':
        for (const e of expr.entries) {
          walkExpr(e.key, inWorkerContext);
          walkExpr(e.value, inWorkerContext);
        }
        return;
      case 'HirRecordInit':
        for (const f of expr.fields) walkExpr(f.value, inWorkerContext);
        return;
      case 'HirRecordWith':
        walkExpr(expr.base, inWorkerContext);
        for (const u of expr.updates) walkExpr(u.value, inWorkerContext);
        return;
      case 'HirUnary':
        walkExpr(expr.operand, inWorkerContext);
        return;
      case 'HirBinary':
        walkExpr(expr.left, inWorkerContext);
        walkExpr(expr.right, inWorkerContext);
        return;
      case 'HirMember':
        walkExpr(expr.object, inWorkerContext);
        return;
      case 'HirIndex':
        walkExpr(expr.object, inWorkerContext);
        walkExpr(expr.index, inWorkerContext);
        return;
      case 'HirCall':
        walkExpr(expr.callee, inWorkerContext);
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      case 'HirPreludeCall':
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      case 'HirCollectionCall':
        walkExpr(expr.receiver, inWorkerContext);
        for (const a of expr.args) walkExpr(a, inWorkerContext);
        return;
      case 'HirAwait':
        walkExpr(expr.expr, inWorkerContext);
        return;
      case 'HirOk':
        if (expr.value) walkExpr(expr.value, inWorkerContext);
        return;
      case 'HirErr':
      case 'HirSome':
        walkExpr(expr.value, inWorkerContext);
        return;
      case 'HirLambda':
        walkStmts(expr.body, inWorkerContext);
        return;
      default:
        return;
    }
  };

  const walkStmts = (stmts: HirStmt[], inWorkerContext: boolean): void => {
    for (const s of stmts) {
      switch (s.kind) {
        case 'HirLet':
          if (s.init) walkExpr(s.init, inWorkerContext);
          break;
        case 'HirAssign':
          walkExpr(s.target, inWorkerContext);
          walkExpr(s.value, inWorkerContext);
          break;
        case 'HirIf':
          walkExpr(s.condition, inWorkerContext);
          walkStmts(s.thenBody, inWorkerContext);
          if (s.elseBody) walkStmts(s.elseBody, inWorkerContext);
          break;
        case 'HirMatchStmt':
          walkExpr(s.subject, inWorkerContext);
          for (const arm of s.arms) walkStmts(arm.body, inWorkerContext);
          break;
        case 'HirFor':
          walkExpr(s.iterable, inWorkerContext);
          walkStmts(s.body, inWorkerContext);
          break;
        case 'HirWhile':
          walkStmts(s.conditionPrelude, inWorkerContext);
          walkExpr(s.condition, inWorkerContext);
          walkStmts(s.body, inWorkerContext);
          break;
        case 'HirReturn':
          if (s.value) walkExpr(s.value, inWorkerContext);
          break;
        case 'HirTryFinally':
          walkStmts(s.body, inWorkerContext);
          walkStmts(s.finallyBody, inWorkerContext);
          break;
        case 'HirExprStmt':
          walkExpr(s.expr, inWorkerContext);
          break;
      }
    }
  };

  const visitedWorkerHelper = new Set<string>();
  const visitFn = (id: string, inWorkerContext: boolean): void => {
    if (inWorkerContext) {
      if (visitedWorkerHelper.has(id)) return;
      visitedWorkerHelper.add(id);
      workerHelperFnIds.add(id);
    } else {
      if (reachableFns.has(id)) return;
    }
    reachableFns.add(id);
    const fn = fnIndex.get(id);
    if (fn) walkStmts(fn.body, inWorkerContext);
  };

  const visitTrait = (id: string, inWorkerContext: boolean): void => {
    if (reachableTraits.has(id)) return;
    reachableTraits.add(id);
    const impl = traitIndex.get(id);
    if (impl) walkStmts(impl.body, inWorkerContext);
  };

  const visitWorker = (workerId: string): void => {
    if (reachableWorkers.has(workerId)) return;
    reachableWorkers.add(workerId);
    const wf = workerIndex.get(workerId);
    if (wf) walkStmts(wf.body, true);
  };

  const totalFns = fnIndex.size + workerIndex.size;

  if (treeShake) {
    const entryMod = hirModules.get(checked.graph.entryId);
    if (entryMod) {
      const hasMain = entryMod.functions.some((f) => f.name === 'main');
      if (entryRoots && entryRoots.length > 0) {
        for (const r of entryRoots) visitFn(`${entryMod.id}::${r}`, false);
      } else if (hasMain) {
        visitFn(`${entryMod.id}::main`, false);
      } else {
        // Library mode: keep all pub functions in entry module (or all functions if none are pub)
        const pubFns = entryMod.functions.filter((f) => f.isPublic);
        const roots = pubFns.length > 0 ? pubFns : entryMod.functions;
        for (const f of roots) visitFn(f.id, false);
        for (const wf of workerFns) {
          if (wf.moduleId === entryMod.id) visitWorker(wf.workerId);
        }
      }
    }

    // Prune unreachable declarations
    for (const mod of hirModules.values()) {
      mod.functions = mod.functions.filter((f) => reachableFns.has(f.id));
      mod.traitImpls = mod.traitImpls.filter((t) => reachableTraits.has(t.id));
    }
  } else {
    for (const id of fnIndex.keys()) visitFn(id, false);
    for (const id of traitIndex.keys()) visitTrait(id, false);
    for (const wid of workerIndex.keys()) visitWorker(wid);
  }

  const finalWorkers = treeShake
    ? workerFns.filter((w) => reachableWorkers.has(w.workerId))
    : workerFns;

  const keptFns =
    [...hirModules.values()].reduce((acc, m) => acc + m.functions.length, 0) + finalWorkers.length;

  return {
    entryId: checked.graph.entryId,
    orderedModuleIds: checked.graph.orderedIds,
    modules: hirModules,
    workerFns: finalWorkers,
    workerHelperFnIds,
    workerReachableStdSymbols,
    reachableStdSymbols,
    reachableToolboxSymbols,
    permissionUses: checked.permissionUses,
    diagnostics: checked.diagnostics,
    treeShakeStats: {
      totalFns,
      keptFns,
      removedFns: Math.max(0, totalFns - keptFns),
      keptStdSymbols: [...new Set([...reachableStdSymbols, ...workerReachableStdSymbols])].sort(),
      keptToolboxSymbols: [...reachableToolboxSymbols].sort(),
    },
  };
}
