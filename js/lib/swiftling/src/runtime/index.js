// The `$` a compiled program runs against: construction, dispatch through
// protocol witnesses, casts, subscripts, optionals, errors and traps. The
// standard library's members live in stdlib.js, keyed by Swift's full name.
import { INTS, Trap, Thrown, TRAPS, trap, strEq, charCount, characters } from './core.js';
import {
  cp, Some, Ex, some, unsome, SArray, SDict, SSet, SRange, T, arr, dict, set, opt, tup, range, meta, exist, nominal,
  iterate, keyOf, makeRange,
} from './values.js';
import { makeStdlib, durationOps } from './stdlib.js';
import { decimalOps } from './foundation.js';
import { formatFloating } from './core.js';

const NO = Symbol('no cast');
const CHAIN_NIL = Symbol('optional chain hit nil');
let didCount = 0;
const didMap = new WeakMap();

/** The library type a descriptor belongs to, for this run's added conformances. */
const stdKey = (d) => (!d ? '' : d.kind === 'array' ? 'Array' : d.kind === 'dict' ? 'Dictionary' : d.kind === 'set' ? 'Set' : d.kind === 'optional' ? 'Optional' : d.stdName || d.name);

export function createRuntime(io) {
  const extW = new Map();  // library type → { requirement key: witness } added by this program
  const extP = new Map();  // library type → protocols it adopts in this program
  const $ = {
    addWitness(type, key, f) { if (!extW.has(type)) extW.set(type, Object.create(null)); extW.get(type)[key] = f; },
    addProtocol(type, p) { if (!extP.has(type)) extP.set(type, new Set()); extP.get(type).add(p); },
    conformsTo(d, p) { return !!(d?.protocols?.has(p) || extP.get(stdKey(d))?.has(p)); },
    I: INTS, T, SArray, SDict, SSet, SRange, Ex, Some, Thrown, Trap, NO,
    cp, some, unsome, arr, dict, set, opt, tup, range, meta, exist, nominal, iterate, makeRange, strEq,
    did: (d) => { let n = didMap.get(d); if (!n) { n = ++didCount; didMap.set(d, n); } return n; },
    ex: (v, t) => (v instanceof Ex ? v : new Ex(v, t)),

    // ── construction ──
    construct(D, init, d, args) {
      const o = Object.create(D.prototype);
      if (d && d !== D.$d) o.$t = d;
      D.$defaults?.(o);
      // A generic type's initializer takes its own descriptor last, as `$Self`.
      const r = init.apply(o, init.length > args.length ? [...args, d] : args);
      return r === null ? null : o;
    },
    superGet(proto, key, self) {
      for (let p = proto; p; p = Object.getPrototypeOf(p)) {
        const g = Object.getOwnPropertyDescriptor(p, key)?.get;
        if (g) return g.call(self);
      }
      return self[key];
    },
    memberwise(D, d, args) {
      const o = Object.create(D.prototype);
      if (d && d !== D.$d) o.$t = d;
      D.$defaults?.(o);
      D.$mw?.forEach((f, i) => { if (args[i] !== undefined) o[f] = args[i]; });
      return o;
    },
    assignSelf(target, v) {
      if (v === null || typeof v !== 'object') return v;
      for (const k of Object.keys(v)) target[k] = v[k];
      return target;
    },
    initDefaults() {},
    variadic: (xs, e) => new SArray(xs, e),
    arrMap: (a, f, e) => new SArray(a.b.map(f), e),

    // ── optionals, errors, traps ──
    force(v, line) { if (v === null) trap(TRAPS.unwrap(line)); return v; },
    ident(a, b) { return unsome(a instanceof Ex ? a.v : a) === unsome(b instanceof Ex ? b.v : b); },
    link(v) { if (v === null) throw CHAIN_NIL; return v; },
    chain(f) { try { return f(); } catch (e) { if (e === CHAIN_NIL) return null; throw e; } },
    tryOptional(f) {
      try { return f(); } catch (e) { if (e instanceof Thrown) return null; throw e; }
    },
    tryForce(f, line) {
      try { return f(); } catch (e) { if (e instanceof Thrown) trap(TRAPS.tryBang(line, e.box.t.dbg(e.box.v))); throw e; }
    },
    checkRange(lo, hi, closed) { if (closed ? hi < lo : hi < lo) trap(TRAPS.range); },
    *countFrom(lo, hi, closed) {
      if (typeof lo === 'number' && typeof hi === 'number') {
        if (closed) for (let i = lo; i <= hi; i++) yield i;
        else for (let i = lo; i < hi; i++) yield i;
        return;
      }
      yield* iterate(new SRange(lo, hi, closed, T.Int), range(T.Int, closed));
    },
    unsupported(what) { throw new Trap(`Swiftling cannot run this yet: ${what}`); },
    unresolved(name) { throw new Trap(`Swiftling cannot run this yet: '${name}'`); },

    // ── equality and hashing when no static type says how ──
    eqv(a, b, d) {
      if (d?.eq) return d.eq(a, b);
      if (a === b) return true;
      if (typeof a === 'string' && typeof b === 'string') return strEq(a, b);
      if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
      if (a instanceof Some && b instanceof Some) return $.eqv(a.v, b.v);
      if (a instanceof Ex && b instanceof Ex) return a.t === b.t && $.eqv(a.v, b.v, a.t);
      if ('$c' in a && '$c' in b && !a.$t?.eq) return a.$c === b.$c && $.eqPayload(a, b);
      const t = a.$t || (a instanceof SArray ? arr(a.e) : null);
      if (t?.eq) return t.eq(a, b);
      if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => $.eqv(x, b[i]));
      return false;
    },
    hk(x) {
      if (x === null) return '$nil';
      if (typeof x !== 'object') return typeof x === 'string' ? `s${x.normalize('NFC')}` : String(x);
      if (x.$t?.hkey) return x.$t.hkey(x);
      if (x instanceof SArray) return `[${x.b.map($.hk).join(',')}]`;
      if (Array.isArray(x)) return `(${x.map($.hk).join(',')})`;
      if (x instanceof Some) return `?${$.hk(x.v)}`;
      if (x instanceof Ex) return `${$.did(x.t)}:${$.hk(x.v)}`;
      return x;
    },
    userHash(v, run) {
      const parts = [];
      run({ v: { parts }, $hasher: true });
      return parts.join('|');
    },
    eqPayload(a, b) {
      if (!a.$p && !b.$p) return true;
      return a.$p.every((x, i) => $.eqv(x, b.$p[i]));
    },

    // ── dispatch through protocol witnesses ──
    witness(v, t, key) {
      let d = t;
      let x = v;
      if (x instanceof Ex) { d = x.t; x = x.v; }
      else if (!d || d.kind === 'any' || !(d.w?.[key] || extW.get(stdKey(d))?.[key])) d = runtimeType(x, d);
      const f = d?.w?.[key] || extW.get(stdKey(d))?.[key] || $.stdWitness(d, key);
      if (!f) throw new Trap(`Swiftling cannot run this yet: '${key}' on ${d?.name || typeof x}`);
      return [f, x, d];
    },
    wcall(v, key, t, args) { const [f, x, d] = $.witness(v, t, key); return f(x, ...args, d); },
    wcallMut(box, key, t, args) {
      const v = box.v;
      if (v instanceof Ex) { const inner = { v: v.v }; const [f] = $.witness(v, t, key); const r = f(inner, ...args); box.v = new Ex(inner.v, v.t); return r; }
      const [f] = $.witness(v, t, key);
      return f(box, ...args);
    },
    pext(f, v, d, args) { return v instanceof Ex ? f(v.v, ...args, v.t) : f(v, ...args, d); },
    pextMut(f, box, d, args) {
      if (box.v instanceof Ex) { const inner = { v: box.v.v }; const r = f(inner, ...args, box.v.t); box.v = new Ex(inner.v, box.v.t); return r; }
      return f(box, ...args, d);
    },
    wget(v, key, t) { const [f, x, d] = $.witness(v, t, key); return f(x, d); },
    wset(v, key, value) {
      const x = v instanceof Ex ? v.v : v;
      const name = key.split('.').pop();
      const d = runtimeType(x);
      const field = d?.fields?.().find((f) => f.name === name);
      if (field) x[field.js] = value;
      else x[`f_${name}`] = value;
      return value;
    },
    stdWitness(d, key) { return S[`witness:${key}`] ? (x, ...a) => S[`witness:${key}`](x, d, ...a) : null; },
    assoc(d, name) { return d?.assocs?.[name]?.() || d?.[name.toLowerCase()] || d?.elem || T.Any; },

    // ── casts ──
    dynCast(v, from, to) { return dynCast(v, from, to, $); },
    castFail(v, from, to) {
      const inner = v instanceof Ex ? v.t : runtimeType(v, from);
      trap(TRAPS.cast(inner?.qname || from.qname, to.qname), 134);  // a failed cast aborts (SIGABRT)
    },
    typeOf(v, d) { const t = v instanceof Ex ? v.t : runtimeType(v, d); return t; },

    // ── output ──
    print(items, sep, term) { io.write(items.join(sep) + term); },

    // ── ranges ──
    rangeHas(r, v) {
      if (r instanceof SRange) {
        const lt = r.b?.lt || ((a, b) => a < b);
        if (lt(v, r.lo)) return false;
        return r.closed ? !lt(r.hi, v) : lt(v, r.hi);
      }
      if (r && r.partial) {
        const lt = (a, b) => a < b;
        if (r.partial === 'from') return !lt(v, r.v);
        if (r.partial === 'through') return !lt(r.v, v);
        return lt(v, r.v);
      }
      return $.eqv(r, v);
    },
    partial: (kind, v) => ({ partial: kind, v }),
    op(name, d, a, b, rd) {
      const f = d?.ops?.[name] || S[`op:${name}`];
      if (!f) throw new Trap(`Swiftling cannot run this yet: operator ${name} on ${d?.name}`);
      return f(a, b, d, rd);
    },
    stdType: (name, args) => stdType(name, args),
    stdCase: (owner, name, args, d) => stdCase(owner, name, args, d),
    fnRef: (key, ctx) => (...a) => S[key](ctx, ...a),
    makeDict(pairs, k, v) {
      const m = new Map();
      for (const [a, b] of pairs) {
        const h = keyOf(a, k);
        if (m.has(h)) trap(TRAPS.duplicateKeys);
        m.set(h, [a, b]);
      }
      return new SDict(m, k, v);
    },
    makeSet(xs, e) {
      const m = new Map();
      for (const x of xs) { const h = keyOf(x, e); if (!m.has(h)) m.set(h, x); }
      return new SSet(m, e);
    },
  };
  const S = makeStdlib($, io);
  $.S = S;
  $.sub = S.$sub;
  return $;
}

/** The descriptor of a value whose static type did not say (inside Any, or a generic parameter). */
export function runtimeType(x, fallback) {
  if (x instanceof Ex) return x.t;
  if (x === null) return fallback?.kind === 'optional' ? fallback : opt(T.Any);
  switch (typeof x) {
    case 'number': return fallback && (fallback.kind === 'int' || fallback.kind === 'double' || fallback.kind === 'float') ? fallback : Number.isInteger(x) && !Object.is(x, -0) ? T.Int : T.Double;
    case 'bigint': return fallback?.kind === 'int' ? fallback : T.Int;
    case 'string': return fallback && (fallback.kind === 'string' || fallback.kind === 'char') ? fallback : T.String;
    case 'boolean': return T.Bool;
    case 'function': return T.Func;
    default:
  }
  if (x.$t) return x.$t;
  if (x instanceof SArray) return fallback?.kind === 'array' ? fallback : arr(x.e);
  if (x instanceof SDict) return dict(x.k, x.v);
  if (x instanceof SSet) return set(x.e);
  if (x instanceof SRange) return range(x.b, x.closed);
  if (x.desc) return x.desc;
  return fallback || T.Any;
}

function sameType(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.qname === b.qname;
}

/** Does a value of runtime type `d` count as `to` (equal type, conformance, subclass)? */
function isA(d, to, x, $) {
  if (!to || to.kind === 'any' && !to.names?.length) return true;
  if (sameType(d, to)) return true;
  if (to.kind === 'any' && to.names?.length) return to.names.every((n) => $.conformsTo(d, n));
  if (to.kind === 'class' && to.cls && x !== null && typeof x === 'object' && x instanceof to.cls) return true;
  return false;
}

function dynCast(v, from, to, $) {
  if (to.kind === 'optional') {
    if (v === null) return null;
    const r = dynCast(unsome(v), from?.kind === 'optional' ? from.wrapped : from, to.wrapped, $);
    return r === NO ? NO : some(r, to.wrapped);
  }
  let x = v;
  let d = from;
  if (x instanceof Ex) { d = x.t; x = x.v; }
  else if (!d || d.kind === 'any' || d.kind === 'param') d = runtimeType(x, d);
  if (from?.kind === 'optional' && d === from) {
    if (x === null) return NO;
    x = unsome(x);
    d = from.wrapped;
    if (x instanceof Ex) { d = x.t; x = x.v; }
  }
  if (d?.kind === 'optional') {
    if (x === null) return NO;
    return dynCast(unsome(x), d.wrapped, to, $);
  }
  if (!isA(d, to, x, $)) {
    // [Any] as? [Int]: element by element.
    if (to.kind === 'array' && x instanceof SArray) {
      const out = [];
      for (const e of x.b) { const r = dynCast(e, x.e, to.elem, $); if (r === NO) return NO; out.push(r); }
      return new SArray(out, to.elem);
    }
    if (to.kind === 'dict' && x instanceof SDict) {
      const m = new Map();
      for (const [h, [k, val]] of x.m) { const kk = dynCast(k, x.k, to.key, $); const vv = dynCast(val, x.v, to.value, $); if (kk === NO || vv === NO) return NO; m.set(h, [kk, vv]); }
      return new SDict(m, to.key, to.value);
    }
    return NO;
  }
  return to.kind === 'any' ? new Ex(x, d) : x;
}

// ── stdlib generic types without a class of their own ──

// Library value types with no class of their own, printed and compared as Swift and Foundation do.
const VALUE_TYPES = {
  // Imported from Objective-C, it prints as its C name whatever the case.
  ComparisonResult: () => {
    const d = nominal({ kind: 'enum', name: 'ComparisonResult', qname: 'Foundation.ComparisonResult', protocols: ['Equatable', 'Hashable'] });
    d.str = d.dbg = () => 'NSComparisonResult';
    d.eq = (a, b) => a.$c === b.$c; d.hkey = (v) => v.$c;
    return d;
  },
  Duration: () => {
    const d = nominal({ kind: 'struct', name: 'Duration', qname: 'Swift.Duration', protocols: ['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible', 'AdditiveArithmetic'] });
    d.str = d.dbg = durationOps.str;
    d.ops = durationOps;
    d.eq = durationOps.eq; d.lt = durationOps.lt; d.hkey = (v) => String(v.atto);
    return d;
  },
  Decimal: () => {
    const d = nominal({ kind: 'struct', name: 'Decimal', qname: 'Foundation.Decimal', protocols: ['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible', 'Numeric', 'SignedNumeric'] });
    d.str = d.dbg = (v) => String(v);
    d.ops = { '+': decimalOps.add, '-': decimalOps.sub, '*': decimalOps.mul, '/': decimalOps.div, neg: decimalOps.neg };
    d.eq = decimalOps.eq; d.lt = decimalOps.lt; d.hkey = (v) => String(v);
    return d;
  },
  CGFloat: () => {
    const d = nominal({ kind: 'double', name: 'CGFloat', qname: 'CoreGraphics.CGFloat', protocols: ['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible', 'FloatingPoint', 'BinaryFloatingPoint', 'Numeric'] });
    d.str = d.dbg = (v) => formatFloating(v);
    d.eq = (a, b) => a === b; d.lt = (a, b) => a < b; d.hkey = (v) => v;
    return d;
  },
  Date: () => {
    const d = nominal({ kind: 'struct', name: 'Date', qname: 'Foundation.Date', protocols: ['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible'] });
    d.str = d.dbg = (v) => new Date(v.t * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' +0000');
    d.eq = (a, b) => a.t === b.t; d.lt = (a, b) => a.t < b.t; d.hkey = (v) => v.t;
    return d;
  },
};

const stdCache = new Map();
function stdType(name, args) {
  const k = `${name}<${args.map((a) => a.qname).join(',')}>`;
  let d = stdCache.get(k);
  if (d) return d;
  if (name === 'Result') {
    d = nominal({ kind: 'enum', name: `Result<${args.map((a) => a.name).join(', ')}>`, qname: `Swift.Result<${args.map((a) => a.qname).join(', ')}>`, args,
      cases: [{ name: 'success', payload: [{ label: null, t: () => args[0] }] }, { name: 'failure', payload: [{ label: null, t: () => args[1] }] }] });
  } else if (!args.length && VALUE_TYPES[name]) {
    d = VALUE_TYPES[name]();
  } else {
    d = nominal({ kind: 'struct', name: `${name}<${args.map((a) => a.name).join(', ')}>`, qname: `Swift.${name}<${args.map((a) => a.qname).join(', ')}>`, args });
    d.str = (v) => (v?.desc ? v.desc.str(v) : String(v));
    d.dbg = d.str;
  }
  d.stdName = name;
  // What iterating one yields, for the algorithms that build arrays from it.
  const E = (x) => x?.elem || x?.args?.[0] || T.Any;
  d.elem = { ReversedCollection: () => E(args[0]), Slice: () => E(args[0]), StrideTo: () => args[0], StrideThrough: () => args[0],
    EnumeratedSequence: () => tup([T.Int, E(args[0])], ['offset', 'element']), Zip2Sequence: () => tup([E(args[0]), E(args[1])]),
    Keys: () => args[0], Values: () => args[1], Repeated: () => args[0], UnfoldFirstSequence: () => args[0] }[name]?.() || args[0] || T.Any;
  stdCache.set(k, d);
  return d;
}

function stdCase(idx, name, args, d) {
  return { $c: idx, $n: name, $p: args.length ? args : null, $t: d };
}

export { Trap, Thrown, TRAPS, charCount, characters };
