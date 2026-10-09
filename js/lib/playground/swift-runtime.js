/* ============================================================
   Swift: Swiftling first, Compiler Explorer where it must.

   Swiftling (js/lib/swiftling) checks and runs Swift in the
   browser, offline and instantly, with the real compiler's
   error messages. Compiler Explorer (godbolt.org) runs the real
   swiftc on a server. Each program goes where it is handled best:

   - Straight to Compiler Explorer: programs Swiftling would get
     wrong, @main entry points and Swift concurrency (Task, await,
     actors), which Swiftling type-checks but cannot run.
   - Everything else runs in Swiftling. Its result stands when the
     program runs, or when it reports an ordinary mistake.
   - A result that may be a gap in Swiftling rather than in the
     code (a library type or member it does not know, a regex
     literal, "cannot run this yet", an internal fault, a run that
     will not finish) is confirmed on Compiler Explorer. If the real
     compiler builds the program its result is used; if it agrees
     there is a mistake, or cannot be reached, Swiftling's stands.
   ============================================================ */

const API = 'https://godbolt.org/api';
const textOf = lines => (lines || []).map(line => line.text || '').join('\n') + (lines?.length ? '\n' : '');
let compilerPromise;

export const SWIFTLING = { name: 'swiftling', provider: 'Swiftling (in your browser)' };
const LOCAL_TIMEOUT_MS = 8000;

export async function pickSwiftCompiler() {
  if (!compilerPromise) compilerPromise = (async () => {
    try {
      const response = await fetch(`${API}/compilers/swift`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw Error('Compiler list unavailable');
      const compilers = await response.json();
      const stable = compilers.filter(c => /^swift\d+$/.test(c.id) && /^\d+\.\d+(\.\d+)?$/.test(c.semver));
      stable.sort((a, b) => b.semver.localeCompare(a.semver, undefined, { numeric: true }));
      if (stable.length) return { name: stable[0].id, version: stable[0].semver, provider: 'Compiler Explorer' };
    } catch { /* The verified compiler remains available when discovery fails. */ }
    compilerPromise = null;
    return { name: 'swift603', version: '6.0.3', provider: 'Compiler Explorer' };
  })();
  return compilerPromise;
}

/* ---------------- choosing the engine ---------------- */

// Programs Swiftling would run wrongly, so they never start there.
const REMOTE_FIRST = [
  [/(?:^|\n)\s*@main\b/, 'an @main entry point'],
  [/\bTask\s*[{(.]|\bawait\b|\basync\s+let\b|\bactor\s+[A-Z_]|@MainActor\b|\bwithTaskGroup\b|\bwithThrowingTaskGroup\b|\bAsyncStream\b/, 'Swift concurrency'],
];

/** Where a program will run first: { engine: 'swiftling'|'remote', reason }. */
export function swiftPlan(source, { local = localAvailable() } = {}) {
  if (!local) return { engine: 'remote', reason: 'Swiftling is not available here' };
  for (const [re, reason] of REMOTE_FIRST) if (re.test(source)) return { engine: 'remote', reason };
  return { engine: 'swiftling', reason: '' };
}

const LIBRARY_IMPORT = /^\s*import\s+(?:Foundation|Dispatch|Darwin|Glibc|CoreGraphics)\b/m;

/** True when a Swiftling diagnostic may be a gap in Swiftling rather than a mistake in the code. */
export function isSuspect(d, source) {
  if (d.internal) return true;
  const m = String(d.message || '');
  if (/^Swiftling\b/.test(m)) return true;
  if (/^unexpected token '\/'/.test(m)) return true;                          // a regex literal
  const missing = /^cannot find '([^']+)' in scope$/.exec(m);
  if (missing) {
    const name = missing[1];
    // A type the program never declares is likely a library type; any name may be, once a library is imported.
    if (/^[A-Z]/.test(name) && !new RegExp(`\\b(?:class|struct|enum|protocol|typealias|actor)\\s+${name}\\b`).test(source)) return true;
    return LIBRARY_IMPORT.test(source);
  }
  if (/has no member '/.test(m) && LIBRARY_IMPORT.test(source)) return true;
  return false;
}

/** Why a Swiftling result should be confirmed on the real compiler, or '' when it stands. */
export function needsConfirmation(result, source) {
  if (result.timedOut) return 'it ran longer than Swiftling allows';
  if (/^Swiftling cannot run this yet/m.test(result.stderr || '')) return 'it uses something Swiftling cannot run yet';
  const errors = (result.diagnostics || []).filter(d => d.severity === 'error');
  if (errors.some(d => isSuspect(d, source))) return 'Swiftling may not know part of the library it uses';
  return '';
}

/** Swiftling's diagnostics as swiftc prints them: file:line:col, the line, a caret, then notes. */
export function formatDiagnostics(diagnostics, main, source) {
  const lines = String(source).split('\n');
  const one = (d, kind) => {
    const text = lines[(d.line || 1) - 1];
    const caret = text == null ? '' : `${text}\n${' '.repeat(Math.max(0, (d.col || 1) - 1))}^\n`;
    return `${main}:${d.line || 1}:${d.col || 1}: ${kind}: ${d.message}\n${caret}`;
  };
  return (diagnostics || []).map(d => one(d, d.severity === 'warning' ? 'warning' : 'error') + (d.notes || []).map(n => one(n, 'note')).join('')).join('');
}

function localResult(r, main, source, started) {
  const errors = (r.diagnostics || []).filter(d => d.severity === 'error');
  return {
    compiler: SWIFTLING.name, provider: SWIFTLING.provider, engine: 'swiftling',
    status: errors.length ? 1 : (r.exitCode ?? 0), signal: '',
    compilerOutput: '', compilerError: formatDiagnostics(r.diagnostics, main, source),
    programOutput: r.stdout || '', programError: r.stderr || '',
    ms: Math.round(performance.now() - started), mainName: main,
  };
}

/* ---------------- Swiftling in a worker ---------------- */

let localRunner = null;
/** Replaces how Swiftling is reached (tests run it in-process); null restores the worker. */
export function setSwiftLocalRunner(fn) { localRunner = fn; }
export function localAvailable() { return Boolean(localRunner) || typeof Worker !== 'undefined'; }

let worker = null, nextId = 0;
const waiting = new Map();
function spawn() {
  worker = new Worker(new URL('./swiftling-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { const w = waiting.get(data.id); if (w) { waiting.delete(data.id); w(data); } };
  worker.onerror = () => { for (const w of waiting.values()) w({ error: 'Swiftling stopped unexpectedly.' }); waiting.clear(); worker?.terminate(); worker = null; };
  return worker;
}
function stop() { worker?.terminate(); worker = null; for (const w of waiting.values()) w({ error: 'stopped' }); waiting.clear(); }

function askWorker(message, { timeout, signal } = {}) {
  return new Promise((resolve, reject) => {
    const w = worker || spawn();
    const id = ++nextId;
    let timer = 0;
    const done = (data) => { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); data.error ? reject(new Error(data.error)) : resolve(data); };
    const onAbort = () => { waiting.delete(id); stop(); reject(Object.assign(new Error('Stopped.'), { name: 'AbortError' })); };
    waiting.set(id, done);
    if (timeout) timer = setTimeout(() => { waiting.delete(id); stop(); resolve({ timedOut: true }); }, timeout);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    w.postMessage({ id, ...message });
  });
}

async function runLocal(source, stdin, signal) {
  if (localRunner) return localRunner({ op: 'run', source, stdin, signal });
  const data = await askWorker({ op: 'run', source, stdin }, { timeout: LOCAL_TIMEOUT_MS, signal });
  return data.timedOut ? { timedOut: true } : data.result;
}

/** Live diagnostics for the editor, without the kinds that may be Swiftling's gaps rather than the code's. */
export async function checkSwift(source) {
  if (!localAvailable()) return [];
  const diagnostics = localRunner
    ? (await localRunner({ op: 'check', source })).diagnostics || []
    : ((await askWorker({ op: 'check', source }, { timeout: 4000 })).diagnostics || []);
  return diagnostics.filter(d => !isSuspect(d, source));
}

/* ---------------- Compiler Explorer ---------------- */

async function compileRemote({ main, source, stdin = '', extraFlags = '', signal } = {}) {
  const compiler = await pickSwiftCompiler();
  const started = performance.now();
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  let response;
  try {
    response = await fetch(`${API}/compiler/${compiler.name}/compile`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, signal: requestSignal,
      body: JSON.stringify({ source, lang: 'swift', allowStoreCodeDebug: false,
        options: { userArguments: [/(?:^|\n)\s*@main\b/.test(source) ? '-parse-as-library' : '', extraFlags].filter(Boolean).join(' '),
          compilerOptions: { executorRequest: true }, filters: { execute: true }, executeParameters: { args: [], stdin } } }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw Object.assign(new Error('The Swift execution service could not be reached. Your file is saved, but compilation and execution have not been verified.'), { code: 'ECOMPILER_UNAVAILABLE' });
  }
  if (!response.ok) throw Object.assign(new Error(`The Swift execution service responded ${response.status}. Your code has not been verified.`), { code: 'ECOMPILER_UNAVAILABLE' });
  const result = await response.json();
  const build = result.buildResult || result;
  if (!Number.isInteger(build.code) || (build.code === 0 && (result.didExecute !== true || !Number.isInteger(result.code)))) {
    throw Object.assign(new Error('The Swift execution service did not return a completed run. Your code has not been verified.'), { code: 'ECOMPILER_UNAVAILABLE' });
  }
  const rename = text => text.replace(/\bexample\.swift\b/g, main);
  return { compiler: compiler.name, provider: compiler.provider, engine: 'remote', status: build.code !== 0 ? build.code : result.code,
    signal: result.timedOut ? 'timeout' : '', compilerOutput: rename(textOf(build.stdout)), compilerError: rename(textOf(build.stderr)),
    programOutput: result.didExecute ? textOf(result.stdout) : '', programError: result.didExecute ? textOf(result.stderr) : '',
    ms: Math.round(performance.now() - started), mainName: main, built: build.code === 0 };
}

/**
 * Checks and runs one Swift file. Resolves { compiler, provider, engine, status, compilerError,
 * programOutput, programError, ms, mainName, fallback? } where fallback says why a program
 * Swiftling started was finished on Compiler Explorer.
 */
export async function compileSwift({ main, files, stdin = '', extraFlags = '', signal, engine = 'auto' } = {}) {
  const source = files[main] ?? '';
  const plan = engine === 'remote' ? { engine: 'remote' } : swiftPlan(source);
  if (plan.engine === 'remote' || extraFlags) return compileRemote({ main, source, stdin, extraFlags, signal });

  const started = performance.now();
  let local;
  try { local = await runLocal(source, stdin, signal); }
  catch (error) {
    if (error?.name === 'AbortError') throw error;
    local = null;   // Swiftling did not start (its parser did not download): the real compiler runs it.
  }
  const why = local ? needsConfirmation(local, source) : 'Swiftling could not start';
  if (!why) return localResult(local, main, source, started);

  try {
    const remote = await compileRemote({ main, source, stdin, signal });
    // The real compiler disagreeing with a reported mistake means the mistake was Swiftling's.
    if (!local || local.timedOut || remote.built || !(local.diagnostics || []).some(d => d.severity === 'error')) return { ...remote, fallback: why };
  } catch (error) {
    if (error?.name === 'AbortError' || !local || local.timedOut) throw error.code === 'ECOMPILER_UNAVAILABLE' && local?.timedOut
      ? Object.assign(new Error(`The program ran longer than ${LOCAL_TIMEOUT_MS / 1000} seconds in your browser, and the Swift compiler service could not be reached to run it.`), { code: 'ECOMPILER_UNAVAILABLE' })
      : error;
  }
  return localResult(local, main, source, started);
}
