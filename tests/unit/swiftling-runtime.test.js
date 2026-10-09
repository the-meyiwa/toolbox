/* ============================================================
   Swift: Swiftling first, Compiler Explorer only where it must.
   Real programs run through the vendored Swiftling in-process;
   the remote compiler is a stand-in that records what it was sent.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSwift } from '../../js/lib/swiftling/src/index.js';
import { compileSwift, swiftPlan, isSuspect, needsConfirmation, formatDiagnostics, checkSwift, setSwiftLocalRunner } from '../../js/lib/playground/swift-runtime.js';
import { buildHarness, readResults } from '../../js/lib/code-tutor/compiled.js';

const swift = await createSwift();
const inProcess = async ({ op, source, stdin }) => (op === 'check' ? { diagnostics: swift.check(source) } : swift.run(source, { stdin }));

/** A stand-in Compiler Explorer: answers with `reply`, or fails like an unreachable service. */
function remote(t, reply) {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/compilers/swift')) return Response.json([{ id: 'swift640', semver: '6.4.0' }]);
    sent.push(JSON.parse(options.body).source);
    if (reply === 'offline') throw new TypeError('fetch failed');
    return Response.json(reply);
  });
  return sent;
}
const ran = (stdout) => ({ code: 0, didExecute: true, buildResult: { code: 0, stdout: [], stderr: [] }, stdout: [{ text: stdout }], stderr: [] });

test.beforeEach(() => setSwiftLocalRunner(inProcess));
test.afterEach(() => setSwiftLocalRunner(null));

test('Ordinary programs run in the browser and never reach the server', async (t) => {
  const sent = remote(t, ran('should not be used'));
  const r = await compileSwift({ main: 'main.swift', files: { 'main.swift': 'let names = ["Ada", "Chidi"]\nfor n in names { print(n.count, n) }\nprint("Hi, \\(readLine() ?? "")!")' }, stdin: 'Tobi\n' });
  assert.equal(r.engine, 'swiftling');
  assert.equal(r.status, 0);
  assert.equal(r.programOutput, '3 Ada\n5 Chidi\nHi, Tobi!\n');
  assert.deepEqual(sent, []);
});

test('Mistakes come back offline, in the compiler’s words and format', async (t) => {
  const sent = remote(t, ran('unused'));
  const r = await compileSwift({ main: 'Lesson.swift', files: { 'Lesson.swift': 'let x: Int = "hello"\nprint(x)' } });
  assert.equal(r.engine, 'swiftling');
  assert.equal(r.status, 1);
  assert.equal(r.compilerError, `Lesson.swift:1:14: error: cannot convert value of type 'String' to specified type 'Int'\nlet x: Int = "hello"\n             ^\n`);
  assert.deepEqual(sent, [], 'a typo needs no server');
  // A crash keeps what was printed and ends with Swift's own message.
  const crash = await compileSwift({ main: 'main.swift', files: { 'main.swift': 'let a = [1, 2]\nprint("before")\nprint(a[5])' } });
  assert.equal(crash.programOutput, 'before\n');
  assert.match(crash.programError, /Index out of range/);
  assert.equal(crash.status, 133);
});

test('@main and concurrency go straight to the real compiler', async (t) => {
  assert.equal(swiftPlan('@main\nstruct App { static func main() { print(1) } }').engine, 'remote');
  assert.equal(swiftPlan('Task { print(await f()) }').reason, 'Swift concurrency');
  assert.equal(swiftPlan('print("@main is just text")').engine, 'swiftling');
  assert.equal(swiftPlan('print(1)', { local: false }).engine, 'remote');
  const sent = remote(t, ran('hi from main'));
  const r = await compileSwift({ main: 'main.swift', files: { 'main.swift': '@main\nstruct Demo {\n  static func main() { print("hi from main") }\n}' } });
  assert.equal(r.engine, 'remote');
  assert.equal(r.programOutput, 'hi from main\n');
  assert.equal(sent.length, 1);
});

test('Library gaps are confirmed on the real compiler, and its answer wins when it builds', async (t) => {
  const source = 'import Foundation\nlet f = DateFormatter()\nprint("formatter ready")';
  assert.ok(needsConfirmation(swift.run(source), source));
  const sent = remote(t, ran('formatter ready'));
  const r = await compileSwift({ main: 'main.swift', files: { 'main.swift': source } });
  assert.equal(r.engine, 'remote');
  assert.match(r.fallback, /library/);
  assert.equal(r.programOutput, 'formatter ready\n');
  assert.equal(sent.length, 1);
  // Something Swiftling cannot run yet goes the same way.
  remote(t, ran('true'));
  const dice = await compileSwift({ main: 'main.swift', files: { 'main.swift': 'print(Int.random(in: 1...6) > 0)' } });
  assert.equal(dice.engine, 'remote');
  assert.match(dice.fallback, /cannot run yet/);
});

test('When the real compiler agrees there is a mistake, or cannot be reached, Swiftling’s answer stands', async (t) => {
  const source = 'import Foundation\nlet total = Totl + 1';
  remote(t, { code: 1, didExecute: false, buildResult: { code: 1, stdout: [], stderr: [{ text: "example.swift:2:13: error: cannot find 'Totl' in scope" }] } });
  const agreed = await compileSwift({ main: 'main.swift', files: { 'main.swift': source } });
  assert.equal(agreed.engine, 'swiftling');
  assert.match(agreed.compilerError, /main\.swift:2:13: error: cannot find 'Totl' in scope/);
  remote(t, 'offline');
  const offline = await compileSwift({ main: 'main.swift', files: { 'main.swift': source } });
  assert.equal(offline.engine, 'swiftling');
  assert.equal(offline.status, 1);
});

test('A run that will not finish is handed over, and fails clearly when the server is unreachable too', async (t) => {
  setSwiftLocalRunner(async () => ({ timedOut: true }));
  remote(t, ran('done'));
  const r = await compileSwift({ main: 'main.swift', files: { 'main.swift': 'var s = 0\nfor i in 0..<900_000_000 { s &+= i }\nprint("done")' } });
  assert.equal(r.engine, 'remote');
  assert.match(r.fallback, /longer/);
  remote(t, 'offline');
  await assert.rejects(compileSwift({ main: 'main.swift', files: { 'main.swift': 'while true {}' } }), /ran longer than 8 seconds/);
});

test('Typos stay local; unknown library names are not underlined while typing', async () => {
  const typo = { severity: 'error', line: 2, col: 7, message: "cannot find 'cont' in scope" };
  assert.equal(isSuspect(typo, 'let count = 1\nprint(cont)'), false);
  assert.equal(isSuspect({ ...typo, message: "cannot find 'Thread' in scope" }, 'Thread.sleep(forTimeInterval: 1)'), true);
  assert.equal(isSuspect({ ...typo, message: "cannot find 'Point' in scope" }, 'struct Point {}\nlet p = Point()'), false, 'its own types are not library gaps');
  assert.equal(isSuspect({ ...typo, message: "unexpected token '/'" }, 'let r = /a+/'), true);
  const live = await checkSwift('import Foundation\nlet f = DateFormatter()\nlet n: Int = "x"');
  assert.deepEqual(live.map(d => d.message), ["cannot convert value of type 'String' to specified type 'Int'"]);
});

test('Notes print under their error, as swiftc does', () => {
  const text = formatDiagnostics([{ severity: 'error', line: 2, col: 5, message: "invalid redeclaration of 'x'", notes: [{ line: 1, col: 5, message: "'x' previously declared here" }] }], 'a.swift', 'let x = 1\nlet x = 2');
  assert.equal(text, "a.swift:2:5: error: invalid redeclaration of 'x'\nlet x = 2\n    ^\na.swift:1:5: note: 'x' previously declared here\nlet x = 1\n    ^\n");
});

test('Code Tutor’s Swift lessons run offline through the same path', async (t) => {
  const sent = remote(t, ran('unused'));
  const code = 'func double(_ n: Int) -> Int { n * 2 }\nprint(double(21))';
  const tests = ['try check(double(2) == 4, "double(2) should be 4")', 'try check(double(-3) == -6, "double(-3) should be -6")', { out: '^42$', msg: 'Print 42' }];
  const run = await compileSwift({ main: 'main.swift', files: { 'main.swift': buildHarness('swift', code, tests) } });
  const { results, error } = readResults('swift', code, tests, run);
  assert.equal(error, null);
  assert.deepEqual(results.map(r => r.pass), [true, true, true]);
  assert.deepEqual(sent, []);
});
