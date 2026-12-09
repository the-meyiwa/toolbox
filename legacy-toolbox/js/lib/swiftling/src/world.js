// Everything declared — the stdlib and one student file — and the lookups the
// checker builds on: resolving a written type, a declaration's signature, a
// type's members (through extensions, superclasses and protocol extensions),
// conformance with `where` conditions, and associated types.
import * as T from './types.js';
import { TypeDecl, ValueDecl, Extension, GenericParam } from './decls.js';

export class World {
  constructor() {
    this.types = new Map();
    this.stdTypes = new Map();
    this.globals = new Map();
    this.stdGlobals = new Map();
    this.operators = new Map();
    this.std = {};
    this.diag = () => {};          // (loc, message, notes?) — set by the checker
    this.memberCache = new Map();
    this.opCache = new Map();
    this.redeclarations = [];
    this.badExtensions = [];
    this.userExtensions = [];
  }

  finishStd() {
    for (const [name, d] of this.stdTypes) this.std[name] = d;
    T.setStd(this.std);
  }

  // ── declaring ─────────────────────────────────────────────────────────────

  declareFile(file, { stdlib = false } = {}) {
    const exts = [];
    for (const s of file.body) this.declareTop(s, stdlib, exts);
    for (const e of exts) this.attachExtension(e, stdlib);
    this.memberCache.clear();
    this.opCache.clear();
  }

  declareTop(s, stdlib, exts) {
    const types = stdlib ? this.stdTypes : this.types;
    const globals = stdlib ? this.stdGlobals : this.globals;
    const addType = (d) => {
      if (types.has(d.name)) this.redeclarations.push({ decl: d, previous: types.get(d.name), loc: s.nameLoc || s.loc });
      else types.set(d.name, d);
    };
    switch (s.type) {
      case 'Struct': case 'Class': case 'Enum': case 'Protocol': case 'Actor':
        addType(this.declareType(s, null, stdlib));
        return;
      case 'TypeAlias': {
        const a = new ValueDecl('typealias', s.name, { syntax: s, stdlib, static: true });
        a.generics = this.genericsFromSyntax(s.generics, a);
        addType(a);
        return;
      }
      case 'Extension': exts.push(s); return;
      case 'Func': {
        const f = this.declareFunc(s, stdlib);
        if (!globals.has(f.name)) globals.set(f.name, []);
        globals.get(f.name).push(f);
        return;
      }
      case 'OperatorDecl':
        this.operators.set(`${s.fixity}${s.name}`, { fixity: s.fixity, group: s.group });
        return;
      case 'Var':
        if (stdlib) {
          const v = new ValueDecl('var', s.pattern.name, { syntax: s, stdlib: true, isLet: s.isLet });
          if (!globals.has(v.name)) globals.set(v.name, []);
          globals.get(v.name).push(v);
        }
        return;
      default:
    }
  }

  genericsFromSyntax(list, owner) {
    return (list || []).map((g, i) => {
      const gp = new GenericParam(g.name, owner, i, g.loc);
      gp.constraintRefs = g.constraints || [];
      return gp;
    });
  }

  declareType(s, parent, stdlib) {
    const kind = { Struct: 'struct', Class: 'class', Enum: 'enum', Protocol: 'protocol', Actor: 'actor' }[s.type];
    const d = new TypeDecl(kind, s.name, { parent, syntax: s, stdlib });
    d.generics = this.genericsFromSyntax(s.generics, d);
    if (kind === 'protocol') {
      d.selfParam = new GenericParam('Self', d, 0);
      d.selfParam.protocols = [d];
      d.selfParam.isProtocolSelf = true;
    }
    for (const m of s.members) this.declareMember(d, m, stdlib, d.members, null);
    return d;
  }

  declareMember(owner, m, stdlib, into, ext) {
    const add = (decl) => {
      decl.owner = owner; decl.ext = ext; decl.stdlib = stdlib;
      if (!into.has(decl.name)) into.set(decl.name, []);
      into.get(decl.name).push(decl);
      return decl;
    };
    switch (m.type) {
      case 'Func': add(this.declareFunc(m, stdlib, owner)); break;
      case 'Init': {
        const i = add(new ValueDecl('init', 'init', { syntax: m, failable: m.failable, required: m.required,
          convenience: m.convenience, throws: m.throws, requirement: !!m.requirement }));
        i.generics = this.genericsFromSyntax(m.generics, i);
        break;
      }
      case 'Deinit': (owner.deinits ||= []).push(m); break;
      case 'Var':
        for (const name of patternNames(m.pattern)) {
          add(new ValueDecl('var', name, { syntax: m, isLet: m.isLet, static: m.static || m.classMember,
            computed: m.computed, protoSettable: m.requirement ? m.settable : undefined, lazy: m.lazy,
            requirement: !!m.requirement, weak: m.weak, unowned: m.unowned }));
        }
        break;
      case 'Subscript': {
        const sub = add(new ValueDecl('subscript', 'subscript', { syntax: m, static: m.static }));
        sub.generics = this.genericsFromSyntax(m.generics, sub);
        break;
      }
      case 'EnumCase':
        for (const el of m.elements) {
          const c = add(new ValueDecl('case', el.name, { syntax: el, static: true, indirect: m.indirect || el.indirect }));
          if (!ext) owner.cases.push(c);
        }
        break;
      case 'TypeAlias': {
        const a = add(new ValueDecl('typealias', m.name, { syntax: m, static: true }));
        a.generics = this.genericsFromSyntax(m.generics, a);
        break;
      }
      case 'AssociatedType': {
        const a = add(new ValueDecl('assoc', m.name, { syntax: m, static: true }));
        owner.assocTypes.set(m.name, a);
        break;
      }
      case 'Struct': case 'Class': case 'Enum': case 'Protocol': case 'Actor': {
        const nested = this.declareType(m, owner, stdlib);
        if (owner.nested.has(nested.name)) this.redeclarations.push({ decl: nested, previous: owner.nested.get(nested.name), loc: m.nameLoc });
        else owner.nested.set(nested.name, nested);
        break;
      }
      default:
    }
  }

  declareFunc(s, stdlib, owner = null) {
    const f = new ValueDecl('func', s.name, { syntax: s, stdlib,
      static: !!(s.static || s.classMember || (owner && s.isOperator)),
      mutating: s.mutating, throws: s.throws, rethrows: s.rethrows, isOperator: s.isOperator, requirement: !!s.requirement });
    f.generics = this.genericsFromSyntax(s.generics, f);
    return f;
  }

  attachExtension(s, stdlib) {
    const target = this.typeByPath(s.target.path || [s.target.name]);
    if (!(target instanceof TypeDecl)) { this.badExtensions.push(s); return; }
    const e = new Extension(target, s, stdlib ? 'std' : 'main');
    for (const m of s.members) this.declareMember(target, m, stdlib, e.members, e);
    target.extensions.push(e);
    if (!stdlib) this.userExtensions.push(e);
  }

  typeByPath(path) {
    let d = this.types.get(path[0]) || this.stdTypes.get(path[0]);
    for (let i = 1; d && i < path.length; i++) d = d.nested?.get(path[i]);
    return d || null;
  }

  // ── scopes for resolving names in signatures ──────────────────────────────

  /** Scope inside a type's body (or an extension of it): its generic parameters and nested names. */
  typeScope(d, ext = null) {
    const parent = d.parent ? this.typeScope(d.parent) : null;
    if (ext) return { parent, generics: this.extGenerics(ext), typeDecl: d, ext, selfType: this.selfTypeIn(d, ext) };
    return { parent, generics: d.isProtocol ? [d.selfParam] : d.generics, typeDecl: d, selfType: this.selfTypeOf(d) };
  }

  /** `Self` as code inside `ext` sees it: the extension's own parameter copies when it has a where clause. */
  selfTypeIn(d, ext) {
    if (!ext) return this.selfTypeOf(d);
    const gs = this.extGenerics(ext);
    return d.isProtocol ? T.param(gs[0]) : T.nominal(d, gs.map((g) => T.param(g)));
  }

  /**
   * An extension with a where clause constrains the type's parameters only
   * inside that extension, so it gets its own copies carrying the extra
   * constraints; `argMapFor` maps the copies back to a type's arguments.
   */
  extGenerics(e) {
    if (e._generics) return e._generics;
    const d = e.target;
    const originals = d.isProtocol ? [d.selfParam] : d.allGenerics;
    const where = e.syntax?.where || [];
    if (!where.length) return (e._generics = originals);
    if (!d.isProtocol) this.resolveGenericConstraints(d.generics, this.typeScope(d), d.syntax?.where || []);
    const clones = originals.map((g) => {
      const c = new GenericParam(g.name, d, g.index, g.loc);
      c.origin = g;
      c.protocols = [...g.protocols];
      c.superclass = g.superclass;
      c.sameAs = g.sameAs;
      c.isProtocolSelf = g.isProtocolSelf;
      c.assocReqs = [...(g.assocReqs || [])];
      c.assocSame = [...(g.assocSame || [])];
      c._resolved = true;
      return c;
    });
    e._generics = clones;
    const scope = { parent: d.parent ? this.typeScope(d.parent) : null, generics: clones, typeDecl: d, ext: e,
      selfType: d.isProtocol ? T.param(clones[0]) : T.nominal(d, clones.map((c) => T.param(c))) };
    for (const r of where) this.applyWhere(r, scope, null);
    return clones;
  }

  /** argMap plus the copies an extension made of the type's parameters. */
  argMapFor(t, e) {
    const map = this.argMap(t);
    if (e) for (const g of this.extGenerics(e)) if (g.origin) map.set(g, g.isProtocolSelf ? t : map.get(g.origin) ?? T.param(g.origin));
    return map;
  }

  selfTypeOf(d) {
    if (d.isProtocol) return T.param(d.selfParam);
    return d.declaredType;
  }

  memberScope(decl) {
    const base = decl.owner ? this.typeScope(decl.owner, decl.ext) : null;
    return decl.generics?.length ? { parent: base, generics: decl.generics, owner: decl } : base;
  }

  // ── resolving written types ───────────────────────────────────────────────

  resolveType(ref, scope, opts = {}) {
    if (!ref) return T.ERROR;
    switch (ref.kind) {
      case 'optional': case 'iuo': {
        const inner = this.resolveType(ref.inner, scope, opts);
        return T.isError(inner) ? inner : this.optional(inner);
      }
      case 'array': {
        const e = this.resolveType(ref.elem, scope, opts);
        return T.isError(e) ? e : T.nominal(this.std.Array, [e]);
      }
      case 'dict': {
        const k = this.resolveType(ref.key, scope, opts), v = this.resolveType(ref.value, scope, opts);
        return T.isError(k) || T.isError(v) ? T.ERROR : T.nominal(this.std.Dictionary, [k, v]);
      }
      case 'tuple': return T.tuple(ref.elems.map((e) => ({ label: e.label, type: this.resolveType(e.type, scope, opts) })));
      case 'func': return T.fn(ref.params.map((p) => ({ type: this.resolveType(p.type, scope, opts), inout: p.inout, variadic: p.variadic })),
        this.resolveType(ref.result, scope, opts), { throws: ref.throws, async: ref.async, thrown: ref.thrown ? this.resolveType(ref.thrown, scope, opts) : null });
      case 'inout': return this.resolveType(ref.inner, scope, opts);
      case 'some': case 'any': case 'composition': {
        const parts = ref.kind === 'composition' ? ref.parts : ref.protocols;
        const ts = parts.map((p) => this.resolveType(p, scope, opts));
        if (ts.some(T.isError)) return T.ERROR;
        if (ref.kind === 'some' && opts.opaque) return opts.opaque(ts);
        return this.existentialOf(ts, ref, scope);
      }
      case 'member': {
        const segArgs = ref.segArgs || ref.path.map(() => []);
        let start = 0;
        // `Swift.Int`, `Foundation.Date`: a module name qualifies, it is not a type.
        if ((ref.path[0] === 'Swift' || ref.path[0] === 'Foundation') && !this.lookupTypeName(ref.path[0], scope)) start = 1;
        let t = this.resolveType({ kind: 'name', name: ref.path[start], args: segArgs[start], loc: ref.loc }, scope, opts);
        for (let i = start + 1; i < ref.path.length && !T.isError(t); i++) {
          t = this.memberType(t, ref.path[i], ref.loc);
          const args = segArgs[i].map((a) => this.resolveType(a, scope, opts));
          const r = T.resolve(t);
          if (args.length && r?.k === 'nominal') t = T.nominal(r.decl, args);
        }
        return t;
      }
      case 'name': {
        if (ref.name === 'Self') {
          for (let s = scope; s; s = s.parent) if (s.selfType) return s.typeDecl?.isClass ? T.selfType(s.typeDecl) : s.selfType;
          this.diag(ref.loc, "cannot find type 'Self' in scope");
          return T.ERROR;
        }
        if (ref.name === 'Any') return T.exist([]);
        if (ref.name === 'AnyObject') return T.exist([], true);
        if (ref.name === 'Void') return T.VOID_NAMED;
        const found = this.lookupTypeName(ref.name, scope);
        if (!found) {
          if (!opts.quiet) this.diag(ref.loc, `cannot find type '${ref.name}' in scope`);
          return T.ERROR;
        }
        // Two top-level types of one name: swiftc resolves neither where a type is written.
        const twins = found === this.types.get(ref.name) ? this.redeclarations.filter((r) => r.previous === found && r.decl instanceof TypeDecl) : [];
        if (twins.length) {
          const at = (d) => ({ severity: 'note', line: d.syntax.nameLoc.line, col: d.syntax.nameLoc.col, message: 'found this candidate' });
          if (!opts.quiet) this.diag(ref.loc, `'${ref.name}' is ambiguous for type lookup in this context`, [found, ...twins.map((r) => r.decl)].map(at));
          return T.ERROR;
        }
        const args = ref.args.map((a) => this.resolveType(a, scope, opts));
        if (args.some(T.isError)) return T.ERROR;
        return this.typeFromDecl(found, args, ref, scope);
      }
      default: return T.ERROR;
    }
  }

  existentialOf(ts, ref, scope) {
    const protos = [];
    let anyObject = false;
    for (const t of ts) {
      if (t.k === 'exist') { protos.push(...t.protocols); anyObject ||= t.anyObject; }
      else if (t.k === 'nominal' && t.decl.isProtocol) protos.push(t.decl);
      else if (t.k === 'nominal' && t.decl.isClass) return t;  // class & P: approximated by the class
      else { this.diag(ref.loc, `'some' types are only permitted in properties, subscripts, and functions`); return T.ERROR; }
    }
    return T.exist(protos, anyObject);
  }

  typeFromDecl(found, args, ref, scope) {
    if (found instanceof GenericParam) return T.param(found);
    if (found instanceof TypeDecl) {
      if (found.isProtocol) {
        // A protocol written as a type is an existential.
        return T.exist([found]);
      }
      if (!args.length && found.generics.length) {
        // `Stack` inside `struct Stack<T>` means Stack<T>; elsewhere the args are inferred later.
        for (let s = scope; s; s = s.parent) if (s.typeDecl === found) return found.declaredType;
        if (ref.inferArgs || scope?.inferArgs) return T.nominal(found, [...found.parentGenerics.map((g) => T.param(g)), ...found.generics.map(() => T.typeVar({ generic: true }))]);
      }
      if (args.length !== found.generics.length) {
        if (found.generics.length === 0) this.diag(ref.loc, `cannot specialize non-generic type '${found.name}'`);
        else if (args.length) this.diag(ref.loc, `generic type '${found.name}' specialized with too ${args.length > found.generics.length ? 'many' : 'few'} type parameters (got ${args.length}, but expected ${found.generics.length})`);
        else this.diag(ref.loc, `reference to generic type '${found.name}' requires arguments in <...>`);
        return T.ERROR;
      }
      return T.nominal(found, [...found.parentGenerics.map((g) => T.param(g)), ...args]);
    }
    if (found.kind === 'typealias') {
      const target = this.aliasTarget(found);
      if (found.generics.length) return T.subst(target, new Map(found.generics.map((g, i) => [g, args[i] ?? T.typeVar()])));
      if (found.owner) return target;  // a member alias — the caller substitutes the owner's parameters
      return target;
    }
    if (found.kind === 'assoc') {
      for (let s = scope; s; s = s.parent) if (s.typeDecl?.isProtocol && s.selfType) return T.assoc(s.selfType, found.name, found.owner);
      return T.assoc(T.param(found.owner.selfParam), found.name, found.owner);
    }
    if (found.kind === 'witness') return this.witness(found.self, found.name) || T.ERROR;
    return T.ERROR;
  }

  aliasTarget(a) {
    if (a._target !== undefined) return a._target;
    a._target = T.ERROR;  // cycle guard
    const scope = a.owner ? this.typeScope(a.owner, a.ext) : null;
    const sc = a.generics.length ? { parent: scope, generics: a.generics } : scope;
    a._target = this.resolveType(a.syntax.target, sc);
    return a._target;
  }

  lookupTypeName(name, scope) {
    for (let s = scope; s; s = s.parent) {
      if (s.generics) for (const g of s.generics) if (g.name === name && !g.isProtocolSelf) return g;
      if (s.typeDecl) {
        const inner = this.nestedTypeNamed(s.typeDecl, name);
        if (inner) return inner;
      }
    }
    return this.types.get(name) || this.stdTypes.get(name) || null;
  }

  /** A type name visible inside `d`: nested type, typealias, associated type, generic parameter of an enclosing type. */
  nestedTypeNamed(d, name) {
    if (d.nested?.has(name)) return d.nested.get(name);
    const m = d.members.get(name)?.find((x) => x.kind === 'typealias' || x.kind === 'assoc');
    if (m) return m;
    for (const e of d.extensions) {
      const em = e.members.get(name)?.find((x) => x.kind === 'typealias');
      if (em) return em;
    }
    if (d.isProtocol) {
      for (const p of this.inheritedProtocols(d)) {
        const a = p.assocTypes.get(name);
        if (a) return a;
      }
    } else {
      const sup = this.superclassDecl(d);
      if (sup) {
        const x = this.nestedTypeNamed(sup, name);
        if (x) return x;
      }
      // Inside a conforming type, a protocol's associated type name refers to the witness.
      if (!d._assocLookup?.has(name) && this.conformances(d).some((c) => c.protocol.assocTypes.has(name))) {
        (d._assocLookup ||= new Set()).add(name);
        try {
          const w = this.witness(d.declaredType, name);
          if (w) return { kind: 'witness', name, self: d.declaredType };
        } finally { d._assocLookup.delete(name); }
      }
    }
    return null;
  }

  /** `Outer.Inner`, `Array<Int>.Index`, `T.Element`. */
  memberType(base, name, loc) {
    base = T.resolve(base);
    // `Any.Type`, `P.Protocol`: the metatype, whatever the base is.
    if ((name === 'Type' || name === 'Protocol') && !T.isError(base)) return T.meta(base);
    if (base.k === 'param' || base.k === 'assoc') return this.normalize(T.assoc(base, name));
    if (base.k === 'nominal') {
      const inner = this.nestedTypeNamed(base.decl, name);
      if (inner instanceof TypeDecl) return T.nominal(inner, [...base.args.slice(0, inner.parentGenerics.length), ...inner.generics.map(() => T.typeVar())]);
      if (inner && inner.kind === 'typealias') return this.substFor(base, this.aliasTarget(inner), inner.ext);
      const w = this.witness(base, name);
      if (w) return w;
    }
    this.diag(loc, `'${name}' is not a member type of ${this.describeForMember(base)} '${T.typeName(base)}'`);
    return T.ERROR;
  }

  describeForMember(t) {
    t = T.resolve(t);
    if (t.k === 'nominal') return t.decl.kind === 'class' ? 'class' : t.decl.kind === 'enum' ? 'enum' : 'struct';
    return 'type';
  }

  optional(t) { return T.nominal(this.std.Optional, [t]); }
  array(t) { return T.nominal(this.std.Array, [t]); }
  isOptional(t) { t = T.resolve(t); return t?.k === 'nominal' && t.decl === this.std.Optional; }
  unwrap(t) { t = T.resolve(t); return this.isOptional(t) ? t.args[0] : null; }
  isNamed(t, name) { t = T.resolve(t); return t?.k === 'nominal' && t.decl === this.std[name]; }

  // ── signatures ────────────────────────────────────────────────────────────

  /** Parameters, result and effects of a func / init / subscript / case, in its owner's terms. */
  sig(decl) {
    if (decl._sig) return decl._sig;
    const s = decl.syntax;
    const scope = this.memberScope(decl);
    if (decl.kind === 'case') {
      const params = (s.params || []).map((p) => ({ label: p.label, name: p.name, type: this.resolveType(p.type, scope), hasDefault: false }));
      decl._sig = { params: s.params ? params : null, result: this.selfTypeOf(decl.owner), throws: false };
      return decl._sig;
    }
    decl._sig = { params: [], result: T.ERROR, throws: false };  // cycle guard
    this.resolveGenericConstraints(decl.generics, scope, s.where || []);
    const params = (s.params || []).map((p) => {
      let type = this.resolveType(p.type, scope, { opaque: (ts) => this.opaqueParam(decl, ts) });
      return { label: p.label, name: p.name, type, hasDefault: !!p.default, variadic: p.variadic, inout: p.inout,
        autoclosure: p.autoclosure, loc: p.loc, syntax: p };
    });
    let result;
    if (decl.kind === 'init') result = this.selfTypeOf(decl.owner);
    else if (s.result) result = this.resolveType(s.result, scope, { opaque: (ts) => this.opaqueResult(decl, ts) });
    else result = decl.kind === 'subscript' ? T.ERROR : T.VOID;
    if (decl.kind === 'init' && decl.failable) result = this.optional(result);
    const thrown = s.thrownType ? this.resolveType(s.thrownType, scope) : null;
    decl._sig = { params, result, throws: !!s.throws || !!thrown, rethrows: !!s.rethrows, async: !!s.async, thrown };
    return decl._sig;
  }

  opaqueParam(decl, ts) {
    // `some P` in a parameter is an anonymous generic parameter.
    const gp = new GenericParam(`some ${ts.map((t) => T.typeName(t)).join(' & ')}`, decl, decl.generics.length);
    gp.protocols = ts.filter((t) => t.k === 'exist').flatMap((t) => t.protocols);
    decl.generics.push(gp);
    return T.param(gp);
  }

  opaqueResult(decl, ts) {
    // `some P` result: the checker records the concrete type from the body; callers see the protocols.
    decl.opaque = ts;
    return T.exist(ts.filter((t) => t.k === 'exist').flatMap((t) => t.protocols));
  }

  /** A type's generic parameters, outer ones first, with their constraints read (the library's on first use). */
  ownGenerics(d) {
    for (let t = d; t && !t.isProtocol; t = t.parent) {
      if (t.generics.some((g) => !g._resolved)) this.resolveGenericConstraints(t.generics, this.typeScope(t), t.syntax?.where || []);
    }
    return d.allGenerics;
  }

  resolveGenericConstraints(generics, scope, whereReqs) {
    for (const g of generics) {
      if (g._resolved) continue;
      g._resolved = true;
      for (const ref of g.constraintRefs || []) this.addConstraint(g, this.resolveType(ref, scope));
    }
    for (const r of whereReqs) this.applyWhere(r, scope, generics);
  }

  addConstraint(g, t) {
    t = T.resolve(t);
    if (t.k === 'exist') g.protocols.push(...t.protocols);
    else if (t.k === 'nominal' && t.decl.isClass) g.superclass = t;
  }

  /** Records a where-clause requirement on the parameter it is about; `owned` limits it to those parameters. */
  applyWhere(r, scope, owned) {
    const left = this.resolveType(r.left, scope);
    const right = this.resolveType(r.right, scope);
    if (T.isError(left) || T.isError(right)) return;
    const l = T.resolve(left);
    const param = l.k === 'param' ? l.decl : l.k === 'assoc' && T.resolve(l.base).k === 'param' ? T.resolve(l.base).decl : null;
    if (!param || (owned && !owned.includes(param))) return;
    if (l.k === 'param') {
      if (r.kind === 'conforms') this.addConstraint(param, right);
      else param.sameAs = right;
      return;
    }
    if (r.kind === 'conforms') {
      const rr = T.resolve(right);
      (param.assocReqs ||= []).push({ name: l.name, protocols: rr.k === 'exist' ? rr.protocols : [] });
    } else {
      (param.assocSame ||= []).push({ name: l.name, type: right });
    }
  }

  varType(decl) {
    if (decl._type) return decl._type;
    decl._type = T.ERROR;  // cycle guard
    const s = decl.syntax;
    if (decl.kind === 'case') return (decl._type = this.caseType(decl));
    const scope = decl.owner ? this.typeScope(decl.owner, decl.ext) : null;
    if (s.typeAnn) {
      decl._type = this.resolveType(s.typeAnn, scope, { opaque: (ts) => this.opaqueResult(decl, ts) });
    } else if (decl.inferType) {
      decl._type = decl.inferType();
    }
    return decl._type;
  }

  caseType(decl) {
    const sig = this.sig(decl);
    if (!sig.params) return sig.result;
    return T.fn(sig.params.map((p) => ({ type: p.type, label: p.label })), sig.result);
  }

  // ── classes and protocols ─────────────────────────────────────────────────

  superclass(d) {
    if (d.superclass !== undefined) return d.superclass;
    d.superclass = null;
    this.splitInheritance(d);
    return d.superclass;
  }

  superclassDecl(d) {
    const s = d.isClass ? this.superclass(d) : null;
    return s ? s.decl : null;
  }

  /** Protocols a type declares directly (body + unconditional extensions); cached. */
  declaredProtocols(d) {
    if (d._protocols !== undefined) return d._protocols;
    d._protocols = [];
    this.splitInheritance(d);
    return d._protocols;
  }

  splitInheritance(d) {
    if (d._split) return;
    d._split = true;
    d._protocols = d._protocols || [];
    const scope = this.typeScope(d);
    (d.syntax?.inherits || []).forEach((ref, i) => {
      const t = this.resolveType(ref, d.parent ? this.typeScope(d.parent) : null);
      if (T.isError(t)) return;
      const r = T.resolve(t);
      if (r.k === 'exist') d._protocols.push(...r.protocols);
      else if (r.k === 'nominal' && r.decl.isClass && d.isClass && i === 0) d.superclass = r;
      else if (r.k === 'nominal' && d.kind === 'enum' && i === 0) d.rawType = r;
      else if (r.k === 'nominal' && r.decl.isClass) {
        this.diag(ref.loc, d.isClass ? `superclass '${T.typeName(r)}' must appear first in the inheritance clause`
          : `non-class type '${d.name}' cannot inherit from class '${T.typeName(r)}'`);
      } else if (r.k === 'nominal') {
        this.diag(ref.loc, `inheritance from non-protocol type '${T.typeName(r)}'`);
      }
    });
    void scope;
  }

  /** A protocol and everything it inherits, deduplicated. */
  inheritedProtocols(p) {
    if (p._allProtocols) return p._allProtocols;
    const out = [];
    const walk = (q) => {
      if (out.includes(q)) return;
      out.push(q);
      for (const r of this.declaredProtocols(q)) walk(r);
    };
    walk(p);
    p._allProtocols = out;
    return out;
  }

  /**
   * Every protocol a nominal type conforms to, each with the `where` requirements
   * that must hold for it (conditional conformance via `extension X: P where …`).
   */
  conformances(d) {
    if (d._conf) return d._conf;
    d._conf = [];
    const add = (p, reqs, ext) => {
      for (const q of this.inheritedProtocols(p)) if (!d._conf.some((c) => c.protocol === q && !c.reqs.length)) d._conf.push({ protocol: q, reqs, ext });
    };
    for (const p of this.declaredProtocols(d)) add(p, [], null);
    for (const e of d.extensions) {
      for (const ref of e.syntax?.inherits || []) {
        const t = T.resolve(this.resolveType(ref, this.typeScope(d, e)));
        if (t.k === 'exist') for (const p of t.protocols) add(p, e.syntax.where || [], e);
      }
    }
    if (d.kind === 'enum' && d.rawType) add(this.std.RawRepresentable, [], null);
    if (d.kind === 'enum' && !d.cases.some((c) => c.syntax.params) && !d.stdlib) {
      // Swift synthesizes Equatable and Hashable for enums without associated values.
      if (this.std.Equatable) add(this.std.Equatable, [], 'implicit');
      if (this.std.Hashable) add(this.std.Hashable, [], 'implicit');
    }
    const sup = this.superclassDecl(d);
    if (sup) for (const c of this.conformances(sup)) if (!d._conf.some((x) => x.protocol === c.protocol)) d._conf.push(c);
    return d._conf;
  }

  /** Does `t` conform to protocol `p`? Unsolved variables answer optimistically. */
  conforms(t, p) {
    t = T.resolve(t);
    if (!t || T.isError(t)) return true;
    switch (t.k) {
      case 'var': return true;
      case 'nominal': {
        if (t.decl === p) return true;
        for (const c of this.conformances(t.decl)) {
          if (c.protocol !== p) continue;
          if (!c.reqs.length) return true;
          if (this.whereHolds(t, c.ext, c.reqs)) return true;
        }
        return false;
      }
      case 'param': {
        const g = t.decl;
        if (g.sameAs) return this.conforms(g.sameAs, p);
        if (g.protocols.some((q) => this.inheritedProtocols(q).includes(p))) return true;
        if (g.superclass) return this.conforms(g.superclass, p);
        return false;
      }
      case 'assoc': {
        for (const q of this.assocProtocols(t)) if (this.inheritedProtocols(q).includes(p)) return true;
        return false;
      }
      case 'exist':
        // An existential conforms to its own protocol only for self-conforming ones (Error, and Any's none).
        if (p === this.std.Error && t.protocols.includes(this.std.Error)) return true;
        return false;
      case 'tuple':
        if (!t.elems.length) return false;
        return (p === this.std.Equatable || p === this.std.Comparable || p === this.std.Hashable) ? false : false;
      default: return false;
    }
  }

  /** Protocols known of a dependent type like T.Element (its associatedtype's inherits, plus where clauses). */
  assocProtocols(a) {
    const out = [];
    const base = T.resolve(a.base);
    const protos = base.k === 'param' ? base.decl.protocols : base.k === 'assoc' ? this.assocProtocols(base) : [];
    for (const p of protos) {
      for (const q of this.inheritedProtocols(p)) {
        const at = q.assocTypes.get(a.name);
        if (!at) continue;
        for (const ref of at.syntax.inherits || []) {
          const r = T.resolve(this.resolveType(ref, this.typeScope(q)));
          if (r.k === 'exist') out.push(...r.protocols);
        }
      }
    }
    if (base.k === 'param') for (const r of base.decl.assocReqs || []) if (r.name === a.name) out.push(...r.protocols);
    return out;
  }

  /** Does an extension's `where` clause hold for this concrete type? */
  whereHolds(t, ext, reqs) {
    return !this.whereFailure(t, ext, reqs);
  }

  /** The first requirement of a type extension's `where` that `t` fails: { left, protocol } or { left, right }. */
  whereFailure(t, ext, reqs) {
    const d = T.resolve(t).decl;
    const scope = this.typeScope(d, ext);
    const map = this.argMapFor(t, ext);
    for (const r of reqs) {
      const left = this.normalize(T.subst(this.resolveType(r.left, scope, { quiet: true }), map, t));
      const right = this.normalize(T.subst(this.resolveType(r.right, scope, { quiet: true }), map, t));
      if (T.isError(left) || T.isError(right)) return { left, right };
      if (r.kind === 'conforms') {
        const rr = T.resolve(right);
        if (rr.k === 'exist') { const p = rr.protocols.find((q) => !this.conforms(left, q)); if (p) return { left, protocol: p }; }
        else if (!this.isSubclass(left, rr)) return { left, right };
      } else if (!T.same(left, right) && !T.hasVars(left) && !T.hasVars(right)) return { left, right };
    }
    return null;
  }

  /** Substitution from a nominal type's own generic parameters to its arguments (outer types included). */
  argMap(t) {
    t = T.resolve(t);
    const map = new Map();
    if (t?.k !== 'nominal') return map;
    t.decl.allGenerics.forEach((g, i) => { if (t.args[i]) map.set(g, t.args[i]); });
    if (t.decl.isProtocol) map.set(t.decl.selfParam, t);
    return map;
  }

  substFor(base, type, ext = null) {
    return this.normalize(T.subst(type, ext ? this.argMapFor(base, ext) : this.argMap(base), base));
  }

  /** Replaces `Concrete.Assoc` with the witness it names, recursively. */
  normalize(t) {
    t = T.resolve(t);
    if (!t) return t;
    switch (t.k) {
      case 'assoc': {
        const base = this.normalize(t.base);
        const rb = T.resolve(base);
        if (rb.k === 'nominal') {
          const w = this.witness(rb, t.name);
          if (w) return this.normalize(w);
        }
        if (rb.k === 'param' && rb.decl.sameAs) return this.normalize(T.assoc(rb.decl.sameAs, t.name, t.protocol));
        // Where-clause same-type: `S.Element == Int`.
        if (rb.k === 'param') for (const c of rb.decl.assocSame || []) if (c.name === t.name) return this.normalize(c.type);
        return rb === t.base ? t : T.assoc(base, t.name, t.protocol);
      }
      case 'param': return t.decl.sameAs ? this.normalize(t.decl.sameAs) : t;
      // Unchanged parts keep their identity: callers compare by reference to see progress.
      case 'nominal': {
        if (!t.args.length) return t;
        const args = t.args.map((a) => this.normalize(a));
        return args.every((a, i) => a === t.args[i]) ? t : { ...t, args };
      }
      case 'tuple': {
        if (!t.elems.length) return t;
        const types = t.elems.map((e) => this.normalize(e.type));
        return types.every((x, i) => x === t.elems[i].type) ? t : T.tuple(t.elems.map((e, i) => ({ label: e.label, type: types[i] })));
      }
      case 'func': {
        const types = t.params.map((p) => this.normalize(p.type));
        const result = this.normalize(t.result);
        return result === t.result && types.every((x, i) => x === t.params[i].type) ? t
          : { ...t, params: t.params.map((p, i) => ({ ...p, type: types[i] })), result };
      }
      case 'meta': { const i = this.normalize(t.inst); return i === t.inst ? t : T.meta(i); }
      default: return t;
    }
  }

  /**
   * The type a conforming nominal type uses for associated type `name`: a generic
   * parameter of that name, a typealias, a nested type, or one inferred from how
   * its members satisfy the protocol's requirements.
   */
  witness(t, name) {
    t = T.resolve(t);
    const d = t.decl;
    const map = this.argMap(t);
    const g = d.generics.find((x) => x.name === name);
    if (g) return map.get(g) || T.param(g);
    const alias = d.members.get(name)?.find((m) => m.kind === 'typealias')
      || d.extensions.flatMap((e) => e.members.get(name) || []).find((m) => m.kind === 'typealias');
    if (alias) return T.subst(this.aliasTarget(alias), alias.ext ? this.argMapFor(t, alias.ext) : map, t);
    if (d.nested.has(name)) {
      const n = d.nested.get(name);
      return T.nominal(n, n.allGenerics.map((ng) => map.get(ng) || T.param(ng)));
    }
    // A sequence that is its own iterator (`struct Countdown: Sequence, IteratorProtocol`).
    if (name === 'Iterator' && this.conforms(t, this.std.IteratorProtocol) && !d.members.has('makeIterator')) return t;
    // A set's array literal holds its elements (an OptionSet's are itself).
    if (name === 'ArrayLiteralElement' && this.conforms(t, this.std.SetAlgebra)) return this.witness(t, 'Element');
    // Synthesized for enums: `enum P: Character` has RawValue Character; CaseIterable's AllCases is [Self].
    if (d.kind === 'enum' && name === 'RawValue' && d.rawType) return d.rawType;
    if (d.kind === 'enum' && name === 'AllCases') return this.array(t);
    const inferred = this.inferWitness(d, name);
    if (inferred) return T.subst(inferred, map, t);
    const sup = this.superclass(d);
    if (sup) return this.witness(this.substFor(t, sup), name);
    return null;
  }

  /** Associated type inference: `func next() -> Int?` makes IteratorProtocol's Element Int. */
  inferWitness(d, name) {
    d._inferring ||= new Set();
    if (d._inferring.has(name)) return null;
    d._inferring.add(name);
    try {
      for (const c of this.conformances(d)) {
        const p = c.protocol;
        if (!p.assocTypes.has(name)) continue;
        for (const [reqName, reqs] of p.members) {
          for (const req of reqs) {
            if (!req.requirement) continue;
            const reqType = req.kind === 'var' ? this.varType(req) : req.kind === 'func' || req.kind === 'init' ? this.funcType(req) : null;
            if (!reqType || !mentionsAssoc(reqType, name)) continue;
            for (const w of this.allMembersNamed(d, reqName)) {
              if (w.kind !== req.kind || w.owner === p) continue;
              const wt = w.kind === 'var' ? this.varType(w) : this.funcType(w);
              const found = matchAssoc(reqType, wt, name);
              if (found) return found;
            }
          }
        }
        // Through another associated type bound to a protocol with the same name: Sequence's Element is its Iterator's.
        for (const [other, a] of p.assocTypes) {
          if (other === name) continue;
          const bounds = (a.syntax.inherits || []).map((r) => T.resolve(this.resolveType(r, this.typeScope(p), { quiet: true })));
          if (!bounds.some((b) => b.k === 'exist' && b.protocols.some((q) => this.inheritedProtocols(q).some((r) => r.assocTypes.has(name))))) continue;
          const via = T.resolve(this.witness(d.declaredType, other) || T.ERROR);
          if (via.k === 'nominal' && via.decl !== d) { const found = this.witness(via, name); if (found) return found; }
        }
        // Default declared on the protocol: `associatedtype Element = Int`.
        const at = p.assocTypes.get(name);
        // `associatedtype Element = Self` means the conforming type itself.
        if (at.syntax.default) return T.subst(this.resolveType(at.syntax.default, this.typeScope(p)), new Map([[p.selfParam, d.declaredType]]), d.declaredType);
      }
      return null;
    } finally {
      d._inferring.delete(name);
    }
  }

  funcType(decl) {
    const s = this.sig(decl);
    // Referenced as a value, a `rethrows` function may throw.
    return T.fn(s.params.map((p) => ({ type: p.type, inout: p.inout, variadic: p.variadic, label: p.label })), s.result,
      { throws: s.throws || s.rethrows, thrown: s.thrown });
  }

  /** Does the type (or an extension of it) write `typealias name = …` itself, rather than leaving it to inference? */
  declaresAlias(d, name) {
    return this.allMembersNamed(d, name).some((m) => m.kind === 'typealias');
  }

  allMembersNamed(d, name) {
    return [...(d.members.get(name) || []), ...d.extensions.flatMap((e) => e.members.get(name) || [])];
  }

  isSubclass(sub, sup) {
    sub = T.resolve(sub); sup = T.resolve(sup);
    if (sub.k !== 'nominal' || sup.k !== 'nominal') return false;
    for (let c = sub; c; c = this.superclassOf(c)) if (c.decl === sup.decl) return true;
    return false;
  }

  superclassOf(t) {
    const s = this.superclass(t.decl);
    return s ? this.substFor(t, s) : null;
  }

  // ── member lookup ─────────────────────────────────────────────────────────

  /**
   * Members named `name` on `base`: [{decl, base, map}] where `map` substitutes
   * the owner's generic parameters (and Self) for this base. Covers the type
   * body, applicable extensions, superclasses and protocol extensions.
   */
  members(base, name) {
    base = T.resolve(base);
    if (!base) return [];
    const out = [];
    const seen = new Set();
    const push = (decl, map, via) => {
      if (seen.has(decl)) return;
      seen.add(decl);
      out.push({ decl, map, via });
    };
    const fromNominal = (t) => {
      const d = t.decl;
      const map = this.argMap(t);
      for (const m of d.members.get(name) || []) push(m, map, 'own');
      for (const e of d.extensions) {
        const ms = e.members.get(name);
        if (!ms) continue;
        if (e.syntax?.where?.length && !this.whereHolds(t, e, e.syntax.where)) continue;
        const emap = e.syntax?.where?.length ? this.argMapFor(t, e) : map;
        for (const m of ms) push(m, emap, 'ext');
      }
    };
    const fromProtocols = (protos, self) => {
      for (const p of protos) {
        for (const q of this.inheritedProtocols(p)) {
          const map = new Map([[q.selfParam, self]]);
          for (const m of q.members.get(name) || []) push(m, map, 'req');
          for (const e of q.extensions) {
            const ms = e.members.get(name);
            if (!ms) continue;
            if (e.syntax?.where?.length && !this.protoWhereHolds(self, q, e)) continue;
            const emap = new Map(map);
            for (const g of this.extGenerics(e)) if (g.origin) emap.set(g, self);
            for (const m of ms) push(m, emap, 'protoext');
          }
        }
      }
    };
    switch (base.k) {
      case 'nominal': {
        if (base.decl.isProtocol) { fromProtocols([base.decl], base); break; }
        for (let t = base; t; t = t.decl.isClass ? this.superclassOf(t) : null) fromNominal(t);
        const protos = this.conformances(base.decl).filter((c) => !c.reqs.length || this.whereHolds(base, c.ext, c.reqs)).map((c) => c.protocol);
        fromProtocols(protos, base);
        break;
      }
      case 'param': {
        const g = base.decl;
        if (g.sameAs) return this.members(g.sameAs, name);
        if (g.superclass) for (let t = g.superclass; t; t = this.superclassOf(t)) fromNominal(t);
        fromProtocols(g.protocols, base);
        break;
      }
      case 'assoc': fromProtocols(this.assocProtocols(base), base); break;
      case 'exist': fromProtocols(base.protocols, base); break;
      case 'self': return this.members(base.decl.declaredType, name);
      default:
    }
    // A requirement a concrete member satisfies (same full name, same genericity) gives way to it;
    // a generic requirement beside a concrete overload (BinaryInteger.init(_:) beside Int16.init(_: Int)) stays.
    const full = (d) => (d.kind === 'var' ? d.name : `${d.name}(${(d.syntax?.params || []).map((p) => `${p.label ?? '_'}:`).join('')})`);
    return out.filter((c) => !(c.via === 'req' && out.some((o) => o !== c && o.via !== 'req' && o.via !== 'protoext' && o.decl.kind === c.decl.kind
      && full(o.decl) === full(c.decl) && (o.decl.generics?.length || 0) === (c.decl.generics?.length || 0))));
  }

  protoWhereHolds(self, proto, ext) {
    return !this.protoWhereFailure(self, proto, ext);
  }

  /** The first requirement of a protocol extension's `where` that `self` fails, as whereFailure reports it. */
  protoWhereFailure(self, proto, ext) {
    const map = new Map([[proto.selfParam, self]]);
    for (const g of this.extGenerics(ext)) if (g.origin) map.set(g, self);
    const scope = this.typeScope(proto, ext);
    for (const r of ext.syntax.where) {
      const left = this.normalize(T.subst(this.resolveType(r.left, scope, { quiet: true }), map, self));
      const right = this.normalize(T.subst(this.resolveType(r.right, scope, { quiet: true }), map, self));
      if (T.isError(left) || T.isError(right)) return { left, right };
      if (r.kind === 'conforms') {
        const rr = T.resolve(right);
        const p = rr.k === 'exist' ? rr.protocols.find((q) => !this.conforms(left, q)) : null;
        if (p) return { left, protocol: p };
      } else if (!T.hasVars(left) && !T.hasVars(right) && !T.same(left, right)) return { left, right };
    }
    return null;
  }

  /** Members `base` would have if an extension's `where` held, each with the requirement it fails. */
  unmetMembers(base, name) {
    base = T.resolve(base);
    const out = [];
    if (base?.k !== 'nominal' || base.decl.isProtocol) return out;
    for (let t = base; t; t = t.decl.isClass ? this.superclassOf(t) : null) {
      for (const e of t.decl.extensions) {
        const ms = e.members.get(name);
        const why = ms && e.syntax?.where?.length ? this.whereFailure(t, e, e.syntax.where) : null;
        if (why) for (const m of ms) out.push({ decl: m, owner: t.decl, why });
      }
    }
    const seen = new Set();
    for (const c of this.conformances(base.decl)) {
      if (c.reqs.length && !this.whereHolds(base, c.ext, c.reqs)) continue;
      for (const q of this.inheritedProtocols(c.protocol)) {
        if (seen.has(q)) continue;
        seen.add(q);
        for (const e of q.extensions) {
          const ms = e.members.get(name);
          const why = ms && e.syntax?.where?.length ? this.protoWhereFailure(base, q, e) : null;
          if (why) for (const m of ms) out.push({ decl: m, owner: q, why });
        }
      }
    }
    return out;
  }

  /** Every function that can implement operator `op` — stdlib and user, global and static. */
  operatorCandidates(op) {
    if (this.opCache.has(op)) return this.opCache.get(op);
    const out = [];
    for (const g of [this.globals, this.stdGlobals]) for (const f of g.get(op) || []) out.push({ decl: f, map: new Map() });
    const visit = (d) => {
      for (const m of d.members.get(op) || []) if (m.kind === 'func') out.push({ decl: m, map: new Map(), owner: d });
      for (const e of d.extensions) for (const m of e.members.get(op) || []) if (m.kind === 'func') out.push({ decl: m, map: new Map(), owner: d, ext: e });
      for (const n of d.nested.values()) visit(n);
    };
    for (const d of [...this.stdTypes.values(), ...this.types.values()]) if (d instanceof TypeDecl) visit(d);
    this.opCache.set(op, out);
    return out;
  }
}

function mentionsAssoc(t, name) {
  t = T.resolve(t);
  if (!t) return false;
  switch (t.k) {
    case 'assoc': return t.name === name && T.resolve(t.base).k === 'param' && T.resolve(t.base).decl.isProtocolSelf;
    case 'nominal': return t.args.some((a) => mentionsAssoc(a, name));
    case 'tuple': return t.elems.some((e) => mentionsAssoc(e.type, name));
    case 'func': return t.params.some((p) => mentionsAssoc(p.type, name)) || mentionsAssoc(t.result, name);
    default: return false;
  }
}

/** Walks a requirement's type beside a witness's type and returns what stands where `Self.name` does. */
function matchAssoc(req, wit, name) {
  req = T.resolve(req); wit = T.resolve(wit);
  if (!req || !wit) return null;
  if (req.k === 'assoc' && req.name === name) return wit;
  if (req.k !== wit.k) return null;
  switch (req.k) {
    case 'nominal':
      if (req.decl !== wit.decl) return null;
      for (let i = 0; i < req.args.length; i++) { const f = matchAssoc(req.args[i], wit.args[i], name); if (f) return f; }
      return null;
    case 'tuple':
      for (let i = 0; i < req.elems.length && i < wit.elems.length; i++) { const f = matchAssoc(req.elems[i].type, wit.elems[i].type, name); if (f) return f; }
      return null;
    case 'func':
      for (let i = 0; i < req.params.length && i < wit.params.length; i++) { const f = matchAssoc(req.params[i].type, wit.params[i].type, name); if (f) return f; }
      return matchAssoc(req.result, wit.result, name);
    default: return null;
  }
}

/** Names a pattern binds, left to right. */
export function patternNames(p) {
  const out = [];
  const walk = (q) => {
    if (!q) return;
    if (q.type === 'NamePattern') out.push(q.name);
    else if (q.type === 'TuplePattern') q.elems.forEach((e) => walk(e.pattern));
    else if (q.type === 'OptionalPattern') walk(q.inner);
    else if (q.type === 'EnumPattern') walk(q.sub);
    else if (q.type === 'CastPattern') walk(q.inner);
  };
  walk(p);
  return out;
}
