import type {
  Block,
  ChoiceDecl,
  Expr,
  FnDecl,
  ImplementDecl,
  RecordDecl,
  Stmt,
  TraitDecl,
  TypeExpr,
} from './ast';
import type { Diagnostic, SourceSpan } from './diagnostics';
import type { ModuleGraph, ParsedModule } from './module-graph';
import {
  formatType,
  isAssignable,
  isSerializable,
  T_ANY_VALUE,
  T_BOOL,
  T_BYTES,
  T_ERROR,
  T_FLOAT,
  T_INT,
  T_LOOM_ERROR,
  T_TEXT,
  T_VOID,
  tList,
  tMap,
  tOption,
  tResult,
  tSet,
  tTask,
  type ChoiceType,
  type ChoiceVariantInfo,
  type FnType,
  type ModuleExportEntry,
  type ModuleNamespaceType,
  type ModuleSignature,
  type RecordType,
  type TraitType,
  type Type,
} from './types';

export interface PermissionUseSite {
  permission: string;
  modulePath: string;
  member: string;
  firstStringArg?: string;
  span: SourceSpan;
}

export interface CheckedModule {
  id: string;
  parsed: ParsedModule;
  exports: Record<string, ModuleExportEntry>;
  records: Map<string, RecordType>;
  choices: Map<string, ChoiceType>;
  traits: Map<string, TraitType>;
  functions: Map<string, FnType>;
  traitImpls: Map<string, Set<string>>; // targetTypeName -> Set<traitName>
  exprTypes: WeakMap<Expr, Type>;
  /** Tracks which external/local module a MemberExpr or Identifier resolves to */
  resolvedModuleCalls: WeakMap<Expr, { modulePath: string; member: string }>;
}

export interface CheckedProgram {
  graph: ModuleGraph;
  modules: Map<string, CheckedModule>;
  permissionUses: PermissionUseSite[];
  diagnostics: Diagnostic[];
}

interface Binding {
  type: Type;
  mutable: boolean;
  /** Propagates required permission if a toolbox function was aliased (`let f = storage.set`) */
  requiredPermission?: string;
  modulePath?: string;
  memberName?: string;
}

const MUTATING_LIST_METHODS = new Set(['push', 'pop', 'clear', 'set']);
const MUTATING_MAP_METHODS = new Set(['set', 'remove', 'clear']);
const MUTATING_SET_METHODS = new Set(['add', 'remove', 'clear']);

export function checkModuleGraph(
  graph: ModuleGraph,
  externalModules: Map<string, ModuleSignature>,
): CheckedProgram {
  const checkedModules = new Map<string, CheckedModule>();
  const permissionUses: PermissionUseSite[] = [];
  const diagnostics: Diagnostic[] = [...graph.diagnostics];

  // Global trait implementation registry: "moduleId::TypeName" or "TypeName" -> Set<traitName>
  const globalTraitImpls = new Map<string, Set<string>>();
  // Built-in Comparable types
  for (const prim of ['Int', 'Float', 'Text', 'Bool']) {
    globalTraitImpls.set(prim, new Set(['Comparable']));
  }

  for (const modId of graph.orderedIds) {
    const parsed = graph.modules.get(modId);
    if (!parsed) continue;

    const exprTypes = new WeakMap<Expr, Type>();
    const resolvedModuleCalls = new WeakMap<Expr, { modulePath: string; member: string }>();
    const records = new Map<string, RecordType>();
    const choices = new Map<string, ChoiceType>();
    const traits = new Map<string, TraitType>();
    const functions = new Map<string, FnType>();
    const traitImpls = new Map<string, Set<string>>();
    const exports: Record<string, ModuleExportEntry> = {};
    const imports = new Map<string, ModuleNamespaceType>();

    // Populate imported namespaces from already-checked local modules or external signatures
    for (const imp of parsed.imports) {
      if (imp.isExternal) {
        const sig = externalModules.get(imp.resolvedTarget);
        if (sig) {
          imports.set(imp.decl.alias, {
            kind: 'module',
            moduleId: sig.path,
            path: sig.path,
            exports: sig.exports,
          });
        }
      } else {
        const depMod = checkedModules.get(imp.resolvedTarget);
        if (depMod) {
          imports.set(imp.decl.alias, {
            kind: 'module',
            moduleId: depMod.id,
            path: imp.decl.path,
            exports: depMod.exports,
          });
        }
      }
    }

    const resolveTypeExpr = (
      te: TypeExpr | undefined,
      typeParamScope: Map<string, { name: string; bound?: string }> = new Map(),
    ): Type => {
      if (!te) return T_VOID;
      if (te.kind === 'OptionalType') {
        return tOption(resolveTypeExpr(te.inner, typeParamScope));
      }
      if (te.kind === 'FnTypeExpr') {
        return {
          kind: 'fn',
          params: te.params.map((p) => resolveTypeExpr(p, typeParamScope)),
          ret: resolveTypeExpr(te.ret, typeParamScope),
          isAsync: te.isAsync,
        };
      }

      // Module-qualified type: `currency.Money`
      if (te.moduleAlias) {
        const ns = imports.get(te.moduleAlias);
        if (!ns) {
          diagnostics.push({
            code: 'E203',
            severity: 'error',
            message: `Unknown module alias "${te.moduleAlias}".`,
            span: te.span,
          });
          return T_ERROR;
        }
        const entry = ns.exports[te.name];
        if (!entry) {
          diagnostics.push({
            code: 'E203',
            severity: 'error',
            message: `Type "${te.name}" does not exist in module "${ns.path}".`,
            span: te.span,
          });
          return T_ERROR;
        }
        if (!entry.isPublic) {
          diagnostics.push({
            code: 'E207',
            severity: 'error',
            message: `Type "${te.name}" in module "${ns.path}" is private.`,
            span: te.span,
            hint: `Mark "${te.name}" with \`pub\` to export it.`,
          });
          return T_ERROR;
        }
        if (entry.type.kind === 'opaque' && te.typeArgs && te.typeArgs.length > 0) {
          const resolvedArgs = te.typeArgs.map((a) => resolveTypeExpr(a, typeParamScope));
          return { ...entry.type, typeArgs: resolvedArgs };
        }
        return entry.type;
      }

      const tp = typeParamScope.get(te.name);
      if (tp) return { kind: 'typeParam', name: tp.name, bound: tp.bound };

      switch (te.name) {
        case 'Int':
          return T_INT;
        case 'Float':
          return T_FLOAT;
        case 'Text':
          return T_TEXT;
        case 'Bool':
          return T_BOOL;
        case 'Bytes':
          return T_BYTES;
        case 'Void':
          return T_VOID;
        case 'Error':
          return T_LOOM_ERROR;
        case 'AnyValue':
          return T_ANY_VALUE;
        case 'List':
          return tList(resolveTypeExpr(te.typeArgs?.[0], typeParamScope), false);
        case 'MutList':
          return tList(resolveTypeExpr(te.typeArgs?.[0], typeParamScope), true);
        case 'Map':
          return tMap(
            resolveTypeExpr(te.typeArgs?.[0], typeParamScope),
            resolveTypeExpr(te.typeArgs?.[1], typeParamScope),
            false,
          );
        case 'MutMap':
          return tMap(
            resolveTypeExpr(te.typeArgs?.[0], typeParamScope),
            resolveTypeExpr(te.typeArgs?.[1], typeParamScope),
            true,
          );
        case 'Set':
          return tSet(resolveTypeExpr(te.typeArgs?.[0], typeParamScope), false);
        case 'MutSet':
          return tSet(resolveTypeExpr(te.typeArgs?.[0], typeParamScope), true);
        case 'Option':
          return tOption(resolveTypeExpr(te.typeArgs?.[0], typeParamScope));
        case 'Result':
          return tResult(
            resolveTypeExpr(te.typeArgs?.[0], typeParamScope),
            te.typeArgs?.[1] ? resolveTypeExpr(te.typeArgs[1], typeParamScope) : T_LOOM_ERROR,
          );
        case 'Task':
          if (!te.typeArgs && records.has('Task')) return records.get('Task')!;
          if (!te.typeArgs && choices.has('Task')) return choices.get('Task')!;
          return tTask(resolveTypeExpr(te.typeArgs?.[0], typeParamScope));
      }

      if (records.has(te.name)) return records.get(te.name)!;
      if (choices.has(te.name)) return choices.get(te.name)!;
      if (traits.has(te.name)) return traits.get(te.name)!;

      diagnostics.push({
        code: 'E205',
        severity: 'error',
        message: `Unknown type "${te.name}".`,
        span: te.span,
      });
      return T_ERROR;
    };

    // Pass 1a: Register nominal type shells (records, choices, traits) so they can reference each other
    const recordDecls: RecordDecl[] = [];
    const choiceDecls: ChoiceDecl[] = [];
    const traitDecls: TraitDecl[] = [];
    const implDecls: ImplementDecl[] = [];
    const fnDecls: FnDecl[] = [];
    const seenNames = new Set<string>();

    for (const decl of parsed.program.declarations) {
      if (decl.kind === 'RecordDecl') {
        if (seenNames.has(decl.name)) {
          diagnostics.push({ code: 'E201', severity: 'error', message: `Duplicate declaration "${decl.name}".`, span: decl.span });
          continue;
        }
        seenNames.add(decl.name);
        recordDecls.push(decl);
        records.set(decl.name, { kind: 'record', moduleId: modId, name: decl.name, fields: {}, requiredFields: [] });
      } else if (decl.kind === 'ChoiceDecl') {
        if (seenNames.has(decl.name)) {
          diagnostics.push({ code: 'E201', severity: 'error', message: `Duplicate declaration "${decl.name}".`, span: decl.span });
          continue;
        }
        seenNames.add(decl.name);
        choiceDecls.push(decl);
        choices.set(decl.name, { kind: 'choice', moduleId: modId, name: decl.name, variants: {} });
      } else if (decl.kind === 'TraitDecl') {
        if (seenNames.has(decl.name)) {
          diagnostics.push({ code: 'E201', severity: 'error', message: `Duplicate declaration "${decl.name}".`, span: decl.span });
          continue;
        }
        seenNames.add(decl.name);
        traitDecls.push(decl);
        traits.set(decl.name, { kind: 'trait', moduleId: modId, name: decl.name, methods: {} });
      } else if (decl.kind === 'ImplementDecl') {
        implDecls.push(decl);
      } else if (decl.kind === 'FnDecl') {
        if (seenNames.has(decl.name)) {
          diagnostics.push({ code: 'E202', severity: 'error', message: `Duplicate function "${decl.name}".`, span: decl.span });
          continue;
        }
        seenNames.add(decl.name);
        fnDecls.push(decl);
      }
    }

    // Pass 1b: Populate field/variant/method types
    for (const rd of recordDecls) {
      const rec = records.get(rd.name)!;
      const tpScope = new Map(rd.typeParams.map((tp) => [tp.name, tp]));
      for (const f of rd.fields) {
        rec.fields[f.name] = resolveTypeExpr(f.typeExpr, tpScope);
        if (!f.defaultValue) rec.requiredFields.push(f.name);
      }
      exports[rd.name] = { kind: 'record', isPublic: rd.isPublic, type: rec };
    }

    // Map choice variant names -> parent ChoiceType for constructor calls
    const variantConstructors = new Map<string, { choice: ChoiceType; variant: ChoiceVariantInfo }>();
    for (const cd of choiceDecls) {
      const ch = choices.get(cd.name)!;
      const tpScope = new Map(cd.typeParams.map((tp) => [tp.name, tp]));
      for (const v of cd.variants) {
        const info: ChoiceVariantInfo = {
          name: v.name,
          fields: v.fields.map((f) => ({ name: f.name, type: resolveTypeExpr(f.typeExpr, tpScope) })),
        };
        ch.variants[v.name] = info;
        variantConstructors.set(v.name, { choice: ch, variant: info });
        if (cd.isPublic) {
          exports[v.name] = {
            kind: 'value',
            isPublic: true,
            type:
              info.fields.length === 0
                ? ch
                : {
                    kind: 'fn',
                    params: info.fields.map((f) => f.type),
                    ret: ch,
                    isAsync: false,
                  },
          };
        }
      }
      exports[cd.name] = { kind: 'choice', isPublic: cd.isPublic, type: ch };
    }

    for (const td of traitDecls) {
      const tr = traits.get(td.name)!;
      for (const m of td.methods) {
        tr.methods[m.name] = {
          kind: 'fn',
          params: m.params
            .filter((p) => p.name !== 'self')
            .map((p) => resolveTypeExpr(p.typeExpr)),
          ret: resolveTypeExpr(m.returnType),
          isAsync: m.isAsync,
        };
      }
      exports[td.name] = { kind: 'trait', isPublic: td.isPublic, type: tr };
    }

    for (const fd of fnDecls) {
      const tpScope = new Map(fd.typeParams.map((tp) => [tp.name, tp]));
      const paramTypes = fd.params.map((p) => {
        if (!p.typeExpr) {
          diagnostics.push({
            code: 'E312',
            severity: 'error',
            message: `Parameter "${p.name}" of function "${fd.name}" requires an explicit type annotation.`,
            span: p.span,
          });
          return T_ERROR;
        }
        return resolveTypeExpr(p.typeExpr, tpScope);
      });
      const retType = resolveTypeExpr(fd.returnType, tpScope);

      // Worker function boundary serializability check (ADR-014)
      if (fd.isWorker) {
        for (let i = 0; i < paramTypes.length; i++) {
          if (!isSerializable(paramTypes[i]!)) {
            diagnostics.push({
              code: 'E313',
              severity: 'error',
              message: `Worker function "${fd.name}" parameter "${fd.params[i]!.name}" has non-serializable type ${formatType(paramTypes[i]!)}.`,
              span: fd.params[i]!.span,
              why: 'Toolbox executes worker functions in an isolated iframe using JSON-serializable messages.',
            });
          }
        }
        if (!isSerializable(retType)) {
          diagnostics.push({
            code: 'E313',
            severity: 'error',
            message: `Worker function "${fd.name}" return type ${formatType(retType)} is not serializable.`,
            span: fd.returnType?.span ?? fd.span,
          });
        }
      }

      const fnType: FnType = {
        kind: 'fn',
        params: paramTypes,
        ret: fd.isWorker ? tResult(retType, T_LOOM_ERROR) : retType,
        isAsync: fd.isAsync || fd.isWorker,
        isWorker: fd.isWorker,
        typeParams: fd.typeParams.map((tp) => ({ name: tp.name, bound: tp.bound })),
      };
      functions.set(fd.name, fnType);
      exports[fd.name] = { kind: 'fn', isPublic: fd.isPublic, type: fnType };
    }

    // Pass 1c: Validate `implement Trait for Type`
    for (const impl of implDecls) {
      const trait = traits.get(impl.traitName);
      if (!trait) {
        diagnostics.push({
          code: 'E205',
          severity: 'error',
          message: `Unknown trait "${impl.traitName}".`,
          span: impl.span,
        });
        continue;
      }
      const target = records.get(impl.targetType) ?? choices.get(impl.targetType);
      if (!target) {
        diagnostics.push({
          code: 'E205',
          severity: 'error',
          message: `Cannot implement trait "${impl.traitName}" for unknown type "${impl.targetType}".`,
          span: impl.span,
        });
        continue;
      }
      const implMap = new Map(impl.methods.map((m) => [m.name, m]));
      for (const [mName, sig] of Object.entries(trait.methods)) {
        const provided = implMap.get(mName);
        if (!provided) {
          diagnostics.push({
            code: 'E315',
            severity: 'error',
            message: `Implementation of trait "${impl.traitName}" for "${impl.targetType}" is missing required method "${mName}".`,
            span: impl.span,
          });
          continue;
        }
        const providedRet = resolveTypeExpr(provided.returnType);
        if (!isAssignable(sig.ret, providedRet)) {
          diagnostics.push({
            code: 'E316',
            severity: 'error',
            message: `Method "${mName}" in \`implement ${impl.traitName} for ${impl.targetType}\` returns ${formatType(providedRet)}, expected ${formatType(sig.ret)}.`,
            span: provided.span,
          });
        }
      }
      if (!traitImpls.has(impl.targetType)) traitImpls.set(impl.targetType, new Set());
      traitImpls.get(impl.targetType)!.add(impl.traitName);
      if (!globalTraitImpls.has(impl.targetType)) globalTraitImpls.set(impl.targetType, new Set());
      globalTraitImpls.get(impl.targetType)!.add(impl.traitName);
    }

    interface CheckContext {
      enclosingReturn: Type;
      inAsync: boolean;
      inWorker: boolean;
      typeParams: Map<string, { name: string; bound?: string }>;
    }

    const recordPermission = (
      perm: string | undefined,
      modulePath: string | undefined,
      member: string | undefined,
      span: SourceSpan,
      firstStringArg?: string,
      inWorker?: boolean,
    ) => {
      if (inWorker && modulePath?.startsWith('toolbox/')) {
        diagnostics.push({
          code: 'E310',
          severity: 'error',
          message: `Worker functions cannot access "${modulePath}.${member || ''}".`,
          span,
          why: 'Toolbox worker sandboxes run without access to window.Toolbox or DOM APIs.',
        });
        return;
      }
      if (perm) {
        permissionUses.push({
          permission: perm,
          modulePath: modulePath || 'toolbox',
          member: member || 'call',
          firstStringArg,
          span,
        });
      }
    };

    const checkBlock = (block: Block, parentScope: Map<string, Binding>, ctx: CheckContext): Type => {
      const scope = new Map(parentScope);
      let lastType: Type = T_VOID;
      for (const stmt of block.statements) {
        lastType = checkStmt(stmt, scope, ctx);
      }
      return lastType;
    };

    const checkStmt = (stmt: Stmt, scope: Map<string, Binding>, ctx: CheckContext): Type => {
      switch (stmt.kind) {
        case 'LetStmt': {
          const annotated = stmt.typeExpr ? resolveTypeExpr(stmt.typeExpr, ctx.typeParams) : undefined;
          const inferred = checkExpr(stmt.init, scope, ctx, annotated);
          if (annotated && !isAssignable(annotated, inferred)) {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Type mismatch for "${stmt.name}": expected ${formatType(annotated)}, got ${formatType(inferred)}.`,
              span: stmt.init.span,
            });
          }
          // Track symbol-level permission aliasing (e.g. `let save = storage.set`)
          let requiredPermission: string | undefined;
          let modulePath: string | undefined;
          let memberName: string | undefined;
          if (inferred.kind === 'fn' && inferred.requiredPermission) {
            requiredPermission = inferred.requiredPermission;
            modulePath = inferred.modulePath;
            memberName = inferred.memberName;
          } else if (stmt.init.kind === 'Identifier') {
            const orig = scope.get(stmt.init.name);
            if (orig?.requiredPermission) {
              requiredPermission = orig.requiredPermission;
              modulePath = orig.modulePath;
              memberName = orig.memberName;
            }
          }
          scope.set(stmt.name, {
            type: annotated ?? inferred,
            mutable: stmt.mutable,
            requiredPermission,
            modulePath,
            memberName,
          });
          return T_VOID;
        }

        case 'AssignStmt': {
          if (stmt.target.kind === 'Identifier') {
            const b = scope.get(stmt.target.name);
            if (!b) {
              diagnostics.push({
                code: 'E203',
                severity: 'error',
                message: `Unknown variable "${stmt.target.name}".`,
                span: stmt.target.span,
              });
            } else if (!b.mutable) {
              diagnostics.push({
                code: 'E302',
                severity: 'error',
                message: `Cannot assign to immutable binding "${stmt.target.name}".`,
                span: stmt.span,
                why: 'Bindings declared with `let` are immutable by default.',
                hint: `Declare "${stmt.target.name}" with \`var\` if it needs reassignment.`,
              });
            } else {
              const valTy = checkExpr(stmt.value, scope, ctx, b.type);
              if (!isAssignable(b.type, valTy)) {
                diagnostics.push({
                  code: 'E301',
                  severity: 'error',
                  message: `Cannot assign ${formatType(valTy)} to "${stmt.target.name}" of type ${formatType(b.type)}.`,
                  span: stmt.value.span,
                });
              }
            }
          } else if (stmt.target.kind === 'MemberExpr') {
            const objTy = checkExpr(stmt.target.object, scope, ctx);
            checkExpr(stmt.value, scope, ctx);
            if (objTy.kind === 'record') {
              diagnostics.push({
                code: 'E302',
                severity: 'error',
                message: `Cannot mutate field "${stmt.target.property}" of immutable record "${objTy.name}".`,
                span: stmt.span,
                why: 'Loom records are immutable values.',
                hint: `Create an updated copy with \`record with { ${stmt.target.property}: ... }\`.`,
              });
            } else if (objTy.kind !== 'error') {
              diagnostics.push({
                code: 'E302',
                severity: 'error',
                message: `Cannot assign to member "${stmt.target.property}" on ${formatType(objTy)}.`,
                span: stmt.span,
              });
            }
          } else if (stmt.target.kind === 'IndexExpr') {
            const objTy = checkExpr(stmt.target.object, scope, ctx);
            const idxTy = checkExpr(stmt.target.index, scope, ctx);
            const valTy = checkExpr(stmt.value, scope, ctx);
            if (objTy.kind === 'list') {
              if (!objTy.mutable) {
                diagnostics.push({
                  code: 'E314',
                  severity: 'error',
                  message: `Cannot assign by index on read-only ${formatType(objTy)}.`,
                  span: stmt.span,
                  hint: 'Use `MutList<T>` or `.to_mutable()` when mutating list elements.',
                });
              } else {
                if (!isAssignable(T_INT, idxTy)) {
                  diagnostics.push({
                    code: 'E301',
                    severity: 'error',
                    message: `List index must be Int, got ${formatType(idxTy)}.`,
                    span: stmt.target.index.span,
                  });
                }
                if (!isAssignable(objTy.elem, valTy)) {
                  diagnostics.push({
                    code: 'E301',
                    severity: 'error',
                    message: `Cannot assign ${formatType(valTy)} to element of ${formatType(objTy)}.`,
                    span: stmt.value.span,
                  });
                }
              }
            } else if (objTy.kind === 'map') {
              diagnostics.push({
                code: 'E314',
                severity: 'error',
                message: objTy.mutable
                  ? `Use \`map.set(key, value)\` instead of index assignment on ${formatType(objTy)}.`
                  : `Cannot assign by index on read-only ${formatType(objTy)}.`,
                span: stmt.span,
              });
            } else if (objTy.kind !== 'error') {
              diagnostics.push({
                code: 'E302',
                severity: 'error',
                message: `Invalid assignment target of type ${formatType(objTy)}.`,
                span: stmt.target.span,
              });
            }
          } else {
            diagnostics.push({
              code: 'E302',
              severity: 'error',
              message: 'Invalid assignment target.',
              span: stmt.target.span,
            });
            checkExpr(stmt.target, scope, ctx);
            checkExpr(stmt.value, scope, ctx);
          }
          return T_VOID;
        }

        case 'DeferStmt': {
          if (stmt.body.kind === 'Block') checkBlock(stmt.body, scope, ctx);
          else checkExpr(stmt.body, scope, ctx);
          return T_VOID;
        }

        case 'IfStmt': {
          const cTy = checkExpr(stmt.condition, scope, ctx, T_BOOL);
          if (!isAssignable(T_BOOL, cTy)) {
            diagnostics.push({
              code: 'E303',
              severity: 'error',
              message: `Condition in \`if\` must be Bool, got ${formatType(cTy)}.`,
              span: stmt.condition.span,
            });
          }
          checkBlock(stmt.thenBlock, scope, ctx);
          if (stmt.elseBranch) {
            if (stmt.elseBranch.kind === 'Block') checkBlock(stmt.elseBranch, scope, ctx);
            else checkStmt(stmt.elseBranch, scope, ctx);
          }
          return T_VOID;
        }

        case 'ForStmt': {
          const iterTy = checkExpr(stmt.iterable, scope, ctx);
          let elemTy: Type = T_ERROR;
          if (iterTy.kind === 'list' || iterTy.kind === 'set') {
            elemTy = iterTy.elem;
          } else if (iterTy.kind !== 'error') {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Cannot iterate over value of type ${formatType(iterTy)}.`,
              span: stmt.iterable.span,
              hint: '`for ... in` supports List<T> and Set<T>.',
            });
          }
          const inner = new Map(scope);
          inner.set(stmt.binding, { type: elemTy, mutable: false });
          checkBlock(stmt.body, inner, ctx);
          return T_VOID;
        }

        case 'WhileStmt': {
          const cTy = checkExpr(stmt.condition, scope, ctx, T_BOOL);
          if (!isAssignable(T_BOOL, cTy)) {
            diagnostics.push({
              code: 'E303',
              severity: 'error',
              message: `Condition in \`while\` must be Bool, got ${formatType(cTy)}.`,
              span: stmt.condition.span,
            });
          }
          checkBlock(stmt.body, scope, ctx);
          return T_VOID;
        }

        case 'ReturnStmt': {
          const valTy = stmt.value ? checkExpr(stmt.value, scope, ctx, ctx.enclosingReturn) : T_VOID;
          if (!isAssignable(ctx.enclosingReturn, valTy)) {
            diagnostics.push({
              code: 'E305',
              severity: 'error',
              message: `Return type mismatch: expected ${formatType(ctx.enclosingReturn)}, got ${formatType(valTy)}.`,
              span: stmt.span,
            });
          }
          return valTy;
        }

        case 'ExprStmt':
          return checkExpr(stmt.expr, scope, ctx);
      }
    };

    const checkExpr = (
      expr: Expr,
      scope: Map<string, Binding>,
      ctx: CheckContext,
      expected?: Type,
    ): Type => {
      const ty = checkExprInner(expr, scope, ctx, expected);
      exprTypes.set(expr, ty);
      return ty;
    };

    const checkExprInner = (
      expr: Expr,
      scope: Map<string, Binding>,
      ctx: CheckContext,
      expected?: Type,
    ): Type => {
      switch (expr.kind) {
        case 'IntLiteral': {
          if (!Number.isSafeInteger(expr.value)) {
            diagnostics.push({
              code: 'E318',
              severity: 'error',
              message: `Integer literal ${expr.value} exceeds safe Int bounds (±${Number.MAX_SAFE_INTEGER}).`,
              span: expr.span,
            });
          }
          return T_INT;
        }
        case 'FloatLiteral':
          return T_FLOAT;
        case 'BoolLiteral':
          return T_BOOL;
        case 'TextLiteral':
          return T_TEXT;
        case 'UnitLiteral':
          return T_VOID;
        case 'TemplateExpr': {
          for (const part of expr.parts) {
            if (part.kind === 'expr') checkExpr(part.expr, scope, ctx);
          }
          return T_TEXT;
        }
        case 'Identifier': {
          const local = scope.get(expr.name);
          if (local) return local.type;
          if (expr.name === 'print') {
            return { kind: 'fn', params: [T_ANY_VALUE], ret: T_VOID, isAsync: false };
          }
          // Built-in prelude constructors/namespaces: Map, MutList, MutMap, MutSet, Int, Float, Error
          if (['Map', 'MutList', 'MutMap', 'MutSet', 'Int', 'Float', 'Error'].includes(expr.name)) {
            return { kind: 'module', moduleId: 'prelude', path: `prelude/${expr.name}`, exports: {} };
          }
          const ns = imports.get(expr.name);
          if (ns) return ns;
          const fn = functions.get(expr.name);
          if (fn) return fn;
          const variantCtor = variantConstructors.get(expr.name);
          if (variantCtor) {
            if (variantCtor.variant.fields.length === 0) return variantCtor.choice;
            return {
              kind: 'fn',
              params: variantCtor.variant.fields.map((f) => f.type),
              ret: variantCtor.choice,
              isAsync: false,
            };
          }
          diagnostics.push({
            code: 'E203',
            severity: 'error',
            message: `Unknown identifier "${expr.name}".`,
            span: expr.span,
            hint: 'Declare it with `let`/`var`, or import its module with `use`.',
          });
          return T_ERROR;
        }
        case 'ListExpr': {
          const wantMutable = expected?.kind === 'list' ? expected.mutable : false;
          if (expr.elements.length === 0) {
            const elem = expected?.kind === 'list' ? expected.elem : T_ANY_VALUE;
            return tList(elem, wantMutable);
          }
          const expectedElem = expected?.kind === 'list' ? expected.elem : undefined;
          const firstTy = checkExpr(expr.elements[0]!, scope, ctx, expectedElem);
          const elemTarget = expectedElem ?? firstTy;
          for (let i = 1; i < expr.elements.length; i++) {
            const elTy = checkExpr(expr.elements[i]!, scope, ctx, elemTarget);
            if (!isAssignable(elemTarget, elTy)) {
              diagnostics.push({
                code: 'E306',
                severity: 'error',
                message: `List element type mismatch: expected ${formatType(elemTarget)}, got ${formatType(elTy)}.`,
                span: expr.elements[i]!.span,
              });
            }
          }
          return tList(expectedElem ?? firstTy, wantMutable);
        }
        case 'MapExpr': {
          const wantMutable = expected?.kind === 'map' ? expected.mutable : false;
          if (expr.entries.length === 0) {
            const k = expected?.kind === 'map' ? expected.key : T_TEXT;
            const v = expected?.kind === 'map' ? expected.val : T_ANY_VALUE;
            return tMap(k, v, wantMutable);
          }
          const kTy = checkExpr(expr.entries[0]!.key, scope, ctx);
          const vTy = checkExpr(expr.entries[0]!.value, scope, ctx);
          for (let i = 1; i < expr.entries.length; i++) {
            const ek = checkExpr(expr.entries[i]!.key, scope, ctx, kTy);
            const ev = checkExpr(expr.entries[i]!.value, scope, ctx, vTy);
            if (!isAssignable(kTy, ek)) {
              diagnostics.push({
                code: 'E306',
                severity: 'error',
                message: `Map key type mismatch: expected ${formatType(kTy)}, got ${formatType(ek)}.`,
                span: expr.entries[i]!.key.span,
              });
            }
            if (!isAssignable(vTy, ev)) {
              diagnostics.push({
                code: 'E306',
                severity: 'error',
                message: `Map value type mismatch: expected ${formatType(vTy)}, got ${formatType(ev)}.`,
                span: expr.entries[i]!.value.span,
              });
            }
          }
          return tMap(kTy, vTy, wantMutable);
        }
        case 'RecordInitExpr': {
          let rec: RecordType | undefined;
          if (expr.moduleAlias) {
            const ns = imports.get(expr.moduleAlias);
            const exp = ns?.exports[expr.typeName];
            if (!ns || !exp) {
              diagnostics.push({
                code: 'E205',
                severity: 'error',
                message: `Unknown record "${expr.moduleAlias}.${expr.typeName}".`,
                span: expr.span,
              });
              return T_ERROR;
            }
            if (!exp.isPublic) {
              diagnostics.push({
                code: 'E207',
                severity: 'error',
                message: `Record "${expr.typeName}" in "${ns.path}" is private.`,
                span: expr.span,
              });
              return T_ERROR;
            }
            if (exp.type.kind === 'record') rec = exp.type;
          } else {
            rec = expr.typeName === 'Error' ? T_LOOM_ERROR : records.get(expr.typeName);
          }

          if (!rec) {
            diagnostics.push({
              code: 'E205',
              severity: 'error',
              message: `Unknown record type "${expr.typeName}".`,
              span: expr.span,
            });
            return T_ERROR;
          }

          const provided = new Set<string>();
          for (const f of expr.fields) {
            provided.add(f.name);
            const expectedFieldTy = rec.fields[f.name];
            const valTy = checkExpr(f.value, scope, ctx, expectedFieldTy);
            if (!expectedFieldTy) {
              diagnostics.push({
                code: 'E307',
                severity: 'error',
                message: `Record "${rec.name}" has no field named "${f.name}".`,
                span: f.span,
              });
            } else if (!isAssignable(expectedFieldTy, valTy)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Field "${f.name}" on "${rec.name}" expects ${formatType(expectedFieldTy)}, got ${formatType(valTy)}.`,
                span: f.value.span,
              });
            }
          }
          for (const req of rec.requiredFields) {
            if (!provided.has(req)) {
              diagnostics.push({
                code: 'E307',
                severity: 'error',
                message: `Missing required field "${req}" on record "${rec.name}".`,
                span: expr.span,
              });
            }
          }
          return rec;
        }
        case 'WithExpr': {
          const baseTy = checkExpr(expr.base, scope, ctx);
          if (baseTy.kind !== 'record') {
            if (baseTy.kind !== 'error') {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `\`with\` copy-update requires a record value, got ${formatType(baseTy)}.`,
                span: expr.base.span,
              });
            }
            return T_ERROR;
          }
          for (const upd of expr.updates) {
            const expectedFieldTy = baseTy.fields[upd.name];
            const valTy = checkExpr(upd.value, scope, ctx, expectedFieldTy);
            if (!expectedFieldTy) {
              diagnostics.push({
                code: 'E307',
                severity: 'error',
                message: `Record "${baseTy.name}" has no field named "${upd.name}".`,
                span: upd.span,
              });
            } else if (!isAssignable(expectedFieldTy, valTy)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Field "${upd.name}" expects ${formatType(expectedFieldTy)}, got ${formatType(valTy)}.`,
                span: upd.value.span,
              });
            }
          }
          return baseTy;
        }
        case 'UnaryExpr': {
          const inner = checkExpr(expr.operand, scope, ctx);
          if (expr.op === '!') {
            if (!isAssignable(T_BOOL, inner)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Operator \`!\` requires Bool, got ${formatType(inner)}.`,
                span: expr.span,
              });
            }
            return T_BOOL;
          }
          if (inner.kind === 'prim' && (inner.name === 'Int' || inner.name === 'Float')) return inner;
          if (inner.kind !== 'error') {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Unary \`-\` requires Int or Float, got ${formatType(inner)}.`,
              span: expr.span,
            });
          }
          return T_ERROR;
        }
        case 'BinaryExpr': {
          const l = checkExpr(expr.left, scope, ctx);
          const r = checkExpr(expr.right, scope, ctx);
          if (l.kind === 'error' || r.kind === 'error') return T_ERROR;

          if (expr.op === '??') {
            if (l.kind === 'option') {
              if (!isAssignable(l.inner, r)) {
                diagnostics.push({
                  code: 'E301',
                  severity: 'error',
                  message: `Fallback in \`??\` expects ${formatType(l.inner)}, got ${formatType(r)}.`,
                  span: expr.right.span,
                });
              }
              return l.inner;
            }
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Left side of \`??\` must be an Option (T?), got ${formatType(l)}.`,
              span: expr.left.span,
            });
            return T_ERROR;
          }

          if (expr.op === '&&' || expr.op === '||') {
            if (!isAssignable(T_BOOL, l) || !isAssignable(T_BOOL, r)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Logical operator \`${expr.op}\` requires Bool operands, got ${formatType(l)} and ${formatType(r)}.`,
                span: expr.span,
              });
            }
            return T_BOOL;
          }

          if (expr.op === '==' || expr.op === '!=') {
            if (!isAssignable(l, r) && !isAssignable(r, l)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Cannot compare ${formatType(l)} and ${formatType(r)} with \`${expr.op}\`.`,
                span: expr.span,
              });
            }
            return T_BOOL;
          }

          if (['<', '>', '<=', '>='].includes(expr.op)) {
            const validPrim =
              l.kind === 'prim' &&
              r.kind === 'prim' &&
              l.name === r.name &&
              (l.name === 'Int' || l.name === 'Float' || l.name === 'Text');
            if (!validPrim) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Cannot order ${formatType(l)} and ${formatType(r)} with \`${expr.op}\`.`,
                span: expr.span,
                hint: 'Numeric comparisons require matching Int or Float types (no implicit Int-to-Float conversion).',
              });
            }
            return T_BOOL;
          }

          if (expr.op === '+' && l.kind === 'prim' && l.name === 'Text' && r.kind === 'prim' && r.name === 'Text') {
            return T_TEXT;
          }

          // Strict numeric arithmetic (ADR-003): Int op Int -> Int; Float op Float -> Float; NO Int op Float
          if (
            l.kind === 'prim' &&
            r.kind === 'prim' &&
            l.name === r.name &&
            (l.name === 'Int' || l.name === 'Float')
          ) {
            return l;
          }

          diagnostics.push({
            code: 'E301',
            severity: 'error',
            message: `Operator \`${expr.op}\` cannot be applied to ${formatType(l)} and ${formatType(r)}.`,
            span: expr.span,
            why: 'Loom prohibits implicit Int-to-Float and string-to-number coercion.',
            hint:
              l.kind === 'prim' &&
              r.kind === 'prim' &&
              (l.name === 'Int' || l.name === 'Float') &&
              (r.name === 'Int' || r.name === 'Float')
                ? 'Convert explicitly with `Float.from_int(...)` or `Int.truncate(...)`.'
                : 'Use `"${expr}"` interpolation for building strings.',
          });
          return T_ERROR;
        }
        case 'MemberExpr': {
          const objTy = checkExpr(expr.object, scope, ctx);
          if (objTy.kind === 'error') return T_ERROR;

          // Prelude namespace static helpers (Map.new, MutList.new, Float.from_int, Int.round, etc.)
          if (objTy.kind === 'module' && objTy.moduleId === 'prelude') {
            const ns = objTy.path.slice('prelude/'.length);
            if (ns === 'Map' && expr.property === 'new') {
              const k = expected?.kind === 'map' ? expected.key : T_TEXT;
              const v = expected?.kind === 'map' ? expected.val : T_ANY_VALUE;
              return { kind: 'fn', params: [], ret: tMap(k, v, false), isAsync: false };
            }
            if (ns === 'MutMap' && expr.property === 'new') {
              const k = expected?.kind === 'map' ? expected.key : T_TEXT;
              const v = expected?.kind === 'map' ? expected.val : T_ANY_VALUE;
              return { kind: 'fn', params: [], ret: tMap(k, v, true), isAsync: false };
            }
            if (ns === 'MutList' && expr.property === 'new') {
              const el = expected?.kind === 'list' ? expected.elem : T_ANY_VALUE;
              return { kind: 'fn', params: [], ret: tList(el, true), isAsync: false };
            }
            if (ns === 'MutList' && expr.property === 'from') {
              return {
                kind: 'fn',
                params: [tList(T_ANY_VALUE, false)],
                ret: tList(T_ANY_VALUE, true),
                isAsync: false,
              };
            }
            if (ns === 'MutSet' && expr.property === 'new') {
              const el = expected?.kind === 'set' ? expected.elem : T_ANY_VALUE;
              return { kind: 'fn', params: [], ret: tSet(el, true), isAsync: false };
            }
            if (ns === 'Float' && expr.property === 'from_int') {
              return { kind: 'fn', params: [T_INT], ret: T_FLOAT, isAsync: false };
            }
            if (ns === 'Float' && expr.property === 'parse') {
              return { kind: 'fn', params: [T_TEXT], ret: tResult(T_FLOAT), isAsync: false };
            }
            if (ns === 'Int' && (expr.property === 'truncate' || expr.property === 'round' || expr.property === 'floor' || expr.property === 'ceil')) {
              return { kind: 'fn', params: [T_FLOAT], ret: T_INT, isAsync: false };
            }
            if (ns === 'Int' && expr.property === 'parse') {
              return { kind: 'fn', params: [T_TEXT], ret: tResult(T_INT), isAsync: false };
            }
            if (ns === 'Int' && expr.property === 'checked_div') {
              return { kind: 'fn', params: [T_INT, T_INT], ret: tOption(T_INT), isAsync: false };
            }
            if (ns === 'Error' && expr.property === 'new') {
              return { kind: 'fn', params: [T_TEXT, T_TEXT], ret: T_LOOM_ERROR, isAsync: false };
            }
          }

          // Imported module member
          if (objTy.kind === 'module') {
            const entry = objTy.exports[expr.property];
            if (!entry) {
              diagnostics.push({
                code: 'E203',
                severity: 'error',
                message: `Module "${objTy.path}" has no member "${expr.property}".`,
                span: expr.span,
              });
              return T_ERROR;
            }
            if (!entry.isPublic) {
              diagnostics.push({
                code: 'E207',
                severity: 'error',
                message: `Symbol "${expr.property}" in module "${objTy.path}" is private.`,
                span: expr.span,
                hint: `Mark "${expr.property}" with \`pub\` to export it.`,
              });
              return T_ERROR;
            }
            resolvedModuleCalls.set(expr, { modulePath: objTy.moduleId, member: expr.property });
            // Record symbol-level permission even if merely referenced / aliased (ADR-015)!
            if (entry.requiredPermission || (ctx.inWorker && objTy.path.startsWith('toolbox/'))) {
              recordPermission(
                entry.requiredPermission,
                objTy.path,
                expr.property,
                expr.span,
                undefined,
                ctx.inWorker,
              );
            }
            if (entry.type.kind === 'fn' && entry.requiredPermission) {
              return {
                ...entry.type,
                requiredPermission: entry.requiredPermission,
                modulePath: objTy.path,
                memberName: expr.property,
              };
            }
            return entry.type;
          }

          // Record field or implemented trait method
          if (objTy.kind === 'record') {
            const fTy = objTy.fields[expr.property];
            if (fTy) return fTy;
            const impls = globalTraitImpls.get(objTy.name);
            if (impls) {
              for (const trName of impls) {
                const tr = traits.get(trName);
                if (tr?.methods[expr.property]) return tr.methods[expr.property]!;
              }
            }
            diagnostics.push({
              code: 'E307',
              severity: 'error',
              message: `Record "${objTy.name}" has no field or method "${expr.property}".`,
              span: expr.span,
            });
            return T_ERROR;
          }

          // Choice implemented trait method
          if (objTy.kind === 'choice') {
            const impls = globalTraitImpls.get(objTy.name);
            if (impls) {
              for (const trName of impls) {
                const tr = traits.get(trName);
                if (tr?.methods[expr.property]) return tr.methods[expr.property]!;
              }
            }
            diagnostics.push({
              code: 'E307',
              severity: 'error',
              message: `Choice "${objTy.name}" has no method "${expr.property}".`,
              span: expr.span,
            });
            return T_ERROR;
          }

          // Collection methods — strictly enforcing read-only vs mutable (ADR-005)!
          if (objTy.kind === 'list') {
            if (expr.property === 'len') return { kind: 'fn', params: [], ret: T_INT, isAsync: false };
            if (expr.property === 'get') return { kind: 'fn', params: [T_INT], ret: tOption(objTy.elem), isAsync: false };
            if (expr.property === 'contains') return { kind: 'fn', params: [objTy.elem], ret: T_BOOL, isAsync: false };
            if (expr.property === 'to_mutable') return { kind: 'fn', params: [], ret: tList(objTy.elem, true), isAsync: false };
            if (expr.property === 'to_readonly') return { kind: 'fn', params: [], ret: tList(objTy.elem, false), isAsync: false };
            if (MUTATING_LIST_METHODS.has(expr.property)) {
              if (!objTy.mutable) {
                diagnostics.push({
                  code: 'E314',
                  severity: 'error',
                  message: `Cannot call mutating method "${expr.property}" on read-only ${formatType(objTy)}.`,
                  span: expr.span,
                  why: 'Collections are read-only by default (ADR-005); binding mutability (`var`) is distinct from collection mutability.',
                  hint: 'Use `MutList.new()` or `.to_mutable()` when mutation is required.',
                });
                return T_ERROR;
              }
              if (expr.property === 'push') return { kind: 'fn', params: [objTy.elem], ret: T_VOID, isAsync: false };
              if (expr.property === 'pop') return { kind: 'fn', params: [], ret: tOption(objTy.elem), isAsync: false };
              if (expr.property === 'clear') return { kind: 'fn', params: [], ret: T_VOID, isAsync: false };
              if (expr.property === 'set') return { kind: 'fn', params: [T_INT, objTy.elem], ret: T_VOID, isAsync: false };
            }
          }

          if (objTy.kind === 'map') {
            if (expr.property === 'len') return { kind: 'fn', params: [], ret: T_INT, isAsync: false };
            if (expr.property === 'get') return { kind: 'fn', params: [objTy.key], ret: tOption(objTy.val), isAsync: false };
            if (expr.property === 'has') return { kind: 'fn', params: [objTy.key], ret: T_BOOL, isAsync: false };
            if (expr.property === 'keys') return { kind: 'fn', params: [], ret: tList(objTy.key, false), isAsync: false };
            if (expr.property === 'to_mutable') return { kind: 'fn', params: [], ret: tMap(objTy.key, objTy.val, true), isAsync: false };
            if (MUTATING_MAP_METHODS.has(expr.property)) {
              if (!objTy.mutable) {
                diagnostics.push({
                  code: 'E314',
                  severity: 'error',
                  message: `Cannot call mutating method "${expr.property}" on read-only ${formatType(objTy)}.`,
                  span: expr.span,
                  why: 'Maps are read-only by default (ADR-005).',
                  hint: 'Use `MutMap.new()` or `.to_mutable()` when mutation is required.',
                });
                return T_ERROR;
              }
              if (expr.property === 'set') return { kind: 'fn', params: [objTy.key, objTy.val], ret: T_VOID, isAsync: false };
              if (expr.property === 'remove') return { kind: 'fn', params: [objTy.key], ret: T_BOOL, isAsync: false };
              if (expr.property === 'clear') return { kind: 'fn', params: [], ret: T_VOID, isAsync: false };
            }
          }

          if (objTy.kind === 'set') {
            if (expr.property === 'len') return { kind: 'fn', params: [], ret: T_INT, isAsync: false };
            if (expr.property === 'has') return { kind: 'fn', params: [objTy.elem], ret: T_BOOL, isAsync: false };
            if (MUTATING_SET_METHODS.has(expr.property)) {
              if (!objTy.mutable) {
                diagnostics.push({
                  code: 'E314',
                  severity: 'error',
                  message: `Cannot call mutating method "${expr.property}" on read-only ${formatType(objTy)}.`,
                  span: expr.span,
                  hint: 'Use `MutSet.new()` when mutation is required.',
                });
                return T_ERROR;
              }
              if (expr.property === 'add') return { kind: 'fn', params: [objTy.elem], ret: T_VOID, isAsync: false };
              if (expr.property === 'remove') return { kind: 'fn', params: [objTy.elem], ret: T_BOOL, isAsync: false };
              if (expr.property === 'clear') return { kind: 'fn', params: [], ret: T_VOID, isAsync: false };
            }
          }

          if (objTy.kind === 'prim' && objTy.name === 'Text') {
            if (expr.property === 'len') return { kind: 'fn', params: [], ret: T_INT, isAsync: false };
          }

          // Opaque handle methods (e.g. State<T>.get/set/update/subscribe, Subscription.dispose, Regex)
          if (objTy.kind === 'opaque' && objTy.methods) {
            const mSig = objTy.methods[expr.property];
            if (mSig) {
              // Substitute type param `T` with objTy.typeArgs[0] if present
              const tArg = objTy.typeArgs?.[0];
              if (tArg) {
                const subOpaque = (t: Type): Type => {
                  if (t.kind === 'typeParam' && t.name === 'T') return tArg;
                  if (t.kind === 'list') return tList(subOpaque(t.elem), t.mutable);
                  if (t.kind === 'option') return tOption(subOpaque(t.inner));
                  if (t.kind === 'result') return tResult(subOpaque(t.ok), subOpaque(t.err));
                  if (t.kind === 'fn') return { ...t, params: t.params.map(subOpaque), ret: subOpaque(t.ret) };
                  if (t.kind === 'opaque' && t.typeArgs) return { ...t, typeArgs: t.typeArgs.map(subOpaque) };
                  return t;
                };
                return {
                  ...mSig,
                  params: mSig.params.map(subOpaque),
                  ret: subOpaque(mSig.ret),
                };
              }
              return mSig;
            }
          }

          diagnostics.push({
            code: 'E307',
            severity: 'error',
            message: `Type ${formatType(objTy)} has no member "${expr.property}".`,
            span: expr.span,
          });
          return T_ERROR;
        }
        case 'IndexExpr': {
          const objTy = checkExpr(expr.object, scope, ctx);
          const idxTy = checkExpr(expr.index, scope, ctx);
          if (objTy.kind === 'list') {
            if (!isAssignable(T_INT, idxTy)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `List index must be Int, got ${formatType(idxTy)}.`,
                span: expr.index.span,
              });
            }
            return objTy.elem;
          }
          if (objTy.kind === 'map') {
            if (!isAssignable(objTy.key, idxTy)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Map key expects ${formatType(objTy.key)}, got ${formatType(idxTy)}.`,
                span: expr.index.span,
              });
            }
            return tOption(objTy.val);
          }
          if (objTy.kind !== 'error') {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Type ${formatType(objTy)} cannot be indexed.`,
              span: expr.span,
            });
          }
          return T_ERROR;
        }
        case 'CallExpr': {
          const calleeTy = checkExpr(expr.callee, scope, ctx, expected);
          if (calleeTy.kind === 'error') return T_ERROR;
          if (calleeTy.kind !== 'fn') {
            diagnostics.push({
              code: 'E304',
              severity: 'error',
              message: `Cannot call value of non-function type ${formatType(calleeTy)}.`,
              span: expr.callee.span,
            });
            return T_ERROR;
          }

          // Capture string-literal or static TemplateExpr origin prefix for network origin checking (`net.get("https://...")`)
          let firstStrArg: string | undefined;
          if (expr.args[0]?.kind === 'TextLiteral') {
            firstStrArg = expr.args[0].value;
          } else if (expr.args[0]?.kind === 'TemplateExpr') {
            const p0 = expr.args[0].parts[0];
            if (p0?.kind === 'text' && /^https?:\/\/[^/\s]+/i.test(p0.value)) {
              firstStrArg = p0.value;
            }
          }
          if (calleeTy.requiredPermission) {
            recordPermission(
              calleeTy.requiredPermission,
              calleeTy.modulePath,
              calleeTy.memberName,
              expr.span,
              firstStrArg,
              ctx.inWorker,
            );
          } else if (expr.callee.kind === 'Identifier') {
            const b = scope.get(expr.callee.name);
            if (b?.requiredPermission) {
              recordPermission(
                b.requiredPermission,
                b.modulePath,
                b.memberName,
                expr.span,
                firstStrArg,
                ctx.inWorker,
              );
            }
          }

          const minArgs = calleeTy.minParams ?? calleeTy.params.length;
          if (expr.args.length < minArgs || expr.args.length > calleeTy.params.length) {
            diagnostics.push({
              code: 'E304',
              severity: 'error',
              message: `Expected ${minArgs === calleeTy.params.length ? minArgs : `${minArgs}..${calleeTy.params.length}`} argument(s), got ${expr.args.length}.`,
              span: expr.span,
            });
          }

          // Bind generic type params recursively (explicit call typeArgs + expected return type + arguments)
          const boundTypes = new Map<string, Type>();
          if (expr.typeArgs && calleeTy.typeParams) {
            calleeTy.typeParams.forEach((tp, i) => {
              const explicit = expr.typeArgs?.[i];
              if (explicit) {
                boundTypes.set(tp.name, resolveTypeExpr(explicit, ctx.typeParams));
              }
            });
          }
          const bindTypeParams = (pattern: Type, actual: Type, span: SourceSpan): void => {
            if (actual.kind === 'error' || actual.kind === 'anyValue') return;
            if (pattern.kind === 'typeParam') {
              const prev = boundTypes.get(pattern.name);
              if (!prev) {
                boundTypes.set(pattern.name, actual);
                if (pattern.bound) {
                  const typeKey =
                    actual.kind === 'prim' || actual.kind === 'record' || actual.kind === 'choice'
                      ? actual.name
                      : '';
                  if (typeKey && !globalTraitImpls.get(typeKey)?.has(pattern.bound)) {
                    diagnostics.push({
                      code: 'E317',
                      severity: 'error',
                      message: `Type ${formatType(actual)} does not implement required trait bound "${pattern.bound}".`,
                      span,
                    });
                  }
                }
              } else if (!isAssignable(prev, actual)) {
                diagnostics.push({
                  code: 'E304',
                  severity: 'error',
                  message: `Generic argument mismatch: expected ${formatType(prev)}, got ${formatType(actual)}.`,
                  span,
                });
              }
              return;
            }
            if (pattern.kind === 'list' && actual.kind === 'list') {
              bindTypeParams(pattern.elem, actual.elem, span);
            } else if (pattern.kind === 'set' && actual.kind === 'set') {
              bindTypeParams(pattern.elem, actual.elem, span);
            } else if (pattern.kind === 'map' && actual.kind === 'map') {
              bindTypeParams(pattern.key, actual.key, span);
              bindTypeParams(pattern.val, actual.val, span);
            } else if (pattern.kind === 'option' && actual.kind === 'option') {
              bindTypeParams(pattern.inner, actual.inner, span);
            } else if (pattern.kind === 'result' && actual.kind === 'result') {
              bindTypeParams(pattern.ok, actual.ok, span);
              bindTypeParams(pattern.err, actual.err, span);
            } else if (pattern.kind === 'task' && actual.kind === 'task') {
              bindTypeParams(pattern.inner, actual.inner, span);
            } else if (pattern.kind === 'opaque' && actual.kind === 'opaque' && pattern.typeArgs && actual.typeArgs) {
              pattern.typeArgs.forEach((pa, i) => {
                if (actual.typeArgs![i]) bindTypeParams(pa, actual.typeArgs![i]!, span);
              });
            } else if (pattern.kind === 'fn' && actual.kind === 'fn') {
              pattern.params.forEach((pp, i) => {
                if (actual.params[i]) bindTypeParams(pp, actual.params[i]!, span);
              });
              bindTypeParams(pattern.ret, actual.ret, span);
            }
          };

          const subst = (t: Type): Type => {
            if (t.kind === 'typeParam') return boundTypes.get(t.name) ?? t;
            if (t.kind === 'list') return tList(subst(t.elem), t.mutable);
            if (t.kind === 'map') return tMap(subst(t.key), subst(t.val), t.mutable);
            if (t.kind === 'set') return tSet(subst(t.elem), t.mutable);
            if (t.kind === 'option') return tOption(subst(t.inner));
            if (t.kind === 'result') return tResult(subst(t.ok), subst(t.err));
            if (t.kind === 'task') return tTask(subst(t.inner));
            if (t.kind === 'opaque' && t.typeArgs) {
              return { ...t, typeArgs: t.typeArgs.map(subst) };
            }
            if (t.kind === 'fn') {
              return { ...t, params: t.params.map(subst), ret: subst(t.ret) };
            }
            return t;
          };

          if (expected && calleeTy.typeParams && calleeTy.typeParams.length > 0) {
            const expectedRet =
              calleeTy.isAsync && expected.kind === 'task' ? expected.inner : expected;
            bindTypeParams(calleeTy.ret, expectedRet, expr.span);
          }

          expr.args.forEach((arg, idx) => {
            const rawParamTy = calleeTy.params[idx];
            const expectedParamTy = rawParamTy ? subst(rawParamTy) : undefined;
            const argTy = checkExpr(arg, scope, ctx, expectedParamTy);
            if (rawParamTy) {
              bindTypeParams(rawParamTy, argTy, arg.span);
              const resolvedParamTy = subst(rawParamTy);
              if (!isAssignable(resolvedParamTy, argTy)) {
                diagnostics.push({
                  code: 'E304',
                  severity: 'error',
                  message: `Argument ${idx + 1} expects ${formatType(resolvedParamTy)}, got ${formatType(argTy)}.`,
                  span: arg.span,
                });
              }
            }
          });

          const resolvedRet = subst(calleeTy.ret);
          return calleeTy.isAsync ? tTask(resolvedRet) : resolvedRet;
        }
        case 'AwaitExpr': {
          if (!ctx.inAsync) {
            diagnostics.push({
              code: 'E309',
              severity: 'error',
              message: '`await` can only be used inside an `async fn`.',
              span: expr.span,
              hint: 'Mark the enclosing function with `async fn`.',
            });
          }
          const inner = checkExpr(expr.expr, scope, ctx);
          if (inner.kind === 'task') return inner.inner;
          return inner;
        }
        case 'TryExpr': {
          if (ctx.enclosingReturn.kind !== 'result' && ctx.enclosingReturn.kind !== 'error') {
            diagnostics.push({
              code: 'E308',
              severity: 'error',
              message: 'The `?` operator can only be used inside functions returning `Result<T, E>`.',
              span: expr.span,
              why: '`?` propagates `Err(e)` via early return.',
            });
          }
          const inner = checkExpr(expr.expr, scope, ctx);
          if (inner.kind === 'result') return inner.ok;
          if (inner.kind !== 'error') {
            diagnostics.push({
              code: 'E308',
              severity: 'error',
              message: `The \`?\` operator requires a Result<T, E>, got ${formatType(inner)}.`,
              span: expr.span,
            });
          }
          return T_ERROR;
        }
        case 'OkExpr': {
          const expectedOk = expected?.kind === 'result' ? expected.ok : undefined;
          const expectedErr = expected?.kind === 'result' ? expected.err : T_LOOM_ERROR;
          const valTy = expr.value ? checkExpr(expr.value, scope, ctx, expectedOk) : T_VOID;
          return tResult(valTy, expectedErr);
        }
        case 'ErrExpr': {
          const expectedOk = expected?.kind === 'result' ? expected.ok : T_VOID;
          const expectedErr = expected?.kind === 'result' ? expected.err : undefined;
          const valTy = checkExpr(expr.value, scope, ctx, expectedErr);
          // Ergonomic: Err("msg") promotes to canonical Error when expected error is Error (ADR-011)
          if (expectedErr === T_LOOM_ERROR && valTy.kind === 'prim' && valTy.name === 'Text') {
            return tResult(expectedOk, T_LOOM_ERROR);
          }
          return tResult(expectedOk, valTy);
        }
        case 'SomeExpr': {
          const inner = checkExpr(expr.value, scope, ctx, expected?.kind === 'option' ? expected.inner : undefined);
          return tOption(inner);
        }
        case 'NoneExpr': {
          const inner = expected?.kind === 'option' ? expected.inner : T_ANY_VALUE;
          return tOption(inner);
        }
        case 'IfExpr': {
          const cTy = checkExpr(expr.condition, scope, ctx, T_BOOL);
          if (!isAssignable(T_BOOL, cTy)) {
            diagnostics.push({
              code: 'E303',
              severity: 'error',
              message: `Condition in \`if\` expression must be Bool, got ${formatType(cTy)}.`,
              span: expr.condition.span,
            });
          }
          const tTy = checkBlock(expr.thenBlock, scope, ctx);
          const eTy = checkBlock(expr.elseBlock, scope, ctx);
          if (!isAssignable(tTy, eTy) && !isAssignable(eTy, tTy)) {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Branches of \`if\` expression have incompatible types: ${formatType(tTy)} vs ${formatType(eTy)}.`,
              span: expr.span,
            });
          }
          return tTy;
        }
        case 'MatchExpr': {
          const subjTy = checkExpr(expr.subject, scope, ctx);
          let hasWildcard = false;
          const coveredVariants = new Set<string>();
          let armResultTy: Type | undefined;

          for (const arm of expr.arms) {
            const armScope = new Map(scope);
            const p = arm.pattern;
            if (p.kind === 'WildcardPattern') {
              hasWildcard = true;
              if (p.binding) armScope.set(p.binding, { type: subjTy, mutable: false });
            } else if (p.kind === 'OkPattern') {
              coveredVariants.add('Ok');
              const okTy = subjTy.kind === 'result' ? subjTy.ok : T_ERROR;
              if (p.binding !== '_') armScope.set(p.binding, { type: okTy, mutable: false });
            } else if (p.kind === 'ErrPattern') {
              coveredVariants.add('Err');
              const errTy = subjTy.kind === 'result' ? subjTy.err : T_ERROR;
              armScope.set(p.binding, { type: errTy, mutable: false });
            } else if (p.kind === 'SomePattern') {
              coveredVariants.add('Some');
              const innerTy = subjTy.kind === 'option' ? subjTy.inner : T_ERROR;
              armScope.set(p.binding, { type: innerTy, mutable: false });
            } else if (p.kind === 'NonePattern') {
              coveredVariants.add('None');
            } else if (p.kind === 'VariantPattern') {
              coveredVariants.add(p.variant);
              if (subjTy.kind === 'choice') {
                const vInfo = subjTy.variants[p.variant];
                if (!vInfo) {
                  diagnostics.push({
                    code: 'E311',
                    severity: 'error',
                    message: `Choice "${subjTy.name}" has no variant "${p.variant}".`,
                    span: arm.span,
                  });
                } else {
                  p.bindings.forEach((bName, bIdx) => {
                    const fTy = vInfo.fields[bIdx]?.type ?? T_ERROR;
                    armScope.set(bName, { type: fTy, mutable: false });
                  });
                }
              }
            } else if (p.kind === 'LiteralPattern' && typeof p.value === 'boolean') {
              coveredVariants.add(String(p.value));
            }

            const bodyTy =
              arm.body.kind === 'Block'
                ? checkBlock(arm.body, armScope, ctx)
                : checkExpr(arm.body, armScope, ctx, armResultTy ?? expected);
            if (!armResultTy) armResultTy = bodyTy;
          }

          // Exhaustiveness check (E311)
          if (!hasWildcard) {
            const missing: string[] = [];
            if (subjTy.kind === 'choice') {
              for (const vName of Object.keys(subjTy.variants)) {
                if (!coveredVariants.has(vName)) missing.push(vName);
              }
            } else if (subjTy.kind === 'result') {
              if (!coveredVariants.has('Ok')) missing.push('Ok');
              if (!coveredVariants.has('Err')) missing.push('Err');
            } else if (subjTy.kind === 'option') {
              if (!coveredVariants.has('Some')) missing.push('Some');
              if (!coveredVariants.has('None')) missing.push('None');
            } else if (subjTy.kind === 'prim' && subjTy.name === 'Bool') {
              if (!coveredVariants.has('true')) missing.push('true');
              if (!coveredVariants.has('false')) missing.push('false');
            }
            if (missing.length > 0) {
              diagnostics.push({
                code: 'E311',
                severity: 'error',
                message: `Non-exhaustive \`match\` on ${formatType(subjTy)}; missing case(s): ${missing.join(', ')}.`,
                span: expr.span,
                hint: `Add arms for ${missing.join(', ')} or a catch-all \`_ => ...\` arm.`,
              });
            }
          }

          return armResultTy ?? T_VOID;
        }
        case 'LambdaExpr': {
          const expectedFn = expected?.kind === 'fn' ? expected : undefined;
          const lambdaScope = new Map(scope);
          const paramTypes: Type[] = expr.params.map((p, idx) => {
            const pTy = p.typeExpr
              ? resolveTypeExpr(p.typeExpr, ctx.typeParams)
              : expectedFn?.params[idx] ?? T_ANY_VALUE;
            lambdaScope.set(p.name, { type: pTy, mutable: false });
            return pTy;
          });
          const innerCtx: CheckContext = {
            enclosingReturn: expectedFn?.ret ?? T_VOID,
            inAsync: expr.isAsync,
            inWorker: ctx.inWorker,
            typeParams: ctx.typeParams,
          };
          const retTy =
            expr.body.kind === 'Block'
              ? checkBlock(expr.body, lambdaScope, innerCtx)
              : checkExpr(expr.body, lambdaScope, innerCtx, expectedFn?.ret);
          return { kind: 'fn', params: paramTypes, ret: retTy, isAsync: expr.isAsync };
        }
      }
    };

    // Pass 2: Typecheck function bodies & trait implementation method bodies
    const checkFnBody = (fd: FnDecl, selfType?: Type) => {
      const tpScope = new Map(fd.typeParams.map((tp) => [tp.name, tp]));
      const fnScope = new Map<string, Binding>();
      for (const p of fd.params) {
        if (p.name === 'self' && selfType) {
          fnScope.set('self', { type: selfType, mutable: false });
        } else {
          fnScope.set(p.name, {
            type: p.typeExpr ? resolveTypeExpr(p.typeExpr, tpScope) : T_ERROR,
            mutable: false,
          });
        }
      }
      const rawRet = resolveTypeExpr(fd.returnType, tpScope);
      const ctx: CheckContext = {
        enclosingReturn: rawRet,
        inAsync: fd.isAsync || fd.isWorker,
        inWorker: fd.isWorker,
        typeParams: tpScope,
      };
      const blockGuaranteesReturn = (blk: Block): boolean => {
        for (let i = 0; i < blk.statements.length; i++) {
          const s = blk.statements[i]!;
          if (s.kind === 'ReturnStmt') return true;
          if (s.kind === 'IfStmt' && s.elseBranch) {
            const thenOk = blockGuaranteesReturn(s.thenBlock);
            const elseOk =
              s.elseBranch.kind === 'Block'
                ? blockGuaranteesReturn(s.elseBranch)
                : s.elseBranch.kind === 'IfStmt'
                  ? blockGuaranteesReturn({ kind: 'Block', statements: [s.elseBranch], span: s.elseBranch.span })
                  : false;
            if (thenOk && elseOk) return true;
          }
        }
        const last = blk.statements[blk.statements.length - 1];
        return Boolean(last && last.kind === 'ExprStmt');
      };

      const bodyTy = checkBlock(fd.body, fnScope, ctx);
      if (rawRet.kind !== 'prim' || rawRet.name !== 'Void') {
        const last = fd.body.statements[fd.body.statements.length - 1];
        if (!blockGuaranteesReturn(fd.body)) {
          diagnostics.push({
            code: 'E305',
            severity: 'error',
            message: `Function "${fd.name}" declares return type ${formatType(rawRet)} but not all code paths return a value.`,
            span: fd.span,
            hint: `Add a \`return ...\` statement returning ${formatType(rawRet)}.`,
          });
        } else if (last && last.kind === 'ExprStmt' && !isAssignable(rawRet, bodyTy)) {
          diagnostics.push({
            code: 'E305',
            severity: 'error',
            message: `Function "${fd.name}" expected return type ${formatType(rawRet)}, got ${formatType(bodyTy)}.`,
            span: last.span,
          });
        }
      }
    };

    for (const fd of fnDecls) checkFnBody(fd);
    for (const impl of implDecls) {
      const target = records.get(impl.targetType) ?? choices.get(impl.targetType);
      if (target) {
        for (const m of impl.methods) checkFnBody(m, target);
      }
    }

    checkedModules.set(modId, {
      id: modId,
      parsed,
      exports,
      records,
      choices,
      traits,
      functions,
      traitImpls,
      exprTypes,
      resolvedModuleCalls,
    });
  }

  return {
    graph,
    modules: checkedModules,
    permissionUses,
    diagnostics,
  };
}
