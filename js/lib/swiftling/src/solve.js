// Inference variables, unification with an undo trail, literal typing and
// Swift's implicit conversions. Each conversion has a cost; overload resolution
// picks the candidate whose arguments convert most cheaply, the way swiftc ranks.
import * as T from './types.js';

/** Which literal protocol a literal kind needs, and the type it defaults to. */
export const LITERALS = {
  int: { protocol: 'ExpressibleByIntegerLiteral', fallback: 'Int', rank: 1 },
  float: { protocol: 'ExpressibleByFloatLiteral', fallback: 'Double', rank: 2 },
  string: { protocol: 'ExpressibleByStringLiteral', fallback: 'String', rank: 1 },
  char: { protocol: 'ExpressibleByExtendedGraphemeClusterLiteral', fallback: 'String', rank: 1 },
  bool: { protocol: 'ExpressibleByBooleanLiteral', fallback: 'Bool', rank: 1 },
  interp: { protocol: 'ExpressibleByStringInterpolation', fallback: 'String', rank: 1 },
};

const FAMILY = { int: 'num', float: 'num', string: 'text', char: 'text', interp: 'text', bool: 'bool' };
const family = (k) => FAMILY[k] || k;

export const COST = {
  literalNonDefault: 1,  // 1 used as a Double
  optionalWrap: 1,       // Int passed where Int? is expected
  upcast: 1,             // Dog as Animal
  existential: 2,        // Int as Any / some protocol
  genericDecl: 0.25,     // prefer a concrete overload over a generic one
  defaultArg: 0.01,
};

export class Solver {
  constructor(world) {
    this.world = world;
    this.trail = [];
  }

  mark() { return this.trail.length; }

  undo(mark) {
    while (this.trail.length > mark) {
      const [v, field, old] = this.trail.pop();
      v[field] = old;
    }
  }

  set(v, field, value) {
    this.trail.push([v, field, v[field]]);
    v[field] = value;
  }

  /** A fresh variable for a literal; it defaults to the literal's type if nothing constrains it. */
  literalVar(kind) {
    const lit = LITERALS[kind];
    return T.typeVar({ literal: kind, fallback: T.nominal(this.world.std[lit.fallback], []) });
  }

  occurs(v, t) {
    t = T.resolve(t);
    if (!t) return false;
    if (t === v) return true;
    switch (t.k) {
      case 'nominal': return t.args.some((a) => this.occurs(v, a));
      case 'tuple': return t.elems.some((e) => this.occurs(v, e.type));
      case 'func': return t.params.some((p) => this.occurs(v, p.type)) || this.occurs(v, t.result) || this.occurs(v, t.thrown);
      case 'meta': return this.occurs(v, t.inst);
      case 'assoc': return this.occurs(v, t.base);
      default: return false;
    }
  }

  /** Can a variable made by literal `kind` become `t`? */
  literalAccepts(kind, t) {
    t = T.resolve(t);
    if (!t || T.isError(t)) return true;
    if (t.k === 'var') return true;
    const w = this.world;
    const proto = w.std[LITERALS[kind].protocol];
    if (!proto) return false;
    if (kind === 'string' || kind === 'interp') return w.conforms(t, proto);
    if (kind === 'char') return w.conforms(t, proto) || w.conforms(t, w.std.ExpressibleByStringLiteral);
    return w.conforms(t, proto);
  }

  bind(v, t) {
    t = T.resolve(t);
    if (t === v) return true;
    if (this.occurs(v, t)) return false;
    if (v.literal && !this.literalAccepts(v.literal, t)) return false;
    if (v.conformsTo && !v.conformsTo.every((p) => this.world.conforms(t, p))) return false;
    if (t.k === 'var') {
      if (v.literal && t.literal && family(v.literal) !== family(t.literal)) return false;
      // Merge what both variables know: two literals keep the stronger (1 + 2.5 is a Double).
      if (v.literal && t.literal && LITERALS[v.literal].rank > LITERALS[t.literal].rank) {
        this.set(t, 'literal', v.literal);
        this.set(t, 'fallback', v.fallback);
      } else if (v.literal && !t.literal) {
        this.set(t, 'literal', v.literal);
        this.set(t, 'fallback', v.fallback);
      }
      if (v.conformsTo) this.set(t, 'conformsTo', [...(t.conformsTo || []), ...v.conformsTo]);
    }
    this.set(v, 'ref', t);
    return true;
  }

  /** Makes a and b the same type, binding variables; false if they cannot be. */
  unify(a, b) {
    a = T.resolve(a); b = T.resolve(b);
    if (a === b) return true;
    if (!a || !b) return false;
    if (T.isError(a) || T.isError(b)) return true;
    if (a.k === 'var') return this.bind(a, b);
    if (b.k === 'var') return this.bind(b, a);
    if (a.k !== b.k) {
      const na = this.world.normalize(a), nb = this.world.normalize(b);
      if (na !== a || nb !== b) return this.unify(na, nb);
      return false;
    }
    switch (a.k) {
      case 'nominal':
        return a.decl === b.decl && a.args.length === b.args.length && a.args.every((x, i) => this.unify(x, b.args[i]));
      case 'tuple':
        return a.elems.length === b.elems.length && a.elems.every((e, i) => this.unify(e.type, b.elems[i].type));
      case 'func':
        return a.params.length === b.params.length && a.params.every((p, i) => !!p.inout === !!b.params[i].inout && this.unify(p.type, b.params[i].type))
          && this.unify(a.result, b.result) && (!(a.thrown || b.thrown) || this.unify(this.thrownType(a), this.thrownType(b)));
      case 'meta': return this.unify(a.inst, b.inst);
      case 'assoc': {
        if (a.name !== b.name) return false;
        return this.unify(a.base, b.base);
      }
      default: return T.same(a, b);
    }
  }

  /** What a function type throws: its typed error, `any Error` for a plain `throws`, or Never. */
  thrownType(f) {
    const w = this.world;
    return f.thrown || (f.throws ? T.exist([w.std.Error]) : T.nominal(w.std.Never, []));
  }

  /**
   * Cost of converting a value of type `from` to `to`, binding variables as
   * needed — or -1 if Swift has no implicit conversion. Cost 0 is an exact match.
   */
  convert(from, to) {
    const w = this.world;
    from = T.resolve(from); to = T.resolve(to);
    if (!from || !to) return -1;
    if (T.isError(from) || T.isError(to)) return 0;
    if (from === to) return 0;

    // A variable meeting a concrete type: literals prefer their own type, so try
    // an exact bind first and fall back to the conversions below.
    if (from.k === 'var' || to.k === 'var') {
      const m = this.mark();
      if (this.unify(from, to)) return 0;
      this.undo(m);
      if (from.k === 'var' && from.literal && w.isOptional(to)) {
        const inner = this.convert(from, w.unwrap(to));
        return inner < 0 ? -1 : inner + COST.optionalWrap;
      }
      if (to.k === 'exist' && from.k === 'var') {
        if (!from.literal) return this.unify(from, to) ? 0 : -1;
        // A literal passed as Any keeps its default type.
        if (!this.bind(from, from.fallback)) return -1;
        return this.convert(from.fallback, to);
      }
      return -1;
    }

    // A throwing function is never usable where a non-throwing one is expected.
    if (from.k === 'func' && to.k === 'func' && from.throws && !to.throws) return -1;

    // Exact.
    {
      const m = this.mark();
      if (this.unify(from, to)) return 0;
      this.undo(m);
    }

    // Optional promotion and covariance: T → T?, T? → U? when T → U.
    if (w.isOptional(to)) {
      const toInner = w.unwrap(to);
      if (w.isOptional(from)) {
        const c = this.convert(w.unwrap(from), toInner);
        if (c >= 0) return c;
      }
      const c = this.convert(from, toInner);
      if (c >= 0) return c + COST.optionalWrap;
      return -1;
    }

    // Metatypes: any one is an `Any.Type`; a subclass's converts to its superclass's.
    if (to.k === 'meta' && from.k === 'meta') {
      const ti = T.resolve(to.inst), fi = T.resolve(from.inst);
      if (ti.k === 'exist' && !ti.protocols.length && !ti.anyObject) return COST.existential;
      if (ti.k === 'nominal' && fi.k === 'nominal' && w.isSubclass(fi, ti)) return COST.upcast;
    }
    // Anything to an existential it satisfies; Any takes everything.
    if (to.k === 'exist') {
      // Stored as Any, a value keeps its literals' default types: ("a", 1) is (String, Int).
      this.defaultLiterals(from);
      if (!to.protocols.length && !to.anyObject) return COST.existential;
      if (to.anyObject && !this.isClassLike(from)) return -1;
      if (from.k === 'exist') return to.protocols.every((p) => from.protocols.some((q) => w.inheritedProtocols(q).includes(p))) ? COST.upcast : -1;
      return to.protocols.every((p) => w.conforms(from, p)) ? COST.existential : -1;
    }

    // Class upcast (Dog → Animal), through generic parameters' superclass bounds too.
    if (to.k === 'nominal' && to.decl.isClass) {
      if (from.k === 'nominal' && from.decl.isClass && from.decl !== to.decl) {
        for (let c = w.superclassOf(from), depth = 1; c; c = w.superclassOf(c), depth++) {
          const m = this.mark();
          if (this.unify(c, to)) return COST.upcast * depth;
          this.undo(m);
        }
      }
      if (from.k === 'param' && from.decl.superclass) return this.convert(from.decl.superclass, to) >= 0 ? COST.upcast : -1;
      return -1;
    }

    // Collection upcasts: [Dog] → [Animal], [Int] → [Any], [K: V] → [K: Any].
    if (from.k === 'nominal' && to.k === 'nominal' && from.decl === to.decl
        && (from.decl === w.std.Array || from.decl === w.std.Set || from.decl === w.std.Dictionary)) {
      let total = 0;
      for (let i = 0; i < from.args.length; i++) {
        const c = i === 0 && from.decl === w.std.Dictionary ? (this.unify(from.args[0], to.args[0]) ? 0 : -1) : this.convert(from.args[i], to.args[i]);
        if (c < 0) return -1;
        total += c;
      }
      return total;
    }

    // Functions: a non-throwing function may be used where a throwing one is expected;
    // parameters and results convert structurally.
    if (from.k === 'func' && to.k === 'func') {
      if (from.params.length !== to.params.length) return -1;
      // A typed `throws(E)` learns E from the function passed to it.
      if (to.thrown && T.resolve(to.thrown).k === 'var') { if (!this.unify(to.thrown, this.thrownType(from))) return -1; }
      else if (from.throws && !to.throws) return -1;
      let total = 0;
      for (let i = 0; i < from.params.length; i++) {
        if (!!from.params[i].inout !== !!to.params[i].inout) return -1;
        const c = this.convert(to.params[i].type, from.params[i].type);
        if (c < 0) return -1;
        total += c;
      }
      const r = this.convert(from.result, to.result);
      return r < 0 ? -1 : total + r;
    }

    // Tuples: element-wise, labels may be added or dropped but not reordered.
    if (from.k === 'tuple' && to.k === 'tuple') {
      if (from.elems.length !== to.elems.length) return -1;
      let total = 0;
      for (let i = 0; i < from.elems.length; i++) {
        const fl = from.elems[i].label, tl = to.elems[i].label;
        if (fl && tl && fl !== tl) return -1;
        const c = this.convert(from.elems[i].type, to.elems[i].type);
        if (c < 0) return -1;
        total += c;
      }
      return total;
    }

    // Dependent types reduce to their witnesses.
    if (from.k === 'assoc' || to.k === 'assoc') {
      const nf = w.normalize(from), nt = w.normalize(to);
      if (nf !== from || nt !== to) return this.convert(nf, nt);
    }
    return -1;
  }

  isClassLike(t) {
    t = T.resolve(t);
    if (t.k === 'nominal') return t.decl.isClass;
    if (t.k === 'param') return !!t.decl.superclass;
    if (t.k === 'exist') return t.anyObject;
    return false;
  }

  /** Binds literal variables that nothing constrained to their default types (Int, Double, String…). */
  defaultLiterals(t) {
    t = T.resolve(t);
    if (!t) return;
    if (t.k === 'var') {
      if (t.literal && t.fallback) this.bind(t, t.fallback);
      return;
    }
    if (t.k === 'nominal') t.args.forEach((a) => this.defaultLiterals(a));
    else if (t.k === 'tuple') t.elems.forEach((e) => this.defaultLiterals(e.type));
    else if (t.k === 'func') { t.params.forEach((p) => this.defaultLiterals(p.type)); this.defaultLiterals(t.result); }
  }
}
