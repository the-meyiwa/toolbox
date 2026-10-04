/* ============================================================
   Code Tutor — running a step's tests

   Each step has tests: a sentence the learner reads and a check.
     js      the learner's code and every check run together in a
             Worker (one function scope, so checks see their
             functions and variables); console output is captured;
             a runaway loop is stopped after a few seconds.
     web     the page is drawn in a sandboxed frame with scripts off;
             checks read its document and computed styles.
     python  CPython (Pyodide) in a Worker: the code runs, then each
             check (Python asserts) runs in the same globals.

   Checks get: assert(...), the source as __code, console output as
   __logs (js) or __out (python).
   ============================================================ */

/* ---------------- JavaScript ---------------- */

/** The evaluator, shared by the Worker (as source) and the unit tests (directly). */
export function evaluateJs(code, tests) {
  const logs = [];
  const show = (v) => {
    if (typeof v === 'string') return v;
    if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`;
    if (v === undefined) return 'undefined';
    try { return JSON.stringify(v); } catch { return String(v); }
  };
  const push = (kind) => (...args) => { if (logs.length < 500) logs.push({ kind, text: args.map(show).join(' ') }); };
  const consoleProxy = { log: push('log'), info: push('log'), debug: push('log'), warn: push('warn'), error: push('error'), table: push('log') };
  const fail = (msg) => { throw new Error(msg); };
  const same = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => same(a[k], b[k]));
  };
  const assert = (cond, msg = 'Assertion failed') => { if (!cond) fail(msg); };
  assert.equal = (a, b, msg) => { if (!same(a, b)) fail(msg || `Expected ${show(b)}, got ${show(a)}`); };
  assert.isFunction = (f, msg) => { if (typeof f !== 'function') fail(msg || 'Expected a function'); };
  assert.match = (s, re, msg) => { if (!re.test(String(s))) fail(msg || `Expected to match ${re}`); };
  assert.notMatch = (s, re, msg) => { if (re.test(String(s))) fail(msg || `Expected not to match ${re}`); };
  assert.throws = (fn, msg) => { let threw = false; try { fn(); } catch { threw = true; } if (!threw) fail(msg || 'Expected an error'); };

  const body = `"use strict";\n${code}\n;return [${tests.map((t, i) => `(() => { try { ${t}\n; return null; } catch (e) { return (e && e.message) ? String(e.message) : String(e); } })()`).join(',\n')}];`;
  let results, error = null;
  try {
    // eslint-disable-next-line no-new-func
    results = new Function('console', 'assert', '__code', '__logs', body)(consoleProxy, assert, code, logs);
  } catch (e) {
    error = `${e?.name || 'Error'}: ${e?.message || e}`;
    results = tests.map(() => error);
    logs.push({ kind: 'error', text: error });
  }
  return { results: results.map(r => (r == null ? { pass: true } : { pass: false, message: r })), logs, error };
}

const JS_WORKER = `const evaluateJs = ${evaluateJs.toString()};
self.onmessage = (e) => { const { code, tests } = e.data; self.postMessage(evaluateJs(code, tests)); };`;

let jsWorkerUrl = null;
/** Runs JS tests in a Worker; resolves { results, logs, error }. */
export function runJs(code, tests, { timeout = 4000 } = {}) {
  return new Promise((resolve) => {
    jsWorkerUrl ||= URL.createObjectURL(new Blob([JS_WORKER], { type: 'text/javascript' }));
    const w = new Worker(jsWorkerUrl);
    const done = (v) => { clearTimeout(t); w.terminate(); resolve(v); };
    const t = setTimeout(() => {
      const msg = 'Your code ran for too long and was stopped. Is there a loop that never ends?';
      done({ results: tests.map(() => ({ pass: false, message: msg })), logs: [{ kind: 'error', text: msg }], error: msg });
    }, timeout);
    w.onmessage = (e) => done(e.data);
    w.onerror = (e) => { e.preventDefault?.(); const msg = e.message || 'Your code could not run.'; done({ results: tests.map(() => ({ pass: false, message: msg })), logs: [{ kind: 'error', text: msg }], error: msg }); };
    w.postMessage({ code, tests });
  });
}

/* ---------------- Web pages (HTML and CSS) ---------------- */

/** Draws `html` in the frame (scripts off) and waits for it to load. */
export function paintFrame(frame, html) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (settled) return; settled = true; resolve(frame); };
    frame.addEventListener('load', finish, { once: true });
    setTimeout(finish, 1500);
    frame.srcdoc = html;
  });
}

/** Runs web checks against a frame already showing the learner's page. */
export function runWebChecks(frame, code, tests) {
  const doc = frame.contentDocument, win = frame.contentWindow;
  const assert = (cond, msg = 'Assertion failed') => { if (!cond) throw new Error(msg); };
  // A computed style, read from the drawn page: style('h1', 'color').
  const style = (sel, prop) => { const el = doc?.querySelector(sel); return el ? win.getComputedStyle(el).getPropertyValue(prop).trim() : ''; };
  // Is there a rule for this selector in the page's own style sheets (whatever it sets)?
  const rule = (selector) => {
    const want = selector.replace(/\s+/g, ' ').trim();
    const find = (rules) => {
      for (const r of rules || []) {
        if (r.selectorText && r.selectorText.split(',').map(s => s.replace(/\s+/g, ' ').trim()).includes(want)) return r.style;
        const inner = r.cssRules && find(r.cssRules);
        if (inner) return inner;
      }
      return null;
    };
    for (const sheet of doc?.styleSheets || []) { const s = find(sheet.cssRules); if (s) return s; }
    return null;
  };
  const media = () => [...(doc?.styleSheets || [])].flatMap(s => [...(s.cssRules || [])]).filter(r => r.media).map(r => r.media.mediaText);
  return tests.map((t) => {
    try {
      // eslint-disable-next-line no-new-func
      new Function('document', 'window', 'assert', 'style', 'rule', 'media', '__code', t)(doc, win, assert, style, rule, media, code);
      return { pass: true };
    } catch (e) { return { pass: false, message: String(e?.message || e) }; }
  });
}

/* ---------------- Python ---------------- */

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
const PY_WORKER = `
importScripts('${PYODIDE}pyodide.js');
let ready = loadPyodide({ indexURL: '${PYODIDE}' }).then(async (py) => {
  py.runPython('import builtins\\nbuiltins.input = lambda *a: ""');
  return py;
});
self.postMessage({ type: 'booting' });
ready.then(() => self.postMessage({ type: 'ready' }), (e) => self.postMessage({ type: 'fail', message: String(e && e.message || e) }));
const lastLine = (msg) => {
  const lines = String(msg || '').trim().split('\\n').filter(Boolean);
  const last = lines[lines.length - 1] || 'Error';
  return last.replace(/^AssertionError:?\\s*/, '') || 'A check failed';
};
self.onmessage = async (e) => {
  const { code, tests } = e.data;
  const py = await ready;
  const logs = [];
  let out = '';
  py.setStdout({ batched: (s) => { out += s + '\\n'; if (logs.length < 500) logs.push({ kind: 'log', text: s }); } });
  py.setStderr({ batched: (s) => { if (logs.length < 500) logs.push({ kind: 'error', text: s }); } });
  const g = py.globals.get('dict')();
  g.set('__name__', '__main__');
  g.set('__code', code);
  let error = null;
  try { py.runPython(code, { globals: g }); }
  catch (err) { error = lastLine(err.message); logs.push({ kind: 'error', text: error }); }
  const results = tests.map((t) => {
    if (error) return { pass: false, message: error };
    try { g.set('__out', out); py.runPython(t, { globals: g }); return { pass: true }; }
    catch (err) { return { pass: false, message: lastLine(err.message) }; }
  });
  g.destroy();
  self.postMessage({ type: 'result', results, logs, error });
};`;

let py = null;   // { worker, ready: Promise }
function pyWorker(onStatus) {
  if (py) return py;
  const url = URL.createObjectURL(new Blob([PY_WORKER], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const ready = new Promise((resolve, reject) => {
    worker.addEventListener('message', function boot(e) {
      if (e.data?.type === 'booting') onStatus?.('Starting Python…');
      if (e.data?.type === 'ready') { worker.removeEventListener('message', boot); resolve(); }
      if (e.data?.type === 'fail') { worker.removeEventListener('message', boot); reject(new Error(e.data.message)); }
    });
    worker.addEventListener('error', (e) => { e.preventDefault?.(); reject(new Error('Python could not start. Check your connection.')); });
  });
  py = { worker, ready };
  ready.catch(() => { if (py?.worker === worker) py = null; worker.terminate(); });
  return py;
}

/** Starts Python ahead of time (the first download is the slow part). */
export function warmPython(onStatus) { try { return pyWorker(onStatus).ready.catch(() => {}); } catch { return Promise.resolve(); } }

/** Runs Python tests; resolves { results, logs, error }. */
export async function runPython(code, tests, { timeout = 8000, onStatus } = {}) {
  const fail = (msg) => ({ results: tests.map(() => ({ pass: false, message: msg })), logs: [{ kind: 'error', text: msg }], error: msg });
  let p;
  try { p = pyWorker(onStatus); await p.ready; } catch (e) { return fail(e.message || 'Python could not start.'); }
  onStatus?.('Running…');
  return new Promise((resolve) => {
    const { worker } = p;
    const t = setTimeout(() => {
      // A runaway loop: this Python is stopped and the next run starts a fresh one.
      worker.terminate(); if (py?.worker === worker) py = null;
      resolve(fail('Your code ran for too long and was stopped. Is there a loop that never ends?'));
    }, timeout);
    const onMsg = (e) => {
      if (e.data?.type !== 'result') return;
      clearTimeout(t); worker.removeEventListener('message', onMsg);
      resolve(e.data);
    };
    worker.addEventListener('message', onMsg);
    worker.postMessage({ code, tests });
  });
}

export function stopPython() { py?.worker.terminate(); py = null; }
