// Swift execution uses Compiler Explorer's isolated server runtime.
const API = 'https://godbolt.org/api';
const textOf = lines => (lines || []).map(line => line.text || '').join('\n') + (lines?.length ? '\n' : '');
let compilerPromise;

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

export async function compileSwift({ main, files, stdin = '', extraFlags = '', signal } = {}) {
  const compiler = await pickSwiftCompiler();
  const source = files[main] ?? '';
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
  return { compiler: compiler.name, provider: compiler.provider, status: build.code !== 0 ? build.code : result.code,
    signal: result.timedOut ? 'timeout' : '', compilerOutput: rename(textOf(build.stdout)), compilerError: rename(textOf(build.stderr)),
    programOutput: result.didExecute ? textOf(result.stdout) : '', programError: result.didExecute ? textOf(result.stderr) : '',
    ms: Math.round(performance.now() - started), mainName: main };
}
