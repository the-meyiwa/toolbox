// Compiles a checked Swift file to JavaScript that runs on src/runtime. Types
// come from the checker; generic code takes type descriptors as hidden
// arguments, as Swift passes metadata; value types copy where Swift copies.
import * as T from './types.js';
import { TypeDecl } from './decls.js';

const JS_RESERVED = new Set(['arguments', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'eval', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface',
  'let', 'new', 'null', 'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield', 'NaN', 'Infinity', 'Object', 'Array', 'String', 'Number', 'Math', 'Map', 'Set']);

const INT_NAMES = new Set(['Int', 'Int8', 'Int16', 'Int32', 'Int64', 'UInt', 'UInt8', 'UInt16', 'UInt32', 'UInt64']);
const ARITH = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'rem' };

/** `append(_:)`, `init(repeating:count:)`, `count`: a member's Swift full name. */
export function keyName(d) {
  const ps = d.syntax?.params;
  if (d.kind === 'var' || d.kind === 'typealias' || !ps) return d.kind === 'init' ? 'init()' : d.name;
  const base = d.kind === 'init' ? 'init' : d.kind === 'subscript' ? 'subscript' : d.name;
  return `${base}(${ps.map((p) => `${p.label ?? '_'}:`).join('')})`;
}

export function generate(file, world) {
  return new Gen(world).program(file);
}

class Gen {
  constructor(world) {
    this.w = world;
    this.names = new WeakMap();
    this.used = new Set();
    this.hoisted = [];           // module-level constants (descriptors, contexts)
    this.hoistKeys = new Map();
    this.typeCode = [];          // classes and descriptors of user types
    this.fn = null;              // current function frame: { temps, generics: Map(param → code), self }
    this.labels = [];            // Swift break/continue targets → JS labels
    this.labelCount = 0;
    this.methodNames = new WeakMap();
  }

  // ── names ─────────────────────────────────────────────────────────────────

  name(obj, base) {
    let n = this.names.get(obj);
    if (n) return n;
    let s = String(base || obj.name || 'v').replace(/`/g, '').replace(/[^A-Za-z0-9_$]/g, (c) => `$${c.codePointAt(0).toString(36)}`);
    if (/^[0-9]/.test(s)) s = `_${s}`;
    if (JS_RESERVED.has(s)) s = `${s}_`;
    let cand = s;
    for (let i = 1; this.used.has(cand); i++) cand = `${s}_${i}`;
    this.used.add(cand);
    this.names.set(obj, cand);
    return cand;
  }

  temp() {
    const t = `$t${this.fn.temps.length}`;
    this.fn.temps.push(t);
    return t;
  }

  label() { return `L${++this.labelCount}`; }

  hoist(key, code) {
    let n = this.hoistKeys.get(key);
    if (n) return n;
    n = `$h${this.hoistKeys.size}`;
    this.hoistKeys.set(key, n);
    this.hoisted.push(`const ${n} = ${code};`);
    return n;
  }

  // ── program ───────────────────────────────────────────────────────────────

  program(file) {
    const body = [];
    this.fn = { temps: [], generics: new Map(), kind: 'top' };
    const types = [];
    const collect = (s) => { if (['Struct', 'Class', 'Enum', 'Actor'].includes(s.type)) types.push(this.w.types.get(s.name)); };
    file.body.forEach(collect);
    for (const d of types) this.typeDecl(d);
    for (const e of this.w.userExtensions) this.extensionDecl(e);
    this.stdConformances();
    for (const s of file.body) {
      if (s.type === 'Func') { body.push(this.funcDecl(s.decl || (this.w.globals.get(s.name) || []).find((g) => g.syntax === s))); continue; }
      const code = this.stmt(s);
      if (code) body.push(code);
    }
    const temps = this.fn.temps.length ? `let ${this.fn.temps.join(', ')};\n` : '';
    // Types first: hoisted descriptors refer to their classes; type code only reads hoisted constants lazily.
    return `"use strict";\n${this.typeCode.join('\n')}\n${this.hoisted.join('\n')}\n${temps}${body.join('\n')}\n`;
  }

  // ── type descriptors ──────────────────────────────────────────────────────

  /** A JS expression for the runtime descriptor of a checker type. */
  desc(t) {
    t = T.resolve(T.zonk(t));
    if (!t || T.isError(t)) return '$T.Any';
    const fixed = this.fixedDesc(t);
    if (fixed) return fixed;
    this.scoped = true;  // depends on the function's generic parameters: not hoistable
    switch (t.k) {
      case 'param': return this.genericDesc(t.decl);
      case 'self': return this.fn.selfDesc || '$T.Any';
      case 'assoc': {
        const n = this.w.normalize(t);
        if (n !== t && T.resolve(n).k !== 'assoc') return this.desc(n);
        return `$.assoc(${this.desc(t.base)}, ${JSON.stringify(t.name)})`;
      }
      case 'nominal': return this.nominalDesc(t, (x) => this.desc(x));
      case 'tuple': return `$.tup([${t.elems.map((e) => this.desc(e.type)).join(', ')}], ${JSON.stringify(t.elems.map((e) => e.label || null))})`;
      case 'meta': return `$.meta(${this.desc(t.inst)})`;
      case 'var': return t.literal && t.fallback ? this.desc(t.fallback) : '$T.Any';
      default: return '$T.Any';
    }
  }

  /** A descriptor with no generic parameters in it, hoisted to one module constant. */
  fixedDesc(t) {
    if (T.hasVars(t) || mentionsParam(t)) return null;
    const key = T.typeName(t);
    if (this.hoistKeys.has(`d:${key}`)) return this.hoistKeys.get(`d:${key}`);
    const code = this.descCode(t);
    return code ? this.hoist(`d:${key}`, code) : null;
  }

  descCode(t) {
    switch (t.k) {
      case 'nominal': return this.nominalDesc(t, (x) => this.fixedDesc(x) || this.descCode(T.resolve(x)));
      case 'tuple': return t.elems.length ? `$.tup([${t.elems.map((e) => this.fixedDesc(e.type)).join(', ')}], ${JSON.stringify(t.elems.map((e) => e.label || null))})` : '$T.Void';
      case 'func': return '$T.Func';
      case 'exist': return `$.exist(${JSON.stringify(t.protocols.map((p) => p.name))})`;
      case 'meta': return `$.meta(${this.fixedDesc(t.inst)})`;
      default: return null;
    }
  }

  nominalDesc(t, sub) {
    const d = t.decl;
    const std = this.w.std;
    if (d.stdlib) {
      if (INT_NAMES.has(d.name) || ['Double', 'Float', 'Bool', 'String', 'Character', 'Substring', 'Never'].includes(d.name)) return `$T.${d.name}`;
      if (d === std.Array || d === std.ArraySlice || d === std.ContiguousArray) return `$.arr(${sub(t.args[0])}${d === std.Array ? '' : `, ${JSON.stringify(d.name)}`})`;
      if (d === std.Dictionary) return `$.dict(${sub(t.args[0])}, ${sub(t.args[1])})`;
      if (d === std.Set) return `$.set(${sub(t.args[0])})`;
      if (d === std.Optional) return `$.opt(${sub(t.args[0])})`;
      if (d === std.Range) return `$.range(${sub(t.args[0])}, false)`;
      if (d === std.ClosedRange) return `$.range(${sub(t.args[0])}, true)`;
      if (d.name === 'Scalar') return '$T.Scalar';
      return `$.stdType(${JSON.stringify(d.name)}, [${t.args.map(sub).join(', ')}])`;
    }
    const D = this.typeName(d);
    return d.allGenerics.length ? `${D}.$desc([${t.args.map(sub).join(', ')}])` : `${D}.$d`;
  }

  genericDesc(g) {
    const o = g.origin || g;
    const code = this.fn.generics.get(o) || this.fn.generics.get(g);
    if (code) return code;
    // A parameter of the enclosing type, reached through self's descriptor.
    if (this.fn.selfArgs && o.owner && this.fn.selfArgs.has(o)) return this.fn.selfArgs.get(o);
    return '$T.Any';
  }

  typeName(d) { return this.name(d, `${d.parent ? `${this.typeName(d.parent)}_` : ''}${d.name}`); }

  // ── user types ────────────────────────────────────────────────────────────

  typeDecl(d) {
    const w = this.w;
    const D = this.typeName(d);
    const stored = this.storedProps(d);
    const lines = [];
    const sup = d.isClass ? w.superclassDecl(d) : null;
    lines.push(`class ${D}${sup && !sup.stdlib ? ` extends ${this.typeName(sup)}` : ''} {`);
    if (d.kind !== 'class') {
      lines.push(`  $cp() { const o = Object.create(${D}.prototype); ${d.kind === 'enum' ? 'o.$c = this.$c; o.$p = $.cp(this.$p);' : stored.map((m) => `o.${this.field(m)} = $.cp(this.${this.field(m)});`).join(' ')}${d.allGenerics.length ? ' o.$t = this.$t;' : ''} return o; }`);
    }
    lines.push('}');
    this.typeCode.push(lines.join('\n'));
    this.layout(d, stored, sup);
    // Methods and properties become prototype members; statics become class members.
    const saved = this.fn;
    for (const [, ms] of d.members) for (const m of ms) this.member(d, m, null);
    this.fn = saved;
    this.descriptor(d);
    for (const n of d.nested.values()) if (n instanceof TypeDecl) this.typeDecl(n);
  }

  /**
   * A library type adopting the program's protocol (`extension Int: Describable`):
   * its witnesses go into this run's overlay, never onto the shared descriptor.
   */
  stdConformances() {
    const w = this.w;
    const done = new Set();
    for (const e of w.userExtensions) {
      const d = e.target;
      if (!d.stdlib || !e.syntax?.inherits?.length) continue;
      for (const ref of e.syntax.inherits) {
        const t = T.resolve(w.resolveType(ref, w.typeScope(d, e)));
        if (t?.k !== 'exist') continue;
        for (const p0 of t.protocols) for (const p of w.inheritedProtocols(p0)) {
          if (p.stdlib || done.has(`${d.name}:${p.name}`)) continue;
          done.add(`${d.name}:${p.name}`);
          this.typeCode.push(`$.addProtocol(${JSON.stringify(d.name)}, ${JSON.stringify(p.name)});`);
          for (const [name, reqs] of p.members) for (const r of reqs) {
            if (r.kind === 'typealias' || r.kind === 'assoc') continue;
            const impl = w.members(d.declaredType, name).find((c) => c.decl.kind === r.kind && c.decl !== r && !c.decl.requirement && keyName(c.decl) === keyName(r) && !c.decl.stdlib);
            if (!impl) continue;
            const f = this.freeName(impl.decl) + (impl.decl.kind === 'var' ? '$get' : '');
            this.typeCode.push(`$.addWitness(${JSON.stringify(d.name)}, ${JSON.stringify(`${p.name}.${keyName(r)}`)}, (...a) => ${f}(...a));`);
          }
        }
      }
    }
  }

  /** Default values of stored properties, the memberwise parameter order, enum cases and raw values. */
  layout(d, stored, sup) {
    const w = this.w;
    const D = this.typeName(d);
    const saved = this.fn;
    this.fn = { temps: [], generics: new Map(), owner: d, selfArgs: new Map(), self: 'o', selfDesc: 'o.$t' };
    d.allGenerics.forEach((g, i) => this.fn.selfArgs.set(g, `o.$t.args[${i}]`));
    const inits = [];
    for (const m of stored) {
      const s = m.syntax;
      if (s.init) inits.push(`o.${this.field(m)} = ${this.rv(s.init)};`);
      else if (!s.isLet && w.isOptional(w.varType(m))) inits.push(`o.${this.field(m)} = null;`);
    }
    const temps = this.tempsLine();
    this.fn = saved;
    const superDefaults = sup && !sup.stdlib ? `${this.typeName(sup)}.$defaults(o); ` : '';
    this.typeCode.push(`${D}.$defaults = function (o) {${temps} ${superDefaults}${inits.join(' ')} };`);
    const mw = stored.filter((m) => !(m.syntax.isLet && m.syntax.init)).map((m) => JSON.stringify(this.field(m)));
    this.typeCode.push(`${D}.$mw = [${mw.join(', ')}];`);
    for (const m of stored) {
      const s = m.syntax;
      if (!s.accessors?.willSet && !s.accessors?.didSet) continue;
      this.observed(d, m);
    }
    if (d.kind === 'enum') {
      this.typeCode.push(`${D}.$case = (i, p, d) => { const o = Object.create(${D}.prototype); o.$c = i; o.$p = p && p.length ? p : null; if (d && d !== ${D}.$d) o.$t = d; return o; };`);
      const raws = this.rawValues(d);
      if (raws) {
        this.typeCode.push(`${D}.$raw = [${raws.join(', ')}];`);
        this.typeCode.push(`${D}.$fromRaw = (v, d) => { const i = ${D}.$raw.findIndex((r) => $.eqv(r, v)); return i < 0 ? null : ${D}.$case(i, null, d); };`);
        this.typeCode.push(`Object.defineProperty(${D}.prototype, 'rawValue', { get() { return ${D}.$raw[this.$c]; }, configurable: true });`);
      }
      this.typeCode.push(`${D}.$allCases = (d) => new $.SArray(${JSON.stringify(d.cases.map((_, i) => i))}.map((i) => ${D}.$case(i, null, d)), d);`);
      this.typeCode.push(`Object.defineProperty(${D}, 'allCases', { get() { return ${D}.$allCases(${D}.$d); }, configurable: true });`);
      this.typeCode.push(`${D}.$descOf = (v) => v.$t;`);
    }
  }

  /** Raw values: written ones, else Int counting up from the last written, else the case name for String. */
  rawValues(d) {
    const raw = d.rawType ? T.resolve(d.rawType) : null;
    if (!raw) return null;
    const isString = raw.k === 'nominal' && raw.decl === this.w.std.String;
    let next = 0n;
    return d.cases.map((c) => {
      const r = c.syntax?.raw;
      if (r) {
        if (r.type === 'IntLit') { next = (r.value ?? 0n) + 1n; return String(r.value ?? 0n); }
        return this.withTop(() => this.rv(r));
      }
      if (isString) return JSON.stringify(c.name);
      const v = next; next += 1n;
      return String(v);
    });
  }

  withTop(f) { const saved = this.fn; this.fn = { temps: [], generics: new Map() }; try { return f(); } finally { this.fn = saved; } }

  /** A stored property with willSet/didSet: a backing slot behind an accessor pair. */
  observed(d, m) {
    const D = this.typeName(d);
    const f = this.field(m);
    const s = m.syntax;
    const saved = this.fn;
    this.fn = this.frame({ owner: d, decl: m });
    const will = s.accessors.willSet ? `{ const ${this.local(s.accessors.willSet.valueLocal)} = v;\n${this.block(s.accessors.willSet.body.body)}\n}` : '';
    const did = s.accessors.didSet ? `{ const ${s.accessors.didSet.valueLocal ? this.local(s.accessors.didSet.valueLocal) : '$old'} = old;\n${this.block(s.accessors.didSet.body.body)}\n}` : '';
    const temps = this.tempsLine();
    this.fn = saved;
    this.typeCode.push(`Object.defineProperty(${D}.prototype, ${JSON.stringify(f)}, { get() { return this.$$${f}; }, set(v) { if (!('$$${f}' in this)) { this.$$${f} = v; return; } const self = this;${temps} const old = this.$$${f}; ${will} this.$$${f} = v; ${did} }, configurable: true });`);
  }

  extensionDecl(e) {
    const d = e.target;
    for (const [, ms] of e.members) for (const m of ms) this.member(d, m, e);
  }

  storedProps(d) {
    return [...d.members.values()].flat().filter((m) => m.kind === 'var' && !m.static && m.syntax && !m.syntax.computed);
  }

  /** A property's JS name: its Swift name, so an override lands on the same slot (Swift allows one property per name). */
  field(m) { return `f_${jsSafe(m.name)}`; }

  /** A method's JS name: full name plus parameter types, so overloads differ and overrides coincide. */
  methodName(m) {
    let n = this.methodNames.get(m);
    if (n) return n;
    const types = m.kind === 'case' ? [] : (this.w.sig(m).params || []).map((p) => T.typeName(T.zonk(p.type)));
    n = `${m.kind === 'init' ? 'i' : 'm'}_${jsSafe(keyName(m))}${types.length ? `$${jsSafe(types.join(','))}` : ''}`;
    this.methodNames.set(m, n);
    return n;
  }

  /** Where a member of `d` lives in JS: the prototype, the class, or a free function for stdlib types. */
  memberHost(d, m) {
    if (d.stdlib || d.isProtocol) return null;
    return m.static || m.kind === 'init' ? this.typeName(d) : `${this.typeName(d)}.prototype`;
  }

  member(d, m, ext) {
    const host = this.memberHost(d, m);
    const saved = this.fn;
    this.fn = this.frame({ owner: d, ext, isStatic: !!m.static || m.kind === 'init', decl: m });
    try {
      switch (m.kind) {
        case 'func': {
          if (!m.syntax?.body) return;
          const fnCode = this.functionCode(m, m.syntax, { method: true });
          if (host) this.typeCode.push(`${host}.${this.methodName(m)} = ${fnCode};`);
          else this.typeCode.push(`const ${this.freeName(m)} = ${fnCode};`);
          return;
        }
        case 'init': {
          if (!m.syntax?.body) return;
          const code = this.initCode(d, m);
          if (host) this.typeCode.push(`${host}.${this.methodName(m)} = ${code};`);
          else this.typeCode.push(`const ${this.freeName(m)} = ${code};`);
          return;
        }
        case 'var': {
          const s = m.syntax;
          if (m.static && !s.computed && s.init) {
            // A static stored property: initialized lazily on first use, as Swift does.
            const init = this.rv(s.init);
            const slot = this.name({}, `s_${m.name}`);
            this.typeCode.push(`let ${slot}, ${slot}$set = false;`);
            this.typeCode.push(`Object.defineProperty(${this.typeName(d)}, ${JSON.stringify(this.field(m))}, { get() { if (!${slot}$set) { ${slot} = ${init}; ${slot}$set = true; } return ${slot}; }, set(v) { ${slot} = v; ${slot}$set = true; }, configurable: true });`);
            return;
          }
          if (s.computed || s.accessors?.get) {
            const getter = this.accessorCode(m, s.accessors.get, 'get');
            const setter = s.accessors.set ? this.accessorCode(m, s.accessors.set, 'set') : null;
            const target = host || null;
            if (target) this.typeCode.push(`Object.defineProperty(${target}, ${JSON.stringify(this.field(m))}, { get: ${getter}${setter ? `, set: ${setter}` : ''}, configurable: true });`);
            else {
              this.typeCode.push(`const ${this.freeName(m)}$get = ${getter};`);
              if (setter) this.typeCode.push(`const ${this.freeName(m)}$set = ${setter};`);
            }
          }
          return;
        }
        case 'subscript': {
          const s = m.syntax;
          const get = s.accessors.get ? this.subscriptCode(m, s.accessors.get, 'get') : null;
          const set = s.accessors.set ? this.subscriptCode(m, s.accessors.set, 'set') : null;
          const n = this.methodName(m);
          if (host) {
            if (get) this.typeCode.push(`${host}.${n}$get = ${get};`);
            if (set) this.typeCode.push(`${host}.${n}$set = ${set};`);
          } else {
            if (get) this.typeCode.push(`const ${this.freeName(m)}$get = ${get};`);
            if (set) this.typeCode.push(`const ${this.freeName(m)}$set = ${set};`);
          }
          return;
        }
        default:
      }
    } finally {
      this.fn = saved;
    }
  }

  freeName(m) { return this.name(m, `x_${m.owner?.name || 'g'}_${keyName(m).replace(/[():]/g, '_')}`); }

  /** A function frame: temps, generic parameter descriptors, self. */
  frame({ owner = null, ext = null, isStatic = false, decl = null, closure = false } = {}) {
    const outer = this.fn;
    const f = { temps: [], generics: new Map(closure && outer ? outer.generics : []), owner, ext, isStatic, decl, closure, outer };
    if (closure && outer) { f.self = outer.self; f.selfDesc = outer.selfDesc; f.selfArgs = outer.selfArgs; f.owner = outer.owner; f.inits = outer.inits; f.initSelf = outer.initSelf; }
    if (!closure && owner) {
      if (owner.isProtocol || owner.stdlib) {
        f.self = 'self';
        f.selfDesc = '$Self';
        if (owner.isProtocol) f.generics.set(owner.selfParam, '$Self');
      } else {
        f.self = 'self';
        f.selfDesc = isStatic ? `${this.typeName(owner)}.$d` : 'self.$t';
      }
      // A generic type's parameters come from self's descriptor.
      const gens = owner.allGenerics || [];
      if (gens.length && !owner.stdlib && !owner.isProtocol) {
        f.selfArgs = new Map();
        const base = isStatic ? '$Self' : 'self.$t';
        gens.forEach((g, i) => f.selfArgs.set(g, `${base}.args[${i}]`));
        if (isStatic) f.selfDesc = '$Self';
      }
      if (owner.stdlib && gens.length) {
        f.selfArgs = new Map();
        gens.forEach((g, i) => f.selfArgs.set(g, `$Self.args[${i}]`));
      }
      if (ext) for (const g of this.w.extGenerics?.(ext) || []) if (g.origin && f.selfArgs?.has(g.origin)) f.selfArgs.set(g, f.selfArgs.get(g.origin));
    }
    return f;
  }

  /** Hidden parameters: descriptors for the function's own generic parameters (and Self outside a user type). */
  genericParams(m) {
    const out = [];
    const owner = m?.owner;
    const needSelf = owner && (owner.isProtocol || owner.stdlib || (m.static && owner.allGenerics?.length) || (m.kind === 'init' && owner.allGenerics?.length));
    if (needSelf) out.push('$Self');
    for (const g of m?.generics || []) {
      const n = this.name(g, `$G_${g.name}`);
      this.fn.generics.set(g, n);
      out.push(n);
    }
    return out;
  }

  functionCode(m, s, { method = false } = {}) {
    const hidden = this.genericParams(m);
    const params = this.paramList(s);
    // Outside a user type, self is a parameter: the value, or for a mutating method a box to write back through.
    const selfParam = this.fn.owner && (this.fn.owner.stdlib || this.fn.owner.isProtocol) && !m.static ? (m.syntax?.mutating ? ['$sb'] : ['self']) : [];
    if (selfParam[0] === '$sb') this.fn.selfBox = '$sb';
    const body = this.bodyCode(s.body, { result: this.w.sig(m).result, stmtsImplicit: true });
    const selfLine = method && this.fn.self === 'self' && !this.fn.owner?.stdlib && !this.fn.owner?.isProtocol ? ' const self = this;' : '';
    return `function (${[...selfParam, ...params, ...hidden].join(', ')}) {${selfLine}${this.tempsLine()}${body}}`;
  }

  paramList(s) {
    return (s.paramLocals || []).map((l, i) => {
      const n = this.local(l);
      const p = s.params?.[i];
      if (p?.default && !l.inout) return `${n} = ${this.rv(p.default)}`;
      return n;
    });
  }

  tempsLine() { return this.fn.temps.length ? ` let ${this.fn.temps.join(', ')};` : ''; }

  bodyCode(block, { result = T.VOID, stmtsImplicit = false } = {}) {
    const stmts = block?.body || [];
    if (stmtsImplicit && stmts.length === 1 && stmts[0].implicitReturn) {
      const e = stmts[0].expr;
      const r = T.resolve(T.zonk(result));
      if (!r || T.isVoid(r)) return `\n${this.expr(e)};\n`;
      return `\nreturn ${this.rv(e)};\n`;
    }
    return `\n${this.block(stmts)}\n`;
  }

  initCode(d, m) {
    const s = m.syntax;
    const hidden = this.genericParams(m);
    const params = this.paramList(s);
    this.fn.inits = true;
    const body = this.block(s.body.body);
    // Called by $.construct with `this` a fresh instance that already holds the default values.
    return `function (${[...params, ...hidden].join(', ')}) { const self = this;${this.tempsLine()}\n${body}\n}`;
  }

  accessorCode(m, a, kind) {
    const saved = this.fn.temps;
    this.fn.temps = [];
    let head = '';
    if (kind === 'set') head = this.local(a.valueLocal);
    const std = this.fn.owner?.stdlib || this.fn.owner?.isProtocol;
    const params = std ? (m.static ? ['$Self'] : ['self', '$Self']) : [];
    if (kind === 'set') params.unshift(head);
    const body = kind === 'get' ? this.bodyCode(a.body, { result: this.w.varType(m), stmtsImplicit: true }) : `\n${this.block(a.body.body)}\n`;
    const code = `function (${params.join(', ')}) {${std ? '' : ' const self = this;'}${this.tempsLine()}${body}}`;
    this.fn.temps = saved;
    return code;
  }

  subscriptCode(m, a, kind) {
    const saved = this.fn.temps;
    this.fn.temps = [];
    const params = (a.paramLocals || []).map((l) => this.local(l));
    if (kind === 'set') params.unshift(this.local(a.valueLocal));
    const body = kind === 'get' ? this.bodyCode(a.body, { result: this.w.sig(m).result, stmtsImplicit: true }) : `\n${this.block(a.body.body)}\n`;
    const code = `function (${params.join(', ')}) { const self = this;${this.tempsLine()}${body}}`;
    this.fn.temps = saved;
    return code;
  }

  funcDecl(m) {
    if (!m?.syntax?.body) return '';
    const saved = this.fn;
    this.fn = { temps: [], generics: new Map(saved?.generics || []), kind: 'func', decl: m, self: saved?.self, selfDesc: saved?.selfDesc, selfArgs: saved?.selfArgs, owner: saved?.owner };
    const code = this.functionCode(m, m.syntax);
    this.fn = saved;
    return `const ${this.name(m, `f_${m.name}`)} = ${code};`;
  }

  /** The runtime descriptor of a user type: names, reflection, protocol witnesses. */
  descriptor(d) {
    const w = this.w;
    const D = this.typeName(d);
    const gens = d.allGenerics;
    const kind = d.kind === 'actor' ? 'class' : d.kind;
    const qual = (args) => `main.${this.qualName(d)}${gens.length ? `<${args}>` : ''}`;
    const conf = w.conformances(d).map((c) => c.protocol);
    const protoNames = [...new Set(conf.map((p) => p.name))];
    const fields = this.storedProps(d).filter((m) => !m.static).map((m) => `{ name: ${JSON.stringify(m.name)}, js: ${JSON.stringify(this.field(m))}, t: () => ${this.withSelfArgs(d, 'd', () => this.desc(w.varType(m)))} }`);
    const cases = d.kind === 'enum' ? d.cases.map((c) => {
      const ps = c.syntax?.params ? w.sig(c).params.map((p) => `{ label: ${JSON.stringify(p.label || null)}, t: () => ${this.withSelfArgs(d, 'd', () => this.desc(p.type))} }`) : [];
      return `{ name: ${JSON.stringify(c.name)}, payload: [${ps.join(', ')}] }`;
    }) : null;
    const custom = [];
    const findMember = (name) => w.members(d.declaredType, name).find((c) => c.decl.kind === 'var' && !c.decl.static && !c.decl.stdlib && (c.decl.syntax?.computed || c.decl.syntax));
    if (protoNames.includes('CustomStringConvertible')) { const dm = findMember('description'); if (dm) custom.push(`description: (v) => v.${this.field(dm.decl)}`); }
    if (protoNames.includes('CustomDebugStringConvertible')) { const dm = findMember('debugDescription'); if (dm) custom.push(`debugDescription: (v) => v.${this.field(dm.decl)}`); }
    const make = (argsCode) => `$.nominal({ kind: ${JSON.stringify(kind)}, name: ${gens.length ? `${JSON.stringify(this.qualName(d, true))} + '<' + ${argsCode}.map((a) => a.name).join(', ') + '>'` : JSON.stringify(this.qualName(d, true))},
  qname: ${gens.length ? `'main.${this.qualName(d)}<' + ${argsCode}.map((a) => a.qname).join(', ') + '>'` : JSON.stringify(qual(''))}, args: ${argsCode}, cls: ${D},
  fields: () => [${fields.join(', ')}], cases: ${cases ? `[${cases.join(', ')}]` : 'null'}, custom: { ${custom.join(', ')} },
  protocols: ${JSON.stringify(protoNames)}, eq: ${this.eqCode(d)}, hkey: ${this.hkeyCode(d)}, lt: ${this.ltCode(d)} })`;
    if (gens.length) {
      this.typeCode.push(`${D}.$descs = new Map();\n${D}.$desc = (args) => { const k = args.map($.did).join(','); let d = ${D}.$descs.get(k); if (!d) { d = ${make('args')}; ${D}.$descs.set(k, d); ${D}.$witness(d); } return d; };`);
    } else {
      this.typeCode.push(`${D}.$d = ${make('[]')};\n${D}.prototype.$t = ${D}.$d;`);
    }
    this.typeCode.push(`${D}.$witness = (d) => { ${this.witnessCode(d)} };${gens.length ? '' : `\n${D}.$witness(${D}.$d);`}`);
  }

  qualName(d, short = false) {
    const parts = [];
    for (let x = d; x; x = x.parent) parts.unshift(x.name);
    return short ? d.name : parts.join('.');
  }

  withSelfArgs(d, via, fn) {
    const saved = this.fn;
    this.fn = { temps: [], generics: new Map(), selfArgs: new Map(), owner: d };
    d.allGenerics.forEach((g, i) => this.fn.selfArgs.set(g, `${via}.args[${i}]`));
    try { return fn(); } finally { this.fn = saved; }
  }

  /** Synthesized == for Equatable structs/enums, and a user's own == when written. */
  eqCode(d) {
    const w = this.w;
    const own = w.members(d.declaredType, '==').find((c) => c.decl.kind === 'func' && !c.decl.stdlib && c.decl.owner === d);
    if (own) return `(a, b) => ${this.typeName(d)}.${this.methodName(own.decl)}(a, b)`;
    const eqd = w.conformances(d).some((c) => c.protocol.name === 'Equatable');
    if (!eqd) return d.kind === 'class' ? '(a, b) => a === b' : 'null';
    if (d.kind === 'class') return '(a, b) => a === b';
    if (d.kind === 'enum') return '(a, b) => a.$c === b.$c && $.eqPayload(a, b)';
    return `(a, b) => ${this.storedProps(d).filter((m) => !m.static).map((m) => `$.eqv(a.${this.field(m)}, b.${this.field(m)})`).join(' && ') || 'true'}`;
  }

  hkeyCode(d) {
    const w = this.w;
    const conf = w.conformances(d).some((c) => c.protocol.name === 'Hashable');
    if (!conf) return 'null';
    const own = w.members(d.declaredType, 'hash').find((c) => c.decl.kind === 'func' && !c.decl.stdlib);
    if (own) return `(v) => $.userHash(v, (h) => v.${this.methodName(own.decl)}(h))`;
    if (d.kind === 'enum') return `(v) => v.$c + ':' + (v.$p ? v.$p.map((x) => $.hk(x)).join(',') : '')`;
    if (d.kind === 'class') return 'null';
    return `(v) => '(' + ${this.storedProps(d).filter((m) => !m.static).map((m) => `$.hk(v.${this.field(m)})`).join(" + ',' + ") || "''"} + ')'`;
  }

  ltCode(d) {
    const own = this.w.members(d.declaredType, '<').find((c) => c.decl.kind === 'func' && !c.decl.stdlib && c.decl.owner === d);
    if (own) return `(a, b) => ${this.typeName(d)}.${this.methodName(own.decl)}(a, b)`;
    if (d.kind === 'enum' && this.w.conformances(d).some((c) => c.protocol.name === 'Comparable')) return '(a, b) => a.$c < b.$c';
    return 'null';
  }

  /** Protocol witnesses by requirement key, for dispatch through generics and existentials. */
  witnessCode(d) {
    const w = this.w;
    const out = [];
    const seen = new Set();
    for (const c of w.conformances(d)) {
      const p = c.protocol;
      if (p.stdlib && !['Sequence', 'IteratorProtocol', 'Collection', 'Equatable', 'Comparable', 'Hashable', 'CustomStringConvertible', 'CaseIterable', 'RawRepresentable', 'Identifiable'].includes(p.name) && !p.members.size) continue;
      for (const [name, reqs] of p.members) {
        for (const r of reqs) {
          if (r.kind === 'typealias' || r.kind === 'assoc') continue;
          const key = `${p.name}.${keyName(r)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const impl = this.findWitness(d, r, name);
          if (impl) out.push(`d.w[${JSON.stringify(key)}] = ${impl};`);
        }
      }
    }
    // Associated types, for `T.Element` inside generic code.
    const assoc = [];
    for (const c of w.conformances(d)) for (const [n] of c.protocol.assocTypes || []) {
      const t = w.assocWitness?.(d, n);
      if (t) assoc.push(`${JSON.stringify(n)}: () => ${this.withSelfArgs(d, 'd', () => this.desc(t))}`);
    }
    if (assoc.length) out.push(`d.assocs = { ${assoc.join(', ')} };`);
    return out.join(' ');
  }

  findWitness(d, r, name) {
    const w = this.w;
    const cands = w.members(d.declaredType, name).filter((c) => c.decl.kind === r.kind && c.decl !== r && !c.decl.requirement && keyName(c.decl) === keyName(r)
      && !!c.decl.static === !!r.static);
    const own = cands.find((c) => !c.decl.owner?.isProtocol) || cands[0];
    if (!own) {
      if (r.kind === 'var' && name === 'rawValue' && d.kind === 'enum') return '(s) => s.rawValue';
      // A struct's memberwise `init(rawValue:)` (an OptionSet's) satisfies RawRepresentable.
      if (r.kind === 'init' && keyName(r) === 'init(rawValue:)' && d.kind === 'struct') return `(r) => $.memberwise(${this.typeName(d)}, d, [r])`;
      if (r.kind === 'var' && name === 'allCases' && d.kind === 'enum') return `() => ${this.typeName(d)}.allCases`;
      return null;
    }
    const m = own.decl;
    const D = this.typeName(d);
    // Its own iterator: makeIterator hands back a copy of itself.
    if (m.stdlib && name === 'makeIterator' && w.conforms(d.declaredType, w.std.IteratorProtocol)) return '(s) => $.cp(s)';
    if (m.owner?.isProtocol) {
      // A protocol extension's default, called with Self's descriptor.
      const f = this.freeName(m);
      if (m.kind === 'var') return m.static ? `() => ${f}$get(d)` : `(s) => ${f}$get.call(null, s, d)`;
      return m.static ? `(...a) => ${f}(...a, d)` : m.syntax?.mutating ? `(b, ...a) => ${f}(b, ...a, d)` : `(s, ...a) => ${f}(s, ...a, d)`;
    }
    if (m.kind === 'var') return m.static ? `() => ${D}.${this.field(m)}` : `(s) => s.${this.field(m)}`;
    if (m.kind === 'init') return `(...a) => $.construct(${D}, ${D}.${this.methodName(m)}, d, a)`;
    if (m.kind === 'case') return `(...a) => ${D}.$case(${d.cases.indexOf(m)}, a, d)`;
    if (m.static) return `(...a) => ${D}.${this.methodName(m)}(...a)`;
    return m.syntax?.mutating ? `(b, ...a) => b.v.${this.methodName(m)}(...a)` : `(s, ...a) => s.${this.methodName(m)}(...a)`;
  }

  // ── statements ────────────────────────────────────────────────────────────

  block(stmts) {
    const out = [];
    for (let i = 0; i < stmts.length; i++) {
      const s = stmts[i];
      if (s.type === 'Defer') {
        // What follows runs inside try, the deferred body in finally.
        const rest = this.block(stmts.slice(i + 1));
        out.push(`try {\n${rest}\n} finally {\n${this.block(s.body.body)}\n}`);
        break;
      }
      if (s.type === 'Func') { out.push(this.localFunc(s)); continue; }
      const code = this.stmt(s);
      if (code) out.push(code);
    }
    return out.join('\n');
  }

  localFunc(s) {
    const m = s.decl;
    if (!m) return '';
    const saved = this.fn;
    this.fn = { ...saved, temps: [], generics: new Map(saved.generics), decl: m, closure: true, outer: saved };
    const code = this.functionCode(m, s);
    this.fn = saved;
    return `const ${this.name(m, `f_${m.name}`)} = ${code};`;
  }

  stmt(s) {
    switch (s.type) {
      case 'ExprStmt': return `${this.expr(s.expr)};`;
      case 'Var': return this.varStmt(s);
      case 'Return': return this.returnStmt(s);
      case 'If': return this.ifStmt(s);
      case 'Guard': return this.guardStmt(s);
      case 'While': return this.whileStmt(s);
      case 'Repeat': return this.repeatStmt(s);
      case 'For': return this.forStmt(s);
      case 'Switch': return this.switchStmt(s);
      case 'Break': return `break ${this.target(s.label, 'break')};`;
      case 'Continue': return `continue ${this.target(s.label, 'continue')};`;
      case 'Fallthrough': return `${this.labels.slice().reverse().find((l) => l.kind === 'switch').fall} = true; break ${this.labels.slice().reverse().find((l) => l.kind === 'switch').inner};`;
      case 'Throw': return `throw new $.Thrown(${this.boxed(s.expr, this.w.std.Error ? T.exist([this.w.std.Error]) : null)});`;
      case 'Do': return this.doStmt(s);
      case 'Block': return `{\n${this.block(s.body)}\n}`;
      case 'Struct': case 'Class': case 'Enum': case 'Actor': {
        if (s.localDecl) this.typeDecl(s.localDecl);
        return '';
      }
      default: return '';
    }
  }

  target(label, kind) {
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      if (label ? l.swift === label : kind === 'continue' ? l.kind === 'loop' : l.kind === 'loop' || l.kind === 'switch') return l.js;
    }
    return this.labels[this.labels.length - 1]?.js || '';
  }

  varStmt(s) {
    const ls = s.boundLocals || [];
    if (s.accessors?.get || s.computed) {
      // A local computed variable: a getter (and setter) function.
      const l = ls[0];
      const get = `() => {${this.bodyCode(s.accessors.get.body, { result: l.type, stmtsImplicit: true })}}`;
      const set = s.accessors.set ? `(${this.local(s.accessors.set.valueLocal)}) => {\n${this.block(s.accessors.set.body.body)}\n}` : 'null';
      return `const ${this.local(l)} = { get: ${get}, set: ${set} };`;
    }
    if (s.pattern.type === 'NamePattern') {
      const l = ls[0];
      if (!l) return s.init ? `${this.expr(s.init)};` : '';
      if (s.init) return `let ${this.local(l)} = ${this.rv(s.init)};`;
      // A tuple declared without a value is filled one element at a time, so its shape must exist already.
      return `let ${this.local(l)}${tupleShell(l.type) ? ` = ${tupleShell(l.type)}` : ''};`;
    }
    // A tuple pattern: destructure.
    const names = ls.map((l) => this.local(l));
    if (!s.init) return `let ${names.join(', ')};`;
    const t = this.temp();
    return `${t} = ${this.rv(s.init)};\nlet ${this.destructure(s.pattern, t)};`;
  }

  destructure(p, from) {
    if (p.type === 'NamePattern') return `${this.local(p.local)} = ${from}`;
    if (p.type === 'TuplePattern') return p.elems.map((e, i) => (e.pattern.type === 'WildcardPattern' ? null : this.destructure(e.pattern, `${from}[${i}]`))).filter(Boolean).join(', ');
    return `$_ = ${from}`;
  }

  local(l) {
    if (!l) return '$_';
    if (l.alias) return this.local(l.alias);
    return this.name(l, l.name === '_' ? '$_' : l.name);
  }

  returnStmt(s) {
    if (this.fn.inits) return s.expr?.type === 'NilLit' ? 'return null;' : 'return this;';
    if (!s.expr) return 'return;';
    return `return ${this.rv(s.expr)};`;
  }

  ifStmt(s) {
    const { pre, test } = this.conditions(s.conditions);
    const l = s.label ? this.label() : null;
    if (l) this.labels.push({ swift: s.label, js: l, kind: 'if' });
    const then = this.block(s.then.body);
    let els = '';
    if (s.else) els = s.else.type === 'If' ? ` else {\n${this.ifStmt(s.else)}\n}` : ` else {\n${this.block(s.else.body)}\n}`;
    if (l) this.labels.pop();
    return `${pre}${l ? `${l}: ` : ''}if (${test}) {\n${then}\n}${els}`;
  }

  /** Conditions with bindings: `let` declarations before, one JS test after. */
  conditions(conds) {
    const decls = [];
    const tests = [];
    for (const c of conds) {
      if (c.kind === 'expr') tests.push(this.expr(c.expr));
      else if (c.kind === 'bind') {
        const n = this.local(c.local);
        decls.push(n);
        const t = T.resolve(T.zonk(c.init.ty));
        const inner = this.w.unwrap(t);
        tests.push(`(${n} = ${this.rv(c.init)}) !== null`);
        if (inner && this.mayBeNil(inner)) tests.push(`((${n} = $.unsome(${n})), true)`);
      } else if (c.kind === 'case') {
        const t = this.temp();
        const m = this.pattern(c.pattern, t, T.zonk(c.init.ty));
        decls.push(...m.decls);
        tests.push(`((${t} = ${this.rv(c.init)}), ${m.test})`);
      } else if (c.kind === 'available') tests.push('true');
    }
    return { pre: decls.length ? `let ${decls.join(', ')};\n` : '', test: tests.join(' && ') || 'true' };
  }

  guardStmt(s) {
    const { pre, test } = this.conditions(s.conditions);
    return `${pre}if (!(${test})) {\n${this.block(s.else.body)}\n}`;
  }

  loopLabel(s, kind = 'loop') {
    const l = this.label();
    this.labels.push({ swift: s.label, js: l, kind });
    return l;
  }

  whileStmt(s) {
    const l = this.loopLabel(s);
    const simple = s.conditions.every((c) => c.kind === 'expr');
    let code;
    if (simple) code = `${l}: while (${this.conditions(s.conditions).test}) {\n${this.block(s.body.body)}\n}`;
    else {
      const { pre, test } = this.conditions(s.conditions);
      code = `${l}: while (true) {\n${pre}if (!(${test})) break;\n${this.block(s.body.body)}\n}`;
    }
    this.labels.pop();
    return code;
  }

  repeatStmt(s) {
    const l = this.loopLabel(s);
    const code = `${l}: do {\n${this.block(s.body.body)}\n} while (${this.expr(s.condition)});`;
    this.labels.pop();
    return code;
  }

  forStmt(s) {
    const l = this.loopLabel(s);
    const seqT = T.resolve(T.zonk(s.sequence.ty));
    const x = this.temp();
    let head;
    const range = s.sequence.type === 'Range' && seqT?.k === 'nominal' && (seqT.decl === this.w.std.Range || seqT.decl === this.w.std.ClosedRange)
      && INT_NAMES.has(T.resolve(seqT.args[0])?.decl?.name);
    const bind = this.forBinding(s, x);
    if (range && s.sequence.lower && s.sequence.upper && !s.isCase) {
      // `for i in a..<b` over Int: a plain counting loop (numbers; BigInt ranges go the long way).
      const lo = this.temp(), hi = this.temp();
      const closed = s.sequence.op === '...';
      head = `${lo} = ${this.rv(s.sequence.lower)}; ${hi} = ${this.rv(s.sequence.upper)}; if (${hi} ${closed ? '<' : '<'} ${lo}${closed ? '' : ''}) $.checkRange(${lo}, ${hi}, ${closed});\n${l}: for (${x} of $.countFrom(${lo}, ${hi}, ${closed}))`;
    } else {
      head = `${l}: for (${x} of $.iterate(${this.rv(s.sequence)}, ${this.desc(seqT)}))`;
    }
    const where = s.where ? `if (!(${this.expr(s.where)})) continue;\n` : '';
    const body = this.block(s.body.body);
    this.labels.pop();
    return `${head} {\n${bind}${where}${body}\n}`;
  }

  forBinding(s, x) {
    const p = s.pattern;
    if (s.isCase) {
      const m = this.pattern(p, x, s.elementType);
      return `let ${m.decls.join(', ') || '$_'};\nif (!(${m.test})) continue;\n`;
    }
    if (p.type === 'NamePattern') return `const ${this.local(p.local)} = ${x};\n`;
    if (p.type === 'WildcardPattern') return '';
    return `let ${this.destructure(p, x)};\n`;
  }

  switchStmt(s) {
    const outer = this.label();
    const subj = this.temp();
    const fall = this.temp();
    this.labels.push({ swift: s.label, js: outer, kind: 'switch', fall, inner: outer });
    const st = T.zonk(s.subject.ty);
    const parts = [`${subj} = ${this.rv(s.subject)}; ${fall} = false;`, `${outer}: {`];
    for (const c of s.cases) {
      let test;
      let decls = [];
      if (c.isDefault) test = 'true';
      else {
        const alts = c.patterns.map((p) => this.pattern(p, subj, st));
        // `case .a(let x), .b(let x)`: one variable for every alternative.
        const first = alts[0];
        decls = first.decls;
        alts.forEach((a, i) => { if (i) this.aliasBindings(c.patterns[i], c.patterns[0]); });
        test = alts.map((a) => a.test).join(' || ');
      }
      if (c.where) test = `(${test}) && (${this.expr(c.where)})`;
      const inner = this.label();
      const L = this.labels[this.labels.length - 1];
      L.inner = inner;
      const body = this.block(c.body);
      parts.push(`${decls.length ? `let ${decls.join(', ')};\n` : ''}if (${fall} || (${test})) { ${fall} = false; ${inner}: {\n${body}\n} if (!${fall}) break ${outer}; }`);
    }
    parts.push('}');
    this.labels.pop();
    return parts.join('\n');
  }

  aliasBindings(p, into) {
    const byName = new Map();
    const collect = (q, f) => {
      if (!q) return;
      if (q.type === 'NamePattern' && q.local) f(q);
      for (const k of ['inner', 'sub']) if (q[k]) collect(q[k], f);
      if (q.elems) q.elems.forEach((e) => collect(e.pattern, f));
    };
    collect(into, (q) => byName.set(q.name, q.local));
    collect(p, (q) => { const l = byName.get(q.name); if (l && l !== q.local) q.local.alias = l; });
  }

  doStmt(s) {
    const body = this.block(s.body.body);
    const l = s.label ? this.label() : null;
    if (!s.catches.length) return `${l ? `${l}: ` : ''}{\n${body}\n}`;
    const e = this.temp();
    const box = this.temp();
    // Every clause's bindings are declared before the chain: `else let x; if` is not JavaScript.
    const decls = new Set();
    const branches = s.catches.map((c) => {
      let test = 'true';
      if (c.pattern) {
        const m = this.pattern(c.pattern, box, this.w.std.Error ? T.exist([this.w.std.Error]) : null);
        test = m.test;
        for (const d of m.decls) decls.add(d);
      }
      if (c.where) test = `(${test}) && (${this.expr(c.where)})`;
      const errLine = c.errorLocal ? `const ${this.local(c.errorLocal)} = ${box};\n` : '';
      return `if (${test}) {\n${errLine}${this.block(c.body.body)}\n}`;
    });
    const declLine = decls.size ? `let ${[...decls].join(', ')};\n` : '';
    return `try {\n${body}\n} catch (${e}) {\nif (!(${e} instanceof $.Thrown)) throw ${e};\n${box} = ${e}.box;\n${declLine}${branches.join(' else ')} else throw ${e};\n}`;
  }

  // ── patterns: a JS test on `v`, with the variables it binds ─────────────────

  pattern(p, v, t) {
    const decls = [];
    const test = this.patternTest(p, v, T.resolve(T.zonk(t)), decls);
    return { test, decls };
  }

  patternTest(p, v, t, decls) {
    switch (p.type) {
      case 'WildcardPattern': return 'true';
      case 'NamePattern': {
        const n = this.local(p.local);
        decls.push(n);
        return `((${n} = $.cp(${v})), true)`;
      }
      case 'TuplePattern': {
        const els = t?.k === 'tuple' ? t.elems : [];
        return p.elems.map((e, i) => this.patternTest(e.pattern, `${v}[${i}]`, els[i]?.type ? T.resolve(T.zonk(els[i].type)) : null, decls)).join(' && ') || 'true';
      }
      case 'OptionalPattern': {
        const inner = t ? this.w.unwrap(t) : null;
        return `${v} !== null && ${this.patternTest(p.inner, `$.unsome(${v})`, inner ? T.resolve(inner) : null, decls)}`;
      }
      case 'EnumPattern': {
        let et = t;
        let val = v;
        let pre = '';
        if (et && this.w.isOptional(et) && !(et.decl === this.w.std.Optional && (p.name === 'some' || p.name === 'none'))) {
          pre = `${v} !== null && `;
          val = `$.unsome(${v})`;
          et = T.resolve(this.w.unwrap(et));
        }
        if (et?.k === 'exist' || (et?.k === 'nominal' && et.decl.isProtocol)) {
          // `catch BankError.accountLocked`: the thrown box must hold that enum.
          const d = p.resolvedCase?.owner || this.caseOwner(p);
          if (!d) return 'false';
          const D = this.typeName(d);
          const idx = d.cases.findIndex((c) => c.name === p.name);
          const inner = `${val}.v`;
          const sub = p.sub ? this.payloadTests(p.sub, inner, d.cases[idx], d, null, decls) : 'true';
          return `${pre}${val} instanceof $.Ex && ${inner} instanceof ${D} && ${inner}.$c === ${idx} && ${sub}`;
        }
        if (et?.k === 'nominal' && et.decl === this.w.std.Optional) {
          if (p.name === 'none') return `${v} === null`;
          const sub = p.sub?.elems?.[0]?.pattern;
          return `${v} !== null${sub ? ` && ${this.patternTest(sub, `$.unsome(${v})`, T.resolve(et.args[0]), decls)}` : ''}`;
        }
        if (et?.k !== 'nominal') return 'false';
        const d = et.decl;
        const idx = d.cases.findIndex((c) => c.name === p.name);
        const sub = p.sub ? this.payloadTests(p.sub, val, d.cases[idx], d, et, decls) : 'true';
        return `${pre}${val}.$c === ${idx}${sub === 'true' ? '' : ` && ${sub}`}`;
      }
      case 'ExprPattern': {
        const e = p.expr;
        return this.matchExpr(e, v, t);
      }
      case 'IsPattern': return this.castTest(v, t, T.resolve(this.w.resolveType(p.target, this.scopeForTypes())));
      case 'CastPattern': {
        const to = T.resolve(this.w.resolveType(p.target, this.scopeForTypes()));
        const tmp = this.temp();
        return `(${tmp} = ${this.castValue(v, t, to)}) !== $.NO && ${this.patternTest(p.inner, tmp, to, decls)}`;
      }
      default: return 'false';
    }
  }

  caseOwner(p) {
    if (p.parent?.name) {
      const d = this.w.lookupTypeName(p.parent.name, null);
      if (d instanceof TypeDecl) return d;
    }
    return null;
  }

  payloadTests(sub, v, c, d, et, decls) {
    const ps = c ? this.w.sig(c).params || [] : [];
    const map = et ? this.w.argMap(et) : new Map();
    return sub.elems.map((e, i) => {
      const pt = ps[i] ? T.resolve(T.subst(ps[i].type, map)) : null;
      // A single pattern against a multi-value payload binds the whole tuple.
      if (sub.elems.length === 1 && ps.length > 1) return this.patternTest(e.pattern, `${v}.$p`, T.tuple(ps.map((q) => ({ label: q.label, type: q.type }))), decls);
      return this.patternTest(e.pattern, `${v}.$p[${i}]`, pt, decls);
    }).join(' && ') || 'true';
  }

  /** `case 1...5`, `case "a"`, `case x`: Swift's ~= (ranges contain; otherwise ==). */
  matchExpr(e, v, t) {
    const et = T.resolve(T.zonk(e.ty));
    if (et?.k === 'nominal' && (et.decl === this.w.std.Range || et.decl === this.w.std.ClosedRange)) return `$.rangeHas(${this.expr(e)}, ${v})`;
    if (et?.k === 'nominal' && et.decl.name.startsWith('PartialRange')) return `$.rangeHas(${this.expr(e)}, ${v})`;
    if (e.type === 'Member' && !e.base && t?.k === 'nominal' && !t.decl.stdlib && t.decl.kind === 'enum') {
      const idx = t.decl.cases.findIndex((c) => c.name === e.name);
      if (idx >= 0) return `${v}.$c === ${idx}`;
    }
    return this.equals(this.expr(e), v, t || et);
  }

  // ── expressions ───────────────────────────────────────────────────────────

  /** An expression read into a new home: value types copy, and the recorded conversion applies. */
  rv(e) {
    let code = this.expr(e);
    if (isStorage(e) && this.needsCopy(T.zonk(e.ty))) code = `$.cp(${code})`;
    return this.convert(e, code);
  }

  needsCopy(t) {
    t = T.resolve(t);
    if (!t) return true;
    switch (t.k) {
      case 'nominal': {
        const d = t.decl;
        if (d.isClass) return false;
        if (d.stdlib && (INT_NAMES.has(d.name) || ['Double', 'Float', 'Bool', 'String', 'Character', 'Substring'].includes(d.name))) return false;
        if (d === this.w.std.Optional) return this.needsCopy(t.args[0]);
        return true;
      }
      case 'tuple': return t.elems.some((e) => this.needsCopy(e.type));
      case 'func': case 'meta': return false;
      default: return true;
    }
  }

  /** Applies the conversion the checker recorded (to an optional, an existential, a wider function type). */
  convert(e, code) {
    const to = e.convertTo ? T.resolve(T.zonk(e.convertTo)) : null;
    if (!to) return code;
    const from = T.resolve(T.zonk(e.ty));
    return this.coerceCode(code, from, to, e);
  }

  coerceCode(code, from, to, e) {
    const w = this.w;
    if (!from || !to || T.same(from, to)) return code;
    if (e?.type === 'NilLit') return 'null';
    if (w.isOptional(to)) {
      if (w.isOptional(from)) {
        const fi = T.resolve(w.unwrap(from)), ti = T.resolve(w.unwrap(to));
        if (T.same(fi, ti)) return code;
        const tmp = this.temp();
        return `((${tmp} = ${code}) === null ? null : ${this.coerceCode(`$.unsome(${tmp})`, fi, ti, null)})`;
      }
      const inner = T.resolve(w.unwrap(to));
      const c = this.coerceCode(code, from, inner, null);
      return this.mayBeNil(inner) ? `$.some(${c}, ${this.desc(inner)})` : c;
    }
    if (isExistential(to, w) && !isExistential(from, w)) return `$.ex(${code}, ${this.desc(from)})`;
    if (to.k === 'nominal' && to.decl === w.std.Array && from.k === 'nominal' && from.decl === w.std.Array) {
      const fe = T.resolve(from.args[0]), te = T.resolve(to.args[0]);
      if (!T.same(fe, te) && (isExistential(te, w) || w.isOptional(te))) {
        return `$.arrMap(${code}, (x) => ${this.coerceCode('x', fe, te, null)}, ${this.desc(to.args[0])})`;
      }
    }
    return code;
  }

  mayBeNil(t) {
    t = T.resolve(t);
    return !t || t.k === 'param' || t.k === 'var' || t.k === 'exist' || t.k === 'assoc' || this.w.isOptional(t) || (t.k === 'nominal' && t.decl.isProtocol);
  }

  /** A value as an existential box, for `throw` and Any. */
  boxed(e, to) {
    const from = T.resolve(T.zonk(e.ty));
    if (isExistential(from, this.w)) return this.rv(e);
    return `$.ex(${this.expr(e)}, ${this.desc(from)})`;
  }

  expr(e) {
    // `a?.b.c`: any nil in the chain ends the whole chain as nil.
    if (e.chainOptional && !e.$inChain) {
      e.$inChain = true;
      try { return `$.chain(() => ${this.expr(e)})`; } finally { e.$inChain = false; }
    }
    switch (e.type) {
      case 'IntLit': return this.intLit(e);
      case 'FloatLit': return this.floatLit(e);
      case 'BoolLit': return this.literalOf(e, e.value ? 'true' : 'false', 'booleanLiteral');
      case 'NilLit': return 'null';
      case 'StringLit': return this.stringLit(e);
      case 'Ident': return this.ident(e);
      case 'Member': return this.memberAccess(e);
      case 'TupleIndex': return `${this.expr(e.base)}[${e.index}]`;
      case 'Call': return this.call(e);
      case 'Binary': return this.binary(e);
      case 'Unary': return this.unary(e);
      case 'Range': return this.rangeExpr(e);
      case 'Assign': return this.assign(e);
      case 'Paren': return e.expr ? `(${this.expr(e.expr)})` : '[]';
      case 'Tuple': return `[${e.elems.map((x) => this.rv(x.expr)).join(', ')}]`;
      case 'ArrayLit': return this.arrayLit(e);
      case 'DictLit': return this.dictLit(e);
      case 'Closure': return this.closure(e);
      case 'Try': return this.tryExpr(e);
      case 'Await': return this.expr(e.expr);
      case 'Cast': return this.cast(e);
      case 'OptionalChain': return this.optionalLink(e);
      case 'ForceUnwrap': return this.force(e);
      case 'Ternary': return `(${this.expr(e.cond)} ? ${this.rv(e.then)} : ${this.rv(e.else)})`;
      case 'Subscript': return this.subscriptGet(e);
      case 'InOut': return this.expr(e.expr);
      case 'TypeExpr': return this.desc(this.w.resolveType(e.typeRef, this.scopeForTypes(), { inferArgs: true }));
      case 'IfExpr': return `(() => {\n${this.valueStmt(e.stmt)}\n})()`;
      case 'SwitchExpr': return `(() => {\n${this.valueStmt(e.stmt)}\n})()`;
      case 'KeyPath': return this.keyPath(e);
      case 'Macro': return e.name === 'line' ? String(e.loc.line) : e.name === 'column' ? String(e.loc.col) : JSON.stringify(e.name === 'function' ? this.fn.decl?.name || 'main' : 'main.swift');
      case 'OperatorRef': return this.operatorRef(e);
      default: return `$.unsupported(${JSON.stringify(e.type)})`;
    }
  }

  scopeForTypes() { return this.fn.owner ? this.w.typeScope(this.fn.owner, this.fn.ext) : null; }

  /** An `if`/`switch` used as a value: each branch's last expression is returned. */
  valueStmt(s) {
    const mark = (stmts) => { const last = stmts[stmts.length - 1]; if (last?.type === 'ExprStmt') last.valueOf = true; };
    const walk = (st) => {
      if (st.type === 'If') { mark(st.then.body); if (st.else?.type === 'If') walk(st.else); else if (st.else) mark(st.else.body); }
      if (st.type === 'Switch') st.cases.forEach((c) => mark(c.body));
    };
    walk(s);
    this.valueMode = true;
    const code = this.stmt(s);
    this.valueMode = false;
    return code;
  }

  intLit(e) {
    const t = T.resolve(T.zonk(e.ty));
    const v = e.value ?? 0n;
    if (t?.k === 'nominal' && (t.decl === this.w.std.Double || t.decl === this.w.std.Float)) {
      const n = Number(v);
      return t.decl === this.w.std.Float ? String(Math.fround(n)) : String(n);
    }
    const lit = v >= -9007199254740991n && v <= 9007199254740991n ? String(v) : `${v}n`;
    if (t?.k === 'nominal' && !t.decl.stdlib) return this.literalOf(e, lit, 'integerLiteral');
    return v < 0n ? `(${lit})` : lit;
  }

  floatLit(e) {
    const t = T.resolve(T.zonk(e.ty));
    const n = Number(e.text.replace(/_/g, ''));
    if (t?.k === 'nominal' && t.decl === this.w.std.Float) return String(Math.fround(n));
    if (t?.k === 'nominal' && !t.decl.stdlib) return this.literalOf(e, String(n), 'floatLiteral');
    return Object.is(n, -0) ? '-0' : n < 0 ? `(${n})` : String(n);
  }

  /** A literal of a user type that is ExpressibleBy…Literal: its init(…Literal:). */
  literalOf(e, code, label) {
    const t = T.resolve(T.zonk(e.ty));
    if (t?.k === 'nominal' && !t.decl.stdlib && t.decl.kind !== 'enum') {
      const init = this.w.members(t, 'init').find((c) => c.decl.kind === 'init' && c.decl.syntax?.params?.[0]?.label === label);
      if (init) return `$.construct(${this.typeName(t.decl)}, ${this.typeName(t.decl)}.${this.methodName(init.decl)}, ${this.desc(t)}, [${code}])`;
    }
    return code;
  }

  stringLit(e) {
    const t = T.resolve(T.zonk(e.ty));
    const parts = e.parts.map((p) => (typeof p === 'string' ? JSON.stringify(p) : this.describeCode(p, p.interpType || T.zonk(p.ty))));
    const code = parts.length ? parts.join(' + ') : '""';
    if (t?.k === 'nominal' && !t.decl.stdlib) return this.literalOf(e, code, 'stringLiteral');
    return parts.length === 1 && typeof e.parts[0] === 'string' ? code : `(${code})`;
  }

  /** `"\(x)"` and print: Swift's description of a value of static type `t`. */
  describeCode(e, t) {
    t = T.resolve(T.zonk(t));
    const code = this.expr(e);
    if (t?.k === 'nominal' && t.decl.stdlib) {
      const n = t.decl.name;
      if (n === 'String' || n === 'Character' || n === 'Substring') return code;
      if (INT_NAMES.has(n)) return `String(${code})`;
    }
    return `${this.desc(t)}.str(${code})`;
  }

  ident(e) {
    const r = e.resolved;
    if (!r) return `$.unresolved(${JSON.stringify(e.name)})`;
    switch (r.kind) {
      case 'local': {
        const l = r.local;
        if (l.kind === 'funcs') return this.funcRef(l.decls[0], e);
        const n = this.local(l);
        if (l.inout) return `${n}.v`;
        if (l.decl?.accessors?.get || l.decl?.computed) return `${n}.get()`;
        return n;
      }
      case 'globalVar': return r.decl.stdlib ? `$.S[${JSON.stringify(`global.${r.decl.name}`)}]()` : this.name(r.decl, r.decl.name);
      case 'funcs': return this.funcRef(e.resolvedDecl || r.decls[0], e);
      case 'self': return this.selfRef();
      case 'super': return this.selfRef();
      case 'member': return this.implicitMember(e);
      case 'type': return this.desc(e.ty?.k === 'meta' ? e.ty.inst : T.zonk(e.ty).inst || e.ty);
      default: return `$.unresolved(${JSON.stringify(e.name)})`;
    }
  }

  selfRef() {
    if (this.fn.selfBox) return `${this.fn.selfBox}.v`;
    return this.fn.self || 'this';
  }

  implicitMember(e) {
    const c = e.resolvedMember;
    if (!c) return 'undefined';
    const d = c.decl;
    const recv = d.static || this.fn.isStatic && d.kind !== 'var' ? this.staticRecv(d) : this.selfRef();
    if (d.kind === 'var') return this.propGet(recv, d);
    if (d.kind === 'case') return this.caseValue(d, [], this.fn.selfDesc || '$T.Any');
    if (d.kind === 'func') return `${recv}.${this.methodName(d)}.bind(${recv})`;
    return 'undefined';
  }

  staticRecv(d) {
    const o = d.owner;
    if (!o || o.stdlib || o.isProtocol) return this.fn.selfDesc || '$Self';
    return this.typeName(o);
  }

  funcRef(d, e) {
    if (!d) return 'undefined';
    if (d.stdlib) return `$.fnRef(${JSON.stringify(`global.${keyName(d)}`)}, ${this.ctx(d, e.resolvedCall?.map || new Map(), null)})`;
    const n = this.name(d, `f_${d.name}`);
    if (!d.generics?.length) return n;
    return `((...a) => ${n}(...a, ${d.generics.map(() => '$T.Any').join(', ')}))`;
  }

  /** A property read: stored field, computed getter, or the stdlib's implementation. */
  propGet(recv, d) {
    if (!d.stdlib && d.owner?.stdlib) return `${this.freeName(d)}$get(${recv}, ${this.fn.selfDesc || '$T.Any'})`;
    if (d.stdlib) return `$.S[${JSON.stringify(`${d.owner?.name || 'global'}.${d.name}`)}](${recv}, null)`;
    if (d.owner?.isProtocol) return this.protoPropGet(recv, d);
    return `${recv}.${this.field(d)}`;
  }

  protoPropGet(recv, d) {
    if (!d.requirement) return `$.pext(${this.freeName(d)}$get, ${recv}, ${this.fn.selfDesc || '$T.Any'}, [])`;
    // A requirement read through generics or an existential.
    return `$.wget(${recv}, ${JSON.stringify(`${d.owner.name}.${d.name}`)}, ${this.fn.selfDesc || '$T.Any'})`;
  }

  memberAccess(e) {
    const c = e.resolvedMember;
    if (e.tupleIndex !== undefined) return `${this.expr(e.base)}[${e.tupleIndex}]`;
    if (!e.base) {
      // `.north`, `.shared`: an implicit member of the contextual type.
      if (!c) return 'undefined';
      const d = c.decl;
      const owner = T.resolve(e.baseType)?.inst || T.resolve(T.zonk(e.ty));
      if (d.kind === 'case') return this.caseValue(d, [], this.desc(owner));
      if (d.kind === 'var') return this.staticProp(d, owner);
      return `$.unsupported('implicit member ${e.name}')`;
    }
    if (!c) {
      if (e.isInit) return this.expr(e.base);
      // `Rectangle.self`: the type as a value is its descriptor.
      if (e.name === 'self' && T.resolve(T.zonk(e.ty))?.k === 'meta') return this.desc(T.resolve(T.zonk(e.ty)).inst);
      return `$.unsupported('member ${e.name}')`;
    }
    const d = c.decl;
    const bt = T.resolve(T.zonk(e.base.ty));
    if (e.initRef) return this.initRefCode(d, bt?.k === 'meta' ? T.resolve(bt.inst) : bt, c);
    if (bt?.k === 'meta') {
      if (d.kind === 'case') return this.caseValue(d, [], this.desc(bt.inst));
      if (d.kind === 'var') return this.staticProp(d, T.resolve(bt.inst));
      if (d.kind === 'func') return `$.unsupported('static method reference')`;
    }
    if (d.kind === 'func') {
      const recv = this.expr(e.base);
      return `((r) => (...a) => r.${this.methodName(d)}(...a))(${recv})`;
    }
    const recv = this.expr(e.base);
    if (!d.stdlib && d.owner?.stdlib) return `${this.freeName(d)}$get(${recv}, ${this.desc(bt)})`;
    if (d.stdlib) return this.stdProp(d, recv, bt);
    if (d.owner?.isProtocol && !d.requirement) return `$.pext(${this.freeName(d)}$get, ${recv}, ${this.desc(bt)}, [])`;
    if (d.owner?.isProtocol) return `$.wget(${recv}, ${JSON.stringify(`${d.owner.name}.${d.name}`)}, ${this.desc(bt)})`;
    if (isExistential(bt, this.w)) return `$.wget(${recv}, ${JSON.stringify(`${d.owner.name}.${d.name}`)}, null)`;
    // `super.description` reads the superclass's own getter, not the override that is running.
    if (e.base?.type === 'Ident' && e.base.name === 'super') return `$.superGet(${this.typeName(this.w.superclassDecl(this.fn.owner))}.prototype, ${JSON.stringify(this.field(d))}, ${recv})`;
    return `${recv}.${this.field(d)}`;
  }

  /** `String.init` as a value: a function that initializes. */
  initRefCode(d, inst, c) {
    if (d.stdlib || inst?.decl?.stdlib) {
      const key = `${d.owner.name}.${keyName(d)}`;
      return `((...a) => $.S[${JSON.stringify(key)}](${this.ctx(d, c.map, inst)}, ...a))`;
    }
    const D = this.typeName(inst.decl);
    if (d.synthesized) return `((...a) => $.memberwise(${D}, ${this.desc(inst)}, a))`;
    return `((...a) => $.construct(${D}, ${this.typeName(d.owner)}.${this.methodName(d)}, ${this.desc(inst)}, a))`;
  }

  staticProp(d, owner) {
    if (!d.stdlib && d.owner?.stdlib) return `${this.freeName(d)}$get(${this.desc(owner)})`;
    if (d.stdlib) return `$.S[${JSON.stringify(`${d.owner.name}.static.${d.name}`)}](${this.desc(owner)})`;
    if (d.owner?.isProtocol) return `${this.desc(owner)}.w[${JSON.stringify(`${d.owner.name}.${d.name}`)}]()`;
    return `${this.typeName(d.owner)}.${this.field(d)}`;
  }

  stdProp(d, recv, bt) {
    return `$.S[${JSON.stringify(`${d.owner.name}.${d.name}`)}](${recv}, ${this.desc(bt)})`;
  }

  caseValue(d, args, descCode) {
    const owner = d.owner;
    if (owner === this.w.std.Optional) return d.name === 'none' ? 'null' : `$.some(${args[0]}, ${descCode}.wrapped)`;
    if (owner.stdlib) return `$.stdCase(${owner.cases.indexOf(d)}, ${JSON.stringify(d.name)}, [${args.join(', ')}], ${descCode})`;
    const D = this.typeName(owner);
    return `${D}.$case(${owner.cases.indexOf(d)}, [${args.join(', ')}], ${descCode})`;
  }

  // ── calls ─────────────────────────────────────────────────────────────────

  /** The runtime context of a stdlib call: Self's descriptor and each generic parameter's. */
  ctx(d, map, selfT, resultT = null) {
    const wasScoped = this.scoped;
    this.scoped = false;
    const parts = [];
    if (selfT) parts.push(`S: ${this.desc(selfT)}`);
    if (resultT) parts.push(`R: ${this.desc(resultT)}`);
    const g = [];
    for (const [p, t] of map || []) if (p && p.name) g.push(`${JSON.stringify(p.name)}: ${this.desc(t)}`);
    for (const p of d.generics || []) if (!(map || new Map()).has(p)) g.push(`${JSON.stringify(p.name)}: $T.Any`);
    parts.push(`g: { ${g.join(', ')} }`);
    const code = `{ ${parts.join(', ')} }`;
    const scoped = this.scoped;
    this.scoped = wasScoped || scoped;
    return scoped ? code : this.hoist(`c:${code}`, code);
  }

  args(e, sig) {
    const rc = e.resolvedCall;
    const params = rc?.params || sig?.params || [];
    const match = rc?.match;
    if (!match) return e.args.map((a) => this.argCode(a, params[e.args.indexOf(a)]));
    const out = [];
    params.forEach((p, i) => {
      const idxs = match.assign[i] || [];
      if (p.variadic) { out.push(`$.variadic([${idxs.map((ai) => this.argCode(e.args[ai], p)).join(', ')}], ${this.desc(p.type)})`); return; }
      if (!idxs.length) { out.push('undefined'); return; }
      out.push(this.argCode(e.args[idxs[0]], p));
    });
    while (out.length && out[out.length - 1] === 'undefined') out.pop();
    return out;
  }

  argCode(a, p) {
    const x = a.expr;
    if (x.type === 'InOut' || p?.inout) return this.inoutBox(x.type === 'InOut' ? x.expr : x);
    if (p?.autoclosure) return `() => ${this.rv(x)}`;
    return this.rv(x);
  }

  /** `&x`: a box the callee reads and writes, written back after the call. */
  inoutBox(target) {
    const lv = this.lvalue(target);
    const b = this.temp();
    this.pendingWriteBacks.push(lv.set(`${b}.v`));
    return `(${lv.pre}${b} = { v: ${lv.get} })`;
  }

  call(e) {
    this.pendingWriteBacks ||= [];
    const outerPending = this.pendingWriteBacks;
    this.pendingWriteBacks = [];
    let code = this.callInner(e);
    if (this.pendingWriteBacks.length) {
      const r = this.temp();
      code = `(${r} = ${code}, ${this.pendingWriteBacks.join(', ')}, ${r})`;
    }
    this.pendingWriteBacks = outerPending;
    return code;
  }

  callInner(e) {
    const w = this.w;
    const rc = e.resolvedCall;
    if (e.special === 'typeOf') return `$.typeOf(${this.expr(e.args[0].expr)}, ${this.desc(e.args[0].expr.ty)})`;
    if (e.literalInit) return this.rv(e.args[0].expr);
    const callee = e.callee;
    if (e.delegation) return this.delegation(e);
    if (!rc) return `$.unsupported('call')`;
    if (rc.kind === 'value') {
      const f = this.expr(callee);
      return `${f}(${e.args.map((a) => this.argCode(a, null)).join(', ')})`;
    }
    const d = rc.decl;
    const args = this.args(e, w.sig(d));
    const line = e.loc?.line || 0;
    if (d.kind === 'init') return this.initCall(e, d, args, rc);
    if (d.kind === 'case') {
      const owner = T.resolve(T.zonk(e.ty));
      return this.caseValue(d, args, this.desc(w.isOptional(owner) && d.owner !== w.std.Optional ? w.unwrap(owner) : owner));
    }
    if (d.stdlib) return this.stdCall(e, d, args, rc, line);
    // User functions and methods.
    const hidden = (d.generics || []).map((g) => this.desc(rc.map?.get(g) || T.ERROR));
    if (!d.owner) return `${this.name(d, `f_${d.name}`)}(${[...args, ...hidden].join(', ')})`;
    const owner = d.owner;
    if (callee.type === 'Member' && callee.base) {
      const bt = T.resolve(T.zonk(callee.base.ty));
      if (bt?.k === 'meta') return this.staticCall(d, args, hidden, bt.inst);
      if (owner.isProtocol && !d.requirement) return this.extensionCall(d, callee.base, bt, args, hidden);
      if (owner.isProtocol || isExistential(bt, w) || bt?.k === 'param') return this.witnessCall(e, d, callee.base, bt, args, hidden);
      if (owner.stdlib) return this.extCall(d, callee.base, args, hidden, bt);
      if (d.syntax?.mutating) return this.mutatingCall(callee.base, d, args, hidden);
      if (callee.base.type === 'Ident' && callee.base.name === 'super') return `${this.typeName(w.superclassDecl(this.fn.owner))}.prototype.${this.methodName(d)}.call(this${args.length ? ', ' : ''}${args.join(', ')})`;
      return `${this.expr(callee.base)}.${this.methodName(d)}(${[...args, ...hidden].join(', ')})`;
    }
    // Implicit self.
    if (d.static || this.fn.isStatic) return this.staticCall(d, args, hidden, null);
    if (owner.isProtocol && !d.requirement) return `${this.freeName(d)}(${[this.selfRef(), ...args, ...hidden, this.fn.selfDesc || '$T.Any'].join(', ')})`;
    if (owner.isProtocol || owner.stdlib) return `$.wcall(${this.selfRef()}, ${JSON.stringify(`${owner.name}.${keyName(d)}`)}, ${this.fn.selfDesc || '$T.Any'}, [${args.join(', ')}])`;
    return `${this.selfRef()}.${this.methodName(d)}(${[...args, ...hidden].join(', ')})`;
  }

  staticCall(d, args, hidden, inst) {
    const owner = d.owner;
    if (owner.isProtocol || owner.stdlib) {
      const sd = inst ? this.desc(inst) : this.fn.selfDesc || '$Self';
      if (owner.stdlib) return `$.S[${JSON.stringify(`${owner.name}.static.${keyName(d)}`)}](${sd}, ${args.join(', ')})`;
      return `${sd}.w[${JSON.stringify(`${owner.name}.${keyName(d)}`)}](${args.join(', ')})`;
    }
    const gen = owner.allGenerics?.length ? [inst ? this.desc(inst) : this.fn.selfDesc] : [];
    return `${this.typeName(owner)}.${this.methodName(d)}(${[...args, ...hidden, ...gen].join(', ')})`;
  }

  /** A protocol extension's own method (not a requirement): called directly, with Self's descriptor. */
  extensionCall(d, base, bt, args, hidden) {
    const f = this.freeName(d);
    if (d.syntax?.mutating) {
      const lv = this.lvalue(base);
      const b = this.temp(), r = this.temp();
      return `(${lv.pre}${b} = { v: ${lv.get} }, ${r} = $.pextMut(${f}, ${b}, ${this.desc(bt)}, [${[...args, ...hidden].join(', ')}]), ${lv.set(`${b}.v`)}, ${r})`;
    }
    return `$.pext(${f}, ${this.expr(base)}, ${this.desc(bt)}, [${[...args, ...hidden].join(', ')}])`;
  }

  witnessCall(e, d, base, bt, args, hidden) {
    const key = `${d.owner.isProtocol ? d.owner.name : d.owner.name}.${keyName(d)}`;
    if (d.syntax?.mutating) {
      const lv = this.lvalue(base);
      const b = this.temp(), r = this.temp();
      return `(${lv.pre}${b} = { v: ${lv.get} }, ${r} = $.wcallMut(${b}, ${JSON.stringify(key)}, ${this.desc(bt)}, [${args.join(', ')}]), ${lv.set(`${b}.v`)}, ${r})`;
    }
    return `$.wcall(${this.expr(base)}, ${JSON.stringify(key)}, ${this.desc(bt)}, [${[...args, ...hidden].join(', ')}])`;
  }

  /** A user extension method of a stdlib type: a free function taking self (or a box). */
  extCall(d, base, args, hidden, bt) {
    const f = this.freeName(d);
    if (d.syntax?.mutating) {
      const lv = this.lvalue(base);
      const b = this.temp(), r = this.temp();
      return `(${lv.pre}${b} = { v: ${lv.get} }, ${r} = ${f}(${[b, ...args, ...hidden, this.desc(bt)].join(', ')}), ${lv.set(`${b}.v`)}, ${r})`;
    }
    return `${f}(${[this.expr(base), ...args, ...hidden, this.desc(bt)].join(', ')})`;
  }

  mutatingCall(base, d, args, hidden) {
    // In place on the value's own object; enums replace their case, so they write back.
    const lv = this.lvalue(base);
    if (lv.simple) return `${lv.get}.${this.methodName(d)}(${[...args, ...hidden].join(', ')})`;
    const t = this.temp();
    return `(${lv.pre}${t} = ${lv.getMut || lv.get}, ${t}.${this.methodName(d)}(${[...args, ...hidden].join(', ')}))`;
  }

  initCall(e, d, args, rc) {
    const w = this.w;
    const t = T.resolve(T.zonk(e.ty));
    const inst = w.isOptional(t) && d.failable ? T.resolve(w.unwrap(t)) : t;
    const built = T.resolve(rc.base)?.k === 'meta' ? T.resolve(T.zonk(T.resolve(rc.base).inst)) : null;
    const owner = d.owner || inst?.decl;
    if (owner?.stdlib || !owner) return this.stdCall(e, d, args, rc, e.loc?.line || 0, inst);
    if (built?.k === 'nominal' && !built.decl.stdlib) return this.construct(built, owner, d, args, rc);
    // An inherited initializer builds the subclass: the class comes from the result, the body from the owner.
    const D = this.typeName(inst?.k === 'nominal' && !inst.decl.stdlib ? inst.decl : owner);
    const hidden = (d.generics || []).map((g) => this.desc(rc.map?.get(g) || T.ERROR));
    const descCode = this.desc(inst);
    if (d.synthesized) {
      if (owner.kind === 'enum' && d.syntax?.params?.[0]?.label === 'rawValue') return `${D}.$fromRaw(${args[0]}, ${descCode})`;
      return `$.memberwise(${D}, ${descCode}, [${args.join(', ')}])`;
    }
    return `$.construct(${D}, ${this.typeName(owner)}.${this.methodName(d)}, ${descCode}, [${[...args, ...hidden].join(', ')}])`;
  }

  construct(built, owner, d, args, rc) {
    const D = this.typeName(built.decl);
    const hidden = (d.generics || []).map((g) => this.desc(rc.map?.get(g) || T.ERROR));
    const descCode = this.desc(built);
    if (d.synthesized) {
      if (built.decl.kind === 'enum' && d.syntax?.params?.[0]?.label === 'rawValue') return `${D}.$fromRaw(${args[0]}, ${descCode})`;
      return `$.memberwise(${D}, ${descCode}, [${args.join(', ')}])`;
    }
    return `$.construct(${D}, ${this.typeName(owner)}.${this.methodName(d)}, ${descCode}, [${[...args, ...hidden].join(', ')}])`;
  }

  delegation(e) {
    const rc = e.resolvedCall;
    const d = rc?.decl;
    const args = d ? this.args(e, this.w.sig(d)) : [];
    if (e.delegation === 'super') {
      const sup = this.w.superclassDecl(this.fn.owner);
      if (!d || d.synthesized || !d.syntax?.body) return `$.initDefaults(this, ${this.typeName(sup)})`;
      return `(${this.typeName(sup)}.$defaults(this), ${this.typeName(sup)}.${this.methodName(d)}.call(this, ${args.join(', ')}))`;
    }
    const owner = this.fn.owner;
    const D = this.typeName(owner);
    if (!d || d.synthesized) return `$.assignSelf(this, $.memberwise(${D}, this.$t, [${args.join(', ')}]))`;
    return `${D}.${this.methodName(d)}.call(this, ${args.join(', ')})`;
  }

  stdCall(e, d, args, rc, line, instOverride) {
    const w = this.w;
    const callee = e.callee;
    const owner = d.owner;
    const key = `${owner ? owner.name : 'global'}.${d.static ? 'static.' : ''}${keyName(d)}`;
    // Traps and messages that carry the caller's line.
    if (!owner && ['fatalError', 'precondition', 'assert', 'preconditionFailure', 'assertionFailure'].includes(d.name)) {
      return `$.S[${JSON.stringify(key)}](${line}, ${e.args.map((a) => this.rv(a.expr)).join(', ')})`;
    }
    if (!owner && d.name === 'print') return this.printCall(e, false);
    if (!owner && d.name === 'debugPrint') return this.printCall(e, true);
    const selfT = instOverride || (callee.type === 'Member' && callee.base ? T.resolve(T.zonk(callee.base.ty)) : null);
    // Overloads differing only in type (sin(Float) vs sin(Double)) learn which from the result.
    const ctx = this.ctx(d, rc.map, d.kind === 'init' ? instOverride : selfT?.k === 'meta' ? selfT.inst : selfT, owner ? null : T.zonk(e.ty));
    if (d.kind === 'init' || !owner || d.static || selfT?.k === 'meta') return `$.S[${JSON.stringify(key)}](${ctx}, ${args.join(', ')})`;
    const base = callee.type === 'Member' ? callee.base : null;
    if (!base) return `$.S[${JSON.stringify(key)}](${ctx}, ${this.selfRef()}, ${args.join(', ')})`;
    if (d.syntax?.mutating) {
      const lv = this.lvalue(base);
      const b = this.temp(), r = this.temp();
      return `(${lv.pre}${b} = { v: ${lv.get} }, ${r} = $.S[${JSON.stringify(key)}](${ctx}, ${b}${args.length ? ', ' : ''}${args.join(', ')}), ${lv.set(`${b}.v`)}, ${r})`;
    }
    return `$.S[${JSON.stringify(key)}](${ctx}, ${this.expr(base)}${args.length ? ', ' : ''}${args.join(', ')})`;
  }

  printCall(e, debug) {
    const items = [];
    let sep = '" "', term = '"\\n"';
    for (const a of e.args) {
      if (a.label === 'separator') { sep = this.rv(a.expr); continue; }
      if (a.label === 'terminator') { term = this.rv(a.expr); continue; }
      const t = T.resolve(T.zonk(a.expr.ty));
      const code = this.expr(a.expr);
      items.push(debug ? `${this.desc(t)}.dbg(${code})` : this.describeWith(code, t));
    }
    return `$.print([${items.join(', ')}], ${sep}, ${term})`;
  }

  describeWith(code, t) {
    if (t?.k === 'nominal' && t.decl.stdlib) {
      const n = t.decl.name;
      if (n === 'String' || n === 'Character' || n === 'Substring') return code;
      if (INT_NAMES.has(n)) return `String(${code})`;
    }
    return `${this.desc(t)}.str(${code})`;
  }

  // ── operators ─────────────────────────────────────────────────────────────

  binary(e) {
    const op = e.op;
    if (op === '...' || op === '..<') return this.rangeExpr({ ...e, lower: e.lhs, upper: e.rhs });
    if (op === '&&') return `(${this.expr(e.lhs)} && ${this.expr(e.rhs)})`;
    if (op === '||') return `(${this.expr(e.lhs)} || ${this.expr(e.rhs)})`;
    if (op === '??') {
      const t = this.temp();
      const lt = T.resolve(T.zonk(e.lhs.ty));
      const inner = this.w.unwrap(lt);
      const unw = inner && this.mayBeNil(inner) ? `$.unsome(${t})` : t;
      return `((${t} = ${this.rv(e.lhs)}) !== null ? ${unw} : ${this.rv(e.rhs)})`;
    }
    if (op === '===' || op === '!==') return `(${op === '!==' ? '!' : ''}$.ident(${this.expr(e.lhs)}, ${this.expr(e.rhs)}))`;
    const d = e.operatorDecl;
    const lt = T.resolve(T.zonk(e.lhs.ty)), rt = T.resolve(T.zonk(e.rhs.ty));
    const a = this.rv(e.lhs), b = this.rv(e.rhs);
    if (d && !d.stdlib) return this.userOperator(d, [a, b], e);
    return this.stdBinary(op, a, b, lt, rt, e);
  }

  userOperator(d, args, e) {
    const owner = d.owner;
    if (!owner) return `${this.name(d, `f_op`)}(${args.join(', ')})`;
    if (owner.isProtocol) {
      const t = T.resolve(T.zonk(e.lhs?.ty || e.operand?.ty));
      return `${this.desc(t)}.w[${JSON.stringify(`${owner.name}.${keyName(d)}`)}](${args.join(', ')})`;
    }
    if (owner.stdlib) return `${this.freeName(d)}(${args.join(', ')})`;
    return `${this.typeName(owner)}.${this.methodName(d)}(${args.join(', ')})`;
  }

  stdBinary(op, a, b, lt, rt, e) {
    const w = this.w;
    const n = lt?.k === 'nominal' ? lt.decl.name : null;
    const isInt = lt?.k === 'nominal' && lt.decl.stdlib && INT_NAMES.has(n);
    const isFloat = lt?.k === 'nominal' && lt.decl.stdlib && (n === 'Double' || n === 'Float');
    if (isInt) {
      const I = `$.I.${n}`;
      if (ARITH[op]) return `${I}.${ARITH[op]}(${a}, ${b})`;
      if (op === '&+') return `${I}.wrap(${a} + ${b})`.replace(/wrap\((.*) \+ (.*)\)$/, 'wrap(BigInt($1) + BigInt($2))');
      if (op === '&-') return `${I}.wrap(BigInt(${a}) - BigInt(${b}))`;
      if (op === '&*') return `${I}.wrap(BigInt(${a}) * BigInt(${b}))`;
      if (op === '<<') return `${I}.shl(${a}, ${b})`;
      if (op === '>>') return `${I}.shr(${a}, ${b})`;
      if (op === '&') return `${I}.and(${a}, ${b})`;
      if (op === '|') return `${I}.or(${a}, ${b})`;
      if (op === '^') return `${I}.xor(${a}, ${b})`;
      if (['<', '>', '<=', '>=', '==', '!='].includes(op)) return `(${a} ${op === '==' ? '===' : op === '!=' ? '!==' : op} ${b})`;
    }
    if (isFloat) {
      const f = n === 'Float';
      if (['+', '-', '*', '/'].includes(op)) return f ? `Math.fround(${a} ${op} ${b})` : `(${a} ${op} ${b})`;
      if (['<', '>', '<=', '>='].includes(op)) return `(${a} ${op} ${b})`;
      if (op === '==') return `(${a} === ${b})`;
      if (op === '!=') return `(${a} !== ${b})`;
    }
    if (n === 'String' && lt.decl.stdlib && op === '+') return `(${a} + ${b})`;
    if (n === 'Bool' && lt?.decl?.stdlib && (op === '==' || op === '!=')) return `(${a} ${op}= ${b})`;
    if (op === '==' || op === '!=') { const eq = this.equals(a, b, lt?.k === 'nominal' && w.isOptional(lt) && rt && !w.isOptional(rt) ? lt : lt || rt); return op === '==' ? eq : `!${eq}`; }
    if (['<', '>', '<=', '>='].includes(op)) {
      const D = this.desc(lt);
      if (op === '<') return `${D}.lt(${a}, ${b})`;
      if (op === '>') return `${D}.lt(${b}, ${a})`;
      if (op === '<=') return `!${D}.lt(${b}, ${a})`;
      return `!${D}.lt(${a}, ${b})`;
    }
    if (op === '===' ) return `(${a} === ${b})`;
    if (op === '!==') return `(${a} !== ${b})`;
    if (op === '~=') return `$.rangeHas(${a}, ${b})`;
    // The right operand's type picks between overloads that differ only there (Duration * Int, Duration * Double).
    return `$.op(${JSON.stringify(op)}, ${this.desc(lt)}, ${a}, ${b}${rt ? `, ${this.desc(rt)}` : ''})`;
  }

  equals(a, b, t) {
    t = t ? T.resolve(T.zonk(t)) : null;
    if (t?.k === 'nominal' && t.decl.stdlib && (INT_NAMES.has(t.decl.name) || t.decl.name === 'Bool' || t.decl.name === 'Double' || t.decl.name === 'Float')) return `(${a} === ${b})`;
    if (t?.k === 'nominal' && t.decl.stdlib && (t.decl.name === 'String' || t.decl.name === 'Character' || t.decl.name === 'Substring')) return `$.strEq(${a}, ${b})`;
    return `$.eqv(${a}, ${b}, ${this.desc(t)})`;
  }

  unary(e) {
    const op = e.op;
    const t = T.resolve(T.zonk(e.operand.ty));
    const d = e.operatorDecl;
    const a = this.rv(e.operand);
    if (d && !d.stdlib) return this.userOperator(d, [a], e);
    const n = t?.k === 'nominal' ? t.decl.name : null;
    if (op === '!') return `!${a}`;
    if (op === '-') {
      if (INT_NAMES.has(n)) return `$.I.${n}.neg(${a})`;
      if (n === 'Double' || n === 'Float') return `(-${a})`;
      return `$.op('neg', ${this.desc(t)}, ${a})`;
    }
    if (op === '+') return a;
    if (op === '~') return INT_NAMES.has(n) ? `$.I.${n}.not(${a})` : a;
    if (op === '...' || op === '..<') return `$.partial(${JSON.stringify(e.postfix ? 'from' : op === '...' ? 'through' : 'upTo')}, ${a})`;
    return `$.op(${JSON.stringify(op)}, ${this.desc(t)}, ${a})`;
  }

  rangeExpr(e) {
    const t = T.resolve(T.zonk(e.ty));
    const b = t?.k === 'nominal' && t.args.length ? this.desc(t.args[0]) : '$T.Int';
    if (e.lower && e.upper) return `$.makeRange(${this.rv(e.lower)}, ${this.rv(e.upper)}, ${e.op === '...'}, ${b})`;
    if (e.lower) return `$.partial('from', ${this.rv(e.lower)})`;
    return `$.partial(${JSON.stringify(e.op === '...' ? 'through' : 'upTo')}, ${this.rv(e.upper)})`;
  }

  operatorRef(e) {
    const t = T.resolve(T.zonk(e.ty));
    if (t?.k === 'func' && t.params.length === 2) {
      const pt = T.resolve(t.params[0].type);
      const fake = { op: e.name, lhs: { ty: pt }, rhs: { ty: T.resolve(t.params[1].type) } };
      return `((a, b) => ${this.stdBinary(e.name, 'a', 'b', pt, T.resolve(t.params[1].type), fake)})`;
    }
    return `$.unsupported('operator reference')`;
  }

  // ── assignment and lvalues ────────────────────────────────────────────────

  assign(e) {
    if (hasChain(e.target) && !e.$chained) {
      e.$chained = true;
      try { return `$.chain(() => ${this.assign(e)})`; } finally { e.$chained = false; }
    }
    const t = e.target;
    if (e.op === '=') {
      if (t.type === 'Ident' && t.name === '_') return this.expr(e.value);
      if (t.type === 'Tuple') {
        const tmp = this.temp();
        const parts = t.elems.map((el, i) => (el.expr.type === 'Ident' && el.expr.name === '_' ? null : this.lvalue(el.expr).set(`${tmp}[${i}]`))).filter(Boolean);
        return `(${tmp} = ${this.rv(e.value)}, ${parts.join(', ')})`;
      }
      const lv = this.lvalue(t);
      return `(${lv.pre}${lv.set(this.rv(e.value))})`;
    }
    // Compound: `x += 1` is `x = x + 1` on one evaluation of x's place.
    const base = e.op.slice(0, -1);
    const lv = this.lvalue(t);
    const lt = T.resolve(T.zonk(t.ty)), rt = T.resolve(T.zonk(e.value.ty));
    const d = e.operatorDecl;
    if (d && !d.stdlib) {
      if (d.syntax?.params?.[0]?.inout || d.name.endsWith('=')) {
        const b = this.temp();
        return `(${lv.pre}${b} = { v: ${lv.get} }, ${this.userOperator(d, [b, this.rv(e.value)], { lhs: t })}, ${lv.set(`${b}.v`)})`;
      }
    }
    if (lt?.k === 'nominal' && (lt.decl === this.w.std.Array || lt.decl === this.w.std.ContiguousArray) && base === '+') return `(${lv.pre}$.S['Array.appendAll'](${lv.getMut || lv.get}, ${this.rv(e.value)}))`;
    const val = this.stdBinary(base, lv.get, this.rv(e.value), lt, rt, e);
    return `(${lv.pre}${lv.set(val)})`;
  }

  /**
   * A place that can be read and written: `pre` evaluates its parts once,
   * `get` reads it, `set(code)` writes it, `getMut` reads it ready to mutate in place.
   */
  lvalue(e) {
    switch (e.type) {
      case 'Paren': return this.lvalue(e.expr);
      case 'Ident': {
        const r = e.resolved;
        if (r?.kind === 'local') {
          const l = r.local;
          const n = this.local(l);
          if (l.inout) return { pre: '', get: `${n}.v`, set: (v) => `${n}.v = ${v}`, simple: true };
          if (l.decl?.accessors?.get) return { pre: '', get: `${n}.get()`, set: (v) => `${n}.set(${v})` };
          return { pre: '', get: n, set: (v) => `${n} = ${v}`, simple: true };
        }
        if (r?.kind === 'globalVar') { const n = this.name(r.decl, r.decl.name); return { pre: '', get: n, set: (v) => `${n} = ${v}`, simple: true }; }
        if (r?.kind === 'self') {
          const s = this.selfRef();
          if (this.fn.selfBox) return { pre: '', get: `${this.fn.selfBox}.v`, set: (v) => `${this.fn.selfBox}.v = ${v}`, simple: true };
          return { pre: '', get: s, set: (v) => `$.assignSelf(${s}, ${v})`, simple: true };
        }
        if (r?.kind === 'member') {
          const d = e.resolvedMember?.decl;
          const recv = d?.static ? this.staticRecv(d) : this.selfRef();
          return this.propLvalue(recv, d, '', e);
        }
        return { pre: '', get: this.expr(e), set: (v) => v };
      }
      case 'Member': {
        const d = e.resolvedMember?.decl;
        if (e.tupleIndex !== undefined) {
          const b = this.lvalue(e.base);
          const t = this.temp();
          return { pre: `${b.pre}${t} = ${b.getMut || b.get}, `, get: `${t}[${e.tupleIndex}]`, set: (v) => `${t}[${e.tupleIndex}] = ${v}` };
        }
        const bt = T.resolve(T.zonk(e.base?.ty));
        if (bt?.k === 'meta') return this.propLvalue(this.staticRecv(d), d, '', e);
        if (e.base.type === 'OptionalChain') {
          const inner = this.lvalue(e.base.expr);
          const t = this.temp();
          return { pre: `${inner.pre}${t} = ${inner.getMut || inner.get}, `, get: `${t}?.${this.field(d)}`, set: (v) => `(${t} !== null ? (${t}.${this.field(d)} = ${v}) : null)` };
        }
        const b = this.valueBaseForWrite(e.base, bt);
        return this.propLvalue(b.ref, d, b.pre, e, bt);
      }
      case 'TupleIndex': {
        const b = this.lvalue(e.base);
        const t = this.temp();
        return { pre: `${b.pre}${t} = ${b.getMut || b.get}, `, get: `${t}[${e.index}]`, set: (v) => `${t}[${e.index}] = ${v}` };
      }
      case 'Subscript': return this.subscriptLvalue(e);
      case 'ForceUnwrap': {
        const inner = this.lvalue(e.expr);
        const t = this.temp();
        return { pre: `${inner.pre}`, get: `$.force(${inner.get}, ${e.loc?.line || 0})`, set: inner.set, getMut: `(${t} = $.force(${inner.getMut || inner.get}, ${e.loc?.line || 0}))` };
      }
      case 'OptionalChain': {
        const inner = this.lvalue(e.expr);
        return { pre: inner.pre, get: `$.link(${inner.get})`, set: inner.set, getMut: `$.link(${inner.getMut || inner.get})` };
      }
      default: return { pre: '', get: this.expr(e), set: (v) => v };
    }
  }

  /** The object of a value-typed base, made writable (arrays unique their buffer, structs are their variable's own). */
  valueBaseForWrite(base, bt) {
    const t = this.temp();
    if (bt && !this.needsCopy(bt)) return { pre: `${t} = ${this.expr(base)}, `, ref: t };
    const lv = this.lvalue(base);
    return { pre: `${lv.pre}${t} = ${lv.getMut || lv.get}, `, ref: t };
  }

  propLvalue(recv, d, pre, e, bt) {
    if (!d) return { pre, get: 'undefined', set: (v) => v };
    if (!d.stdlib && d.owner?.stdlib) return { pre, get: `${this.freeName(d)}$get(${recv}, ${this.desc(bt)})`, set: (v) => `${this.freeName(d)}$set(${v}, ${recv}, ${this.desc(bt)})` };
    if (d.stdlib) {
      const key = `${d.owner.name}.${d.name}`;
      return { pre, get: `$.S[${JSON.stringify(key)}](${recv}, ${this.desc(bt)})`, set: (v) => `$.S[${JSON.stringify(`${key}=`)}](${recv}, ${v})` };
    }
    if (d.owner?.isProtocol || isExistential(bt, this.w)) {
      const key = `${d.owner.name}.${d.name}`;
      return { pre, get: `$.wget(${recv}, ${JSON.stringify(key)}, null)`, set: (v) => `$.wset(${recv}, ${JSON.stringify(key)}, ${v})` };
    }
    const f = this.field(d);
    return { pre, get: `${recv}.${f}`, set: (v) => `${recv}.${f} = ${v}`, getMut: `${recv}.${f}` };
  }

  subscriptLvalue(e) {
    const bt = T.resolve(T.zonk(e.base.ty));
    const c = e.resolvedSubscript;
    const d = c?.decl;
    const base = this.valueBaseForWrite(e.base, bt);
    const idx = e.args.map((a) => this.temp());
    const pre = `${base.pre}${e.args.map((a, i) => `${idx[i]} = ${this.rv(a.expr)}, `).join('')}`;
    if (d && !d.stdlib && !d.owner?.stdlib) {
      const n = this.methodName(d);
      return { pre, get: `${base.ref}.${n}$get(${idx.join(', ')})`, set: (v) => `${base.ref}.${n}$set(${v}, ${idx.join(', ')})` };
    }
    const kind = this.subscriptKind(bt, e);
    return {
      pre,
      get: `$.sub.${kind}.get(${base.ref}, ${idx.join(', ')}, ${this.desc(bt)})`,
      set: (v) => `$.sub.${kind}.set(${base.ref}, ${v}, ${idx.join(', ')})`,
      getMut: `$.sub.${kind}.getMut(${base.ref}, ${idx.join(', ')})`,
    };
  }

  subscriptKind(bt, e) {
    const w = this.w;
    if (bt?.k !== 'nominal') return 'any';
    if (bt.decl === w.std.Array || bt.decl === w.std.ArraySlice || bt.decl === w.std.ContiguousArray) {
      const it = T.resolve(T.zonk(e.args[0]?.expr.ty));
      return it?.k === 'nominal' && INT_NAMES.has(it.decl.name) ? 'array' : 'arrayRange';
    }
    if (bt.decl === w.std.Dictionary) return e.args.length === 2 || e.args[1]?.label === 'default' ? 'dictDefault' : 'dict';
    if (bt.decl === w.std.String || bt.decl === w.std.Substring) return 'string';
    return 'any';
  }

  subscriptGet(e) {
    const bt = T.resolve(T.zonk(e.base.ty));
    const d = e.resolvedSubscript?.decl;
    const base = this.expr(e.base);
    const args = e.args.map((a) => this.rv(a.expr));
    if (d && !d.stdlib && !d.owner?.stdlib) {
      if (d.owner?.isProtocol || isExistential(bt, this.w)) return `$.wcall(${base}, ${JSON.stringify(`${d.owner.name}.${keyName(d)}`)}, ${this.desc(bt)}, [${args.join(', ')}])`;
      return `${base}.${this.methodName(d)}$get(${args.join(', ')})`;
    }
    const kind = this.subscriptKind(bt, e);
    return `$.sub.${kind}.get(${base}, ${args.join(', ')}, ${this.desc(bt)})`;
  }

  // ── literals ──────────────────────────────────────────────────────────────

  arrayLit(e) {
    const t = T.resolve(T.zonk(e.ty));
    const w = this.w;
    if (t?.k === 'nominal' && t.decl === w.std.Set) return `$.makeSet([${e.elems.map((x) => this.rv(x)).join(', ')}], ${this.desc(t.args[0])})`;
    if (t?.k === 'nominal' && w.conforms(t, w.std.OptionSet)) return `$.S['OptionSet.init(arrayLiteral:)']({ S: ${this.desc(t)} }, [${e.elems.map((x) => this.rv(x)).join(', ')}])`;
    if (t?.k === 'nominal' && !t.decl.stdlib) return this.literalOf(e, `[${e.elems.map((x) => this.rv(x)).join(', ')}]`, 'arrayLiteral');
    const el = t?.k === 'nominal' && t.args.length ? t.args[0] : T.ERROR;
    return `new $.SArray([${e.elems.map((x) => this.rv(x)).join(', ')}], ${this.desc(el)})`;
  }

  dictLit(e) {
    const t = T.resolve(T.zonk(e.ty));
    const [k, v] = t?.k === 'nominal' && t.args.length === 2 ? t.args : [T.ERROR, T.ERROR];
    return `$.makeDict([${e.pairs.map((p) => `[${this.rv(p.key)}, ${this.rv(p.value)}]`).join(', ')}], ${this.desc(k)}, ${this.desc(v)})`;
  }

  // ── closures, try, casts ──────────────────────────────────────────────────

  closure(e) {
    const saved = this.fn;
    const savedLabels = this.labels;
    this.labels = [];
    this.fn = { ...saved, temps: [], closure: true, outer: saved, inits: false };
    const params = (e.paramLocals || []).map((l) => this.local(l));
    const r = e.closureResult ? T.resolve(T.zonk(e.closureResult)) : null;
    const stmts = e.body.body;
    let body;
    if (stmts.length === 1 && stmts[0].type === 'ExprStmt' && stmts[0].implicitReturn) {
      const x = stmts[0].expr;
      body = r && !T.isVoid(r) ? `return ${this.rv(x)};` : `${this.expr(x)};`;
    } else body = this.block(stmts);
    const temps = this.tempsLine();
    this.fn = saved;
    this.labels = savedLabels;
    if (e.splat) return `((t$) => { const [${params.join(', ')}] = t$;${temps}\n${body}\n})`;
    return `((${params.join(', ')}) => {${temps}\n${body}\n})`;
  }

  tryExpr(e) {
    const t = T.resolve(T.zonk(e.expr.ty));
    if (e.kind === 'try?') {
      const inner = T.resolve(T.zonk(e.ty));
      const w = this.w.unwrap(inner);
      const val = this.w.isOptional(t) ? this.rv(e.expr) : w && this.mayBeNil(w) ? `$.some(${this.rv(e.expr)}, ${this.desc(w)})` : this.rv(e.expr);
      return `$.tryOptional(() => ${val})`;
    }
    if (e.kind === 'try!') return `$.tryForce(() => ${this.rv(e.expr)}, ${e.loc?.line || 0})`;
    return this.expr(e.expr);
  }

  optionalLink(e) {
    const t = T.resolve(T.zonk(e.expr.ty));
    const inner = this.w.unwrap(t);
    return inner && this.mayBeNil(inner) ? `$.unsome($.link(${this.expr(e.expr)}))` : `$.link(${this.expr(e.expr)})`;
  }

  force(e) {
    const t = T.resolve(T.zonk(e.expr.ty));
    const inner = this.w.unwrap(t);
    const line = e.bangLoc?.line || e.loc?.line || 0;
    return inner && this.mayBeNil(inner) ? `$.unsome($.force(${this.expr(e.expr)}, ${line}))` : `$.force(${this.expr(e.expr)}, ${line})`;
  }

  cast(e) {
    const from = T.resolve(T.zonk(e.expr.ty));
    const to = T.resolve(this.w.resolveType(e.target, this.scopeForTypes()));
    const v = this.rv(e.expr);
    if (e.kind === 'as') return this.coerceCode(v, from, to, e.expr);
    if (e.kind === 'is') return this.castTest(v, from, to);
    const tmp = this.temp();
    const val = this.castValue(v, from, to);
    if (e.kind === 'as?') {
      const res = this.mayBeNil(to) ? `$.some(${tmp}, ${this.desc(to)})` : tmp;
      return `((${tmp} = ${val}) === $.NO ? null : ${res})`;
    }
    return `((${tmp} = ${val}) === $.NO ? $.castFail(${v}, ${this.desc(from)}, ${this.desc(to)}) : ${tmp})`;
  }

  castTest(v, from, to) { return `(${this.castValue(v, from, to)} !== $.NO)`; }

  /** The value converted to `to`, or $.NO when the dynamic type does not fit. */
  castValue(v, from, to) {
    return `$.dynCast(${v}, ${this.desc(from)}, ${this.desc(to)})`;
  }

  keyPath(e) {
    const t = T.resolve(T.zonk(e.ty));
    let code = 'r';
    let cur = t?.k === 'func' ? T.resolve(t.params[0].type) : null;
    for (const [i, name] of (e.path || []).entries()) {
      if (name === 'self') continue;
      const m = e.keyPathMembers?.[i - (e.path.slice(0, i).filter((n) => n === 'self').length)];
      if (!m) { code = `${code}.${name}`; continue; }
      if (m.tupleIndex !== undefined) { code = `${code}[${m.tupleIndex}]`; cur = T.resolve(cur.elems[m.tupleIndex].type); continue; }
      const d = m.decl;
      code = d.stdlib || d.owner?.stdlib ? `$.S[${JSON.stringify(`${d.owner.name}.${d.name}`)}](${code}, ${this.desc(cur)})` : `${code}.${this.field(d)}`;
      cur = T.resolve(this.w.varType(d));
    }
    return `((r) => ${code})`;
  }
}

/** Is `e` a stored place (whose value, read into a new home, must copy)? */
/** `[undefined, [undefined, undefined]]` for `(Int, (Int, Int))`; null when the type is not a tuple. */
function tupleShell(type) {
  const t = T.resolve(type);
  return t?.k === 'tuple' && t.elems.length ? `[${t.elems.map((el) => tupleShell(el.type) || 'undefined').join(', ')}]` : null;
}

function isStorage(e) {
  switch (e.type) {
    case 'Ident': return e.resolved?.kind === 'local' || e.resolved?.kind === 'globalVar' || e.resolved?.kind === 'member' || e.resolved?.kind === 'self';
    case 'Member': return !!e.resolvedMember && e.resolvedMember.decl.kind === 'var';
    case 'Subscript': case 'TupleIndex': return true;
    case 'Paren': return Boolean(e.expr) && isStorage(e.expr);
    case 'ForceUnwrap': return isStorage(e.expr);
    default: return false;
  }
}

const jsSafe = (s) => String(s).replace(/[^A-Za-z0-9_]/g, (c) => (c === ':' || c === '(' || c === ')' ? '_' : `$${c.codePointAt(0).toString(36)}`));

function hasChain(e) {
  for (let x = e; x; x = x.base || x.expr || x.callee) if (x.type === 'OptionalChain') return true;
  return false;
}

function isExistential(t, w) {
  t = T.resolve(t);
  if (!t) return false;
  if (t.k === 'exist') return true;
  return t.k === 'nominal' && t.decl.isProtocol && !!w;
}

function mentionsParam(t) {
  t = T.resolve(t);
  if (!t) return false;
  switch (t.k) {
    case 'param': case 'self': case 'assoc': return true;
    case 'nominal': return t.args.some(mentionsParam);
    case 'tuple': return t.elems.some((e) => mentionsParam(e.type));
    case 'func': return t.params.some((p) => mentionsParam(p.type)) || mentionsParam(t.result);
    case 'meta': return mentionsParam(t.inst);
    default: return false;
  }
}
