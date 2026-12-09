// Foundation's behaviour for the APIs declared in stdlib/foundation.js:
// C math, String(format:) as printf formats, NSString's string bridges,
// CharacterSet, Date, and Decimal as exact base-10 arithmetic (0.1 + 0.2 is
// 0.3; 1/3 carries 38 significant digits, as Foundation's Decimal does).
import { Trap, trap, characters, formatFloating } from './core.js';
import { SArray, SRange, Ex, T, unsome } from './values.js';

// ── Decimal: value = m × 10^e, m a BigInt ──

export class Dec {
  constructor(m, e) { this.m = m; this.e = e; }
  static of(x) {
    if (x instanceof Dec) return x;
    if (typeof x === 'bigint') return new Dec(x, 0);
    if (Number.isInteger(x)) return new Dec(BigInt(x), 0);
    return Dec.parse(String(x)) || new Dec(0n, 0);
  }
  static parse(s) {
    const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(s).trim());
    if (!m || !(m[2] || m[3])) return null;
    const frac = m[3] || '';
    const mant = BigInt(`${m[1]}${m[2] || '0'}${frac}`);
    return new Dec(mant, Number(m[4] || 0) - frac.length).norm();
  }
  norm() {
    if (this.m === 0n) return new Dec(0n, 0);
    let { m, e } = this;
    while (m % 10n === 0n) { m /= 10n; e++; }
    return new Dec(m, e);
  }
  static align(a, b) {
    const e = Math.min(a.e, b.e);
    return [a.m * 10n ** BigInt(a.e - e), b.m * 10n ** BigInt(b.e - e), e];
  }
  add(b) { const [x, y, e] = Dec.align(this, b); return new Dec(x + y, e).norm(); }
  sub(b) { const [x, y, e] = Dec.align(this, b); return new Dec(x - y, e).norm(); }
  mul(b) { return new Dec(this.m * b.m, this.e + b.e).norm(); }
  div(b) {
    if (b.m === 0n) trap('Swift runtime failure: Decimal division by zero');
    // 38 significant digits, truncated as Foundation's Decimal division does.
    const scale = 40;
    let q = (this.m * 10n ** BigInt(scale)) / b.m;
    let e = this.e - b.e - scale;
    const digits = (q < 0n ? -q : q).toString().length;
    if (digits > 38) { const cut = BigInt(digits - 38); q /= 10n ** cut; e += Number(cut); }
    return new Dec(q, e).norm();
  }
  cmp(b) { const [x, y] = Dec.align(this, b); return x < y ? -1 : x > y ? 1 : 0; }
  toNumber() { return Number(this.m) * 10 ** this.e; }
  toString() {
    if (this.m === 0n) return '0';
    const neg = this.m < 0n;
    const s = (neg ? -this.m : this.m).toString();
    let out;
    if (this.e >= 0) out = s + '0'.repeat(this.e);
    else if (-this.e >= s.length) out = `0.${'0'.repeat(-this.e - s.length)}${s}`;
    else out = `${s.slice(0, s.length + this.e)}.${s.slice(s.length + this.e)}`;
    return (neg ? '-' : '') + out;
  }
}

// ── printf, as Foundation's String(format:) formats ──

function pad(s, width, left, zero) {
  if (s.length >= width) return s;
  if (left) return s + ' '.repeat(width - s.length);
  if (zero) {
    const sign = /^[+\- ]/.test(s) ? s[0] : '';
    const prefix = /^[+\- ]?0[xX]/.test(s) ? s.slice(sign.length, sign.length + 2) : '';
    const body = s.slice(sign.length + prefix.length);
    return sign + prefix + '0'.repeat(width - s.length) + body;
  }
  return ' '.repeat(width - s.length) + s;
}

/** C's %e: d.ddde±XX. */
function expo(v, prec, upper) {
  let s = Math.abs(v).toExponential(prec);
  s = s.replace(/e([+-])(\d)$/, 'e$10$2');
  if (v < 0 || Object.is(v, -0)) s = `-${s}`;
  return upper ? s.toUpperCase() : s;
}

/** Is |v| × 10^prec exactly halfway between two integers? Decided on the double's exact binary value. */
function exactTie(v, prec) {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, Math.abs(v));
  const bits = buf.getBigUint64(0);
  const exp = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & ((1n << 52n) - 1n);
  if (exp) mant |= 1n << 52n;
  const e2 = (exp || 1) - 1075;                     // |v| = mant × 2^e2
  if (e2 >= 0) return false;                        // an integer: never a tie
  const num = mant * 10n ** BigInt(prec), den = 1n << BigInt(-e2);
  return (num % den) * 2n === den;
}

/** C's %f: JS's toFixed is exact but sends a tie up; C sends it to the even neighbour. */
function fixed(v, prec) {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? 'nan' : v < 0 ? '-inf' : 'inf';
  if (Math.abs(v) >= 1e21) return BigInt(Math.round(v)).toString() + (prec ? `.${'0'.repeat(prec)}` : '');
  let s = v.toFixed(prec);
  if (exactTie(v, prec)) {
    const digits = s.replace(/[-.]/g, '');
    if (Number(digits[digits.length - 1]) % 2 === 1) {
      // toFixed went up to an odd digit: step back down to the even one.
      const q = BigInt(digits) - 1n;
      let t = q.toString().padStart(prec + 1, '0');
      if (prec) t = `${t.slice(0, t.length - prec)}.${t.slice(t.length - prec)}`;
      s = (v < 0 ? '-' : '') + t;
    }
  }
  return s;
}

function general(v, prec, upper, alt) {
  if (prec === 0) prec = 1;
  if (v === 0) return '0';
  const x = Math.floor(Math.log10(Math.abs(v)));
  let s;
  if (x < -4 || x >= prec) s = expo(v, prec - 1, upper);
  else s = fixed(v, Math.max(0, prec - 1 - x));
  if (!alt) s = s.replace(/(\.\d*?)0+(e|E|$)/, '$1$2').replace(/\.(e|E|$)/, '$1');
  return s;
}

export function formatPrintf(fmt, args) {
  let ai = 0;
  const next = () => {
    const a = args[ai++];
    return a instanceof Ex ? a : new Ex(a, T.Any);
  };
  const numOf = (a) => { const v = unsome(a.v); return typeof v === 'bigint' ? Number(v) : v instanceof Dec ? v.toNumber() : Number(v); };
  return fmt.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d*))?(hh|h|ll|l|q|L|z|t|j)?([diouxXfFeEgGcsS@%aA])/g, (all, flags, w, p, len, conv) => {
    if (conv === '%') return '%';
    const width = w === '*' ? numOf(next()) : w ? Number(w) : 0;
    const prec = p === '*' ? numOf(next()) : p !== undefined ? Number(p || 0) : null;
    const left = flags.includes('-'), zero = flags.includes('0') && !left, plus = flags.includes('+'), space = flags.includes(' '), alt = flags.includes('#');
    const a = next();
    const sign = (s, neg) => (neg ? s : plus ? `+${s}` : space ? ` ${s}` : s);
    let out;
    switch (conv) {
      case 'd': case 'i': {
        const v = typeof a.v === 'bigint' ? a.v : BigInt(Math.trunc(numOf(a)));
        out = sign(String(v), v < 0n);
        if (prec !== null) out = out.replace(/\d+/, (d) => d.padStart(prec, '0'));
        break;
      }
      case 'u': { let v = typeof a.v === 'bigint' ? a.v : BigInt(Math.trunc(numOf(a))); if (v < 0n) v += 1n << 64n; out = String(v); break; }
      case 'x': case 'X': case 'o': {
        let v = typeof a.v === 'bigint' ? a.v : BigInt(Math.trunc(numOf(a)));
        if (v < 0n) v += 1n << (len === 'l' || len === 'll' || len === 'q' ? 64n : 32n);
        out = v.toString(conv === 'o' ? 8 : 16);
        if (conv === 'X') out = out.toUpperCase();
        if (alt && v !== 0n) out = (conv === 'o' ? '0' : conv === 'x' ? '0x' : '0X') + out;
        break;
      }
      case 'f': case 'F': { const v = numOf(a); out = sign(fixed(v, prec ?? 6), v < 0 || Object.is(v, -0)); break; }
      case 'e': case 'E': { const v = numOf(a); out = sign(expo(v, prec ?? 6, conv === 'E'), v < 0); break; }
      case 'g': case 'G': { const v = numOf(a); out = sign(general(v, prec ?? 6, conv === 'G', alt), v < 0); break; }
      case 'c': { const v = a.v; out = typeof v === 'string' ? v : String.fromCodePoint(Number(v)); break; }
      case '@': { const v = a.v; out = typeof v === 'string' ? v : a.t.str ? a.t.str(v) : String(v); if (prec !== null) out = out.slice(0, prec); break; }
      case 's': case 'S':
        // %s reads a C string; handed a Swift String the real program crashes.
        throw new Trap("Segmentation fault: 11 ('%s' reads a C string; format a Swift String with '%@')", 139);
      default: out = all;
    }
    return pad(out, width, left, zero && conv !== 'c' && conv !== '@');
  });
}

// ── CharacterSet: a membership test over Unicode scalars ──

const set = (test) => ({ test, $charset: true });
export const CHARSETS = {
  whitespaces: set((c) => /^[\t \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]$/u.test(c)),
  whitespacesAndNewlines: set((c) => /^\s$/u.test(c) || /^[\u0085\u2028\u2029]$/u.test(c)),
  newlines: set((c) => /^[\n\r\u000B\u000C\u0085\u2028\u2029]$/u.test(c)),
  decimalDigits: set((c) => /^\p{Nd}$/u.test(c)),
  letters: set((c) => /^[\p{L}\p{M}]$/u.test(c)),
  lowercaseLetters: set((c) => /^\p{Ll}$/u.test(c)),
  uppercaseLetters: set((c) => /^[\p{Lu}\p{Lt}]$/u.test(c)),
  alphanumerics: set((c) => /^[\p{L}\p{M}\p{N}]$/u.test(c)),
  punctuationCharacters: set((c) => /^\p{P}$/u.test(c)),
  symbols: set((c) => /^\p{S}$/u.test(c)),
  capitalizedLetters: set((c) => /^\p{Lt}$/u.test(c)),
};

/** NSString's capitalized: the first letter of every run of letters upper, the rest lower. */
function capitalized(s) {
  let out = '', inWord = false;
  for (const ch of s) {
    const letter = /\p{L}/u.test(ch);
    if (letter) { out += inWord ? ch.toLowerCase() : ch.toUpperCase(); inWord = true; } else { out += ch; inWord = /['’]/.test(ch) ? inWord : false; }
  }
  return out;
}

export function installFoundation(S, $) {
  const def = (keys, f) => { for (const k of [].concat(keys)) S[k] = f; };
  const f32 = (ctx) => ctx?.R?.kind === 'float' || ctx?.g?.T?.kind === 'float';
  const r = (ctx, v) => (f32(ctx) ? Math.fround(v) : v);
  const even = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };
  const unary = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh,
    tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh, exp: Math.exp, exp2: (x) => 2 ** x, log: Math.log, log2: Math.log2,
    log10: Math.log10, log1p: Math.log1p, expm1: Math.expm1, cbrt: Math.cbrt, fabs: Math.abs, sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil,
    trunc: Math.trunc, round: (x) => (x < 0 ? -Math.round(-x) : Math.round(x)), rint: even, nearbyint: even,
    logb: (x) => Math.floor(Math.log2(Math.abs(x))), erf, erfc: (x) => 1 - erf(x), tgamma: gamma, lgamma: (x) => Math.log(Math.abs(gamma(x))) };
  for (const [name, fn] of Object.entries(unary)) def(`global.${name}(_:)`, (ctx, x) => r(ctx, fn(x)));
  def('global.pow(_:_:)', (ctx, x, y) => (ctx?.R?.stdName === 'Decimal' || x instanceof Dec ? decPow(Dec.of(x), y) : r(ctx, x ** y)));
  def('global.atan2(_:_:)', (ctx, y, x) => r(ctx, Math.atan2(y, x)));
  def('global.hypot(_:_:)', (ctx, x, y) => r(ctx, Math.hypot(x, y)));
  def('global.fmod(_:_:)', (ctx, x, y) => r(ctx, x % y));
  def('global.remainder(_:_:)', (ctx, x, y) => r(ctx, x - y * even(x / y)));
  def('global.fmax(_:_:)', (ctx, x, y) => r(ctx, Number.isNaN(x) ? y : Number.isNaN(y) ? x : Math.max(x, y)));
  def('global.fmin(_:_:)', (ctx, x, y) => r(ctx, Number.isNaN(x) ? y : Number.isNaN(y) ? x : Math.min(x, y)));
  def('global.fdim(_:_:)', (ctx, x, y) => r(ctx, x > y ? x - y : 0));
  def('global.copysign(_:_:)', (ctx, x, y) => r(ctx, Math.sign(y) < 0 || Object.is(y, -0) ? -Math.abs(x) : Math.abs(x)));
  def('global.nextafter(_:_:)', (ctx, x, y) => r(ctx, nextAfter(x, y)));
  def('global.M_PI', () => Math.PI);
  def('global.M_E', () => Math.E);
  def('global.M_SQRT2', () => Math.SQRT2);
  def('global.exit(_:)', (ctx, code) => { throw new Trap('', Number(code)); });
  def('global.arc4random()', () => Math.floor(Math.random() * 4294967296));
  def('global.arc4random_uniform(_:)', (ctx, n) => Math.floor(Math.random() * Number(n)));
  def(['global.sleep(_:)', 'global.usleep(_:)'], () => 0);
  function decPow(b, n) { let out = new Dec(1n, 0); for (let i = 0; i < Math.abs(Number(n)); i++) out = out.mul(b); return n < 0 ? new Dec(1n, 0).div(out) : out; }

  // Decimal and CGFloat.
  def(['Decimal.init(_:)', 'Decimal.init(integerLiteral:)', 'Decimal.init(floatLiteral:)'], (ctx, x) => Dec.of(x));
  def('Decimal.init()', () => new Dec(0n, 0));
  def('Decimal.init(string:)', (ctx, s) => Dec.parse(s));
  def('Decimal.description', (v) => v.toString());
  def('Decimal.isZero', (v) => v.m === 0n);
  def(['CGFloat.init(_:)', 'CGFloat.init(integerLiteral:)', 'CGFloat.init(floatLiteral:)'], (ctx, x) => Number(x));
  def('CGFloat.static.pi', () => Math.PI);
  def('CGFloat.description', (v) => formatFloating(v));

  // Strings.
  def('String.init(format:_:)', (ctx, fmt, args) => formatPrintf(fmt, args ? args.b : []));
  const text = (x) => (typeof x === 'string' ? x : String(x));
  const isSet = (x) => x && x.$charset;
  def('StringProtocol.components(separatedBy:)', (ctx, s, sep) => {
    if (isSet(sep)) {
      const out = [];
      let cur = '';
      for (const c of s) { if (sep.test(c)) { out.push(cur); cur = ''; } else cur += c; }
      out.push(cur);
      return new SArray(out, T.String);
    }
    return new SArray(text(s).split(text(sep)), T.String);
  });
  // String.CompareOptions: the raw value is the option set, bit for bit as NSString defines it.
  const OPT = { caseInsensitive: 1, literal: 2, backwards: 4, anchored: 8, numeric: 64, diacriticInsensitive: 128, widthInsensitive: 256, forcedOrdering: 512, regularExpression: 1024 };
  for (const [name, bit] of Object.entries(OPT)) def(`CompareOptions.static.${name}`, () => bit);
  def('CompareOptions.rawValue', (v) => v);
  def('CompareOptions.init(rawValue:)', (ctx, r) => r);
  const has = (opts, name) => (Number(opts || 0) & OPT[name]) !== 0;
  const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  def('StringProtocol.replacingOccurrences(of:with:options:range:)', (ctx, s, a, b, opts = 0, range = null) => {
    const whole = text(s), target = text(a), by = text(b);
    const [lo, hi] = range ? [range.lo, range.hi] : [0, whole.length];
    const part = whole.slice(lo, hi);
    let done;
    if (has(opts, 'regularExpression')) done = part.replace(new RegExp(target, `gu${has(opts, 'caseInsensitive') ? 'i' : ''}`), by);
    else if (target === '') done = part;
    else if (has(opts, 'caseInsensitive')) done = part.replace(new RegExp(escapeRe(target), 'giu'), () => by);
    else done = part.split(target).join(by);
    return whole.slice(0, lo) + done + whole.slice(hi);
  });
  // `.numeric` compares runs of digits by their value: "file9" before "file10".
  const numericOrder = (x, y) => {
    const xs = x.match(/\d+|\D+/g) || [], ys = y.match(/\d+|\D+/g) || [];
    for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
      const p = xs[i], q = ys[i];
      const byValue = /^\d/.test(p) && /^\d/.test(q);
      const c = byValue ? Math.sign(Number(p) - Number(q)) : p < q ? -1 : p > q ? 1 : 0;
      if (c) return c;
    }
    return Math.sign(xs.length - ys.length);
  };
  def('StringProtocol.compare(_:options:range:)', (ctx, a, b, opts = 0) => {
    let x = text(a), y = text(b);
    if (has(opts, 'caseInsensitive')) { x = x.toLowerCase(); y = y.toLowerCase(); }
    const c = has(opts, 'numeric') ? numericOrder(x, y) : x < y ? -1 : x > y ? 1 : 0;
    return $.stdCase(c + 1, ['orderedAscending', 'orderedSame', 'orderedDescending'][c + 1], [], $.stdType('ComparisonResult', []));
  });
  def('StringProtocol.trimmingCharacters(in:)', (ctx, s, cs) => {
    const cs0 = characters(s);
    let i = 0, j = cs0.length;
    while (i < j && [...cs0[i]].every((c) => cs.test(c))) i++;
    while (j > i && [...cs0[j - 1]].every((c) => cs.test(c))) j--;
    return cs0.slice(i, j).join('');
  });
  def(['StringProtocol.capitalized', 'StringProtocol.localizedCapitalized'], (v) => capitalized(v));
  def('StringProtocol.localizedUppercase', (v) => v.toUpperCase());
  def('StringProtocol.localizedLowercase', (v) => v.toLowerCase());
  def('StringProtocol.range(of:)', (ctx, s, x) => { const i = text(s).indexOf(text(x)); return i < 0 ? null : new SRange(i, i + text(x).length, false, T.Int); });
  const compare = (a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? 0 : x > y ? 2 : 1; };
  def('StringProtocol.caseInsensitiveCompare(_:)', (ctx, a, b) => $.stdCase(compare(a, b), ['orderedAscending', 'orderedSame', 'orderedDescending'][compare(a, b)], [], $.stdType('ComparisonResult', [])));
  def(['StringProtocol.localizedCaseInsensitiveContains(_:)', 'StringProtocol.localizedStandardContains(_:)'], (ctx, a, b) => a.toLowerCase().includes(b.toLowerCase()));
  def('StringProtocol.padding(toLength:withPad:startingAt:)', (ctx, s, n, padStr, start) => {
    const cs = characters(s);
    if (cs.length >= n) return cs.slice(0, n).join('');
    const pc = characters(padStr);
    let out = s;
    for (let i = 0; cs.length + i < n; i++) out += pc[(Number(start) + i) % pc.length];
    return out;
  });
  def('StringProtocol.appending(_:)', (ctx, a, b) => text(a) + text(b));
  def('String.init(contentsOfFile:)', () => { throw new Trap('Swiftling runs in the browser: there is no file system to read from', 133); });

  // CharacterSet.
  for (const name of Object.keys(CHARSETS)) def(`CharacterSet.static.${name}`, () => CHARSETS[name]);
  def('CharacterSet.init(charactersIn:)', (ctx, s) => { const cs = new Set([...s]); return set((c) => cs.has(c)); });
  def('CharacterSet.init()', () => set(() => false));
  def('CharacterSet.inverted', (v) => set((c) => !v.test(c)));
  def('CharacterSet.contains(_:)', (ctx, v, scalar) => v.test(typeof scalar === 'number' ? String.fromCodePoint(scalar) : scalar));
  def('CharacterSet.union(_:)', (ctx, a, b) => set((c) => a.test(c) || b.test(c)));
  def('CharacterSet.insert(charactersIn:)', (ctx, box, s) => { const old = box.v; const cs = new Set([...s]); box.v = set((c) => old.test(c) || cs.has(c)); });

  // Date.
  const now = () => Date.now() / 1000;
  def(['Date.init()', 'Date.static.now'], () => ({ t: now(), $date: true }));
  def('Date.init(timeIntervalSince1970:)', (ctx, t) => ({ t: Number(t), $date: true }));
  def('Date.timeIntervalSince1970', (v) => v.t);
  def('Date.timeIntervalSinceNow', (v) => v.t - now());
  def('Date.timeIntervalSince(_:)', (ctx, a, b) => a.t - b.t);
  def('Date.addingTimeInterval(_:)', (ctx, a, dt) => ({ t: a.t + Number(dt), $date: true }));
  def('Date.description', (v) => new Date(v.t * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' +0000'));
}

/** The error function (Abramowitz and Stegun 7.1.26, |error| < 1.5e-7) refined by its Taylor series near zero. */
function erf(x) {
  if (Math.abs(x) < 0.5) {
    let sum = x, term = x;
    for (let n = 1; n < 30; n++) { term *= -x * x / n; sum += term / (2 * n + 1); }
    return (2 / Math.sqrt(Math.PI)) * sum;
  }
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

/** The gamma function by the Lanczos approximation (g = 7), with reflection below 1/2. */
function gamma(x) {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * a;
}

function nextAfter(x, y) {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === y) return y;
  if (x === 0) return y > 0 ? 5e-324 : -5e-324;
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  let bits = buf.getBigInt64(0);
  bits += (y > x) === (x > 0) ? 1n : -1n;
  buf.setBigInt64(0, bits);
  return buf.getFloat64(0);
}

export const decimalOps = {
  add: (a, b) => Dec.of(a).add(Dec.of(b)), sub: (a, b) => Dec.of(a).sub(Dec.of(b)), mul: (a, b) => Dec.of(a).mul(Dec.of(b)),
  div: (a, b) => Dec.of(a).div(Dec.of(b)), neg: (a) => new Dec(-Dec.of(a).m, Dec.of(a).e),
  eq: (a, b) => Dec.of(a).cmp(Dec.of(b)) === 0, lt: (a, b) => Dec.of(a).cmp(Dec.of(b)) < 0,
};
