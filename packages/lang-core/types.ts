export type PrimName = 'Int' | 'Float' | 'Text' | 'Bool' | 'Bytes' | 'Void';

export interface FnType {
  kind: 'fn';
  params: Type[];
  minParams?: number;
  ret: Type;
  isAsync: boolean;
  isWorker?: boolean;
  typeParams?: Array<{ name: string; bound?: string }>;
  requiredPermission?: string;
  modulePath?: string;
  memberName?: string;
}

export interface RecordType {
  kind: 'record';
  moduleId: string;
  name: string;
  fields: Record<string, Type>;
  requiredFields: string[];
}

export interface ChoiceVariantInfo {
  name: string;
  fields: Array<{ name: string; type: Type }>;
}

export interface ChoiceType {
  kind: 'choice';
  moduleId: string;
  name: string;
  variants: Record<string, ChoiceVariantInfo>;
}

export interface TraitType {
  kind: 'trait';
  moduleId: string;
  name: string;
  methods: Record<string, FnType>;
}

export interface ModuleExportEntry {
  kind: 'fn' | 'record' | 'choice' | 'trait' | 'value';
  isPublic: boolean;
  type: Type;
  requiredPermission?: string;
  modulePath?: string;
  memberName?: string;
}

export interface ModuleNamespaceType {
  kind: 'module';
  moduleId: string;
  path: string;
  exports: Record<string, ModuleExportEntry>;
}

export interface OpaqueType {
  kind: 'opaque';
  name: string;
  typeArgs?: Type[];
  methods?: Record<string, FnType>;
}

export type Type =
  | { kind: 'prim'; name: PrimName }
  | { kind: 'list'; elem: Type; mutable: boolean }
  | { kind: 'map'; key: Type; val: Type; mutable: boolean }
  | { kind: 'set'; elem: Type; mutable: boolean }
  | { kind: 'option'; inner: Type }
  | { kind: 'result'; ok: Type; err: Type }
  | { kind: 'task'; inner: Type }
  | { kind: 'typeParam'; name: string; bound?: string }
  | OpaqueType
  | { kind: 'anyValue' } // Used strictly for JSON/storage dynamic payloads
  | { kind: 'error' } // Poison type emitted ONLY after reporting a diagnostic
  | RecordType
  | ChoiceType
  | TraitType
  | FnType
  | ModuleNamespaceType;

export const T_INT: Type = { kind: 'prim', name: 'Int' };
export const T_FLOAT: Type = { kind: 'prim', name: 'Float' };
export const T_TEXT: Type = { kind: 'prim', name: 'Text' };
export const T_BOOL: Type = { kind: 'prim', name: 'Bool' };
export const T_BYTES: Type = { kind: 'prim', name: 'Bytes' };
export const T_VOID: Type = { kind: 'prim', name: 'Void' };
export const T_ERROR: Type = { kind: 'error' };
export const T_ANY_VALUE: Type = { kind: 'anyValue' };

export const T_LOOM_ERROR: RecordType = {
  kind: 'record',
  moduleId: 'prelude',
  name: 'Error',
  fields: {
    code: T_TEXT,
    message: T_TEXT,
    detail: { kind: 'option', inner: T_TEXT },
  },
  requiredFields: ['code', 'message'],
};

export function tList(elem: Type, mutable = false): Type {
  return { kind: 'list', elem, mutable };
}
export function tMap(key: Type, val: Type, mutable = false): Type {
  return { kind: 'map', key, val, mutable };
}
export function tSet(elem: Type, mutable = false): Type {
  return { kind: 'set', elem, mutable };
}
export function tOption(inner: Type): Type {
  return { kind: 'option', inner };
}
export function tResult(ok: Type, err: Type = T_LOOM_ERROR): Type {
  return { kind: 'result', ok, err };
}
export function tTask(inner: Type): Type {
  return { kind: 'task', inner };
}

export function formatType(t: Type): string {
  switch (t.kind) {
    case 'prim':
      return t.name;
    case 'list':
      return `${t.mutable ? 'MutList' : 'List'}<${formatType(t.elem)}>`;
    case 'map':
      return `${t.mutable ? 'MutMap' : 'Map'}<${formatType(t.key)}, ${formatType(t.val)}>`;
    case 'set':
      return `${t.mutable ? 'MutSet' : 'Set'}<${formatType(t.elem)}>`;
    case 'option':
      return `${formatType(t.inner)}?`;
    case 'result':
      return `Result<${formatType(t.ok)}, ${formatType(t.err)}>`;
    case 'task':
      return `Task<${formatType(t.inner)}>`;
    case 'record':
    case 'choice':
    case 'trait':
      return t.name;
    case 'opaque':
      return t.typeArgs && t.typeArgs.length > 0
        ? `${t.name}<${t.typeArgs.map(formatType).join(', ')}>`
        : t.name;
    case 'typeParam':
      return t.name;
    case 'fn':
      return `${t.isAsync ? 'async ' : ''}fn(${t.params.map(formatType).join(', ')}) -> ${formatType(t.ret)}`;
    case 'module':
      return `module(${t.path})`;
    case 'anyValue':
      return 'AnyValue';
    case 'error':
      return '<error>';
  }
}

export function isAssignable(expected: Type, actual: Type): boolean {
  if (expected.kind === 'error' || actual.kind === 'error') return true;
  if (expected.kind === 'anyValue' || actual.kind === 'anyValue') return true;
  if (expected.kind === 'typeParam' || actual.kind === 'typeParam') return true;

  if (expected.kind === 'prim' && actual.kind === 'prim') {
    // STRICT: No implicit Int -> Float conversion (ADR-003)
    return expected.name === actual.name;
  }

  if (expected.kind === 'list' && actual.kind === 'list') {
    // Mutable list can be passed as read-only List, NEVER read-only as MutList (ADR-005)
    if (expected.mutable && !actual.mutable) return false;
    return isAssignable(expected.elem, actual.elem);
  }

  if (expected.kind === 'map' && actual.kind === 'map') {
    if (expected.mutable && !actual.mutable) return false;
    return isAssignable(expected.key, actual.key) && isAssignable(expected.val, actual.val);
  }

  if (expected.kind === 'set' && actual.kind === 'set') {
    if (expected.mutable && !actual.mutable) return false;
    return isAssignable(expected.elem, actual.elem);
  }

  if (expected.kind === 'option' && actual.kind === 'option') {
    return isAssignable(expected.inner, actual.inner);
  }

  // Ergonomic: T is assignable to T? (Option<T>)
  if (expected.kind === 'option') {
    return isAssignable(expected.inner, actual);
  }

  if (expected.kind === 'result' && actual.kind === 'result') {
    return isAssignable(expected.ok, actual.ok) && isAssignable(expected.err, actual.err);
  }

  if (expected.kind === 'task' && actual.kind === 'task') {
    return isAssignable(expected.inner, actual.inner);
  }

  if (expected.kind === 'record' && actual.kind === 'record') {
    return expected.moduleId === actual.moduleId && expected.name === actual.name;
  }

  if (expected.kind === 'choice' && actual.kind === 'choice') {
    return expected.moduleId === actual.moduleId && expected.name === actual.name;
  }

  if (expected.kind === 'opaque' && actual.kind === 'opaque') {
    if (expected.name !== actual.name) return false;
    if (expected.typeArgs && actual.typeArgs && expected.typeArgs.length === actual.typeArgs.length) {
      return expected.typeArgs.every((ea, i) => isAssignable(ea, actual.typeArgs![i]!));
    }
    return true;
  }

  if (expected.kind === 'fn' && actual.kind === 'fn') {
    // Allow async () -> Void handlers where sync () -> Void fire-and-forget callbacks are expected (e.g. UI events)
    const allowAsyncVoidEvent =
      !expected.isAsync &&
      actual.isAsync &&
      expected.ret.kind === 'prim' &&
      expected.ret.name === 'Void' &&
      actual.ret.kind === 'prim' &&
      actual.ret.name === 'Void';
    if (expected.isAsync !== actual.isAsync && !allowAsyncVoidEvent) return false;
    if (expected.params.length !== actual.params.length) return false;
    return (
      expected.params.every((p, i) => isAssignable(p, actual.params[i]!)) &&
      isAssignable(expected.ret, actual.ret)
    );
  }

  return false;
}

/**
 * Verifies whether a value of `type` can safely cross the Toolbox `AppWorkerRunner`
 * JSON-structured message boundary (no closures, DOM/UI handles, modules, or traits).
 */
export function isSerializable(t: Type): boolean {
  switch (t.kind) {
    case 'prim':
    case 'anyValue':
    case 'error':
      return true;
    case 'list':
    case 'set':
      return isSerializable(t.elem);
    case 'map':
      return isSerializable(t.key) && isSerializable(t.val);
    case 'option':
      return isSerializable(t.inner);
    case 'result':
      return isSerializable(t.ok) && isSerializable(t.err);
    case 'record':
      return Object.values(t.fields).every(isSerializable);
    case 'choice':
      return Object.values(t.variants).every((v) => v.fields.every((f) => isSerializable(f.type)));
    case 'fn':
    case 'module':
    case 'trait':
    case 'opaque':
    case 'task':
    case 'typeParam':
      return false;
  }
}

export interface ModuleSignature {
  path: string; // e.g. "std/text", "toolbox/storage"
  exports: Record<string, ModuleExportEntry>;
}
