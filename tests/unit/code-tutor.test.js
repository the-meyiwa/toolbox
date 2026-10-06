/* Code Tutor: every step's answer passes its own checks, every starting point fails at least
   one (so each step teaches something), and the curriculum is well formed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const { PATHS, ALL_STEPS, STEP_BY_ID, nextStep, lessonHtml } = await import('../../js/lib/code-tutor/curriculum.js');
const { evaluateJs } = await import('../../js/lib/code-tutor/runner.js');
const { createProgress } = await import('../../js/lib/code-tutor/progress.js');

test('curriculum: core paths retained, unique ids, every step complete', () => {
  assert.deepEqual(PATHS.slice(0,6).map(p => p.id), ['web', 'javascript', 'python', 'java', 'cpp', 'swift']);
  assert.equal(new Set(ALL_STEPS.map(s => s.id)).size, ALL_STEPS.length);
  assert.ok(ALL_STEPS.length >= 100, `${ALL_STEPS.length} steps`);
  for (const s of ALL_STEPS) {
    assert.ok(s.title && s.text && s.hint && typeof s.solution === 'string', `${s.id} is incomplete`);
    assert.ok(s.tests.length >= 1 && s.tests.every(t => t.text && t.test), `${s.id} has no checks`);
    assert.equal(typeof s.seed, 'string', `${s.id} has no seed`);
  }
  assert.equal(nextStep(STEP_BY_ID.get('web/recipe/10')).id, 'web/cafe/1');
  assert.equal(nextStep(PATHS[1].steps.at(-1)), null);
});

test('JavaScript: answers pass, starting code does not', () => {
  for (const s of PATHS[1].steps) {
    const good = evaluateJs(s.solution, s.tests.map(t => t.test));
    good.results.forEach((r, i) => assert.ok(r.pass, `${s.id} answer fails "${s.tests[i].text}": ${r.message}`));
    const seed = evaluateJs(s.seed, s.tests.map(t => t.test));
    assert.ok(seed.results.some(r => !r.pass), `${s.id}: the starting code already passes`);
  }
});

test('JavaScript runner: console, errors and source checks', () => {
  const r = evaluateJs('console.log("hi", 2, [1]); const x = 3;', ['assert.equal(__logs[0].text, "hi 2 [1]")', 'assert.equal(x, 4)', 'assert.match(__code, /const x/)']);
  assert.deepEqual(r.results.map(x => x.pass), [true, false, true]);
  assert.match(r.results[1].message, /Expected 4, got 3/);
  const bad = evaluateJs('const = ;', ['assert(true)']);
  assert.ok(bad.error && !bad.results[0].pass);
});

const python = spawnSync('python3', ['--version']).status === 0;
test('Python: answers pass, starting code does not', { skip: !python && 'python3 not installed' }, () => {
  const steps = PATHS[2].steps;
  const jobs = steps.flatMap(s => [{ code: s.solution, tests: s.tests.map(t => t.test) }, { code: s.seed, tests: s.tests.map(t => t.test) }]);
  const res = spawnSync('python3', ['tests/helpers/py-check.py'], { input: JSON.stringify(jobs), encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  steps.forEach((s, i) => {
    out[i * 2].forEach((r, j) => assert.equal(r, null, `${s.id} answer fails "${s.tests[j].text}": ${r}`));
    assert.ok(out[i * 2 + 1].some(r => r !== null), `${s.id}: the starting code already passes`);
  });
});

test('lesson text: code, bold, lists and blocks, all escaped', () => {
  const html = lessonHtml('Use `<h1>` and **bold**.\n\n- one\n- two\n\n```css\np { color: red; }\n```');
  assert.match(html, /<code>&lt;h1&gt;<\/code>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<pre class="ct-pre" data-lang="css"><code>p \{ color: red; \}<\/code><\/pre>/);
  assert.doesNotMatch(lessonHtml('<script>x</script>'), /<script>/);
});

test('progress: completion, code, streak', () => {
  const mem = new Map();
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const p = createProgress('u1', storage);
  const day = 86400000, now = Date.UTC(2026, 9, 4, 12);
  assert.equal(p.complete('a', now - 2 * day), true);
  p.complete('b', now - day);
  assert.equal(p.complete('b', now), false, 'completing twice counts once');
  assert.equal(p.streak(now), 3);
  p.saveCode('a', 'x = 1');
  const again = createProgress('u1', storage);
  assert.equal(again.codeFor('a'), 'x = 1');
  assert.ok(again.isDone('b'));
  assert.equal(createProgress('u2', storage).isDone('b'), false, 'progress is per account');
});

const { buildHarness, readResults } = await import('../../js/lib/code-tutor/compiled.js');

test('compiled languages: the test program and reading its results', () => {
  const java = buildHarness('java', 'import java.util.*;\npublic class Solution { static int two() { return 2; } }', ['check(Solution.two() == 2, "two");', { src: 'two', msg: 'm' }]);
  assert.match(java, /^import java\.util\.\*;/);
  assert.match(java, /^public class Main \{/m);
  assert.match(java, /^class Solution/m, 'only the test class stays public');
  assert.match(buildHarness('cpp', 'int f() { return 1; }', ['check(f() == 1, "one");']), /int main\(\) \{/);
  assert.match(buildHarness('swift', 'let x = 1', ['  try check(x == 1, "one")']), /do \{\n  try check\(x == 1, "one"\)\n  print\("@@T0 PASS"\)/);
  const tests = ['a', 'b', { out: '^hi$', msg: 'say hi' }, { src: 'fizz', msg: 'use fizz' }];
  const r = readResults('swift', 'print("hi")', tests, { programOutput: 'hi\n@@OUT_END\n@@T0 PASS\n@@T1 FAIL nope\n' });
  assert.deepEqual(r.results.map(x => x.pass), [true, false, true, false]);
  assert.equal(r.results[1].message, 'nope');
  assert.equal(r.results[3].message, 'use fizz');
  assert.deepEqual(r.logs[0], { kind: 'log', text: 'hi' });
  const broken = readResults('cpp', 'int f(', ['x'], { programOutput: '', compilerError: "main.cpp:1:7: error: expected ')' before end of input" });
  assert.match(broken.results[0].message, /did not compile: expected '\)'/);
});

const { haveJava, haveGpp, runLocal } = await import('../helpers/compiled-check.mjs');
// Compiles every Java and C++ step (a couple of minutes): run with CODE_TUTOR_COMPILERS=1.
for (const [id, have] of [['java', haveJava], ['cpp', haveGpp]]) {
  test(`${id}: answers pass, starting code does not (local compiler)`, { skip: (process.env.CODE_TUTOR_COMPILERS !== '1' && 'set CODE_TUTOR_COMPILERS=1') || (!have() && `no ${id} compiler`), timeout: 600_000 }, () => {
    const path = PATHS.find(p => p.id === id);
    for (const s of path.steps) {
      const tests = s.tests.map(t => t.test);
      runLocal(path.lang, s.solution, tests).results.forEach((r, i) => assert.ok(r.pass, `${s.id} answer fails "${s.tests[i].text}": ${r.message}`));
      assert.ok(runLocal(path.lang, s.seed, tests).results.some(r => !r.pass), `${s.id}: the starting code already passes`);
    }
  });
}
