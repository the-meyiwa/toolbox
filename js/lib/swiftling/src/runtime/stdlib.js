// The Swift standard library's members, keyed as the code generator names
// them: `Owner.member(labels:)`. Properties take (receiver, descriptor);
// methods take (context, receiver, ...arguments); mutating members take a box
// { v } for the receiver; statics and initializers take (context, ...args).
import { INTS, TRAPS, trap, Trap, parseFloating, characters, charCount, strEq, formatFloating } from './core.js';
import { cp, SArray, SDict, SSet, SRange, Ex, T, arr, dict, set, iterate, keyOf, unsome, some } from './values.js';
import { installFoundation } from './foundation.js';

const seqOf = (v, d) => iterate(v, d);

// Duration keeps attoseconds in an Int128, and traps where that overflows.
const ATTO = 10n ** 18n;
const I128_MAX = (1n << 127n) - 1n, I128_MIN = -(1n << 127n);
const int128 = (b, op) => (b > I128_MAX || b < I128_MIN ? trap(TRAPS.int128(op)) : b);
const attoFrom = (x) => (x >= -(2 ** 127) && x < 2 ** 127 ? BigInt(Math.trunc(x)) : trap(TRAPS.toInt128));
const dur = (atto) => ({ atto });
export const durationOps = {
  '+': (a, b) => dur(int128(a.atto + b.atto, '+')),
  '-': (a, b) => dur(int128(a.atto - b.atto, '-')),
  '*': (a, b, d, rd) => dur(rd?.name === 'Double' ? attoFrom(Number(a.atto) * b) : int128(a.atto * BigInt(b), '*')),
  '/': (a, b, d, rd) => {
    if (rd?.name === 'Duration') return Number(a.atto) / Number(b.atto);
    if (rd?.name === 'Double') return dur(attoFrom(Number(a.atto) / b));
    const n = BigInt(b);
    return n === 0n || (n === -1n && a.atto === I128_MIN) ? trap(TRAPS.int128('/=')) : dur(a.atto / n);
  },
  eq: (a, b) => a.atto === b.atto,
  lt: (a, b) => a.atto < b.atto,
  str: (v) => `${formatFloating(Number(v.atto) / 1e18)} seconds`,
};
const intOf = (d) => d?.int || INTS.Int;
const elemOf = (ctx, fallback = T.Any) => ctx?.S?.elem || ctx?.S?.args?.[0] || fallback;

export function makeStdlib($, io) {
  const S = Object.create(null);
  const def = (keys, f) => { for (const k of [].concat(keys)) S[k] = f; };
  const array = (xs, e) => new SArray(xs, e || T.Any);
  const lt = (d) => (d?.lt ? d.lt : (a, b) => a < b);
  const eq = (d) => (d?.eq ? d.eq : (a, b) => $.eqv(a, b));
  const toList = (v, d) => (v instanceof SArray ? v.b : [...seqOf(v, d)]);
  const resultElem = (ctx, name) => ctx?.g?.[name] || T.Any;

  // ── Duration: the integer factories are exact, the Double ones scale in Double first ──
  const scaled = (unit) => (ctx, x) => dur(ctx.g.T ? int128(BigInt(x) * unit, '*') : attoFrom(x * Number(unit)));
  def('Duration.static.seconds(_:)', scaled(ATTO));
  def('Duration.static.milliseconds(_:)', scaled(10n ** 15n));
  def('Duration.static.microseconds(_:)', scaled(10n ** 12n));
  def('Duration.static.nanoseconds(_:)', scaled(10n ** 9n));
  def('Duration.static.zero', () => dur(0n));
  def('Duration.init(secondsComponent:attosecondsComponent:)', (ctx, s, a) => dur(int128(BigInt(s) * ATTO + BigInt(a), '+')));
  def('Duration.components', (v) => [INTS.Int64.from(v.atto / ATTO), INTS.Int64.from(v.atto % ATTO)]);
  def('Duration.description', (v) => durationOps.str(v));

  // ── printing, traps, input ──
  def('global.fatalError(_:file:line:)', (line, msg = '') => trap(TRAPS.fatal(line, msg)));
  def('global.preconditionFailure(_:file:line:)', (line, msg = '') => trap(TRAPS.precondition(line, msg)));
  def('global.assertionFailure(_:file:line:)', (line, msg = '') => trap(TRAPS.assertion(line, msg)));
  def('global.precondition(_:_:file:line:)', (line, cond, msg = '') => { if (!cond) trap(TRAPS.precondition(line, msg)); });
  def('global.assert(_:_:file:line:)', (line, cond, msg = '') => { if (!cond) trap(TRAPS.assertion(line, msg)); });
  def('global.readLine(strippingNewline:)', (ctx, strip = true) => io.readLine(strip));
  def('global.min(_:_:)', (ctx, a, b) => (lt(ctx.g.T)(b, a) ? b : a));
  def('global.max(_:_:)', (ctx, a, b) => (lt(ctx.g.T)(b, a) ? a : b));
  def('global.min(_:_:_:_:)', (ctx, a, b, c, rest) => [b, c, ...(rest?.b || [])].reduce((m, x) => (lt(ctx.g.T)(x, m) ? x : m), a));
  def('global.max(_:_:_:_:)', (ctx, a, b, c, rest) => [b, c, ...(rest?.b || [])].reduce((m, x) => (lt(ctx.g.T)(m, x) ? x : m), a));
  def('global.abs(_:)', (ctx, x) => {
    const d = ctx.g.T;
    if (d?.int) return lt(d)(x, 0) ? d.int.neg(x) : x;
    return Math.abs(x);
  });
  def('global.swap(_:_:)', (ctx, a, b) => { const t = a.v; a.v = b.v; b.v = t; });
  def('global.zip(_:_:)', (ctx, a, b) => {
    const da = ctx.g.Sequence1, db = ctx.g.Sequence2;
    const out = { desc: null, *[Symbol.iterator]() { const x = seqOf(a, da), y = seqOf(b, db); for (;;) { const p = x.next(), q = y.next(); if (p.done || q.done) return; yield [p.value, q.value]; } } };
    return out;
  });
  S['global.stride(from:to:by:)'] = (ctx, from, to, by) => strideSeq(ctx.g.T, from, to, by, false);
  S['global.stride(from:through:by:)'] = (ctx, from, to, by) => strideSeq(ctx.g.T, from, to, by, true);
  function strideSeq(d, from, to, by, closed) {
    const int = d?.int;
    const add = int ? int.add : (a, b) => a + b;
    const zero = int ? 0 : 0;
    if (by === zero) trap('Swift/Stride.swift:NNN: Fatal error: Stride size must not be zero');
    return {
      *[Symbol.iterator]() {
        let i = from;
        const up = by > 0;
        for (;;) {
          if (up ? (closed ? i > to : i >= to) : (closed ? i < to : i <= to)) return;
          yield i;
          try { i = add(i, by); } catch { return; }
        }
      },
    };
  }
  def('global.repeatElement(_:count:)', (ctx, x, n) => array(Array.from({ length: Number(n) }, () => cp(x)), ctx.g.T));
  def('global.sequence(first:next:)', (ctx, first, next) => ({ *[Symbol.iterator]() { let x = first; while (x !== null) { yield unsome(x); x = next(unsome(x)); } } }));
  // A tree for what the tree has a shape for (scalars, arrays of them); one line for the rest.
  const SCALAR_KINDS = new Set(['int', 'double', 'float', 'bool', 'string', 'char']);
  const hasTree = (d, v) => SCALAR_KINDS.has(d?.kind) || (d?.kind === 'array' && (!v.b.length || v.b.every((x) => hasTree(d.elem, x))));
  const dumpLines = (d, v, depth) => {
    const pad = '  '.repeat(depth);
    if (d.kind !== 'array') return [`${pad}- ${d.dbg(v)}`];
    const n = v.b.length;
    if (!n) return [`${pad}- 0 elements`];
    return [`${pad}▿ ${n} element${n === 1 ? '' : 's'}`, ...v.b.flatMap((x) => dumpLines(d.elem, x, depth + 1))];
  };
  def('global.dump(_:)', (ctx, v) => {
    const d = ctx.g.T;
    io.write(`${(hasTree(d, v) ? dumpLines(d, v, 0) : [`- ${d.dbg(v)}`]).join('\n')}\n`);
    return v;
  });
  def('CustomDebugStringConvertible.debugDescription', (v, d) => (d?.dbg ? d.dbg(v) : String(v)));
  def('global.numericCast(_:)', (ctx, x) => intOf(ctx.g.U).from(x));

  // ── integers ──
  for (const name of Object.keys(INTS)) {
    const I = INTS[name];
    S[`${name}.static.max`] = () => I.max;
    S[`${name}.static.min`] = () => I.min;
    S[`${name}.static.zero`] = () => 0;
    S[`${name}.static.bitWidth`] = () => I.bits;
    S[`${name}.static.random(in:)`] = (d, r) => randomInt(I, r);
  }
  function randomInt(I, r) {
    const lo = BigInt(r.lo), hi = BigInt(r.hi) - (r.closed ? 0n : 1n);
    if (hi < lo) trap('Swift/Integers.swift: Fatal error: Range must not be empty');
    const span = hi - lo + 1n;
    const n = span <= 9007199254740991n ? BigInt(Math.floor(Math.random() * Number(span))) : BigInt(Math.floor(Math.random() * 2 ** 53)) % span;
    return I.from(lo + n);
  }
  def(['BinaryInteger.isMultiple(of:)', 'Int.isMultiple(of:)'], (ctx, a, b) => (b === 0 ? a === 0 : intOf(ctx.S).rem(a, b) === 0));
  def(['BinaryInteger.quotientAndRemainder(dividingBy:)', 'Int.quotientAndRemainder(dividingBy:)'], (ctx, a, b) => [intOf(ctx.S).div(a, b), intOf(ctx.S).rem(a, b)]);
  def(['BinaryInteger.signum()', 'Int.signum()'], (ctx, a) => (a > 0 ? 1 : a < 0 ? -1 : 0));
  def(['BinaryInteger.description', 'Int.description', 'FixedWidthInteger.description'], (v) => String(v));
  def(['BinaryInteger.magnitude', 'Int.magnitude', 'SignedNumeric.magnitude'], (v, d) => (d?.int ? (v < 0 ? INTS.UInt.from(-BigInt(v)) : v) : Math.abs(v)));
  def(['BinaryInteger.nonzeroBitCount', 'FixedWidthInteger.nonzeroBitCount'], (v, d) => { let b = BigInt.asUintN(intOf(d).bits, BigInt(v)); let n = 0; while (b) { n += Number(b & 1n); b >>= 1n; } return n; });
  def(['BinaryInteger.leadingZeroBitCount', 'FixedWidthInteger.leadingZeroBitCount'], (v, d) => { const bits = intOf(d).bits; const b = BigInt.asUintN(bits, BigInt(v)); return b === 0n ? bits : bits - b.toString(2).length; });
  def(['BinaryInteger.trailingZeroBitCount', 'FixedWidthInteger.trailingZeroBitCount'], (v, d) => { const bits = intOf(d).bits; let b = BigInt.asUintN(bits, BigInt(v)); if (b === 0n) return bits; let n = 0; while (!(b & 1n)) { n++; b >>= 1n; } return n; });
  for (const [op, f] of [['adding', 'add'], ['subtracting', 'sub'], ['multiplied', 'mul'], ['divided', 'div']]) {
    const key = op === 'multiplied' || op === 'divided' ? `${op}ReportingOverflow(${op === 'divided' ? 'by' : 'by'}:)` : `${op}ReportingOverflow(_:)`;
    def([`FixedWidthInteger.${key}`, `Int.${key}`], (ctx, a, b) => {
      const I = intOf(ctx.S);
      if (op === 'divided' && (b === 0 || b === 0n)) return [a, true];
      const exact = { add: (x, y) => x + y, sub: (x, y) => x - y, mul: (x, y) => x * y, div: (x, y) => x / y }[f](BigInt(a), BigInt(b));
      const fits = I.exactly(exact);
      return fits === null ? [I.wrap(exact), true] : [fits, false];
    });
  }
  def(['Strideable.advanced(by:)', 'Int.advanced(by:)', 'BinaryInteger.advanced(by:)'], (ctx, a, n) => (ctx.S?.int ? ctx.S.int.add(a, n) : a + n));
  def(['Strideable.distance(to:)', 'Int.distance(to:)', 'BinaryInteger.distance(to:)'], (ctx, a, b) => (ctx.S?.int ? INTS.Int.sub(b, a) : b - a));
  const intInit = (ctx, x, from) => {
    const I = intOf(ctx.S);
    if (typeof x === 'number' && !Number.isInteger(x)) return I.fromDouble(x, from?.name || 'Double');
    if (from && (from.kind === 'double' || from.kind === 'float')) return I.fromDouble(x, from.name);
    return I.from(x);
  };
  for (const name of Object.keys(INTS)) {
    S[`${name}.init(_:)`] = (ctx, x) => {
      if (typeof x === 'string') return intOf(ctx.S).parse(x);
      return intInit(ctx, x, ctx.g?.T || ctx.g?.Source);
    };
    S[`${name}.init(_:radix:)`] = (ctx, s, radix = 10) => intOf(ctx.S).parse(s, Number(radix));
    S[`${name}.init(exactly:)`] = (ctx, x) => (typeof x === 'number' && !Number.isInteger(x) ? null : intOf(ctx.S).exactly(x));
    S[`${name}.init(truncatingIfNeeded:)`] = (ctx, x) => intOf(ctx.S).wrap(BigInt(Math.trunc(Number(x)) === Number(x) ? x : Math.trunc(x)));
    S[`${name}.init(clamping:)`] = (ctx, x) => { const I = intOf(ctx.S); const b = BigInt(x); return b < BigInt(I.min) ? I.min : b > BigInt(I.max) ? I.max : I.from(b); };
    S[`${name}.init()`] = () => 0;
  }
  def(['BinaryInteger.init(_:)', 'FixedWidthInteger.init(_:)'], (ctx, x) => intInit(ctx, x, ctx.g?.T));
  def(['FixedWidthInteger.init(_:radix:)'], (ctx, s, radix = 10) => intOf(ctx.S).parse(s, Number(radix)));
  def(['BinaryInteger.init(exactly:)'], (ctx, x) => (typeof x === 'number' && !Number.isInteger(x) ? null : intOf(ctx.S).exactly(x)));
  def(['BinaryInteger.init(truncatingIfNeeded:)'], (ctx, x) => intOf(ctx.S).wrap(BigInt(x)));
  def(['BinaryInteger.init(clamping:)'], (ctx, x) => { const I = intOf(ctx.S); const b = BigInt(x); return b < BigInt(I.min) ? I.min : b > BigInt(I.max) ? I.max : I.from(b); });

  // ── floating point ──
  const F = (d) => d?.kind === 'float';
  const round32 = (d, x) => (F(d) ? Math.fround(x) : x);
  for (const name of ['Double', 'Float']) {
    const r = (x) => (name === 'Float' ? Math.fround(x) : x);
    S[`${name}.static.pi`] = () => (name === 'Float' ? 3.1415925025939941 : Math.PI);
    S[`${name}.static.infinity`] = () => Infinity;
    S[`${name}.static.nan`] = () => NaN;
    S[`${name}.static.greatestFiniteMagnitude`] = () => (name === 'Float' ? 3.4028234663852886e38 : Number.MAX_VALUE);
    S[`${name}.static.leastNonzeroMagnitude`] = () => (name === 'Float' ? 1.401298464324817e-45 : 5e-324);
    S[`${name}.static.ulpOfOne`] = () => (name === 'Float' ? 1.1920928955078125e-7 : Number.EPSILON);
    S[`${name}.static.zero`] = () => 0;
    S[`${name}.static.random(in:)`] = (d, rg) => r(rg.lo + Math.random() * (rg.hi - rg.lo));
    S[`${name}.init(_:)`] = (ctx, x) => (typeof x === 'string' ? parseFloating(x, name === 'Float') : r(Number(x)));
    S[`${name}.init()`] = () => 0;
    S[`${name}.init(exactly:)`] = (ctx, x) => { const n = Number(x); return BigInt(Math.trunc(n)) === BigInt(x) ? r(n) : null; };
  }
  def(['FloatingPoint.rounded()', 'Double.rounded()', 'Float.rounded()'], (ctx, x) => roundRule(x, 'toNearestOrAwayFromZero'));
  def(['FloatingPoint.rounded(_:)', 'Double.rounded(_:)', 'Float.rounded(_:)'], (ctx, x, rule) => roundRule(x, ruleName(rule)));
  def(['FloatingPoint.round()', 'Double.round()'], (ctx, b) => { b.v = roundRule(b.v, 'toNearestOrAwayFromZero'); });
  def(['FloatingPoint.round(_:)', 'Double.round(_:)'], (ctx, b, rule) => { b.v = roundRule(b.v, ruleName(rule)); });
  function ruleName(rule) { return rule?.$n || 'toNearestOrAwayFromZero'; }
  function roundRule(x, rule) {
    switch (rule) {
      case 'up': return Math.ceil(x);
      case 'down': return Math.floor(x);
      case 'towardZero': return Math.trunc(x);
      case 'awayFromZero': return x < 0 ? Math.floor(x) : Math.ceil(x);
      case 'toNearestOrEven': { const f = Math.floor(x), d = x - f; if (d === 0.5) return f % 2 === 0 ? f : f + 1; return Math.round(x); }
      default: return x < 0 ? -Math.round(-x) : Math.round(x) === x + 0.5 && x % 1 !== 0.5 ? Math.round(x) : Math.sign(x) * Math.round(Math.abs(x));
    }
  }
  def(['FloatingPoint.squareRoot()', 'Double.squareRoot()', 'Float.squareRoot()'], (ctx, x) => round32(ctx.S, Math.sqrt(x)));
  def(['FloatingPoint.truncatingRemainder(dividingBy:)', 'Double.truncatingRemainder(dividingBy:)'], (ctx, a, b) => round32(ctx.S, a % b));
  def(['FloatingPoint.remainder(dividingBy:)', 'Double.remainder(dividingBy:)'], (ctx, a, b) => round32(ctx.S, a - b * roundRule(a / b, 'toNearestOrEven')));
  def(['FloatingPoint.isNaN', 'Double.isNaN'], (v) => Number.isNaN(v));
  def(['FloatingPoint.isInfinite', 'Double.isInfinite'], (v) => v === Infinity || v === -Infinity);
  def(['FloatingPoint.isFinite', 'Double.isFinite'], (v) => Number.isFinite(v));
  def(['FloatingPoint.isZero', 'Double.isZero'], (v) => v === 0);
  def(['FloatingPoint.magnitude', 'Double.magnitude'], (v) => Math.abs(v));
  def(['FloatingPoint.description', 'Double.description', 'Float.description', 'CustomStringConvertible.description'], (v, d) => (d?.str ? d.str(v) : String(v)));
  def(['FloatingPoint.ulp', 'Double.ulp'], (v) => { const a = Math.abs(v); if (!Number.isFinite(a)) return NaN; const e = Math.floor(Math.log2(a || 5e-324)); return 2 ** Math.max(e - 52, -1074); });

  // ── Bool ──
  def('Bool.toggle()', (ctx, b) => { b.v = !b.v; });
  def('Bool.static.random()', () => Math.random() < 0.5);
  def('Bool.init(_:)', (ctx, s) => (s === 'true' ? true : s === 'false' ? false : null));
  def('Bool.description', (v) => String(v));

  // ── String and Character ──
  const chars = (s) => characters(s);
  def(['String.count', 'StringProtocol.count', 'Substring.count'], (v) => charCount(v));
  def(['String.isEmpty', 'StringProtocol.isEmpty', 'Substring.isEmpty'], (v) => v.length === 0);
  def(['String.first', 'Substring.first'], (v) => (v.length ? chars(v)[0] : null));
  def(['String.last', 'Substring.last'], (v) => { const c = chars(v); return c.length ? c[c.length - 1] : null; });
  def(['String.description', 'Substring.description', 'Character.description', 'StringProtocol.description'], (v) => v);
  def(['String.uppercased()', 'StringProtocol.uppercased()', 'Character.uppercased()', 'Substring.uppercased()'], (ctx, v) => v.toUpperCase());
  def(['String.lowercased()', 'StringProtocol.lowercased()', 'Character.lowercased()', 'Substring.lowercased()'], (ctx, v) => v.toLowerCase());
  def(['String.hasPrefix(_:)', 'StringProtocol.hasPrefix(_:)', 'Substring.hasPrefix(_:)'], (ctx, v, p) => v.normalize('NFC').startsWith(p.normalize('NFC')));
  def(['String.hasSuffix(_:)', 'StringProtocol.hasSuffix(_:)', 'Substring.hasSuffix(_:)'], (ctx, v, p) => v.normalize('NFC').endsWith(p.normalize('NFC')));
  def(['String.contains(_:)', 'StringProtocol.contains(_:)', 'Substring.contains(_:)'], (ctx, v, x) => (x.length === 0 ? true : v.normalize('NFC').includes(x.normalize('NFC'))));
  def(['String.init()', 'Substring.init()'], () => '');
  def('String.init(repeating:count:)', (ctx, s, n) => { if (n < 0) trap("Swift/String.swift: Fatal error: Negative count not allowed"); return s.repeat(Number(n)); });
  def(['String.init(_:)', 'Substring.init(_:)'], (ctx, x) => stringOf(x, ctx.g?.T || ctx.g?.S || ctx.g?.Subject));
  def('String.init(describing:)', (ctx, x) => (ctx.g.Subject || runtimeT(x)).str(x));
  def('String.init(reflecting:)', (ctx, x) => (ctx.g.Subject || runtimeT(x)).dbg(x));
  def('String.init(_:radix:uppercase:)', (ctx, x, radix = 10, upper = false) => { const s = BigInt(x).toString(Number(radix)); return upper ? s.toUpperCase() : s; });
  def('String.init(_:radix:)', (ctx, x, radix = 10) => BigInt(x).toString(Number(radix)));
  function stringOf(x, d) {
    if (typeof x === 'string') return x;
    if (x instanceof SArray) return x.b.join('');
    if (d?.str) return d.str(x);
    return typeof x === 'object' && x !== null && !(x instanceof SArray) ? [...seqOf(x, d)].join('') : String(x);
  }
  const runtimeT = (x) => (typeof x === 'number' ? (Number.isInteger(x) ? T.Int : T.Double) : typeof x === 'string' ? T.String : typeof x === 'boolean' ? T.Bool : x?.$t || T.Any);
  def(['String.append(_:)', 'String.append(contentsOf:)', 'Substring.append(_:)'], (ctx, b, s) => { b.v += typeof s === 'string' ? s : [...seqOf(s, ctx.g?.S)].join(''); });
  def('String.insert(_:at:)', (ctx, b, c, i) => { checkIdx(b.v, i, false); b.v = b.v.slice(0, i) + c + b.v.slice(i); });
  def('String.insert(contentsOf:at:)', (ctx, b, c, i) => { b.v = b.v.slice(0, i) + stringOf(c) + b.v.slice(i); });
  def('String.remove(at:)', (ctx, b, i) => { checkIdx(b.v, i, true); const c = charAt(b.v, i); b.v = b.v.slice(0, i) + b.v.slice(i + c.length); return c; });
  def(['String.removeLast()', 'RangeReplaceableCollection.removeLast()'], (ctx, b) => {
    if (typeof b.v === 'string') { const c = chars(b.v); if (!c.length) trap(TRAPS.removeLast); const x = c.pop(); b.v = c.join(''); return x; }
    return S['Array.removeLast()'](ctx, b);
  });
  def(['String.removeFirst()', 'RangeReplaceableCollection.removeFirst()'], (ctx, b) => {
    if (typeof b.v === 'string') { const c = chars(b.v); if (!c.length) trap(TRAPS.removeFirst); const x = c.shift(); b.v = c.join(''); return x; }
    return S['Array.removeFirst()'](ctx, b);
  });
  def('String.removeAll()', (ctx, b) => { b.v = ''; });
  def(['String.reversed()', 'BidirectionalCollection.reversed()'], (ctx, v) => (typeof v === 'string' ? array(chars(v).reverse(), T.Character) : S['Sequence.reversed()'](ctx, v)));
  def(['String.split(separator:maxSplits:omittingEmptySubsequences:)', 'Substring.split(separator:maxSplits:omittingEmptySubsequences:)'], (ctx, v, sep, max = INTS.Int.max, omit = true) => {
    if (typeof v !== 'string') return S['Sequence.split(separator:maxSplits:omittingEmptySubsequences:)'](ctx, v, sep, max, omit);
    const cs = chars(v);
    const out = [];
    let cur = [];
    for (const c of cs) {
      if (strEq(c, sep) && out.length < max) { if (!(omit && !cur.length)) out.push(cur.join('')); cur = []; }
      else cur.push(c);
    }
    if (!(omit && !cur.length)) out.push(cur.join(''));
    return array(out, T.Substring);
  });
  def('String.utf8', (v) => array([...new TextEncoder().encode(v)], T.UInt8));
  def('String.utf16', (v) => array([...v].flatMap((c) => { const u = []; for (let i = 0; i < c.length; i++) u.push(c.charCodeAt(i)); return u; }), T.UInt16));
  def('String.unicodeScalars', (v) => array([...v].map((c) => c.codePointAt(0)), T.Scalar));
  def('String.startIndex', () => 0);
  def('String.endIndex', (v) => v.length);
  def('String.indices', (v) => array(indicesOf(v), T.Int));
  function indicesOf(s) { const out = []; let i = 0; for (const c of chars(s)) { out.push(i); i += c.length; } return out; }
  function charAt(s, i) { const r = s.slice(i); return chars(r)[0] || ''; }
  function checkIdx(s, i, needChar) { if (i < 0 || i > s.length || (needChar && i === s.length)) trap(TRAPS.stringIndex); }
  def(['String.index(_:offsetBy:)', 'BidirectionalCollection.index(_:offsetBy:)', 'Collection.index(_:offsetBy:)'], (ctx, v, i, n) => {
    if (typeof v !== 'string') return i + n;
    const idx = [...indicesOf(v), v.length];
    const at = idx.indexOf(i);
    const j = at + Number(n);
    if (at < 0 || j < 0 || j >= idx.length) trap(TRAPS.stringIndex);
    return idx[j];
  });
  def(['String.index(_:offsetBy:limitedBy:)', 'Collection.index(_:offsetBy:limitedBy:)'], (ctx, v, i, n, limit) => {
    if (typeof v !== 'string') { const j = i + n; return n >= 0 ? (i <= limit && j > limit ? null : j) : (i >= limit && j < limit ? null : j); }
    const idx = [...indicesOf(v), v.length];
    const j = idx.indexOf(i) + Number(n);
    const lj = idx.indexOf(limit);
    if (n >= 0 ? j > lj && idx.indexOf(i) <= lj : j < lj && idx.indexOf(i) >= lj) return null;
    return idx[j] ?? null;
  });
  def(['String.index(after:)', 'Collection.index(after:)', 'BidirectionalCollection.index(after:)'], (ctx, v, i) => (typeof v === 'string' ? (i >= v.length ? trap(TRAPS.stringIndex) : i + charAt(v, i).length) : i + 1));
  def(['String.index(before:)', 'BidirectionalCollection.index(before:)'], (ctx, v, i) => {
    if (typeof v !== 'string') return i - 1;
    const idx = indicesOf(v);
    const k = idx.indexOf(i === v.length ? v.length : i);
    if (i === v.length) { if (!idx.length) trap(TRAPS.stringIndex); return idx[idx.length - 1]; }
    if (k <= 0) trap(TRAPS.stringIndex);
    return idx[k - 1];
  });
  def(['String.distance(from:to:)', 'Collection.distance(from:to:)'], (ctx, v, a, b) => (typeof v === 'string' ? charCount(v.slice(Math.min(a, b), Math.max(a, b))) * (b < a ? -1 : 1) : b - a));
  def(['String.firstIndex(of:)', 'Collection.firstIndex(of:)'], (ctx, v, x) => {
    if (typeof v !== 'string') return S['Array.firstIndex(of:)'](ctx, v, x);
    let i = 0;
    for (const c of chars(v)) { if (strEq(c, x)) return i; i += c.length; }
    return null;
  });
  def(['String.lastIndex(of:)', 'BidirectionalCollection.lastIndex(of:)'], (ctx, v, x) => {
    if (typeof v !== 'string') return S['Array.lastIndex(of:)'](ctx, v, x);
    let found = null, i = 0;
    for (const c of chars(v)) { if (strEq(c, x)) found = i; i += c.length; }
    return found;
  });
  // Characters.
  const isLetter = (c) => /^\p{L}/u.test(c);
  def('Character.isLetter', (c) => isLetter(c));
  def('Character.isNumber', (c) => /^\p{N}/u.test(c));
  def('Character.isWholeNumber', (c) => /^\p{Nd}$/u.test(c) || /^[¼-¾]$/.test(c) === false && /^\p{N}$/u.test(c) && !Number.isNaN(Number(c)));
  def('Character.isWhitespace', (c) => /^\s$/u.test(c) || c === '\r\n');
  def('Character.isNewline', (c) => /^[\n\r\u000B\u000C\u0085\u2028\u2029]$/.test(c) || c === '\r\n');
  def('Character.isUppercase', (c) => c !== c.toLowerCase() && c === c.toUpperCase());
  def('Character.isLowercase', (c) => c !== c.toUpperCase() && c === c.toLowerCase());
  def('Character.isPunctuation', (c) => /^\p{P}/u.test(c));
  def('Character.isSymbol', (c) => /^\p{S}/u.test(c));
  def('Character.isCased', (c) => c.toUpperCase() !== c.toLowerCase());
  def('Character.isASCII', (c) => /^[\x00-\x7f]+$/.test(c));
  def('Character.isHexDigit', (c) => /^[0-9a-fA-F]$/.test(c));
  def('Character.isLetterOrNumber', (c) => /^[\p{L}\p{N}]/u.test(c));
  def('Character.asciiValue', (c) => (c === '\r\n' ? 10 : /^[\x00-\x7f]$/.test(c) ? c.charCodeAt(0) : null));
  def('Character.wholeNumberValue', (c) => (/^[0-9]$/.test(c) ? Number(c) : /^\p{Nd}$/u.test(c) ? Number(c.normalize('NFKD')) || null : null));
  def('Character.hexDigitValue', (c) => (/^[0-9a-fA-F]$/.test(c) ? parseInt(c, 16) : null));
  def('Character.unicodeScalars', (c) => array([...c].map((x) => x.codePointAt(0)), T.Scalar));
  def('Character.utf8', (c) => array([...new TextEncoder().encode(c)], T.UInt8));
  def('Character.init(_:)', (ctx, x) => (typeof x === 'number' ? String.fromCodePoint(x) : x));
  def('Scalar.value', (v) => v);
  def('Scalar.properties', (v) => ({ v }));
  def('Scalar.isASCII', (v) => v < 128);
  def('Scalar.init(_:)', (ctx, x) => (typeof x === 'string' ? x.codePointAt(0) : x));
  def('Scalar.description', (v) => String.fromCodePoint(v));

  // ── Array ──
  def(['Array.count', 'Collection.count', 'ArraySlice.count'], (v, d) => (v instanceof SArray ? v.b.length : v instanceof SDict || v instanceof SSet ? v.m.size : typeof v === 'string' ? charCount(v) : v instanceof SRange ? rangeCount(v) : [...seqOf(v, d)].length));
  def(['Array.isEmpty', 'Collection.isEmpty', 'ArraySlice.isEmpty'], (v, d) => (v instanceof SArray ? v.b.length === 0 : v instanceof SDict || v instanceof SSet ? v.m.size === 0 : typeof v === 'string' ? v.length === 0 : v instanceof SRange ? rangeCount(v) === 0 : seqOf(v, d).next().done));
  def(['Array.first', 'Collection.first', 'ArraySlice.first'], (v, d) => {
    if (v instanceof SArray) return v.b.length ? some(v.b[0], v.e) : null;
    if (typeof v === 'string') return v.length ? chars(v)[0] : null;
    const it = seqOf(v, d).next();
    return it.done ? null : some(it.value, elemFromDesc(d));
  });
  def(['Array.last', 'BidirectionalCollection.last', 'ArraySlice.last'], (v, d) => {
    if (v instanceof SArray) return v.b.length ? some(v.b[v.b.length - 1], v.e) : null;
    if (typeof v === 'string') { const c = chars(v); return c.length ? c[c.length - 1] : null; }
    const xs = [...seqOf(v, d)];
    return xs.length ? some(xs[xs.length - 1], elemFromDesc(d)) : null;
  });
  function elemFromDesc(d) { return d?.elem || d?.bound || d?.args?.[0] || T.Any; }
  function rangeCount(r) { const n = Number(r.hi) - Number(r.lo) + (r.closed ? 1 : 0); return n < 0 ? 0 : n; }
  def(['Array.startIndex', 'Collection.startIndex', 'ArraySlice.startIndex'], (v) => (v instanceof SArray ? v.off || 0 : v instanceof SRange ? v.lo : 0));
  def(['Array.endIndex', 'Collection.endIndex', 'ArraySlice.endIndex'], (v) => (v instanceof SArray ? (v.off || 0) + v.b.length : v instanceof SRange ? (v.closed ? v.hi + 1 : v.hi) : typeof v === 'string' ? v.length : 0));
  def(['Array.indices', 'Collection.indices', 'ArraySlice.indices'], (v) => {
    if (typeof v === 'string') return array(indicesOf(v), T.Int);
    const o = v.off || 0;
    return new SRange(o, o + (v instanceof SArray ? v.b.length : rangeCount(v)), false, T.Int);
  });
  def('Array.capacity', (v) => v.b.length);
  def(['Array.init()', 'ArraySlice.init()', 'Array.init(arrayLiteral:)'], (ctx, xs) => array(xs ? xs.b : [], elemOf(ctx)));
  def('Array.init(_:)', (ctx, s) => array(toList(s, ctx.g.S).map(cp), elemOf(ctx)));
  def('Array.init(repeating:count:)', (ctx, x, n) => { if (n < 0) trap(TRAPS.negativeCount); return array(Array.from({ length: Number(n) }, () => cp(x)), elemOf(ctx)); });
  def(['Array.append(_:)', 'RangeReplaceableCollection.append(_:)'], (ctx, b, x) => {
    if (typeof b.v === 'string') { b.v += x; return; }
    b.v.w.push(x);
  });
  def(['Array.append(contentsOf:)', 'RangeReplaceableCollection.append(contentsOf:)'], (ctx, b, xs) => {
    if (typeof b.v === 'string') { b.v += stringOf(xs, ctx.g?.S); return; }
    const add = toList(xs, ctx.g.S).map(cp);
    const w = b.v.w;
    for (const x of add) w.push(x);
  });
  S['Array.appendAll'] = (a, xs) => { const add = toList(xs).map(cp); const w = a.w; for (const x of add) w.push(x); return a; };
  const bounds = (a, i, allowEnd = false) => { const n = a.b.length; if (i < 0 || i > n || (!allowEnd && i === n)) trap(TRAPS.index); };
  def(['Array.insert(_:at:)', 'RangeReplaceableCollection.insert(_:at:)'], (ctx, b, x, i) => { if (typeof b.v === 'string') return S['String.insert(_:at:)'](ctx, b, x, i); bounds(b.v, i, true); b.v.w.splice(i, 0, x); });
  def('Array.insert(contentsOf:at:)', (ctx, b, xs, i) => { bounds(b.v, i, true); b.v.w.splice(i, 0, ...toList(xs).map(cp)); });
  def(['Array.remove(at:)', 'RangeReplaceableCollection.remove(at:)'], (ctx, b, i) => {
    if (typeof b.v === 'string') return S['String.remove(at:)'](ctx, b, i);
    if (i < 0 || i >= b.v.b.length) trap(TRAPS.index);
    return b.v.w.splice(i, 1)[0];
  });
  S['Array.removeFirst()'] = (ctx, b) => { if (!b.v.b.length) trap(TRAPS.removeFirst); return b.v.w.shift(); };
  S['Array.removeLast()'] = (ctx, b) => { if (!b.v.b.length) trap(TRAPS.removeLast); return b.v.w.pop(); };
  def(['Array.removeFirst(_:)', 'RangeReplaceableCollection.removeFirst(_:)'], (ctx, b, n) => {
    if (typeof b.v === 'string') { const c = chars(b.v); if (n > c.length) trap(TRAPS.removeFirst); b.v = c.slice(n).join(''); return; }
    if (n > b.v.b.length) trap("Swift/RangeReplaceableCollection.swift:643: Fatal error: Can't remove more items from a collection than it has"); b.v.w.splice(0, n);
  });
  def(['Array.removeLast(_:)', 'RangeReplaceableCollection.removeLast(_:)'], (ctx, b, n) => {
    if (typeof b.v === 'string') { const c = chars(b.v); b.v = c.slice(0, c.length - n).join(''); return; }
    if (n > b.v.b.length) trap("Swift/RangeReplaceableCollection.swift:888: Fatal error: Can't remove more items from a collection than it contains"); b.v.w.splice(b.v.b.length - n, n);
  });
  // ── OptionSet: bits of rawValue, read and rebuilt through the type's own witnesses ──
  const bits = (d) => {
    const get = d?.w?.['RawRepresentable.rawValue'];
    const make = d?.w?.['RawRepresentable.init(rawValue:)'] || d?.w?.['OptionSet.init(rawValue:)'];
    const canon = (b) => (b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b);
    return { raw: (v) => BigInt(get ? get(v) : v), make: (b) => (make ? make(canon(b)) : canon(b)) };
  };
  const optOp = (f) => (ctx, a, b) => { const o = bits(ctx.S); return o.make(f(o.raw(a), o.raw(b))); };
  const optForm = (f) => (ctx, box, b) => { const o = bits(ctx.S); box.v = o.make(f(o.raw(box.v), o.raw(b))); };
  def(['OptionSet.init()'], (ctx) => bits(ctx.S).make(0n));
  def('OptionSet.init(arrayLiteral:)', (ctx, xs) => { const o = bits(ctx.S); return o.make((xs.b || xs).reduce((acc, x) => acc | o.raw(x), 0n)); });
  def('OptionSet.contains(_:)', (ctx, v, m) => { const o = bits(ctx.S), x = o.raw(m); return (o.raw(v) & x) === x; });
  def('OptionSet.union(_:)', optOp((a, b) => a | b));
  def('OptionSet.intersection(_:)', optOp((a, b) => a & b));
  def('OptionSet.symmetricDifference(_:)', optOp((a, b) => a ^ b));
  def('OptionSet.formUnion(_:)', optForm((a, b) => a | b));
  def('OptionSet.formIntersection(_:)', optForm((a, b) => a & b));
  def('OptionSet.formSymmetricDifference(_:)', optForm((a, b) => a ^ b));
  def('OptionSet.insert(_:)', (ctx, box, m) => {
    const o = bits(ctx.S), x = o.raw(m), had = (o.raw(box.v) & x) === x;
    if (had) return [false, o.make(o.raw(box.v) & x)];
    box.v = o.make(o.raw(box.v) | x);
    return [true, m];
  });
  def('OptionSet.remove(_:)', (ctx, box, m) => {
    const o = bits(ctx.S), common = o.raw(box.v) & o.raw(m);
    if (common === 0n) return null;
    box.v = o.make(o.raw(box.v) & ~common);
    return o.make(common);
  });
  // SetAlgebra's defaults: bit arithmetic for an OptionSet, the set's own operation for a Set.
  const onSet = (name, f) => (ctx, a, ...r) => (a instanceof SSet || a?.v instanceof SSet ? S[`Set.${name}`](ctx, a, ...r) : f(ctx, a, ...r));
  def('SetAlgebra.subtracting(_:)', onSet('subtracting(_:)', optOp((a, b) => a & ~b)));
  def('SetAlgebra.subtract(_:)', onSet('subtract(_:)', optForm((a, b) => a & ~b)));
  def('SetAlgebra.isSubset(of:)', onSet('isSubset(of:)', (ctx, a, b) => { const o = bits(ctx.S); return (o.raw(a) & o.raw(b)) === o.raw(a); }));
  def('SetAlgebra.isSuperset(of:)', onSet('isSuperset(of:)', (ctx, a, b) => { const o = bits(ctx.S); return (o.raw(a) & o.raw(b)) === o.raw(b); }));
  def('SetAlgebra.isDisjoint(with:)', onSet('isDisjoint(with:)', (ctx, a, b) => { const o = bits(ctx.S); return (o.raw(a) & o.raw(b)) === 0n; }));
  def('SetAlgebra.isEmpty', (v, d) => (v instanceof SSet ? v.m.size === 0 : bits(d).raw(v) === 0n));
  def('SetAlgebra.init(arrayLiteral:)', (ctx, xs) => S['OptionSet.init(arrayLiteral:)'](ctx, xs));

  // AnyIterator: a closure (or another iterator) behind `next()`, iterable as a Sequence too.
  const anyIterator = (next) => ({ next, $iter: true, *[Symbol.iterator]() { for (let x = next(); x !== null; x = next()) yield unsome(x); } });
  def('AnyIterator.init(_:)', (ctx, base) => {
    if (typeof base === 'function') return anyIterator(() => base());
    const box = { v: base };
    const f = base?.$t?.w?.['IteratorProtocol.next()'] || ctx.g?.I?.w?.['IteratorProtocol.next()'];
    return anyIterator(f ? () => f(box) : () => base.next(box));
  });
  def('AnyIterator.next()', (ctx, v) => v.next());
  // The standard library's bidirectional partition: scan in from both ends, swapping misplaced pairs.
  def(['MutableCollection.partition(by:)', 'Array.partition(by:)'], (ctx, box, belongs) => {
    const a = box.v.w;
    let lo = 0, hi = a.length;
    for (;;) {
      for (;;) { if (lo === hi) return lo; if (belongs(a[lo])) break; lo++; }
      for (;;) { hi--; if (lo === hi) return lo; if (!belongs(a[hi])) break; }
      [a[lo], a[hi]] = [a[hi], a[lo]];
      lo++;
    }
  });

  // Capacity is storage, not behaviour: nothing a program prints depends on it.
  def(['Array.reserveCapacity(_:)', 'RangeReplaceableCollection.reserveCapacity(_:)', 'Dictionary.reserveCapacity(_:)', 'Set.reserveCapacity(_:)', 'String.reserveCapacity(_:)'], () => {});
  def(['Array.removeAll(keepingCapacity:)', 'RangeReplaceableCollection.removeAll(keepingCapacity:)'], (ctx, b) => {
    if (typeof b.v === 'string') { b.v = ''; return; }
    if (b.v instanceof SDict || b.v instanceof SSet) { b.v.m = new Map(); return; }
    b.v.b = [];
  });
  def(['Array.removeAll(where:)', 'RangeReplaceableCollection.removeAll(where:)', 'Collection.removeAll(where:)'], (ctx, b, f) => {
    if (typeof b.v === 'string') { b.v = chars(b.v).filter((c) => !f(c)).join(''); return; }
    const keep = b.v.b.filter((x) => !f(x));
    b.v.b = keep;
  });
  def(['Array.popLast()', 'Collection.popLast()', 'BidirectionalCollection.popLast()'], (ctx, b) => {
    if (typeof b.v === 'string') { if (!b.v.length) return null; const c = chars(b.v); const x = c.pop(); b.v = c.join(''); return x; }
    return b.v.b.length ? some(b.v.w.pop(), b.v.e) : null;
  });
  def(['Array.popFirst()', 'Collection.popFirst()'], (ctx, b) => (b.v.b.length ? some(b.v.w.shift(), b.v.e) : null));
  def(['MutableCollection.swapAt(_:_:)', 'Array.swapAt(_:_:)'], (ctx, b, i, j) => { const w = b.v.w; bounds(b.v, i); bounds(b.v, j); [w[i], w[j]] = [w[j], w[i]]; });
  def(['MutableCollection.reverse()', 'Array.reverse()'], (ctx, b) => { b.v.w.reverse(); });
  def(['MutableCollection.sort()', 'Array.sort()'], (ctx, b) => { const e = b.v.e; b.v.w.sort(cmpOf(e)); });
  def(['MutableCollection.sort(by:)', 'Array.sort(by:)'], (ctx, b, f) => { b.v.w.sort((x, y) => (f(x, y) ? -1 : f(y, x) ? 1 : 0)); });
  def(['MutableCollection.shuffle()', 'Array.shuffle()'], (ctx, b) => { const w = b.v.w; for (let i = w.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [w[i], w[j]] = [w[j], w[i]]; } });
  const cmpOf = (d) => { const l = lt(d); return (a, b) => (l(a, b) ? -1 : l(b, a) ? 1 : 0); };
  def(['Array.dropFirst(_:)', 'Sequence.dropFirst(_:)', 'Collection.dropFirst(_:)'], (ctx, v, k = 1) => slice(v, ctx, Number(k), null));
  def(['Array.dropLast(_:)', 'Sequence.dropLast(_:)', 'Collection.dropLast(_:)'], (ctx, v, k = 1) => slice(v, ctx, 0, -Number(k) || null, true));
  def(['Array.prefix(_:)', 'Sequence.prefix(_:)', 'Collection.prefix(_:)'], (ctx, v, k) => slice(v, ctx, 0, Number(k), false, true));
  def(['Array.suffix(_:)', 'Sequence.suffix(_:)', 'Collection.suffix(_:)'], (ctx, v, k) => slice(v, ctx, -Number(k), null, false, false, true));
  function slice(v, ctx, from, to, dropLast = false, prefix = false, suffix = false) {
    if (from < 0 && !suffix) trap('Swift/Collection.swift: Fatal error: Can\'t drop a negative number of elements from a collection');
    if (typeof v === 'string') {
      const c = chars(v);
      const n = c.length;
      if (suffix) return c.slice(Math.max(0, n + from)).join('');
      if (prefix) return c.slice(0, Math.max(0, to)).join('');
      if (dropLast) return c.slice(0, to === null ? n : Math.max(0, n + to)).join('');
      return c.slice(from).join('');
    }
    if (prefix && !(v instanceof SArray)) {
      const out = [];
      if (to > 0) for (const x of seqOf(v, ctx.S)) { out.push(x); if (out.length >= to) break; }
      return array(out, elemFromDesc(ctx.S) || T.Any);
    }
    const xs = toList(v, ctx.S);
    const n = xs.length;
    let out;
    if (suffix) out = xs.slice(Math.max(0, n + from));
    else if (prefix) out = xs.slice(0, Math.max(0, to));
    else if (dropLast) out = xs.slice(0, to === null ? n : Math.max(0, n + to));
    else out = xs.slice(from);
    const a = array(out.map(cp), v.e || elemOf(ctx));
    if (v instanceof SArray && !prefix && !dropLast) a.off = (v.off || 0) + (suffix ? Math.max(0, n + from) : from);
    else if (v instanceof SArray) a.off = v.off || 0;
    return a;
  }
  def(['Array.+(_:_:)', 'RangeReplaceableCollection.+(_:_:)'], (ctx, a, b) => array([...toList(a), ...toList(b)].map(cp), a.e || b.e));
  def('Array.==(_:_:)', (ctx, a, b) => arr(a.e).eq(a, b));

  // ── Sequence and Collection algorithms ──
  const sd = (ctx) => ctx?.S;
  def(['Sequence.map(_:)', 'Collection.map(_:)'], (ctx, v, f) => array(toList(v, sd(ctx)).map((x) => f(x)), resultElem(ctx, 'T')));
  def('Sequence.compactMap(_:)', (ctx, v, f) => array(toList(v, sd(ctx)).map((x) => f(x)).filter((x) => x !== null).map(unsome), resultElem(ctx, 'ElementOfResult')));
  def('Sequence.flatMap(_:)', (ctx, v, f) => {
    const out = [];
    for (const x of toList(v, sd(ctx))) for (const y of seqOf(f(x), ctx.g.SegmentOfResult)) out.push(y);
    return array(out, ctx.g.SegmentOfResult?.elem || T.Any);
  });
  def(['Sequence.filter(_:)'], (ctx, v, f) => array(toList(v, sd(ctx)).filter((x) => f(x)).map(cp), elemFromDesc(sd(ctx)) || T.Any));
  def(['RangeReplaceableCollection.filter(_:)', 'Dictionary.filter(_:)', 'Set.filter(_:)'], (ctx, v, f) => {
    if (typeof v === 'string') return chars(v).filter((c) => f(c)).join('');
    if (v instanceof SDict) { const m = new Map(); for (const [h, [k, x]] of v.m) if (f([k, x])) m.set(h, [cp(k), cp(x)]); return new SDict(m, v.k, v.v); }
    if (v instanceof SSet) { const m = new Map(); for (const [h, x] of v.m) if (f(x)) m.set(h, x); return new SSet(m, v.e); }
    return array(toList(v, sd(ctx)).filter((x) => f(x)).map(cp), v.e || elemOf(ctx));
  });
  def('Sequence.reduce(_:_:)', (ctx, v, init, f) => { let acc = init; for (const x of toList(v, sd(ctx))) acc = f(acc, x); return acc; });
  def('Sequence.reduce(into:_:)', (ctx, v, init, f) => { const box = { v: init }; for (const x of toList(v, sd(ctx))) f(box, x); return box.v; });
  def('Sequence.forEach(_:)', (ctx, v, f) => { for (const x of toList(v, sd(ctx))) f(x); });
  def('Sequence.first(where:)', (ctx, v, f) => { for (const x of seqOf(v, sd(ctx))) if (f(x)) return some(x, elemFromDesc(sd(ctx))); return null; });
  def('BidirectionalCollection.last(where:)', (ctx, v, f) => { const xs = toList(v, sd(ctx)); for (let i = xs.length - 1; i >= 0; i--) if (f(xs[i])) return some(xs[i], elemFromDesc(sd(ctx))); return null; });
  def('Sequence.contains(where:)', (ctx, v, f) => { for (const x of seqOf(v, sd(ctx))) if (f(x)) return true; return false; });
  def('Sequence.allSatisfy(_:)', (ctx, v, f) => { for (const x of seqOf(v, sd(ctx))) if (!f(x)) return false; return true; });
  def('Sequence.contains(_:)', (ctx, v, x) => {
    if (v instanceof SSet) return v.m.has(keyOf(x, v.e));
    if (v instanceof SRange) return $.rangeHas(v, x);
    const e = elemFromDesc(sd(ctx));
    for (const y of seqOf(v, sd(ctx))) if (eq(e)(x, y)) return true;
    return false;
  });
  def('Sequence.count(where:)', (ctx, v, f) => { let n = 0; for (const x of seqOf(v, sd(ctx))) if (f(x)) n++; return n; });
  def('Sequence.min()', (ctx, v) => minMax(v, ctx, false));
  def('Sequence.max()', (ctx, v) => minMax(v, ctx, true));
  function minMax(v, ctx, max, by) {
    const e = elemFromDesc(sd(ctx));
    const l = by ? (a, b) => by(a, b) : lt(e);
    let best = null, has = false;
    for (const x of seqOf(v, sd(ctx))) { if (!has || (max ? l(best, x) : l(x, best))) { best = x; has = true; } }
    return has ? some(best, e) : null;
  }
  def('Sequence.min(by:)', (ctx, v, f) => minMax(v, ctx, false, f));
  def('Sequence.max(by:)', (ctx, v, f) => minMax(v, ctx, true, f));
  def('Sequence.sorted()', (ctx, v) => { const e = elemFromDesc(sd(ctx)); return array(toList(v, sd(ctx)).map(cp).sort(cmpOf(e)), e); });
  def('Sequence.sorted(by:)', (ctx, v, f) => array(toList(v, sd(ctx)).map(cp).sort((x, y) => (f(x, y) ? -1 : f(y, x) ? 1 : 0)), elemFromDesc(sd(ctx))));
  def('Sequence.reversed()', (ctx, v) => array(toList(v, sd(ctx)).map(cp).reverse(), elemFromDesc(sd(ctx))));
  def('Array.reversed()', (ctx, v) => ({ desc: ctx.S ? reversedDesc(ctx.S) : null, base: v, *[Symbol.iterator]() { for (let i = v.b.length - 1; i >= 0; i--) yield v.b[i]; } }));
  function reversedDesc(d) {
    return { kind: 'struct', name: `ReversedCollection<${d.name}>`, qname: `Swift.ReversedCollection<${d.qname}>`, w: {}, protocols: new Set(['Sequence', 'Collection']),
      str: (r) => `ReversedCollection<${d.name}>(_base: ${d.dbg(r.base)})`, dbg: (r) => `Swift.ReversedCollection<${d.qname}>(_base: ${d.dbg(r.base)})`, elem: d.elem };
  }
  def('Sequence.shuffled()', (ctx, v) => { const w = toList(v, sd(ctx)).map(cp); for (let i = w.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [w[i], w[j]] = [w[j], w[i]]; } return array(w, elemFromDesc(sd(ctx))); });
  def(['Collection.randomElement()', 'Sequence.randomElement()'], (ctx, v) => { const xs = toList(v, sd(ctx)); return xs.length ? some(xs[Math.floor(Math.random() * xs.length)], elemFromDesc(sd(ctx))) : null; });
  def('Sequence.enumerated()', (ctx, v) => ({ *[Symbol.iterator]() { let i = 0; for (const x of seqOf(v, ctx.S)) yield [i++, x]; } }));
  def('Sequence.elementsEqual(_:)', (ctx, v, o) => { const a = toList(v, sd(ctx)), b = toList(o); const e = elemFromDesc(sd(ctx)); return a.length === b.length && a.every((x, i) => eq(e)(x, b[i])); });
  def('Sequence.starts(with:)', (ctx, v, o) => { const a = toList(v, sd(ctx)), b = toList(o); const e = elemFromDesc(sd(ctx)); return b.length <= a.length && b.every((x, i) => eq(e)(a[i], x)); });
  def('Sequence.prefix(while:)', (ctx, v, f) => { const out = []; for (const x of seqOf(v, sd(ctx))) { if (!f(x)) break; out.push(cp(x)); } return typeof v === 'string' ? out.join('') : array(out, elemFromDesc(sd(ctx))); });
  def('Sequence.drop(while:)', (ctx, v, f) => { const xs = toList(v, sd(ctx)); let i = 0; while (i < xs.length && f(xs[i])) i++; return typeof v === 'string' ? xs.slice(i).join('') : array(xs.slice(i).map(cp), elemFromDesc(sd(ctx))); });
  def(['Sequence.joined(separator:)', 'Sequence.joined()'], (ctx, v, sep = '') => {
    const xs = toList(v, sd(ctx));
    const e = elemFromDesc(sd(ctx));
    if (e.kind === 'array' || xs[0] instanceof SArray) return array(xs.flatMap((x, i) => (i && sep instanceof SArray ? [...sep.b, ...x.b] : x.b)), e.elem || T.Any);
    return xs.map((x) => (typeof x === 'string' ? x : stringOf(x))).join(sep);
  });
  def('Sequence.split(separator:maxSplits:omittingEmptySubsequences:)', (ctx, v, sep, max = INTS.Int.max, omit = true) => {
    const e = elemFromDesc(sd(ctx));
    const out = [];
    let cur = [];
    for (const x of seqOf(v, sd(ctx))) {
      if (eq(e)(x, sep) && out.length < max) { if (!(omit && !cur.length)) out.push(array(cur, e)); cur = []; } else cur.push(cp(x));
    }
    if (!(omit && !cur.length)) out.push(array(cur, e));
    return array(out, arr(e));
  });
  def('Sequence.split(maxSplits:omittingEmptySubsequences:whereSeparator:)', (ctx, v, max = INTS.Int.max, omit = true, f) => {
    const e = elemFromDesc(sd(ctx));
    const out = [];
    let cur = [];
    for (const x of seqOf(v, sd(ctx))) {
      if (f(x) && out.length < max) { if (!(omit && !cur.length)) out.push(typeof v === 'string' ? cur.join('') : array(cur, e)); cur = []; } else cur.push(cp(x));
    }
    if (!(omit && !cur.length)) out.push(typeof v === 'string' ? cur.join('') : array(cur, e));
    return array(out, typeof v === 'string' ? T.Substring : arr(e));
  });
  def(['Collection.firstIndex(where:)', 'Array.firstIndex(where:)'], (ctx, v, f) => {
    if (typeof v === 'string') { let i = 0; for (const c of chars(v)) { if (f(c)) return i; i += c.length; } return null; }
    const xs = v.b || toList(v); const o = v.off || 0;
    for (let i = 0; i < xs.length; i++) if (f(xs[i])) return i + o;
    return null;
  });
  S['Array.firstIndex(of:)'] = (ctx, v, x) => { const e = v.e || elemFromDesc(sd(ctx)); const xs = v.b; for (let i = 0; i < xs.length; i++) if (eq(e)(xs[i], x)) return i + (v.off || 0); return null; };
  S['Array.lastIndex(of:)'] = (ctx, v, x) => { const e = v.e || elemFromDesc(sd(ctx)); const xs = v.b; for (let i = xs.length - 1; i >= 0; i--) if (eq(e)(xs[i], x)) return i + (v.off || 0); return null; };
  def(['BidirectionalCollection.lastIndex(where:)'], (ctx, v, f) => { const xs = v.b || toList(v); for (let i = xs.length - 1; i >= 0; i--) if (f(xs[i])) return i + (v.off || 0); return null; });
  // Lazy sequences compute each element as it is asked for, so `(1...).lazy.map(f).prefix(4)` ends.
  const lazy = (gen) => ({ lazy: true, [Symbol.iterator]: gen });
  def(['Sequence.lazy', 'LazySequenceProtocol.lazy'], (v, d) => (v?.lazy ? v : lazy(() => seqOf(v, d))));
  def('LazySequenceProtocol.map(_:)', (ctx, v, f) => lazy(function* () { for (const x of seqOf(v, sd(ctx))) yield f(x); }));
  def('LazySequenceProtocol.filter(_:)', (ctx, v, f) => lazy(function* () { for (const x of seqOf(v, sd(ctx))) if (f(x)) yield x; }));
  def('LazySequenceProtocol.compactMap(_:)', (ctx, v, f) => lazy(function* () { for (const x of seqOf(v, sd(ctx))) { const r = f(x); if (r !== null) yield unsome(r); } }));
  def('Sequence.underestimatedCount', (v) => (v instanceof SArray ? v.b.length : 0));
  def(['Sequence.makeIterator()', 'Collection.makeIterator()'], (ctx, v) => { const it = seqOf(v, sd(ctx)); return { next: () => { const r = it.next(); return r.done ? null : r.value; }, $iter: true }; });
  def('IteratorProtocol.next()', (ctx, b) => b.v.next());
  def('witness:Sequence.makeIterator()', (x, d) => { const it = seqOf(x, d); return { next: () => { const r = it.next(); return r.done ? null : r.value; } }; });

  // ── Dictionary ──
  def('Dictionary.keys', (v) => array([...v.m.values()].map(([k]) => k), v.k));
  def('Dictionary.values', (v) => array([...v.m.values()].map(([, x]) => x), v.v));
  def('Dictionary.init()', (ctx) => new SDict(new Map(), ctx.S.key, ctx.S.value));
  def('Dictionary.init(minimumCapacity:)', (ctx) => new SDict(new Map(), ctx.S.key, ctx.S.value));
  def('Dictionary.init(uniqueKeysWithValues:)', (ctx, pairs) => {
    const m = new Map();
    for (const [k, x] of seqOf(pairs, ctx.g.S)) { const h = keyOf(k, ctx.S.key); if (m.has(h)) trap(`Swift/NativeDictionary.swift:792: Fatal error: Duplicate values for key: '${ctx.S.key.dbg(k).replace(/^"|"$/g, '')}'`); m.set(h, [k, cp(x)]); }
    return new SDict(m, ctx.S.key, ctx.S.value);
  });
  def('Dictionary.init(_:uniquingKeysWith:)', (ctx, pairs, f) => {
    const m = new Map();
    for (const [k, x] of seqOf(pairs, ctx.g.S)) { const h = keyOf(k, ctx.S.key); m.set(h, m.has(h) ? [k, f(m.get(h)[1], x)] : [k, cp(x)]); }
    return new SDict(m, ctx.S.key, ctx.S.value);
  });
  def('Dictionary.init(grouping:by:)', (ctx, xs, f) => {
    const m = new Map();
    const ed = ctx.S.value?.elem || T.Any;
    for (const x of seqOf(xs, ctx.g.S)) { const k = f(x); const h = keyOf(k, ctx.S.key); if (!m.has(h)) m.set(h, [k, array([], ed)]); m.get(h)[1].b.push(cp(x)); }
    return new SDict(m, ctx.S.key, ctx.S.value);
  });
  def('Dictionary.updateValue(_:forKey:)', (ctx, b, x, k) => { const w = b.v.w; const h = keyOf(k, b.v.k); const old = w.get(h); w.set(h, [old ? old[0] : k, x]); return old ? some(old[1], b.v.v) : null; });
  def('Dictionary.removeValue(forKey:)', (ctx, b, k) => { const w = b.v.w; const h = keyOf(k, b.v.k); const old = w.get(h); w.delete(h); return old ? some(old[1], b.v.v) : null; });
  def('Dictionary.removeAll(keepingCapacity:)', (ctx, b) => { b.v.m = new Map(); });
  def('Dictionary.mapValues(_:)', (ctx, v, f) => { const m = new Map(); for (const [h, [k, x]] of v.m) m.set(h, [k, f(x)]); return new SDict(m, v.k, resultElem(ctx, 'T')); });
  def('Dictionary.compactMapValues(_:)', (ctx, v, f) => { const m = new Map(); for (const [h, [k, x]] of v.m) { const y = f(x); if (y !== null) m.set(h, [k, unsome(y)]); } return new SDict(m, v.k, resultElem(ctx, 'T')); });
  def('Dictionary.merge(_:uniquingKeysWith:)', (ctx, b, o, f) => { const w = b.v.w; for (const [h, [k, x]] of o.m) w.set(h, w.has(h) ? [w.get(h)[0], f(w.get(h)[1], x)] : [k, cp(x)]); });
  def('Dictionary.merging(_:uniquingKeysWith:)', (ctx, v, o, f) => { const c = v.$cp(); const w = c.w; for (const [h, [k, x]] of o.m) w.set(h, w.has(h) ? [w.get(h)[0], f(w.get(h)[1], x)] : [k, cp(x)]); return c; });
  def('Dictionary.index(forKey:)', (ctx, v, k) => (v.m.has(keyOf(k, v.k)) ? [...v.m.keys()].indexOf(keyOf(k, v.k)) : null));
  def('Dictionary.==(_:_:)', (ctx, a, b) => dict(a.k, a.v).eq(a, b));

  // ── Set ──
  def('Set.init()', (ctx) => new SSet(new Map(), elemOf(ctx)));
  def(['Set.init(_:)', 'Set.init(arrayLiteral:)'], (ctx, xs) => { const e = elemOf(ctx); const m = new Map(); for (const x of seqOf(xs, ctx.g.S)) { const h = keyOf(x, e); if (!m.has(h)) m.set(h, cp(x)); } return new SSet(m, e); });
  def('Set.insert(_:)', (ctx, b, x) => { const h = keyOf(x, b.v.e); if (b.v.m.has(h)) return [false, b.v.m.get(h)]; b.v.w.set(h, x); return [true, x]; });
  def('Set.update(with:)', (ctx, b, x) => { const h = keyOf(x, b.v.e); const old = b.v.m.get(h); b.v.w.set(h, x); return old === undefined ? null : some(old, b.v.e); });
  def('Set.remove(_:)', (ctx, b, x) => { const h = keyOf(x, b.v.e); const old = b.v.m.get(h); if (old === undefined) return null; b.v.w.delete(h); return some(old, b.v.e); });
  def('Set.removeAll(keepingCapacity:)', (ctx, b) => { b.v.m = new Map(); });
  const setOp = (a, b, f) => { const m = new Map(); f(m, a.m, new Map([...seqOf(b)].map((x) => [keyOf(x, a.e), x]))); return new SSet(m, a.e); };
  def('Set.union(_:)', (ctx, a, b) => setOp(a, b, (m, x, y) => { for (const [h, v] of x) m.set(h, v); for (const [h, v] of y) if (!m.has(h)) m.set(h, v); }));
  def('Set.intersection(_:)', (ctx, a, b) => setOp(a, b, (m, x, y) => { for (const [h, v] of x) if (y.has(h)) m.set(h, v); }));
  def('Set.subtracting(_:)', (ctx, a, b) => setOp(a, b, (m, x, y) => { for (const [h, v] of x) if (!y.has(h)) m.set(h, v); }));
  def('Set.symmetricDifference(_:)', (ctx, a, b) => setOp(a, b, (m, x, y) => { for (const [h, v] of x) if (!y.has(h)) m.set(h, v); for (const [h, v] of y) if (!x.has(h)) m.set(h, v); }));
  def('Set.formUnion(_:)', (ctx, b, o) => { b.v = S['Set.union(_:)'](ctx, b.v, o); });
  def('Set.formIntersection(_:)', (ctx, b, o) => { b.v = S['Set.intersection(_:)'](ctx, b.v, o); });
  def('Set.subtract(_:)', (ctx, b, o) => { b.v = S['Set.subtracting(_:)'](ctx, b.v, o); });
  def('Set.formSymmetricDifference(_:)', (ctx, b, o) => { b.v = S['Set.symmetricDifference(_:)'](ctx, b.v, o); });
  def('Set.isSubset(of:)', (ctx, a, b) => { const y = new Set([...seqOf(b)].map((x) => keyOf(x, a.e))); return [...a.m.keys()].every((h) => y.has(h)); });
  def('Set.isSuperset(of:)', (ctx, a, b) => [...seqOf(b)].every((x) => a.m.has(keyOf(x, a.e))));
  def('Set.isDisjoint(with:)', (ctx, a, b) => [...seqOf(b)].every((x) => !a.m.has(keyOf(x, a.e))));
  def('Set.isStrictSubset(of:)', (ctx, a, b) => S['Set.isSubset(of:)'](ctx, a, b) && a.m.size < [...new Set([...seqOf(b)].map((x) => keyOf(x, a.e)))].length);
  def('Set.isStrictSuperset(of:)', (ctx, a, b) => S['Set.isSuperset(of:)'](ctx, a, b) && a.m.size > [...new Set([...seqOf(b)].map((x) => keyOf(x, a.e)))].length);
  def('Set.==(_:_:)', (ctx, a, b) => set(a.e).eq(a, b));

  // ── Optional, Result, ranges ──
  def('Optional.map(_:)', (ctx, v, f) => (v === null ? null : some(f(unsome(v)), resultElem(ctx, 'U'))));
  def('Optional.flatMap(_:)', (ctx, v, f) => (v === null ? null : f(unsome(v))));
  def('Optional.unsafelyUnwrapped', (v) => unsome(v));
  def('Optional.init(_:)', (ctx, x) => some(x, elemOf(ctx)));
  def('Result.get()', (ctx, r) => { if (r.$c === 1) throw new $.Thrown(r.$p[0] instanceof Ex ? r.$p[0] : new Ex(r.$p[0], r.$t.args[1])); return r.$p[0]; });
  def('Result.init(catching:)', (ctx, f) => {
    const d = ctx.S;
    try { return { $c: 0, $p: [f()], $t: d }; } catch (e) { if (e instanceof $.Thrown) return { $c: 1, $p: [e.box], $t: d }; throw e; }
  });
  def('Result.map(_:)', (ctx, r, f) => (r.$c === 0 ? { $c: 0, $p: [f(r.$p[0])], $t: r.$t } : r));
  def(['Range.lowerBound', 'ClosedRange.lowerBound'], (r) => r.lo);
  def(['Range.upperBound', 'ClosedRange.upperBound'], (r) => r.hi);
  def(['Range.contains(_:)', 'ClosedRange.contains(_:)'], (ctx, r, x) => $.rangeHas(r, x));
  def(['Range.isEmpty', 'ClosedRange.isEmpty'], (r) => rangeCount(r) === 0);
  def(['Range.count', 'ClosedRange.count'], (r) => rangeCount(r));
  def(['Range.reversed()', 'ClosedRange.reversed()'], (ctx, r) => array([...seqOf(r)].reverse(), r.b));
  def('RawRepresentable.rawValue', (v) => v.constructor.$raw[v.$c]);
  def('CaseIterable.static.allCases', (d) => d.cls.$allCases(d));

  // ── subscripts ──
  const sub = {
    array: {
      get(a, i) { const o = a.off || 0; const j = typeof i === 'bigint' ? -1 : i - o; if (j < 0 || j >= a.b.length) trap(TRAPS.index); return a.b[j]; },
      set(a, v, i) { const o = a.off || 0; const j = typeof i === 'bigint' ? -1 : i - o; if (j < 0 || j >= a.b.length) trap(TRAPS.index); a.w[j] = v; return v; },
      getMut(a, i) { const o = a.off || 0; const j = i - o; if (j < 0 || j >= a.b.length) trap(TRAPS.index); return a.w[j]; },
    },
    arrayRange: {
      get(a, r) {
        const [lo, hi] = rangeBounds(r, a);
        const out = array(a.b.slice(lo - (a.off || 0), hi - (a.off || 0)).map(cp), a.e);
        out.off = lo;
        return out;
      },
      set(a, v, r) { const [lo, hi] = rangeBounds(r, a); a.w.splice(lo - (a.off || 0), hi - lo, ...toList(v).map(cp)); return v; },
      getMut(a, r) { return sub.arrayRange.get(a, r); },
    },
    dict: {
      get(d, k) { const e = d.m.get(keyOf(k, d.k)); return e ? some(e[1], d.v) : null; },
      set(d, v, k) { const h = keyOf(k, d.k); const w = d.w; if (v === null) w.delete(h); else w.set(h, [w.has(h) ? w.get(h)[0] : k, unsome(v)]); return v; },
      getMut(d, k) { const e = d.w.get(keyOf(k, d.k)); return e ? e[1] : null; },
    },
    dictDefault: {
      get(d, k, def) { const e = d.m.get(keyOf(k, d.k)); return e ? e[1] : def; },
      set(d, v, k) { const h = keyOf(k, d.k); const w = d.w; w.set(h, [w.has(h) ? w.get(h)[0] : k, v]); return v; },
      getMut(d, k, def) { const h = keyOf(k, d.k); const w = d.w; if (!w.has(h)) w.set(h, [k, def]); return w.get(h)[1]; },
    },
    string: {
      get(s, i) {
        if (i instanceof SRange || i?.partial) { const [lo, hi] = rangeBounds(i, null, s); return s.slice(lo, hi); }
        if (typeof i !== 'number' || i < 0 || i >= s.length) trap(TRAPS.stringIndex);
        return charAt(s, i);
      },
      set() { trap("Swift/String.swift: Fatal error: cannot assign through subscript: subscript is get-only"); },
      getMut(s, i) { return sub.string.get(s, i); },
    },
    any: {
      get(v, i) { if (v instanceof SArray) return typeof i === 'number' || typeof i === 'bigint' ? sub.array.get(v, i) : sub.arrayRange.get(v, i); if (v instanceof SDict) return sub.dict.get(v, i); if (typeof v === 'string') return sub.string.get(v, i); throw new Trap('Swiftling cannot run this yet: subscript'); },
      set(v, x, i) { if (v instanceof SArray) return sub.array.set(v, x, i); if (v instanceof SDict) return sub.dict.set(v, x, i); throw new Trap('Swiftling cannot run this yet: subscript'); },
      getMut(v, i) { return sub.any.get(v, i); },
    },
  };
  function rangeBounds(r, a, s) {
    const len = a ? (a.off || 0) + a.b.length : s.length;
    const start = a ? a.off || 0 : 0;
    let lo, hi;
    if (r.partial) {
      if (r.partial === 'from') { lo = r.v; hi = len; }
      else if (r.partial === 'upTo') { lo = start; hi = r.v; }
      else { lo = start; hi = s !== undefined ? r.v + charAt(s, r.v).length : r.v + 1; }
    } else { lo = r.lo; hi = r.closed ? (s !== undefined ? r.hi + charAt(s, r.hi).length : r.hi + 1) : r.hi; }
    if (lo < start || hi > len || lo > hi) trap(a ? TRAPS.index : TRAPS.stringIndex);
    return [lo, hi];
  }
  S.$sub = sub;

  // Operators reached through generic code ($.op): by the operand's descriptor.
  S['op:+'] = (a, b, d) => (d?.int ? d.int.add(a, b) : d?.kind === 'float' ? Math.fround(a + b) : d?.kind === 'array' ? array([...a.b, ...b.b].map(cp), a.e) : a + b);
  S['op:-'] = (a, b, d) => (d?.int ? d.int.sub(a, b) : d?.kind === 'float' ? Math.fround(a - b) : a - b);
  S['op:*'] = (a, b, d) => (d?.int ? d.int.mul(a, b) : d?.kind === 'float' ? Math.fround(a * b) : a * b);
  S['op:/'] = (a, b, d) => (d?.int ? d.int.div(a, b) : d?.kind === 'float' ? Math.fround(a / b) : a / b);
  S['op:%'] = (a, b, d) => (d?.int ? d.int.rem(a, b) : a % b);
  S['op:neg'] = (a, b, d) => (d?.int ? d.int.neg(a) : -a);
  installFoundation(S, $);
  // ContiguousArray shares Array's storage and members; only its name differs.
  for (const k of Object.keys(S)) if (k.startsWith('Array.')) S[`ContiguousArray.${k.slice(6)}`] ??= S[k];
  return withFallback(S);
}

// A member declared on a concrete type often has its implementation on the
// protocol that provides it (Dictionary.count is Collection.count).
const PROTOCOL_OWNERS = ['Collection', 'Sequence', 'BidirectionalCollection', 'RangeReplaceableCollection', 'MutableCollection', 'RandomAccessCollection',
  'CustomStringConvertible', 'CustomDebugStringConvertible', 'StringProtocol', 'String', 'BinaryInteger', 'FixedWidthInteger', 'SignedInteger', 'Numeric', 'SignedNumeric', 'FloatingPoint', 'BinaryFloatingPoint',
  'Strideable', 'Comparable', 'Equatable', 'Hashable', 'Array', 'SetAlgebra', 'Set'];

function withFallback(S) {
  return new Proxy(S, {
    get(target, key) {
      if (typeof key !== 'string' || key in target) return target[key];
      const dot = key.indexOf('.');
      const member = key.slice(dot + 1);
      for (const owner of PROTOCOL_OWNERS) {
        const f = target[`${owner}.${member}`];
        if (f) { target[key] = f; return f; }
      }
      return () => { throw new Trap(`Swiftling cannot run this yet: ${key}`); };
    },
  });
}
