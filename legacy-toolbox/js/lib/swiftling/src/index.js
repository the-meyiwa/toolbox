// Public API: check and run Swift source entirely in the browser.
//   const swift = await createSwift();
//   swift.check(source) → [{ severity, line, col, message, notes }]
//   swift.run(source, { stdin, write }) → { diagnostics, stdout, stderr, exitCode }
import { loadParser, parseWith } from './parser.js';
import { buildSyntax } from './syntax.js';
import { World } from './world.js';
import { Checker } from './check.js';
import { runFlowChecks } from './flow.js';
import { generate } from './codegen.js';
import { createRuntime, Trap, Thrown, TRAPS } from './runtime/index.js';
import { SWIFT } from './stdlib/swift.js';
import { FOUNDATION, KNOWN_MODULES, FOUNDATION_MODULES } from './stdlib/foundation.js';

export async function createSwift(options = {}) {
  const m = await loadParser(options);
  const reparse = (s) => parseWith(m, s);
  // The stdlib's syntax is parsed once; declarations are rebuilt per check,
  // because a student's `extension Int` changes Int for that program only.
  const std = buildSyntax(parseWith(m, SWIFT), { reparse });
  if (std.errors.length) throw new Error(`stdlib failed to parse: ${std.errors[0].message} at ${std.errors[0].line}`);

  let foundation = null;  // parsed on the first program that imports it
  function analyze(source) {
    const { file, errors } = buildSyntax(parseWith(m, source), { reparse });
    const world = new World();
    world.declareFile(std.file, { stdlib: true });
    const diagnostics = errors.map((e) => ({ severity: 'error', line: e.line, col: e.col, message: e.message, notes: [] }));
    const imports = file.body.filter((s) => s.type === 'Import');
    for (const s of imports) {
      if (!KNOWN_MODULES.has(s.module)) diagnostics.push({ severity: 'error', line: s.nameLoc.line, col: s.nameLoc.col, message: `no such module '${s.module}'`, notes: [] });
    }
    if (imports.some((s) => FOUNDATION_MODULES.has(s.module))) {
      foundation ||= buildSyntax(parseWith(m, FOUNDATION), { reparse });
      world.declareFile(foundation.file, { stdlib: true });
    }
    world.finishStd();
    world.declareFile(file, {});
    // A missing module is fatal in swiftc: nothing after it is checked.
    if (diagnostics.some((d) => d.message.startsWith('no such module'))) return { diagnostics, file, world };
    if (!errors.length) {
      const checker = new Checker(world, file);
      try {
        if (!checker.run().some((d) => d.severity === 'error')) runFlowChecks(checker);
      } catch (e) {
        // A checker fault must reach the student as a message, never as a dead tool.
        checker.diags.push(internalError('check', e, checker.diags));
      }
      diagnostics.push(...checker.diags);
    }
    diagnostics.sort((a, b) => a.line - b.line || a.col - b.col);
    return { diagnostics, file, world };
  }

  /** Compiles to JavaScript (no diagnostics may be errors). */
  function compile(source) {
    const a = analyze(source);
    if (a.diagnostics.some((d) => d.severity === 'error')) return { ...a, js: null };
    try {
      return { ...a, js: generate(a.file, a.world) };
    } catch (e) {
      return { ...a, diagnostics: [...a.diagnostics, internalError('compile', e, [])], js: null };
    }
  }

  /**
   * Runs a program. stdout streams through `write`; a runtime failure ends it
   * with Swift's own message on stderr and exit code 133, as the real binary.
   */
  function run(source, { stdin = '', write = null } = {}) {
    const c = compile(source);
    if (!c.js) return { diagnostics: c.diagnostics, stdout: '', stderr: '', exitCode: null };
    let stdout = '';
    const lines = stdin.length ? stdin.split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '' && stdin.endsWith('\n')) lines.pop();
    let next = 0;
    const io = {
      write: (text) => { stdout += text; write?.(text); },
      readLine: (strip) => (next < lines.length ? lines[next++] + (strip ? '' : '\n') : null),
    };
    const $ = createRuntime(io);
    let stderr = '', exitCode = 0;
    try {
      new Function('$', '$T', c.js)($, $.T);
    } catch (e) {
      exitCode = e.exitCode || 133;
      if (e instanceof Trap) stderr = e.text ? `${e.text}\n` : '';
      else if (e instanceof Thrown) stderr = `${TRAPS.topLevel(e.box.t.dbg(e.box.v))}\n`;
      else if (e instanceof RangeError && /call stack/i.test(e.message)) stderr = 'Swift runtime failure: stack overflow (infinite recursion?)\n';
      else throw e;
    }
    return { diagnostics: c.diagnostics, stdout, stderr, exitCode, js: c.js };
  }

  return {
    check: (source) => analyze(source).diagnostics,
    analyze,
    compile,
    run,
  };
}

/** An internal fault as a diagnostic, placed at the last error reported (its likely cause) or at the top. */
function internalError(stage, e, before) {
  const at = before.filter((d) => d.severity === 'error').at(-1);
  return { severity: 'error', line: at?.line ?? 1, col: at?.col ?? 1, notes: [], internal: true,
    message: `Swiftling could not ${stage} this program (${String(e?.message || e)}); please report it` };
}
