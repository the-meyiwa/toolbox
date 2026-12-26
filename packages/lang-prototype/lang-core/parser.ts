import type {
  AppMetaDecl,
  Block,
  Expr,
  FnDecl,
  FnParam,
  MatchArm,
  Program,
  RecordDecl,
  RecordFieldDecl,
  Stmt,
  TopLevelDecl,
  TypeExpr,
  UseDecl,
} from './ast';
import type { Diagnostic, SourceSpan } from './diagnostics';
import { lex, type Token } from './lexer';

const PRECEDENCE: Record<string, number> = {
  '??': 1,
  '||': 2,
  '&&': 3,
  '==': 4,
  '!=': 4,
  '<': 5,
  '>': 5,
  '<=': 5,
  '>=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
  '%': 7,
};

export function parse(source: string, file = 'main.loom'): { program: Program; diagnostics: Diagnostic[] } {
  const { tokens, diagnostics } = lex(source, file);
  let pos = 0;

  const peek = (offset = 0): Token => tokens[Math.min(pos + offset, tokens.length - 1)]!;
  const advance = (): Token => tokens[Math.min(pos++, tokens.length - 1)]!;

  const skipNewlines = () => {
    while (peek().kind === 'newline' || (peek().kind === 'punct' && peek().value === ';')) {
      advance();
    }
  };

  const match = (kind: Token['kind'], value?: string): boolean => {
    const t = peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      advance();
      return true;
    }
    return false;
  };

  const expect = (kind: Token['kind'], value?: string, hint?: string): Token => {
    const t = peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      return advance();
    }
    diagnostics.push({
      code: 'E101',
      severity: 'error',
      message: `Expected ${value ? `"${value}"` : kind}, found ${t.kind === 'eof' ? 'end of file' : `"${t.value}"`}.`,
      span: t.span,
      hint,
    });
    return t;
  };

  const mergeSpan = (a: SourceSpan, b: SourceSpan): SourceSpan => ({
    file: a.file,
    start: a.start,
    end: b.end,
    line: a.line,
    col: a.col,
  });

  const parseTypeExpr = (): TypeExpr => {
    const nameTok = expect('ident', undefined, 'Provide a type name such as Int, Text, Bool, or List<T>.');
    let typeArgs: TypeExpr[] | undefined;
    let endSpan = nameTok.span;
    if (match('op', '<')) {
      typeArgs = [];
      do {
        skipNewlines();
        typeArgs.push(parseTypeExpr());
        skipNewlines();
      } while (match('punct', ','));
      endSpan = expect('op', '>', 'Close generic type arguments with `>`.').span;
    }
    let ty: TypeExpr = {
      kind: 'NamedType',
      name: nameTok.value,
      ...(typeArgs ? { typeArgs } : {}),
      span: mergeSpan(nameTok.span, endSpan),
    };
    if (match('op', '?')) {
      ty = { kind: 'OptionalType', inner: ty, span: mergeSpan(ty.span, peek(-1).span) };
    }
    return ty;
  };

  const parseAppMeta = (): AppMetaDecl => {
    const start = expect('keyword', 'app').span;
    skipNewlines();
    expect('punct', '{');
    const fields: Record<string, string | string[]> = {};
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const keyTok = expect('ident', undefined, 'Expected metadata field name (e.g. id, name, version).');
      expect('punct', ':');
      skipNewlines();
      if (match('punct', '[')) {
        const items: string[] = [];
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ']')) {
          const itemTok = expect('text', undefined, 'Metadata list items must be text strings.');
          items.push(itemTok.value);
          skipNewlines();
          match('punct', ',');
          skipNewlines();
        }
        expect('punct', ']');
        fields[keyTok.value] = items;
      } else {
        const valTok = expect('text', undefined, 'Metadata value must be a quoted string.');
        fields[keyTok.value] = valTok.value;
      }
      skipNewlines();
      match('punct', ',');
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'AppMetaDecl', fields, span: mergeSpan(start, end) };
  };

  const parseUse = (): UseDecl => {
    const start = expect('keyword', 'use').span;
    const segments: string[] = [];
    let end = start;
    if (match('punct', '.')) {
      segments.push('.');
      expect('op', '/');
    }
    const first = expect('ident', undefined, 'Expected module path after `use`, e.g. `use toolbox/storage`.');
    segments.push(first.value);
    end = first.span;
    while (match('op', '/')) {
      const seg = expect('ident', undefined, 'Expected module name after `/`.');
      segments.push(seg.value);
      end = seg.span;
    }
    const path = segments.join('/');
    const alias = segments[segments.length - 1] || first.value;
    return { kind: 'UseDecl', path, alias, span: mergeSpan(start, end) };
  };

  const parseRecordDecl = (isPublic: boolean): RecordDecl => {
    const start = expect('keyword', 'record').span;
    const nameTok = expect('ident', undefined, 'Expected a record type name.');
    skipNewlines();
    expect('punct', '{');
    const fields: RecordFieldDecl[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const fName = expect('ident');
      expect('punct', ':');
      const typeExpr = parseTypeExpr();
      let defaultValue: Expr | undefined;
      if (match('op', '=')) {
        defaultValue = parseExpr();
      }
      fields.push({
        name: fName.value,
        typeExpr,
        ...(defaultValue ? { defaultValue } : {}),
        span: mergeSpan(fName.span, defaultValue ? defaultValue.span : typeExpr.span),
      });
      skipNewlines();
      match('punct', ',');
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'RecordDecl', name: nameTok.value, isPublic, fields, span: mergeSpan(start, end) };
  };

  const parseParams = (): FnParam[] => {
    expect('punct', '(');
    const params: FnParam[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ')')) {
      const pTok = expect('ident');
      let typeExpr: TypeExpr | undefined;
      if (match('punct', ':')) {
        typeExpr = parseTypeExpr();
      }
      params.push({
        name: pTok.value,
        ...(typeExpr ? { typeExpr } : {}),
        span: mergeSpan(pTok.span, typeExpr ? typeExpr.span : pTok.span),
      });
      skipNewlines();
      if (!match('punct', ',')) break;
      skipNewlines();
    }
    expect('punct', ')');
    return params;
  };

  const parseFnDecl = (isPublic: boolean, isAsync: boolean): FnDecl => {
    const start = expect('keyword', 'fn').span;
    const nameTok = expect('ident', undefined, 'Expected function name after `fn`.');
    const params = parseParams();
    let returnType: TypeExpr | undefined;
    if (match('op', '->')) {
      returnType = parseTypeExpr();
    }
    skipNewlines();
    const body = parseBlock();
    return {
      kind: 'FnDecl',
      name: nameTok.value,
      isPublic,
      isAsync,
      params,
      ...(returnType ? { returnType } : {}),
      body,
      span: mergeSpan(start, body.span),
    };
  };

  const parseBlock = (): Block => {
    const start = expect('punct', '{').span;
    const statements: Stmt[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      statements.push(parseStmt());
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'Block', statements, span: mergeSpan(start, end) };
  };

  const parseStmt = (): Stmt => {
    const t = peek();
    if (t.kind === 'keyword' && (t.value === 'let' || t.value === 'var')) {
      const kw = advance();
      const mutable = kw.value === 'var';
      const nameTok = expect('ident', undefined, `Expected variable name after \`${kw.value}\`.`);
      let typeExpr: TypeExpr | undefined;
      if (match('punct', ':')) {
        typeExpr = parseTypeExpr();
      }
      expect('op', '=', 'Variables must be initialized with `=`.');
      const init = parseExpr();
      return {
        kind: 'LetStmt',
        name: nameTok.value,
        mutable,
        ...(typeExpr ? { typeExpr } : {}),
        init,
        span: mergeSpan(kw.span, init.span),
      };
    }

    if (t.kind === 'keyword' && t.value === 'if') {
      const start = advance().span;
      const condition = parseExpr();
      skipNewlines();
      const thenBlock = parseBlock();
      let elseBranch: Block | Stmt | undefined;
      skipNewlines();
      if (match('keyword', 'else')) {
        skipNewlines();
        if (peek().kind === 'keyword' && peek().value === 'if') {
          elseBranch = parseStmt();
        } else {
          elseBranch = parseBlock();
        }
      }
      return {
        kind: 'IfStmt',
        condition,
        thenBlock,
        ...(elseBranch ? { elseBranch } : {}),
        span: mergeSpan(start, elseBranch ? elseBranch.span : thenBlock.span),
      };
    }

    if (t.kind === 'keyword' && t.value === 'for') {
      const start = advance().span;
      const bindTok = expect('ident', undefined, 'Expected loop variable name after `for`.');
      expect('keyword', 'in', 'Use `for item in collection { ... }`.');
      const iterable = parseExpr();
      skipNewlines();
      const body = parseBlock();
      return {
        kind: 'ForStmt',
        binding: bindTok.value,
        iterable,
        body,
        span: mergeSpan(start, body.span),
      };
    }

    if (t.kind === 'keyword' && t.value === 'while') {
      const start = advance().span;
      const condition = parseExpr();
      skipNewlines();
      const body = parseBlock();
      return { kind: 'WhileStmt', condition, body, span: mergeSpan(start, body.span) };
    }

    if (t.kind === 'keyword' && t.value === 'return') {
      const start = advance().span;
      if (
        peek().kind === 'newline' ||
        peek().kind === 'eof' ||
        (peek().kind === 'punct' && (peek().value === '}' || peek().value === ';'))
      ) {
        return { kind: 'ReturnStmt', span: start };
      }
      const value = parseExpr();
      return { kind: 'ReturnStmt', value, span: mergeSpan(start, value.span) };
    }

    const expr = parseExpr();
    if (match('op', '=')) {
      const value = parseExpr();
      return { kind: 'AssignStmt', target: expr, value, span: mergeSpan(expr.span, value.span) };
    }
    return { kind: 'ExprStmt', expr, span: expr.span };
  };

  const parseTemplateString = (tok: Token): Expr => {
    const raw = tok.value;
    if (!raw.includes('{')) {
      return { kind: 'TextLiteral', value: raw, span: tok.span };
    }
    const parts: Array<string | Expr> = [];
    let buf = '';
    let idx = 0;
    while (idx < raw.length) {
      if (raw[idx] === '\\' && raw[idx + 1] === '{') {
        buf += '{';
        idx += 2;
        continue;
      }
      if (raw[idx] === '{') {
        const close = raw.indexOf('}', idx + 1);
        if (close === -1) {
          buf += raw.slice(idx);
          break;
        }
        if (buf.length > 0) {
          parts.push(buf);
          buf = '';
        }
        const innerSrc = raw.slice(idx + 1, close);
        const innerParsed = parse(innerSrc, file);
        const firstStmt = innerParsed.program.declarations[0];
        // Parse as expression directly via a small wrapper
        const exprWrapper = parse(`fn _() {\n${innerSrc}\n}`, file);
        const fnDecl = exprWrapper.program.declarations[0];
        if (fnDecl && fnDecl.kind === 'FnDecl' && fnDecl.body.statements[0]?.kind === 'ExprStmt') {
          parts.push(fnDecl.body.statements[0].expr);
        } else if (firstStmt) {
          parts.push(innerSrc);
        }
        idx = close + 1;
        continue;
      }
      buf += raw[idx];
      idx++;
    }
    if (buf.length > 0) parts.push(buf);
    if (parts.length === 1 && typeof parts[0] === 'string') {
      return { kind: 'TextLiteral', value: parts[0], span: tok.span };
    }
    return { kind: 'TemplateExpr', parts, span: tok.span };
  };

  const parseExpr = (minPrec = 1): Expr => {
    let left = parseUnary();

    while (true) {
      const opTok = peek();
      if (opTok.kind !== 'op') break;
      const prec = PRECEDENCE[opTok.value];
      if (prec === undefined || prec < minPrec) break;
      advance();
      skipNewlines();
      const right = parseExpr(prec + 1);
      left = {
        kind: 'BinaryExpr',
        op: opTok.value,
        left,
        right,
        span: mergeSpan(left.span, right.span),
      };
    }

    return left;
  };

  const parseUnary = (): Expr => {
    if (peek().kind === 'keyword' && peek().value === 'await') {
      const start = advance().span;
      const inner = parseUnary();
      // `await expr?` binds as `(await expr)?` so `?` unwraps the resolved Result
      if (inner.kind === 'TryExpr') {
        return {
          kind: 'TryExpr',
          expr: { kind: 'AwaitExpr', expr: inner.expr, span: mergeSpan(start, inner.expr.span) },
          span: mergeSpan(start, inner.span),
        };
      }
      return { kind: 'AwaitExpr', expr: inner, span: mergeSpan(start, inner.span) };
    }
    if (peek().kind === 'op' && (peek().value === '!' || peek().value === '-')) {
      const opTok = advance();
      const operand = parseUnary();
      return {
        kind: 'UnaryExpr',
        op: opTok.value as '!' | '-',
        operand,
        span: mergeSpan(opTok.span, operand.span),
      };
    }
    return parsePostfix();
  };

  const parsePostfix = (): Expr => {
    let expr = parsePrimary();
    while (true) {
      if (match('punct', '.')) {
        const prop = expect('ident', undefined, 'Expected property or method name after `.`.');
        expr = {
          kind: 'MemberExpr',
          object: expr,
          property: prop.value,
          span: mergeSpan(expr.span, prop.span),
        };
      } else if (match('punct', '(')) {
        const args: Expr[] = [];
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ')')) {
          args.push(parseExpr());
          skipNewlines();
          if (!match('punct', ',')) break;
          skipNewlines();
        }
        const end = expect('punct', ')').span;
        expr = { kind: 'CallExpr', callee: expr, args, span: mergeSpan(expr.span, end) };
      } else if (match('punct', '[')) {
        const index = parseExpr();
        const end = expect('punct', ']').span;
        expr = { kind: 'IndexExpr', object: expr, index, span: mergeSpan(expr.span, end) };
      } else if (match('op', '?')) {
        expr = { kind: 'TryExpr', expr, span: mergeSpan(expr.span, peek(-1).span) };
      } else {
        break;
      }
    }
    return expr;
  };

  const parsePrimary = (): Expr => {
    const t = peek();

    if (t.kind === 'int') {
      advance();
      return { kind: 'IntLiteral', value: Number(t.value), span: t.span };
    }
    if (t.kind === 'float') {
      advance();
      return { kind: 'FloatLiteral', value: Number(t.value), span: t.span };
    }
    if (t.kind === 'text') {
      advance();
      return parseTemplateString(t);
    }
    if (t.kind === 'keyword' && (t.value === 'true' || t.value === 'false')) {
      advance();
      return { kind: 'BoolLiteral', value: t.value === 'true', span: t.span };
    }
    if (t.kind === 'keyword' && t.value === 'None') {
      advance();
      return { kind: 'NoneExpr', span: t.span };
    }
    if (t.kind === 'keyword' && (t.value === 'Ok' || t.value === 'Err' || t.value === 'Some')) {
      const kw = advance();
      expect('punct', '(');
      const value = parseExpr();
      const end = expect('punct', ')').span;
      const span = mergeSpan(kw.span, end);
      if (kw.value === 'Ok') return { kind: 'OkExpr', value, span };
      if (kw.value === 'Err') return { kind: 'ErrExpr', value, span };
      return { kind: 'SomeExpr', value, span };
    }

    if (t.kind === 'keyword' && (t.value === 'fn' || (t.value === 'async' && peek(1).value === 'fn'))) {
      const start = t.span;
      const isAsync = match('keyword', 'async');
      expect('keyword', 'fn');
      const params = parseParams();
      skipNewlines();
      const body = peek().kind === 'punct' && peek().value === '{' ? parseBlock() : parseExpr();
      return { kind: 'LambdaExpr', isAsync, params, body, span: mergeSpan(start, body.span) };
    }

    if (t.kind === 'keyword' && t.value === 'if') {
      const start = advance().span;
      const condition = parseExpr();
      skipNewlines();
      const thenBlock = parseBlock();
      skipNewlines();
      expect('keyword', 'else', '`if` expressions require an `else` branch.');
      skipNewlines();
      const elseBlock = parseBlock();
      return { kind: 'IfExpr', condition, thenBlock, elseBlock, span: mergeSpan(start, elseBlock.span) };
    }

    if (t.kind === 'keyword' && t.value === 'match') {
      const start = advance().span;
      const subject = parseExpr();
      skipNewlines();
      expect('punct', '{');
      const arms: MatchArm[] = [];
      skipNewlines();
      while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
        const armStart = peek().span;
        let pattern: MatchArm['pattern'];
        if (match('keyword', 'Ok')) {
          expect('punct', '(');
          const bind = expect('ident').value;
          expect('punct', ')');
          pattern = { kind: 'OkPattern', binding: bind };
        } else if (match('keyword', 'Err')) {
          expect('punct', '(');
          const bind = expect('ident').value;
          expect('punct', ')');
          pattern = { kind: 'ErrPattern', binding: bind };
        } else if (match('keyword', 'Some')) {
          expect('punct', '(');
          const bind = expect('ident').value;
          expect('punct', ')');
          pattern = { kind: 'SomePattern', binding: bind };
        } else if (match('keyword', 'None')) {
          pattern = { kind: 'NonePattern' };
        } else if (peek().kind === 'text') {
          pattern = { kind: 'LiteralPattern', value: advance().value };
        } else if (peek().kind === 'int') {
          pattern = { kind: 'LiteralPattern', value: Number(advance().value) };
        } else if (peek().kind === 'keyword' && (peek().value === 'true' || peek().value === 'false')) {
          pattern = { kind: 'LiteralPattern', value: advance().value === 'true' };
        } else {
          const w = expect('ident');
          pattern = { kind: 'WildcardPattern', binding: w.value === '_' ? undefined : w.value };
        }
        expect('op', '=>', 'Separate match pattern and body with `=>`.');
        skipNewlines();
        const body = peek().kind === 'punct' && peek().value === '{' ? parseBlock() : parseExpr();
        arms.push({ pattern, body, span: mergeSpan(armStart, body.span) });
        skipNewlines();
        match('punct', ',');
        skipNewlines();
      }
      const end = expect('punct', '}').span;
      return { kind: 'MatchExpr', subject, arms, span: mergeSpan(start, end) };
    }

    if (match('punct', '(')) {
      const inner = parseExpr();
      expect('punct', ')');
      return inner;
    }

    if (match('punct', '[')) {
      const start = peek(-1).span;
      const elements: Expr[] = [];
      skipNewlines();
      while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ']')) {
        elements.push(parseExpr());
        skipNewlines();
        if (!match('punct', ',')) break;
        skipNewlines();
      }
      const end = expect('punct', ']').span;
      return { kind: 'ListExpr', elements, span: mergeSpan(start, end) };
    }

    if (t.kind === 'ident') {
      const idTok = advance();
      // Record initializer: UppercaseTypeName { field: value, ... }
      if (/^[A-Z]/.test(idTok.value) && peek().kind === 'punct' && peek().value === '{') {
        advance(); // '{'
        const fields: Array<{ name: string; value: Expr }> = [];
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
          const fname = expect('ident');
          expect('punct', ':');
          const value = parseExpr();
          fields.push({ name: fname.value, value });
          skipNewlines();
          match('punct', ',');
          skipNewlines();
        }
        const end = expect('punct', '}').span;
        return { kind: 'RecordInitExpr', typeName: idTok.value, fields, span: mergeSpan(idTok.span, end) };
      }
      return { kind: 'Identifier', name: idTok.value, span: idTok.span };
    }

    diagnostics.push({
      code: 'E102',
      severity: 'error',
      message: `Unexpected token "${t.value || t.kind}" in expression.`,
      span: t.span,
    });
    advance();
    return { kind: 'IntLiteral', value: 0, span: t.span };
  };

  const declarations: TopLevelDecl[] = [];
  skipNewlines();
  while (peek().kind !== 'eof') {
    const t = peek();
    if (t.kind === 'keyword' && t.value === 'app') {
      declarations.push(parseAppMeta());
    } else if (t.kind === 'keyword' && t.value === 'use') {
      declarations.push(parseUse());
    } else {
      const isPublic = match('keyword', 'pub');
      const isAsync = match('keyword', 'async');
      if (peek().kind === 'keyword' && peek().value === 'record') {
        declarations.push(parseRecordDecl(isPublic));
      } else if (peek().kind === 'keyword' && peek().value === 'fn') {
        declarations.push(parseFnDecl(isPublic, isAsync));
      } else {
        diagnostics.push({
          code: 'E103',
          severity: 'error',
          message: `Unexpected top-level token "${peek().value || peek().kind}".`,
          span: peek().span,
          hint: 'Top-level declarations must start with `app`, `use`, `record`, or `fn`.',
        });
        advance();
      }
    }
    skipNewlines();
  }

  const startSpan = tokens[0]?.span ?? { file, start: 0, end: 0, line: 1, col: 1 };
  const endSpan = tokens[tokens.length - 1]?.span ?? startSpan;
  return {
    program: { kind: 'Program', file, declarations, span: mergeSpan(startSpan, endSpan) },
    diagnostics,
  };
}
