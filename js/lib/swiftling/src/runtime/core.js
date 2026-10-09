// What a compiled Swift program stands on: exact fixed-width integers that
// trap like Swift's, Swift's number and string printing, value semantics for
// its collections, and its runtime failure messages word for word.

/** A Swift runtime failure. `text` is what swift prints to stderr. */
export class Trap extends Error {
  constructor(text, exitCode = 133) { super(text); this.text = text; this.exitCode = exitCode; }
}

/** A Swift error in flight: `throw` carries an existential box. */
export class Thrown extends Error {
  constructor(box) { super('Swift error'); this.box = box; }
}

// swiftc 6.4's own texts; the library locations are the ones it prints.
export const TRAPS = {
  index: 'Swift/ContiguousArrayBuffer.swift:695: Fatal error: Index out of range',
  divZero: 'Swift/arm64e-apple-macos.swiftinterface:45375: Fatal error: Division by zero',
  divOverflow: 'Swift runtime failure: division overflow',
  overflow: 'Swift runtime failure: arithmetic overflow',
  bits: 'Swift/arm64e-apple-macos.swiftinterface:13743: Fatal error: Not enough bits to represent the passed value',
  notFinite: (from, to) => `Swift/arm64e-apple-macos.swiftinterface:45309: Fatal error: ${from} value cannot be converted to ${to} because it is either infinite or NaN`,
  range: 'Swift/arm64e-apple-macos.swiftinterface:6692: Fatal error: Range requires lowerBound <= upperBound',
  removeLast: "Swift/RangeReplaceableCollection.swift:867: Fatal error: Can't remove last element from an empty collection",
  removeFirst: "Swift/RangeReplaceableCollection.swift:620: Fatal error: Can't remove first element from an empty collection",
  negativeCount: "Swift/Array.swift:947: Fatal error: Can't construct Array with count < 0",
  duplicateKeys: 'Swift/Dictionary.swift:880: Fatal error: Dictionary literal contains duplicate keys',
  stringIndex: 'Swift/StringIndexValidation.swift:121: Fatal error: String index is out of bounds',
  unwrap: (line) => `main/main.swift:${line}: Fatal error: Unexpectedly found nil while unwrapping an Optional value`,
  fatal: (line, msg) => `main/main.swift:${line}: Fatal error${msg ? `: ${msg}` : ''}`,
  precondition: (line, msg) => `main/main.swift:${line}: Precondition failed${msg ? `: ${msg}` : ''}`,
  assertion: (line, msg) => `main/main.swift:${line}: Assertion failed${msg ? `: ${msg}` : ''}`,
  tryBang: (line, err) => `main/main.swift:${line}: Fatal error: 'try!' expression unexpectedly raised an error: ${err}`,
  topLevel: (err) => `Swift/ErrorType.swift:254: Fatal error: Error raised at top level: ${err}`,
  cast: (from, to) => `Could not cast value of type '${from}' to '${to}'.`,
  int128: (op) => `Swift/LegacyInt128.swift:${{ '+': 616, '-': 604, '*': 676, '/=': 984 }[op]}: Fatal error: Overflow in ${op}`,
  toInt128: 'Swift/Integers.swift:3113: Fatal error: Double value cannot be converted to _Int128 because it is outside the representable range',
};

export const trap = (text, exitCode) => { throw new Trap(text, exitCode); };

// ── fixed-width integers ────────────────────────────────────────────────────
// An integer is a JS number while it is a safe integer and a BigInt beyond, so
// equal values always share one representation and === compares them.

const canon = (b) => (b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b);
const big = (x) => (typeof x === 'bigint' ? x : BigInt(x));

export function makeInt(name, bits, signed) {
  const lo = signed ? -(1n << BigInt(bits - 1)) : 0n;
  const hi = signed ? (1n << BigInt(bits - 1)) - 1n : (1n << BigInt(bits)) - 1n;
  const loN = canon(lo), hiN = canon(hi);
  const small = bits <= 32;  // every value is a safe integer
  const fit = (b) => (b < lo || b > hi ? trap(TRAPS.overflow) : canon(b));
  const check = small ? (n) => (n < loN || n > hiN ? trap(TRAPS.overflow) : n) : null;
  const T = {
    name, bits, signed, min: loN, max: hiN,
    add: small ? (a, b) => check(a + b) : (a, b) => {
      if (typeof a === 'number' && typeof b === 'number') { const r = a + b; if (Number.isSafeInteger(r) && (signed || r >= 0)) return r; }
      return fit(big(a) + big(b));
    },
    sub: small ? (a, b) => check(a - b) : (a, b) => {
      if (typeof a === 'number' && typeof b === 'number') { const r = a - b; if (Number.isSafeInteger(r) && (signed || r >= 0)) return r; }
      return fit(big(a) - big(b));
    },
    mul: (a, b) => {
      if (typeof a === 'number' && typeof b === 'number') {
        const r = a * b;
        if (Number.isSafeInteger(r)) return small ? check(r) : (signed || r >= 0 ? (r === 0 ? 0 : r) : trap(TRAPS.overflow));
      }
      return fit(big(a) * big(b));
    },
    div: (a, b) => {
      if (b === 0 || b === 0n) trap(TRAPS.divZero);
      if (signed && (b === -1 || b === -1n) && a === loN) trap(TRAPS.divOverflow);
      if (typeof a === 'number' && typeof b === 'number') { const r = Math.trunc(a / b); return r === 0 ? 0 : r; }
      return canon(big(a) / big(b));
    },
    rem: (a, b) => {
      if (b === 0 || b === 0n) trap(TRAPS.divZero);
      if (signed && (b === -1 || b === -1n) && a === loN) trap(TRAPS.divOverflow);
      if (typeof a === 'number' && typeof b === 'number') { const r = a % b; return r === 0 ? 0 : r; }
      return canon(big(a) % big(b));
    },
    neg: (a) => (signed ? (a === loN ? trap(TRAPS.overflow) : (typeof a === 'number' ? (a === 0 ? 0 : -a) : canon(-a))) : (a === 0 ? 0 : trap(TRAPS.overflow))),
    // &+ &- &*: wrapping arithmetic.
    wrap: (b) => {
      const m = 1n << BigInt(bits);
      let r = ((big(b) - lo) % m + m) % m + lo;
      return canon(r);
    },
    /** Converts any integer (number or BigInt) to this type, trapping when it does not fit. */
    from: (x) => { const b = big(x); return b < lo || b > hi ? trap(TRAPS.bits) : canon(b); },
    exactly: (x) => { const b = big(x); return b < lo || b > hi ? null : canon(b); },
    /** Int(3.99) truncates toward zero; infinite, NaN or out of range traps. */
    fromDouble: (d, from = 'Double') => {
      if (!Number.isFinite(d)) trap(TRAPS.notFinite(from, name));
      const t = Math.trunc(d);
      const b = BigInt(t);
      if (b < lo || b > hi) trap(`Swift/arm64e-apple-macos.swiftinterface:45313: Fatal error: ${from} value cannot be converted to ${name} because the result would be greater than ${name}.max`);
      return canon(b);
    },
    parse: (s, radix = 10) => {
      const m = radix === 10 ? /^[+-]?[0-9]+$/ : radix === 16 ? /^[+-]?[0-9a-fA-F]+$/ : radix === 2 ? /^[+-]?[01]+$/ : radix === 8 ? /^[+-]?[0-7]+$/ : null;
      if (typeof s !== 'string' || !(m ? m.test(s) : new RegExp(`^[+-]?[0-9a-z]+$`, 'i').test(s))) return null;
      const neg = s[0] === '-';
      const digits = s.replace(/^[+-]/, '');
      let b = 0n;
      const R = BigInt(radix);
      for (const ch of digits.toLowerCase()) {
        const d = parseInt(ch, 36);
        if (Number.isNaN(d) || d >= radix) return null;
        b = b * R + BigInt(d);
      }
      if (neg) b = -b;
      return b < lo || b > hi ? null : canon(b);
    },
    shl: (a, n) => { const s = big(n); if (s < 0n) return T.shr(a, -s); if (s >= BigInt(bits)) return 0; return T.wrap(big(a) << s); },
    shr: (a, n) => {
      const s = big(n); if (s < 0n) return T.shl(a, -s);
      if (s >= BigInt(bits)) return signed && big(a) < 0n ? -1 : 0;
      return canon(big(a) >> s);
    },
    and: (a, b) => T.wrap(big(a) & big(b)), or: (a, b) => T.wrap(big(a) | big(b)), xor: (a, b) => T.wrap(big(a) ^ big(b)),
    not: (a) => T.wrap(~big(a)),
  };
  return T;
}

export const INTS = {
  Int: makeInt('Int', 64, true), Int64: makeInt('Int64', 64, true), Int32: makeInt('Int32', 32, true),
  Int16: makeInt('Int16', 16, true), Int8: makeInt('Int8', 8, true),
  UInt: makeInt('UInt', 64, false), UInt64: makeInt('UInt64', 64, false), UInt32: makeInt('UInt32', 32, false),
  UInt16: makeInt('UInt16', 16, false), UInt8: makeInt('UInt8', 8, false),
};

// ── number printing, as Swift's description prints ─────────────────────────

/** Shortest round-trip digits and decimal exponent of a finite, non-zero value. */
function digitsOf(v, float) {
  let s;
  if (float) {
    for (let p = 1; p <= 9; p++) { s = Math.abs(v).toPrecision(p); if (Math.fround(Number(s)) === Math.abs(v)) break; }
  } else s = String(Math.abs(v));
  let [mant, exp = '0'] = s.toLowerCase().split('e');
  let e = Number(exp);
  let [ip, fp = ''] = mant.split('.');
  let digits = (ip + fp).replace(/^0+/, '');
  const lead = (ip + fp).length - (ip + fp).replace(/^0+/, '').length;
  e += ip.length - 1 - lead;
  digits = digits.replace(/0+$/, '') || '0';
  return { digits, e };
}

export function formatFloating(v, float = false) {
  if (Number.isNaN(v)) return 'nan';
  if (v === Infinity) return 'inf';
  if (v === -Infinity) return '-inf';
  if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0';
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  const { digits, e } = digitsOf(v, float);
  const limit = float ? 16777216 : 9007199254740992;
  if (e < -4 || a > limit) {
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const x = Math.abs(e);
    return `${sign}${m}e${e < 0 ? '-' : '+'}${x < 10 ? `0${x}` : x}`;
  }
  if (e >= digits.length - 1) return `${sign}${digits}${'0'.repeat(e - digits.length + 1)}.0`;
  if (e >= 0) return `${sign}${digits.slice(0, e + 1)}.${digits.slice(e + 1)}`;
  return `${sign}0.${'0'.repeat(-e - 1)}${digits}`;
}

export const fround = Math.fround;

/** Double("3.5"), Float("x"): Swift's strtod rules, nil when the text is not a number. */
export function parseFloating(s, float = false) {
  if (typeof s !== 'string') return null;
  const t = s;
  let v;
  if (/^[+-]?(inf|infinity)$/i.test(t)) v = t[0] === '-' ? -Infinity : Infinity;
  else if (/^[+-]?nan$/i.test(t)) v = NaN;
  else if (/^[+-]?0x[0-9a-f]+(\.[0-9a-f]*)?(p[+-]?\d+)?$/i.test(t)) v = parseHexFloat(t);
  else if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) v = Number(t);
  else return null;
  return float ? Math.fround(v) : v;
}

function parseHexFloat(t) {
  const m = /^([+-]?)0x([0-9a-f]+)(?:\.([0-9a-f]*))?(?:p([+-]?\d+))?$/i.exec(t);
  const [, sign, ip, fp = '', pe = '0'] = m;
  let v = parseInt(ip, 16);
  for (let i = 0; i < fp.length; i++) v += parseInt(fp[i], 16) / 16 ** (i + 1);
  v *= 2 ** Number(pe);
  return sign === '-' ? -v : v;
}

// ── strings: Swift counts characters (grapheme clusters) ────────────────────

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;

export function characters(s) {
  if (!segmenter) return Array.from(s);
  const out = [];
  for (const g of segmenter.segment(s)) out.push(g.segment);
  return out;
}

const countCache = new Map();
export function charCount(s) {
  if (/^[\x00-\x7f]*$/.test(s) && !s.includes('\r\n')) return s.length;
  let n = countCache.get(s);
  if (n === undefined) {
    n = characters(s).length;
    if (countCache.size > 512) countCache.clear();
    countCache.set(s, n);
  }
  return n;
}

/** Swift compares strings by canonical equivalence: "é" == "e\u{301}". */
export const strEq = (a, b) => a === b || a.normalize('NFC') === b.normalize('NFC');

export function strCmp(a, b) {
  if (a === b) return 0;
  const x = [...a.normalize('NFC')], y = [...b.normalize('NFC')];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i].codePointAt(0), q = y[i].codePointAt(0);
    if (p !== q) return p < q ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

/** `"a\"b"` as Swift's debugDescription writes a string. */
export function quote(s) {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\0') out += '\\0';
    else if (c < 0x20 || c === 0x7f) out += `\\u{${c.toString(16)}}`;
    else out += ch;
  }
  return `${out}"`;
}
