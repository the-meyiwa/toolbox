// Swift's types as the checker and the runner share them, printed the way
// swiftc prints them in diagnostics.
//
//   nominal   Int, [T] (Array<T>), T? (Optional<T>), a user struct — decl + args
//   tuple     (Int, label: String); the empty tuple is Void
//   func      (Int, inout String) throws -> Bool
//   param     a generic parameter (T) — decl is the GenericParam
//   assoc     a dependent member: T.Element, Self.Item
//   exist     an existential: any P, Any, AnyObject
//   meta      T.Type (a type used as a value)
//   self      `Self` inside a protocol or class
//   var       an inference variable (solver-owned)
//   error     poison — suppresses follow-on diagnostics

export const ERROR = Object.freeze({ k: 'error' });
export const VOID = Object.freeze({ k: 'tuple', elems: Object.freeze([]) });
export const VOID_NAMED = Object.freeze({ k: 'tuple', elems: Object.freeze([]), sugar: 'Void' });  // `Void` as written: swiftc prints it so

export const nominal = (decl, args = []) => ({ k: 'nominal', decl, args });
export const tuple = (elems) => (elems.length === 0 ? VOID : { k: 'tuple', elems });
// `thrown` is the error type of a typed `throws(E)`; plain `throws` leaves it null.
export const fn = (params, result, { throws = false, async = false, thrown = null } = {}) => ({ k: 'func', params, result, throws: throws || !!thrown, async, thrown });
export const param = (decl) => ({ k: 'param', decl });
export const assoc = (base, name, protocol = null) => ({ k: 'assoc', base, name, protocol });
export const exist = (protocols, anyObject = false) => ({ k: 'exist', protocols, anyObject });
export const meta = (inst) => ({ k: 'meta', inst });
export const selfType = (decl) => ({ k: 'self', decl });

let varIds = 0;
/** An inference variable. `literal` records which literal made it, for defaulting. */
export const typeVar = (info = {}) => ({ k: 'var', id: ++varIds, ref: null, ...info });

export const isError = (t) => t === ERROR || t?.k === 'error';
export const isVoid = (t) => t?.k === 'tuple' && t.elems.length === 0;

/** Follows solved inference variables to the type they stand for. */
export function resolve(t) {
  while (t && t.k === 'var' && t.ref) t = t.ref;
  return t;
}

/** Fully substitutes solved variables everywhere inside a type. */
export function zonk(t) {
  t = resolve(t);
  if (!t) return t;
  switch (t.k) {
    case 'nominal': return t.args.length ? { ...t, args: t.args.map(zonk) } : t;
    case 'tuple': return t.elems.length ? { k: 'tuple', elems: t.elems.map((e) => ({ label: e.label, type: zonk(e.type) })) } : t;
    case 'func': return { ...t, params: t.params.map((p) => ({ ...p, type: zonk(p.type) })), result: zonk(t.result), thrown: t.thrown && zonk(t.thrown) };
    case 'assoc': return { ...t, base: zonk(t.base) };
    case 'meta': return meta(zonk(t.inst));
    default: return t;
  }
}

export function hasVars(t) {
  t = resolve(t);
  if (!t) return false;
  switch (t.k) {
    case 'var': return true;
    case 'nominal': return t.args.some(hasVars);
    case 'tuple': return t.elems.some((e) => hasVars(e.type));
    case 'func': return t.params.some((p) => hasVars(p.type)) || hasVars(t.result) || hasVars(t.thrown);
    case 'assoc': return hasVars(t.base);
    case 'meta': return hasVars(t.inst);
    default: return false;
  }
}

/** Replaces generic parameters (by decl) using `map` (Map<GenericParamDecl, Type>). */
export function subst(t, map, selfReplacement = null) {
  if (!t || (!map.size && !selfReplacement)) return t;
  t = resolve(t);
  switch (t.k) {
    case 'param': return map.has(t.decl) ? map.get(t.decl) : t;
    case 'self': return selfReplacement ?? t;
    case 'nominal': return t.args.length ? { ...t, args: t.args.map((a) => subst(a, map, selfReplacement)) } : t;
    case 'tuple': return t.elems.length ? { k: 'tuple', elems: t.elems.map((e) => ({ label: e.label, type: subst(e.type, map, selfReplacement) })) } : t;
    case 'func': return { ...t, params: t.params.map((p) => ({ ...p, type: subst(p.type, map, selfReplacement) })), result: subst(t.result, map, selfReplacement),
      thrown: t.thrown && subst(t.thrown, map, selfReplacement) };
    case 'assoc': return { ...t, base: subst(t.base, map, selfReplacement) };
    case 'meta': return meta(subst(t.inst, map, selfReplacement));
    default: return t;
  }
}

/** Structural identity after resolving variables. Labels matter for tuples. */
export function same(a, b) {
  a = resolve(a); b = resolve(b);
  if (a === b) return true;
  if (!a || !b || a.k !== b.k) return false;
  switch (a.k) {
    case 'nominal': return a.decl === b.decl && a.args.length === b.args.length && a.args.every((x, i) => same(x, b.args[i]));
    case 'tuple': return a.elems.length === b.elems.length
      && a.elems.every((e, i) => (e.label || null) === (b.elems[i].label || null) && same(e.type, b.elems[i].type));
    case 'func': return a.params.length === b.params.length && !!a.throws === !!b.throws
      && a.params.every((p, i) => !!p.inout === !!b.params[i].inout && same(p.type, b.params[i].type)) && same(a.result, b.result);
    case 'param': return a.decl === b.decl;
    case 'assoc': return a.name === b.name && same(a.base, b.base);
    case 'exist': return a.anyObject === b.anyObject && a.protocols.length === b.protocols.length
      && a.protocols.every((p) => b.protocols.includes(p));
    case 'meta': return same(a.inst, b.inst);
    case 'self': return a.decl === b.decl;
    case 'var': return a.id === b.id;
    default: return false;
  }
}

// ── printing, as swiftc prints types in diagnostics ─────────────────────────

/** `std` gives the stdlib decls the sugar applies to: {Array, Dictionary, Optional}. */
export function typeName(t, std = currentStd) {
  t = resolve(t);
  if (!t) return '_';
  switch (t.k) {
    case 'error': return '<<error type>>';
    case 'var': return t.literal && t.fallback ? typeName(t.fallback, std) : '_';
    case 'param': return t.decl.name;
    case 'self': return 'Self';
    case 'assoc': return `${typeName(t.base, std)}.${t.name}`;
    case 'meta': {
      const inner = typeName(t.inst, std);
      return t.inst.k === 'exist' && t.inst.protocols.length === 1 ? `(${inner}).Type` : `${inner}.Type`;
    }
    case 'exist': {
      if (t.anyObject && !t.protocols.length) return 'AnyObject';
      if (!t.protocols.length) return 'Any';
      const names = t.protocols.map((p) => p.name).join(' & ');
      return `any ${names}`;
    }
    case 'tuple': {
      if (!t.elems.length) return t.sugar || '()';
      return `(${t.elems.map((e) => (e.label ? `${e.label}: ` : '') + typeName(e.type, std)).join(', ')})`;
    }
    case 'func': {
      const ps = t.params.map((p) => (p.inout ? 'inout ' : '') + typeName(p.type, std) + (p.variadic ? '...' : '')).join(', ');
      return `(${ps})${t.async ? ' async' : ''}${effectName(t, std)} -> ${typeName(t.result, std)}`;
    }
    case 'nominal': {
      const d = t.decl;
      if (std) {
        if (d === std.Optional && t.args.length === 1) {
          const inner = typeName(t.args[0], std);
          return needsParens(resolve(t.args[0])) ? `(${inner})?` : `${inner}?`;
        }
        if (d === std.Array && t.args.length === 1) return `[${typeName(t.args[0], std)}]`;
        if (d === std.Dictionary && t.args.length === 2) return `[${typeName(t.args[0], std)}: ${typeName(t.args[1], std)}]`;
      }
      // Nested types print their parent in full, unsugared: Dictionary<String, Int>.Values.
      const pc = d.parentGenerics ? d.parentGenerics.length : 0;
      const prefix = d.parent && !d.parent.isProtocol ? `${typeName(nominal(d.parent, t.args.slice(0, pc)), null)}.` : '';
      const own = t.args.slice(pc);
      const base = prefix + d.name;
      return own.length ? `${base}<${own.map((a) => typeName(a, std)).join(', ')}>` : base;
    }
    default: return '?';
  }
}

/** ` throws`, ` throws(E)`, or nothing when a typed throw is `Never`. */
function effectName(t, std) {
  if (!t.thrown) return t.throws ? ' throws' : '';
  const e = resolve(t.thrown);
  if (e.k === 'var') return e.generic ? ` throws(${e.generic.name})` : ' throws';
  if (std && e.k === 'nominal' && e.decl === std.Never) return '';
  if (std && e.k === 'exist' && e.protocols.length === 1 && e.protocols[0] === std.Error) return ' throws';
  return ` throws(${typeName(e, std)})`;
}

const needsParens = (t) => t && (t.k === 'func' || (t.k === 'exist' && t.protocols.length > 0));

let currentStd = null;
/** Registers the stdlib decls so printing can apply [T], [K: V] and T? sugar. */
export function setStd(std) { currentStd = std; }
