// The type checker: scopes, statements and declarations. Expressions and calls
// live in expr.js and calls.js and are mixed into this class. Diagnostics use
// Swift's wording (messages.js); later-stage checks (flow.js) run only when a
// file type-checks, exactly as swiftc stops before SIL on a type error.
import * as T from './types.js';
import { M } from './messages.js';
import { Solver } from './solve.js';
import { patternNames } from './world.js';
import { ValueDecl, TypeDecl } from './decls.js';

/** A generic parameter still unsolved inside `t`, as swiftc refuses to leave one. */
function unboundGeneric(t) {
  t = T.resolve(t);
  if (!t) return null;
  switch (t.k) {
    case 'var': return t.generic?.name ? t : null;
    case 'nominal': for (const a of t.args) { const v = unboundGeneric(a); if (v) return v; } return null;
    case 'tuple': for (const e of t.elems) { const v = unboundGeneric(e.type); if (v) return v; } return null;
    case 'func': for (const x of [...t.params.map((p) => p.type), t.result]) { const v = unboundGeneric(x); if (v) return v; } return null;
    default: return null;
  }
}

export class Checker {
  constructor(world, file, options = {}) {
    this.w = world;
    this.file = file;
    this.opts = options;
    this.solver = new Solver(world);
    this.diags = [];
    this.quiet = 0;          // > 0 while trying overloads: diagnostics are counted, not kept
    this.spec = null;        // diagnostics captured during speculation
    this.scope = null;
    this.fn = null;          // current function context
    this.tryCover = 0;       // > 0 inside the operand of `try`
    this.controls = [];      // break/continue targets in the current function
    this.pendingDefaults = [];
    this.flowUnits = new Map();  // body → its function context, for flow.js
    this.flowExprs = [];         // initial values outside any body
    world.diag = (loc, msg, notes) => this.error(loc, msg, notes);
  }

  // ── diagnostics ───────────────────────────────────────────────────────────

  error(loc, message, notes = []) {
    const d = { severity: 'error', line: loc?.line ?? 0, col: loc?.col ?? 0, message, notes };
    if (this.quiet) { this.spec?.push(d); return d; }
    if (!this.diags.some((x) => x.line === d.line && x.col === d.col && x.message === d.message)) this.diags.push(d);
    return d;
  }

  note(loc, message) { return { severity: 'note', line: loc?.line ?? 0, col: loc?.col ?? 0, message }; }

  /** Runs `fn` as an experiment: bindings and diagnostics are rolled back; returns {value, errors}. */
  speculate(fn) {
    const mark = this.solver.mark();
    const saved = { spec: this.spec, scope: this.scope, fn: this.fn, controls: this.controls, tryCover: this.tryCover };
    this.spec = [];
    this.quiet++;
    let value;
    try { value = fn(); } finally {
      this.quiet--;
      var errors = this.spec;
      Object.assign(this, saved);
    }
    return { value, errors, undo: () => this.solver.undo(mark), mark };
  }

  // ── scopes ────────────────────────────────────────────────────────────────

  push(kind, extra = {}) {
    this.scope = { parent: this.scope, vars: new Map(), kind, ...extra };
    return this.scope;
  }

  pop() { this.scope = this.scope.parent; }

  declare(name, fields) {
    const local = new ValueDecl('local', name, { initialized: true, used: false, mutated: false, ...fields });
    if (name === '_') return local;
    const existing = this.scope.vars.get(name);
    if (existing && !fields.shadowOk && !existing.shadowOk) {
      this.error(fields.loc, M.redeclaration(name), [this.note(existing.loc, M.notePreviously(name))]);
    }
    this.scope.vars.set(name, local);
    return local;
  }

  /** Innermost binding of `name`; `aheadOnly` finds a later declaration in the same block. */
  lookupLocal(name) {
    for (let s = this.scope; s; s = s.parent) {
      const v = s.vars.get(name);
      if (v) return { local: v, scope: s };
      if (s.kind === 'type' || s.kind === 'file') break;
    }
    return null;
  }

  laterDeclaration(name) {
    for (let s = this.scope; s; s = s.parent) {
      if (s.ahead?.has(name)) return s.ahead.get(name);
      if (s.kind === 'func' || s.kind === 'closure' || s.kind === 'type' || s.kind === 'file') break;
    }
    return null;
  }

  // ── entry ─────────────────────────────────────────────────────────────────

  run() {
    const w = this.w;
    for (const r of w.redeclarations) {
      if (r.decl.stdlib) continue;
      this.error(r.loc, M.redeclaration(r.decl.name), [this.note(r.previous.syntax?.nameLoc || r.previous.syntax?.loc, M.notePreviously(r.decl.name))]);
    }
    for (const e of w.badExtensions) this.error(e.target.loc, M.cannotFindType(e.target.name));
    this.checkGlobalFunctionRedeclarations();

    this.push('file');
    this.fn = { kind: 'top', result: T.VOID, throws: true, name: 'top-level code' };
    this.flowUnits.set({ type: 'Block', body: this.file.body }, this.fn);
    const decls = [];
    for (const s of this.file.body) {
      if (['Struct', 'Class', 'Enum', 'Protocol', 'Actor'].includes(s.type)) decls.push(w.types.get(s.name));
    }
    for (const d of decls) if (d instanceof TypeDecl) this.checkTypeDecl(d);
    for (const e of w.userExtensions) this.checkExtension(e);
    this.checkBlockBody(this.file.body, { topLevel: true });
    this.pop();
    return this.diags;
  }

  checkGlobalFunctionRedeclarations() {
    for (const [name, fs] of this.w.globals) {
      for (let i = 1; i < fs.length; i++) {
        for (let j = 0; j < i; j++) {
          if (this.sameSignature(fs[i], fs[j])) {
            const full = this.funcDisplayName(fs[i]);
            this.error(fs[i].syntax.nameLoc, M.redeclaration(full), [this.note(fs[j].syntax.nameLoc, M.notePreviously(full))]);
            break;
          }
        }
      }
      void name;
    }
  }

  funcDisplayName(d) {
    const s = d.syntax;
    return `${d.name}(${(s.params || []).map((p) => `${p.label ?? '_'}:`).join('')})`;
  }

  sameSignature(a, b) {
    const sa = this.w.sig(a), sb = this.w.sig(b);
    if (sa.params.length !== sb.params.length) return false;
    for (let i = 0; i < sa.params.length; i++) {
      if ((sa.params[i].label || null) !== (sb.params[i].label || null)) return false;
      if (!T.same(sa.params[i].type, sb.params[i].type)) return false;
    }
    return T.same(sa.result, sb.result);
  }

  // ── types and their members ───────────────────────────────────────────────

  checkTypeDecl(d) {
    const w = this.w;
    w.splitInheritance(d);
    const sup = w.superclass(d);
    if (sup && sup.decl.syntax?.final) this.error(d.syntax.nameLoc, M.finalInherit(sup.decl.name));
    w.resolveGenericConstraints(d.generics, w.typeScope(d), d.syntax.where || []);
    this.push('type', { typeDecl: d });
    for (const [, ms] of d.members) for (const m of ms) this.checkMember(d, m, null);
    for (const n of d.nested.values()) this.checkTypeDecl(n);
    this.pop();
    if (d.kind === 'class') this.checkClassInits(d);
    if (!d.isProtocol) this.checkConformances(d);
  }

  checkExtension(e) {
    const d = e.target;
    this.push('type', { typeDecl: d, ext: e });
    for (const [, ms] of e.members) for (const m of ms) this.checkMember(d, m, e);
    this.pop();
  }

  checkMember(d, m, ext) {
    switch (m.kind) {
      case 'func': this.checkFunction(m, { owner: d, ext }); break;
      case 'init': this.checkFunction(m, { owner: d, ext, init: true }); break;
      case 'var': this.checkPropertyDecl(d, m, ext); break;
      case 'subscript': this.checkSubscriptDecl(d, m); break;
      case 'case': this.checkEnumCase(d, m); break;
      default:
    }
    if (d.isClass && (m.kind === 'func' || m.kind === 'var')) this.checkOverride(d, m);
  }

  /** A member that shadows its superclass's must say `override`, may not be stored or shadow a `static`; one that says it must override something. */
  checkOverride(d, m) {
    const w = this.w;
    const sup = w.superclass(d);
    const at = m.syntax.nameLoc;
    const base = sup ? w.members(sup, m.name).map((c) => c.decl).find((b) => b.kind === m.kind && !!b.static === !!m.static
      && (m.kind === 'var' || this.sameSignature(b, m))) : null;
    if (m.syntax.override) {
      if (!base) this.error(at, m.kind === 'func' ? M.overridesNothing() : M.overridesNoProperty());
      return;
    }
    if (!base) return;
    const here = (text) => (base.stdlib ? [] : [this.note(base.syntax.nameLoc, text)]);
    if (m.kind === 'var' && !m.syntax.computed) { this.error(at, M.overrideStored(m.name), here(M.noteOverrideAttempt())); return; }
    this.error(at, M.overrideKeyword(), here(M.noteOverridden()));
    if (base.static && !base.syntax?.classMember) this.error(at, M.overrideStatic(), here(M.noteOverridden()));
  }

  checkEnumCase(d, m) {
    this.w.sig(m);
    const raw = m.syntax.raw;
    if (raw && d.rawType) { this.coerce(raw, d.rawType, 'specified'); this.flowExprs.push({ expr: raw }); }
  }

  /** A stored property's initializer, or a computed property's accessors. */
  /** Written type arguments must meet their parameters' constraints: `Set<Box>` needs a Hashable Box. */
  checkTypeArgs(t, loc) {
    const w = this.w;
    const walk = (x) => {
      x = T.resolve(x);
      if (x?.k === 'nominal') {
        w.ownGenerics(x.decl).forEach((g, i) => {
          const a = x.args[i];
          if (!a || T.hasVars(a) || mentionsParam(a) || T.isError(a)) return;
          for (const p of g.protocols) if (!w.conforms(a, p)) this.error(loc, M.notConform(T.typeName(a), p.name));
        });
        x.args.forEach(walk);
      } else if (x?.k === 'tuple') x.elems.forEach((e) => walk(e.type));
      else if (x?.k === 'func') { x.params.forEach((p) => walk(p.type)); walk(x.result); }
    };
    walk(t);
  }

  checkPropertyDecl(d, m, ext) {
    const s = m.syntax;
    const w = this.w;
    if (s.typeAnn && !d.stdlib) this.checkTypeArgs(w.varType(m), s.typeAnn.loc);
    const selfType = w.selfTypeIn(d, ext);
    const isStatic = !!m.static;
    if (s.accessors?.get || s.accessors?.set) {
      const type = w.varType(m);
      if (s.accessors.get) {
        this.withFunction({ kind: 'getter', result: type, owner: d, isStatic, selfType, mutating: false, name: m.name, block: s.accessors.get.body }, () => {
          this.checkBody(s.accessors.get.body, { implicitReturn: true, bodyOwner: s.accessors.get });
        });
      }
      if (s.accessors.set) {
        this.withFunction({ kind: 'setter', result: T.VOID, owner: d, isStatic, selfType, mutating: !s.nonmutating && d.isValue, name: m.name,
          block: s.accessors.set.body }, () => {
          s.accessors.set.valueLocal = this.declare(s.accessors.set.param || 'newValue', { type, isLet: true, loc: s.accessors.set.loc });
          this.checkBody(s.accessors.set.body, {});
        });
      }
    }
    if (s.init && !ext) {
      // A struct's synthesized memberwise init re-evaluates a `var`'s default value, and swiftc reports it again there.
      const memberwise = d.kind === 'struct' && !s.isLet && !isStatic && !d.stdlib && !(d.members.get('init') || []).length;
      this.flowExprs.push({ expr: s.init, at: memberwise ? s.nameLoc : null });
      this.withFunction({ kind: 'initializer', result: T.VOID, owner: d, isStatic: true, selfType, name: m.name, propertyInit: !isStatic }, () => {
        if (s.typeAnn && s.init.type === 'NilLit') s.init.annotationLoc = s.typeAnn.loc;
        if (s.typeAnn) this.coerce(s.init, w.varType(m), 'specified');
        else {
          const t = this.expr(s.init, null);
          this.solver.defaultLiterals(t);
          m._type = T.zonk(t);
        }
      });
    } else if (!s.typeAnn && !s.init && !s.accessors?.get && !m.requirement) {
      this.error(s.nameLoc, `type annotation missing in pattern`);
    }
    for (const obs of ['willSet', 'didSet']) {
      const a = s.accessors?.[obs];
      if (!a) continue;
      const type = w.varType(m);
      this.withFunction({ kind: 'observer', result: T.VOID, owner: d, isStatic, selfType, mutating: d.isValue, name: m.name, block: a.body }, () => {
        a.valueLocal = this.declare(a.param || (obs === 'willSet' ? 'newValue' : 'oldValue'), { type, isLet: true, loc: a.loc });
        this.checkBody(a.body, {});
      });
    }
  }

  checkSubscriptDecl(d, m) {
    const w = this.w;
    const sig = w.sig(m);
    const selfType = w.selfTypeOf(d);
    for (const key of ['get', 'set']) {
      const a = m.syntax.accessors[key];
      if (!a) continue;
      this.withFunction({ kind: key === 'get' ? 'subscript getter' : 'subscript setter', result: key === 'get' ? sig.result : T.VOID, owner: d,
        isStatic: !!m.static, selfType, mutating: key === 'set' && d.isValue, name: 'subscript', block: a.body }, () => {
        a.paramLocals = sig.params.map((p) => this.declare(p.name, { type: p.type, isLet: true, loc: p.loc, isParam: true }));
        if (key === 'set') a.valueLocal = this.declare(a.param || 'newValue', { type: sig.result, isLet: true });
        this.checkBody(a.body, { implicitReturn: key === 'get' });
      });
    }
  }

  withFunction(ctx, body) {
    const saved = { fn: this.fn, controls: this.controls, tryCover: this.tryCover };
    this.fn = { throws: false, ...ctx, returns: [] };
    if (ctx.block && !this.quiet) this.flowUnits.set(ctx.block, this.fn);
    this.controls = [];
    this.tryCover = 0;
    this.push('func', { fnCtx: this.fn });
    try { return body(); } finally {
      this.pop();
      Object.assign(this, saved);
    }
  }

  /** A func / init body: parameters in scope, `self` per the owner, then the statements. */
  checkFunction(decl, { owner = null, ext = null, init = false, local = false } = {}) {
    const w = this.w;
    const s = decl.syntax;
    const sig = w.sig(decl);
    this.checkParamDefaults(decl, sig);
    if (!s.body) return;
    const selfType = owner ? w.selfTypeIn(owner, ext) : null;
    const kind = init ? 'init' : owner ? (decl.static ? 'static method' : 'instance method') : local ? 'local function' : 'global function';
    this.withFunction({
      kind, decl, owner, ext, result: init ? T.VOID : sig.result, throws: !!(sig.throws || sig.rethrows), rethrows: !!sig.rethrows,
      isStatic: !!decl.static, mutating: init ? true : !!s.mutating, selfType, name: decl.name, failable: init && decl.failable,
      scopeGenerics: decl.generics, block: s.body,
    }, () => {
      s.paramLocals = sig.params.map((p) => {
        let t = p.type;
        if (p.variadic) t = w.array(t);
        return this.declare(p.name, { type: t, isLet: !p.inout, inout: p.inout, loc: p.loc, isParam: true });
      });
      this.checkBody(s.body, { implicitReturn: !init && !T.isVoid(sig.result), bodyOwner: s });
    });
  }

  checkParamDefaults(decl, sig) {
    if (decl.stdlib || decl._defaultsChecked) return;
    decl._defaultsChecked = true;
    // `rethrows` promises to throw only what a function argument throws; there must be one.
    const throwingArg = (t) => { t = T.resolve(t); if (this.w.isOptional(t)) t = T.resolve(this.w.unwrap(t)); return t?.k === 'func' && t.throws; };
    if (decl.syntax?.rethrowsLoc && !sig.params.some((p) => throwingArg(p.type))) this.error(decl.syntax.rethrowsLoc, M.rethrowsNeedsThrowingArg());
    for (const p of sig.params) if (p.syntax?.type) this.checkTypeArgs(p.type, p.syntax.type.loc);
    if (decl.syntax?.result) this.checkTypeArgs(sig.result, decl.syntax.result.loc);
    for (const p of sig.params) {
      if (p.syntax?.default) this.flowExprs.push({ expr: p.syntax.default });
      if (p.syntax?.default) this.withFunction({ kind: 'default argument', result: T.VOID, name: decl.name }, () => this.coerce(p.syntax.default, p.type, 'arg'));
    }
  }

  checkClassInits(d) {
    const own = [...d.members.values()].flat();
    const inits = own.filter((m) => m.kind === 'init');
    if (inits.length) return;
    const unset = own.filter((m) => m.kind === 'var' && !m.static && !m.syntax.computed && !m.syntax.init && !this.isOptionalVar(m));
    if (!unset.length) return;
    this.error(d.syntax.nameLoc || d.syntax.loc, M.classNoInits(d.name),
      unset.map((m) => this.note(m.syntax.nameLoc, M.noteStoredNoInit(m.name))));
  }

  isOptionalVar(m) {
    if (m.syntax.isLet) return false;
    return this.w.isOptional(this.w.varType(m));
  }

  /** Every requirement of every declared protocol has a witness. */
  checkConformances(d) {
    const w = this.w;
    const missingByProto = new Map();
    for (const c of w.conformances(d)) {
      const p = c.protocol;
      if (c.ext === 'implicit' || p.stdlib && ['Equatable', 'Hashable', 'Comparable', 'Error', 'Sendable', 'Codable', 'Encodable', 'Decodable', 'CaseIterable', 'RawRepresentable'].includes(p.name) && this.synthesizes(d, p)) continue;
      for (const [name, reqs] of p.members) {
        for (const req of reqs) {
          if (!req.requirement || req.kind === 'assoc') continue;
          if (this.hasDefaultImpl(p, req)) continue;
          if (!this.findWitness(d, req, name)) {
            if (!missingByProto.has(p)) missingByProto.set(p, []);
            missingByProto.get(p).push(req);
          }
        }
      }
    }
    for (const [p, reqs] of missingByProto) {
      const notes = [this.note(d.syntax.nameLoc || d.syntax.loc, `add stubs for conformance`)];
      // A library requirement's note points into the SDK, which is not the student's file.
      for (const r of reqs) if (!r.stdlib) notes.push(this.note(r.kind === 'init' ? r.syntax.loc : r.syntax.nameLoc || r.syntax.loc, this.requirementNote(r, d)));
      this.error(d.syntax.nameLoc || d.syntax.loc, M.notConform(d.name, p.name), notes);
    }
  }

  synthesizes(d, p) {
    const n = p.name;
    if (n === 'Error' || n === 'Sendable' || n === 'Codable' || n === 'Encodable' || n === 'Decodable') return true;
    if (n === 'CaseIterable') return d.kind === 'enum' && !d.cases.some((c) => c.syntax.params);
    if (n === 'RawRepresentable') return d.kind === 'enum' && !!d.rawType;
    if (n === 'Equatable' || n === 'Hashable') {
      if (d.kind !== 'struct' && d.kind !== 'enum') return false;
      if ([...d.members.values()].flat().some((m) => m.kind === 'func' && m.name === '==')) return true;
      return true;
    }
    if (n === 'Comparable') return d.kind === 'enum' && !d.rawType;
    return false;
  }

  hasDefaultImpl(p, req) {
    for (const q of this.w.inheritedProtocols(p)) {
      for (const e of q.extensions) if ((e.members.get(req.name) || []).some((m) => m.kind === req.kind)) return true;
    }
    return false;
  }

  findWitness(d, req, name) {
    const w = this.w;
    const self = w.selfTypeOf(d);
    const cands = w.members(self, name).filter((c) => c.decl !== req && !c.decl.requirement);
    if (req.kind === 'var') return cands.some((c) => c.decl.kind === 'var' || (c.decl.kind === 'case' && !c.decl.syntax.params));
    if (req.kind === 'init') return cands.some((c) => c.decl.kind === 'init') || (d.kind === 'struct' && this.memberwiseMatches(d, req));
    if (req.kind === 'func' && req.isOperator) {
      // Operator witnesses are matched by name and shape; parameter labels never apply.
      return cands.some((c) => c.decl.kind === 'func' && (c.decl.syntax.params || []).length === (req.syntax.params || []).length);
    }
    if (req.kind === 'func') {
      const labels = (req.syntax.params || []).map((p) => p.label || null).join(',');
      return cands.some((c) => (c.decl.kind === 'func' && (c.decl.syntax.params || []).map((p) => p.label || null).join(',') === labels)
        || (c.decl.kind === 'case' && req.static));
    }
    if (req.kind === 'subscript') return cands.some((c) => c.decl.kind === 'subscript');
    return true;
  }

  memberwiseMatches(d, req) {
    const stored = this.storedProperties(d);
    const labels = (req.syntax.params || []).map((p) => p.label);
    return labels.length === stored.length && labels.every((l, i) => l === stored[i].name);
  }

  /** swiftc names the requirement with Self already replaced by the type that fails to conform. */
  requirementNote(r, d) {
    const w = this.w;
    const selfT = w.selfTypeOf(d);
    const own = (t) => T.typeName(T.subst(t, new Map([[r.owner.selfParam, selfT]]), selfT));
    if (r.kind === 'var') return `protocol requires property '${r.name}' with type '${own(w.varType(r))}'`;
    if (r.kind === 'func') return `protocol requires function '${this.funcDisplayName(r)}' with type '${own(w.funcType(r))}'`;
    if (r.kind === 'init') {
      const params = w.sig(r).params.map((p) => (p.label ? `${p.label}: ${own(p.type)}` : own(p.type)));
      return `protocol requires initializer '${this.funcDisplayName(r)}' with type '(${params.join(', ')})'`;
    }
    return `protocol requires ${r.kind} '${r.name}'`;
  }

  storedProperties(d) {
    return (d.members.get ? [...d.members.values()].flat() : []).filter((m) => m.kind === 'var' && !m.static && !m.syntax.computed)
      .sort((a, b) => (a.syntax.loc.line - b.syntax.loc.line) || (a.syntax.loc.col - b.syntax.loc.col));
  }

  // ── statements ────────────────────────────────────────────────────────────

  checkBody(block, opts) {
    this.push('block');
    const stmts = block.body || [];
    // A single-expression body returns that expression (Swift 5.1+).
    if (opts.implicitReturn && stmts.length === 1 && stmts[0].type === 'ExprStmt' && !T.isVoid(this.fn.result)) {
      const e = stmts[0].expr;
      this.checkReturnValue(e, e.loc);
      this.fn.implicitReturn = true;
      stmts[0].implicitReturn = true;
    } else {
      this.checkBlockBody(stmts, opts);
    }
    this.pop();
  }

  /** Statements in order, knowing which names the block declares later (for use-before-declaration). */
  checkBlockBody(stmts, opts = {}) {
    const ahead = new Map();
    if (!opts.topLevel) {
      for (const s of stmts) if (s.type === 'Var') for (const n of patternNames(s.pattern)) ahead.set(n, s);
    }
    this.scope.ahead = ahead;
    const localFuncs = stmts.filter((s) => s.type === 'Func');
    for (const f of localFuncs) this.declareLocalFunc(f, opts.topLevel);
    for (const s of stmts) {
      if (s.type === 'Var') for (const n of patternNames(s.pattern)) ahead.delete(n);
      this.stmt(s, opts);
    }
  }

  declareLocalFunc(f, topLevel) {
    const d = topLevel ? (this.w.globals.get(f.name) || []).find((g) => g.syntax === f) : this.w.declareFunc(f, false);
    if (!d) return;
    const existing = this.scope.vars.get(f.name);
    if (existing && existing.kind === 'funcs') existing.decls.push(d);
    else if (!topLevel) this.scope.vars.set(f.name, new ValueDecl('funcs', f.name, { decls: [d], loc: f.nameLoc }));
    f.decl = d;
  }

  stmt(s, opts = {}) {
    this.ambiguousIn = null;  // swiftc reports one ambiguity per expression
    switch (s.type) {
      case 'ExprStmt': return this.exprStmt(s);
      case 'Var': return this.localVar(s, opts);
      case 'Func': return this.checkFunction(s.decl || this.w.declareFunc(s, false), { local: !opts.topLevel });
      case 'Return': return this.returnStmt(s);
      case 'If': return this.ifStmt(s);
      case 'Guard': return this.guardStmt(s);
      case 'While': return this.loop(s, () => { this.push('block'); this.conditions(s.conditions); this.checkBody(s.body, {}); this.pop(); });
      case 'Repeat': return this.loop(s, () => { this.checkBody(s.body, {}); if (s.condition) this.condition(s.condition); });
      case 'For': return this.forStmt(s);
      case 'Switch': return this.switchStmt(s);
      case 'Break': return this.breakStmt(s);
      case 'Continue': return this.continueStmt(s);
      case 'Fallthrough': return;
      case 'Throw': return this.throwStmt(s);
      case 'Defer': return this.withDefer(s);
      case 'Do': return this.doStmt(s);
      case 'Block': return this.checkBody(s, {});
      case 'Struct': case 'Class': case 'Enum': case 'Protocol': case 'Actor':
        if (!opts.topLevel) {
          const d = this.w.declareType(s, null, false);
          s.localDecl = d;
          this.scope.localTypes ||= new Map();
          this.scope.localTypes.set(d.name, d);
          this.checkTypeDecl(d);
        }
        return;
      case 'Extension': case 'TypeAlias': case 'Import': case 'OperatorDecl': case 'PrecedenceGroup': case 'EnumCase':
      case 'Init': case 'Deinit': case 'Subscript':
        return;
      default:
    }
  }

  exprStmt(s) {
    const e = s.expr;
    const t = this.expr(e, null);
    this.solver.defaultLiterals(t);
    this.finish(e);
  }

  /** After an expression is fully checked: zonk its recorded types for the runner. */
  finish(e) {
    void e;
  }

  localVar(s, opts) {
    const w = this.w;
    const scopeForTypes = this.typeScopeHere();
    // `let a: Set = [1, 2]` leaves Set's element type to the initializer.
    const annotated = s.typeAnn ? w.resolveType(s.typeAnn, s.init ? { parent: scopeForTypes, inferArgs: true } : scopeForTypes) : null;
    if (annotated) this.checkTypeArgs(annotated, s.typeAnn.loc);
    let type = annotated;
    if (s.init) {
      if (annotated) {
        if (s.init.type === 'NilLit') s.init.annotationLoc = s.typeAnn.loc;
        this.coerce(s.init, annotated, 'specified');
        this.solver.defaultLiterals(annotated);
        type = T.zonk(annotated);
        if (T.hasVars(type)) {
          const g = T.resolve(annotated).decl?.generics?.[0];
          this.error(s.typeAnn.loc, M.genericNotInferred(g ? g.name : 'T'));
          type = T.ERROR;
        }
      } else {
        const before = this.diags.length;
        if ((s.init.type === 'Member' && !s.init.base) || (s.init.type === 'Call' && s.init.callee?.type === 'Member' && !s.init.callee.base)) s.init.bare = true;
        type = this.expr(s.init, null);
        this.solver.defaultLiterals(type);
        type = T.zonk(type);
        const open = this.diags.length === before ? unboundGeneric(type) : null;
        if (open) { this.error(this.at(s.init), M.genericNotInferred(open.generic.name)); type = T.ERROR; }
        if (this.w.isNamed(type, 'Void') && false) type = T.VOID;
      }
    }
    if (!type) {
      if (!s.init) this.error(s.nameLoc, 'type annotation missing in pattern');
      type = T.ERROR;
    }
    s.resolvedType = type;
    s.boundLocals = [];
    this.bindPattern(s.pattern, type, { isLet: s.isLet, initialized: !!s.init, decl: s, loc: s.nameLoc, fromVar: true });
    if (s.accessors?.get || s.accessors?.didSet || s.accessors?.willSet) this.localComputed(s, type);
  }

  localComputed(s, type) {
    for (const key of ['get', 'set', 'willSet', 'didSet']) {
      const a = s.accessors[key];
      if (!a) continue;
      this.withFunction({ kind: key === 'get' ? 'getter' : 'setter', result: key === 'get' ? type : T.VOID, name: s.pattern.name,
        selfType: this.fn.selfType, owner: this.fn.owner, isStatic: this.fn.isStatic, block: a.body }, () => {
        if (key !== 'get') a.valueLocal = this.declare(a.param || (key === 'didSet' ? 'oldValue' : 'newValue'), { type, isLet: true });
        this.checkBody(a.body, { implicitReturn: key === 'get' });
      });
    }
  }

  typeScopeHere() {
    let owner = this.fn?.owner || null;
    const base = owner ? this.w.typeScope(owner, this.fn.ext) : null;
    const gen = [];
    for (let f = this.fn; f; f = f.outer) if (f.scopeGenerics) gen.push(...f.scopeGenerics);
    let scope = gen.length ? { parent: base, generics: gen } : base;
    for (let s = this.scope; s; s = s.parent) {
      if (s.localTypes) scope = { parent: scope, localTypes: s.localTypes, lookup: (n) => s.localTypes.get(n) };
    }
    return scope;
  }

  /** Binds every name in a pattern against a value of `type`. */
  bindPattern(p, type, info) {
    if (!p) return;
    const w = this.w;
    type = T.resolve(type);
    switch (p.type) {
      case 'NamePattern': {
        const local = this.declare(p.name, { type, isLet: info.isLet ?? p.isLet ?? true, initialized: info.initialized !== false, loc: p.loc || info.loc,
          decl: info.decl, shadowOk: info.shadowOk });
        if (info.fromVar) info.decl.boundLocals.push(local);
        p.local = local;
        return;
      }
      case 'WildcardPattern': return;
      case 'TuplePattern': {
        if (T.isError(type)) { p.elems.forEach((e) => this.bindPattern(e.pattern, T.ERROR, info)); return; }
        if (type.k !== 'tuple' || type.elems.length !== p.elems.length) {
          if (type.k === 'var') {
            const elems = p.elems.map(() => ({ label: null, type: T.typeVar() }));
            this.solver.unify(type, T.tuple(elems));
            p.elems.forEach((e, i) => this.bindPattern(e.pattern, elems[i].type, info));
            return;
          }
          this.error(info.mismatchAt || p.loc, type.k === 'tuple' ? `'${T.typeName(type)}' is not convertible to '${patternShape(p)}', tuples have a different number of elements`
            : M.tupleNonTuple(T.typeName(type)));
          p.elems.forEach((e) => this.bindPattern(e.pattern, T.ERROR, info));
          return;
        }
        p.elems.forEach((e, i) => this.bindPattern(e.pattern, type.elems[i].type, info));
        return;
      }
      case 'OptionalPattern': {
        const inner = w.unwrap(type);
        this.bindPattern(p.inner, inner || T.ERROR, info);
        return;
      }
      default:
        this.matchPattern(p, type, info);
    }
  }

  returnStmt(s) {
    const fn = this.fn;
    if (!fn || fn.kind === 'top') { this.error(s.loc, M.returnOutside()); if (s.expr) this.expr(s.expr, null); return; }
    if (fn.kind === 'init') {
      if (s.expr && !(fn.failable && s.expr.type === 'NilLit')) this.error(s.loc, M.noResultInInit());
      return;
    }
    if (!s.expr) {
      if (!T.isVoid(fn.result) && !T.isError(fn.result) && fn.kind !== 'closure') this.error(s.loc, M.missingReturnValue());
      if (fn.kind === 'closure') fn.returns.push({ type: T.VOID, loc: s.loc });
      return;
    }
    this.checkReturnValue(s.expr, s.loc);
  }

  checkReturnValue(e, loc) {
    const fn = this.fn;
    if (fn.kind === 'closure') {
      // A written `return x` must match a known result type, Void included; only `{ x }` may discard x.
      const t = this.coerce(e, fn.result, 'closureResult');
      fn.returns.push({ type: t, loc, expr: e });
      return;
    }
    if (T.isVoid(fn.result)) {
      const t = this.expr(e, null);
      // swiftc offers a return type only where none was written.
      const offer = fn.decl?.kind === 'func' && fn.decl.syntax && !fn.decl.syntax.result ? [this.note(this.at(e), M.noteAddReturnType())] : [];
      if (!T.isVoid(t) && !T.isError(t) && !(fn.implicitVoidOk)) this.error(this.at(e), M.voidReturnValue(), offer);
      return;
    }
    const opaque = fn.decl?.opaque;
    if (opaque) {
      const t = this.expr(e, null);
      this.solver.defaultLiterals(t);
      fn.decl.opaqueUnderlying = T.zonk(t);
      return;
    }
    this.coerce(e, fn.result, 'return');
  }

  ifStmt(s) {
    this.push('block');
    this.conditions(s.conditions);
    this.controls.push({ kind: 'if', label: s.label });
    this.checkBody(s.then, {});
    this.controls.pop();
    this.pop();
    if (s.else) {
      if (s.else.type === 'If') this.ifStmt(s.else);
      else { this.controls.push({ kind: 'if', label: s.label }); this.checkBody(s.else, {}); this.controls.pop(); }
    }
  }

  guardStmt(s) {
    // A guard's bindings stay in scope after it; its else block may not see them.
    const saved = this.scope;
    this.push('block');
    const guardScope = this.scope;
    this.conditions(s.conditions);
    this.scope = saved;
    this.checkBody(s.else, {});
    for (const [k, v] of guardScope.vars) this.scope.vars.set(k, v);
  }

  conditions(conds) {
    for (const c of conds) {
      if (c.kind === 'expr') this.condition(c.expr);
      else if (c.kind === 'bind') this.optionalBinding(c);
      else if (c.kind === 'case') {
        const t = this.expr(c.init, null);
        this.solver.defaultLiterals(t);
        this.matchPattern(c.pattern, T.zonk(t), { isLet: true, bindAll: true });
      }
    }
  }

  optionalBinding(c) {
    const t = T.zonk(this.expr(c.init, null));
    let inner = this.w.unwrap(t);
    if (!inner && !T.isError(t)) {
      this.error(c.loc, M.condBindNotOptional(T.typeName(t)));
      inner = t;
    }
    c.local = this.declare(c.name, { type: inner || T.ERROR, isLet: c.isLet, loc: c.nameLoc, shadowOk: true });
  }

  /** An expression used as a condition must be a Bool. */
  condition(e) {
    this.mustBeBool(e, 'condition');
  }

  /**
   * A Bool where swiftc wants one: a condition, an operand of `&&` or `||` ('arg'), or of `!`
   * ('not'). Integers and optionals get a suggested test; everything else a conversion error.
   */
  mustBeBool(e, how) {
    const w = this.w;
    if (e.type === 'NilLit') { this.error(e.loc, M.nil.arg('Bool')); return; }
    const t = T.zonk(this.coerceQuiet(e, T.nominal(w.std.Bool, [])));
    if (t.ok) return;
    const from = T.resolve(t.type);
    if (T.isError(from)) return;
    const at = this.at(e);
    if (e.type === 'IntLit') { this.error(at, M.intLitBoolean(e.text)); return; }
    if (from.k === 'nominal' && w.conforms(from, w.std.BinaryInteger)) { this.error(at, M.asBoolean(T.typeName(from), how === 'not')); return; }
    if (w.isOptional(from)) { this.error(at, M.optionalAsBoolean(T.typeName(from), how === 'not')); return; }
    this.error(at, how === 'condition' ? M.convert.condition(T.typeName(from)) : M.convert.arg(T.typeName(from), 'Bool'));
  }

  loop(s, body) {
    this.controls.push({ kind: 'loop', label: s.label });
    try { body(); } finally { this.controls.pop(); }
  }

  /** A range is a Sequence only when its bound strides by an integer; swiftc names the part that fails. */
  notSequence(e, st) {
    const w = this.w;
    const r = T.resolve(st);
    const bound = r.k === 'nominal' && (r.decl === w.std.Range || r.decl === w.std.ClosedRange) ? r.args[0] : null;
    if (!bound) { this.error(e.loc, `for-in loop requires '${T.typeName(st)}' to conform to 'Sequence'`); return; }
    const b = T.typeName(bound);
    if (!w.conforms(bound, w.std.Strideable)) { this.error(this.at(e), `protocol 'Sequence' requires that '${b}' conform to 'Strideable'`); return; }
    const stride = w.normalize(T.assoc(bound, 'Stride'));
    this.error(this.at(e), `protocol 'Sequence' requires that '${b}.Stride' (aka '${T.typeName(stride)}') conform to 'SignedInteger'`);
  }

  forStmt(s) {
    const w = this.w;
    const seqT = T.zonk(this.expr(s.sequence, null));
    this.solver.defaultLiterals(seqT);
    let elem = T.ERROR;
    const st = T.zonk(seqT);
    if (!T.isError(st)) {
      if (w.conforms(st, w.std.Sequence)) {
        elem = w.normalize(T.assoc(st, 'Element'));
        if (T.resolve(elem).k === 'assoc') {
          const e2 = this.sequenceElement(st);
          if (e2) elem = e2;
        }
      } else this.notSequence(s.sequence, st);
    }
    s.elementType = elem;
    this.loop(s, () => {
      this.push('block');
      if (s.isCase) this.matchPattern(s.pattern, elem, { isLet: true, bindAll: true });
      else this.bindPattern(s.pattern, elem, { isLet: true, initialized: true, loc: s.pattern.loc, mismatchAt: this.at(s.sequence) });
      if (s.where) this.condition(s.where);
      this.checkBody(s.body, {});
      this.pop();
    });
  }

  /** Element type of a sequence type through its Iterator when no Element witness is spelled out. */
  sequenceElement(t) {
    const w = this.w;
    const it = w.normalize(T.assoc(t, 'Iterator'));
    const r = T.resolve(it);
    if (r.k === 'nominal') {
      const e = w.normalize(T.assoc(r, 'Element'));
      if (T.resolve(e).k !== 'assoc') return e;
    }
    return null;
  }

  breakStmt(s) {
    if (s.label) {
      if (!this.controls.some((c) => c.label === s.label)) this.error(s.loc, `cannot find label '${s.label}' in scope`);
      return;
    }
    const target = [...this.controls].reverse().find((c) => c.kind === 'loop' || c.kind === 'switch');
    if (!target) {
      if (this.controls.some((c) => c.kind === 'if' || c.kind === 'do')) this.error(s.loc, M.breakUnlabeledIf());
      else this.error(s.loc, M.breakOutside());
    }
  }

  continueStmt(s) {
    if (s.label) {
      const t = this.controls.find((c) => c.label === s.label);
      if (!t) this.error(s.loc, `cannot find label '${s.label}' in scope`);
      else if (t.kind !== 'loop') this.error(s.loc, `'continue' cannot be used with if statements`);
      return;
    }
    if (!this.controls.some((c) => c.kind === 'loop')) this.error(s.loc, M.continueOutside());
  }

  throwStmt(s) {
    const w = this.w;
    this.coerce(s.expr, T.exist([w.std.Error]), 'throw');
    this.noteThrow(s.loc, { isThrowStmt: true });
  }

  /** Records that code here can throw, and reports if nothing handles it. */
  noteThrow(loc, { isThrowStmt = false, covered = true } = {}) {
    for (let i = this.controls.length - 1; i >= 0; i--) {
      if (this.controls[i].kind === 'do' && this.controls[i].exhaustive) { this.controls[i].throws = true; return true; }
      if (this.controls[i].kind === 'do') this.controls[i].throws = true;
    }
    const fn = this.fn;
    if (fn.kind === 'closure') { fn.throwsFound = true; return true; }
    if (fn.throws) return true;
    if (fn.kind === 'top') return true;
    if (isThrowStmt) this.error(loc, `error is not handled because the enclosing function is not declared 'throws'`);
    else this.error(loc, covered ? M.notHandled() : M.tryMissingUnhandled());
    return false;
  }

  doStmt(s) {
    const exhaustive = s.catches.some((c) => !c.pattern || (c.pattern.type === 'NamePattern') || c.pattern.type === 'WildcardPattern');
    const ctl = { kind: 'do', label: s.label, exhaustive, throws: false };
    this.controls.push(ctl);
    this.checkBody(s.body, {});
    this.controls.pop();
    for (const c of s.catches) {
      this.push('block');
      const errT = T.exist([this.w.std.Error]);
      if (!c.pattern) c.errorLocal = this.declare('error', { type: errT, isLet: true, loc: c.loc, shadowOk: true, caseBody: true });
      else this.matchPattern(c.pattern, errT, { isLet: true, bindAll: true, catchPattern: true });
      if (c.where) this.condition(c.where);
      this.controls.push({ kind: 'if' });
      this.checkBody(c.body, {});
      this.controls.pop();
      this.pop();
    }
    if (!exhaustive && s.catches.length && ctl.throws) this.noteThrow(s.loc);
  }

  withDefer(s) {
    const saved = this.controls;
    this.controls = [];
    this.checkBody(s.body, {});
    this.controls = saved;
  }
}

function patternShape(p) {
  return `(${p.elems.map(() => '_').join(', ')})`;
}

import { exprMethods } from './expr.js';
import { callMethods } from './calls.js';
import { patternMethods } from './patterns.js';
Object.assign(Checker.prototype, exprMethods, callMethods, patternMethods);

/** A type naming a generic parameter; its constraints are the declaration's own business. */
function mentionsParam(t) {
  t = T.resolve(t);
  switch (t?.k) {
    case 'param': case 'self': case 'assoc': return true;
    case 'nominal': return t.args.some(mentionsParam);
    case 'tuple': return t.elems.some((e) => mentionsParam(e.type));
    case 'func': return t.params.some((p) => mentionsParam(p.type)) || mentionsParam(t.result);
    default: return false;
  }
}
