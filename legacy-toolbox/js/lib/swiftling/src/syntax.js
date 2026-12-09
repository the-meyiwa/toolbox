// Turns msf's tree into a clean Swift syntax tree. msf's quirks — node ranges
// that start mid-expression, labels read from tokens, `let` stored beside the
// pattern it applies to, unparsed string interpolation — are absorbed here, so
// the checker and the runner only ever see well-formed nodes with real positions.
import { TOKEN, KEYWORD, ACCESSOR } from './msfTables.js';

const PAT_OPTIONAL = 18;          // parser/pattern.c
const PAT_OPTIONAL2 = 19;         // parser/pattern.c: `x??`
const PROTO_REQ_IS_FUNC = 23;     // parser/type.c
const RANGE_PREFIX = 16;          // parser/expression/prefix.c
const RANGE_POSTFIX = 17;         // parser/expression/pratt.c
const RANGE_UNBOUNDED = 18;

export class SyntaxError2 extends Error {}

/** Scalar-count length of a token's text, so an end column matches msf's columns. */
const scalars = (s) => { let n = 0; for (const _ of s) n++; return n; };

const DECLARATIONS = new Set(['Func', 'Struct', 'Class', 'Enum', 'Protocol', 'Actor', 'Extension', 'TypeAlias', 'Import', 'OperatorDecl',
  'PrecedenceGroup', 'Init', 'Deinit', 'Subscript', 'EnumCase']);
const CHILD_KEYS = ['body', 'then', 'else', 'cases', 'catches', 'conditions', 'expr', 'init', 'value', 'target', 'lhs', 'rhs', 'operand',
  'callee', 'args', 'base', 'elems', 'pairs', 'key', 'parts', 'lower', 'upper', 'cond', 'sequence', 'where', 'subject', 'stmt', 'patterns',
  'pattern', 'sub', 'inner'];

/** Calls `visit` on every statement and expression under `n`, not entering nested declarations; `false` skips a node's children. */
export function forEachNode(n, visit) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) forEachNode(x, visit); return; }
  if (n.type && DECLARATIONS.has(n.type)) return;
  if (n.type && visit(n) === false) return;
  for (const k of CHILD_KEYS) if (n[k] && typeof n[k] === 'object') forEachNode(n[k], visit);
}

export function buildSyntax(tree, { reparse } = {}) {
  const b = new Builder(tree, reparse);
  const file = b.sourceFile(tree.root);
  return { file, errors: b.errors };
}

class Builder {
  constructor(tree, reparse, lineOffset = 0) {
    this.t = tree;
    this.reparse = reparse;
    this.errors = tree.parseErrors.map((e) => ({ line: e.line, col: e.col, message: e.message.replace(/^[^:\n]*:\d+:\d+: /, ''), kind: 'parse' }));
  }

  // ── tokens ────────────────────────────────────────────────────────────────
  kw(i) { const o = i * 8; return i >= 0 && i < this.t.tokenCount ? this.t.tok[o + 5] : -1; }
  isKw(i, name) { return this.kw(i) === KEYWORD[name]; }
  txt(i) { return this.t.tokenText(i); }
  ttype(i) { return i >= 0 && i < this.t.tokenCount ? this.t.tok[i * 8] : -1; }
  isPunct(i, ch) { return this.ttype(i) === TOKEN.PUNCT && this.txt(i) === ch; }
  isOpTok(i, s) { return this.ttype(i) === TOKEN.OPERATOR && this.txt(i) === s; }
  loc(i) {
    const k = Math.max(0, Math.min(i, this.t.tokenCount - 1)), o = k * 8;
    return { line: this.t.tok[o + 3], col: this.t.tok[o + 4] };
  }
  endLoc(i) {
    const k = Math.max(0, Math.min(i, this.t.tokenCount - 1)), o = k * 8;
    return { line: this.t.tok[o + 3], col: this.t.tok[o + 4] + scalars(this.txt(k)) };
  }

  /** Real extent of a node: msf's ranges can start at an operator or an opening paren. */
  span(n) {
    let lo = n.tok, hi = n.end;
    const walk = (m) => {
      if (m.end > m.tok) { if (m.tok < lo || lo >= hi) lo = Math.min(lo, m.tok); hi = Math.max(hi, m.end); }
      for (const c of m.children) walk(c);
    };
    walk(n);
    if (hi <= lo) hi = lo + 1;
    return { lo, hi };
  }

  pos(n, extra = {}) {
    const { lo, hi } = this.span(n);
    return { loc: this.loc(lo), end: this.endLoc(hi - 1), ...extra };
  }

  fail(n, message) { this.errors.push({ ...this.loc(n.tok), message, kind: 'parse' }); }

  // ── declarations ──────────────────────────────────────────────────────────
  sourceFile(root) {
    return { type: 'SourceFile', body: shareTypes(root ? root.children.map((c) => this.stmt(c)).filter(Boolean) : []) };
  }

  access(n) {
    for (const m of ['PRIVATE', 'FILEPRIVATE', 'INTERNAL', 'PUBLIC', 'OPEN', 'PACKAGE']) if (n.mod(m)) return m.toLowerCase();
    return null;
  }

  /** Walks back over modifier keywords before a declaration's name to see what introduced it. */
  introducer(n) {
    for (let i = n.tok - 1; i >= 0 && i >= n.tok - 12; i--) {
      const k = this.kw(i);
      if (k === KEYWORD.FUNC || k === KEYWORD.VAR || k === KEYWORD.LET || k === KEYWORD.INIT
          || k === KEYWORD.SUBSCRIPT || k === KEYWORD.CLASS || k === KEYWORD.STRUCT || k === KEYWORD.ENUM
          || k === KEYWORD.PROTOCOL || k === KEYWORD.CASE || k === KEYWORD.TYPEALIAS) {
        // `class func` / `class var`: a CLASS keyword immediately before the introducer.
        const before = this.kw(i - 1);
        return { at: i, kw: k, classMember: before === KEYWORD.CLASS };
      }
    }
    return { at: n.tok, kw: -1, classMember: false };
  }

  common(n) {
    return {
      access: this.access(n),
      static: n.mod('STATIC'),
      final: n.mod('FINAL'),
      override: n.mod('OVERRIDE'),
      mutating: n.mod('MUTATING'),
      nonmutating: n.mod('NONMUTATING'),
      required: n.mod('REQUIRED'),
      convenience: n.mod('CONVENIENCE'),
      lazy: n.mod('LAZY'),
      weak: n.mod('WEAK'),
      unowned: n.mod('UNOWNED'),
      indirect: n.mod('INDIRECT'),
    };
  }

  typeParams(n) {
    return n.all('GENERIC_PARAM').map((g) => ({
      name: this.txt(g.tok),
      loc: this.loc(g.tok),
      constraints: g.children.filter((c) => c.kind === 'CONFORMANCE').flatMap((c) => c.children.map((t) => this.typeRef(t))),
    }));
  }

  whereClause(n) {
    const w = n.child('WHERE_CLAUSE');
    if (!w) return [];
    return w.children.map((r) => {
      const [l, rt] = r.children;
      const same = r.name === '==';
      return { kind: same ? 'same' : 'conforms', left: this.typeRef(l), right: this.typeRef(rt), loc: this.loc(l.tok) };
    });
  }

  inherits(n) {
    return n.children.filter((c) => c.kind === 'CONFORMANCE').flatMap((c) => c.children.map((t) => this.typeRef(t)));
  }

  memberBlock(n) {
    const block = n.child('BLOCK');
    return block ? shareTypes(block.children.map((c) => this.decl(c)).filter(Boolean)) : [];
  }

  decl(n) {
    const s = this.stmt(n);
    return s;
  }

  nominal(n, kind) {
    const intro = this.introducer(n);
    return {
      type: kind,
      name: n.name,
      nameLoc: this.loc(n.a),
      loc: this.loc(intro.at),
      generics: this.typeParams(n),
      inherits: this.inherits(n),
      where: this.whereClause(n),
      members: kind === 'Protocol' ? this.protocolMembers(n) : this.memberBlock(n),
      ...this.common(n),
    };
  }

  protocolMembers(n) {
    return n.children.filter((c) => c.kind === 'PROTOCOL_REQ').map((r) => {
      // An `init` requirement's own token is its introducer; scanning back would find the previous requirement's.
      const intro = this.isKw(r.tok, 'INIT') ? { at: r.tok, kw: KEYWORD.INIT } : this.introducer(r);
      const base = { loc: this.loc(intro.at), nameLoc: this.loc(r.tok), static: r.mod('STATIC'), mutating: r.mod('MUTATING'), requirement: true };
      if (r.mod('PROTOCOL_ASSOC_TYPE') && this.isAssociated(r)) {
        // Bounds follow the name after `:`; a default follows `=`. msf gives both as bare type children.
        let eq = -1;
        for (let i = r.tok + 1; i < r.end; i++) if (this.txt(i) === '=') { eq = i; break; }
        const types = r.children.filter((c) => c.kind.startsWith('TYPE_'));
        const bounds = types.filter((c) => eq < 0 || c.tok < eq).map((c) => this.typeRef(c));
        const dflt = eq < 0 ? null : types.find((c) => c.tok > eq);
        return { type: 'AssociatedType', name: this.txt(r.tok), inherits: [...this.inherits(r), ...bounds], default: dflt ? this.typeRef(dflt) : null, ...base };
      }
      if (intro.kw === KEYWORD.INIT || this.isKw(r.tok, 'INIT')) {
        return { type: 'Init', params: this.params(r), failable: r.mod('FAILABLE') ? '?' : null, throws: r.mod('THROWS'), body: null,
          generics: this.typeParams(r), where: this.whereClause(r), ...base };
      }
      if (r.flag(PROTO_REQ_IS_FUNC) || intro.kw === KEYWORD.FUNC) {
        const retNode = r.children.find((c) => c.kind.startsWith('TYPE_'));
        const name = this.txt(r.tok);
        let fixity = null;
        for (let i = intro.at - 1; i >= 0 && i >= intro.at - 4; i--) {
          if (this.isKw(i, 'PREFIX')) fixity = 'prefix'; else if (this.isKw(i, 'POSTFIX')) fixity = 'postfix';
        }
        return { type: 'Func', name, params: this.params(r), result: retNode ? this.typeRef(retNode) : null, fixity,
          isOperator: !/^[A-Za-z_$]/.test(name), throws: r.mod('THROWS') || r.mod('RETHROWS'), async: r.mod('ASYNC'),
          generics: this.typeParams(r), where: [], body: null, ...base };
      }
      const t = r.children.find((c) => c.kind.startsWith('TYPE_'));
      return { type: 'Var', isLet: false, pattern: { type: 'NamePattern', name: this.txt(r.tok), loc: this.loc(r.tok) },
        typeAnn: t ? this.typeRef(t) : null, init: null, settable: r.mod('PROTOCOL_PROP_SET'), computed: true, accessors: {}, ...base };
    });
  }

  isAssociated(r) {
    for (let i = r.tok - 1; i >= r.tok - 3 && i >= 0; i--) if (this.txt(i) === 'associatedtype') return true;
    return false;
  }

  params(n) {
    return n.children.filter((c) => c.kind === 'PARAM').map((p) => this.param(p));
  }

  /** `_ a: Int`, `to b: Int = 2`, `a: Int`, `xs: Int...`, `x: inout Int`. */
  param(p) {
    const typeNode = p.children.find((c) => c.kind.startsWith('TYPE_'));
    const defaultNode = p.children.find((c) => !c.kind.startsWith('TYPE_') && c.kind !== 'OWNERSHIP_SPEC' && c.kind !== 'ATTRIBUTE');
    let label, name = p.name;
    const nameTok = p.a;
    const before = nameTok - 1;
    let explicitLabel = false;
    if (nameTok > p.tok && (this.ttype(before) === TOKEN.IDENTIFIER || this.ttype(before) === TOKEN.KEYWORD || this.txt(before) === '_')
        && before >= p.tok) {
      label = this.txt(before) === '_' ? null : this.txt(before);
      explicitLabel = true;
    } else {
      label = name;
    }
    let type = typeNode ? this.typeRef(typeNode) : null;
    const inout = type?.kind === 'inout';
    if (inout) type = type.inner;
    return {
      label, explicitLabel, name, loc: this.loc(p.tok), nameLoc: this.loc(nameTok || p.tok), type, inout,
      variadic: p.mod('VARIADIC'), default: defaultNode ? this.expr(defaultNode) : null,
      autoclosure: typeNode ? this.hasAttr(typeNode, 'autoclosure') : false,
    };
  }

  hasAttr(n, name) {
    for (let i = n.tok; i < n.end; i++) if (this.txt(i) === '@' && this.txt(i + 1) === name) return true;
    for (let i = n.tok - 1; i >= 0 && i >= n.tok - 4; i--) if (this.txt(i) === name && this.txt(i - 1) === '@') return true;
    return false;
  }

  func(n) {
    const intro = this.introducer(n);
    const kids = n.children;
    const retNode = kids.find((c) => c.kind.startsWith('TYPE_'));
    const body = n.child('BLOCK');
    const name = n.name;
    const isOperator = name && !/^[A-Za-z_$]/.test(name) && name !== '(';
    let fixity = null;
    for (let i = intro.at - 1; i >= 0 && i >= intro.at - 4; i--) {
      if (this.isKw(i, 'PREFIX')) fixity = 'prefix';
      else if (this.isKw(i, 'POSTFIX')) fixity = 'postfix';
    }
    return {
      type: 'Func', name, nameLoc: this.loc(n.a), loc: this.loc(intro.at), fixity,
      params: this.params(n), result: retNode ? this.typeRef(retNode) : null,
      throws: n.mod('THROWS') && !n.mod('RETHROWS'), rethrows: n.mod('RETHROWS'), thrownType: this.thrownType(n), async: n.mod('ASYNC'),
      generics: this.typeParams(n), where: this.whereClause(n),
      body: body ? this.block(body) : null, isOperator, classMember: intro.classMember, unavailable: this.unavailable(n),
      rethrowsLoc: n.mod('RETHROWS') ? this.keywordLoc(n, 'rethrows') : null,
      ...this.common(n), static: n.mod('STATIC'),
    };
  }

  /** Where a keyword of this declaration's header sits, before its body. */
  keywordLoc(n, word) {
    const body = n.child('BLOCK');
    for (let i = n.tok; i < (body ? body.tok : n.end); i++) if (this.txt(i) === word) return this.loc(i);
    return this.loc(n.tok);
  }

  /** `@available(*, unavailable, message: "…")`: its message ('' without one), or null when available. */
  unavailable(n) {
    for (const a of n.children.filter((c) => c.kind === 'ATTRIBUTE' && this.txt(c.tok) === 'available')) {
      const words = [];
      for (let i = a.tok + 1; i < a.end; i++) words.push(this.txt(i));
      if (!words.includes('unavailable')) continue;
      const m = words.indexOf('message');
      return m >= 0 && words[m + 1] === ':' ? JSON.parse(words[m + 2]) : '';
    }
    return null;
  }

  /** The error type of a typed `throws(E)` clause, or null. */
  thrownType(n) {
    const c = n.child('THROWS_CLAUSE');
    const t = c?.children.find((x) => x.kind.startsWith('TYPE_'));
    return t ? this.typeRef(t) : null;
  }

  init(n) {
    const intro = this.introducer(n);
    const body = n.child('BLOCK');
    let failable = null;
    if (n.mod('FAILABLE')) failable = '?';
    if (n.mod('IMPLICITLY_UNWRAPPED_FAILABLE')) failable = '!';
    return {
      type: 'Init', loc: this.loc(intro.at), nameLoc: this.loc(intro.at), params: this.params(n), failable,
      throws: n.mod('THROWS') && !n.mod('RETHROWS'), rethrows: n.mod('RETHROWS'), thrownType: this.thrownType(n), async: n.mod('ASYNC'),
      generics: this.typeParams(n), where: this.whereClause(n),
      body: body ? this.block(body) : null, ...this.common(n),
    };
  }

  varDecl(n) {
    const isLet = n.kind === 'LET_DECL';
    const intro = this.introducer(n);
    const flags = n.b;
    const kids = n.children;
    const accessorKids = kids.filter((c) => c.kind === 'ACCESSOR_DECL');
    const bodyIds = new Set(n.refs.filter((r) => r >= 0));
    const typeNode = kids.find((c) => c.kind.startsWith('TYPE_'));
    const patternNode = kids.find((c) => c.kind === 'PATTERN_TUPLE');
    const initNode = kids.find((c) => c !== typeNode && c !== patternNode && c.kind !== 'ACCESSOR_DECL' && !bodyIds.has(c.id)
      && c.kind !== 'ATTRIBUTE');
    const accessors = {};
    for (const a of accessorKids) {
      const key = { GET: 'get', SET: 'set', WILL_SET: 'willSet', DID_SET: 'didSet', READ: 'get', MODIFY: 'set' }[a.accessor];
      const blk = a.child('BLOCK');
      accessors[key] = { body: blk ? this.block(blk) : { type: 'Block', body: [] }, param: a.a > 0 ? this.txt(a.a) : null, loc: this.loc(a.tok) };
    }
    // Shorthand getter `var x: T { expr }` hangs off data only.
    const getterRef = n.ref(0);
    if (!accessors.get && getterRef && flags & 2) accessors.get = { body: this.block(getterRef), param: null, loc: this.loc(getterRef.tok) };
    const name = n.name;
    const pattern = patternNode ? this.pattern(patternNode) : { type: 'NamePattern', name, loc: this.loc(n.a) };
    return {
      type: 'Var', isLet, pattern, loc: this.loc(intro.at), nameLoc: this.loc(n.a),
      typeAnn: typeNode ? this.typeRef(typeNode) : null,
      init: initNode ? this.expr(initNode) : null,
      computed: !!(flags & 1) || !!accessors.get,
      settable: !!(flags & 4) || !!accessors.set,
      accessors,
      setterAccess: (flags >> 8) & 0xff,
      classMember: intro.classMember,
      attributed: kids.some((c) => c.kind === 'ATTRIBUTE'),
      ...this.common(n),
    };
  }

  enumCases(n) {
    const intro = this.introducer(n);
    return {
      type: 'EnumCase', loc: this.loc(intro.at), indirect: n.mod('INDIRECT'),
      elements: n.all('ENUM_ELEMENT_DECL').map((e) => {
        const params = e.all('PARAM').map((p) => {
          const t = p.children.find((c) => c.kind.startsWith('TYPE_'));
          const unlabeled = t && t.tok === p.a;  // `square(Double)`: msf names the param after its type
          return { label: unlabeled ? null : p.name, name: unlabeled ? null : p.name, type: t ? this.typeRef(t) : null,
            default: null, loc: this.loc(p.a || p.tok) };
        });
        const raw = e.children.find((c) => c.kind !== 'PARAM');
        return { name: e.name, loc: this.loc(e.a), params: e.all('PARAM').length ? params : null, raw: raw ? this.expr(raw) : null,
          indirect: e.mod('INDIRECT') };
      }),
    };
  }

  // ── statements ────────────────────────────────────────────────────────────
  block(n) {
    const { hi } = this.span(n);
    return { type: 'Block', body: shareTypes(n.children.map((c) => this.stmt(c)).filter(Boolean)), ...this.pos(n), closeLoc: this.loc(hi - 1) };
  }

  stmt(n) {
    switch (n.kind) {
      case 'FUNC_DECL': return this.func(n);
      case 'INIT_DECL': return this.init(n);
      case 'DEINIT_DECL': { const b = n.child('BLOCK'); return { type: 'Deinit', body: b ? this.block(b) : null, loc: this.loc(this.introducer(n).at) }; }
      case 'VAR_DECL': case 'LET_DECL': return this.varDecl(n);
      case 'STRUCT_DECL': return this.nominal(n, 'Struct');
      case 'CLASS_DECL': return this.nominal(n, 'Class');
      case 'ENUM_DECL': return this.nominal(n, 'Enum');
      case 'PROTOCOL_DECL': return this.nominal(n, 'Protocol');
      case 'ACTOR_DECL': return this.nominal(n, 'Actor');
      case 'EXTENSION_DECL': return {
        type: 'Extension', target: { kind: 'name', name: n.name, args: [], loc: this.loc(n.a) }, loc: this.loc(this.introducer(n).at),
        inherits: this.inherits(n), where: this.whereClause(n), members: this.memberBlock(n), access: this.access(n),
      };
      case 'ENUM_CASE_DECL': return this.enumCases(n);
      case 'TYPEALIAS_DECL': {
        const t = n.children.find((c) => c.kind.startsWith('TYPE_'));
        return { type: 'TypeAlias', name: n.name, nameLoc: this.loc(n.a), loc: this.loc(this.introducer(n).at), generics: this.typeParams(n),
          target: t ? this.typeRef(t) : null, access: this.access(n) };
      }
      case 'SUBSCRIPT_DECL': {
        const kids = n.children;
        const ret = kids.filter((c) => c.kind.startsWith('TYPE_'));
        const accessors = {};
        for (const a of n.all('ACCESSOR_DECL')) {
          const key = { GET: 'get', SET: 'set', READ: 'get', MODIFY: 'set' }[a.accessor];
          const blk = a.child('BLOCK');
          if (key) accessors[key] = { body: blk ? this.block(blk) : { type: 'Block', body: [] }, param: a.a > 0 ? this.txt(a.a) : null };
        }
        const g = n.ref(0);
        if (!accessors.get && g) accessors.get = { body: this.block(g), param: null };
        return { type: 'Subscript', loc: this.loc(this.introducer(n).at), params: this.params(n), result: ret.length ? this.typeRef(ret[ret.length - 1]) : null,
          generics: this.typeParams(n), accessors, settable: !!(n.b & 4) || !!accessors.set, ...this.common(n) };
      }
      case 'IMPORT_DECL': return { type: 'Import', module: n.name || this.txt(n.tok), loc: this.loc(this.kwBefore(n, 'IMPORT')), nameLoc: this.loc(n.tok) };
      case 'OPERATOR_DECL': {
        const fix = this.txt(n.tok - 2);
        const group = n.child('PG_GROUP_REF');
        return { type: 'OperatorDecl', name: n.name, fixity: ['prefix', 'postfix', 'infix'].includes(fix) ? fix : 'infix',
          group: group ? group.name : null, loc: this.loc(n.tok) };
      }
      case 'PRECEDENCE_GROUP_DECL': return { type: 'PrecedenceGroup', name: n.name, loc: this.loc(n.tok) };
      case 'EXPR_STMT': {
        const e = n.children[0];
        return e ? { type: 'ExprStmt', expr: this.expr(e), ...this.pos(n) } : null;
      }
      case 'RETURN_STMT': {
        const e = n.children[0];
        return { type: 'Return', expr: e ? this.expr(e) : null, loc: this.retLoc(n), end: e ? this.pos(e).end : this.endLoc(n.tok) };
      }
      case 'THROW_STMT': return { type: 'Throw', expr: this.expr(n.children[0]), loc: this.loc(this.kwBefore(n, 'THROW')) };
      case 'BREAK_STMT': return { type: 'Break', label: n.a > 0 ? this.txt(n.a) : null, loc: this.loc(this.kwBefore(n, 'BREAK')) };
      case 'CONTINUE_STMT': return { type: 'Continue', label: n.a > 0 ? this.txt(n.a) : null, loc: this.loc(this.kwBefore(n, 'CONTINUE')) };
      case 'FALLTHROUGH_STMT': return { type: 'Fallthrough', loc: this.loc(this.kwBefore(n, 'FALLTHROUGH')) };
      case 'DEFER_STMT': return { type: 'Defer', body: this.block(n.child('BLOCK')), loc: this.loc(this.kwBefore(n, 'DEFER')) };
      case 'IF_STMT': return this.ifStmt(n);
      case 'GUARD_STMT': {
        const blocks = n.all('BLOCK');
        return { type: 'Guard', conditions: this.conditions(n.children.filter((c) => c.kind !== 'BLOCK')),
          else: this.block(blocks[blocks.length - 1]), loc: this.loc(this.kwBefore(n, 'GUARD')), elseLoc: this.loc(blocks[blocks.length - 1].tok) };
      }
      case 'WHILE_STMT': {
        const blk = n.child('BLOCK');
        return { type: 'While', label: this.loopLabel(n), conditions: this.conditions(n.children.filter((c) => c !== blk)),
          body: this.block(blk), loc: this.loc(this.kwBefore(n, 'WHILE')) };
      }
      case 'REPEAT_STMT': {
        const blk = n.child('BLOCK');
        const cond = n.children.find((c) => c !== blk);
        return { type: 'Repeat', label: this.loopLabel(n), body: this.block(blk), condition: cond ? this.expr(cond) : null, loc: this.loc(this.kwBefore(n, 'REPEAT')) };
      }
      case 'FOR_STMT': return this.forStmt(n);
      case 'SWITCH_STMT': return this.switchStmt(n);
      case 'DO_STMT': {
        const blk = n.child('BLOCK');
        return { type: 'Do', body: this.block(blk), label: this.loopLabel(n), loc: this.loc(this.kwBefore(n, 'DO')),
          catches: n.all('CATCH_CLAUSE').map((c) => this.catchClause(c)) };
      }
      case 'BLOCK': return this.block(n);
      case 'DISCARD_STMT': return null;
      case 'MACRO_EXPANSION': case 'MACRO_DECL': case 'ATTRIBUTE': case 'PRECEDENCE_GROUP': return null;
      default:
        // A bare expression at statement level (msf does this for some shapes).
        if (n.kind.endsWith('_EXPR') || n.kind.endsWith('_LITERAL')) return { type: 'ExprStmt', expr: this.expr(n), ...this.pos(n) };
        return null;
    }
  }

  kwBefore(n, name) {
    for (let i = n.tok; i >= 0 && i >= n.tok - 3; i--) if (this.isKw(i, name)) return i;
    return n.tok;
  }

  retLoc(n) { return this.loc(this.kwBefore(n, 'RETURN')); }

  loopLabel(n) {
    if (n.kind === 'WHILE_STMT' || n.kind === 'FOR_STMT' || n.kind === 'REPEAT_STMT' || n.kind === 'DO_STMT' || n.kind === 'SWITCH_STMT' || n.kind === 'IF_STMT') {
      // Labels are read from tokens: `outer: while ...`.
      const kwTok = this.kwBefore(n, { WHILE_STMT: 'WHILE', FOR_STMT: 'FOR', REPEAT_STMT: 'REPEAT', DO_STMT: 'DO', SWITCH_STMT: 'SWITCH', IF_STMT: 'IF' }[n.kind]);
      if (this.isPunct(kwTok - 1, ':') && this.ttype(kwTok - 2) === TOKEN.IDENTIFIER) return this.txt(kwTok - 2);
    }
    return null;
  }

  ifStmt(n) {
    const blocks = n.children.filter((c) => c.kind === 'BLOCK');
    const nestedIf = n.children.find((c) => c.kind === 'IF_STMT' && n.children.indexOf(c) > n.children.indexOf(blocks[0]));
    const condNodes = n.children.filter((c) => c.kind !== 'BLOCK' && c !== nestedIf);
    return {
      type: 'If', label: this.loopLabel(n), conditions: this.conditions(condNodes), then: this.block(blocks[0]),
      else: nestedIf ? this.ifStmt(nestedIf) : blocks[1] ? this.block(blocks[1]) : null,
      loc: this.loc(this.kwBefore(n, 'IF')),
    };
  }

  conditions(nodes) {
    let bindNext = null;
    return nodes.map((c) => {
      // `if case let .node(l, _, r) = x`: msf gives the leading `let` alone, then the pattern as an expression.
      if (c.kind === 'PATTERN_VALUE_BINDING' && c.name === '.' && !c.children.length) { bindNext = this.isKw(c.tok, 'VAR') || this.isKw(c.tok - 1, 'VAR') ? 'var' : 'let'; return null; }
      if (bindNext && c.kind === 'ASSIGN_EXPR') {
        const [pat, init] = c.children;
        const how = bindNext;
        bindNext = null;
        const p = pat.kind.startsWith('PATTERN_') ? this.pattern(pat) : this.exprAsPattern(this.expr(pat));
        return { kind: 'case', pattern: this.bindWholePattern(p, how), init: this.expr(init), loc: this.loc(pat.tok) };
      }
      if (c.kind === 'OPTIONAL_BINDING') {
        const init = c.children[0];
        const introTok = this.findBack(c.a, ['LET', 'VAR'], 3);
        return { kind: 'bind', isLet: !this.isKw(introTok, 'VAR'), name: c.name, nameLoc: this.loc(c.a),
          // `if let x {` shorthand: no initializer, bind the same name.
          init: init ? this.expr(init) : { type: 'Ident', name: c.name, loc: this.loc(c.a), end: this.endLoc(c.a) },
          loc: this.loc(introTok) };
      }
      if (c.kind === 'ASSIGN_EXPR' && c.mod('INDIRECT')) {
        const [pat, init] = c.children;
        return { kind: 'case', pattern: this.pattern(pat), init: this.expr(init), loc: this.loc(pat.tok) };
      }
      if (c.kind === 'AVAILABILITY_EXPR') return { kind: 'available', loc: this.loc(c.tok) };
      return { kind: 'expr', expr: this.expr(c), loc: this.pos(c).loc };
    }).filter(Boolean);
  }

  /** An enum case written as an expression (`.node(l, _, r)`, `Tree.empty`) read back as the pattern it spells. */
  exprAsPattern(e) {
    if (e.type === 'Ident' && e.name === '_') return { type: 'WildcardPattern', loc: e.loc };
    if (e.type === 'Discard') return { type: 'WildcardPattern', loc: e.loc };
    if (e.type === 'Tuple') return { type: 'TuplePattern', elems: e.elems.map((x) => ({ label: x.label, pattern: this.exprAsPattern(x.expr) })), loc: e.loc };
    const member = e.type === 'Call' ? e.callee : e;
    if (member?.type === 'Member' && (!member.base || member.base.type === 'Ident')) {
      const parent = member.base ? { kind: 'name', name: member.base.name, args: [], loc: member.base.loc } : null;
      const sub = e.type === 'Call' ? { type: 'TuplePattern', loc: e.lparenLoc || e.loc, elems: e.args.map((a) => ({ label: a.label, pattern: this.exprAsPattern(a.expr) })) } : null;
      return { type: 'EnumPattern', parent, name: member.name, sub, loc: e.loc, nameLoc: member.nameLoc };
    }
    return { type: 'ExprPattern', expr: e, loc: e.loc };
  }

  findBack(tok, names, max) {
    for (let i = tok - 1; i >= 0 && i >= tok - max; i--) for (const nm of names) if (this.isKw(i, nm)) return i;
    return tok;
  }

  forStmt(n) {
    const kids = n.children;
    const blk = kids.find((c) => c.kind === 'BLOCK');
    const forTok = this.kwBefore(n, 'FOR');
    const patNode = kids[0];
    const rest = kids.slice(1).filter((c) => c !== blk);
    const seq = rest[0], where = rest[1];
    let pattern;
    if (patNode.kind === 'PARAM') {
      if (patNode.name === '(') pattern = this.tuplePatternFromTokens(patNode.a);
      else if (patNode.name === '_') pattern = { type: 'WildcardPattern', loc: this.loc(patNode.a) };
      else pattern = { type: 'NamePattern', name: patNode.name, loc: this.loc(patNode.a), isLet: true };
    } else {
      pattern = this.pattern(patNode);
    }
    return { type: 'For', label: this.loopLabel(n), pattern, sequence: seq ? this.expr(seq) : null, where: where ? this.expr(where) : null,
      body: blk ? this.block(blk) : { type: 'Block', body: [] }, loc: this.loc(forTok), isCase: this.isKw(forTok + 1, 'CASE') };
  }

  /** `for (i, (a, b)) in ...` — msf keeps only the opening paren, so read the tuple from tokens. */
  tuplePatternFromTokens(openTok) {
    const read = (i) => {
      if (this.isPunct(i, '(')) {
        const elems = [];
        let j = i + 1;
        while (j < this.t.tokenCount && !this.isPunct(j, ')')) {
          const [p, next] = read(j);
          elems.push({ label: null, pattern: p });
          j = this.isPunct(next, ',') ? next + 1 : next;
        }
        return [{ type: 'TuplePattern', elems, loc: this.loc(i) }, j + 1];
      }
      const name = this.txt(i);
      if (name === '_') return [{ type: 'WildcardPattern', loc: this.loc(i) }, i + 1];
      return [{ type: 'NamePattern', name, loc: this.loc(i), isLet: true }, i + 1];
    };
    return read(openTok)[0];
  }

  switchStmt(n) {
    const subject = n.children[0];
    const switchTok = this.kwBefore(n, 'SWITCH');
    return {
      type: 'Switch', label: this.loopLabel(n), subject: this.expr(subject), loc: this.loc(switchTok),
      endLoc: this.endLoc(n.end - 1),
      cases: n.all('CASE_CLAUSE').map((c) => {
        const whereNode = c.ref(0);
        const isDefault = c.a === 1;
        const body = [], patterns = [];
        let bindAll = null;
        for (const k of c.children) {
          if (whereNode && k.id === whereNode.id) continue;
          const isPattern = k.kind.startsWith('PATTERN_') || (body.length === 0 && !isDefault && !this.isStatementKind(k));
          if (isPattern && body.length === 0) {
            if (k.kind === 'PATTERN_VALUE_BINDING' && k.name === '.' && !k.children.length) { bindAll = this.isKw(k.tok - 1, 'VAR') ? 'var' : 'let'; continue; }
            const p = this.pattern(k);
            patterns.push(bindAll ? this.bindWholePattern(p, bindAll) : p);
            bindAll = null;
          } else {
            const s = this.stmt(k);
            if (s) body.push(s);
          }
        }
        return { patterns, isDefault, where: whereNode ? this.expr(whereNode) : null, body, loc: this.loc(c.tok) };
      }),
    };
  }

  isStatementKind(k) {
    return ['EXPR_STMT', 'RETURN_STMT', 'BREAK_STMT', 'CONTINUE_STMT', 'FALLTHROUGH_STMT', 'THROW_STMT', 'IF_STMT', 'GUARD_STMT',
      'FOR_STMT', 'WHILE_STMT', 'REPEAT_STMT', 'SWITCH_STMT', 'DO_STMT', 'DEFER_STMT', 'VAR_DECL', 'LET_DECL', 'FUNC_DECL',
      'BLOCK', 'STRUCT_DECL', 'CLASS_DECL', 'ENUM_DECL'].includes(k.kind);
  }

  /** `case let .square(s)`: every bare name inside binds. */
  bindWholePattern(p, how) {
    const walk = (q) => {
      if (!q) return q;
      if (q.type === 'ExprPattern' && q.expr.type === 'Ident') return { type: 'NamePattern', name: q.expr.name, loc: q.loc, isLet: how === 'let' };
      if (q.type === 'TuplePattern') return { ...q, elems: q.elems.map((e) => ({ ...e, pattern: walk(e.pattern) })) };
      if (q.type === 'EnumPattern') return { ...q, sub: walk(q.sub) };
      if (q.type === 'OptionalPattern') return { ...q, inner: walk(q.inner) };
      return q;
    };
    return walk(p);
  }

  catchClause(c) {
    const blk = c.child('BLOCK');
    const pats = c.children.filter((k) => k !== blk && k.kind !== 'BINARY_EXPR');
    let pattern = null;
    if (pats.length) {
      const p = pats[0];
      // `catch let e as MyErr` arrives as an empty tuple pattern holding the binding and the cast.
      if (p.kind === 'PATTERN_TUPLE' && p.end <= p.tok && p.children.length === 2 && p.children[1].kind === 'PATTERN_TYPE') {
        const [bind, cast] = p.children;
        pattern = { type: 'CastPattern', inner: this.pattern(bind), target: this.typeRef(cast.children[0]), loc: this.loc(bind.tok) };
      } else {
        pattern = this.pattern(p);
      }
    }
    const where = c.children.find((k) => k.kind === 'BINARY_EXPR' && k !== blk);
    return { pattern, where: where ? this.expr(where) : null, body: this.block(blk), loc: this.loc(this.kwBefore(c, 'CATCH')) };
  }

  // ── patterns ──────────────────────────────────────────────────────────────
  pattern(n) {
    switch (n.kind) {
      case 'PATTERN_WILDCARD': return { type: 'WildcardPattern', loc: this.loc(n.tok) };
      case 'PATTERN_VALUE_BINDING': {
        const isLet = !this.isKw(this.findBack(n.a || n.tok, ['VAR', 'LET'], 2), 'VAR');
        const inner = n.children[0];
        if (inner) return this.bindWholePattern(this.pattern(inner), isLet ? 'let' : 'var');
        const base = { type: 'NamePattern', name: n.name, loc: this.loc(n.a || n.tok), isLet };
        const once = n.flag(PAT_OPTIONAL) ? { type: 'OptionalPattern', inner: base, loc: base.loc } : base;
        return n.flag(PAT_OPTIONAL2) ? { type: 'OptionalPattern', inner: once, loc: base.loc } : once;
      }
      case 'PATTERN_TUPLE': {
        // `let x as T` arrives as an empty tuple pattern holding the binding and the cast.
        if (n.end <= n.tok && n.children.length === 2 && n.children[1].kind === 'PATTERN_TYPE') {
          const [bind, cast] = n.children;
          return { type: 'CastPattern', inner: this.pattern(bind), target: this.typeRef(cast.children[0]), loc: this.loc(bind.tok) };
        }
        const elems = [];
        let bindNext = null;
        for (const c of n.children) {
          if (c.kind === 'PATTERN_VALUE_BINDING' && c.name === '.' && !c.children.length) { bindNext = this.isKw(c.tok - 1, 'VAR') ? 'var' : 'let'; continue; }
          let p = this.pattern(c);
          if (bindNext) { p = this.bindWholePattern(p, bindNext); bindNext = null; }
          elems.push({ label: c.label, pattern: p });
        }
        return { type: 'TuplePattern', elems, loc: this.loc(n.tok) };
      }
      case 'PATTERN_ENUM': {
        const typeChild = n.children.find((c) => c.kind === 'TYPE_IDENT');
        const payload = n.children.filter((c) => c !== typeChild);
        const elems = [];
        let bindNext = null, label = null;
        for (const c of payload) {
          if (c.kind === 'PATTERN_VALUE_BINDING' && c.name === '.' && !c.children.length) { bindNext = this.isKw(c.tok - 1, 'VAR') ? 'var' : 'let'; continue; }
          // `.rect(width: w, …)`: msf gives the label as a bare name just before `:`.
          if (c.kind === 'IDENT_EXPR' && this.txt(c.tok + 1) === ':') { label = this.txt(c.tok); continue; }
          let p = this.pattern(c);
          if (bindNext) { p = this.bindWholePattern(p, bindNext); bindNext = null; }
          elems.push({ label: label ?? c.label, pattern: p });
          label = null;
        }
        const sub = elems.length ? { type: 'TuplePattern', loc: this.loc(payload[0].tok), elems } : null;
        const dot = this.txt(n.tok) === '.';
        let parent = null;
        if (!dot && n.tok < n.a) {
          const parts = [];
          for (let i = n.tok; i < n.a - 1; i++) if (this.txt(i) !== '.') parts.push(this.txt(i));
          parent = parts.length > 1 ? { kind: 'member', path: parts, args: [], loc: this.loc(n.tok) } : { kind: 'name', name: parts[0], args: [], loc: this.loc(n.tok) };
        }
        return { type: 'EnumPattern', parent, name: n.name, sub, loc: this.loc(n.tok), nameLoc: this.loc(n.a) };
      }
      case 'PATTERN_TYPE': return { type: 'IsPattern', target: this.typeRef(n.children[0]), loc: this.loc(n.tok) };
      case 'PATTERN_RANGE': return { type: 'ExprPattern', expr: this.rangeFromPattern(n), loc: this.loc(n.tok) };
      case 'PATTERN_GUARD': return this.pattern(n.children[0]);
      case 'OPTIONAL_BINDING': return { type: 'NamePattern', name: n.name, loc: this.loc(n.a), isLet: true };
      default: {
        // A bare expression pattern: `case 7:`, `case "a":`, `case x?:`.
        const e = this.expr(n);
        if (e.type === 'ForceUnwrap' || (e.type === 'OptionalChain')) return { type: 'OptionalPattern', inner: this.exprToPattern(e.expr), loc: e.loc };
        return { type: 'ExprPattern', expr: e, loc: e.loc };
      }
    }
  }

  exprToPattern(e) {
    if (e.type === 'Ident') return { type: 'ExprPattern', expr: e, loc: e.loc };
    return { type: 'ExprPattern', expr: e, loc: e.loc };
  }

  rangeFromPattern(n) {
    const [l, r] = n.children;
    const op = n.name;
    if (n.flag(16)) return { type: 'Range', op, lower: null, upper: l ? this.expr(l) : null, ...this.pos(n), opLoc: this.loc(n.a) };
    if (!r) return { type: 'Range', op, lower: l ? this.expr(l) : null, upper: null, ...this.pos(n), opLoc: this.loc(n.a) };
    return { type: 'Binary', op, lhs: this.expr(l), rhs: this.expr(r), ...this.pos(n), opLoc: this.loc(n.a) };
  }

  // ── types ─────────────────────────────────────────────────────────────────
  typeRef(n) {
    const loc = this.loc(n.tok);
    switch (n.kind) {
      case 'TYPE_IDENT': case 'TYPE_GENERIC': {
        // `Dictionary<K, V>.Keys`: a member segment is a child with an empty
        // range naming the segment; other children are the preceding segment's
        // generic arguments.
        const segs = [{ name: this.txt(n.tok), args: [] }];
        for (const c of n.children) {
          if (c.end <= c.tok && c.kind.startsWith('TYPE_')) segs.push({ name: this.txt(c.tok), args: c.children.map((x) => this.typeRef(x)) });
          else segs[segs.length - 1].args.push(this.typeRef(c));
        }
        if (segs.length === 1) return { kind: 'name', name: segs[0].name, args: segs[0].args, loc };
        return { kind: 'member', path: segs.map((s) => s.name), segArgs: segs.map((s) => s.args), args: [], loc };
      }
      case 'TYPE_OPTIONAL': {
        const iuo = this.isOpTok(n.end - 1, '!') || this.txt(n.end - 1) === '!';
        return { kind: iuo ? 'iuo' : 'optional', inner: this.typeRef(n.children[0]), loc };
      }
      case 'TYPE_ARRAY': return { kind: 'array', elem: this.typeRef(n.children[0]), loc };
      case 'TYPE_DICT': return { kind: 'dict', key: this.typeRef(n.children[0]), value: this.typeRef(n.children[1]), loc };
      case 'TYPE_TUPLE': {
        const elems = n.children.map((c) => {
          if (c.kind === 'PARAM') {
            const t = c.children.find((x) => x.kind.startsWith('TYPE_'));
            return { label: c.name && t && c.a !== t.tok ? c.name : null, type: this.typeRef(t) };
          }
          return { label: null, type: this.typeRef(c) };
        });
        if (elems.length === 1 && !elems[0].label) return elems[0].type;  // (T) is T
        return { kind: 'tuple', elems, loc };
      }
      case 'TYPE_FUNC': {
        const params = n.children.filter((c) => c.kind === 'PARAM').map((p) => {
          const t = p.children.find((x) => x.kind.startsWith('TYPE_'));
          let ty = t ? this.typeRef(t) : null;
          const inout = ty?.kind === 'inout';
          if (inout) ty = ty.inner;
          return { type: ty, inout, variadic: p.mod('VARIADIC') };
        });
        const ret = n.children.filter((c) => c.kind.startsWith('TYPE_'));
        return { kind: 'func', params, result: ret.length ? this.typeRef(ret[ret.length - 1]) : { kind: 'tuple', elems: [], loc },
          throws: n.mod('THROWS'), thrown: this.thrownType(n), async: n.mod('ASYNC'), escaping: n.mod('ESCAPING'), loc };
      }
      case 'TYPE_INOUT': return { kind: 'inout', inner: this.typeRef(n.children[0]), loc };
      case 'TYPE_SOME': return { kind: 'some', protocols: n.children.length ? n.children.map((c) => this.typeRef(c)) : [{ kind: 'name', name: this.txt(n.tok), args: [], loc }], loc };
      case 'TYPE_ANY': return { kind: 'any', protocols: n.children.length ? n.children.map((c) => this.typeRef(c)) : [{ kind: 'name', name: this.txt(n.tok), args: [], loc }], loc };
      case 'TYPE_COMPOSITION': return { kind: 'composition', parts: n.children.map((c) => this.typeRef(c)), loc };
      default: return { kind: 'name', name: this.txt(n.tok), args: [], loc };
    }
  }

  // ── expressions ───────────────────────────────────────────────────────────
  expr(n) {
    if (!n) return null;
    const P = (extra) => ({ ...this.pos(n), ...extra });
    switch (n.kind) {
      case 'INTEGER_LITERAL': return P({ type: 'IntLit', text: this.txt(n.tok) });
      case 'FLOAT_LITERAL': return P({ type: 'FloatLit', text: this.txt(n.tok) });
      case 'BOOL_LITERAL': return P({ type: 'BoolLit', value: this.isKw(n.tok, 'TRUE') });
      case 'NIL_LITERAL': return P({ type: 'NilLit' });
      case 'STRING_LITERAL': return this.stringLiteral(n);
      case 'REGEX_LITERAL': return P({ type: 'RegexLit', text: this.txt(n.tok) });
      case 'IDENT_EXPR': {
        const name = this.txt(n.tok);
        if (!/^[A-Za-z_$`]/.test(name) && name !== '') return P({ type: 'OperatorRef', name });
        // `Result<Int, V>` in an expression: a specialized type, its arguments hung on the identifier.
        const typeArgs = n.children.filter((c) => c.kind.startsWith('TYPE_'));
        if (typeArgs.length) return P({ type: 'TypeExpr', typeRef: { kind: 'name', name, args: typeArgs.map((c) => this.typeRef(c)), loc: this.loc(n.tok) } });
        return P({ type: 'Ident', name: name.replace(/`/g, ''), nameLoc: this.loc(n.tok) });
      }
      case 'MEMBER_EXPR': {
        const base = n.children[0] || null;
        const name = n.a > 0 ? this.txt(n.a) : '';
        const nameLoc = this.loc(n.a > 0 ? n.a : n.tok);
        // `x.0` tuple access; `x.1.0` arrives as one number-shaped name and is one step per index.
        if (/^\d+(\.\d+)*$/.test(name)) {
          let e = this.expr(base);
          let col = nameLoc.col;
          for (const part of name.split('.')) {
            e = P({ type: 'TupleIndex', base: e, index: Number(part), nameLoc: { line: nameLoc.line, col } });
            col += part.length + 1;
          }
          return e;
        }
        const b = base ? this.expr(base) : null;
        // msf ends a key path at its first component; `\.name.count` is one path.
        if (b?.type === 'KeyPath') return { ...b, path: [...b.path, name], end: this.pos(n).end };
        return P({ type: 'Member', base: b, name, nameLoc, dotLoc: this.loc(n.a > 0 ? n.a - 1 : n.tok) });
      }
      case 'CALL_EXPR': return this.call(n);
      case 'SUBSCRIPT_EXPR': {
        const [base, ...args] = n.children;
        return P({ type: 'Subscript', base: this.expr(base), args: args.map((a) => ({ label: a.label, expr: this.expr(a), loc: this.pos(a).loc })),
          lbracketLoc: this.loc(n.tok) });
      }
      case 'BINARY_EXPR': {
        const [l, r] = n.children;
        const op = n.a > 0 ? this.txt(n.a) : this.txt(n.tok);
        if ((op === '...' || op === '..<') && (n.flag(RANGE_PREFIX) || n.flag(RANGE_POSTFIX) || n.flag(RANGE_UNBOUNDED) || !r)) {
          return P({ type: 'Range', op, lower: n.flag(RANGE_PREFIX) ? null : l ? this.expr(l) : null,
            upper: n.flag(RANGE_PREFIX) ? (l ? this.expr(l) : null) : r ? this.expr(r) : null, opLoc: this.loc(n.a) });
        }
        return P({ type: 'Binary', op, lhs: this.expr(l), rhs: this.expr(r), opLoc: this.loc(n.a > 0 ? n.a : n.tok) });
      }
      case 'ASSIGN_EXPR': {
        const [l, r] = n.children;
        return P({ type: 'Assign', op: n.a > 0 ? this.txt(n.a) : '=', target: this.expr(l), value: this.expr(r), opLoc: this.loc(n.a > 0 ? n.a : n.tok) });
      }
      case 'UNARY_EXPR': {
        const op = n.a > 0 ? this.txt(n.a) : this.txt(n.tok);
        const operand = n.children[0];
        if (!operand) return P({ type: 'OperatorRef', name: op });
        // `-1` is one negative literal in Swift's grammar; `- 1` is not.
        if (op === '-' && (operand.kind === 'INTEGER_LITERAL' || operand.kind === 'FLOAT_LITERAL') && n.a > 0
            && this.t.tok[n.a * 8 + 1] + 1 === this.t.tok[operand.tok * 8 + 1]) {
          return P({ type: operand.kind === 'INTEGER_LITERAL' ? 'IntLit' : 'FloatLit', text: `-${this.txt(operand.tok)}` });
        }
        const postfix = this.span(operand).lo < (n.a > 0 ? n.a : n.tok);
        return P({ type: 'Unary', op, operand: this.expr(operand), postfix, opLoc: this.loc(n.a > 0 ? n.a : n.tok) });
      }
      case 'PAREN_EXPR': return P({ type: 'Paren', expr: this.expr(n.children[0]) });
      case 'TUPLE_EXPR': {
        const elems = n.children.map((c) => ({ label: c.label, expr: this.expr(c) }));
        if (elems.length === 1 && !elems[0].label) return P({ type: 'Paren', expr: elems[0].expr });
        return P({ type: 'Tuple', elems });
      }
      case 'ARRAY_LITERAL':
        if (!n.children.length && this.spanHasColon(n)) return P({ type: 'DictLit', pairs: [] });
        return P({ type: 'ArrayLit', elems: n.children.map((c) => this.expr(c)) });
      case 'DICT_LITERAL': {
        const pairs = [];
        for (let i = 0; i + 1 < n.children.length; i += 2) pairs.push({ key: this.expr(n.children[i]), value: this.expr(n.children[i + 1]) });
        return P({ type: 'DictLit', pairs });
      }
      case 'CLOSURE_EXPR': return this.closure(n);
      case 'TRY_EXPR': {
        const kind = n.mod('WEAK') ? 'try?' : n.mod('THROWS') ? 'try!' : 'try';
        return P({ type: 'Try', kind, expr: this.expr(n.children[0]), loc: this.loc(this.kwBefore(n, 'TRY')) });
      }
      case 'AWAIT_EXPR': return P({ type: 'Await', expr: this.expr(n.children[0]) });
      case 'CAST_EXPR': {
        const [e, t] = n.children;
        const opTok = n.a > 0 ? n.a : n.tok;
        const word = this.txt(opTok);
        let kind = word;
        if (word === 'as') kind = n.mod('WEAK') ? 'as?' : this.isOpTok(opTok + 1, '!') || this.txt(opTok + 1) === '!' ? 'as!' : 'as';
        return P({ type: 'Cast', kind, expr: this.expr(e), target: this.typeRef(t), opLoc: this.loc(opTok) });
      }
      case 'OPTIONAL_CHAIN': return P({ type: 'OptionalChain', expr: this.expr(n.children[0]), qLoc: this.loc(n.tok) });
      case 'FORCE_UNWRAP': return P({ type: 'ForceUnwrap', expr: this.expr(n.children[0]), bangLoc: this.loc(n.tok) });
      case 'TERNARY_EXPR': {
        const [c, a, b2] = n.children;
        // msf's node starts at the first branch; the '?' is the token before it.
        let q = this.span(a).lo - 1;
        while (q > 0 && this.txt(q) !== '?') q--;
        return P({ type: 'Ternary', cond: this.expr(c), then: this.expr(a), else: this.expr(b2), qLoc: this.loc(q) });
      }
      case 'INOUT_EXPR': return P({ type: 'InOut', expr: this.expr(n.children[0]) });
      case 'KEY_PATH_EXPR': {
        const root = n.children.find((c) => c.kind.startsWith('TYPE_'));
        return P({ type: 'KeyPath', root: root ? this.typeRef(root) : null, path: n.name ? [n.name] : [] });
      }
      case 'IF_STMT': return P({ type: 'IfExpr', stmt: this.ifStmt(n) });
      case 'SWITCH_STMT': return P({ type: 'SwitchExpr', stmt: this.switchStmt(n) });
      case 'CONSUME_EXPR': return this.expr(n.children[0]);
      case 'MACRO_EXPANSION': return P({ type: 'Macro', name: n.a > 0 ? this.txt(n.a) : '' });
      default:
        if (n.kind.startsWith('TYPE_')) return P({ type: 'TypeExpr', typeRef: this.typeRef(n) });
        this.fail(n, `unsupported expression (${n.kind.toLowerCase()})`);
        return P({ type: 'Unsupported', what: n.kind });
    }
  }

  spanHasColon(n) {
    for (let i = n.tok; i < n.end; i++) if (this.txt(i) === ':') return true;
    return false;
  }

  call(n) {
    const [callee, ...args] = n.children;
    // `arr.contains(where:)`, `max(_:_:)`: a function named by its full name, not a call.
    if (args.length && args.every((a) => a.kind === 'IDENT_EXPR' && a.label && a.labelTok === a.tok)) {
      return { ...this.expr(callee), argLabels: args.map((a) => (a.label === '_' ? null : a.label)), end: this.pos(n).end };
    }
    const calleeExpr = this.typeLiteralCallee(callee) || this.expr(callee);
    const list = [];
    const trailing = [];
    const rparen = this.findCloseParen(n);
    for (const a of args) {
      const e = this.expr(a);
      const entry = { label: a.label, expr: e, loc: this.pos(a).loc, labelLoc: a.labelTok > 0 ? this.loc(a.labelTok) : null };
      if (a.kind === 'CLOSURE_EXPR' && ((rparen !== null && a.tok > rparen) || (rparen === null && !this.isPunct(n.tok, '(')))) {
        entry.trailing = true;
        trailing.push(entry);
      } else list.push(entry);
    }
    return {
      type: 'Call', callee: calleeExpr, args: [...list, ...trailing], trailingCount: trailing.length,
      ...this.pos(n), lparenLoc: this.isPunct(n.tok, '(') ? this.loc(n.tok) : null, rparenLoc: rparen !== null ? this.loc(rparen) : null,
    };
  }

  findCloseParen(n) {
    if (!this.isPunct(n.tok, '(')) return null;
    let depth = 0;
    for (let i = n.tok; i < this.t.tokenCount; i++) {
      const s = this.txt(i);
      if (s === '(' || s === '[' || s === '{') depth++;
      else if (s === ')' || s === ']' || s === '}') { depth--; if (depth === 0) return i; }
    }
    return null;
  }

  /** `[Int]()` and `[String: Int]()` arrive as literals of type names being called. */
  typeLiteralCallee(n) {
    const isTypeish = (c) => c.kind === 'IDENT_EXPR' && /^[A-Z]/.test(this.txt(c.tok))
      || (c.kind === 'ARRAY_LITERAL' && c.children.length === 1 && isTypeish(c.children[0]))
      || (c.kind === 'DICT_LITERAL' && c.children.length === 2 && c.children.every(isTypeish))
      || c.kind === 'MEMBER_EXPR' && c.children.length === 1 && isTypeish(c.children[0]) && /^[A-Z]/.test(c.name || '');
    const toRef = (c) => {
      if (c.kind === 'IDENT_EXPR') return { kind: 'name', name: this.txt(c.tok), args: [], loc: this.loc(c.tok) };
      if (c.kind === 'ARRAY_LITERAL') return { kind: 'array', elem: toRef(c.children[0]), loc: this.loc(c.tok) };
      if (c.kind === 'DICT_LITERAL') return { kind: 'dict', key: toRef(c.children[0]), value: toRef(c.children[1]), loc: this.loc(c.tok) };
      return { kind: 'member', path: [this.txt(c.children[0].tok), c.name], args: [], loc: this.loc(c.tok) };
    };
    if ((n.kind === 'ARRAY_LITERAL' && n.children.length === 1 && isTypeish(n.children[0]))
        || (n.kind === 'DICT_LITERAL' && n.children.length === 2 && n.children.every(isTypeish))) {
      return { type: 'TypeExpr', typeRef: toRef(n), ...this.pos(n) };
    }
    return null;
  }

  closure(n) {
    const params = [];
    let result = null, explicitParams = false;
    const captures = [];
    const body = [];
    const inTok = this.findIn(n);
    for (const c of n.children) {
      if (c.kind === 'CLOSURE_CAPTURE') {
        captures.push({ name: this.txt(c.tok), weak: c.mod('CAPTURE_WEAK'), unowned: c.mod('CAPTURE_UNOWNED'), loc: this.loc(c.tok) });
      } else if (c.kind === 'PARAM') {
        explicitParams = true;
        const t = c.children.find((x) => x.kind.startsWith('TYPE_'));
        let type = t ? this.typeRef(t) : null;
        const inout = type?.kind === 'inout';
        if (inout) type = type.inner;
        params.push({ name: c.name === '_' ? null : c.name, type, inout, loc: this.loc(c.a || c.tok) });
      } else if (c.kind.startsWith('TYPE_') && inTok !== null && c.tok < inTok) {
        result = this.typeRef(c);
      } else {
        const s = this.stmt(c);
        if (s) body.push(s);
      }
    }
    return { type: 'Closure', params, explicitParams: explicitParams || inTok !== null, result, captures, dollarCount: dollarCount(body),
      throws: n.mod('THROWS'), async: n.mod('ASYNC'), body: { type: 'Block', body, closeLoc: this.loc(this.span(n).hi - 1) }, ...this.pos(n),
      inLoc: inTok !== null ? this.loc(inTok) : null };
  }

  findIn(n) {
    let depth = 0;
    for (let i = n.tok; i < n.end; i++) {
      const s = this.txt(i);
      if (s === '{' || s === '(' || s === '[') depth++;
      else if (s === '}' || s === ')' || s === ']') depth--;
      else if (depth === 1 && this.isKw(i, 'IN')) return i;
    }
    return null;
  }

  // ── string literals ───────────────────────────────────────────────────────
  stringLiteral(n) {
    const text = this.txt(n.tok);
    const start = this.loc(n.tok);
    let parts;
    try {
      parts = decodeStringLiteral(text, start, (exprText, line, col) => this.interpolation(exprText, line, col));
    } catch (e) {
      this.errors.push({ ...start, message: e.message, kind: 'parse' });
      parts = [''];
    }
    return { type: 'StringLit', parts, multiline: text.includes('"""'), raw: text.startsWith('#'), ...this.pos(n) };
  }

  /** Parses `\( … )` with its real line and column, by padding the fragment to its original place. */
  interpolation(exprText, line, col) {
    if (!this.reparse) return { type: 'Unsupported', what: 'interpolation', loc: { line, col } };
    const padded = `${'\n'.repeat(line - 1)}${' '.repeat(col - 1)}${exprText}`;
    const sub = this.reparse(padded);
    const b = new Builder(sub, this.reparse);
    const root = sub.root;
    for (const e of b.errors) this.errors.push(e);
    const first = root && root.children[0];
    if (!first) return { type: 'Unsupported', what: 'interpolation', loc: { line, col } };
    const s = b.stmt(first);
    if (s?.type === 'ExprStmt') return s.expr;
    return { type: 'Unsupported', what: 'interpolation', loc: { line, col } };
  }
}

/**
 * Splits a Swift string literal token into text and interpolated expressions,
 * applying escapes. Handles "…", #"…"# raw strings, and """ multi-line strings
 * with indentation stripped to the closing delimiter.
 */
export function decodeStringLiteral(text, start, onInterpolation) {
  let hashes = 0;
  while (text[hashes] === '#') hashes++;
  const multiline = text.startsWith('"""', hashes);
  const quote = multiline ? '"""' : '"';
  const body = text.slice(hashes + quote.length, text.length - hashes - quote.length);
  const escape = `\\${'#'.repeat(hashes)}`;
  let lines = null, indent = '';
  if (multiline) {
    // Content starts after the newline following the opening """; indentation is the closing line's.
    lines = body.split('\n');
    indent = lines[lines.length - 1];
    if (/\S/.test(indent)) throw new Error('multi-line string literal closing delimiter must begin on a new line');
    lines = lines.slice(1, -1);
  }
  const parts = [];
  let buf = '';
  let line = start.line, col = start.col + hashes + quote.length;
  const segments = multiline ? lines.map((l, i) => ({ text: l.startsWith(indent) ? l.slice(indent.length) : l.replace(/^\s+/, ''), line: start.line + 1 + i, col: 1 + indent.length, last: i === lines.length - 1 })) : [{ text: body, line, col, last: true }];
  for (const seg of segments) {
    const s = seg.text;
    let c = seg.col, continued = false;
    for (let i = 0; i < s.length;) {
      if (s.startsWith(escape, i)) {
        const j = i + escape.length;
        const ch = s[j];
        if (ch === '(') {
          let depth = 1, k = j + 1;
          while (k < s.length && depth > 0) {
            if (s[k] === '(') depth++;
            else if (s[k] === ')') depth--;
            else if (s[k] === '"') { k++; while (k < s.length && s[k] !== '"') { if (s[k] === '\\') k++; k++; } }
            if (depth > 0) k++;
          }
          if (buf) { parts.push(buf); buf = ''; }
          const exprCol = c + (j + 1 - i);
          parts.push(onInterpolation(s.slice(j + 1, k), seg.line, exprCol));
          c += k + 1 - i;
          i = k + 1;
          continue;
        }
        const simple = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'" };
        if (ch in simple) { buf += simple[ch]; c += j + 1 - i; i = j + 1; continue; }
        if (ch === 'u' && s[j + 1] === '{') {
          const close = s.indexOf('}', j);
          buf += String.fromCodePoint(parseInt(s.slice(j + 2, close), 16));
          c += close + 1 - i;
          i = close + 1;
          continue;
        }
        if (multiline && ch === undefined) { continued = true; i = j; continue; }
        throw new Error('invalid escape sequence in literal');
      }
      const cp = s.codePointAt(i);
      buf += String.fromCodePoint(cp);
      i += cp > 0xffff ? 2 : 1;
      c++;
    }
    if (multiline && !seg.last && !continued) buf += '\n';
  }
  if (buf || parts.length === 0) parts.push(buf);
  return parts;
}

/** 1 + the highest `$n` used directly in a closure body (nested closures have their own). */
function dollarCount(stmts) {
  let max = -1;
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'Closure') return;
    if (n.type === 'Ident' && /^\$\d+$/.test(n.name)) max = Math.max(max, Number(n.name.slice(1)));
    for (const k in n) if (k !== 'loc' && k !== 'end' && k !== 'nameLoc') walk(n[k]);
  };
  stmts.forEach(walk);
  return max + 1;
}

/** `var a, b, c: Int`: names with neither type nor value take the next annotated name's type. */
function shareTypes(list) {
  for (let i = list.length - 1, next = null; i >= 0; i--) {
    const d = list[i];
    if (d?.type !== 'Var') { next = null; continue; }
    if (d.typeAnn) next = d;
    else if (!d.init && !d.computed && next && next.loc.line === d.loc.line && next.loc.col === d.loc.col) d.typeAnn = next.typeAnn;
    else next = null;
  }
  return list;
}
