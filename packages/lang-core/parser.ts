import type {
  Block,
  ChoiceDecl,
  ChoiceVariantDecl,
  Expr,
  FnDecl,
  FnParam,
  ImplementDecl,
  MatchArm,
  MatchPattern,
  MetaBlockDecl,
  Program,
  RecordDecl,
  RecordFieldDecl,
  Stmt,
  TopLevelDecl,
  TraitDecl,
  TraitMethodSig,
  TypeExpr,
  TypeParamDecl,
  UseDecl,
} from './ast';
import { mergeSpans, type Diagnostic, type SourceSpan } from './diagnostics';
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

const TOP_LEVEL_STARTERS = new Set([
  'app',
  'project',
  'use',
  'pub',
  'async',
  'worker',
  'fn',
  'record',
  'choice',
  'trait',
  'implement',
]);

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

  const synchronizeTopLevel = () => {
    while (peek().kind !== 'eof') {
      if (peek().kind === 'keyword' && TOP_LEVEL_STARTERS.has(peek().value)) return;
      advance();
    }
  };

  const synchronizeStmt = () => {
    while (peek().kind !== 'eof') {
      if (peek().kind === 'newline' || (peek().kind === 'punct' && (peek().value === ';' || peek().value === '}'))) {
        return;
      }
      advance();
    }
  };

  const parseTypeParams = (): TypeParamDecl[] => {
    if (!match('op', '<')) return [];
    const params: TypeParamDecl[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'op' && peek().value === '>')) {
      const nameTok = expect('ident', undefined, 'Expected generic type parameter name (e.g. T).');
      let bound: string | undefined;
      let endSpan = nameTok.span;
      if (match('punct', ':')) {
        const boundTok = expect('ident', undefined, 'Expected trait bound name after `:`.');
        bound = boundTok.value;
        endSpan = boundTok.span;
      }
      params.push({ name: nameTok.value, ...(bound ? { bound } : {}), span: mergeSpans(nameTok.span, endSpan) });
      skipNewlines();
      if (!match('punct', ',')) break;
      skipNewlines();
    }
    expect('op', '>', 'Close type parameter list with `>`.');
    return params;
  };

  const parseTypeExpr = (): TypeExpr => {
    // Function type: [async] fn(A, B) -> R
    if (
      peek().kind === 'keyword' &&
      (peek().value === 'fn' || (peek().value === 'async' && peek(1).value === 'fn'))
    ) {
      const start = peek().span;
      const isAsync = match('keyword', 'async');
      expect('keyword', 'fn');
      expect('punct', '(');
      const params: TypeExpr[] = [];
      skipNewlines();
      while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ')')) {
        params.push(parseTypeExpr());
        skipNewlines();
        if (!match('punct', ',')) break;
        skipNewlines();
      }
      expect('punct', ')');
      expect('op', '->');
      const ret = parseTypeExpr();
      return { kind: 'FnTypeExpr', params, ret, isAsync, span: mergeSpans(start, ret.span) };
    }

    const firstTok = expect('ident', undefined, 'Provide a type name such as Int, Float, Text, Bool, or List<T>.');
    let moduleAlias: string | undefined;
    let name = firstTok.value;
    let endSpan = firstTok.span;

    if (match('punct', '.')) {
      moduleAlias = firstTok.value;
      const memberTok = expect('ident', undefined, 'Expected type name after module alias.');
      name = memberTok.value;
      endSpan = memberTok.span;
    }

    let typeArgs: TypeExpr[] | undefined;
    if (match('op', '<')) {
      typeArgs = [];
      skipNewlines();
      while (peek().kind !== 'eof' && !(peek().kind === 'op' && peek().value === '>')) {
        typeArgs.push(parseTypeExpr());
        skipNewlines();
        if (!match('punct', ',')) break;
        skipNewlines();
      }
      endSpan = expect('op', '>', 'Close generic type arguments with `>`.').span;
    }

    let ty: TypeExpr = {
      kind: 'NamedType',
      ...(moduleAlias ? { moduleAlias } : {}),
      name,
      ...(typeArgs ? { typeArgs } : {}),
      span: mergeSpans(firstTok.span, endSpan),
    };
    if (match('op', '?')) {
      ty = { kind: 'OptionalType', inner: ty, span: mergeSpans(ty.span, peek(-1).span) };
    }
    return ty;
  };

  const parseMetaScalar = (): string => {
    const t = peek();
    if (
      t.kind === 'text' ||
      t.kind === 'int' ||
      t.kind === 'float' ||
      (t.kind === 'keyword' && (t.value === 'true' || t.value === 'false'))
    ) {
      return advance().value;
    }
    const errTok = expect('text', undefined, 'Metadata value must be a string, number, or boolean.');
    if (peek().kind !== 'eof' && !(peek().kind === 'punct' && (peek().value === ',' || peek().value === '}' || peek().value === ']'))) {
      advance();
    }
    return errTok.value;
  };

  const parseMetaBlock = (header: 'app' | 'project'): MetaBlockDecl => {
    const start = expect('ident', header).span;
    skipNewlines();
    expect('punct', '{');
    const fields: Record<string, string | string[] | Record<string, string>> = {};
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const before = pos;
      const keyTok = expect('ident', undefined, 'Expected metadata field name (e.g. id, name, version).');
      expect('punct', ':');
      skipNewlines();
      if (match('punct', '[')) {
        const items: string[] = [];
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ']')) {
          const itemBefore = pos;
          items.push(parseMetaScalar());
          skipNewlines();
          match('punct', ',');
          skipNewlines();
          if (pos === itemBefore) advance();
        }
        expect('punct', ']');
        fields[keyTok.value] = items;
      } else if (match('punct', '{') || match('map_start')) {
        const mapObj: Record<string, string> = {};
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
          const mapBefore = pos;
          const mk = peek().kind === 'text' ? advance().value : expect('ident').value;
          expect('punct', ':');
          skipNewlines();
          mapObj[mk] = parseMetaScalar();
          skipNewlines();
          match('punct', ',');
          skipNewlines();
          if (pos === mapBefore) advance();
        }
        expect('punct', '}');
        fields[keyTok.value] = mapObj;
      } else {
        fields[keyTok.value] = parseMetaScalar();
      }
      skipNewlines();
      match('punct', ',');
      skipNewlines();
      if (pos === before) advance();
    }
    const end = expect('punct', '}').span;
    return { kind: 'MetaBlockDecl', header, fields, span: mergeSpans(start, end) };
  };

  const parseUse = (): UseDecl => {
    const start = expect('keyword', 'use').span;
    let modPath = '';
    let defaultAlias = '';
    let end = start;

    if (peek().kind === 'text') {
      const strTok = advance();
      modPath = strTok.value;
      end = strTok.span;
      const clean = modPath.replace(/\.loom$/, '');
      const parts = clean.split('/').filter((s) => s && s !== '.' && s !== '..');
      defaultAlias = parts[parts.length - 1] || 'mod';
    } else {
      const segments: string[] = [];
      while (peek().kind === 'punct' && peek().value === '.') {
        advance();
        if (peek().kind === 'punct' && peek().value === '.') {
          advance();
          segments.push('..');
        } else {
          segments.push('.');
        }
        expect('op', '/', 'Expected `/` in relative module path (e.g. `use ./models`).');
      }
      const first = expect('ident', undefined, 'Expected module name after `use`.');
      segments.push(first.value);
      end = first.span;
      while (match('op', '/')) {
        const seg = expect('ident', undefined, 'Expected module segment after `/`.');
        segments.push(seg.value);
        end = seg.span;
      }
      modPath = segments.join('/');
      defaultAlias = segments[segments.length - 1] || first.value;
    }

    let alias = defaultAlias;
    if (match('keyword', 'as')) {
      const aliasTok = expect('ident', undefined, 'Expected alias identifier after `as`.');
      alias = aliasTok.value;
      end = aliasTok.span;
    }
    return { kind: 'UseDecl', path: modPath, alias, span: mergeSpans(start, end) };
  };

  const parseRecordDecl = (isPublic: boolean): RecordDecl => {
    const start = expect('keyword', 'record').span;
    const nameTok = expect('ident', undefined, 'Expected a record type name.');
    const typeParams = parseTypeParams();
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
        span: mergeSpans(fName.span, defaultValue ? defaultValue.span : typeExpr.span),
      });
      skipNewlines();
      match('punct', ',');
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'RecordDecl', name: nameTok.value, isPublic, typeParams, fields, span: mergeSpans(start, end) };
  };

  const parseChoiceDecl = (isPublic: boolean): ChoiceDecl => {
    const start = expect('keyword', 'choice').span;
    const nameTok = expect('ident', undefined, 'Expected a choice type name.');
    const typeParams = parseTypeParams();
    skipNewlines();
    expect('punct', '{');
    const variants: ChoiceVariantDecl[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const vTok = expect('ident', undefined, 'Expected choice variant name.');
      const fields: ChoiceVariantDecl['fields'] = [];
      let endSpan = vTok.span;
      if (match('punct', '(')) {
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ')')) {
          const fnTok = expect('ident');
          expect('punct', ':');
          const fTy = parseTypeExpr();
          fields.push({ name: fnTok.value, typeExpr: fTy, span: mergeSpans(fnTok.span, fTy.span) });
          skipNewlines();
          if (!match('punct', ',')) break;
          skipNewlines();
        }
        endSpan = expect('punct', ')').span;
      }
      variants.push({ name: vTok.value, fields, span: mergeSpans(vTok.span, endSpan) });
      skipNewlines();
      match('punct', ',');
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'ChoiceDecl', name: nameTok.value, isPublic, typeParams, variants, span: mergeSpans(start, end) };
  };

  const parseTraitDecl = (isPublic: boolean): TraitDecl => {
    const start = expect('keyword', 'trait').span;
    const nameTok = expect('ident', undefined, 'Expected trait name.');
    skipNewlines();
    expect('punct', '{');
    const methods: TraitMethodSig[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const mStart = peek().span;
      const isAsync = match('keyword', 'async');
      expect('keyword', 'fn');
      const mName = expect('ident');
      const params = parseParams();
      let returnType: TypeExpr | undefined;
      if (match('op', '->')) {
        returnType = parseTypeExpr();
      }
      methods.push({
        name: mName.value,
        isAsync,
        params,
        ...(returnType ? { returnType } : {}),
        span: mergeSpans(mStart, returnType ? returnType.span : peek(-1).span),
      });
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'TraitDecl', name: nameTok.value, isPublic, methods, span: mergeSpans(start, end) };
  };

  const parseImplementDecl = (): ImplementDecl => {
    const start = expect('keyword', 'implement').span;
    const traitTok = expect('ident', undefined, 'Expected trait name after `implement`.');
    expect('keyword', 'for', 'Use `implement TraitName for TypeName { ... }`.');
    const targetTok = expect('ident', undefined, 'Expected target type name after `for`.');
    skipNewlines();
    expect('punct', '{');
    const methods: FnDecl[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const isAsync = match('keyword', 'async');
      methods.push(parseFnDecl(true, isAsync, false));
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return {
      kind: 'ImplementDecl',
      traitName: traitTok.value,
      targetType: targetTok.value,
      methods,
      span: mergeSpans(start, end),
    };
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
        span: mergeSpans(pTok.span, typeExpr ? typeExpr.span : pTok.span),
      });
      skipNewlines();
      if (!match('punct', ',')) break;
      skipNewlines();
    }
    expect('punct', ')');
    return params;
  };

  const parseFnDecl = (isPublic: boolean, isAsync: boolean, isWorker: boolean): FnDecl => {
    const start = expect('keyword', 'fn').span;
    const nameTok = expect('ident', undefined, 'Expected function name after `fn`.');
    const typeParams = parseTypeParams();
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
      isWorker,
      typeParams,
      params,
      ...(returnType ? { returnType } : {}),
      body,
      span: mergeSpans(start, body.span),
    };
  };

  const parseBlock = (): Block => {
    const start = expect('punct', '{').span;
    const statements: Stmt[] = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const before = pos;
      statements.push(parseStmt());
      if (pos === before) {
        synchronizeStmt();
        if (pos === before) advance();
      }
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { kind: 'Block', statements, span: mergeSpans(start, end) };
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
        span: mergeSpans(kw.span, init.span),
      };
    }

    if (t.kind === 'keyword' && t.value === 'defer') {
      const start = advance().span;
      skipNewlines();
      const body = peek().kind === 'punct' && peek().value === '{' ? parseBlock() : parseExpr();
      return { kind: 'DeferStmt', body, span: mergeSpans(start, body.span) };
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
        span: mergeSpans(start, elseBranch ? elseBranch.span : thenBlock.span),
      };
    }

    if (t.kind === 'keyword' && t.value === 'for') {
      const start = advance().span;
      const bindTok = expect('ident', undefined, 'Expected loop variable name after `for`.');
      expect('keyword', 'in', 'Use `for item in collection { ... }`.');
      const iterable = parseExpr();
      skipNewlines();
      const body = parseBlock();
      return { kind: 'ForStmt', binding: bindTok.value, iterable, body, span: mergeSpans(start, body.span) };
    }

    if (t.kind === 'keyword' && t.value === 'while') {
      const start = advance().span;
      const condition = parseExpr();
      skipNewlines();
      const body = parseBlock();
      return { kind: 'WhileStmt', condition, body, span: mergeSpans(start, body.span) };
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
      return { kind: 'ReturnStmt', value, span: mergeSpans(start, value.span) };
    }

    const expr = parseExpr();
    if (match('op', '=')) {
      const value = parseExpr();
      return { kind: 'AssignStmt', target: expr, value, span: mergeSpans(expr.span, value.span) };
    }
    return { kind: 'ExprStmt', expr, span: expr.span };
  };

  const parseExpr = (minPrec = 1): Expr => {
    let left = parseUnary();

    while (true) {
      // `expr with { field: value, ... }` copy-update
      if (peek().kind === 'keyword' && peek().value === 'with') {
        advance();
        skipNewlines();
        expect('punct', '{', 'Use `record_val with { field: new_value }`.');
        const updates: Array<{ name: string; value: Expr; span: SourceSpan }> = [];
        skipNewlines();
        while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
          const fTok = expect('ident');
          expect('punct', ':');
          const v = parseExpr();
          updates.push({ name: fTok.value, value: v, span: mergeSpans(fTok.span, v.span) });
          skipNewlines();
          match('punct', ',');
          skipNewlines();
        }
        const end = expect('punct', '}').span;
        left = { kind: 'WithExpr', base: left, updates, span: mergeSpans(left.span, end) };
        continue;
      }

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
        span: mergeSpans(left.span, right.span),
      };
    }

    return left;
  };

  const parseUnary = (): Expr => {
    if (peek().kind === 'keyword' && peek().value === 'await') {
      const start = advance().span;
      const inner = parseUnary();
      if (inner.kind === 'TryExpr') {
        return {
          kind: 'TryExpr',
          expr: { kind: 'AwaitExpr', expr: inner.expr, span: mergeSpans(start, inner.expr.span) },
          span: mergeSpans(start, inner.span),
        };
      }
      return { kind: 'AwaitExpr', expr: inner, span: mergeSpans(start, inner.span) };
    }
    if (peek().kind === 'op' && (peek().value === '!' || peek().value === '-')) {
      const opTok = advance();
      const operand = parseUnary();
      return {
        kind: 'UnaryExpr',
        op: opTok.value as '!' | '-',
        operand,
        span: mergeSpans(opTok.span, operand.span),
      };
    }
    return parsePostfix();
  };

  const parseRecordFields = (): { fields: Array<{ name: string; value: Expr; span: SourceSpan }>; end: SourceSpan } => {
    expect('punct', '{');
    const fields: Array<{ name: string; value: Expr; span: SourceSpan }> = [];
    skipNewlines();
    while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
      const fname = expect('ident');
      expect('punct', ':');
      const value = parseExpr();
      fields.push({ name: fname.value, value, span: mergeSpans(fname.span, value.span) });
      skipNewlines();
      match('punct', ',');
      skipNewlines();
    }
    const end = expect('punct', '}').span;
    return { fields, end };
  };

  const parsePostfix = (): Expr => {
    let expr = parsePrimary();
    while (true) {
      if (match('punct', '.')) {
        const prop = expect('ident', undefined, 'Expected property or method name after `.`.');
        // Module-qualified record init: `mod.RecordName { ... }`
        if (
          expr.kind === 'Identifier' &&
          /^[A-Z]/.test(prop.value) &&
          peek().kind === 'punct' &&
          peek().value === '{'
        ) {
          const { fields, end } = parseRecordFields();
          expr = {
            kind: 'RecordInitExpr',
            moduleAlias: expr.name,
            typeName: prop.value,
            fields,
            span: mergeSpans(expr.span, end),
          };
          continue;
        }
        expr = {
          kind: 'MemberExpr',
          object: expr,
          property: prop.value,
          span: mergeSpans(expr.span, prop.span),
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
        expr = { kind: 'CallExpr', callee: expr, args, span: mergeSpans(expr.span, end) };
      } else if (match('punct', '[')) {
        const index = parseExpr();
        const end = expect('punct', ']').span;
        expr = { kind: 'IndexExpr', object: expr, index, span: mergeSpans(expr.span, end) };
      } else if (match('op', '?')) {
        expr = { kind: 'TryExpr', expr, span: mergeSpans(expr.span, peek(-1).span) };
      } else {
        break;
      }
    }
    return expr;
  };

  const parseTemplateExpr = (): Expr => {
    const startTok = advance(); // template_start
    const parts: Array<{ kind: 'text'; value: string; span: SourceSpan } | { kind: 'expr'; expr: Expr; span: SourceSpan }> = [];
    if (startTok.value.length > 0) {
      parts.push({ kind: 'text', value: startTok.value, span: startTok.span });
    }
    let endSpan = startTok.span;
    while (peek().kind !== 'eof') {
      if (match('interp_start')) {
        const inner = parseExpr();
        const closeTok = expect('interp_end', undefined, 'Close interpolation with `}`.');
        parts.push({ kind: 'expr', expr: inner, span: mergeSpans(inner.span, closeTok.span) });
        endSpan = closeTok.span;
      }
      if (peek().kind === 'template_mid') {
        const mid = advance();
        if (mid.value.length > 0) parts.push({ kind: 'text', value: mid.value, span: mid.span });
        endSpan = mid.span;
        continue;
      }
      if (peek().kind === 'template_end') {
        const endTok = advance();
        if (endTok.value.length > 0) parts.push({ kind: 'text', value: endTok.value, span: endTok.span });
        endSpan = endTok.span;
        break;
      }
      break;
    }
    return { kind: 'TemplateExpr', parts, span: mergeSpans(startTok.span, endSpan) };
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
      return { kind: 'TextLiteral', value: t.value, span: t.span };
    }
    if (t.kind === 'template_start') {
      return parseTemplateExpr();
    }
    if (t.kind === 'keyword' && (t.value === 'true' || t.value === 'false')) {
      advance();
      return { kind: 'BoolLiteral', value: t.value === 'true', span: t.span };
    }
    if (t.kind === 'keyword' && t.value === 'None') {
      advance();
      return { kind: 'NoneExpr', span: t.span };
    }

    // Ok(), Ok(val), Err(val), Some(val)
    if (t.kind === 'keyword' && (t.value === 'Ok' || t.value === 'Err' || t.value === 'Some')) {
      const kw = advance();
      expect('punct', '(');
      if (kw.value === 'Ok' && peek().kind === 'punct' && peek().value === ')') {
        const end = advance().span;
        return { kind: 'OkExpr', span: mergeSpans(kw.span, end) };
      }
      const value = parseExpr();
      const end = expect('punct', ')').span;
      const span = mergeSpans(kw.span, end);
      if (kw.value === 'Ok') return { kind: 'OkExpr', value, span };
      if (kw.value === 'Err') return { kind: 'ErrExpr', value, span };
      return { kind: 'SomeExpr', value, span };
    }

    // Map literal: `#{ key: value, ... }`
    if (t.kind === 'map_start') {
      const start = advance().span;
      const entries: Array<{ key: Expr; value: Expr; span: SourceSpan }> = [];
      skipNewlines();
      while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === '}')) {
        let key: Expr;
        if (peek().kind === 'ident' && peek(1).kind === 'punct' && peek(1).value === ':') {
          const kt = advance();
          key = { kind: 'TextLiteral', value: kt.value, span: kt.span };
        } else {
          key = parseExpr();
        }
        expect('punct', ':');
        const value = parseExpr();
        entries.push({ key, value, span: mergeSpans(key.span, value.span) });
        skipNewlines();
        if (!match('punct', ',')) break;
        skipNewlines();
      }
      const end = expect('punct', '}').span;
      return { kind: 'MapExpr', entries, span: mergeSpans(start, end) };
    }

    // Lambda: `[async] fn(params) { ... }` or `[async] fn(params) => expr` or `[async] fn(params) expr`
    if (t.kind === 'keyword' && (t.value === 'fn' || (t.value === 'async' && peek(1).value === 'fn'))) {
      const start = t.span;
      const isAsync = match('keyword', 'async');
      expect('keyword', 'fn');
      const params = parseParams();
      skipNewlines();
      match('op', '=>');
      skipNewlines();
      const body = peek().kind === 'punct' && peek().value === '{' ? parseBlock() : parseExpr();
      return { kind: 'LambdaExpr', isAsync, params, body, span: mergeSpans(start, body.span) };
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
      return { kind: 'IfExpr', condition, thenBlock, elseBlock, span: mergeSpans(start, elseBlock.span) };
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
        let pattern: MatchPattern;
        if (match('keyword', 'Ok')) {
          expect('punct', '(');
          const bind = peek().kind === 'punct' && peek().value === ')' ? '_' : expect('ident').value;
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
        } else if (peek().kind === 'ident' && /^[A-Z]/.test(peek().value)) {
          const variant = advance().value;
          const bindings: string[] = [];
          if (match('punct', '(')) {
            skipNewlines();
            while (peek().kind !== 'eof' && !(peek().kind === 'punct' && peek().value === ')')) {
              bindings.push(expect('ident').value);
              skipNewlines();
              if (!match('punct', ',')) break;
              skipNewlines();
            }
            expect('punct', ')');
          }
          pattern = { kind: 'VariantPattern', variant, bindings };
        } else {
          const w = expect('ident');
          pattern = { kind: 'WildcardPattern', binding: w.value === '_' ? undefined : w.value };
        }
        expect('op', '=>', 'Separate match pattern and body with `=>`.');
        skipNewlines();
        const body = peek().kind === 'punct' && peek().value === '{' ? parseBlock() : parseExpr();
        arms.push({ pattern, body, span: mergeSpans(armStart, body.span) });
        skipNewlines();
        match('punct', ',');
        skipNewlines();
      }
      const end = expect('punct', '}').span;
      return { kind: 'MatchExpr', subject, arms, span: mergeSpans(start, end) };
    }

    if (match('punct', '(')) {
      const start = peek(-1).span;
      if (match('punct', ')')) {
        return { kind: 'UnitLiteral', span: mergeSpans(start, peek(-1).span) };
      }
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
      return { kind: 'ListExpr', elements, span: mergeSpans(start, end) };
    }

    // Disambiguate `{}` (empty block is NOT a map literal!)
    if (t.kind === 'punct' && t.value === '{') {
      diagnostics.push({
        code: 'E104',
        severity: 'error',
        message: 'Unexpected `{` in expression position.',
        span: t.span,
        why: '`{}` is reserved for blocks and record literals, never maps.',
        hint: 'Use `Map.new()` for an empty map or `#{ key: value }` for a map literal.',
      });
      parseBlock();
      return { kind: 'UnitLiteral', span: t.span };
    }

    if (t.kind === 'ident') {
      const idTok = advance();
      if (/^[A-Z]/.test(idTok.value) && peek().kind === 'punct' && peek().value === '{') {
        const { fields, end } = parseRecordFields();
        return { kind: 'RecordInitExpr', typeName: idTok.value, fields, span: mergeSpans(idTok.span, end) };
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
    return { kind: 'UnitLiteral', span: t.span };
  };

  const declarations: TopLevelDecl[] = [];
  skipNewlines();
  while (peek().kind !== 'eof') {
    const t = peek();
    if (t.kind === 'ident' && (t.value === 'app' || t.value === 'project') && peek(1).kind === 'punct' && peek(1).value === '{') {
      declarations.push(parseMetaBlock(t.value));
    } else if (t.kind === 'keyword' && t.value === 'use') {
      declarations.push(parseUse());
    } else if (t.kind === 'keyword' && t.value === 'implement') {
      declarations.push(parseImplementDecl());
    } else {
      const isPublic = match('keyword', 'pub');
      const isWorker = match('keyword', 'worker');
      const isAsync = match('keyword', 'async');
      if (peek().kind === 'keyword' && peek().value === 'record') {
        declarations.push(parseRecordDecl(isPublic));
      } else if (peek().kind === 'keyword' && peek().value === 'choice') {
        declarations.push(parseChoiceDecl(isPublic));
      } else if (peek().kind === 'keyword' && peek().value === 'trait') {
        declarations.push(parseTraitDecl(isPublic));
      } else if (peek().kind === 'keyword' && peek().value === 'fn') {
        declarations.push(parseFnDecl(isPublic, isAsync || isWorker, isWorker));
      } else {
        diagnostics.push({
          code: 'E103',
          severity: 'error',
          message: `Unexpected top-level token "${peek().value || peek().kind}".`,
          span: peek().span,
          hint: 'Top-level declarations must start with `app`, `project`, `use`, `record`, `choice`, `trait`, `implement`, or `fn`.',
        });
        advance();
        synchronizeTopLevel();
      }
    }
    skipNewlines();
  }

  const startSpan = tokens[0]?.span ?? { file, start: 0, end: 0, line: 1, col: 1 };
  const endSpan = tokens[tokens.length - 1]?.span ?? startSpan;
  return {
    program: { kind: 'Program', file, declarations, span: mergeSpans(startSpan, endSpan) },
    diagnostics,
  };
}
