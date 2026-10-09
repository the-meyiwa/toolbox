// Expression checking: literals typed by context, names, members, optional
// chaining, collections, closures, casts and assignment. Calls and operators
// are in calls.js. `expr(e, want)` returns e's type; `want` guides literals,
// closures and `.member` shorthand but never reports on its own — `coerce`
// does, in the wording Swift uses for that context.
import * as T from './types.js';
import { M } from './messages.js';
import { forEachNode } from './syntax.js';
import { TypeDecl } from './decls.js';

const POSTFIX = new Set(['Member', 'Call', 'Subscript', 'ForceUnwrap', 'OptionalChain', 'TupleIndex']);

/** The nodes of one postfix chain, from its outermost node down to the start. */
function chainLinks(e) {
  const links = new Set();
  for (let x = e; x && (POSTFIX.has(x.type) || x === e); x = x.type === 'Call' ? x.callee : x.base || x.expr) links.add(x);
  return links;
}

export const exprMethods = {
  expr(e, want = null) {
    if (!e) return T.ERROR;
    // An optional chain ends at the outermost postfix expression that contains it.
    // Only the chain's own links (base, callee, operand) belong to it; an argument starts afresh.
    const outside = this.inChain && !this.chainLinks?.has(e);
    const startsChain = POSTFIX.has(e.type) && (!this.inChain || outside);
    let saved, savedLinks, savedIn;
    if (startsChain) {
      saved = this.chain; savedLinks = this.chainLinks; savedIn = this.inChain;
      this.chain = { hit: false }; this.inChain = true; this.chainLinks = chainLinks(e);
    } else if (outside) {
      savedIn = this.inChain; savedLinks = this.chainLinks; saved = this.chain;
      this.inChain = false;
    }
    let t;
    try {
      // Only a chain that really has a `?.` link unwraps its context; `.some(nil)` as an Int?? stays one.
      const chained = startsChain && [...this.chainLinks].some((x) => x.type === 'OptionalChain');
      t = this.exprInner(e, chained && want ? (this.w.unwrap(want) || want) : want);
    } finally {
      if (outside && !startsChain) { this.inChain = savedIn; this.chainLinks = savedLinks; this.chain = saved; }
      if (startsChain) {
        this.inChain = savedIn || false;
        this.chainLinks = savedLinks;
        if (this.chain.hit && !T.isError(t) && !this.lvalueTargets?.has(e)) t = this.w.isOptional(t) ? t : this.w.optional(t);
        e.chainOptional = this.chain.hit;
        this.chain = saved;
      }
    }
    e.ty = t;
    return t;
  },

  /** Type-checks `e` against `want` and reports a failed conversion in Swift's words for `context`. */
  coerce(e, want, context = 'default') {
    if (!want) return this.expr(e, null);
    want = T.resolve(want);
    if (e.type === 'NilLit') return this.nilTo(e, want, context);
    const t = this.expr(e, want);
    if (this.convertOrReport(e, t, want, context)) { e.convertTo = want; return want; }
    return T.ERROR;
  },

  /** Like coerce, but hands back success so the caller can phrase the error. */
  coerceQuiet(e, want) {
    const t = this.expr(e, want);
    const m = this.solver.mark();
    const c = this.solver.convert(t, want);
    if (c >= 0) { e.convertTo = want; return { ok: true, type: want }; }
    this.solver.undo(m);
    return { ok: false, type: t };
  },

  nilTo(e, want, context) {
    const w = this.w;
    const r = T.resolve(want);
    if (T.isError(r)) return r;
    // An unresolved type that later becomes a concrete one must be something nil can be.
    if (r.k === 'var') { this.solver.set(r, 'conformsTo', [...(r.conformsTo || []), w.std.ExpressibleByNilLiteral]); e.ty = r; return r; }
    if (w.isOptional(r) || (r.k === 'nominal' && w.conforms(r, w.std.ExpressibleByNilLiteral)) || r.k === 'exist' && !r.protocols.length) {
      e.ty = r;
      e.convertTo = r;
      return r;
    }
    const msg = (M.nil[context] || M.nil.default)(T.typeName(r));
    this.error(e.loc, msg, context === 'specified' && e.annotationLoc ? [this.note(e.annotationLoc, M.noteAddOptional(T.typeName(w.optional(r))))] : []);
    return T.ERROR;
  },

  convertOrReport(e, from, to, context) {
    const cost = this.solver.convert(from, to);
    if (cost >= 0) return true;
    this.reportConversion(e, from, to, context);
    return false;
  },

  reportConversion(e, from, to, context) {
    const w = this.w;
    from = T.zonk(from); to = T.zonk(to);
    if (T.isError(from) || T.isError(to)) return;
    this.solver.defaultLiterals(from);
    from = T.zonk(from);
    const loc = this.at(e);
    const fr = T.resolve(from);
    if (fr.k === 'func' && !fr.params.length && T.resolve(to).k !== 'func') {
      const m = this.solver.mark();
      const ok = this.solver.convert(fr.result, to) >= 0;
      this.solver.undo(m);
      if (ok) { this.error(loc, M.missingCall(T.typeName(to))); return; }
    }
    const inner = w.unwrap(from);
    if (inner && !w.isOptional(to) && T.resolve(to).k !== 'exist') {
      const m = this.solver.mark();
      const ok = this.solver.convert(inner, to) >= 0;
      this.solver.undo(m);
      if (ok) {
        this.error(loc, M.mustUnwrap(T.typeName(from), T.typeName(to)), [this.note(loc, M.noteCoalesce()), this.note(loc, M.noteForce())]);
        return;
      }
    }
    const tr = T.resolve(to);
    if (fr.k === 'func' && tr.k === 'func' && fr.throws && !tr.throws && fr.params.length === tr.params.length) {
      this.error(loc, M.throwingToNonThrowing(T.typeName({ ...tr, throws: true, thrown: null }), T.typeName(tr)));
      return;
    }
    if (e.type === 'Member' && e.base && e.baseType && implicitChainRoot(e.base)) {
      this.error(loc, M.chainResult(e.name, T.typeName(e.baseType), T.typeName(from), T.typeName(to)));
      return;
    }
    if (context === 'throw') { this.error(loc, `thrown expression type '${T.typeName(from)}' does not conform to 'Error'`); return; }
    if (e.type === 'StringLit' && w.isNamed(to, 'Character')) { this.error(loc, M.convert.specified('String', 'Character')); return; }
    if (e.type === 'IntLit' && w.isNamed(to, 'Bool') && (e.text === '0' || e.text === '1')) { this.error(loc, M.intLitBoolean(e.text)); return; }
    if (context === 'element' && e.literalOwner) { this.error(loc, M.convert.literalElement(T.typeName(from), e.literalOwner, T.typeName(to))); return; }
    const fmt = M.convert[context] || M.convert.default;
    this.error(loc, fmt(T.typeName(from), T.typeName(to)));
  },

  exprInner(e, want) {
    switch (e.type) {
      case 'IntLit': return this.literal('int', want, e);
      case 'FloatLit': return this.literal('float', want, e);
      case 'BoolLit': return this.literal('bool', want, e);
      case 'StringLit': return this.stringLit(e, want);
      case 'NilLit': return want ? this.nilTo(e, want, 'default') : (this.error(e.loc, M.nil.noContext()), T.ERROR);
      case 'Ident': return this.identExpr(e, want);
      case 'Member': return this.memberExpr(e, want);
      case 'TupleIndex': return this.tupleIndex(e);
      case 'Call': return this.callExpr(e, want);
      case 'Binary': return this.binaryExpr(e, want);
      case 'Unary': return this.unaryExpr(e, want);
      case 'Range': return this.rangeExpr(e, want);
      case 'Assign': return this.assignExpr(e);
      case 'Paren': return e.expr ? this.expr(e.expr, want) : T.VOID;
      case 'Tuple': return this.tupleExpr(e, want);
      case 'ArrayLit': return this.arrayLit(e, want);
      case 'DictLit': return this.dictLit(e, want);
      case 'Closure': return this.closureExpr(e, want);
      case 'Try': return this.tryExpr(e, want);
      case 'Await': return this.expr(e.expr, want);
      case 'Cast': return this.castExpr(e);
      case 'OptionalChain': return this.optionalChain(e);
      case 'ForceUnwrap': return this.forceUnwrap(e);
      case 'Ternary': return this.ternary(e, want);
      case 'Subscript': return this.subscriptExpr(e, want);
      case 'InOut': return this.inoutExpr(e, want);
      case 'TypeExpr': { const t = this.w.resolveType(e.typeRef, this.typeScopeHere(), { inferArgs: true }); return T.isError(t) ? t : T.meta(t); }
      case 'OperatorRef': return this.operatorRef(e, want);
      case 'IfExpr': return this.ifExpr(e, want);
      case 'SwitchExpr': return this.switchExprValue(e, want);
      case 'KeyPath': return this.keyPath(e, want);
      case 'Macro': return this.macro(e);
      case 'RegexLit': return T.nominal(this.w.std.String, []);
      case 'Unsupported': this.error(e.loc, `unsupported expression in this position`); return T.ERROR;
      default: return T.ERROR;
    }
  },

  // ── literals ──────────────────────────────────────────────────────────────

  literal(kind, want, e) {
    const v = this.solver.literalVar(kind);
    (this.literalLog ||= []).push(v);
    if (want) {
      const m = this.solver.mark();
      if (!this.solver.unify(v, want)) this.solver.undo(m);
    }
    if (kind === 'int') e.value = parseSwiftInt(e.text);
    return v;
  },

  stringLit(e, want) {
    const w = this.w;
    let interpolated = false;
    for (const p of e.parts) {
      if (typeof p === 'string') continue;
      interpolated = true;
      const t = this.expr(p, null);
      this.solver.defaultLiterals(t);
      p.interpType = T.zonk(t);
    }
    if (interpolated) return this.literal('interp', want, e);
    const text = e.parts.join('');
    const single = graphemeCount(text) === 1;
    return this.literal(single ? 'char' : 'string', want, e);
  },

  macro(e) {
    const w = this.w;
    if (e.name === 'line' || e.name === 'column') return T.nominal(w.std.Int, []);
    return T.nominal(w.std.String, []);
  },

  // ── names ─────────────────────────────────────────────────────────────────

  identExpr(e, want) {
    const name = e.name;
    const w = this.w;
    if (name === 'self') return this.selfExpr(e);
    if (name === 'super') {
      const sup = this.fn?.owner && w.superclass(this.fn.owner);
      if (!sup) { this.error(e.loc, `'super' cannot be used outside of class members`); return T.ERROR; }
      e.resolved = { kind: 'super' };
      return this.fn.isStatic ? T.meta(sup) : sup;
    }
    const found = this.lookupValue(name, e);
    if (!found) {
      const later = this.laterDeclaration(name);
      if (later) { this.error(e.loc, M.useBeforeDecl(name), [this.note(later.nameLoc, M.noteDeclaredHere(name))]); return T.ERROR; }
      this.error(e.loc, M.cannotFind(name));
      return T.ERROR;
    }
    e.resolved = found;
    return this.typeOfRef(found, e, want);
  },

  selfExpr(e) {
    const fn = this.fn;
    let f = fn;
    while (f && f.kind === 'closure') f = f.outer;
    if (!f || !f.selfType) { this.error(e.loc, M.cannotFind('self')); return T.ERROR; }
    e.resolved = { kind: 'self' };
    return f.isStatic ? T.meta(f.selfType) : f.selfType;
  },

  /**
   * What a bare name refers to, innermost first: a local, a member of `self`'s
   * type (implicitly `self.`), a global function or variable, then a type.
   */
  lookupValue(name, e) {
    const w = this.w;
    const local = this.lookupLocal(name);
    if (local) {
      local.local.used = true;
      if (local.local.kind === 'funcs') return { kind: 'funcs', decls: local.local.decls };
      return { kind: 'local', local: local.local };
    }
    // Members of the enclosing type(s).
    let f = this.fn;
    while (f && f.kind === 'closure') f = f.outer;
    if (f && f.owner) {
      const selfT = f.selfType;
      const ms = w.members(selfT, name).filter((c) => c.decl.kind !== 'typealias' && c.decl.kind !== 'assoc');
      if (ms.length) {
        const staticCtx = f.isStatic;
        const usable = ms.filter((c) => (c.decl.kind === 'case' || c.decl.static || c.decl.kind === 'init') === staticCtx
          || (!staticCtx && (c.decl.static || c.decl.kind === 'case')) || (staticCtx && !c.decl.static && c.decl.kind === 'func'));
        return { kind: 'member', cands: this.visible(usable.length ? usable : ms, e?.loc, name), base: staticCtx ? T.meta(selfT) : selfT, implicitSelf: true, staticCtx };
      }
    }
    const globals = [...(w.globals.get(name) || []), ...(w.stdGlobals.get(name) || [])];
    if (globals.length) {
      const vars = globals.filter((g) => g.kind === 'var');
      if (vars.length && vars.length === globals.length) return { kind: 'globalVar', decl: vars[0] };
      return { kind: 'funcs', decls: globals.filter((g) => g.kind === 'func') };
    }
    // Top-level variables declared in the file scope (main.swift globals).
    for (let s = this.scope; s; s = s.parent) {
      if (s.kind === 'file' && s.vars.has(name)) { const l = s.vars.get(name); l.used = true; return l.kind === 'funcs' ? { kind: 'funcs', decls: l.decls } : { kind: 'local', local: l }; }
    }
    const typeScope = this.typeScopeHere();
    const td = this.lookupTypeValue(name, typeScope);
    if (td) return { kind: 'type', ...td };
    void e;
    return null;
  },

  lookupTypeValue(name, scope) {
    const w = this.w;
    for (let s = this.scope; s; s = s.parent) if (s.localTypes?.has(name)) return { decl: s.localTypes.get(name) };
    const found = w.lookupTypeName(name, scope);
    if (!found) return null;
    return { decl: found };
  },

  /** The type of a resolved name, instantiating a generic function or type reference. */
  typeOfRef(ref, e, want) {
    const w = this.w;
    switch (ref.kind) {
      case 'local': {
        const l = ref.local;
        if (l.type && l.type.k === 'var' && !l.type.ref && l.inferring) return l.type;
        return l.type || T.ERROR;
      }
      case 'globalVar': return w.varType(ref.decl);
      case 'funcs': {
        // A function used as a value: pick the overload the context asks for.
        const ds = this.withLabels(ref.decls, e);
        if (!ds.length) { this.error(e.loc, M.cannotFind(fullName(e))); return T.ERROR; }
        if (ds.length === 1 || !want) {
          const d = ds[0];
          if (!d) return T.ERROR;
          e.resolvedDecl = d;
          return this.instantiateFuncType(d, new Map());
        }
        for (const d of ds) {
          const ft = this.instantiateFuncType(d, new Map());
          const m = this.solver.mark();
          if (this.solver.unify(ft, want)) { e.resolvedDecl = d; return ft; }
          this.solver.undo(m);
        }
        e.resolvedDecl = ds[0];
        return this.instantiateFuncType(ds[0], new Map());
      }
      case 'member': {
        const cands = this.withLabels(ref.cands, e, (c) => c.decl);
        if (!cands.length) { this.error(e.loc, M.cannotFind(fullName(e))); return T.ERROR; }
        const vars = cands.filter((c) => c.decl.kind === 'var' || c.decl.kind === 'case');
        const pick = vars[0] || cands[0];
        e.resolvedMember = pick;
        if (pick.decl.kind === 'var') {
          if (!ref.staticCtx && pick.decl.static) { this.error(e.loc, M.staticOnInstance(pick.decl.name, T.typeName(this.fn.selfType))); }
          if (ref.staticCtx && !pick.decl.static) { this.error(e.loc, M.instanceOnType(pick.decl.name, T.typeName(this.fn.selfType))); return T.ERROR; }
          return this.memberVarType(pick, ref.base);
        }
        if (pick.decl.kind === 'case') return this.caseRefType(pick, ref.base);
        if (pick.decl.kind === 'func') return this.instantiateFuncType(pick.decl, pick.map, ref.base);
        return T.ERROR;
      }
      case 'type': {
        const d = ref.decl;
        if (d instanceof TypeDecl) {
          if (d.isProtocol) return T.meta(T.exist([d]));
          return T.meta(T.nominal(d, [...d.parentGenerics.map((g) => T.param(g)), ...d.generics.map(() => T.typeVar({ generic: true }))]));
        }
        if (d.kind === 'typealias') return T.meta(w.aliasTarget(d));
        return T.meta(T.param(d));
      }
      default: return T.ERROR;
    }
  },

  memberVarType(c, base) {
    const w = this.w;
    const t = w.varType(c.decl);
    const self = T.resolve(base).k === 'meta' ? T.resolve(base).inst : base;
    return w.normalize(T.subst(t, c.map, self));
  },

  caseRefType(c, base) {
    const w = this.w;
    const inst = T.resolve(base).k === 'meta' ? T.resolve(base).inst : base;
    const t = w.caseType(c.decl);
    return w.normalize(T.subst(t, w.argMap(inst), inst));
  },

  /** A function's type with its generic parameters replaced by fresh inference variables. */
  /** A function's type seen from `base`; `keepGenerics` leaves its own parameters named, as swiftc prints them. */
  instantiateFuncType(d, map, base = null, { keepGenerics = false } = {}) {
    const w = this.w;
    const m = new Map(map);
    if (!keepGenerics) for (const g of d.generics) m.set(g, T.typeVar({ generic: g }));
    const ft = w.funcType(d);
    const self = base && T.resolve(base).k === 'meta' ? T.resolve(base).inst : base;
    return w.normalize(T.subst(ft, m, self));
  },

  // ── members ───────────────────────────────────────────────────────────────

  memberExpr(e, want) {
    const w = this.w;
    if (!e.base) return this.implicitMember(e, want);
    // `.shared.value`: an implicit member chain takes its base from the context (SE-0287).
    let bt = T.zonk(this.expr(e.base, implicitChainRoot(e.base) ? want : null));
    if (T.isError(bt)) return T.ERROR;
    this.solver.defaultLiterals(bt);
    bt = T.zonk(bt);
    if (w.isOptional(bt) && !this.inOptionalChainBase(e)) {
      const ms = w.members(w.unwrap(bt), e.name);
      if (ms.length) {
        this.error(e.dotLoc || e.nameLoc, `value of optional type '${T.typeName(bt)}' must be unwrapped to refer to member '${e.name}' of wrapped base type '${T.typeName(w.unwrap(bt))}'`,
          [this.note(e.dotLoc || e.nameLoc, `chain the optional using '?' to access member '${e.name}' only for non-'nil' base values`),
            this.note(e.dotLoc || e.nameLoc, M.noteForce())]);
        return T.ERROR;
      }
    }
    return this.memberOf(bt, e, want);
  },

  inOptionalChainBase(e) { return e.base?.type === 'OptionalChain'; },

  /** `base.name` where base has type `bt` (a value or a metatype). */
  memberOf(bt, e, want) {
    const w = this.w;
    const r = T.resolve(bt);
    if (r.k === 'meta') return this.staticMember(r.inst, e, want);
    if (e.name === 'init') { this.error(e.nameLoc, `'init' is a member of the type; use 'type(of: ...)' to initialize a new object of the same dynamic type`); return T.ERROR; }
    const cands = w.members(r, e.name).filter((c) => c.decl.kind !== 'typealias' && c.decl.kind !== 'assoc' && c.decl.kind !== 'init');
    if (!cands.length) {
      if (r.k === 'tuple') {
        const i = r.elems.findIndex((el) => el.label === e.name);
        if (i >= 0) { e.tupleIndex = i; return r.elems[i].type; }
      }
      this.noMember(e.nameLoc, r, e.name);
      return T.ERROR;
    }
    const inst = this.withLabels(cands.filter((c) => !c.decl.static && c.decl.kind !== 'case'), e, (c) => c.decl);
    if (!inst.length) {
      if (e.argLabels) this.noMember(e.nameLoc, r, fullName(e));
      else this.error(e.nameLoc, M.staticOnInstance(e.name, T.typeName(r)));
      return T.ERROR;
    }
    const c = this.pickAccessible(inst, e);
    e.resolvedMember = c;
    e.baseType = r;
    if (c.decl.kind === 'var') return this.memberVarType(c, r);
    if (c.decl.kind === 'func') return this.instantiateFuncType(c.decl, c.map, r);
    if (c.decl.kind === 'subscript') { this.noMember(e.nameLoc, r, e.name); return T.ERROR; }
    return T.ERROR;
  },

  pickAccessible(cands, e) {
    const seen = this.visible(cands, e.nameLoc, e.name);
    return seen.find((x) => x.decl.kind === 'var') || seen[0];
  },

  /** A `private` member is visible inside its type, that type's extensions and the types nested in it. */
  canSee(d) {
    if (d.syntax?.access !== 'private' || d.stdlib || !d.owner) return true;
    for (let f = this.fn; f; f = f.outer) for (let t = f.owner; t; t = t.parent) if (t === d.owner) return true;
    return false;
  },

  /** The candidates this code may use; when that is none, swiftc's error, and checking goes on with them all. */
  visible(cands, loc, name, what = null) {
    const seen = cands.filter((c) => this.canSee(c.decl));
    if (seen.length || !cands.length) return seen;
    this.error(loc, what ? M.inaccessibleInit(what, 'private') : M.inaccessible(name, 'private'), this.declaredHere(cands[0].decl));
    return cands;
  },

  staticMember(inst, e, want) {
    const w = this.w;
    const r = T.resolve(inst);
    if (e.name === 'self') return T.meta(r);
    const nested = r.k === 'nominal' ? w.nestedTypeNamed(r.decl, e.name) : null;
    if (nested instanceof TypeDecl) return T.meta(T.nominal(nested, [...(r.k === 'nominal' ? r.args : []), ...nested.generics.map(() => T.typeVar())]));
    const cands = w.members(r, e.name).filter((c) => c.decl.kind !== 'typealias' && c.decl.kind !== 'assoc');
    if (!cands.length) {
      if (e.name === 'init') { e.isInit = true; return T.meta(r); }
      this.error(e.nameLoc, M.typeNoMember(T.typeName(r), e.name));
      return T.ERROR;
    }
    if (e.name === 'init') return this.initReference(r, cands, e, want);
    const statics = this.visible(this.withLabels(cands.filter((c) => c.decl.static || c.decl.kind === 'case'), e, (c) => c.decl), e.nameLoc, e.name);
    if (!statics.length) {
      const d = cands[0].decl;
      if (d.kind === 'func') { e.resolvedMember = cands[0]; e.curried = true; return this.curriedMethod(cands[0], r); }
      this.error(e.base?.loc || e.nameLoc, M.instanceOnType(e.name, T.typeName(r)));
      return T.ERROR;
    }
    const c = statics.find((x) => x.decl.kind === 'case' || x.decl.kind === 'var') || statics[0];
    e.resolvedMember = c;
    e.baseType = T.meta(r);
    if (c.decl.kind === 'case') return this.caseRefType(c, T.meta(r));
    if (c.decl.kind === 'var') return this.memberVarType(c, T.meta(r));
    return this.instantiateFuncType(c.decl, c.map, T.meta(r));
    void want;
  },

  curriedMethod(c, r) {
    const ft = this.instantiateFuncType(c.decl, c.map, r);
    return T.fn([{ type: r }], ft);
  },

  /** `.north`, `.init(...)`, `.some(x)` — resolved against the contextual type. */
  implicitMember(e, want) {
    const w = this.w;
    let base = want ? T.resolve(want) : null;
    if (!base || base.k === 'var' || T.isError(base)) {
      if (base && T.isError(base)) return T.ERROR;
      this.error(e.nameLoc, (e.bare ? M.memberNeedsContext : M.cannotInferBase)(e.name));
      return T.ERROR;
    }
    const tryBase = (b) => {
      const cands = w.members(b, e.name).filter((c) => c.decl.static || c.decl.kind === 'case');
      return cands.length ? cands : null;
    };
    let cands = tryBase(base);
    if (!cands && w.isOptional(base)) { base = w.unwrap(base); cands = tryBase(base); }
    if (!cands) {
      this.error(e.nameLoc, M.typeNoMember(T.typeName(base), e.name));
      return T.ERROR;
    }
    cands = this.visible(cands, e.nameLoc, e.name);
    const c = cands.find((x) => x.decl.kind === 'case' || x.decl.kind === 'var') || cands[0];
    e.resolvedMember = c;
    e.baseType = T.meta(base);
    if (c.decl.kind === 'case') return this.caseRefType(c, T.meta(base));
    if (c.decl.kind === 'var') return this.memberVarType(c, T.meta(base));
    return this.instantiateFuncType(c.decl, c.map, T.meta(base));
  },

  /** swiftc says "tuple type" for a tuple, and plain "type" for anything else. */
  noMember(loc, t, name) {
    this.error(loc, M.noMember(T.typeName(t), name, T.resolve(t)?.k === 'tuple'));
  },

  tupleIndex(e) {
    const bt = T.resolve(T.zonk(this.expr(e.base, null)));
    if (T.isError(bt)) return bt;
    if (bt.k !== 'tuple' || e.index >= bt.elems.length) {
      this.noMember(e.nameLoc, bt, String(e.index));
      return T.ERROR;
    }
    return bt.elems[e.index].type;
  },

  optionalChain(e) {
    const w = this.w;
    const t = T.zonk(this.expr(e.expr, null));
    if (T.isError(t)) return t;
    const inner = w.unwrap(t);
    if (!inner) {
      this.error(e.qLoc, M.chainNonOptional(T.typeName(t)));
      return t;
    }
    if (this.chain) this.chain.hit = true;
    return inner;
  },

  forceUnwrap(e) {
    const w = this.w;
    const t = T.zonk(this.expr(e.expr, null));
    if (T.isError(t)) return t;
    const inner = w.unwrap(t);
    if (!inner) {
      if (T.resolve(t).k === 'var') return t;
      this.error(e.bangLoc, M.forceNonOptional(T.typeName(t)));
      return t;
    }
    return inner;
  },

  // ── collections, tuples ───────────────────────────────────────────────────

  tupleExpr(e, want) {
    const wt = want && T.resolve(want).k === 'tuple' && T.resolve(want).elems.length === e.elems.length ? T.resolve(want) : null;
    return T.tuple(e.elems.map((el, i) => ({ label: el.label, type: this.expr(el.expr, wt ? wt.elems[i].type : null) })));
  },

  arrayLit(e, want) {
    const w = this.w;
    let elemWant = null;
    let resultType = null;
    const r = want ? T.resolve(want) : null;
    // The type it was meant to have already failed and said so.
    if (T.isError(r) && !e.elems.length) return T.ERROR;
    const unwrapped = r && w.isOptional(r) ? T.resolve(w.unwrap(r)) : r;
    if (unwrapped?.k === 'nominal' && (unwrapped.decl === w.std.Array || unwrapped.decl === w.std.Set || unwrapped.decl === w.std.ArraySlice)) {
      elemWant = unwrapped.args[0];
      resultType = unwrapped;
    } else if (unwrapped?.k === 'nominal' && w.conforms(unwrapped, w.std.ExpressibleByArrayLiteral)) {
      elemWant = w.normalize(T.assoc(unwrapped, 'ArrayLiteralElement'));
      resultType = unwrapped;
    } else if (unwrapped?.k === 'exist' && !unwrapped.protocols.length) {
      elemWant = null;
    }
    if (!e.elems.length) {
      if (resultType) return resultType;
      if (r?.k === 'var') { const v = T.typeVar(); const a = w.array(v); this.solver.unify(r, a); return a; }
      this.error(e.loc, M.emptyLiteral());
      return T.ERROR;
    }
    if (elemWant) {
      // swiftc names the associated type when the literal's type spells the alias out itself (Set, ContiguousArray); Array it special-cases.
      const owner = resultType?.k === 'nominal' && resultType.decl !== w.std.Array && w.declaresAlias(resultType.decl, 'ArrayLiteralElement') ? T.typeName(resultType) : null;
      for (const el of e.elems) { if (owner) el.literalOwner = owner; this.coerce(el, elemWant, 'element'); }
      return resultType;
    }
    // No context: the element type is what the elements agree on; `[]`, `[:]`, nil and `.member` take theirs from their siblings.
    const implicit = (x) => (x.type === 'Member' && !x.base) || (x.type === 'Call' && x.callee?.type === 'Member' && !x.callee.base);
    const deferred = (el) => el.type === 'NilLit' || (el.type === 'ArrayLit' && !el.elems.length) || (el.type === 'DictLit' && !el.pairs.length) || implicit(el);
    const typed = e.elems.filter((el) => !deferred(el));
    // With no sibling to take a type from, swiftc says the member has no context at all.
    if (!typed.length) for (const el of e.elems) if (implicit(el)) el.bare = true;
    if (typed.length && typed.length < e.elems.length) {
      const known = typed.map((el) => this.expr(el, null));
      const joined = this.joinTypes(known);
      if (joined) {
        const hasNil = e.elems.some((el) => el.type === 'NilLit');
        const elemT = hasNil && !w.isOptional(joined) ? w.optional(joined) : joined;
        e.elems.forEach((el) => {
          if (deferred(el)) this.coerce(el, elemT, 'element');
          else if (this.solver.convert(el.ty, elemT) >= 0) el.convertTo = elemT;
        });
        return w.array(elemT);
      }
    }
    const types = e.elems.map((el) => (el.ty && typed.includes(el) && typed.length < e.elems.length ? el.ty : this.expr(el, null)));
    const joined = this.joinTypes(types);
    if (!joined) {
      types.forEach((t) => this.solver.defaultLiterals(t));
      const anyT = T.exist([]);
      if (!(r?.k === 'exist')) this.error(e.loc, M.heterogeneous(`[${T.typeName(anyT)}]`));
      for (const el of e.elems) el.convertTo = anyT;
      return w.array(anyT);
    }
    return w.array(joined);
  },

  /** A single type every element converts to without context, or null for a mix. */
  joinTypes(types) {
    const s = this.solver;
    let acc = null;
    for (const t of types) {
      if (T.isError(t)) return T.ERROR;
      if (!acc) { acc = t; continue; }
      const m = s.mark();
      if (s.unify(acc, t)) continue;
      s.undo(m);
      const za = T.zonk(acc), zt = T.zonk(t);
      if (this.w.isOptional(za) && s.convert(zt, za) >= 0) continue;
      if (this.w.isOptional(zt) && s.convert(za, zt) >= 0) { acc = zt; continue; }
      const sup = this.commonSuperclass(za, zt);
      if (sup) { acc = sup; continue; }
      return null;
    }
    return acc;
  },

  commonSuperclass(a, b) {
    const w = this.w;
    a = T.resolve(a); b = T.resolve(b);
    if (a.k !== 'nominal' || b.k !== 'nominal' || !a.decl.isClass || !b.decl.isClass) return null;
    for (let x = a; x; x = w.superclassOf(x)) if (w.isSubclass(b, x)) return x;
    return null;
  },

  dictLit(e, want) {
    const w = this.w;
    const r = want ? T.resolve(want) : null;
    if (T.isError(r) && !e.pairs.length) return T.ERROR;
    const unwrapped = r && w.isOptional(r) ? T.resolve(w.unwrap(r)) : r;
    if (unwrapped?.k === 'nominal' && unwrapped.decl === w.std.Dictionary) {
      for (const p of e.pairs) { this.coerce(p.key, unwrapped.args[0], 'dictKey'); this.coerce(p.value, unwrapped.args[1], 'dictValue'); }
      return unwrapped;
    }
    if (!e.pairs.length) {
      if (r?.k === 'var') { const d = T.nominal(w.std.Dictionary, [T.typeVar(), T.typeVar()]); this.solver.unify(r, d); return d; }
      this.error(e.loc, M.emptyLiteral());
      return T.ERROR;
    }
    const bare = (x) => { if ((x.type === 'Member' && !x.base) || (x.type === 'Call' && x.callee?.type === 'Member' && !x.callee.base)) x.bare = true; };
    for (const p of e.pairs) { bare(p.key); bare(p.value); }
    const kt = this.joinTypes(e.pairs.map((p) => this.expr(p.key, null)));
    const vtypes = e.pairs.map((p) => this.expr(p.value, null));
    let vt = this.joinTypes(vtypes);
    if (!kt) { this.error(e.loc, M.heterogeneous('[AnyHashable : Any]')); return T.ERROR; }
    if (!vt) {
      vtypes.forEach((t) => this.solver.defaultLiterals(t));
      this.error(e.loc, `heterogeneous collection literal could only be inferred to '[${T.typeName(T.zonk(kt))}: Any]'; add explicit type annotation if this is intentional`);
      vt = T.exist([]);
    }
    return T.nominal(w.std.Dictionary, [kt, vt]);
  },

  // ── closures ──────────────────────────────────────────────────────────────

  closureExpr(e, want) {
    const w = this.w;
    const wf = want ? T.resolve(want) : null;
    const ctxFn = wf?.k === 'func' ? wf : null;
    const params = [];
    const count = e.explicitParams ? e.params.length : e.dollarCount;
    // One tuple argument taken apart by `{ a, b in }` or `$0, $1` (SE-0110's exception for closures).
    const tuple = ctxFn?.params.length === 1 ? T.resolve(ctxFn.params[0].type) : null;
    const splat = tuple?.k === 'tuple' && tuple.elems.length > 1 && count > 1 && (e.explicitParams ? count === tuple.elems.length : count <= tuple.elems.length);
    if (ctxFn && e.explicitParams && e.params.length !== ctxFn.params.length && !(ctxFn.params.length === 1 && T.resolve(ctxFn.params[0].type).k === 'tuple')) {
      this.error(e.params[0]?.loc || e.loc, M.closureArgCount(T.typeName(ctxFn), ctxFn.params.length, e.params.length));
      return want;
    }
    if (ctxFn && !e.explicitParams && count > ctxFn.params.length && !splat) {
      this.error(e.loc, `contextual closure type '${T.typeName(ctxFn)}' expects ${ctxFn.params.length} argument${ctxFn.params.length === 1 ? '' : 's'}, but ${count} ${count === 1 ? 'was' : 'were'} used in closure body`);
      return want;
    }
    e.splat = splat;
    const n = splat ? tuple.elems.length : ctxFn ? ctxFn.params.length : count;
    for (let i = 0; i < n; i++) {
      const p = e.explicitParams ? e.params[i] : null;
      let t = splat ? tuple.elems[i].type : ctxFn ? ctxFn.params[i].type : T.typeVar();
      if (p?.type) {
        const declared = w.resolveType(p.type, this.typeScopeHere());
        if (ctxFn) this.solver.unify(declared, t);
        t = declared;
      }
      params.push({ type: t, inout: !splat && (p?.inout || ctxFn?.params[i]?.inout), name: p ? p.name : `$${i}` });
    }
    let result = e.result ? w.resolveType(e.result, this.typeScopeHere()) : ctxFn ? ctxFn.result : T.typeVar();
    if (e.result && ctxFn) this.solver.unify(result, ctxFn.result);
    const resultVar = T.resolve(result).k === 'var';
    const outer = this.fn;
    const fnCtx = { kind: 'closure', result, resultVar, returns: [], throws: !!ctxFn?.throws || e.throws, mayThrow: e.throws || throwsInside(e.body), outer, owner: outer?.owner,
      selfType: outer?.selfType, isStatic: outer?.isStatic, ext: outer?.ext, scopeGenerics: outer?.scopeGenerics, closure: e };
    const saved = { fn: this.fn, controls: this.controls, tryCover: this.tryCover };
    this.fn = fnCtx;
    this.controls = [];
    this.tryCover = 0;
    this.push('closure', { fnCtx });
    e.paramLocals = params.map((p) => this.declare(p.name || '_', { type: p.type, isLet: !p.inout, inout: p.inout, isParam: true, loc: e.loc, shadowOk: true }));
    const stmts = e.body.body;
    try {
      if (stmts.length === 1 && stmts[0].type === 'ExprStmt') {
        // A single-expression closure returns its expression.
        const ex = stmts[0].expr;
        const rt = T.resolve(result);
        if (rt.k !== 'var' && T.isVoid(rt)) {
          const t = this.expr(ex, null);
          this.solver.defaultLiterals(t);
        } else {
          const t = rt.k === 'var' ? this.expr(ex, null) : this.coerce(ex, result, 'closureResult');
          if (rt.k === 'var') {
            this.solver.defaultLiterals(t);
            if (!this.solver.unify(result, t)) this.reportConversion(ex, t, result, 'closureResult');
          }
        }
        stmts[0].implicitReturn = true;
      } else {
        this.checkBlockBody(stmts, {});
        if (T.resolve(result).k === 'var') {
          const ret = fnCtx.returns.find((r) => !T.isVoid(T.resolve(r.type)) || true);
          if (ret) { this.solver.defaultLiterals(ret.type); this.solver.unify(result, ret.type); }
          else this.solver.unify(result, T.VOID);
        }
      }
    } finally {
      this.pop();
      Object.assign(this, saved);
    }
    e.throwsFound = !!fnCtx.throwsFound;
    e.closureResult = result;
    const taken = splat ? [{ type: ctxFn.params[0].type }] : params.map((p) => ({ type: p.type, inout: p.inout }));
    return T.fn(taken, result, { throws: fnCtx.throwsFound || e.throws });
  },

  // ── try, casts, ternary, assignment ───────────────────────────────────────

  tryExpr(e, want) {
    const w = this.w;
    this.tryCover++;
    const outerTry = this.tryLoc;
    this.tryLoc = e.loc;
    let t;
    try {
      if (e.kind === 'try?') {
        this.handledHere = (this.handledHere || 0) + 1;
        t = this.expr(e.expr, want ? w.unwrap(want) || want : null);
        this.handledHere--;
        this.solver.defaultLiterals(t);
        t = T.zonk(t);
        return w.isOptional(t) ? t : w.optional(t);
      }
      if (e.kind === 'try!') {
        this.handledHere = (this.handledHere || 0) + 1;
        t = this.expr(e.expr, want);
        this.handledHere--;
        return t;
      }
      return this.expr(e.expr, want);
    } finally {
      this.tryCover--;
      this.tryLoc = outerTry;
    }
  },

  castExpr(e) {
    const w = this.w;
    const target = w.resolveType(e.target, this.typeScopeHere());
    if (T.isError(target)) { this.expr(e.expr, null); return target; }
    if (e.kind === 'as') {
      this.coerce(e.expr, target, 'coerce');
      return target;
    }
    const t = T.zonk(this.expr(e.expr, null));
    this.solver.defaultLiterals(t);
    e.fromType = T.zonk(t);
    if (e.kind === 'is') return T.nominal(w.std.Bool, []);
    if (e.kind === 'as?') return w.optional(target);
    return target;
  },

  ternary(e, want) {
    // A ternary the parser left without a branch has already been reported.
    if (!e.then || !e.else) { for (const x of [e.cond, e.then, e.else]) if (x) this.expr(x, null); return T.ERROR; }
    this.condition(e.cond);
    if (want) {
      const a = this.coerceQuiet(e.then, want), b = this.coerceQuiet(e.else, want);
      if (a.ok && b.ok) return want;
      // The caller's conversion reports the branch that does not fit, once, at the '?'.
      return a.ok ? b.type : a.type;
    }
    const a = this.expr(e.then, null), b = this.expr(e.else, null);
    const j = this.joinTypes([a, b]);
    if (j) return j;
    this.solver.defaultLiterals(a); this.solver.defaultLiterals(b);
    if (!T.isError(a) && !T.isError(b)) this.error(this.at(e.then), M.ternaryMismatch(T.typeName(T.zonk(a)), T.typeName(T.zonk(b))));
    return T.ERROR;
  },

  ifExpr(e, want) {
    const s = e.stmt;
    const branches = [];
    const walk = (st) => {
      this.push('block');
      this.conditions(st.conditions);
      branches.push(st.then);
      this.pop();
      if (st.else?.type === 'If') walk(st.else); else if (st.else) branches.push(st.else);
    };
    walk(s);
    return this.branchValues(branches.map((b) => b.body[b.body.length - 1]?.expr).filter(Boolean), want, e);
  },

  switchExprValue(e, want) {
    const s = e.stmt;
    const subj = T.zonk(this.expr(s.subject, null));
    this.solver.defaultLiterals(subj);
    const values = [];
    for (const c of s.cases) {
      this.push('block');
      for (const p of c.patterns) this.matchPattern(p, T.zonk(subj), { isLet: true, bindAll: true });
      const last = c.body[c.body.length - 1];
      if (last?.type === 'ExprStmt') values.push(last.expr);
      this.pop();
    }
    this.checkExhaustive(s, T.zonk(subj));
    return this.branchValues(values, want, e);
  },

  branchValues(exprs, want, e) {
    if (want) { for (const x of exprs) this.coerce(x, want, 'default'); return want; }
    const types = exprs.map((x) => this.expr(x, null));
    const j = this.joinTypes(types);
    if (j) return j;
    this.error(e.loc, `branches have mismatching types '${T.typeName(T.zonk(types[0]))}' and '${T.typeName(T.zonk(types[1]))}'`);
    return T.ERROR;
  },

  inoutExpr(e, want) {
    const t = this.expr(e.expr, want);
    this.checkMutable(e.expr, 'inout', e.loc);
    return t;
  },

  /** `\Root.a.b`, or `\.a.b` taking its root from a function the context expects (SE-0249). */
  keyPath(e, want) {
    const w = this.w;
    const wf = want ? T.resolve(want) : null;
    const given = wf?.k === 'func' && wf.params.length === 1 ? T.resolve(wf.params[0].type) : null;
    const root = e.root ? w.resolveType(e.root, this.typeScopeHere()) : given?.k !== 'var' ? given : null;
    if (!root) { this.error(e.loc, M.keyPathNoRoot()); return T.ERROR; }
    if (T.isError(root) || !e.path.length) return T.ERROR;
    let t = root;
    e.keyPathMembers = [];
    for (const name of e.path) {
      if (name === 'self') continue;
      // `\.element` and `\.0` reach into a tuple by label or position.
      const tt = T.resolve(t);
      if (tt.k === 'tuple') {
        const i = /^\d+$/.test(name) ? Number(name) : tt.elems.findIndex((el) => el.label === name);
        if (i < 0 || i >= tt.elems.length) { this.noMember(e.loc, t, name); return T.ERROR; }
        e.keyPathMembers.push({ tupleIndex: i });
        t = tt.elems[i].type;
        continue;
      }
      const ms = w.members(t, name).filter((c) => c.decl.kind === 'var' && !c.decl.static);
      if (!ms.length) { this.noMember(e.loc, t, name); return T.ERROR; }
      e.keyPathMembers.push(ms[0]);
      t = this.memberVarType(ms[0], t);
    }
    return T.fn([{ type: root }], t);
  },

  /** `target = value`, with Swift's messages for an immutable target. */
  assignExpr(e) {
    const w = this.w;
    (this.lvalueTargets ||= new Set()).add(e.target);
    if (e.op !== '=') return this.compoundAssign(e);
    if (e.target.type === 'Ident' && e.target.name === '_') { const t = this.expr(e.value, null); this.solver.defaultLiterals(t); return T.VOID; }
    if (e.target.type === 'Tuple') {
      const tt = this.expr(e.target, null);
      this.coerce(e.value, tt, 'assign');
      for (const el of e.target.elems) this.checkMutable(el.expr, 'assign');
      return T.VOID;
    }
    const tt = T.zonk(this.expr(e.target, null));
    if (T.isError(tt)) { this.expr(e.value, null); return T.VOID; }
    const ok = this.checkMutable(e.target, 'assign');
    const context = e.target.type === 'Subscript' ? 'subscript' : 'assign';
    if (e.value.type === 'NilLit') this.nilTo(e.value, tt, 'assign');
    else this.coerce(e.value, tt, context);
    void ok; void w;
    return T.VOID;
  },

  compoundAssign(e) {
    // `a += b` is the operator `+=` with an inout left side.
    return this.operatorCall(e.op, [e.target, e.value], e, null, { infix: true, assignment: true });
  },

  /**
   * Can `target` be written the way `how` writes it ('assign', 'mutatingOp',
   * 'mutatingMethod', 'inout')? Reports in Swift's words at `at`, where swiftc points.
   */
  checkMutable(target, how, at = null) {
    if (this.quiet) return true;
    const why = this.immutability(target, how, true);
    if (!why) return true;
    this.error(at || this.at(target), `${mutationLead(how, target)}: ${why.text}`, why.notes || []);
    return false;
  },

  /** Why `target` cannot be written, looking from the outermost access inward; null when it can. */
  immutability(target, how, outermost) {
    switch (target.type) {
      case 'Paren': case 'ForceUnwrap': case 'OptionalChain': return this.immutability(target.expr, how, outermost);
      case 'TupleIndex': return this.immutability(target.base, how, false);
      case 'Ident': {
        const ref = target.resolved;
        if (!ref) return null;
        if (ref.kind === 'self') return this.selfImmutable();
        if (ref.kind === 'local') {
          const l = ref.local;
          // A `let` declared without a value may be assigned, whole or a member at a time; flow.js checks it is set once.
          if (l.isLet && !(how === 'assign' && l.initialized === false)) {
            // swiftc's wording for a switch or catch binding, and its fix-it only where a `let` keyword exists to change.
            if (l.caseBody) return { text: M.isImmutable(target.name) };
            return { text: M.isLet(target.name), notes: letToVar(this, l.decl?.type === 'Var' ? l.decl : null) };
          }
          l.mutated = true;
          return null;
        }
        if (ref.kind === 'member' && ref.implicitSelf && target.resolvedMember) return this.memberImmutability(target.resolvedMember.decl, null, how);
        if (ref.kind === 'globalVar' && ref.decl.isLet) return { text: M.isLet(target.name), notes: letToVar(this, ref.decl.stdlib ? null : ref.decl.syntax) };
        return null;
      }
      case 'Member': return target.resolvedMember ? this.memberImmutability(target.resolvedMember.decl, target.base, how) : null;
      case 'Subscript': {
        const c = target.resolvedSubscript;
        if (c && !hasSetter(c.decl)) return { text: M.subscriptGetOnly() };
        const bt = T.resolve(target.base.ty);
        return bt && this.isValueType(bt) ? this.immutability(target.base, how, false) : null;
      }
      default: return null;
    }
  },

  memberImmutability(d, base, how) {
    let f = this.fn;
    while (f && f.kind === 'closure') f = f.outer;
    const selfBase = !base || (base.type === 'Ident' && base.name === 'self');
    // Inside an initializer, assigning a stored property of self initialises it.
    if (f?.kind === 'init' && selfBase && d.kind === 'var' && d.owner === f.owner && !d.syntax?.computed && how === 'assign') return null;
    if (d.kind === 'var') {
      if (d.isLet) return { text: M.isLet(d.name), notes: letToVar(this, d.stdlib ? null : d.syntax) };
      const settable = d.requirement ? d.protoSettable : !d.syntax?.computed || !!d.syntax?.accessors?.set;
      if (!settable || (d.stdlib && d.syntax?.accessors && !hasSetter(d))) return { text: M.isGetOnly(d.name) };
    }
    if (!base) return d.static ? null : this.selfImmutable();
    const bt = T.resolve(base.ty);
    return bt && this.isValueType(bt) ? this.immutability(base, how, false) : null;
  },

  /** `self` inside a non-mutating method of a value type. */
  selfImmutable() {
    let f = this.fn;
    while (f && f.kind === 'closure') f = f.outer;
    if (!f?.owner || f.owner.isClass || f.mutating || f.isStatic || f.kind === 'init' || f.kind === 'initializer') return null;
    return { text: M.selfIsImmutable(), notes: f.decl?.syntax ? [this.note(f.decl.syntax.loc, M.noteMarkMutating())] : [] };
  },

  /** `String.init` as a function: the initializer the contextual function type accepts, unlabeled ones first. */
  initReference(r, cands, e, want) {
    const inits = this.withLabels(cands.filter((c) => c.decl.kind === 'init'), e, (c) => c.decl)
      .sort((a, b) => (a.decl.syntax?.params?.some((p) => p.label) ? 1 : 0) - (b.decl.syntax?.params?.some((p) => p.label) ? 1 : 0));
    const wf = want ? T.resolve(want) : null;
    for (const c of inits) {
      const ft = this.instantiateFuncType(c.decl, c.map, T.meta(r));
      if (!wf || wf.k !== 'func') { e.resolvedMember = c; e.initRef = true; return ft; }
      const m = this.solver.mark();
      if (this.solver.convert(ft, wf) >= 0) { this.solver.undo(m); e.resolvedMember = c; e.initRef = true; return ft; }
      this.solver.undo(m);
    }
    if (inits.length) { e.resolvedMember = inits[0]; e.initRef = true; return this.instantiateFuncType(inits[0].decl, inits[0].map, T.meta(r)); }
    this.error(e.nameLoc, M.typeNoMember(T.typeName(r), 'init'));
    return T.ERROR;
  },

  /** Narrows candidates to the full name written (`contains(where:)`); all of them when only a base name was. */
  withLabels(list, e, declOf = (x) => x) {
    if (!e.argLabels) return list;
    return list.filter((x) => {
      const d = declOf(x);
      if (d.kind !== 'func' && d.kind !== 'init' && d.kind !== 'case') return false;
      const ps = this.w.sig(d).params || [];
      return ps.length === e.argLabels.length && ps.every((p, i) => (p.label || null) === e.argLabels[i]);
    });
  },

  /** Where swiftc points for an expression: its operator, member name or bracket rather than its first character. */
  at(e) {
    switch (e?.type) {
      case 'Member': case 'TupleIndex': return e.nameLoc || e.loc;
      case 'Binary': case 'Assign': case 'Cast': case 'Unary': return e.opLoc || e.loc;
      case 'Subscript': return e.lbracketLoc || e.loc;
      case 'ForceUnwrap': return e.bangLoc || e.loc;
      case 'Ternary': return e.qLoc || e.loc;
      case 'Paren': return this.at(e.expr);
      case 'Call': return e.callee && e.callee.type !== 'Closure' ? this.at(e.callee) : e.loc;
      default: return e?.loc;
    }
  },

  isValueType(t) {
    t = T.resolve(t);
    if (t.k === 'nominal') return !t.decl.isClass;
    if (t.k === 'tuple') return true;
    return false;
  },
};

function fullName(e) {
  return e.argLabels ? `${e.name}(${e.argLabels.map((l) => `${l ?? '_'}:`).join('')})` : e.name;
}

/** Swift infers a closure throws when its body has a `try` or `throw` that no catch-all inside it handles. */
function throwsInside(body) {
  let found = false;
  forEachNode(body, (n) => {
    if (found || n.type === 'Closure') return false;
    if (n.type === 'Throw' || (n.type === 'Try' && n.kind === 'try')) { found = true; return false; }
    if (n.type === 'Do' && n.catches.some((c) => !c.pattern && !c.where)) { found = n.catches.some((c) => throwsInside(c.body)); return false; }
    return true;
  });
  return found;
}

/** The start of a postfix chain when it is an implicit member (`.shared.value`), else null. */
export function implicitChainRoot(e) {
  while (e) {
    if (e.type === 'Member') { if (!e.base) return e; e = e.base; }
    else if (e.type === 'Call') e = e.callee;
    else if (e.type === 'Subscript' || e.type === 'TupleIndex') e = e.base;
    else if (e.type === 'ForceUnwrap' || e.type === 'OptionalChain') e = e.expr;
    else return null;
  }
  return null;
}

/** The first half of Swift's message for writing to something immutable. */
function mutationLead(how, target) {
  while (target.type === 'Paren') target = target.expr;
  if (how === 'mutatingOp') return M.mutate.op;
  if (how === 'mutatingMethod') return M.mutate.method;
  if (how === 'inout') return M.mutate.inout;
  if (target.type === 'Subscript') return M.mutate.subscript;
  const k = target.type === 'Ident' ? target.resolved?.kind : null;
  return k === 'local' || k === 'globalVar' || k === 'self' ? M.mutate.value : M.mutate.property;
}

/** swiftc's "change 'let' to 'var'" fix-it, at the `let` keyword of the declaration it would change. */
function letToVar(c, decl) {
  return decl?.loc ? [c.note(decl.loc, M.noteLetToVar())] : [];
}

function hasSetter(decl) {
  const s = decl.syntax;
  if (!s) return true;
  if (s.settable !== undefined && (s.computed || decl.kind === 'subscript')) return !!s.settable;
  return !s.accessors?.get || !!s.accessors.set;
}

export function graphemeCount(s) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    let n = 0;
    for (const _ of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)) n++;
    return n;
  }
  return [...s].length;
}

/** Swift integer literal text (0x, 0o, 0b, underscores) to a BigInt. */
export function parseSwiftInt(text) {
  const t = text.replace(/_/g, '');
  const neg = t.startsWith('-');
  try {
    const v = BigInt(neg ? t.slice(1) : t);
    return neg ? -v : v;
  } catch { return 0n; }
}
