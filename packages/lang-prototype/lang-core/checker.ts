import type { Block, Expr, FnDecl, Program, RecordDecl, Stmt, TypeExpr } from './ast';
import type { Diagnostic, SourceSpan } from './diagnostics';

export type ResolvedType =
  | 'Int'
  | 'Float'
  | 'Text'
  | 'Bool'
  | 'Void'
  | 'Unknown'
  | `List<${string}>`
  | `Option<${string}>`
  | `Result<${string}>`
  | string;

export interface ModuleCallEffect {
  modulePath: string;
  member: string;
  firstStringArg?: string;
  span: SourceSpan;
}

export interface SemanticModel {
  imports: Map<string, string>; // alias -> full module path
  records: Map<string, RecordDecl>;
  functions: Map<string, FnDecl>;
  effects: ModuleCallEffect[];
  diagnostics: Diagnostic[];
}

function typeExprToString(te?: TypeExpr): ResolvedType {
  if (!te) return 'Void';
  if (te.kind === 'OptionalType') return `Option<${typeExprToString(te.inner)}>`;
  if (te.typeArgs && te.typeArgs.length > 0) {
    return `${te.name}<${te.typeArgs.map(typeExprToString).join(', ')}>`;
  }
  return te.name;
}

function isCompatible(expected: ResolvedType, actual: ResolvedType): boolean {
  if (expected === 'Unknown' || actual === 'Unknown') return true;
  if (expected === actual) return true;
  if (expected === 'Float' && actual === 'Int') return true;
  if (expected.startsWith('List<') && actual === 'List<Unknown>') return true;
  if (expected.startsWith('Result<') && actual.startsWith('Result<')) return true;
  if (expected.startsWith('Option<') && actual.startsWith('Option<')) return true;
  return false;
}

export function checkProgram(program: Program): SemanticModel {
  const imports = new Map<string, string>();
  const records = new Map<string, RecordDecl>();
  const functions = new Map<string, FnDecl>();
  const effects: ModuleCallEffect[] = [];
  const diagnostics: Diagnostic[] = [];

  // Pass 1: Collect declarations
  for (const decl of program.declarations) {
    if (decl.kind === 'UseDecl') {
      imports.set(decl.alias, decl.path);
    } else if (decl.kind === 'RecordDecl') {
      if (records.has(decl.name)) {
        diagnostics.push({
          code: 'E201',
          severity: 'error',
          message: `Duplicate record declaration "${decl.name}".`,
          span: decl.span,
        });
      } else {
        records.set(decl.name, decl);
      }
    } else if (decl.kind === 'FnDecl') {
      if (functions.has(decl.name)) {
        diagnostics.push({
          code: 'E202',
          severity: 'error',
          message: `Duplicate function declaration "${decl.name}".`,
          span: decl.span,
        });
      } else {
        functions.set(decl.name, decl);
      }
    }
  }

  interface Binding {
    type: ResolvedType;
    mutable: boolean;
  }

  const checkBlock = (
    block: Block,
    parentScope: Map<string, Binding>,
    enclosingReturn: ResolvedType,
    inAsync: boolean,
  ): ResolvedType => {
    const scope = new Map(parentScope);
    let lastType: ResolvedType = 'Void';
    for (const stmt of block.statements) {
      lastType = checkStmt(stmt, scope, enclosingReturn, inAsync);
    }
    return lastType;
  };

  const checkStmt = (
    stmt: Stmt,
    scope: Map<string, Binding>,
    enclosingReturn: ResolvedType,
    inAsync: boolean,
  ): ResolvedType => {
    switch (stmt.kind) {
      case 'LetStmt': {
        const inferred = checkExpr(stmt.init, scope, enclosingReturn, inAsync);
        const annotated = stmt.typeExpr ? typeExprToString(stmt.typeExpr) : undefined;
        if (annotated && !isCompatible(annotated, inferred)) {
          diagnostics.push({
            code: 'E301',
            severity: 'error',
            message: `Type mismatch for "${stmt.name}": expected ${annotated}, got ${inferred}.`,
            span: stmt.init.span,
            why: 'Variable initializers must match their declared type annotation.',
          });
        }
        scope.set(stmt.name, { type: annotated ?? inferred, mutable: stmt.mutable });
        return 'Void';
      }

      case 'AssignStmt': {
        if (stmt.target.kind === 'Identifier') {
          const binding = scope.get(stmt.target.name);
          if (!binding) {
            diagnostics.push({
              code: 'E203',
              severity: 'error',
              message: `Unknown variable "${stmt.target.name}".`,
              span: stmt.target.span,
            });
          } else if (!binding.mutable) {
            diagnostics.push({
              code: 'E302',
              severity: 'error',
              message: `Cannot assign to immutable binding "${stmt.target.name}".`,
              span: stmt.span,
              why: 'Bindings declared with `let` are immutable by default.',
              hint: `Declare "${stmt.target.name}" with \`var\` if it needs to be reassigned.`,
            });
          } else {
            const valType = checkExpr(stmt.value, scope, enclosingReturn, inAsync);
            if (!isCompatible(binding.type, valType)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Cannot assign ${valType} to "${stmt.target.name}" of type ${binding.type}.`,
                span: stmt.value.span,
              });
            }
          }
        } else {
          checkExpr(stmt.target, scope, enclosingReturn, inAsync);
          checkExpr(stmt.value, scope, enclosingReturn, inAsync);
        }
        return 'Void';
      }

      case 'IfStmt': {
        const condTy = checkExpr(stmt.condition, scope, enclosingReturn, inAsync);
        if (condTy !== 'Bool' && condTy !== 'Unknown') {
          diagnostics.push({
            code: 'E303',
            severity: 'error',
            message: `Condition in \`if\` must be Bool, got ${condTy}.`,
            span: stmt.condition.span,
          });
        }
        checkBlock(stmt.thenBlock, scope, enclosingReturn, inAsync);
        if (stmt.elseBranch) {
          if (stmt.elseBranch.kind === 'Block') {
            checkBlock(stmt.elseBranch, scope, enclosingReturn, inAsync);
          } else {
            checkStmt(stmt.elseBranch, scope, enclosingReturn, inAsync);
          }
        }
        return 'Void';
      }

      case 'ForStmt': {
        const iterTy = checkExpr(stmt.iterable, scope, enclosingReturn, inAsync);
        const elemTy = iterTy.startsWith('List<') && iterTy.endsWith('>') ? iterTy.slice(5, -1) : 'Unknown';
        const inner = new Map(scope);
        inner.set(stmt.binding, { type: elemTy, mutable: false });
        checkBlock(stmt.body, inner, enclosingReturn, inAsync);
        return 'Void';
      }

      case 'WhileStmt': {
        const condTy = checkExpr(stmt.condition, scope, enclosingReturn, inAsync);
        if (condTy !== 'Bool' && condTy !== 'Unknown') {
          diagnostics.push({
            code: 'E303',
            severity: 'error',
            message: `Condition in \`while\` must be Bool, got ${condTy}.`,
            span: stmt.condition.span,
          });
        }
        checkBlock(stmt.body, scope, enclosingReturn, inAsync);
        return 'Void';
      }

      case 'ReturnStmt': {
        const valTy = stmt.value ? checkExpr(stmt.value, scope, enclosingReturn, inAsync) : 'Void';
        if (!isCompatible(enclosingReturn, valTy)) {
          diagnostics.push({
            code: 'E305',
            severity: 'error',
            message: `Return type mismatch: expected ${enclosingReturn}, got ${valTy}.`,
            span: stmt.span,
          });
        }
        return valTy;
      }

      case 'ExprStmt':
        return checkExpr(stmt.expr, scope, enclosingReturn, inAsync);
    }
  };

  const checkExpr = (
    expr: Expr,
    scope: Map<string, Binding>,
    enclosingReturn: ResolvedType,
    inAsync: boolean,
  ): ResolvedType => {
    switch (expr.kind) {
      case 'IntLiteral':
        return 'Int';
      case 'FloatLiteral':
        return 'Float';
      case 'BoolLiteral':
        return 'Bool';
      case 'TextLiteral':
        return 'Text';
      case 'TemplateExpr': {
        for (const p of expr.parts) {
          if (typeof p !== 'string') checkExpr(p, scope, enclosingReturn, inAsync);
        }
        return 'Text';
      }
      case 'Identifier': {
        if (expr.name === 'print') return 'Unknown';
        const local = scope.get(expr.name);
        if (local) return local.type;
        if (imports.has(expr.name) || functions.has(expr.name)) return 'Unknown';
        diagnostics.push({
          code: 'E203',
          severity: 'error',
          message: `Unknown identifier "${expr.name}".`,
          span: expr.span,
          hint: 'Declare it with `let`/`var`, or import its module with `use`.',
        });
        return 'Unknown';
      }
      case 'ListExpr': {
        if (expr.elements.length === 0) return 'List<Unknown>';
        const firstTy = checkExpr(expr.elements[0]!, scope, enclosingReturn, inAsync);
        for (let i = 1; i < expr.elements.length; i++) {
          const elTy = checkExpr(expr.elements[i]!, scope, enclosingReturn, inAsync);
          if (!isCompatible(firstTy, elTy)) {
            diagnostics.push({
              code: 'E306',
              severity: 'error',
              message: `List element type mismatch: expected ${firstTy}, got ${elTy}.`,
              span: expr.elements[i]!.span,
            });
          }
        }
        return `List<${firstTy}>`;
      }
      case 'RecordInitExpr': {
        const rec = records.get(expr.typeName);
        if (!rec) {
          diagnostics.push({
            code: 'E205',
            severity: 'error',
            message: `Unknown record type "${expr.typeName}".`,
            span: expr.span,
          });
          return 'Unknown';
        }
        const provided = new Set<string>();
        for (const f of expr.fields) {
          provided.add(f.name);
          const declField = rec.fields.find((rf) => rf.name === f.name);
          const valTy = checkExpr(f.value, scope, enclosingReturn, inAsync);
          if (!declField) {
            diagnostics.push({
              code: 'E307',
              severity: 'error',
              message: `Record "${expr.typeName}" has no field named "${f.name}".`,
              span: f.value.span,
            });
          } else {
            const expectedTy = typeExprToString(declField.typeExpr);
            if (!isCompatible(expectedTy, valTy)) {
              diagnostics.push({
                code: 'E301',
                severity: 'error',
                message: `Field "${f.name}" on "${expr.typeName}" expects ${expectedTy}, got ${valTy}.`,
                span: f.value.span,
              });
            }
          }
        }
        for (const rf of rec.fields) {
          if (!provided.has(rf.name) && !rf.defaultValue) {
            diagnostics.push({
              code: 'E307',
              severity: 'error',
              message: `Missing required field "${rf.name}" on record "${expr.typeName}".`,
              span: expr.span,
            });
          }
        }
        return expr.typeName;
      }
      case 'UnaryExpr': {
        const inner = checkExpr(expr.operand, scope, enclosingReturn, inAsync);
        if (expr.op === '!') return 'Bool';
        return inner === 'Float' ? 'Float' : 'Int';
      }
      case 'BinaryExpr': {
        const l = checkExpr(expr.left, scope, enclosingReturn, inAsync);
        const r = checkExpr(expr.right, scope, enclosingReturn, inAsync);
        if (['==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(expr.op)) return 'Bool';
        if (expr.op === '??') {
          if (l.startsWith('Option<') && l.endsWith('>')) return l.slice(7, -1);
          return r;
        }
        if (expr.op === '+' && (l === 'Text' || r === 'Text')) {
          if (l !== r && l !== 'Unknown' && r !== 'Unknown') {
            diagnostics.push({
              code: 'E301',
              severity: 'error',
              message: `Cannot concatenate ${l} and ${r} implicitly with \`+\`.`,
              span: expr.span,
              why: 'Loom forbids silent JS-style type coercion between numbers and strings.',
              hint: 'Use string interpolation `"{value}"` instead.',
            });
          }
          return 'Text';
        }
        return l === 'Float' || r === 'Float' ? 'Float' : l === 'Unknown' ? r : l;
      }
      case 'MemberExpr': {
        const objTy = checkExpr(expr.object, scope, enclosingReturn, inAsync);
        const rec = records.get(objTy);
        if (rec) {
          const f = rec.fields.find((rf) => rf.name === expr.property);
          if (!f) {
            diagnostics.push({
              code: 'E307',
              severity: 'error',
              message: `Record "${objTy}" has no field "${expr.property}".`,
              span: expr.span,
            });
            return 'Unknown';
          }
          return typeExprToString(f.typeExpr);
        }
        return 'Unknown';
      }
      case 'IndexExpr': {
        const objTy = checkExpr(expr.object, scope, enclosingReturn, inAsync);
        checkExpr(expr.index, scope, enclosingReturn, inAsync);
        if (objTy.startsWith('List<') && objTy.endsWith('>')) return objTy.slice(5, -1);
        return 'Unknown';
      }
      case 'CallExpr': {
        // Record module-level effect calls (e.g. storage.set, net.get, notifications.send)
        if (expr.callee.kind === 'MemberExpr' && expr.callee.object.kind === 'Identifier') {
          const modPath = imports.get(expr.callee.object.name);
          if (modPath) {
            const firstArg = expr.args[0];
            effects.push({
              modulePath: modPath,
              member: expr.callee.property,
              firstStringArg: firstArg?.kind === 'TextLiteral' ? firstArg.value : undefined,
              span: expr.span,
            });
          }
        }
        if (expr.callee.kind === 'Identifier') {
          const fnDecl = functions.get(expr.callee.name);
          if (fnDecl) {
            if (expr.args.length !== fnDecl.params.length) {
              diagnostics.push({
                code: 'E304',
                severity: 'error',
                message: `Function "${fnDecl.name}" expects ${fnDecl.params.length} argument(s), got ${expr.args.length}.`,
                span: expr.span,
              });
            }
            expr.args.forEach((arg, idx) => {
              const argTy = checkExpr(arg, scope, enclosingReturn, inAsync);
              const param = fnDecl.params[idx];
              if (param?.typeExpr) {
                const expectedTy = typeExprToString(param.typeExpr);
                if (!isCompatible(expectedTy, argTy)) {
                  diagnostics.push({
                    code: 'E304',
                    severity: 'error',
                    message: `Argument "${param.name}" of "${fnDecl.name}" expects ${expectedTy}, got ${argTy}.`,
                    span: arg.span,
                  });
                }
              }
            });
            return typeExprToString(fnDecl.returnType);
          }
        }
        checkExpr(expr.callee, scope, enclosingReturn, inAsync);
        for (const a of expr.args) checkExpr(a, scope, enclosingReturn, inAsync);
        return 'Unknown';
      }
      case 'AwaitExpr': {
        if (!inAsync) {
          diagnostics.push({
            code: 'E309',
            severity: 'error',
            message: '`await` can only be used inside an `async fn`.',
            span: expr.span,
            hint: 'Mark the enclosing function with `async fn`.',
          });
        }
        return checkExpr(expr.expr, scope, enclosingReturn, inAsync);
      }
      case 'TryExpr': {
        if (!enclosingReturn.startsWith('Result<') && enclosingReturn !== 'Unknown') {
          diagnostics.push({
            code: 'E308',
            severity: 'error',
            message: 'The `?` operator can only be used in functions returning `Result<T, E>`.',
            span: expr.span,
            why: '`?` propagates `Err(e)` by returning early from the enclosing function.',
            hint: 'Change the function return type to `Result<..., Error>` or handle the error with `match`.',
          });
        }
        const inner = checkExpr(expr.expr, scope, enclosingReturn, inAsync);
        if (inner.startsWith('Result<')) {
          const comma = inner.indexOf(',');
          return comma > 7 ? inner.slice(7, comma).trim() : 'Unknown';
        }
        return 'Unknown';
      }
      case 'OkExpr': {
        const inner = checkExpr(expr.value, scope, enclosingReturn, inAsync);
        return `Result<${inner}, Error>`;
      }
      case 'ErrExpr': {
        const inner = checkExpr(expr.value, scope, enclosingReturn, inAsync);
        return `Result<Unknown, ${inner}>`;
      }
      case 'SomeExpr': {
        const inner = checkExpr(expr.value, scope, enclosingReturn, inAsync);
        return `Option<${inner}>`;
      }
      case 'NoneExpr':
        return 'Option<Unknown>';
      case 'IfExpr': {
        checkExpr(expr.condition, scope, enclosingReturn, inAsync);
        const thenTy = checkBlock(expr.thenBlock, scope, enclosingReturn, inAsync);
        checkBlock(expr.elseBlock, scope, enclosingReturn, inAsync);
        return thenTy;
      }
      case 'MatchExpr': {
        checkExpr(expr.subject, scope, enclosingReturn, inAsync);
        let armType: ResolvedType = 'Unknown';
        for (const arm of expr.arms) {
          const armScope = new Map(scope);
          if (
            arm.pattern.kind === 'OkPattern' ||
            arm.pattern.kind === 'ErrPattern' ||
            arm.pattern.kind === 'SomePattern'
          ) {
            armScope.set(arm.pattern.binding, { type: 'Unknown', mutable: false });
          } else if (arm.pattern.kind === 'WildcardPattern' && arm.pattern.binding) {
            armScope.set(arm.pattern.binding, { type: 'Unknown', mutable: false });
          }
          armType =
            arm.body.kind === 'Block'
              ? checkBlock(arm.body, armScope, enclosingReturn, inAsync)
              : checkExpr(arm.body, armScope, enclosingReturn, inAsync);
        }
        return armType;
      }
      case 'LambdaExpr': {
        const lambdaScope = new Map(scope);
        for (const p of expr.params) {
          lambdaScope.set(p.name, {
            type: p.typeExpr ? typeExprToString(p.typeExpr) : 'Unknown',
            mutable: false,
          });
        }
        if (expr.body.kind === 'Block') {
          checkBlock(expr.body, lambdaScope, 'Unknown', expr.isAsync);
        } else {
          checkExpr(expr.body, lambdaScope, 'Unknown', expr.isAsync);
        }
        return 'Unknown';
      }
    }
  };

  // Pass 2: Check function bodies
  for (const decl of program.declarations) {
    if (decl.kind !== 'FnDecl') continue;
    const fnScope = new Map<string, Binding>();
    for (const p of decl.params) {
      fnScope.set(p.name, {
        type: p.typeExpr ? typeExprToString(p.typeExpr) : 'Unknown',
        mutable: false,
      });
    }
    const retType = typeExprToString(decl.returnType);
    const bodyTy = checkBlock(decl.body, fnScope, retType, decl.isAsync);
    if (retType !== 'Void' && decl.body.statements.length > 0) {
      const last = decl.body.statements[decl.body.statements.length - 1]!;
      if (last.kind === 'ExprStmt' && !isCompatible(retType, bodyTy)) {
        diagnostics.push({
          code: 'E305',
          severity: 'error',
          message: `Function "${decl.name}" expected return type ${retType}, got ${bodyTy}.`,
          span: last.span,
        });
      }
    }
  }

  return { imports, records, functions, effects, diagnostics };
}
