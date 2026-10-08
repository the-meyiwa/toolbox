/* ============================================================
   Code Tutor — Java, C++ and Swift

   These do not run in a browser, so a check compiles the learner's
   code together with a small test program on Wandbox (the same free
   compiler service Code Playground uses) and reads the results back.
   One compile per check runs every test.

   A test is one of:
     "…"            statements in the language, using check(cond, msg)
                    (Java and C++ also have out(() -> …) / out([]{…})
                    to capture what a call prints)
     { src, msg }   a regular expression the source must match
     { nosrc, msg } a regular expression the source must not match
     { out, msg }   a regular expression the program's own output must
                    match (Swift's top-level code, Java's Solution.main)
   ============================================================ */

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/** The program that runs the learner's code and every compiled test. Pure: also used by unit tests. */
export function buildHarness(lang, code, tests) {
  const native = tests.map((t, i) => [t, i]).filter(([t]) => typeof t === 'string');
  if (lang === 'java') {
    const imports = [];
    const body = String(code).replace(/^\s*import\s+[\w.*]+\s*;\s*$/gm, (m) => { imports.push(m.trim()); return ''; })
      // One file holds both: only the test class may be public.
      .replace(/^(\s*)public\s+(?=(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\b)/gm, '$1');
    const cases = native.map(([t, i]) => `    try { ${t}\n      System.out.println("@@T${i} PASS"); } catch (Throwable e) { System.out.println("@@T${i} FAIL " + (e.getMessage() == null ? e.toString() : e.getMessage()).replace('\\n', ' ')); }`).join('\n');
    return `import java.util.*;
import java.util.function.*;
import java.io.*;
${[...new Set(imports)].join('\n')}
public class Main {
  static void check(boolean ok, String msg) { if (!ok) throw new AssertionError(msg); }
  static String out(Runnable r) {
    PrintStream old = System.out; ByteArrayOutputStream buf = new ByteArrayOutputStream();
    System.setOut(new PrintStream(buf, true));
    try { r.run(); } finally { System.setOut(old); }
    return buf.toString().replace("\\r", "");
  }
  public static void main(String[] args) {
    try { Class<?> s = Class.forName("Solution"); s.getMethod("main", String[].class).invoke(null, (Object) new String[0]); } catch (NoSuchMethodException | ClassNotFoundException e) { } catch (Throwable e) { System.out.println("@@ERR " + (e.getCause() != null ? e.getCause() : e)); }
    System.out.println("@@OUT_END");
${cases}
  }
}
${body}
`;
  }
  if (lang === 'cpp') {
    const cases = native.map(([t, i]) => `  try { ${t}\n    std::cout << "@@T${i} PASS" << std::endl; } catch (const TutorFail& f) { std::cout << "@@T${i} FAIL " << f.m << std::endl; } catch (const std::exception& e) { std::cout << "@@T${i} FAIL " << e.what() << std::endl; } catch (...) { std::cout << "@@T${i} FAIL an exception was thrown" << std::endl; }`).join('\n');
    return `${code}

// ---- Code Tutor tests ----
#include <iostream>
#include <sstream>
#include <string>
#include <functional>
#include <stdexcept>
struct TutorFail { std::string m; };
static void check(bool ok, const std::string& m) { if (!ok) throw TutorFail{m}; }
static std::string out(const std::function<void()>& f) {
  std::ostringstream buf; auto* old = std::cout.rdbuf(buf.rdbuf());
  try { f(); } catch (...) { std::cout.rdbuf(old); throw; }
  std::cout.rdbuf(old); return buf.str();
}
int main() {
  std::cout << "@@OUT_END" << std::endl;
${cases}
  return 0;
}
`;
  }
  if (lang === 'swift') {
    const cases = native.map(([t, i]) => `do {\n${t}\n  print("@@T${i} PASS")\n} catch let f as TutorFail { print("@@T${i} FAIL \\(f.m)") } catch { print("@@T${i} FAIL \\(error)") }`).join('\n');
    return `${code}

// ---- Code Tutor tests ----
struct TutorFail: Error { let m: String }
func check(_ ok: Bool, _ m: String) throws { if !ok { throw TutorFail(m: m) } }
print("@@OUT_END")
${cases}
`;
  }
  throw new Error(`No compiled runner for ${lang}`);
}

/** Reads the program's output back into per-test results (pure). */
export function readResults(lang, code, tests, run) {
  const stdout = String(run.programOutput || '');
  const compileErr = String(run.compilerError || '').trim();
  const endAt = stdout.indexOf('@@OUT_END');
  const learnerOut = (endAt >= 0 ? stdout.slice(0, endAt) : stdout).replace(/^@@ERR .*$/m, '').replace(/\n$/, '');
  const marks = new Map();
  for (const m of stdout.matchAll(/^@@T(\d+) (PASS|FAIL)(?: (.*))?$/gm)) marks.set(Number(m[1]), m[2] === 'PASS' ? null : (m[3] || 'Failed'));
  const err = stdout.match(/^@@ERR (.*)$/m)?.[1];
  const firstError = (text) => {
    const lines = text.split('\n').filter(l => /error/i.test(l));
    return (lines[0] || text.split('\n')[0] || 'Your code did not compile.').replace(/^\S*\.(?:java|cpp|cc|swift):\d+:(?:\d+:)?\s*/, '').replace(/^error:\s*/, '').trim().slice(0, 300);
  };
  const crashed = endAt < 0 || (!marks.size && tests.some(t => typeof t === 'string'));
  const failAll = compileErr && (endAt < 0)
    ? `It did not compile: ${firstError(compileErr)}`
    : crashed ? (run.programError ? `It crashed: ${String(run.programError).trim().split('\n').slice(-1)[0].slice(0, 300)}` : 'It stopped before the tests could run.') : null;
  const results = tests.map((t, i) => {
    if (typeof t === 'string') {
      if (failAll) return { pass: false, message: failAll };
      if (!marks.has(i)) return { pass: false, message: 'This test did not run (did something end the program early?).' };
      return marks.get(i) === null ? { pass: true } : { pass: false, message: marks.get(i) };
    }
    if (t.src) return new RegExp(t.src, t.flags || '').test(code) ? { pass: true } : { pass: false, message: t.msg };
    if (t.nosrc) return !new RegExp(t.nosrc, t.flags || '').test(code) ? { pass: true } : { pass: false, message: t.msg };
    if (t.out) {
      if (failAll && endAt < 0) return { pass: false, message: failAll };
      return new RegExp(t.out, t.flags || 'm').test(learnerOut) ? { pass: true } : { pass: false, message: t.msg };
    }
    return { pass: false, message: 'Unknown test.' };
  });
  const logs = [];
  if (learnerOut.trim()) for (const line of learnerOut.split('\n')) logs.push({ kind: 'log', text: line });
  if (err) logs.push({ kind: 'error', text: err });
  if (failAll) logs.push({ kind: 'error', text: failAll });
  if (compileErr && endAt >= 0) logs.push({ kind: 'warn', text: compileErr.split('\n').slice(0, 6).join('\n') });
  return { results, logs, error: failAll };
}

/** Compiles and runs on Wandbox; resolves { results, logs, error }. */
export async function runCompiled(lang, code, tests, { onStatus } = {}) {
  const fail = (msg) => ({ results: tests.map(() => ({ pass: false, message: msg })), logs: [{ kind: 'error', text: msg }], error: msg });
  // Source-only checks need no compiler.
  if (tests.every(t => typeof t !== 'string' && !t.out)) return readResults(lang, code, tests, { programOutput: '@@OUT_END\n' });
  onStatus?.(`Compiling ${lang === 'cpp' ? 'C++' : lang === 'java' ? 'Java' : 'Swift'} on ${lang === 'swift' ? 'Compiler Explorer' : 'Wandbox'}…`);
  try {
    const { compileAndRun } = await import('../playground/wandbox.js');
    const program = buildHarness(lang, code, tests);
    const main = lang === 'java' ? 'Main.java' : lang === 'cpp' ? 'main.cpp' : 'main.swift';
    const run = await compileAndRun(lang, { main, files: { [main]: program }, std: lang === 'cpp' ? 'c++17' : '', signal: AbortSignal.timeout ? AbortSignal.timeout(45_000) : undefined });
    return readResults(lang, code, tests, run);
  } catch (e) {
    return fail(e?.code === 'EOFFLINE' ? 'Could not reach the compiler service (Wandbox). Check your connection and try again.' : `The compiler service failed: ${e?.message || e}`);
  }
}
