// One bounded heavy job at a time per workspace; separate terminal tabs cannot
// accidentally start multiple PHP/ML heaps. Ordinary Python and JS stay unchanged.
const leases = new WeakMap();
export function acquireHeavyRuntime(owner, name) {
  if (leases.has(owner)) throw new Error(`${leases.get(owner)} is already running in this workspace. Stop it before starting ${name}.`);
  leases.set(owner, name);
  return () => { if (leases.get(owner) === name) leases.delete(owner); };
}
export function boundedWorker(proc, ms, onTimeout) {
  const timer = setTimeout(() => { onTimeout?.(); proc.kill(); }, ms);
  return proc.done.finally(() => clearTimeout(timer));
}

export function validateRuntimeFiles(files) {
  const entries=Object.entries(files);
  if(entries.length>2000) throw new Error('Use at most 2000 files in a PHP/ML workspace.');
  let bytes=0;
  for(const [,value] of entries) bytes+=typeof value==='string'?new TextEncoder().encode(value).length:value.byteLength || value.length || 0;
  if(bytes>32*1024*1024) throw new Error('PHP/ML workspace input exceeds 32 MB. Use a smaller dataset or project.');
  return files;
}
