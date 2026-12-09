// Patterns (switch cases, `if case`, `for case`, `catch`) and switch
// exhaustiveness, reported as Swift does: one note per missing case, then
// "add missing cases" when there is more than one.
import * as T from './types.js';
import { M } from './messages.js';

export const patternMethods = {
  switchStmt(s) {
    const w = this.w;
    let subj = T.zonk(this.expr(s.subject, null));
    this.solver.defaultLiterals(subj);
    subj = T.zonk(subj);
    s.subjectType = subj;
    this.controls.push({ kind: 'switch', label: s.label });
    s.cases.forEach((c, i) => {
      this.push('block');
      if (!c.isDefault) for (const p of c.patterns) this.matchPattern(p, subj, { isLet: true, bindAll: true, caseBody: true });
      if (c.where) this.condition(c.where);
      if (!c.body.length) this.error(c.loc, `'${c.isDefault ? 'default' : 'case'}' label in a 'switch' must have at least one executable statement`);
      const last = c.body[c.body.length - 1];
      if (last?.type === 'Fallthrough' && i === s.cases.length - 1) this.error(last.loc, M.fallthroughLast());
      this.checkBlockBody(c.body, {});
      this.pop();
    });
    this.controls.pop();
    if (!T.isError(subj)) this.checkExhaustive(s, subj);
    void w;
  },

  /** Matches pattern `p` against a value of `type`, binding its names. */
  matchPattern(p, type, info = {}) {
    const w = this.w;
    type = T.resolve(type);
    if (!p) return;
    switch (p.type) {
      case 'NamePattern':
        p.local = this.declare(p.name, { type, isLet: p.isLet ?? info.isLet ?? true, loc: p.loc, shadowOk: true,
          caseBody: !!(info.caseBody || info.catchPattern) });
        return;
      case 'WildcardPattern': return;
      case 'TuplePattern': {
        if (T.isError(type)) { p.elems.forEach((e) => this.matchPattern(e.pattern, T.ERROR, info)); return; }
        if (type.k !== 'tuple' || type.elems.length !== p.elems.length) {
          if (type.k === 'tuple') this.error(p.loc, `tuple pattern has the wrong length for tuple type '${T.typeName(type)}'`);
          else this.error(p.loc, M.tupleNonTuple(T.typeName(type)));
          p.elems.forEach((e) => this.matchPattern(e.pattern, T.ERROR, info));
          return;
        }
        p.elems.forEach((e, i) => this.matchPattern(e.pattern, type.elems[i].type, info));
        return;
      }
      case 'OptionalPattern': {
        const inner = w.unwrap(type);
        if (!inner && !T.isError(type)) {
          this.error(p.loc, `'?' pattern cannot match values of type '${T.typeName(type)}'`);
          this.matchPattern(p.inner, T.ERROR, info);
          return;
        }
        this.matchPattern(p.inner, inner || T.ERROR, info);
        return;
      }
      case 'EnumPattern': return this.enumPattern(p, type, info);
      case 'IsPattern': {
        const target = w.resolveType(p.target, this.typeScopeHere());
        p.targetType = target;
        return;
      }
      case 'CastPattern': {
        const target = w.resolveType(p.target, this.typeScopeHere());
        p.targetType = target;
        this.matchPattern(p.inner, target, info);
        return;
      }
      case 'ExprPattern': return this.exprPattern(p, type);
      default:
    }
  },

  enumPattern(p, type, info) {
    const w = this.w;
    if (T.isError(type)) { if (p.sub) this.matchPattern(p.sub, T.ERROR, info); return; }
    let base = type;
    if (p.parent) {
      base = T.resolve(w.resolveType(p.parent, this.typeScopeHere()));
      if (T.isError(base)) return;
    }
    let cases = w.members(base, p.name).filter((c) => c.decl.kind === 'case');
    // `.north` matches a `Direction?` subject too.
    if (!cases.length && w.isOptional(base) && !p.parent) {
      const inner = T.resolve(w.unwrap(base));
      cases = w.members(inner, p.name).filter((c) => c.decl.kind === 'case');
      if (cases.length) { base = inner; p.throughOptional = true; }
    }
    if (!cases.length) {
      const staticVar = w.members(base, p.name).some((c) => c.decl.static);
      if (!staticVar) this.error(p.nameLoc || p.loc, M.typeNoMember(T.typeName(base), p.name));
      if (p.sub) this.matchPattern(p.sub, T.ERROR, info);
      return;
    }
    const c = cases[0];
    p.caseDecl = c.decl;
    const sig = w.sig(c.decl);
    if (!p.sub) return;
    if (!sig.params) {
      this.error(p.loc, `pattern with associated values does not match enum case '${p.name}'`);
      this.matchPattern(p.sub, T.ERROR, info);
      return;
    }
    const map = w.argMap(base);
    const payload = sig.params.map((q) => ({ label: q.label, type: w.normalize(T.subst(q.type, map, base)) }));
    if (payload.length === 1 && p.sub.type === 'TuplePattern' && p.sub.elems.length === 1) {
      this.matchPattern(p.sub.elems[0].pattern, payload[0].type, info);
      return;
    }
    if (p.sub.type === 'TuplePattern' && p.sub.elems.length !== payload.length) {
      if (p.sub.elems.length === 1) { this.matchPattern(p.sub.elems[0].pattern, T.tuple(payload), info); return; }
      this.error(p.loc, `tuple pattern has the wrong length for tuple type '${T.typeName(T.tuple(payload))}'`);
      p.sub.elems.forEach((e) => this.matchPattern(e.pattern, T.ERROR, info));
      return;
    }
    this.matchPattern(p.sub, payload.length === 1 ? payload[0].type : T.tuple(payload), info);
  },

  /** `case 7:`, `case "a":`, `case 0...5:` — matched with ~=, so the expression takes the subject's type. */
  exprPattern(p, type) {
    const w = this.w;
    const e = p.expr;
    if (T.isError(type)) { this.expr(e, null); return; }
    if (e.type === 'Ident' && e.name === '_') return;
    if (e.type === 'Binary' && (e.op === '...' || e.op === '..<') || e.type === 'Range') {
      // A range pattern's bounds take the subject's type: `case 90...:` on a Double.
      const bounds = e.type === 'Range' ? [e.lower, e.upper] : [e.lhs, e.rhs];
      let ok = true;
      for (const b of bounds) {
        if (!b) continue;
        const r = this.coerceQuiet(b, type);
        if (!r.ok) ok = false;
      }
      if (!ok) {
        const t = this.expr(e, null);
        this.solver.defaultLiterals(t);
        this.error(p.loc, `expression pattern of type '${T.typeName(T.zonk(t))}' cannot match values of type '${T.typeName(type)}'`);
        return;
      }
      const kind = e.type === 'Range' ? (e.lower ? 'PartialRangeFrom' : e.op === '...' ? 'PartialRangeThrough' : 'PartialRangeUpTo')
        : e.op === '...' ? 'ClosedRange' : 'Range';
      e.ty = T.nominal(this.w.std[kind], [type]);
      p.rangeKind = kind;
      return;
    }
    // `case nil` matches any optional through Optional's own `~=`, Equatable or not.
    if (e.type === 'NilLit' && w.isOptional(type)) { e.ty = type; return; }
    const target = type;
    const t = this.expr(e, target);
    const m = this.solver.mark();
    if (this.solver.convert(t, target) >= 0) {
      if (!w.conforms(target, w.std.Equatable) && !T.isError(target) && T.resolve(target).k === 'nominal') {
        this.error(p.loc, `binary operator '~=' cannot be applied to two '${T.typeName(target)}' operands`);
      }
      return;
    }
    this.solver.undo(m);
    this.solver.defaultLiterals(t);
    this.error(p.loc, `expression pattern of type '${T.typeName(T.zonk(t))}' cannot match values of type '${T.typeName(type)}'`);
  },

  // ── exhaustiveness ───────────────────────────────────────────────────────

  checkExhaustive(s, subj) {
    const w = this.w;
    const patterns = [];
    for (const c of s.cases) {
      if (c.isDefault) return;
      if (c.where) continue;
      for (const p of c.patterns) patterns.push(p);
    }
    const space = this.spaceOf(subj);
    if (!space) {
      // Integers, strings and the like are never exhausted by listing values.
      if (patterns.some((p) => this.irrefutable(p))) return;
      this.error(s.loc, M.switchExhaustive(), [this.note(s.loc, M.noteAddDefault())]);
      return;
    }
    const missing = this.uncovered(space, patterns, subj);
    if (!missing.length) return;
    const notes = missing.map((m) => this.note(s.loc, M.noteAddCase(m)));
    if (missing.length > 1) notes.push(this.note(s.loc, M.noteAddCases()));
    this.error(s.loc, M.switchExhaustive(), notes);
    void w;
  },

  /** Finite space of values: enum cases, true/false, .none/.some, tuples of those. Null when infinite. */
  spaceOf(t, depth = 0) {
    const w = this.w;
    t = T.resolve(t);
    if (!t || depth > 3) return null;
    if (w.isNamed(t, 'Bool')) return { kind: 'bool' };
    if (w.isOptional(t)) return { kind: 'optional', inner: t.args[0] };
    if (t.k === 'nominal' && t.decl.kind === 'enum' && !t.decl.stdlib) return { kind: 'enum', decl: t.decl, type: t };
    if (t.k === 'nominal' && t.decl.kind === 'enum' && t.decl.stdlib && t.decl.cases.length) return { kind: 'enum', decl: t.decl, type: t };
    if (t.k === 'tuple' && t.elems.length) {
      const elems = t.elems.map((e) => this.spaceOf(e.type, depth + 1));
      return { kind: 'tuple', elems, types: t.elems.map((e) => e.type) };
    }
    return null;
  },

  irrefutable(p) {
    if (!p) return true;
    switch (p.type) {
      case 'WildcardPattern': case 'NamePattern': return true;
      case 'TuplePattern': return p.elems.every((e) => this.irrefutable(e.pattern));
      case 'ExprPattern': return p.expr.type === 'Ident' && p.expr.name === '_';
      default: return false;
    }
  },

  /** Values of `space` no pattern covers, spelled as Swift spells the missing cases. */
  uncovered(space, patterns, type) {
    const values = this.enumerate(space, type);
    if (!values) return patterns.some((p) => this.irrefutable(p)) ? [] : ['_'];
    const out = [];
    for (const v of values) if (!patterns.some((p) => this.covers(p, v))) out.push(v.label);
    return out;
  },

  /** Every value shape in a space (capped); tuple members that are infinite become `_`. */
  enumerate(space, type) {
    const w = this.w;
    if (!space) return [{ label: '_', any: true }];
    switch (space.kind) {
      case 'bool': return [{ label: 'true', bool: true }, { label: 'false', bool: false }];
      case 'optional': {
        const innerSpace = this.spaceOf(space.inner);
        const some = innerSpace ? this.enumerate(innerSpace, space.inner).map((v) => ({ label: v.label.startsWith('.') ? v.label : `.some(${v.label})`, some: v })) : [{ label: '.some(_)', some: { label: '_', any: true } }];
        return [{ label: '.none', none: true }, ...some];
      }
      case 'enum': {
        const d = space.decl;
        return d.cases.map((c) => ({ label: `.${c.name}${c.syntax.params ? `(${c.syntax.params.map(() => '_').join(', ')})` : ''}`, caseName: c.name }));
      }
      case 'tuple': {
        let combos = [[]];
        for (let i = 0; i < space.elems.length; i++) {
          const vals = this.enumerate(space.elems[i], space.types[i]);
          const next = [];
          for (const c of combos) for (const v of vals) next.push([...c, v]);
          combos = next;
          if (combos.length > 256) return null;
        }
        return combos.map((vs) => ({ label: `(${vs.map((v) => v.label).join(', ')})`, tuple: vs }));
      }
      default: return null;
    }
    void w; void type;
  },

  covers(p, v) {
    if (!p) return true;
    if (this.irrefutable(p) && !v.tuple) return true;
    switch (p.type) {
      case 'WildcardPattern': case 'NamePattern': return true;
      case 'TuplePattern':
        if (!v.tuple) return false;
        return p.elems.every((e, i) => v.tuple[i] && this.covers(e.pattern, v.tuple[i]));
      case 'ExprPattern':
        if (v.any) return false;
        if (p.expr.type === 'BoolLit' && 'bool' in v) return p.expr.value === v.bool;
        if (p.expr.type === 'NilLit' && v.none) return true;
        if (p.expr.type === 'Member' && !p.expr.base && v.caseName) return p.expr.name === v.caseName;
        return false;
      case 'EnumPattern': {
        if (v.none) return p.name === 'none';
        if (v.some) {
          if (p.name === 'some') return !p.sub || this.covers(p.sub.elems?.length === 1 ? p.sub.elems[0].pattern : p.sub, v.some);
          if (p.throughOptional) return this.covers(p, v.some);
          return false;
        }
        if (!v.caseName || p.name !== v.caseName) return false;
        return !p.sub || this.irrefutable(p.sub);
      }
      case 'OptionalPattern': return !!v.some && this.covers(p.inner, v.some);
      default: return false;
    }
  },
};
