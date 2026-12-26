import type { Block, Expr, Program, Stmt } from '../lang-core/ast';
import type { SemanticModel } from '../lang-core/checker';
import { SourceMapBuilder, type SourceMapV3 } from './sourcemap';

export interface CodegenOptions {
  sourceContent: string;
  runtimePreamble?: string;
  autoInvokeMain?: boolean;
  onMainCompleteSnippet?: string;
}

export interface CodegenOutput {
  js: string;
  sourceMap: SourceMapV3;
}

const HELPER_PREAMBLE = `const __ok = (v) => ({ __tag: "Ok", value: v });
const __err = (e) => ({ __tag: "Err", error: e });
const __some = (v) => ({ __tag: "Some", value: v });
const __none = Object.freeze({ __tag: "None" });
const __try = (r) => {
  if (r && r.__tag === "Err") { const err = new Error("__LOOM_TRY__"); err.__loomErr = r; throw err; }
  return r && r.__tag === "Ok" ? r.value : r;
};
const __opt = (v) => (v && v.__tag === "Some" ? v.value : (v && v.__tag === "None" ? null : v));
const print = (...args) => { if (typeof Toolbox !== "undefined" && Toolbox.log) Toolbox.log.info(args.join(" ")); else console.log(...args); };`;

export function emitJavaScript(
  program: Program,
  model: SemanticModel,
  opts: CodegenOptions,
): CodegenOutput {
  const lines: string[] = [];
  const map = new SourceMapBuilder('app.js', program.file, opts.sourceContent);

  const pushLine = (text: string, srcLine?: number, srcCol?: number) => {
    const genLine = lines.length;
    lines.push(text);
    if (srcLine !== undefined) {
      map.addMapping(genLine, 0, srcLine, srcCol ?? 1);
    }
  };

  const emitExpr = (expr: Expr): string => {
    switch (expr.kind) {
      case 'IntLiteral':
      case 'FloatLiteral':
        return String(expr.value);
      case 'BoolLiteral':
        return expr.value ? 'true' : 'false';
      case 'TextLiteral':
        return JSON.stringify(expr.value);
      case 'TemplateExpr': {
        const chunks = expr.parts.map((p) =>
          typeof p === 'string'
            ? p.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
            : `\${${emitExpr(p)}}`,
        );
        return `\`${chunks.join('')}\``;
      }
      case 'Identifier':
        return expr.name;
      case 'ListExpr':
        return `[${expr.elements.map(emitExpr).join(', ')}]`;
      case 'RecordInitExpr': {
        const rec = model.records.get(expr.typeName);
        const fieldPairs: string[] = [];
        const provided = new Set(expr.fields.map((f) => f.name));
        for (const f of expr.fields) {
          fieldPairs.push(`${JSON.stringify(f.name)}: ${emitExpr(f.value)}`);
        }
        if (rec) {
          for (const rf of rec.fields) {
            if (!provided.has(rf.name) && rf.defaultValue) {
              fieldPairs.push(`${JSON.stringify(rf.name)}: ${emitExpr(rf.defaultValue)}`);
            }
          }
        }
        return `({ ${fieldPairs.join(', ')} })`;
      }
      case 'UnaryExpr':
        return `(${expr.op}${emitExpr(expr.operand)})`;
      case 'BinaryExpr': {
        if (expr.op === '==') return `(${emitExpr(expr.left)} === ${emitExpr(expr.right)})`;
        if (expr.op === '!=') return `(${emitExpr(expr.left)} !== ${emitExpr(expr.right)})`;
        if (expr.op === '??') return `(__opt(${emitExpr(expr.left)}) ?? ${emitExpr(expr.right)})`;
        return `(${emitExpr(expr.left)} ${expr.op} ${emitExpr(expr.right)})`;
      }
      case 'MemberExpr': {
        if (expr.property === 'len') {
          return `(() => { const _o = ${emitExpr(expr.object)}; return typeof _o === "string" || Array.isArray(_o) ? _o.length : 0; })`;
        }
        return `${emitExpr(expr.object)}.${expr.property}`;
      }
      case 'IndexExpr':
        return `${emitExpr(expr.object)}[${emitExpr(expr.index)}]`;
      case 'CallExpr':
        return `${emitExpr(expr.callee)}(${expr.args.map(emitExpr).join(', ')})`;
      case 'AwaitExpr':
        return `(await ${emitExpr(expr.expr)})`;
      case 'TryExpr':
        return `__try(${emitExpr(expr.expr)})`;
      case 'OkExpr':
        return `__ok(${emitExpr(expr.value)})`;
      case 'ErrExpr':
        return `__err(${emitExpr(expr.value)})`;
      case 'SomeExpr':
        return `__some(${emitExpr(expr.value)})`;
      case 'NoneExpr':
        return '__none';
      case 'IfExpr':
        return `((${emitExpr(expr.condition)}) ? (${emitBlockAsExpr(expr.thenBlock)}) : (${emitBlockAsExpr(expr.elseBlock)}))`;
      case 'MatchExpr': {
        const subj = emitExpr(expr.subject);
        const clauses: string[] = [];
        for (const arm of expr.arms) {
          const bodyCode =
            arm.body.kind === 'Block' ? emitBlockAsExpr(arm.body) : emitExpr(arm.body);
          const p = arm.pattern;
          if (p.kind === 'OkPattern') {
            clauses.push(`if (_m && _m.__tag === "Ok") { const ${p.binding} = _m.value; return ${bodyCode}; }`);
          } else if (p.kind === 'ErrPattern') {
            clauses.push(`if (_m && _m.__tag === "Err") { const ${p.binding} = _m.error; return ${bodyCode}; }`);
          } else if (p.kind === 'SomePattern') {
            clauses.push(`if (_m && _m.__tag === "Some") { const ${p.binding} = _m.value; return ${bodyCode}; }`);
          } else if (p.kind === 'NonePattern') {
            clauses.push(`if (_m && _m.__tag === "None") { return ${bodyCode}; }`);
          } else if (p.kind === 'LiteralPattern') {
            clauses.push(`if (_m === ${JSON.stringify(p.value)}) { return ${bodyCode}; }`);
          } else {
            const bind = p.binding ? `const ${p.binding} = _m; ` : '';
            clauses.push(`{ ${bind}return ${bodyCode}; }`);
          }
        }
        return `((_m) => { ${clauses.join(' ')} })(${subj})`;
      }
      case 'LambdaExpr': {
        const asyncKw = expr.isAsync ? 'async ' : '';
        const params = expr.params.map((p) => p.name).join(', ');
        if (expr.body.kind === 'Block') {
          const bodyLines = emitBlockStatements(expr.body, '  ', false);
          return `${asyncKw}(${params}) => {\n${bodyLines.join('\n')}\n}`;
        }
        return `${asyncKw}(${params}) => (${emitExpr(expr.body)})`;
      }
    }
  };

  const emitBlockAsExpr = (block: Block): string => {
    if (block.statements.length === 1 && block.statements[0]!.kind === 'ExprStmt') {
      return emitExpr(block.statements[0]!.expr);
    }
    const inner = emitBlockStatements(block, '', true).join(' ');
    return `(() => { ${inner} })()`;
  };

  const emitBlockStatements = (block: Block, indent: string, implicitReturnLast: boolean): string[] => {
    const out: string[] = [];
    block.statements.forEach((stmt, idx) => {
      const isLast = idx === block.statements.length - 1;
      out.push(...emitStmt(stmt, indent, implicitReturnLast && isLast));
    });
    return out;
  };

  const emitStmt = (stmt: Stmt, indent: string, asReturn: boolean): string[] => {
    switch (stmt.kind) {
      case 'LetStmt':
        return [`${indent}${stmt.mutable ? 'let' : 'const'} ${stmt.name} = ${emitExpr(stmt.init)};`];
      case 'AssignStmt':
        return [`${indent}${emitExpr(stmt.target)} = ${emitExpr(stmt.value)};`];
      case 'ReturnStmt':
        return [`${indent}return${stmt.value ? ` ${emitExpr(stmt.value)}` : ''};`];
      case 'ExprStmt':
        return [`${indent}${asReturn ? 'return ' : ''}${emitExpr(stmt.expr)};`];
      case 'IfStmt': {
        const res: string[] = [];
        res.push(`${indent}if (${emitExpr(stmt.condition)}) {`);
        res.push(...emitBlockStatements(stmt.thenBlock, `${indent}  `, false));
        if (stmt.elseBranch) {
          if (stmt.elseBranch.kind === 'Block') {
            res.push(`${indent}} else {`);
            res.push(...emitBlockStatements(stmt.elseBranch, `${indent}  `, false));
            res.push(`${indent}}`);
          } else {
            const nested = emitStmt(stmt.elseBranch, indent, false);
            nested[0] = `${indent}} else ${nested[0]!.trimStart()}`;
            res.push(...nested);
          }
        } else {
          res.push(`${indent}}`);
        }
        return res;
      }
      case 'ForStmt': {
        const res: string[] = [];
        res.push(`${indent}for (const ${stmt.binding} of ${emitExpr(stmt.iterable)}) {`);
        res.push(...emitBlockStatements(stmt.body, `${indent}  `, false));
        res.push(`${indent}}`);
        return res;
      }
      case 'WhileStmt': {
        const res: string[] = [];
        res.push(`${indent}while (${emitExpr(stmt.condition)}) {`);
        res.push(...emitBlockStatements(stmt.body, `${indent}  `, false));
        res.push(`${indent}}`);
        return res;
      }
    }
  };

  // Wrapper IIFE (classic ES2022 script — zero bare imports/exports)
  pushLine('(function () {');
  pushLine('  "use strict";');
  for (const h of HELPER_PREAMBLE.split('\n')) {
    pushLine(`  ${h}`);
  }
  if (opts.runtimePreamble) {
    for (const pLine of opts.runtimePreamble.split('\n')) {
      pushLine(`  ${pLine}`);
    }
  }

  for (const decl of program.declarations) {
    if (decl.kind !== 'FnDecl') continue;
    const asyncKw = decl.isAsync ? 'async ' : '';
    const params = decl.params.map((p) => p.name).join(', ');
    const returnsResult =
      decl.returnType?.kind === 'NamedType' && decl.returnType.name === 'Result';
    pushLine(`  ${asyncKw}function ${decl.name}(${params}) {`, decl.span.line, decl.span.col);
    if (returnsResult) {
      pushLine('    try {');
    }
    const innerIndent = returnsResult ? '      ' : '    ';
    decl.body.statements.forEach((stmt, idx) => {
      const isLast = idx === decl.body.statements.length - 1;
      const shouldImplicitReturn = Boolean(decl.returnType) && isLast && stmt.kind === 'ExprStmt';
      const emitted = emitStmt(stmt, innerIndent, shouldImplicitReturn);
      emitted.forEach((ln, lnIdx) => {
        pushLine(ln, lnIdx === 0 ? stmt.span.line : undefined, lnIdx === 0 ? stmt.span.col : undefined);
      });
    });
    if (returnsResult) {
      pushLine('    } catch (_e) {');
      pushLine('      if (_e && _e.__loomErr) return _e.__loomErr;');
      pushLine('      throw _e;');
      pushLine('    }');
    }
    pushLine('  }');
  }

  const mainFn = model.functions.get('main');
  if (opts.autoInvokeMain !== false && mainFn) {
    pushLine('  Promise.resolve().then(() => main()).then(() => {');
    if (opts.onMainCompleteSnippet) {
      pushLine(`    ${opts.onMainCompleteSnippet}`);
    }
    pushLine('  }).catch((err) => {');
    pushLine('    if (typeof Toolbox !== "undefined" && Toolbox.log) Toolbox.log.error(String(err));');
    pushLine('    else console.error(err);');
    pushLine('  });');
  }

  pushLine('})();');

  return {
    js: lines.join('\n'),
    sourceMap: map.build(),
  };
}
