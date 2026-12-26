import type {
  HirExpr,
  HirFn,
  HirProgram,
  HirStmt,
  HirTraitImpl,
  HirWorkerFn,
} from '../lang-core/hir';
import type { SourceSpan } from '../lang-core/diagnostics';
import { STD_RUNTIME_IMPLEMENTATIONS } from '../lang-stdlib/runtime';
import { MultiFileSourceMapBuilder, type SourceMapV3 } from './sourcemap';

export interface EmitOptions {
  /** Output mode: 'iife' auto-invokes main() for browser/Toolbox; 'module-factory' returns exports for tests */
  mode?: 'iife' | 'factory';
  /** Additional external runtime implementations (e.g. `toolbox/*` shims from `lang-target-toolbox`) */
  externalRuntime?: Record<string, string>;
  /** Whether to emit `window.Toolbox?.lifecycle?.ready?.()` on boot (true for Toolbox target) */
  callToolboxReady?: boolean;
  /** Generated filename recorded in Source Map v3 */
  generatedFile?: string;
}

export interface EmitResult {
  js: string;
  sourceMap: SourceMapV3;
  workerJs?: string;
}

/**
 * JS globals and reserved keywords that MUST NEVER be shadowed by user identifiers
 * in emitted code so runtime helpers and browser/Toolbox host bindings stay intact.
 */
const RESERVED_JS_GLOBALS = new Set([
  'window',
  'document',
  'globalThis',
  'self',
  'Object',
  'Array',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'Error',
  'TypeError',
  'RangeError',
  'Promise',
  'Math',
  'JSON',
  'Number',
  'String',
  'Boolean',
  'Symbol',
  'BigInt',
  'Function',
  'Reflect',
  'Proxy',
  'Date',
  'RegExp',
  'console',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'fetch',
  'eval',
  'arguments',
  'undefined',
  'NaN',
  'Infinity',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'await',
  'async',
]);

function mangleLocal(name: string): string {
  // Internal HIR temp identifiers (`__try_1`, `__if_2`, `__match_3`) pass through untouched
  if (/^__(?:try|if|match)_\d+$/.test(name)) return name;
  if (
    RESERVED_JS_GLOBALS.has(name) ||
    name.startsWith('__rt_') ||
    name.startsWith('__fn_') ||
    name.startsWith('__tr_') ||
    name.startsWith('__ext_') ||
    name.startsWith('__u_') ||
    name.startsWith('__try_') ||
    name.startsWith('__if_') ||
    name.startsWith('__match_')
  ) {
    return `__u_${name}`;
  }
  return name;
}

function sanitizeIdent(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

function buildCoreRuntimeHelpers(includeWorkerClient: boolean): string[] {
  const lines = [
    'const __rt_ok = (v) => Object.freeze({ __tag: "Ok", value: v });',
    'const __rt_err = (e) => Object.freeze({ __tag: "Err", value: e });',
    'const __rt_err_text = (msg) => Object.freeze({ __tag: "Err", value: Object.freeze({ code: "error", message: String(msg), detail: __rt_none }) });',
    'const __rt_some = (v) => Object.freeze({ __tag: "Some", value: v });',
    'const __rt_none = Object.freeze({ __tag: "None" });',
    'const __rt_isafe = (n) => { if (!Number.isSafeInteger(n)) throw new RangeError("Loom integer overflow: " + n); return n; };',
    'const __rt_idiv = (a, b) => { if (b === 0) throw new RangeError("Loom integer division by zero"); return __rt_isafe(Math.trunc(a / b)); };',
    'const __rt_imod = (a, b) => { if (b === 0) throw new RangeError("Loom integer modulo by zero"); return __rt_isafe(a % b); };',
    'const __rt_fmt = (v) => {',
    '  if (v === null || v === undefined) return "";',
    '  if (typeof v === "object" && v.__tag === "Some") return __rt_fmt(v.value);',
    '  if (typeof v === "object" && v.__tag === "None") return "None";',
    '  if (typeof v === "object" && v.__tag === "Ok") return "Ok(" + __rt_fmt(v.value) + ")";',
    '  if (typeof v === "object" && v.__tag === "Err") return "Err(" + (v.value && v.value.message ? v.value.message : __rt_fmt(v.value)) + ")";',
    '  return String(v);',
    '};',
    'const __rt_list = (arr, mutable) => (mutable ? Array.from(arr) : Object.freeze(Array.from(arr)));',
    'const __rt_map_wrap = (m, mutable) => ({ __loom_map: true, __mutable: Boolean(mutable), __data: m });',
    'const __rt_map_from = (entries, mutable) => { const m = new globalThis.Map(); for (const [k, v] of entries) m.set(k, v); return __rt_map_wrap(m, mutable); };',
    'const __rt_set_wrap = (s, mutable) => ({ __loom_set: true, __mutable: Boolean(mutable), __data: s });',
    'const __rt_parse_int = (s) => { const t = String(s).trim(); if (!/^[+-]?\\d+$/.test(t)) return __rt_err({ code: "int.parse", message: "Invalid integer: " + s, detail: __rt_none }); const n = Number(t); if (!Number.isSafeInteger(n)) return __rt_err({ code: "int.overflow", message: "Integer out of safe bounds: " + s, detail: __rt_none }); return __rt_ok(n); };',
    'const __rt_parse_float = (s) => { const t = String(s).trim(); if (t.length === 0) return __rt_err({ code: "float.parse", message: "Empty float string", detail: __rt_none }); const n = Number(t); if (!Number.isFinite(n)) return __rt_err({ code: "float.parse", message: "Invalid float: " + s, detail: __rt_none }); return __rt_ok(n); };',
    'const __rt_checked_div = (a, b) => (b === 0 ? __rt_none : __rt_some(Math.trunc(a / b)));',
    'const __rt_to_json = (v) => {',
    '  if (v && v.__loom_map) { const o = {}; for (const [k, val] of v.__data.entries()) o[String(k)] = __rt_to_json(val); return o; }',
    '  if (v && v.__loom_set) return Array.from(v.__data).map(__rt_to_json);',
    '  if (Array.isArray(v)) return v.map(__rt_to_json);',
    '  if (v && typeof v === "object") { const o = {}; for (const [k, val] of Object.entries(v)) o[k] = __rt_to_json(val); return o; }',
    '  return v;',
    '};',
    'const __rt_json_path = (val, path) => {',
    '  let cur = val;',
    '  for (const seg of String(path).split(".")) {',
    '    if (cur === null || cur === undefined) return undefined;',
    '    cur = cur.__loom_map ? cur.__data.get(seg) : cur[seg];',
    '  }',
    '  return cur;',
    '};',
    'const __rt_path_norm = (raw) => {',
    '  const isAbs = raw.startsWith("/");',
    '  const out = [];',
    '  for (const p of raw.replace(/\\\\/g, "/").split("/")) {',
    '    if (!p || p === ".") continue;',
    '    if (p === "..") { if (out.length > 0 && out[out.length - 1] !== "..") out.pop(); else if (!isAbs) out.push(".."); }',
    '    else out.push(p);',
    '  }',
    '  return (isAbs ? "/" : "") + out.join("/") || (isAbs ? "/" : ".");',
    '};',
    'const __rt_print = (...args) => { if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.print === "function") __loom_host.print(...args); else console.log(...args); };',
  ];

  if (includeWorkerClient) {
    lines.push(
      'const __rt_worker_call = async (workerId, args) => {',
      '  try {',
      '    const payload = { __fn: workerId, args };',
      '    let result;',
      '    if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.runWorker === "function") {',
      '      result = await __loom_host.runWorker(payload);',
      '    } else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.worker && typeof window.Toolbox.worker.run === "function") {',
      '      result = await window.Toolbox.worker.run(payload);',
      '    } else {',
      '      return __rt_err({ code: "worker.unavailable", message: "Toolbox worker runtime is not available.", detail: __rt_none });',
      '    }',
      '    return __rt_ok(result);',
      '  } catch (e) {',
      '    return __rt_err({ code: "worker.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });',
      '  }',
      '};',
    );
  }
  return lines;
}

class CodeWriter {
  private readonly lines: string[] = [];
  private indent = 0;

  constructor(private readonly sm?: MultiFileSourceMapBuilder) {}

  pushIndent(): void {
    this.indent++;
  }

  popIndent(): void {
    this.indent = Math.max(0, this.indent - 1);
  }

  emitLine(text: string, span?: SourceSpan): void {
    const pad = '  '.repeat(this.indent);
    const lineIdx = this.lines.length;
    if (span && this.sm) {
      this.sm.addMapping(lineIdx, pad.length, span.file, span.line - 1, span.col - 1);
    }
    this.lines.push(text.length > 0 ? `${pad}${text}` : '');
  }

  toString(): string {
    return this.lines.join('\n');
  }

  lineCount(): number {
    return this.lines.length;
  }
}

export function emitJavaScript(hir: HirProgram, options: EmitOptions = {}): EmitResult {
  const {
    mode = 'iife',
    externalRuntime = {},
    callToolboxReady = false,
    generatedFile = 'app.js',
  } = options;

  const sm = new MultiFileSourceMapBuilder(generatedFile);
  for (const modId of hir.orderedModuleIds) {
    const mod = hir.modules.get(modId);
    if (mod) sm.addSource(mod.id, mod.source);
  }

  // Deterministic module indices and mangled external symbol names
  const moduleIdxMap = new Map<string, number>();
  hir.orderedModuleIds.forEach((id, idx) => moduleIdxMap.set(id, idx));

  const fnSymbolName = (moduleId: string, name: string): string => {
    const mIdx = moduleIdxMap.get(moduleId) ?? 0;
    return `__fn_${mIdx}_${sanitizeIdent(name)}`;
  };

  const extSymbolName = (modulePath: string, member: string): string =>
    `__ext_${sanitizeIdent(modulePath)}_${sanitizeIdent(member)}`;

  const traitSymbolName = (targetType: string, method: string): string =>
    `__tr_${sanitizeIdent(targetType)}_${sanitizeIdent(method)}`;

  const allExternalImpls: Record<string, string> = {
    ...STD_RUNTIME_IMPLEMENTATIONS,
    ...externalRuntime,
  };

  let matchCounter = 0;

  const emitExpr = (expr: HirExpr): string => {
    switch (expr.kind) {
      case 'HirIntLit':
      case 'HirFloatLit':
        return String(expr.value);
      case 'HirBoolLit':
        return expr.value ? 'true' : 'false';
      case 'HirTextLit':
        return JSON.stringify(expr.value);
      case 'HirUnitLit':
        return 'undefined';
      case 'HirTemplate': {
        if (expr.parts.length === 0) return '""';
        const chunks = expr.parts.map((p) =>
          p.kind === 'text' ? JSON.stringify(p.value) : `__rt_fmt(${emitExpr(p.expr)})`,
        );
        return `(${chunks.join(' + ')})`;
      }
      case 'HirVar': {
        if (expr.name === 'print') return '__rt_print';
        return mangleLocal(expr.name);
      }
      case 'HirFnRef':
        return fnSymbolName(expr.moduleId, expr.name);
      case 'HirExternalRef':
        return extSymbolName(expr.modulePath, expr.member);
      case 'HirVariantCtor': {
        const fields = [`__tag: ${JSON.stringify(expr.variant)}`];
        expr.fieldNames.forEach((fName, idx) => {
          const arg = expr.args[idx];
          fields.push(`${JSON.stringify(fName)}: ${arg ? emitExpr(arg) : 'undefined'}`);
        });
        return `Object.freeze({ ${fields.join(', ')} })`;
      }
      case 'HirList': {
        const els = expr.elements.map(emitExpr).join(', ');
        return `__rt_list([${els}], ${expr.mutable ? 'true' : 'false'})`;
      }
      case 'HirMap': {
        const entries = expr.entries
          .map((e) => `[${emitExpr(e.key)}, ${emitExpr(e.value)}]`)
          .join(', ');
        return `__rt_map_from([${entries}], ${expr.mutable ? 'true' : 'false'})`;
      }
      case 'HirRecordInit': {
        const props = expr.fields.map((f) => `${JSON.stringify(f.name)}: ${emitExpr(f.value)}`);
        return `Object.freeze({ ${props.join(', ')} })`;
      }
      case 'HirRecordWith': {
        const updates = expr.updates.map((u) => `${JSON.stringify(u.name)}: ${emitExpr(u.value)}`);
        return `Object.freeze({ ...${emitExpr(expr.base)}, ${updates.join(', ')} })`;
      }
      case 'HirUnary': {
        const inner = emitExpr(expr.operand);
        if (expr.op === '!') return `(!${inner})`;
        if (expr.numericKind === 'Int') return `__rt_isafe(-${inner})`;
        return `(-${inner})`;
      }
      case 'HirBinary': {
        const l = emitExpr(expr.left);
        const r = emitExpr(expr.right);
        if (expr.op === '??') {
          return `((($opt) => ($opt && $opt.__tag === "Some" ? $opt.value : (${r})))(${l}))`;
        }
        if (expr.op === '==') return `(${l} === ${r})`;
        if (expr.op === '!=') return `(${l} !== ${r})`;
        if (expr.numericKind === 'Int') {
          if (expr.op === '/') return `__rt_idiv(${l}, ${r})`;
          if (expr.op === '%') return `__rt_imod(${l}, ${r})`;
          if (expr.op === '+' || expr.op === '-' || expr.op === '*') {
            return `__rt_isafe(${l} ${expr.op} ${r})`;
          }
        }
        return `(${l} ${expr.op} ${r})`;
      }
      case 'HirMember':
        return `${emitExpr(expr.object)}.${expr.property}`;
      case 'HirIndex': {
        const obj = emitExpr(expr.object);
        const idx = emitExpr(expr.index);
        if (expr.receiverKind === 'map') {
          return `((($m, $k) => ($m.__data.has($k) ? __rt_some($m.__data.get($k)) : __rt_none))(${obj}, ${idx}))`;
        }
        return `${obj}[${idx}]`;
      }
      case 'HirCall':
        return `${emitExpr(expr.callee)}(${expr.args.map(emitExpr).join(', ')})`;
      case 'HirPreludeCall': {
        const args = expr.args.map(emitExpr);
        const key = `${expr.namespace}.${expr.method}`;
        switch (key) {
          case 'Map.new':
            return '__rt_map_from([], false)';
          case 'MutMap.new':
            return '__rt_map_from([], true)';
          case 'MutList.new':
            return '__rt_list([], true)';
          case 'MutList.from':
            return `__rt_list(${args[0] ?? '[]'}, true)`;
          case 'MutSet.new':
            return '__rt_set_wrap(new globalThis.Set(), true)';
          case 'Float.from_int':
            return `Number(${args[0] ?? '0'})`;
          case 'Float.parse':
            return `__rt_parse_float(${args[0] ?? '""'})`;
          case 'Int.truncate':
            return `__rt_isafe(Math.trunc(${args[0] ?? '0'}))`;
          case 'Int.round':
            return `__rt_isafe(Math.round(${args[0] ?? '0'}))`;
          case 'Int.floor':
            return `__rt_isafe(Math.floor(${args[0] ?? '0'}))`;
          case 'Int.ceil':
            return `__rt_isafe(Math.ceil(${args[0] ?? '0'}))`;
          case 'Int.parse':
            return `__rt_parse_int(${args[0] ?? '""'})`;
          case 'Int.checked_div':
            return `__rt_checked_div(${args[0] ?? '0'}, ${args[1] ?? '1'})`;
          case 'Error.new':
            return `Object.freeze({ code: String(${args[0] ?? '""'}), message: String(${args[1] ?? '""'}), detail: __rt_none })`;
          default:
            return 'undefined';
        }
      }
      case 'HirCollectionCall': {
        const recv = emitExpr(expr.receiver);
        const args = expr.args.map(emitExpr);
        if (expr.collectionKind === 'text') {
          if (expr.method === 'len') return `String(${recv}).length`;
        }
        if (expr.collectionKind === 'list') {
          switch (expr.method) {
            case 'len':
              return `${recv}.length`;
            case 'get':
              return `((($a, $i) => ($i >= 0 && $i < $a.length ? __rt_some($a[$i]) : __rt_none))(${recv}, ${args[0]}))`;
            case 'contains':
              return `${recv}.includes(${args[0]})`;
            case 'to_mutable':
              return `__rt_list(${recv}, true)`;
            case 'to_readonly':
              return `__rt_list(${recv}, false)`;
            case 'push':
              return `${recv}.push(${args[0]})`;
            case 'pop':
              return `((($a) => ($a.length > 0 ? __rt_some($a.pop()) : __rt_none))(${recv}))`;
            case 'clear':
              return `(${recv}.length = 0, undefined)`;
            case 'set':
              return `(${recv}[${args[0]}] = ${args[1]}, undefined)`;
          }
        }
        if (expr.collectionKind === 'map') {
          switch (expr.method) {
            case 'len':
              return `${recv}.__data.size`;
            case 'get':
              return `((($m, $k) => ($m.__data.has($k) ? __rt_some($m.__data.get($k)) : __rt_none))(${recv}, ${args[0]}))`;
            case 'has':
              return `${recv}.__data.has(${args[0]})`;
            case 'keys':
              return `__rt_list(Array.from(${recv}.__data.keys()), false)`;
            case 'to_mutable':
              return `__rt_map_wrap(new globalThis.Map(${recv}.__data), true)`;
            case 'set':
              return `(${recv}.__data.set(${args[0]}, ${args[1]}), undefined)`;
            case 'remove':
              return `${recv}.__data.delete(${args[0]})`;
            case 'clear':
              return `(${recv}.__data.clear(), undefined)`;
          }
        }
        if (expr.collectionKind === 'set') {
          switch (expr.method) {
            case 'len':
              return `${recv}.__data.size`;
            case 'has':
              return `${recv}.__data.has(${args[0]})`;
            case 'add':
              return `(${recv}.__data.add(${args[0]}), undefined)`;
            case 'remove':
              return `${recv}.__data.delete(${args[0]})`;
            case 'clear':
              return `(${recv}.__data.clear(), undefined)`;
          }
        }
        return 'undefined';
      }
      case 'HirTraitCall':
        return `${traitSymbolName(expr.targetType, expr.method)}(${[emitExpr(expr.receiver), ...expr.args.map(emitExpr)].join(', ')})`;
      case 'HirWorkerCall':
        return `__rt_worker_call(${JSON.stringify(expr.workerId)}, [${expr.args.map(emitExpr).join(', ')}])`;
      case 'HirAwait':
        return `(await ${emitExpr(expr.expr)})`;
      case 'HirOk':
        return `__rt_ok(${expr.value ? emitExpr(expr.value) : 'undefined'})`;
      case 'HirErr':
        return expr.promoteTextToError
          ? `__rt_err_text(${emitExpr(expr.value)})`
          : `__rt_err(${emitExpr(expr.value)})`;
      case 'HirSome':
        return `__rt_some(${emitExpr(expr.value)})`;
      case 'HirNone':
        return '__rt_none';
      case 'HirLambda': {
        const w = new CodeWriter();
        const params = expr.params.map(mangleLocal).join(', ');
        w.emitLine(`${expr.isAsync ? 'async ' : ''}(${params}) => {`);
        w.pushIndent();
        emitStmts(w, expr.body);
        w.popIndent();
        w.emitLine('}');
        return w.toString();
      }
    }
  };

  const emitStmts = (w: CodeWriter, stmts: HirStmt[]): void => {
    for (const stmt of stmts) {
      switch (stmt.kind) {
        case 'HirLet': {
          if (stmt.name === '_') {
            if (stmt.init) {
              w.emitLine(`void (${emitExpr(stmt.init)});`, stmt.span);
            }
            break;
          }
          const decl = stmt.mutable ? 'let' : 'const';
          const name = mangleLocal(stmt.name);
          if (stmt.init) {
            w.emitLine(`${decl} ${name} = ${emitExpr(stmt.init)};`, stmt.span);
          } else {
            w.emitLine(`let ${name};`, stmt.span);
          }
          break;
        }
        case 'HirAssign':
          w.emitLine(`${emitExpr(stmt.target)} = ${emitExpr(stmt.value)};`, stmt.span);
          break;
        case 'HirIf': {
          w.emitLine(`if (${emitExpr(stmt.condition)}) {`, stmt.span);
          w.pushIndent();
          emitStmts(w, stmt.thenBody);
          w.popIndent();
          if (stmt.elseBody && stmt.elseBody.length > 0) {
            w.emitLine('} else {');
            w.pushIndent();
            emitStmts(w, stmt.elseBody);
            w.popIndent();
          }
          w.emitLine('}');
          break;
        }
        case 'HirMatchStmt': {
          const subjVar = `$msubj_${++matchCounter}`;
          w.emitLine(`const ${subjVar} = ${emitExpr(stmt.subject)};`, stmt.span);
          stmt.arms.forEach((arm, idx) => {
            const prefix = idx === 0 ? 'if' : '} else if';
            const p = arm.pattern;
            if (p.kind === 'WildcardPattern') {
              w.emitLine(idx === 0 ? '{' : '} else {', arm.span);
              w.pushIndent();
              if (p.binding) {
                w.emitLine(`const ${mangleLocal(p.binding)} = ${subjVar};`);
              }
              emitStmts(w, arm.body);
              w.popIndent();
              return;
            }
            let cond = 'false';
            const bindings: string[] = [];
            if (p.kind === 'OkPattern') {
              cond = `${subjVar} && ${subjVar}.__tag === "Ok"`;
              if (p.binding !== '_') bindings.push(`const ${mangleLocal(p.binding)} = ${subjVar}.value;`);
            } else if (p.kind === 'ErrPattern') {
              cond = `${subjVar} && ${subjVar}.__tag === "Err"`;
              if (p.binding !== '_') bindings.push(`const ${mangleLocal(p.binding)} = ${subjVar}.value;`);
            } else if (p.kind === 'SomePattern') {
              cond = `${subjVar} && ${subjVar}.__tag === "Some"`;
              if (p.binding !== '_') bindings.push(`const ${mangleLocal(p.binding)} = ${subjVar}.value;`);
            } else if (p.kind === 'NonePattern') {
              cond = `${subjVar} && ${subjVar}.__tag === "None"`;
            } else if (p.kind === 'VariantPattern') {
              cond = `${subjVar} && ${subjVar}.__tag === ${JSON.stringify(p.variant)}`;
              p.bindings.forEach((bName, bIdx) => {
                if (bName === '_') return;
                const fieldName = arm.variantFieldNames?.[bIdx] ?? bName;
                bindings.push(`const ${mangleLocal(bName)} = ${subjVar}[${JSON.stringify(fieldName)}];`);
              });
            } else if (p.kind === 'LiteralPattern') {
              cond = `${subjVar} === ${JSON.stringify(p.value)}`;
            }
            w.emitLine(`${prefix} (${cond}) {`, arm.span);
            w.pushIndent();
            for (const b of bindings) w.emitLine(b);
            emitStmts(w, arm.body);
            w.popIndent();
          });
          if (stmt.arms.length > 0) w.emitLine('}');
          break;
        }
        case 'HirFor': {
          w.emitLine(
            `for (const ${mangleLocal(stmt.binding)} of ((($it) => ($it && $it.__loom_set ? $it.__data : $it))(${emitExpr(stmt.iterable)}))) {`,
            stmt.span,
          );
          w.pushIndent();
          emitStmts(w, stmt.body);
          w.popIndent();
          w.emitLine('}');
          break;
        }
        case 'HirWhile': {
          if (stmt.conditionPrelude.length > 0) {
            w.emitLine('while (true) {', stmt.span);
            w.pushIndent();
            emitStmts(w, stmt.conditionPrelude);
            w.emitLine(`if (!(${emitExpr(stmt.condition)})) break;`);
            emitStmts(w, stmt.body);
            w.popIndent();
            w.emitLine('}');
          } else {
            w.emitLine(`while (${emitExpr(stmt.condition)}) {`, stmt.span);
            w.pushIndent();
            emitStmts(w, stmt.body);
            w.popIndent();
            w.emitLine('}');
          }
          break;
        }
        case 'HirReturn': {
          w.emitLine(
            stmt.value ? `return ${emitExpr(stmt.value)};` : 'return;',
            stmt.span,
          );
          break;
        }
        case 'HirTryFinally': {
          w.emitLine('try {', stmt.span);
          w.pushIndent();
          emitStmts(w, stmt.body);
          w.popIndent();
          w.emitLine('} finally {');
          w.pushIndent();
          emitStmts(w, stmt.finallyBody);
          w.popIndent();
          w.emitLine('}');
          break;
        }
        case 'HirExprStmt':
          w.emitLine(`${emitExpr(stmt.expr)};`, stmt.span);
          break;
      }
    }
  };

  const emitFn = (w: CodeWriter, fn: HirFn): void => {
    const jsName = fnSymbolName(fn.moduleId, fn.name);
    const params = fn.params.map(mangleLocal).join(', ');
    w.emitLine(`${fn.isAsync ? 'async ' : ''}function ${jsName}(${params}) {`, fn.span);
    w.pushIndent();
    emitStmts(w, fn.body);
    w.popIndent();
    w.emitLine('}');
  };

  const emitTraitImpl = (w: CodeWriter, impl: HirTraitImpl): void => {
    const jsName = traitSymbolName(impl.targetType, impl.methodName);
    const params = impl.params.map(mangleLocal).join(', ');
    w.emitLine(`${impl.isAsync ? 'async ' : ''}function ${jsName}(${params}) {`, impl.span);
    w.pushIndent();
    emitStmts(w, impl.body);
    w.popIndent();
    w.emitLine('}');
  };

  // --- Emit main script ---
  const mainWriter = new CodeWriter(sm);
  mainWriter.emitLine('// Generated by Loom Phase 1 Compiler (ES2022)');

  if (mode === 'factory') {
    mainWriter.emitLine('(function __loom_factory(__loom_host) {');
  } else {
    mainWriter.emitLine('(async function __loom_bootstrap() {');
  }
  mainWriter.pushIndent();
  mainWriter.emitLine('"use strict";');

  // Core runtime helpers
  for (const line of buildCoreRuntimeHelpers(hir.workerFns.length > 0)) {
    mainWriter.emitLine(line);
  }

  // Tree-shaken std/* & toolbox/* runtime symbols (sorted deterministically)
  const allNeededExternal = [
    ...new Set([...hir.reachableStdSymbols, ...hir.reachableToolboxSymbols]),
  ].sort((a, b) => a.localeCompare(b));

  for (const key of allNeededExternal) {
    const dotIdx = key.lastIndexOf('.');
    const modPath = key.slice(0, dotIdx);
    const member = key.slice(dotIdx + 1);
    const sym = extSymbolName(modPath, member);
    const impl = allExternalImpls[key];
    if (impl) {
      mainWriter.emitLine(`const ${sym} = ${impl};`);
    } else {
      mainWriter.emitLine(
        `const ${sym} = () => { throw new Error("Unimplemented external symbol: ${key}"); };`,
      );
    }
  }

  // Emit modules in deterministic topological order
  for (const modId of hir.orderedModuleIds) {
    const mod = hir.modules.get(modId);
    if (!mod) continue;
    if (mod.functions.length === 0 && mod.traitImpls.length === 0) continue;
    mainWriter.emitLine(`// Module: ${mod.id}`);
    for (const impl of mod.traitImpls) emitTraitImpl(mainWriter, impl);
    for (const fn of mod.functions) emitFn(mainWriter, fn);
  }

  // Entrypoint or export map
  const entryMod = hir.modules.get(hir.entryId);
  const hasMain = entryMod?.functions.some((f) => f.name === 'main') ?? false;

  if (mode === 'factory') {
    const exportPairs: string[] = [];
    if (entryMod) {
      for (const fn of entryMod.functions) {
        exportPairs.push(`${JSON.stringify(fn.name)}: ${fnSymbolName(entryMod.id, fn.name)}`);
      }
    }
    mainWriter.emitLine(`return { ${exportPairs.join(', ')} };`);
    mainWriter.popIndent();
    mainWriter.emitLine('})');
  } else {
    if (callToolboxReady) {
      mainWriter.emitLine('if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.lifecycle) {');
      mainWriter.pushIndent();
      mainWriter.emitLine('window.Toolbox.lifecycle.ready();');
      mainWriter.popIndent();
      mainWriter.emitLine('}');
    }
    if (hasMain && entryMod) {
      const mainSym = fnSymbolName(entryMod.id, 'main');
      mainWriter.emitLine(`const __loom_res = await ${mainSym}();`);
      mainWriter.emitLine('if (__loom_res && __loom_res.__tag === "Err") {');
      mainWriter.pushIndent();
      mainWriter.emitLine('console.error("[Loom]", __loom_res.value);');
      mainWriter.popIndent();
      mainWriter.emitLine('}');
    }
    mainWriter.popIndent();
    mainWriter.emitLine('})();');
  }

  // --- Emit single Toolbox worker dispatcher if any worker fns are reachable ---
  let workerJs: string | undefined;
  if (hir.workerFns.length > 0) {
    const ww = new CodeWriter();
    ww.emitLine('async function(payload) {');
    ww.pushIndent();
    ww.emitLine('"use strict";');
    for (const line of buildCoreRuntimeHelpers(false)) {
      ww.emitLine(line);
    }

    // Emit ONLY std/* symbols actually reachable inside worker context (sorted)
    const workerStd = [...hir.workerReachableStdSymbols].sort((a, b) => a.localeCompare(b));
    for (const key of workerStd) {
      const dotIdx = key.lastIndexOf('.');
      const modPath = key.slice(0, dotIdx);
      const member = key.slice(dotIdx + 1);
      const impl = allExternalImpls[key];
      if (impl) {
        ww.emitLine(`const ${extSymbolName(modPath, member)} = ${impl};`);
      }
    }

    // Emit pure helper functions reachable from worker functions
    for (const modId of hir.orderedModuleIds) {
      const mod = hir.modules.get(modId);
      if (!mod) continue;
      for (const fn of mod.functions) {
        if (hir.workerHelperFnIds.has(fn.id)) {
          emitFn(ww, fn);
        }
      }
    }

    // Emit each worker function
    for (const wf of hir.workerFns) {
      const params = wf.params.map(mangleLocal).join(', ');
      ww.emitLine(`async function __wf_${sanitizeIdent(wf.workerId)}(${params}) {`);
      ww.pushIndent();
      emitStmts(ww, wf.body);
      ww.popIndent();
      ww.emitLine('}');
    }

    // Single dispatcher switch
    ww.emitLine('const __fn = payload && payload.__fn;');
    ww.emitLine('const __args = Array.isArray(payload && payload.args) ? payload.args : [];');
    ww.emitLine('switch (__fn) {');
    ww.pushIndent();
    for (const wf of hir.workerFns) {
      ww.emitLine(`case ${JSON.stringify(wf.workerId)}: return await __wf_${sanitizeIdent(wf.workerId)}(...__args);`);
    }
    ww.emitLine('default: throw new Error("Unknown Loom worker function: " + String(__fn));');
    ww.popIndent();
    ww.emitLine('}');
    ww.popIndent();
    ww.emitLine('}');
    workerJs = ww.toString();
  }

  return {
    js: mainWriter.toString(),
    sourceMap: sm.build(mainWriter.lineCount()),
    workerJs,
  };
}
