// Declarations — the stdlib's and the student's alike — and the questions the
// checker asks of them: what a type name means, what members a type has, and
// whether a type conforms to a protocol. Signatures resolve lazily, so a type
// may mention one declared further down the file.
import * as T from './types.js';

export class GenericParam {
  constructor(name, owner, index, loc = null) {
    this.name = name; this.owner = owner; this.index = index; this.loc = loc;
    this.protocols = [];     // conformance constraints (ProtocolDecl)
    this.superclass = null;  // class constraint (Type)
    this.sameAs = null;      // T == U / T == Int from a where clause
    this.constraintRefs = [];
  }
}

export class TypeDecl {
  constructor(kind, name, { parent = null, syntax = null, stdlib = false, module = null } = {}) {
    this.kind = kind; this.name = name; this.parent = parent; this.syntax = syntax;
    this.stdlib = stdlib; this.module = module;
    this.generics = [];
    this.members = new Map();
    this.extensions = [];
    this.inheritRefs = syntax?.inherits || [];
    this.superclass = undefined;  // resolved lazily (classes)
    this._protocols = undefined;  // directly declared conformances (resolved lazily)
    this.assocTypes = new Map();  // protocol only
    this.selfParam = null;        // protocol: `Self` as a generic parameter for its extensions
    this.nested = new Map();
    this.rawType = undefined;
    this.cases = [];              // enum cases, in order
  }
  get isProtocol() { return this.kind === 'protocol'; }
  get isClass() { return this.kind === 'class' || this.kind === 'actor'; }
  get isValue() { return this.kind === 'struct' || this.kind === 'enum'; }
  /** A nested type's arguments are its parent's, then its own: Dictionary<K, V>.Values. */
  get allGenerics() { return this.parent && !this.parent.isProtocol ? [...this.parent.allGenerics, ...this.generics] : this.generics; }
  /** Parameters of the enclosing types, which a nested type inherits. */
  get parentGenerics() { return this.parent && !this.parent.isProtocol ? this.parent.allGenerics : []; }
  /** Type as seen inside its own body: generic args are its own parameters. */
  get declaredType() { return T.nominal(this, this.allGenerics.map((g) => T.param(g))); }
}

/** A member, global function or local binding. `kind` says which. */
export class ValueDecl {
  constructor(kind, name, fields = {}) {
    this.kind = kind;   // func | init | var | subscript | case | typealias | assoc | local
    this.name = name;
    this.owner = null;
    this.static = false;
    this.generics = [];
    this.where = [];
    Object.assign(this, fields);
  }
  get isInstance() { return !this.static && this.kind !== 'case' && this.kind !== 'init' && this.kind !== 'typealias'; }
}

/** One `extension X where … { }` — members and conformances that apply only when `where` holds. */
export class Extension {
  constructor(target, syntax, module) {
    this.target = target; this.syntax = syntax; this.module = module;
    this.members = new Map();
    this.generics = [];     // the target's parameters, as this extension sees them
    this.requirements = []; // resolved where clause
    this.protocolRefs = syntax?.inherits || [];
    this._protocols = undefined;
  }
}

/** Swift's full name: `append(_:)`, `init(repeating:count:)`. */
export function fullName(decl) {
  if (!decl.params) return decl.name;
  const base = decl.kind === 'init' ? 'init' : decl.kind === 'subscript' ? 'subscript' : decl.name;
  return `${base}(${decl.params.map((p) => `${p.label ?? '_'}:`).join('')})`;
}
