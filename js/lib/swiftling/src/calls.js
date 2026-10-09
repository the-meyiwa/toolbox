// Calls, operators and subscripts. Candidates come from the callee's shape
// (a function name, a type's initializers, a member, an operator); each is
// tried as an experiment and the cheapest viable one wins, ranked the way
// swiftc ranks — a concrete overload over a generic one, and a literal keeping
// its default type. When none fits, the closest candidate's own diagnostic is
// reported, in Swift's words.
import * as T from './types.js';
import { M } from './messages.js';
import { TypeDecl, ValueDecl } from './decls.js';
import { COST } from './solve.js';
import { graphemeCount, implicitChainRoot } from './expr.js';

export const callMethods = {
  callExpr(e, want) {
    const w = this.w;
    const callee = e.callee;
    if (callee.type === 'Ident' && callee.name === 'type' && e.args.length === 1 && e.args[0].label === 'of' && !this.lookupLocal('type')) {
      const t = T.zonk(this.expr(e.args[0].expr, null));
      this.solver.defaultLiterals(t);
      e.special = 'typeOf';
      return T.meta(T.zonk(t));
    }
    const src = this.calleeCandidates(callee, want, e);
    if (!src) return T.ERROR;
    if (src.isInit && this.literalInit(e, src.self)) return src.self;
    if (src.value) return this.callValue(e, src.value, want);
    return this.resolveCall(e, src, want);
  },

  /**
   * What the callee offers: overloads (with their substitutions) or a single
   * function-typed value. Returns null after reporting when there is nothing.
   */
  calleeCandidates(callee, want, e) {
    const w = this.w;
    switch (callee.type) {
      case 'Ident': {
        if (callee.name === 'self' || callee.name === 'super') {
          const t = this.expr(callee, null);
          return T.isError(t) ? null : { value: t };
        }
        const found = this.lookupValue(callee.name, callee);
        if (!found) {
          const later = this.laterDeclaration(callee.name);
          if (later) this.error(callee.loc, M.useBeforeDecl(callee.name), [this.note(later.nameLoc, M.noteDeclaredHere(callee.name))]);
          else this.error(callee.loc, M.cannotFind(callee.name));
          this.checkArgsAlone(e);
          return null;
        }
        callee.resolved = found;
        if (found.kind === 'funcs') return { cands: found.decls.map((d) => ({ decl: d, map: new Map() })), name: callee.name, what: 'global function' };
        if (found.kind === 'type') return this.initCandidates(found.decl, null, callee, want);
        if (found.kind === 'member') {
          const funcs = found.cands.filter((c) => c.decl.kind === 'func' || c.decl.kind === 'case');
          if (funcs.length) {
            return { cands: funcs.map((c) => ({ ...c, base: found.base, implicitSelf: true })), name: callee.name, what: 'instance method', base: found.base };
          }
        }
        const t = this.typeOfRef(found, callee, null);
        callee.ty = t;
        return { value: t };
      }
      case 'Member': {
        // `super.init(…)` / `self.init(…)`: initializer delegation.
        if (callee.name === 'init' && callee.base?.type === 'Ident' && (callee.base.name === 'super' || callee.base.name === 'self')) {
          let f = this.fn;
          while (f && f.kind === 'closure') f = f.outer;
          if (!f || f.kind !== 'init') { this.error(callee.loc, `'${callee.base.name}.init' cannot be called outside of an initializer`); this.checkArgsAlone(e); return null; }
          const target = callee.base.name === 'super' ? w.superclass(f.owner) : w.selfTypeOf(f.owner);
          if (!target) { this.error(callee.base.loc, `'super' members cannot be referenced in a root class`); this.checkArgsAlone(e); return null; }
          e.delegation = callee.base.name;
          return this.initCandidates(T.resolve(target).decl, target, callee, want);
        }
        if (!callee.base) {
          // `.init(...)`, `.circle(radius:)`, `.random(in:)` against the contextual type.
          let base = want ? T.resolve(want) : null;
          if (!base || base.k === 'var') { this.error(callee.nameLoc, (e.bare ? M.memberNeedsContext : M.cannotInferBase)(callee.name)); this.checkArgsAlone(e); return null; }
          if (T.isError(base)) { this.checkArgsAlone(e); return null; }
          let ms = this.staticCallables(base, callee.name);
          if (!ms.length && w.isOptional(base)) { base = T.resolve(w.unwrap(base)); ms = this.staticCallables(base, callee.name); }
          if (callee.name === 'init') return this.initCandidates(base.decl, base, callee, want);
          if (!ms.length) { this.error(callee.nameLoc, M.typeNoMember(T.typeName(base), callee.name)); this.checkArgsAlone(e); return null; }
          ms = this.visible(ms, callee.nameLoc, callee.name);
          return { cands: ms.map((c) => ({ ...c, base: T.meta(base) })), name: callee.name, what: 'static method', base: T.meta(base) };
        }
        let bt = T.zonk(this.expr(callee.base, implicitChainRoot(callee.base) ? want : null));
        if (T.isError(bt)) { this.checkArgsAlone(e); return null; }
        this.solver.defaultLiterals(bt);
        bt = T.resolve(T.zonk(bt));
        if (bt.k === 'meta') {
          const inst = T.resolve(bt.inst);
          if (callee.name === 'init') return this.initCandidates(inst.k === 'nominal' ? inst.decl : null, inst, callee, want);
          const nested = inst.k === 'nominal' ? w.nestedTypeNamed(inst.decl, callee.name) : null;
          if (nested instanceof TypeDecl) return this.initCandidates(nested, null, callee, want);
          const ms = this.visible(this.staticCallables(inst, callee.name), callee.nameLoc, callee.name);
          if (!ms.length) {
            const instMs = w.members(inst, callee.name).filter((c) => c.decl.kind === 'func');
            if (instMs.length) { this.error(callee.base?.loc || callee.nameLoc, M.instanceOnType(callee.name, T.typeName(inst))); this.checkArgsAlone(e); return null; }
            const vars = w.members(inst, callee.name).filter((c) => c.decl.kind === 'var' && c.decl.static);
            if (vars.length) { const v = this.pickAccessible(vars, callee); const t = this.memberVarType(v, bt); callee.ty = t; callee.resolvedMember = v; return { value: t }; }
            this.error(callee.nameLoc, M.typeNoMember(T.typeName(inst), callee.name));
            this.checkArgsAlone(e);
            return null;
          }
          return { cands: ms.map((c) => ({ ...c, base: bt })), name: callee.name, what: ms[0].decl.kind === 'case' ? 'enum case' : 'static method', base: bt };
        }
        if (w.isOptional(bt) && callee.base.type !== 'OptionalChain') {
          const inner = w.unwrap(bt);
          if (w.members(inner, callee.name).length) {
            this.error(callee.dotLoc || callee.nameLoc, `value of optional type '${T.typeName(bt)}' must be unwrapped to refer to member '${callee.name}' of wrapped base type '${T.typeName(inner)}'`,
              [this.note(callee.nameLoc, `chain the optional using '?' to access member '${callee.name}' only for non-'nil' base values`), this.note(callee.nameLoc, M.noteForce())]);
            this.checkArgsAlone(e);
            return null;
          }
        }
        const all = w.members(bt, callee.name);
        const funcs = this.visible(all.filter((c) => c.decl.kind === 'func' && !c.decl.static), callee.nameLoc, callee.name);
        if (!funcs.length) {
          const vars = all.filter((c) => c.decl.kind === 'var' && !c.decl.static);
          if (vars.length) {
            const v = this.pickAccessible(vars, callee);
            const t = this.memberVarType(v, bt);
            callee.ty = t; callee.resolvedMember = v; callee.baseType = bt;
            return { value: t };
          }
          if (all.some((c) => c.decl.static)) { this.error(callee.nameLoc, M.staticOnInstance(callee.name, T.typeName(bt))); this.checkArgsAlone(e); return null; }
          if (T.resolve(bt).k === 'tuple') { const t = this.memberOf(bt, callee, null); return T.isError(t) ? null : { value: t }; }
          this.noMember(callee.nameLoc, bt, callee.name);
          this.checkArgsAlone(e);
          return null;
        }
        return { cands: funcs.map((c) => ({ ...c, base: bt })), name: callee.name, what: 'instance method', base: bt, baseExpr: callee.base };
      }
      case 'TypeExpr': {
        const t = T.resolve(this.w.resolveType(callee.typeRef, this.typeScopeHere()));
        if (T.isError(t)) { this.checkArgsAlone(e); return null; }
        if (t.k !== 'nominal') { this.error(callee.loc, `type '${T.typeName(t)}' has no member 'init'`); this.checkArgsAlone(e); return null; }
        return this.initCandidates(t.decl, t, callee, want);
      }
      default: {
        // `{ ... }()`: the context types the closure's result, as it would a declared function's.
        const t = this.expr(callee, callee.type === 'Closure' && want ? T.fn(e.args.map(() => ({ type: T.typeVar() })), want) : null);
        if (T.isError(t)) { this.checkArgsAlone(e); return null; }
        if (T.resolve(t).k === 'meta') {
          const inst = T.resolve(T.resolve(t).inst);
          return this.initCandidates(inst.k === 'nominal' ? inst.decl : null, inst, callee, want);
        }
        return { value: t };
      }
    }
  },

  staticCallables(base, name) {
    return this.w.members(base, name).filter((c) => (c.decl.kind === 'func' && c.decl.static) || c.decl.kind === 'case'
      || (c.decl.kind === 'var' && c.decl.static && T.resolve(this.w.varType(c.decl)).k === 'func'));
  },

  /** Initializers of a type, including the memberwise and default ones Swift synthesizes. */
  initCandidates(d, given, callee, want) {
    const w = this.w;
    if (!d) { this.error(callee.loc, `cannot call value of non-function type`); return null; }
    if (d.kind === 'typealias') {
      const t = T.resolve(w.aliasTarget(d));
      if (t.k !== 'nominal') return null;
      return this.initCandidates(t.decl, t, callee, want);
    }
    if (d instanceof TypeDecl && d.isProtocol) {
      this.error(callee.loc, `type 'any ${d.name}' cannot be instantiated`);
      return null;
    }
    if (!(d instanceof TypeDecl)) { this.error(callee.loc, `cannot call value of non-function type '${d.name}'`); return null; }
    const self = given || T.nominal(d, [...d.parentGenerics.map((g) => T.param(g)), ...d.generics.map(() => T.typeVar({ generic: true }))]);
    const cands = w.members(self, 'init').filter((c) => c.decl.kind === 'init').map((c) => ({ ...c, base: T.meta(self) }));
    const own = [...d.members.get('init') || []];
    if (d.kind === 'struct' && !own.length && !d.stdlib) {
      for (const synth of this.memberwiseInits(d)) cands.push({ decl: synth, map: w.argMap(self), base: T.meta(self), synthesized: true });
    }
    if (d.kind === 'class' && !own.length && !d.stdlib) {
      const stored = this.storedProperties(d);
      const sup = w.superclass(d);
      if (stored.every((m) => m.syntax.init || this.isOptionalVar(m)) && (!sup || true)) {
        cands.push({ decl: this.synthInit(d, []), map: w.argMap(self), base: T.meta(self), synthesized: true });
      }
    }
    if (d.kind === 'enum' && d.rawType && !d.stdlib) {
      cands.push({ decl: this.synthInit(d, [{ label: 'rawValue', name: 'rawValue', type: d.rawType }], '?'), map: w.argMap(self), base: T.meta(self), synthesized: true });
    }
    if (!cands.length) {
      this.error(callee.loc, d.kind === 'enum' ? `'${d.name}' cannot be constructed because it has no accessible initializers` : `'${d.name}' cannot be constructed because it has no accessible initializers`);
      return null;
    }
    return { cands: this.visible(cands, callee.loc, d.name, d.name), name: d.name, what: 'initializer', isInit: true, typeDecl: d, self };
  },

  /** SE-0213: `T(literal)` is the literal written as a T, when T can be written with that literal. */
  literalInit(e, self) {
    const w = this.w;
    const a = e.args.length === 1 && !e.args[0].label && !e.trailingCount ? e.args[0].expr : null;
    if (!a || T.hasVars(self)) return false;
    let ok;
    switch (a.type) {
      case 'IntLit': ok = w.conforms(self, w.std.ExpressibleByIntegerLiteral); break;
      case 'FloatLit': ok = w.conforms(self, w.std.ExpressibleByFloatLiteral); break;
      case 'BoolLit': ok = w.conforms(self, w.std.ExpressibleByBooleanLiteral); break;
      case 'StringLit':
        ok = a.parts.every((p) => typeof p === 'string') && (w.conforms(self, w.std.ExpressibleByStringLiteral)
          || (graphemeCount(a.parts.join('')) === 1 && w.conforms(self, w.std.ExpressibleByExtendedGraphemeClusterLiteral)));
        break;
      default: ok = false;
    }
    if (!ok) return false;
    this.coerce(a, self, 'default');
    e.literalInit = true;
    return true;
  },

  memberwiseInits(d) {
    if (d._memberwise) return d._memberwise;
    const w = this.w;
    const stored = this.storedProperties(d).filter((m) => !(m.syntax.isLet && m.syntax.init));
    const params = stored.map((m) => ({ label: m.name, name: m.name, type: w.varType(m), hasDefault: !!m.syntax.init || (this.isOptionalVar(m)), syntaxDecl: m }));
    d._memberwise = [this.synthInit(d, params)];
    return d._memberwise;
  },

  synthInit(d, params, failable = null) {
    const w = this.w;
    const decl = new ValueDecl('init', 'init', { synthesized: true, failable, owner: d, generics: [] });
    decl.owner = d;
    const result = failable ? w.optional(w.selfTypeOf(d)) : w.selfTypeOf(d);
    decl._sig = { params: params.map((p) => ({ ...p, hasDefault: !!p.hasDefault })), result, throws: false };
    decl.syntax = { params: params.map((p) => ({ label: p.label, name: p.name })) };
    return decl;
  },

  /** Arguments of a call whose callee failed: checked alone so their own errors still show. */
  checkArgsAlone(e) {
    for (const a of e.args) {
      if (a.expr.type === 'Closure') continue;
      const t = this.expr(a.expr.type === 'InOut' ? a.expr.expr : a.expr, null);
      this.solver.defaultLiterals(t);
    }
  },

  /** Calling a value of function type: positional, labels must be absent. */
  callValue(e, ft, want) {
    const w = this.w;
    const f = T.resolve(T.zonk(ft));
    if (f.k === 'meta') {
      const inst = T.resolve(f.inst);
      const src = this.initCandidates(inst.k === 'nominal' ? inst.decl : null, inst, e.callee, want);
      return src ? this.resolveCall(e, src, want) : T.ERROR;
    }
    if (f.k !== 'func') {
      if (!T.isError(f)) this.error(e.callee.loc, M.notCallable(T.typeName(f)));
      this.checkArgsAlone(e);
      return T.ERROR;
    }
    const labeled = e.args.filter((a) => a.label);
    if (labeled.length && e.callee.type !== 'Member') this.error(labeled[0].labelLoc || labeled[0].loc, M.extraneousLabel(labeled.map((a) => a.label)));
    if (e.args.length !== f.params.length) {
      if (!f.params.length) this.error(e.args.length === 1 ? this.at(e.args[0].expr) : e.lparenLoc || e.loc, M.argsToNullary());
      else if (e.args.length > f.params.length) this.error(e.args[f.params.length].loc, M.extraArg(null));
      else this.error(e.rparenLoc || e.loc, `missing argument for parameter #${e.args.length + 1} in call`);
    }
    e.args.forEach((a, i) => { if (f.params[i]) this.argCoerce(a, { type: f.params[i].type, inout: f.params[i].inout }); });
    if (f.throws) this.callThrows(e);
    e.resolvedCall = { kind: 'value' };
    return f.result;
  },

  /**
   * One missing argument is reported at the closing paren; several at the argument list,
   * which swiftc starts at a lone unlabeled argument rather than at its paren.
   */
  missingArgLoc(e, count, fallback) {
    if (count === 1) return e.rparenLoc || fallback;
    if (e.args?.length === 1 && !e.args[0].label) return e.args[0].expr.loc;
    return e.lparenLoc || fallback;
  },

  // ── overload resolution ──────────────────────────────────────────────────

  resolveCall(e, src, want) {
    const cands = src.cands;
    const args = e.args;
    if (src.base && e.callee?.type === 'Member' && this.unmetRequirement(e, src, args, want)) return T.ERROR;
    // One candidate: apply it directly — its own diagnostics are Swift's.
    if (cands.length === 1) return this.applyCandidate(e, cands[0], args, want, src).type;
    const tries = cands.map((c) => {
      const r = this.speculate(() => this.applyCandidate(e, c, args, want, src));
      r.undo();
      return { cand: c, ...r.value, errors: r.errors };
    });
    if (globalThis.SWIFTLING_DEBUG) this.explain(src, tries, want);
    const viable = tries.filter((t) => t.ok && !t.errors.length);
    if (viable.length) {
      viable.sort((a, b) => a.cost - b.cost);
      const best = viable[0];
      // Concrete global overloads that fit equally well: swiftc cannot choose either (sin(0): Double, Float or CGFloat?).
      const tied = viable.filter((t) => Math.abs(t.cost - best.cost) < 1e-9);
      if (tied.length > 1 && src.what === 'global function' && tied.every((t) => !t.cand.decl.generics?.length && !t.cand.decl.owner)) {
        if (!this.ambiguousIn) this.error(this.at(e.callee), M.ambiguous(src.name));
        if (!this.quiet) this.ambiguousIn = true;
        this.checkArgsAlone(e);
        return T.ERROR;
      }
      this.checkAvailable(best.cand.decl, this.at(e.callee), src.name);
      return this.applyCandidate(e, best.cand, args, want, src).type;
    }
    // Candidates that fit everything but the context: pick one as if there were
    // none, and let the conversion to the context report — `let n: Int = Int(s)`.
    const contextOnly = this.bestIgnoringContext(e, tries, args, want, src, {});
    if (contextOnly) return contextOnly.type;
    // Nothing fits. An error inside an argument is the real problem when every
    // candidate hit it; otherwise the closest candidate speaks.
    const matched = tries.filter((t) => t.arity);
    // When no overload takes these arguments, the one needing the fewest added or removed speaks, if it is alone.
    if (!matched.length) {
      const least = Math.min(...tries.map((t) => t.fixes ?? Infinity));
      const closest = tries.filter((t) => t.fixes === least);
      if (closest.length === 1) return this.applyCandidate(e, closest[0].cand, args, want, src).type;
      // Tied overloads that would each ask for different arguments — reduce(_:_:) against
      // reduce(into:_:) — are not ambiguous to swiftc: the first declared corrects the call.
      const asks = new Set(closest.map((t) => t.errors.map((d) => d.message).join('\n')));
      if (asks.size === closest.length && closest.every((t) => t.errors.length)) return this.applyCandidate(e, closest[0].cand, args, want, src).type;
    }
    // Every overload wants other labels: swiftc corrects the call against the first one declared.
    if (tries.every((t) => t.errors.length && t.errors.every((d) => /argument labels? /.test(d.message)))) return this.applyCandidate(e, tries[0].cand, args, want, src).type;
    const conflict = matched.length === 1 ? this.genericConflict(matched[0].cand, args) : null;
    if (conflict) {
      this.checkArgsAlone(e);
      this.error(this.at(e.callee), M.conflictingGeneric(conflict.name, conflict.a, conflict.b));
      return T.ERROR;
    }
    // Overloads that take these arguments and all fail the same single way (a type's own `init(repeating:count:)`
    // and the protocol's) say it once: the first declared speaks.
    if (matched.length > 1 && matched.every((t) => t.errors.length === 1 && t.errors[0].message === matched[0].errors[0].message)) {
      return this.applyCandidate(e, matched[0].cand, args, want, src).type;
    }
    const pick = (matched.length === 1 ? matched[0] : null)
      || tries.find((t) => t.errors.length && t.errors.every((d) => d.inner))
      || (matched.length ? matched.sort((a, b) => a.errors.length - b.errors.length)[0] : null);
    if (pick && (matched.length === 1 || pick.errors.every((d) => d.inner))) return this.applyCandidate(e, pick.cand, args, want, src).type;
    this.checkArgsAlone(e);
    this.error(this.at(e), src.isInit ? `no exact matches in call to initializer ` : M.noOverloads(`${src.what} '${src.name}'`), this.candidateNotes(e, tries));
    return T.ERROR;
  },

  /**
   * swiftc's notes under "no exact matches": a student's own overload says which argument it wanted,
   * at its declaration; a library overload shows its type, at the call.
   */
  candidateNotes(e, tries) {
    const w = this.w;
    const notes = [];
    const seen = new Set();
    for (const t of tries) {
      const d = t.cand.decl;
      if (!d.stdlib && !d.owner?.stdlib) {
        const params = w.sig(d).params;
        const i = e.args.findIndex((a, k) => params[k] && a.expr.ty && !T.isError(a.expr.ty) && !this.fitsQuietly(a.expr.ty, params[k].type));
        if (i >= 0 && d.syntax?.nameLoc) notes.push(this.note(d.syntax.nameLoc, M.noteCandidateExpects(T.typeName(params[i].type), i + 1, T.typeName(T.zonk(e.args[i].expr.ty)))));
        continue;
      }
      const inst = this.instantiateFuncType(d, t.cand.map, t.cand.base, { keepGenerics: true });
      const text = M.noteFoundCandidate(T.typeName(inst));
      if (!seen.has(text)) { seen.add(text); notes.push(this.note(this.at(e), text)); }
    }
    return notes;
  },

  /** `max("a", 1)`: one generic parameter taking two arguments whose own types disagree. */
  genericConflict(c, args) {
    const w = this.w;
    const params = w.sig(c.decl).params;
    for (const g of c.decl.generics || []) {
      const at = params.map((p, i) => (T.resolve(p.type).k === 'param' && T.resolve(p.type).decl === g ? i : -1)).filter((i) => i >= 0 && args[i]);
      const types = at.map((i) => { const t = T.zonk(args[i].expr.ty || T.ERROR); this.solver.defaultLiterals(t); return T.zonk(t); });
      if (types.length < 2 || types.some((t) => T.isError(t) || T.hasVars(t))) continue;
      const other = types.find((t) => !T.same(t, types[0]));
      if (other && types.every((t) => g.protocols.every((p) => w.conforms(t, p)))) return { name: g.name, a: T.typeName(types[0]), b: T.typeName(other) };
    }
    return null;
  },

  /** Whether a value of type `from` converts to `to`, leaving no trace. */
  fitsQuietly(from, to) {
    const m = this.solver.mark();
    const ok = this.solver.convert(from, to) >= 0;
    this.solver.undo(m);
    return ok;
  },

  constraintSpecificity(ext) {
    if (!ext?.syntax?.where?.length) return 0;
    if (ext._specificity !== undefined) return ext._specificity;
    const w = this.w;
    let n = 0;
    for (const r of ext.syntax.where) {
      if (r.kind === 'same') { n += 12; continue; }
      const t = T.resolve(w.resolveType(r.right, w.typeScope(ext.target, ext), { quiet: true }));
      if (t?.k === 'exist') for (const p of t.protocols) n += w.inheritedProtocols(p).length;
    }
    ext._specificity = 0.004 * n;
    return ext._specificity;
  },

  /** Development aid: why each overload did or did not fit. Set globalThis.SWIFTLING_DEBUG to a function (console.log) to see it. */
  explain(src, tries, want) {
    const out = globalThis.SWIFTLING_DEBUG;
    if (typeof out !== 'function') return;
    out(`[overloads] ${src.what} '${src.name}' want=${want ? T.typeName(T.zonk(want)) : '-'}`);
    for (const t of tries) {
      const d = t.cand.decl;
      const sig = d._sig ? `(${(d._sig.params || []).map((p) => `${p.label ?? '_'}: ${T.typeName(p.type)}`).join(', ')})` : '';
      out(`  ${t.ok && !t.errors.length ? 'FITS ' : 'fails'} cost=${Number.isFinite(t.cost) ? t.cost.toFixed(2) : '-'} ${d.kind} ${sig}${t.errors.length ? `  ← ${t.errors.map((x) => x.message).join(' | ')}` : ''}`);
    }
  },

  bestIgnoringContext(e, tries, args, want, src, opts) {
    // A candidate the context pushed into a bad binding may still fit without it, as swiftc finds.
    const failed = tries.filter((t) => t.errors.length || !t.ok);
    if (!failed.length) return null;
    const again = failed.map((t) => {
      const r = this.speculate(() => this.applyCandidate(e, t.cand, args, want, src, { ...opts, noWant: true }));
      r.undo();
      return { cand: t.cand, ...r.value, errors: r.errors };
    }).filter((t) => t.ok && !t.errors.length).sort((a, b) => a.cost - b.cost);
    if (!again.length) return null;
    return this.applyCandidate(e, again[0].cand, args, want, src, { ...opts, noWant: true });
  },

  /** Instantiates a candidate: fresh variables for every generic parameter it (and its owner) has. */
  instantiate(c) {
    const w = this.w;
    const d = c.decl;
    const map = new Map(c.map);
    const fresh = [];
    const self = c.base ? (T.resolve(c.base).k === 'meta' ? T.resolve(c.base).inst : c.base) : null;
    if (d.owner && !d.owner.isProtocol) {
      for (const g of w.ownGenerics(d.owner)) {
        if (!map.has(g)) { const v = T.typeVar({ generic: g }); map.set(g, v); fresh.push([g, v]); }
      }
      // A where-clause extension (`Optional: Equatable where Wrapped: Equatable`) has its own copies of them.
      if (c.ext) {
        for (const g of w.extGenerics(c.ext)) {
          if (g.origin && !map.has(g) && map.has(g.origin)) { map.set(g, map.get(g.origin)); fresh.push([g, map.get(g.origin)]); }
        }
      }
    }
    if (d.owner?.isProtocol && !map.has(d.owner.selfParam)) {
      const v = T.typeVar({ generic: d.owner.selfParam });
      map.set(d.owner.selfParam, v); fresh.push([d.owner.selfParam, v]);
    }
    for (const g of d.generics) { const v = T.typeVar({ generic: g }); map.set(g, v); fresh.push([g, v]); }
    const sig = d.kind === 'case' ? w.sig(d) : w.sig(d);
    const selfT = d.owner?.isProtocol ? map.get(d.owner.selfParam) : self;
    const sub = (t) => w.normalize(T.subst(t, map, selfT));
    const params = (sig.params || []).map((p) => ({ ...p, type: sub(p.type) }));
    const result = sub(sig.result);
    // `where` clauses and generic parameter constraints, to check once arguments bind the variables.
    const reqs = [];
    // The type's own parameters, already open in the base (`Holder(v: x)`), carry their constraints too.
    if (d.owner && !d.owner.isProtocol) {
      for (const g of w.ownGenerics(d.owner)) {
        const v = map.get(g);
        if (v && !fresh.some(([x]) => x === g) && T.resolve(v).k === 'var') for (const p of g.protocols) reqs.push({ kind: 'conforms', left: v, protocol: p, generic: g });
      }
    }
    for (const [g, v] of fresh) {
      for (const p of g.protocols) reqs.push({ kind: 'conforms', left: v, protocol: p, generic: g });
      if (g.superclass) reqs.push({ kind: 'superclass', left: v, right: sub(g.superclass), generic: g });
      // `where S.Element == Element` lives on S; tie the argument's own element type to it.
      for (const c of g.assocSame || []) reqs.push({ kind: 'same', left: T.assoc(v, c.name), right: sub(c.type) });
    }
    const whereSyntax = d.syntax?.where || [];
    if (whereSyntax.length) {
      const scope = w.memberScope(d);
      for (const r of whereSyntax) {
        const l = sub(w.resolveType(r.left, scope, { quiet: true }));
        const rt = sub(w.resolveType(r.right, scope, { quiet: true }));
        if (r.kind === 'same') reqs.push({ kind: 'same', left: l, right: rt });
        else if (T.resolve(rt).k === 'exist') for (const p of T.resolve(rt).protocols) reqs.push({ kind: 'conforms', left: l, protocol: p });
      }
    }
    // Owner constraints for a generic type's initializer (Set<Element: Hashable>).
    return { params, result, fresh, reqs, throws: !!sig.throws, rethrows: !!sig.rethrows, thrown: sig.thrown ? sub(sig.thrown) : null, selfT, map };
  },

  /**
   * Tries (or commits) one candidate: matches arguments to parameters, checks
   * each against its parameter type, then the generic requirements. Returns
   * {type, ok, arity, cost}.
   */
  applyCandidate(e, c, args, want, src, opts = {}) {
    const w = this.w;
    const inst = this.instantiate(c);
    const isOperator = opts.operator;
    const match = this.matchArgs(inst.params, args, { ignoreLabels: isOperator, subscript: opts.subscript });
    if (!match.ok) {
      if (!isOperator) this.reportArgMismatch(e, match, inst.params, args, c);
      else for (const a of args) this.expr(a.expr, null);
      return { type: T.ERROR, ok: false, arity: false, cost: Infinity, fixes: match.missing.length + match.extra.length };
    }
    // Context first: `let xs: [Double] = Array(repeating: 0, count: 3)` makes the 0 a Double.
    const wantT = want && !opts.noWant ? T.resolve(want) : null;
    const concreteWant = wantT && wantT.k !== 'var' && wantT.k !== 'exist' && !T.isError(wantT);
    if (concreteWant && T.hasVars(inst.result)) {
      const m = this.solver.mark();
      if (!this.solver.unify(inst.result, wantT)) {
        this.solver.undo(m);
        const inner = w.unwrap(wantT);
        if (inner) { const m2 = this.solver.mark(); if (!this.solver.unify(inst.result, inner)) this.solver.undo(m2); }
      }
    }
    const litStart = (this.literalLog ||= []).length;
    let cost = inst.fresh.length ? COST.genericDecl : 0;
    if (c.decl.requirement || (c.decl.owner?.isProtocol)) cost += COST.genericDecl;
    let ok = true;
    let throwingArg = false;
    // Non-closure arguments first, so a closure sees the types they fixed.
    const order = [];
    match.assign.forEach((argIdxs, pi) => argIdxs.forEach((ai) => order.push({ pi, ai })));
    order.sort((x, y) => (args[x.ai].expr.type === 'Closure') - (args[y.ai].expr.type === 'Closure'));
    // `x != y?` with both sides one type: the optional side decides it, and x is promoted.
    if (isOperator && order.length === 2 && T.resolve(inst.params[0].type) === T.resolve(inst.params[1].type)) {
      const t = this.standaloneType(args[order[1].ai].expr);
      if (t && w.isOptional(t)) order.reverse();
    }
    // `String(xs.map { … })`: a requirement `S.Element == Character` reaches the argument as the
    // hint `[Character]`, so the closure's literals are typed as Characters, as swiftc infers.
    const hints = inst.params.map((p) => {
      const v = T.resolve(p.type);
      if (v?.k !== 'var') return null;
      const req = inst.reqs.find((r) => r.kind === 'same' && T.resolve(r.left)?.k === 'assoc' && T.resolve(r.left).name === 'Element'
        && T.resolve(T.resolve(r.left).base) === v && isConcrete(r.right));
      return req ? w.array(req.right) : null;
    });
    for (const { pi, ai } of order) {
      const p = inst.params[pi];
      const a = args[ai];
      const r = this.argCoerce(a, p, { operator: isOperator, calleeName: src.name, opLoc: e.opLoc, hint: hints[pi] });
      if (r < 0) ok = false; else cost += r;
      if (a.expr.type === 'Closure' && a.expr.throwsFound) throwingArg = true;
      if (a.expr.ty && T.resolve(a.expr.ty).k === 'func' && T.resolve(a.expr.ty).throws && a.expr.type !== 'Closure') throwingArg = true;
    }
    match.assign.forEach((argIdxs, pi) => { if (!argIdxs.length && inst.params[pi].hasDefault) cost += COST.defaultArg; });
    // Generic requirements, now that the arguments have bound the variables.
    for (const r of inst.reqs) {
      if (r.kind === 'same') {
        // `S.Element == Element` with S still a literal: the literal takes its default type first.
        const l = w.normalize(this.settleDependent(r.left)), rt = w.normalize(this.settleDependent(r.right));
        if (!this.solver.unify(l, rt)) {
          ok = false;
          this.error(e.loc, `${src.what} '${src.name}' requires the types '${T.typeName(T.zonk(l))}' and '${T.typeName(T.zonk(rt))}' be equivalent`);
        }
        continue;
      }
      // Literals settle to their default types before a requirement is judged: 1...5
      // is a Sequence because its Int bound strides by an Int; 1.0...5.0 is not.
      if (r.kind === 'conforms' && T.resolve(r.left).k !== 'var') this.solver.defaultLiterals(r.left);
      // An integer literal where only a floating type fits takes Double: `sqrt(2)` is sqrt(2.0).
      if (r.kind === 'conforms') {
        const lv = T.resolve(r.left);
        if (lv.k === 'var' && !lv.ref && lv.literal && lv.fallback && !w.conforms(lv.fallback, r.protocol)) {
          const dbl = T.nominal(w.std.Double, []);
          // Otherwise the literal takes its default type and the requirement is judged on that: `need("a")`.
          this.solver.bind(lv, lv.literal === 'int' && w.conforms(dbl, r.protocol) ? dbl : lv.fallback);
        }
      }
      // `C.Item` names a type only once C is bound: reduce it before judging the requirement.
      const t = T.resolve(r.kind === 'conforms' ? w.normalize(this.settleDependent(r.left)) : r.left);
      // A `nil` bound to a parameter no optional can satisfy (`Other: BinaryInteger`) leaves it unresolvable.
      if (t.k === 'var' && !t.ref && r.kind === 'conforms' && t.conformsTo?.includes(w.std.ExpressibleByNilLiteral) && !OPTIONAL_PROTOCOLS.has(r.protocol.name)) {
        ok = false;
        this.error(e.loc, M.genericNotInferred(r.generic?.name ?? '_'));
        continue;
      }
      if (t.k === 'var' && !t.ref) continue;
      if (r.kind === 'conforms' && !w.conforms(t, r.protocol)) {
        ok = false;
        const d = { inner: false, requirement: true };
        const typeOwned = r.generic?.owner instanceof TypeDecl && r.generic.owner !== c.decl;
        const what = isOperator ? null : typeOwned ? `generic ${r.generic.owner.kind}` : this.calleeWhat(c, src);
        const shown = T.zonk(t);
        this.solver.defaultLiterals(shown);
        const msg = isOperator
          ? M.opRequiresConform(src.name, c.decl.owner?.isProtocol ? c.decl.owner.name : T.typeName(T.zonk(inst.selfT || t)), T.typeName(T.zonk(shown)), r.protocol.name)
          : M.requiresConform(what, typeOwned ? r.generic.owner.name : this.shortName(c, src), T.typeName(T.zonk(shown)), r.protocol.name);
        const g = r.generic, owner = g?.owner;
        const where = !isOperator && g && owner?.syntax?.nameLoc && !owner.stdlib && !owner.owner?.stdlib
          ? [this.note(owner.syntax.nameLoc, M.noteWhereGeneric(g.name, T.typeName(T.zonk(shown))))] : [];
        // An enum with payloads gets no synthesized `==`, and swiftc says why.
        const st = T.resolve(T.zonk(shown));
        if (isOperator && src.name === '==' && r.protocol === w.std.Equatable && st.k === 'nominal' && st.decl.kind === 'enum' && !st.decl.stdlib
          && st.decl.cases.some((k) => k.syntax?.params)) where.push(this.note(e.opLoc || e.loc, M.noteNoSynthesizedEq()));
        const diag = this.error(isOperator ? e.opLoc || e.loc : e.callee?.loc || e.loc, msg, where);
        if (diag) Object.assign(diag, d);
      }
      if (r.kind === 'superclass' && !w.isSubclass(t, r.right)) ok = false;
    }
    if (this.quiet && concreteWant && ok) {
      const m = this.solver.mark();
      const r = this.solver.convert(src.isInit && c.decl.failable ? w.optional(inst.result) : inst.result, wantT);
      if (r < 0) { this.solver.undo(m); ok = false; const d = this.error(e.loc, 'result does not match the contextual type'); if (d) d.resultOnly = true; }
      else cost += r;
    }
    // A member of a more refined protocol beats a less refined one (RangeReplaceableCollection.filter over Sequence.filter).
    if (c.decl.owner?.isProtocol) cost += 0.02 / (1 + w.inheritedProtocols(c.decl.owner).length);
    // A more constrained extension is more specialized: `where Element: StringProtocol` beats `where Element: Sequence`.
    cost -= this.constraintSpecificity(c.decl.ext);
    for (let i = litStart; i < this.literalLog.length; i++) {
      const v = this.literalLog[i];
      const b = T.resolve(v);
      if (b.k !== 'var' && v.fallback && !(b.k === 'nominal' && b.decl === T.resolve(v.fallback).decl)) cost += COST.literalNonDefault;
    }
    if (!this.quiet) {
      // Committed: record what the runner needs and apply effects.
      e.resolvedCall = { decl: c.decl, map: inst.map, base: c.base, synthesized: !!c.synthesized, match, params: inst.params, implicitSelf: !!c.implicitSelf };
      for (const [, v] of inst.fresh) this.solver.defaultLiterals(v);
      if (c.decl.mutating && src.baseExpr) this.checkMutable(src.baseExpr, 'mutatingMethod', e.callee?.nameLoc);
      if (c.decl.mutating && c.implicitSelf) {
        const why = this.selfImmutable();
        if (why) this.error(e.callee?.loc || e.loc, `${M.mutate.method}: ${why.text}`, why.notes);
      }
      if (inst.thrown ? this.throwsTyped(inst.thrown) : inst.throws || (inst.rethrows && throwingArg)) this.callThrows(e);
      this.checkInitRules(e, c, src);
    }
    let type = inst.result;
    if (src.isInit && c.decl.failable) type = w.isOptional(type) ? type : w.optional(type);
    return { type, ok, arity: true, cost };
  },

  calleeWhat(c, src) {
    const d = c.decl;
    if (d.kind === 'init') return 'initializer';
    if (d.kind === 'case') return 'enum case';
    if (!d.owner) return 'global function';
    return d.static ? 'static method' : 'instance method';
    void src;
  },

  /** swiftc's "'f(a:b:)' declared here", for a declaration in the student's own file. */
  declaredHere(d) {
    if (!d || d.stdlib || d.owner?.stdlib) return [];
    const loc = d.synthesized ? d.owner?.syntax?.nameLoc : d.kind === 'init' || d.kind === 'subscript' ? d.syntax?.loc : d.syntax?.nameLoc;
    return loc ? [this.note(loc, M.noteDeclaredHere(prettyName(d)))] : [];
  },

  shortName(c, src) {
    const d = c.decl;
    if (d.kind === 'init') return `init(${(d.syntax?.params || []).map((p) => `${p.label ?? '_'}:`).join('')})`;
    return d.name || src.name;
  },

  checkInitRules(e, c, src) {
    void e; void c; void src;
  },

  /** A typed throw throws unless its error type came out as Never (or was never learned). */
  throwsTyped(thrown) {
    const t = T.resolve(T.zonk(thrown));
    return !(t.k === 'var' || (t.k === 'nominal' && t.decl === this.w.std.Never));
  },

  /** Records a throwing call: it needs `try`, and something must handle what it throws. */
  callThrows(e) {
    const loc = e.callee?.loc || e.loc;
    if (!this.tryCover) {
      const handled = this.handledHere > 0 || this.canHandleThrow();
      if (handled) this.error(loc, M.tryMissing(), M.noteTry.map((text) => this.note(loc, text)));
      else this.error(loc, M.tryMissingUnhandled());
      this.noteThrowQuiet();
      return;
    }
    if (this.handledHere > 0) return;
    this.noteThrow(this.tryLoc || loc);
  },

  canHandleThrow() {
    for (let i = this.controls.length - 1; i >= 0; i--) if (this.controls[i].kind === 'do' && this.controls[i].exhaustive) return true;
    const fn = this.fn;
    return fn.kind === 'closure' ? fn.mayThrow : fn.throws || fn.kind === 'top';
  },

  noteThrowQuiet() {
    if (this.fn.kind === 'closure' && this.fn.mayThrow) this.fn.throwsFound = true;
    for (let i = this.controls.length - 1; i >= 0; i--) if (this.controls[i].kind === 'do') { this.controls[i].throws = true; break; }
  },

  /** Checks one argument against its parameter; returns the conversion cost or -1. */
  argCoerce(a, p, opts = {}) {
    const w = this.w;
    let pt = this.settleDependent(p.type);
    let e = a.expr;
    if (p.inout) {
      if (e.type !== 'InOut' && !opts.operator) {
        const t = this.expr(e, pt);
        this.error(e.loc, `passing value of type '${T.typeName(T.zonk(t))}' to an inout parameter requires explicit '&'`);
        return -1;
      }
      const target = e.type === 'InOut' ? e.expr : e;
      const t = this.expr(target, pt);
      if (e.type === 'InOut') e.ty = t;
      const m = this.solver.mark();
      if (!this.solver.unify(t, pt)) {
        this.solver.undo(m);
        this.reportConversion(target, t, pt, 'arg');
        return -1;
      }
      this.checkMutable(target, opts.operator ? 'mutatingOp' : 'inout', opts.operator ? opts.opLoc : e.loc);
      return 0;
    }
    if (e.type === 'InOut') {
      this.error(e.loc, `'&' used with non-inout argument of type '${T.typeName(T.zonk(pt))}'`);
      return -1;
    }
    if (p.autoclosure) {
      const r = T.resolve(pt);
      if (r.k === 'func') pt = r.result;
    }
    if (p.variadic && a.variadicElement === false) pt = w.array(pt);
    if (e.type === 'NilLit') {
      const r = this.nilTo(e, pt, 'arg');
      return T.isError(r) ? -1 : 0;
    }
    const before = this.quiet ? this.spec.length : this.diags.length;
    const t = this.expr(e, opts.hint && !['Ident', 'Member'].includes(e.type) ? opts.hint : pt);
    const after = this.quiet ? this.spec.length : this.diags.length;
    if (after > before) {
      // The argument itself is wrong (an unknown name inside it, …): that is the error.
      const list = this.quiet ? this.spec : this.diags;
      for (let i = before; i < after; i++) list[i].inner = true;
      return -1;
    }
    const m = this.solver.mark();
    const cost = this.solver.convert(t, pt);
    if (cost >= 0) { e.convertTo = pt; return cost; }
    this.solver.undo(m);
    if (opts.operator) return -1;
    this.reportConversion(e, t, pt, 'arg');
    return -1;
  },

  /**
   * `by: T.Stride` or `(S.Element) -> Key`: once earlier arguments have bound T
   * or S, reduce the member type to what it names. A variable still holding only
   * a literal takes its default first (0 in `stride(from: 0, …)` is an Int).
   */
  settleDependent(t) {
    const w = this.w;
    const walk = (x) => {
      x = T.resolve(x);
      if (!x) return;
      if (x.k === 'assoc') {
        const b = T.resolve(x.base);
        if (b?.k === 'var' && !b.ref && b.literal) this.solver.bind(b, b.fallback);
        walk(x.base);
      } else if (x.k === 'nominal') x.args.forEach(walk);
      else if (x.k === 'tuple') x.elems.forEach((e) => walk(e.type));
      else if (x.k === 'func') { x.params.forEach((p) => walk(p.type)); walk(x.result); }
    };
    walk(t);
    return w.normalize(T.zonk(t));
  },

  // ── argument labels (Swift's matchCallArguments, simplified) ─────────────

  matchArgs(params, args, { ignoreLabels = false } = {}) {
    const assign = params.map(() => []);
    let ai = 0;
    const firstTrailing = args.findIndex((a) => a.trailing);
    const trailingStart = firstTrailing;
    void trailingStart;
    const isFn = (p) => { const t = T.resolve(p.type); return t && (t.k === 'func' || (t.k === 'var')); };
    for (let pi = 0; pi < params.length; pi++) {
      const p = params[pi];
      if (ai >= args.length) break;
      const a = args[ai];
      const labelOk = ignoreLabels || (a.label || null) === (p.label || null) || (a.trailing && !a.label);
      if (p.variadic) {
        if (!labelOk) { if (p.hasDefault || true) continue; }
        assign[pi].push(ai++);
        while (ai < args.length && !args[ai].label && !(args[ai].trailing && pi + 1 < params.length)) assign[pi].push(ai++);
        continue;
      }
      if (labelOk && !(a.trailing && !isFn(p) && p.hasDefault)) { assign[pi].push(ai++); continue; }
      if (p.hasDefault) continue;
      // A trailing closure skips non-function parameters that have defaults.
      break;
    }
    const missing = params.map((p, i) => (!assign[i].length && !p.hasDefault && !p.variadic ? i : -1)).filter((i) => i >= 0);
    const extra = args.map((_, i) => i).filter((i) => !assign.some((x) => x.includes(i)));
    return { ok: !missing.length && !extra.length, assign, missing, extra };
  },

  /** Swift's diagnostic for arguments that do not line up with the parameters. */
  reportArgMismatch(e, match, params, args, c) {
    const loc = e.loc;
    const labelsAt = e.lparenLoc || loc;  // swiftc reports a relabelling at the argument list
    const argLabels = args.filter((a) => !a.trailing).map((a) => a.label || null);
    const paramLabels = params.map((p) => p.label || null);
    const required = params.filter((p) => !p.hasDefault && !p.variadic);
    for (const a of args) if (a.expr.type !== 'Closure') { const t = this.expr(a.expr.type === 'InOut' ? a.expr.expr : a.expr, null); this.solver.defaultLiterals(t); }
    // Same count, labels differ.
    if (argLabels.length === params.length && argLabels.some((l, i) => l !== paramLabels[i])) {
      const wrong = argLabels.map((l, i) => l !== paramLabels[i]);
      if (argLabels.every((l, i) => !wrong[i] || l === null)) {
        this.error(args.length === 1 ? args[0].expr.loc : labelsAt, M.missingLabel(paramLabels.filter((_, i) => wrong[i])));
        // swiftc goes on to check each argument against its parameter as if labelled.
        args.forEach((a, i) => { if (params[i] && a.expr.ty && !T.isError(a.expr.ty)) this.convertOrReport(a.expr, a.expr.ty, params[i].type, 'arg'); });
        return;
      }
      if (paramLabels.every((l, i) => !wrong[i] || l === null)) {
        const bad = args.filter((a, i) => wrong[i]);
        this.error(labelsAt, M.extraneousLabel(bad.map((a) => a.label)));
        return;
      }
      this.error(labelsAt, M.wrongLabels(argLabels, paramLabels, wrong.filter(Boolean).length === 1));
      return;
    }
    if (!params.length && args.length) {
      this.error(args.length === 1 ? this.at(args[0].expr) : e.lparenLoc || loc, M.argsToNullary());
      return;
    }
    if (match.extra.length && !match.missing.length) {
      const first = args[match.extra[0]];
      if (match.extra.length === 1) this.error(first.loc, M.extraArg(first.label));
      else this.error(first.loc, M.extraArgs(match.extra.map((i) => i + 1)));
      return;
    }
    if (match.missing.length && !match.extra.length) {
      // A missing closure leaves its typed-throws error unlearnable; swiftc says so too.
      for (const i of match.missing) {
        const pt = T.resolve(params[i].type);
        const thrown = pt?.k === 'func' && pt.thrown ? T.resolve(pt.thrown) : null;
        if (thrown?.k === 'var' && thrown.generic) this.error(this.at(e.callee), M.genericNotInferred(thrown.generic.name));
      }
      const names = match.missing.map((i) => params[i].label || `#${i + 1}`);
      this.error(this.missingArgLoc(e, names.length, loc), M.missingArg(names), this.declaredHere(c?.decl));
      return;
    }
    if (argLabels.length < required.length) {
      const names = match.missing.map((i) => params[i].label || `#${i + 1}`);
      this.error(this.missingArgLoc(e, names.length, loc), M.missingArg(names), this.declaredHere(c?.decl));
      return;
    }
    this.error(loc, M.extraArg(null));
    void c;
  },

  // ── operators ────────────────────────────────────────────────────────────

  binaryExpr(e, want) {
    const op = e.op;
    if (op === '...' || op === '..<') return this.operatorCall(op, [e.lhs, e.rhs], e, want, { infix: true });
    return this.operatorCall(op, [e.lhs, e.rhs], e, want, { infix: true });
  },

  unaryExpr(e, want) {
    return this.operatorCall(e.op, [e.operand], e, want, { prefix: !e.postfix, postfix: e.postfix });
  },

  rangeExpr(e, want) {
    if (e.lower && e.upper) return this.operatorCall(e.op, [e.lower, e.upper], e, want, { infix: true });
    if (e.upper) return this.operatorCall(e.op, [e.upper], e, want, { prefix: true });
    if (e.lower) return this.operatorCall(e.op, [e.lower], e, want, { postfix: true });
    return T.ERROR;
  },

  operatorCandidates(op, arity, opts) {
    const w = this.w;
    return w.operatorCandidates(op).filter((c) => {
      const ps = c.decl.syntax.params || [];
      if (ps.length !== arity) return false;
      if (arity === 1) {
        const fix = c.decl.syntax.fixity || 'prefix';
        return opts.postfix ? fix === 'postfix' : fix === 'prefix';
      }
      return true;
    }).map((c) => ({ ...c, base: null }));
  },

  /** Resolves `op` applied to operand expressions as a call to the best operator function. */
  operatorCall(op, operands, e, want, opts) {
    const w = this.w;
    // An operand the parser could not read has been reported already.
    if (operands.some((x) => !x)) { for (const x of operands) if (x) this.expr(x, null); return T.ERROR; }
    const args = operands.map((x) => ({ label: null, expr: x, loc: x.loc }));
    let cands = this.operatorCandidates(op, operands.length, opts);
    if (!cands.length) {
      for (const x of operands) this.expr(x, null);
      this.error(e.opLoc || e.loc, opts.infix ? `cannot find operator '${op}' in scope` : `cannot find operator '${op}' in scope`);
      return T.ERROR;
    }
    // Narrow by operand types that do not depend on context (a variable's type, not a literal).
    const known = operands.map((x) => this.standaloneType(x));
    cands = cands.filter((c) => this.operatorPlausible(c, known));
    const src = { cands, name: op, what: 'operator function', operator: true };
    // Operands that exactly fit one concrete overload take it without trying the rest, as swiftc
    // favours it; trying all ~30 at every level of `(a + b % 26 + 26) % 26` is exponential.
    const favored = opts.assignment ? null : this.favoredOperator(cands, operands, known, want);
    if (favored) {
      const t = this.applyCandidate(e, favored, args, want, src, { operator: true }).type;
      e.operatorDecl = favored.decl;
      return t;
    }
    const tries = cands.map((c) => {
      const r = this.speculate(() => this.applyCandidate(e, c, args, want, src, { operator: true }));
      r.undo();
      return { cand: c, ...r.value, errors: r.errors };
    });
    if (globalThis.SWIFTLING_DEBUG) this.explain(src, tries, want);
    const viable = tries.filter((t) => t.ok && !t.errors.length);
    if (viable.length) {
      viable.sort((a, b) => a.cost - b.cost);
      this.checkAvailable(viable[0].cand.decl, e.opLoc || e.loc, op);
      const t = this.applyCandidate(e, viable[0].cand, args, want, src, { operator: true }).type;
      e.operatorDecl = viable[0].cand.decl;
      if (opts.assignment) return T.VOID;
      return t;
    }
    const contextOnly = this.bestIgnoringContext(e, tries, args, want, src, { operator: true });
    if (contextOnly) { e.operatorDecl = contextOnly.decl; return opts.assignment ? T.VOID : contextOnly.type; }
    // An operand that is itself wrong is the error.
    const inner = tries.find((t) => t.errors.some((d) => d.inner));
    if (inner && tries.every((t) => t.errors.some((d) => d.inner))) {
      return this.applyCandidate(e, inner.cand, args, want, src, { operator: true }).type;
    }
    // `&&`, `||` and `!` take Bools, and swiftc judges each operand against Bool on its own.
    if ((op === '&&' || op === '||' || (op === '!' && operands.length === 1)) && cands.every((c) => c.decl.stdlib)) {
      for (const x of operands) this.mustBeBool(x, op === '!' ? 'not' : 'arg');
      return T.nominal(w.std.Bool, []);
    }
    // A generic operator whose only problem is a missing conformance (== on a plain struct).
    const req = this.requirementFailure(tries);
    const nils = operands.map(isNilLiteral);
    const types = operands.map((x, i) => (nils[i] ? null : (() => { const t = T.zonk(this.expr(x, null)); this.solver.defaultLiterals(t); return T.zonk(t); })()));
    if (types.some((t, i) => !nils[i] && T.isError(t))) return T.ERROR;
    if (nils.some(Boolean)) return this.nilOperandError(op, operands, types, nils, e, opts);
    // An optional operand that would work unwrapped.
    for (let i = 0; i < types.length; i++) {
      const inner2 = w.unwrap(types[i]);
      if (!inner2) continue;
      const trial = types.map((t, j) => (j === i ? inner2 : t));
      if (this.operatorAccepts(cands, trial, want)) {
        // An inout left side can only be force-unwrapped: `??` would make a value, not a place.
        const where = this.at(operands[i]);
        const notes = opts.assignment && i === 0 ? [] : [this.note(where, M.noteCoalesce())];
        this.error(where, M.mustUnwrap(T.typeName(types[i]), T.typeName(inner2)), [...notes, this.note(where, M.noteForce())]);
        return T.ERROR;
      }
    }
    // Every optional operand at once (`o < o`): each is named.
    if (!opts.assignment && types.filter((t) => w.unwrap(t)).length > 1 && this.operatorAccepts(cands, types.map((t) => w.unwrap(t) || t), want)) {
      types.forEach((t, i) => {
        if (w.unwrap(t)) this.error(this.at(operands[i]), M.mustUnwrap(T.typeName(t), T.typeName(w.unwrap(t))), [this.note(this.at(operands[i]), M.noteCoalesce()), this.note(this.at(operands[i]), M.noteForce())]);
      });
      return T.ERROR;
    }
    if (req && !(types.length === 2 && !T.same(types[0], types[1]))) {
      const t0 = T.resolve(types[0]);
      // `[P()] == [P()]`: the conformance exists on a condition, and swiftc names the condition.
      const cond = this.conditionalFailure(t0, tries);
      if (cond) { this.error(e.opLoc || e.loc, M.opRequiresConformBare(op, T.typeName(cond.left), cond.protocol.name)); return T.ERROR; }
      // Tuples, the library's generic types and global generic operators are named by their operands instead.
      if (types.length === 2 && (!req.cand.decl.owner || t0.k === 'tuple' || (t0.k === 'nominal' && t0.decl.stdlib && t0.args.length))) {
        this.error(e.opLoc || e.loc, M.binaryOp(op, T.typeName(types[0]), T.typeName(types[1])));
        return T.ERROR;
      }
      return this.applyCandidate(e, req.cand, args, want, src, { operator: true }).type;
    }
    if (opts.assignment && types.length === 2) {
      this.assignMismatch(op, operands, types, e);
      return T.VOID;
    }
    if (types.length === 2) {
      const blame = this.operatorBlame(op, operands, types);
      if (blame?.conflict) {
        this.error(e.opLoc || e.loc, M.conflictingGeneric(blame.conflict, T.typeName(types[0]), T.typeName(types[1])));
        return T.ERROR;
      }
      if (blame) {
        this.error(this.at(operands[blame.at]), M.convert.arg(T.typeName(types[blame.at]), T.typeName(blame.want)));
        return T.ERROR;
      }
      const fits = this.partialOverloads(op, types);
      const lists = [...new Set(fits.map((ps) => `(${ps.map((p) => T.typeName(p)).join(', ')})`))].sort();
      this.error(e.opLoc || e.loc, M.binaryOp(op, T.typeName(types[0]), T.typeName(types[1])),
        lists.length ? [this.note(e.opLoc || e.loc, M.notePartialOverloads(op, lists))] : []);
    } else this.error(e.opLoc || e.loc, M.unaryOp(op, T.typeName(types[0])));
    return T.ERROR;
  },

  /**
   * Ranks the overloads that failed the way swiftc does — fewest fixes, then fewest literals off
   * their default type — and names the operand to blame when every best overload agrees on it.
   */
  operatorBlame(op, operands, types) {
    const w = this.w;
    const lit = operands.map((x) => literalProtocol(w, x));
    const sols = [];
    const fits = (p, i) => (lit[i] ? w.conforms(p, lit[i]) : T.same(p, types[i]));
    // `generic` names a container overload's parameters: an operand that is only the element
    // (`[1] + 1` against Array's `+`) is a near miss; anything else costs swiftc twice as much.
    const judge = (ps, generic = false, group = null, container = false) => {
      const s = { fixes: 0, off: 0, at: -1, want: null, generic, group, param: null };
      ps.forEach((p, i) => {
        if (fits(p, i)) { if (lit[i] && !T.same(p, types[i])) s.off++; return; }
        const r = T.resolve(p);
        s.fixes += container && lit[i] !== w.std.ExpressibleByNilLiteral && !(r.k === 'nominal' && r.args.some((a) => fits(a, i))) ? 2 : 1;
        s.at = i; s.want = p;
      });
      sols.push(s);
    };
    for (const c of this.operatorCandidates(op, 2, {})) {
      const params = w.sig(c.decl).params;
      if (params.some((p) => p.inout)) continue;
      const owner = c.decl.owner;
      // `(Self, Self)` or `(T, T)`: the shared parameter is whichever operand's type satisfies it.
      const rs = params.map((p) => T.resolve(p.type));
      const shared = rs.every((r) => r.k === 'param' && r.decl === rs[0].decl) ? rs[0].decl : null;
      if (shared && (shared === owner?.selfParam || c.decl.generics?.includes(shared))) {
        const protos = shared === owner?.selfParam ? [owner] : shared.protocols;
        const group = shared === owner?.selfParam ? owner : c.decl;
        for (const t of new Set(types.filter((x) => !T.isError(x)))) if (protos.every((q) => w.conforms(t, q))) { judge([t, t], true, group); sols.at(-1).param = shared; }
        continue;
      }
      if (owner?.isProtocol) continue;
      // `Array.+ (Array<Element>, Array<Element>)`: Element comes from whichever operand is an Array.
      if (owner?.generics?.length && params.some((p) => !isConcrete(T.resolve(p.type)))) {
        const from = types.map((t) => T.resolve(t)).find((t) => t.k === 'nominal' && t.decl === owner && t.args.length === owner.generics.length);
        if (!from) continue;
        const ps = params.map((p) => T.resolve(T.subst(p.type, new Map(owner.generics.map((g, k) => [g, from.args[k]])))));
        if (ps.every(isConcrete)) judge(ps, false, null, true);
        continue;
      }
      // A generic parameter must be satisfiable by its operand; every other parameter is concrete.
      const ps = params.map((p, i) => {
        const r = T.resolve(p.type);
        if (isConcrete(r)) return r;
        if (r.k !== 'param' || !c.decl.generics?.includes(r.decl)) return null;
        return !T.isError(types[i]) && r.decl.protocols.every((q) => w.conforms(types[i], q)) ? types[i] : null;
      });
      if (ps.every(Boolean)) judge(ps);
    }
    if (!sols.length) return null;
    const least = Math.min(...sols.map((s) => s.fixes));
    const fewest = sols.filter((s) => s.fixes === least);
    const bestOff = Math.min(...fewest.map((s) => s.off));
    let best = fewest.filter((s) => s.off === bestOff);
    // A concrete overload is more specialised than a generic `(T, T)` it satisfies.
    if (best.some((s) => !s.generic)) best = best.filter((s) => !s.generic);
    if (least !== 1) return null;
    if (best.every((s) => s.at === best[0].at && T.same(s.want, best[0].want))) return best[0];
    // One generic declaration, its parameter pulled two ways by the operands.
    if (best.every((s) => s.generic && s.group === best[0].group)) return { conflict: best[0].param.name };
    return null;
  },

  /**
   * `people.sorted()` with elements that are not Comparable: the method exists only under an extension's
   * `where`, and swiftc names that requirement — unless a real overload fits, or differs only by a missing label.
   */
  unmetRequirement(e, src, args, want) {
    const w = this.w;
    const base = T.resolve(src.base);
    if (!base || base.k === 'meta') return false;
    const unmet = w.unmetMembers(base, src.name).filter((u) => u.decl.kind === 'func' && this.matchArgs(w.sig(u.decl).params, args).ok);
    if (!unmet.length) return false;
    for (const c of src.cands) {
      const params = w.sig(c.decl).params;
      const loose = this.matchArgs(params, args, { ignoreLabels: true });
      // Only a label the call left off is cheaper for swiftc than the requirement; a wrong one is not.
      if (loose.ok && !this.matchArgs(params, args).ok && loose.assign.every((ais, pi) => ais.every((ai) => !args[ai].label || args[ai].label === params[pi].label))) return false;
      const r = this.speculate(() => this.applyCandidate(e, c, args, want, src));
      r.undo();
      if (r.value.ok && !r.errors.length) return false;
    }
    const { decl, owner, why } = unmet[0];
    const what = `${decl.static ? 'static' : 'instance'} method`;
    this.checkArgsAlone(e);
    this.error(e.callee.nameLoc, why.protocol
      ? M.memberRequiresConform(what, prettyName(decl), owner.name, T.typeName(why.left), why.protocol.name)
      : M.memberRequiresSame(what, prettyName(decl), owner.name, T.typeName(why.left), T.typeName(why.right)));
    return true;
  },

  /** A declaration the library marks unavailable is an error to use, in the library's own words. */
  checkAvailable(d, loc, name) {
    const msg = d.syntax?.unavailable;
    if (msg != null) this.error(loc, `'${name}' is unavailable${msg ? `: ${msg}` : ''}`);
  },

  /**
   * `x + nil`, `nil < x`, `x += nil`: swiftc blames the nil with the type the best overload wanted there, or
   * names the generic parameter it could not infer when only generic overloads fit the other operand.
   * Shapes where its answer hangs on solver tie-breaks (an optional or tuple on the other side, `nil + nil`)
   * keep the plain "needs a type" message.
   */
  nilOperandError(op, operands, types, nils, e, opts) {
    const w = this.w;
    const fallback = () => { for (const x of operands.filter(isNilLiteral)) this.expr(x, null); return T.ERROR; };
    if (operands.length !== 2 || nils.every(Boolean)) return fallback();
    const at = nils[0] ? 0 : 1;
    const other = T.resolve(types[1 - at]);
    if (other.k !== 'nominal' || w.unwrap(other)) return fallback();
    if (opts.assignment) {
      if (at === 0) return fallback();
      this.assignMismatch(op, operands, types, e);
      return T.VOID;
    }
    const placeholder = types.map((t, i) => (nils[i] ? T.ERROR : t));
    const blame = this.operatorBlame(op, operands, placeholder);
    if (blame && !blame.conflict && blame.at === at) {
      this.error(this.at(operands[at]), M.nil.arg(unsugaredOuter(blame.want)));
      return T.ERROR;
    }
    const generic = this.genericLeft(op, placeholder, at);
    if (generic) { this.error(e.opLoc || e.loc, M.genericNotInferred(generic)); return T.ERROR; }
    return fallback();
  },

  /** The generic parameter a nil would have to fill, when every overload fitting the other operand leaves it open. */
  genericLeft(op, types, at) {
    const w = this.w;
    let name = null;
    for (const c of this.operatorCandidates(op, 2, {})) {
      const params = w.sig(c.decl).params;
      if (params.length !== 2 || params.some((p) => p.inout)) continue;
      const owner = c.decl.owner;
      const fitsOther = (() => {
        const r = T.resolve(params[1 - at].type);
        if (r.k === 'param') return r.decl === owner?.selfParam ? w.conforms(types[1 - at], owner) : r.decl.protocols.every((q) => w.conforms(types[1 - at], q));
        return T.same(r, types[1 - at]);
      })();
      if (!fitsOther) continue;
      const mine = T.resolve(params[at].type);
      if (mine.k !== 'param' || !c.decl.generics?.includes(mine.decl)) continue;
      name ??= mine.decl.name;
    }
    return name;
  },

  /**
   * `x op= y` that no overload takes. The left side is a place and cannot convert, so overloads for its
   * type decide what `y` should have been; with none, a literal `y` names what `x` should have been.
   */
  assignMismatch(op, operands, types, e) {
    const w = this.w;
    const at = e.opLoc || e.loc;
    const wants = new Set();
    for (const c of this.operatorCandidates(op, 2, {})) {
      const ps = w.sig(c.decl).params.map((p) => T.resolve(p.type));
      const owner = c.decl.owner;
      const selfish = (p) => p.k === 'param' && (p.decl === owner?.selfParam || c.decl.generics?.includes(p.decl));
      if (isConcrete(ps[0]) && T.same(ps[0], types[0]) && isConcrete(ps[1])) wants.add(T.typeName(ps[1]));
      else if (ps[0].k === 'nominal' && owner && !owner.isProtocol && ps[0].decl === owner && T.resolve(types[0]).decl === owner) {
        // `arr += x` on Array's own `+=`: Element comes from arr; swiftc prints the declaration's unsugared form.
        const lhs = T.resolve(types[0]), rhs = types[1] && T.resolve(types[1]);
        if (rhs?.k === 'nominal' && rhs.decl === owner) {
          const i = lhs.args.findIndex((a, k) => !T.same(a, rhs.args[k]));
          if (i >= 0) { this.error(this.at(operands[1]), M.conflictingGeneric(owner.allGenerics[i].name, T.typeName(lhs.args[i]), T.typeName(rhs.args[i]))); return; }
        }
        wants.add(`${owner.name}<${lhs.args.map((a) => T.typeName(a)).join(', ')}>`);
      }
      else if (selfish(ps[0]) && ps[1] === ps[0] && (ps[0].decl === owner?.selfParam ? w.conforms(types[0], owner) : ps[0].decl.protocols.every((q) => w.conforms(types[0], q)))) wants.add(T.typeName(types[0]));
    }
    if (wants.size === 1) { this.error(this.at(operands[1]), types[1] ? M.convert.arg(T.typeName(types[1]), [...wants][0]) : M.nil.arg([...wants][0])); return; }
    const lit = literalProtocol(w, operands[1]);
    if (!wants.size && lit && !w.conforms(types[0], lit) && this.partialOverloads(op, [types[1], types[1]], true).length) {
      this.error(this.at(operands[0]), M.convert.arg(T.typeName(types[0]), T.typeName(types[1])));
      return;
    }
    const lists = [...new Set(this.partialOverloads(op, types, true).map((ps) => `(inout ${ps.map((p) => T.typeName(p)).join(', ')})`))].sort();
    this.error(at, M.binaryOp(op, T.typeName(types[0]), T.typeName(types[1])), lists.length ? [this.note(at, M.notePartialOverloads(op, lists))] : []);
  },

  /** The unmet condition of a conditional conformance one of these failing overloads needed, if any. */
  conditionalFailure(t, tries) {
    const w = this.w;
    if (t?.k !== 'nominal') return null;
    for (const tr of tries) {
      const owner = tr.cand.decl.owner;
      if (!owner?.isProtocol || !tr.errors.length || !tr.errors.every((d) => d.requirement)) continue;
      for (const c of w.conformances(t.decl)) {
        if (!c.reqs.length || c.protocol !== owner) continue;
        const why = w.whereFailure(t, c.ext, c.reqs);
        if (why?.protocol) return why;
      }
    }
    // The type's own operator in a conditional extension (`extension Array: Equatable where Element: Equatable`).
    for (const tr of tries) {
      const ext = tr.cand.ext;
      if (!ext?.syntax?.where?.length || tr.cand.decl.owner !== t.decl || !tr.errors.every((d) => d.requirement)) continue;
      const why = w.whereFailure(t, ext, ext.syntax.where);
      if (why?.protocol) return why;
    }
    return null;
  },

  /**
   * Among overloads failing only on a conformance, the one swiftc reports: a protocol requirement first,
   * then the extension on the most refined protocol (BinaryInteger's `!=` before Equatable's).
   */
  requirementFailure(tries) {
    const only = tries.filter((t) => t.errors.length && t.errors.every((d) => d.requirement));
    const w = this.w;
    const rank = (t) => {
      const d = t.cand.decl, o = d.owner;
      if (!o?.isProtocol) return 0;
      if (d.requirement) return 1000;
      const ps = w.sig(d).params.map((p) => T.resolve(p.type));
      if (!ps.every((p) => p.k === 'param' && p.decl === o.selfParam)) return -1;
      return w.inheritedProtocols(o).length;
    };
    return only.sort((a, b) => rank(b) - rank(a))[0] || null;
  },

  /** The non-generic overloads of `op` with at least one parameter matching its operand's type. */
  partialOverloads(op, types, assignment = false) {
    const out = [];
    for (const c of this.operatorCandidates(op, 2, {})) {
      if (c.decl.generics?.length) continue;
      const params = this.w.sig(c.decl).params;
      const ps = params.map((p) => p.type);
      if (!!params[0]?.inout !== assignment || !ps.every(isConcrete) || !ps.some((p, i) => T.same(p, types[i]))) continue;
      out.push(ps);
    }
    return out;
  },

  operatorAccepts(cands, types, want) {
    for (const c of cands) {
      const r = this.speculate(() => {
        const inst = this.instantiate(c);
        let ok = true;
        inst.params.forEach((p, i) => { if (ok && this.solver.convert(types[i], p.type) < 0) ok = false; });
        for (const q of inst.reqs) if (ok && q.kind === 'conforms' && T.resolve(q.left).k !== 'var' && !this.w.conforms(q.left, q.protocol)) ok = false;
        return ok;
      });
      r.undo();
      if (r.value) return true;
    }
    void want;
    return false;
  },

  /** The type an operand has regardless of context, or null when context matters (literals, closures, `.x`). */
  standaloneType(x) {
    if (!x) return null;
    if (['IntLit', 'FloatLit', 'StringLit', 'BoolLit', 'NilLit', 'ArrayLit', 'DictLit', 'Closure', 'OperatorRef'].includes(x.type)) return null;
    if (x.type === 'Member' && !x.base) return null;
    if (x.type === 'Paren') return this.standaloneType(x.expr);
    if (['Ident', 'Member', 'TupleIndex', 'Subscript', 'ForceUnwrap', 'Call', 'Binary'].includes(x.type)) {
      const r = this.speculate(() => this.expr(x, null));
      r.undo();
      if (r.errors.length) return null;
      const t = T.zonk(r.value);
      return T.hasVars(t) ? null : t;
    }
    return null;
  },

  /**
   * The one non-generic overload whose parameters are exactly the operands' types (a literal counting
   * as its default type), unless a literal would have to take another type to meet the context.
   */
  favoredOperator(cands, operands, known, want) {
    const w = this.w;
    const lits = operands.map((x) => literalDefault(w, x));
    if (operands.some((x, i) => !known[i] && !lits[i])) return null;
    const fits = cands.filter((c) => {
      if (c.decl.generics?.length || c.decl.owner?.isProtocol) return false;
      const params = w.sig(c.decl).params;
      return params.length === operands.length && params.every((p, i) => !p.inout && isConcrete(p.type) && T.same(p.type, known[i] || lits[i]));
    });
    if (fits.length !== 1) return null;
    const wt = want ? T.resolve(want) : null;
    if (lits.some(Boolean) && wt && wt.k !== 'var' && !T.isError(wt) && !T.same(w.sig(fits[0].decl).result, wt)) return null;
    return fits[0];
  },

  /** Cheap filter: can this operator candidate take operands of the known types? */
  operatorPlausible(c, known) {
    if (known.every((k) => !k)) return true;
    const w = this.w;
    const d = c.decl;
    const sig = w.sig(d);
    const params = sig.params || [];
    for (let i = 0; i < known.length; i++) {
      const k = known[i];
      if (!k) continue;
      let pt = T.resolve(params[i]?.type);
      if (!pt) return false;
      // `a ?? b` passes b for an `@autoclosure () -> T`: what is compared is the closure's result.
      if (params[i].autoclosure && pt.k === 'func') pt = T.resolve(pt.result);
      if (pt.k === 'param' || pt.k === 'self' || pt.k === 'assoc') continue;
      if (pt.k === 'nominal' && pt.args.some((a) => T.resolve(a).k === 'param')) {
        if (T.resolve(k).k === 'nominal' && T.resolve(k).decl !== pt.decl && !(pt.decl === w.std.Optional)) return false;
        continue;
      }
      if (pt.k === 'exist' || pt.decl === w.std.Optional) continue;
      const m = this.solver.mark();
      const ok = this.solver.convert(k, pt) >= 0;
      this.solver.undo(m);
      if (!ok) return false;
    }
    return true;
  },

  /** An operator used as a function value: `sorted(by: >)`, `reduce(0, +)`. */
  operatorRef(e, want) {
    const wf = want ? T.resolve(want) : null;
    const arity = wf?.k === 'func' ? wf.params.length : 2;
    const cands = this.operatorCandidates(e.name, arity, { infix: arity === 2, prefix: arity === 1 });
    for (const c of cands) {
      const inst = this.instantiate(c);
      const ft = T.fn(inst.params.map((p) => ({ type: p.type, inout: p.inout })), inst.result);
      if (!wf) { e.operatorDecl = c.decl; return ft; }
      const m = this.solver.mark();
      if (this.solver.unify(ft, wf) && inst.reqs.every((r) => r.kind !== 'conforms' || T.resolve(r.left).k === 'var' || this.w.conforms(r.left, r.protocol))) {
        e.operatorDecl = c.decl;
        return ft;
      }
      this.solver.undo(m);
    }
    this.error(e.loc, `cannot find operator '${e.name}' in scope`);
    return T.ERROR;
  },

  // ── subscripts ───────────────────────────────────────────────────────────

  subscriptExpr(e, want) {
    const w = this.w;
    let bt = T.zonk(this.expr(e.base, null));
    if (T.isError(bt)) { for (const a of e.args) this.expr(a.expr, null); return T.ERROR; }
    this.solver.defaultLiterals(bt);
    bt = T.resolve(T.zonk(bt));
    if (w.isOptional(bt) && e.base.type !== 'OptionalChain') {
      this.error(e.base.loc, `value of optional type '${T.typeName(bt)}' must be unwrapped to refer to member 'subscript' of wrapped base type '${T.typeName(w.unwrap(bt))}'`);
      return T.ERROR;
    }
    if ((w.isNamed(bt, 'String') || w.isNamed(bt, 'Substring')) && e.args.length === 1 && !e.args[0].label) {
      const r = this.speculate(() => this.expr(e.args[0].expr, null));
      r.undo();
      const at = T.resolve(T.zonk(r.value));
      if (at.k === 'var' && at.literal === 'int' || w.isNamed(at, 'Int')) {
        this.expr(e.args[0].expr, null);
        this.solver.defaultLiterals(e.args[0].expr.ty);
        this.error(e.loc, M.stringIntSubscript());
        return T.ERROR;
      }
    }
    let cands = w.members(bt, 'subscript').filter((c) => c.decl.kind === 'subscript').map((c) => ({ ...c, base: bt }));
    if (cands.length) cands = this.visible(cands, e.lbracketLoc || e.loc, 'subscript');
    if (!cands.length) {
      for (const a of e.args) this.expr(a.expr, null);
      this.error(e.lbracketLoc || e.loc, `value of type '${T.typeName(bt)}' has no subscripts`);
      return T.ERROR;
    }
    // Subscript parameters have no argument labels unless written explicitly.
    const src = { cands, name: 'subscript', what: 'subscript', subscript: true };
    const tries = cands.map((c) => {
      const r = this.speculate(() => this.applySubscript(e, c, want));
      r.undo();
      return { cand: c, ...r.value, errors: r.errors };
    });
    const viable = tries.filter((t) => t.ok && !t.errors.length).sort((a, b) => a.cost - b.cost);
    const pick = viable[0] || tries.find((t) => t.errors.every((d) => d.inner)) || tries[0];
    const r = this.applySubscript(e, pick.cand, want);
    e.resolvedSubscript = pick.cand;
    void src;
    return r.type;
  },

  applySubscript(e, c, want) {
    const w = this.w;
    const inst = this.instantiate(c);
    const params = inst.params.map((p) => ({ ...p, label: p.syntax?.explicitLabel ? p.label : null }));
    const match = this.matchArgs(params, e.args, {});
    if (!match.ok) {
      if (!this.quiet) {
        for (const a of e.args) this.expr(a.expr, null);
        this.error(e.lbracketLoc || e.loc, e.args.some((a) => a.label) ? M.extraneousLabel(e.args.filter((a) => a.label).map((a) => a.label)) : `no exact matches in call to subscript `);
      } else this.error(e.loc, 'mismatch');
      return { type: T.ERROR, ok: false, cost: Infinity };
    }
    let cost = 0, ok = true;
    match.assign.forEach((idxs, pi) => idxs.forEach((ai) => {
      const r = this.argCoerce(e.args[ai], params[pi]);
      if (r < 0) ok = false; else cost += r;
    }));
    for (const r of inst.reqs) if (r.kind === 'conforms' && T.resolve(r.left).k !== 'var' && !w.conforms(r.left, r.protocol)) ok = false;
    if (!this.quiet) e.resolvedCall = { decl: c.decl, map: inst.map, params, match };
    void want;
    return { type: inst.result, ok, cost };
  },
};

/** A declaration's name as swiftc prints it: `f(a:b:)`, `f()`, and a bare `f` when every argument is unlabeled. */
export function prettyName(d) {
  if (d.kind === 'var' || d.kind === 'case' && !d.syntax?.params) return d.name;
  // A subscript's parameter name is not an argument label unless one is written.
  const labels = (d.syntax?.params || []).map((p) => (d.kind === 'subscript' && !p.explicitLabel ? null : p.label ?? null));
  if (d.kind === 'func' && labels.length && labels.every((l) => l === null)) return d.name;
  return `${d.name}(${labels.map((l) => `${l ?? '_'}:`).join('')})`;
}

/** A type with no generic parameter, `Self` or unsolved variable in it. */
function isConcrete(t) {
  t = T.resolve(t);
  switch (t?.k) {
    case 'nominal': return t.args.every(isConcrete);
    case 'tuple': return t.elems.every((e) => isConcrete(e.type));
    case 'func': return t.params.every((p) => isConcrete(p.type)) && isConcrete(t.result);
    case 'meta': return isConcrete(t.inst);
    case 'exist': return true;
    default: return false;
  }
}

/** The literal protocol an operand written as a literal can take any adopter of; null for anything else. */
/** What an Optional can be, whatever it wraps: the protocols a `nil` may share a type with. */
const OPTIONAL_PROTOCOLS = new Set(['ExpressibleByNilLiteral', 'Equatable', 'Hashable', 'Sendable', 'Encodable', 'Decodable', 'CustomDebugStringConvertible', 'CustomReflectable']);

const isNilLiteral = (x) => { while (x?.type === 'Paren') x = x.expr; return x?.type === 'NilLit'; };

/** `Array<[Int]>`: swiftc prints a parameter as the library declares it, the outer type unsugared and what is inside as written. */
function unsugaredOuter(t) {
  const r = T.resolve(t);
  return r.k === 'nominal' && r.args.length ? `${T.typeName(T.nominal(r.decl, []), null)}<${r.args.map((a) => T.typeName(a)).join(', ')}>` : T.typeName(r);
}

function literalProtocol(w, x) {
  while (x?.type === 'Paren') x = x.expr;
  if (!x) return null;
  if (x.type === 'IntLit') return w.std.ExpressibleByIntegerLiteral;
  if (x.type === 'FloatLit') return w.std.ExpressibleByFloatLiteral;
  if (x.type === 'BoolLit') return w.std.ExpressibleByBooleanLiteral;
  if (x.type === 'ArrayLit') return w.std.ExpressibleByArrayLiteral;
  if (x.type === 'NilLit') return w.std.ExpressibleByNilLiteral;
  if (x.type === 'StringLit' && x.parts.every((p) => typeof p === 'string')) {
    // One character may equally be a Character.
    return graphemeCount(x.parts.join('')) === 1 ? w.std.ExpressibleByExtendedGraphemeClusterLiteral : w.std.ExpressibleByStringLiteral;
  }
  return null;
}

/** The type a literal operand takes when nothing else decides: Int, Double, String or Bool. */
function literalDefault(w, x) {
  while (x?.type === 'Paren') x = x.expr;
  if (!x) return null;
  const name = { IntLit: 'Int', FloatLit: 'Double', StringLit: 'String', BoolLit: 'Bool' }[x.type];
  return name ? T.nominal(w.std[name], []) : null;
}
