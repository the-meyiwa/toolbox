// Swift values at run time: type descriptors (Swift's metadata: names,
// equality, hashing, copying, protocol witnesses), the collections with
// copy-on-write value semantics, optionals and existentials, and printing by
// Swift's description rules.
import { INTS, formatFloating, quote, strEq, strCmp, trap, TRAPS, characters } from './core.js';

// ── copying: value types copy when a stored value is read into a new home ──

export const cp = (x) => (x !== null && typeof x === 'object' ? (x.$cp ? x.$cp() : Array.isArray(x) ? x.map(cp) : x) : x);

/** `.some(x)` of an Optional whose payload may itself be nil keeps the layers apart. */
export class Some {
  constructor(v) { this.v = v; }
  $cp() { return new Some(cp(this.v)); }
}

/** An existential container: a value with the type it was stored as (Any, a protocol type). */
export class Ex {
  constructor(v, t) { this.v = v; this.t = t; }
  $cp() { return new Ex(cp(this.v), this.t); }
}

export const some = (x, w) => (w.kind === 'optional' || (w.kind === 'any' && (x === null || x instanceof Some)) ? new Some(x) : x);
export const unsome = (x) => (x instanceof Some ? x.v : x);

export class SArray {
  constructor(b, e) { this.b = b; this.e = e; }
  $cp() { this.b.$shared = true; return new SArray(this.b, this.e); }
  /** The buffer, made this array's own before a write. */
  get w() {
    if (this.b.$shared) this.b = this.b.map(cp);
    return this.b;
  }
  /** The buffer for iteration: later writes to the array copy, so a loop sees the array it started with. */
  get snapshot() { this.b.$shared = true; return this.b; }
}

/** Key a hashable value for a JS Map; equal Swift values share a key. */
export function keyOf(v, d) {
  if (typeof v === 'string') return d && d.kind === 'string' ? v.normalize('NFC') : v.normalize('NFC');
  if (typeof v !== 'object' || v === null) return v;
  return d?.hkey ? d.hkey(v) : v;
}

export class SDict {
  constructor(m, k, v) { this.m = m; this.k = k; this.v = v; }  // m: Map key → [key, value]
  $cp() { this.m.$shared = true; return new SDict(this.m, this.k, this.v); }
  get w() {
    if (this.m.$shared) { const n = new Map(); for (const [h, [k, v]] of this.m) n.set(h, [cp(k), cp(v)]); this.m = n; }
    return this.m;
  }
  get snapshot() { this.m.$shared = true; return this.m; }
  get(k) { const e = this.m.get(keyOf(k, this.k)); return e ? e[1] : undefined; }
}

export class SSet {
  constructor(m, e) { this.m = m; this.e = e; }  // m: Map key → element
  $cp() { this.m.$shared = true; return new SSet(this.m, this.e); }
  get w() {
    if (this.m.$shared) { const n = new Map(); for (const [h, x] of this.m) n.set(h, cp(x)); this.m = n; }
    return this.m;
  }
  get snapshot() { this.m.$shared = true; return this.m; }
}

export class SRange {
  constructor(lo, hi, closed, b) { this.lo = lo; this.hi = hi; this.closed = closed; this.b = b; }
}

// ── type descriptors ────────────────────────────────────────────────────────

const cache = new Map();
const memo = (key, make) => { let d = cache.get(key); if (!d) { d = make(); cache.set(key, d); } return d; };

/**
 * A descriptor answers what Swift's metadata answers: name (as print writes
 * it), qname (as debug output qualifies it), str/dbg (String(describing:) and
 * String(reflecting:)), eq, hkey, lt, and w (protocol witnesses by key).
 */
function desc(fields) {
  const d = { w: Object.create(null), protocols: new Set(), args: [], ...fields };
  if (!d.str) d.str = (v) => d.plain(v);
  if (!d.dbg) d.dbg = (v) => d.plain(v, true);
  return d;
}

const intDesc = (name) => desc({
  kind: 'int', name, qname: `Swift.${name}`, int: INTS[name], plain: (v) => String(v),
  eq: (a, b) => a === b, lt: (a, b) => a < b, hkey: (v) => v,
  protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'Numeric', 'BinaryInteger', 'FixedWidthInteger', 'SignedNumeric', 'AdditiveArithmetic', 'CustomStringConvertible', 'Strideable', ...(name.startsWith('U') ? ['UnsignedInteger'] : ['SignedInteger'])]),
});

export const T = {
  Int: intDesc('Int'), Int8: intDesc('Int8'), Int16: intDesc('Int16'), Int32: intDesc('Int32'), Int64: intDesc('Int64'),
  UInt: intDesc('UInt'), UInt8: intDesc('UInt8'), UInt16: intDesc('UInt16'), UInt32: intDesc('UInt32'), UInt64: intDesc('UInt64'),
  Double: desc({ kind: 'double', name: 'Double', qname: 'Swift.Double', plain: (v) => formatFloating(v), eq: (a, b) => a === b, lt: (a, b) => a < b,
    hkey: (v) => v, protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'Numeric', 'FloatingPoint', 'BinaryFloatingPoint', 'SignedNumeric', 'AdditiveArithmetic', 'CustomStringConvertible', 'Strideable']) }),
  Float: desc({ kind: 'float', name: 'Float', qname: 'Swift.Float', plain: (v) => formatFloating(v, true), eq: (a, b) => a === b, lt: (a, b) => a < b,
    hkey: (v) => v, protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'Numeric', 'FloatingPoint', 'BinaryFloatingPoint', 'SignedNumeric', 'AdditiveArithmetic', 'CustomStringConvertible', 'Strideable']) }),
  Bool: desc({ kind: 'bool', name: 'Bool', qname: 'Swift.Bool', plain: (v) => String(v), eq: (a, b) => a === b, hkey: (v) => v,
    protocols: new Set(['Equatable', 'Hashable', 'CustomStringConvertible']) }),
  String: desc({ kind: 'string', name: 'String', qname: 'Swift.String', plain: (v, dbg) => (dbg ? quote(v) : v), eq: strEq, lt: (a, b) => strCmp(a, b) < 0,
    hkey: (v) => v.normalize('NFC'), protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible', 'Sequence', 'Collection', 'BidirectionalCollection', 'RangeReplaceableCollection', 'StringProtocol']) }),
  Character: desc({ kind: 'char', name: 'Character', qname: 'Swift.Character', plain: (v, dbg) => (dbg ? quote(v) : v), eq: strEq, lt: (a, b) => strCmp(a, b) < 0,
    hkey: (v) => v.normalize('NFC'), protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'CustomStringConvertible']) }),
  Substring: desc({ kind: 'string', name: 'Substring', qname: 'Swift.Substring', plain: (v, dbg) => (dbg ? quote(v) : v), eq: strEq, lt: (a, b) => strCmp(a, b) < 0,
    hkey: (v) => v.normalize('NFC'), protocols: new Set(['Equatable', 'Hashable', 'Comparable', 'Sequence', 'Collection', 'StringProtocol']) }),
  Scalar: desc({ kind: 'scalar', name: 'Scalar', qname: 'Swift.Unicode.Scalar', plain: (v, dbg) => (dbg ? quote(String.fromCodePoint(v)) : String.fromCodePoint(v)),
    eq: (a, b) => a === b, lt: (a, b) => a < b, hkey: (v) => v, protocols: new Set(['Equatable', 'Hashable', 'Comparable']) }),
  Void: desc({ kind: 'tuple', name: '()', qname: '()', plain: () => '()', eq: () => true, lt: () => false, hkey: () => '()', elems: [] }),
  Never: desc({ kind: 'never', name: 'Never', qname: 'Swift.Never', plain: () => '' }),
  Func: desc({ kind: 'func', name: '(Function)', qname: '(Function)', plain: () => '(Function)' }),
  Any: desc({ kind: 'any', name: 'Any', qname: 'Any', plain: (v, dbg) => anyText(v, dbg) }),
};
T.Double.w.description = (v) => formatFloating(v);

function anyText(v, dbg) {
  if (v instanceof Ex) return dbg ? v.t.dbg(v.v) : v.t.str(v.v);
  if (v === null) return 'nil';
  return String(v);
}

/** `Array`, `ArraySlice` or `ContiguousArray` of `e`: one runtime shape, printed under its own name. */
export function arr(e, kind = 'Array') {
  return memo(`A:${kind}:${id(e)}`, () => desc({
    kind: 'array', name: `${kind}<${e.name}>`, qname: `Swift.${kind}<${e.qname}>`, args: [e], elem: e,
    plain: (v, dbg) => {
      const list = `[${v.b.map((x) => e.dbg(x)).join(', ')}]`;
      return dbg && kind !== 'Array' ? `${kind}(${list})` : list;
    },
    eq: (a, b) => a.b.length === b.b.length && a.b.every((x, i) => e.eq(x, b.b[i])),
    hkey: (v) => `[${v.b.map((x) => hk(e, x)).join(',')}]`,
    protocols: new Set(['Sequence', 'Collection', 'BidirectionalCollection', 'RandomAccessCollection', 'MutableCollection', 'RangeReplaceableCollection', 'CustomStringConvertible',
      ...(e.eq ? ['Equatable'] : []), ...(e.hkey ? ['Hashable'] : [])]),
  }));
}

export function dict(k, v) {
  return memo(`D:${id(k)}:${id(v)}`, () => desc({
    kind: 'dict', name: `Dictionary<${k.name}, ${v.name}>`, qname: `Swift.Dictionary<${k.qname}, ${v.qname}>`, args: [k, v], key: k, value: v,
    plain: (d) => (d.m.size ? `[${[...d.m.values()].map(([a, b]) => `${k.dbg(a)}: ${v.dbg(b)}`).join(', ')}]` : '[:]'),
    eq: (a, b) => a.m.size === b.m.size && [...a.m].every(([h, [, x]]) => b.m.has(h) && v.eq(x, b.m.get(h)[1])),
    protocols: new Set(['Sequence', 'Collection', 'CustomStringConvertible', ...(v.eq ? ['Equatable'] : [])]),
  }));
}

export function set(e) {
  return memo(`S:${id(e)}`, () => desc({
    kind: 'set', name: `Set<${e.name}>`, qname: `Swift.Set<${e.qname}>`, args: [e], elem: e,
    str: (s) => `[${[...s.m.values()].map((x) => e.dbg(x)).join(', ')}]`,
    dbg: (s) => `Set([${[...s.m.values()].map((x) => e.dbg(x)).join(', ')}])`,
    eq: (a, b) => a.m.size === b.m.size && [...a.m.keys()].every((h) => b.m.has(h)),
    hkey: (s) => `{${[...s.m.keys()].map(String).sort().join(',')}}`,
    protocols: new Set(['Sequence', 'Collection', 'SetAlgebra', 'Equatable', 'Hashable', 'CustomStringConvertible']),
  }));
}

export function opt(wd) {
  return memo(`O:${id(wd)}`, () => desc({
    kind: 'optional', name: `Optional<${wd.name}>`, qname: `Swift.Optional<${wd.qname}>`, args: [wd], wrapped: wd,
    plain: (v) => (v === null ? 'nil' : `Optional(${wd.dbg(unsome(v))})`),
    eq: (a, b) => (a === null || b === null ? a === b : wd.eq(unsome(a), unsome(b))),
    hkey: (v) => (v === null ? '$nil' : hk(wd, unsome(v))),
    lt: wd.lt ? (a, b) => (a === null ? b !== null : b === null ? false : wd.lt(unsome(a), unsome(b))) : undefined,
    protocols: new Set([...(wd.eq ? ['Equatable'] : []), ...(wd.hkey ? ['Hashable'] : [])]),
  }));
}

export function tup(elems, labels = []) {
  return memo(`U:${elems.map(id).join(',')}:${labels.join(',')}`, () => desc({
    kind: 'tuple', name: `(${elems.map((e, i) => (labels[i] ? `${labels[i]}: ` : '') + e.name).join(', ')})`,
    qname: `(${elems.map((e, i) => (labels[i] ? `${labels[i]}: ` : '') + e.qname).join(', ')})`, elems, labels,
    plain: (v) => `(${v.map((x, i) => (labels[i] ? `${labels[i]}: ` : '') + elems[i].dbg(x)).join(', ')})`,
    eq: (a, b) => a.every((x, i) => elems[i].eq(x, b[i])),
    hkey: (v) => `(${v.map((x, i) => hk(elems[i], x)).join(',')})`,
    lt: (a, b) => { for (let i = 0; i < a.length; i++) { if (elems[i].lt(a[i], b[i])) return true; if (elems[i].lt(b[i], a[i])) return false; } return false; },
  }));
}

export function range(b, closed) {
  const op = closed ? '...' : '..<';
  const kind = closed ? 'ClosedRange' : 'Range';
  return memo(`R:${closed}:${id(b)}`, () => desc({
    kind: 'range', name: `${kind}<${b.name}>`, qname: `Swift.${kind}<${b.qname}>`, args: [b], bound: b, closed,
    str: (r) => `${b.dbg(r.lo)}${op}${b.dbg(r.hi)}`,
    dbg: (r) => `${kind}(${b.dbg(r.lo)}${op}${b.dbg(r.hi)})`,
    eq: (x, y) => b.eq(x.lo, y.lo) && b.eq(x.hi, y.hi),
    hkey: (r) => `${hk(b, r.lo)}${op}${hk(b, r.hi)}`,
    protocols: new Set(['Sequence', 'Collection', 'Equatable', 'Hashable', 'CustomStringConvertible']),
  }));
}

export function meta(inst) {
  return memo(`M:${id(inst)}`, () => desc({ kind: 'meta', name: `${inst.name}.Type`, qname: `${inst.qname}.Type`, inst, plain: (v) => v.name,
    eq: (a, b) => a === b, hkey: (v) => id(v) }));
}

/** An existential type: `any Shape`, `Any`, `any Error`. Values are Ex boxes. */
export function exist(names) {
  const name = names.length ? names.join(' & ') : 'Any';
  return memo(`E:${name}`, () => desc({
    kind: 'any', name, qname: names.length ? names.map((n) => `main.${n}`).join(' & ') : 'Any', names,
    plain: (v, dbg) => anyText(v, dbg),
    eq: (a, b) => a.t.eq ? a.t === b.t && a.t.eq(a.v, b.v) : false,
    hkey: (v) => `${id(v.t)}:${hk(v.t, v.v)}`,
  }));
}

let ids = 0;
const idMap = new WeakMap();
function id(d) { let n = idMap.get(d); if (!n) { n = ++ids; idMap.set(d, n); } return n; }
const hk = (d, x) => (d.hkey ? String(d.hkey(x)) : String(x));

/**
 * A user struct, class or enum. `fields` (name, desc thunk) drive reflection
 * printing; `custom` names the CustomStringConvertible / Debug witnesses.
 */
export function nominal({ kind, name, qname, args = [], fields = () => [], cases = null, custom = {}, protocols = [], w = {}, eq = null, hkey = null, lt = null, cls = null }) {
  const d = desc({ kind, name, qname, args, protocols: new Set(protocols), cls });
  Object.assign(d.w, w);
  d.fields = fields;
  d.cases = cases;
  const reflect = (v, dbg) => {
    const shown = dbg ? d.qname : d.name;
    if (kind === 'class') return d.qname;
    if (kind === 'enum') {
      const c = cases[v.$c];
      const head = dbg ? `${d.qname}.${c.name}` : c.name;
      if (!c.payload?.length) return head;
      const ps = c.payload.map((p, i) => (p.label ? `${p.label}: ` : '') + p.t().dbg(v.$p[i]));
      return `${head}(${ps.join(', ')})`;
    }
    return `${shown}(${fields().map((f) => `${f.name}: ${f.t().dbg(v[f.js])}`).join(', ')})`;
  };
  d.str = (v) => (custom.description ? custom.description(v) : custom.debugDescription ? custom.debugDescription(v) : reflect(v, false));
  d.dbg = (v) => (custom.debugDescription ? custom.debugDescription(v) : custom.description ? custom.description(v) : reflect(v, true));
  if (eq) d.eq = eq;
  if (hkey) d.hkey = hkey;
  if (lt) d.lt = lt;
  return d;
}

// ── printing ────────────────────────────────────────────────────────────────

export const describe = (v, d) => d.str(v);
export const reflecting = (v, d) => d.dbg(v);

/** A Swift range check: `lo...hi` with lo > hi traps. */
export function makeRange(lo, hi, closed, b) {
  if (b.lt ? b.lt(hi, lo) : hi < lo) trap(TRAPS.range);
  return new SRange(lo, hi, closed, b);
}

// ── iteration: every Sequence as a JS iterable of Swift values ───────────────

export function* iterate(v, d) {
  if (v instanceof SArray) { yield* v.snapshot; return; }
  // `1...`: counts up without end, trapping past the bound type's maximum as Swift does.
  if (v?.partial === 'from') {
    const int = d?.args?.[0]?.int || INTS.Int;
    for (let b = BigInt(v.v); ; b++) yield int.from(b);
  }
  if (typeof v === 'string') { yield* characters(v); return; }
  if (v instanceof SRange) {
    const int = d?.bound?.int || INTS.Int;
    if (v.b?.kind === 'char' || typeof v.lo === 'string') throw new Error('a range of characters is not a sequence');
    let i = v.lo;
    const end = v.hi;
    if (typeof i === 'number' && typeof end === 'number') {
      if (v.closed) { for (; i <= end; i++) yield i; } else { for (; i < end; i++) yield i; }
      return;
    }
    for (let b = BigInt(i); v.closed ? b <= BigInt(end) : b < BigInt(end); b++) yield int.from(b);
    return;
  }
  if (v instanceof SDict) { for (const [k, x] of v.snapshot.values()) yield [k, x]; return; }
  if (v instanceof SSet) { yield* v.snapshot.values(); return; }
  if (v instanceof Ex) { yield* iterate(v.v, v.t); return; }
  if (v && typeof v[Symbol.iterator] === 'function') { yield* v; return; }
  // A user Sequence: its own makeIterator().next().
  const it = d.w['Sequence.makeIterator()'](v);
  const box = { v: it };
  const itD = d.iteratorDesc?.() || it?.$t;
  const next = itD?.w?.['IteratorProtocol.next()'] || ((b) => b.v.next(b));
  for (;;) {
    const x = next(box);
    if (x === null) return;
    yield unsome(x);
  }
}

export const eqOf = (d) => d.eq || ((a, b) => a === b);
export { strEq, strCmp };
