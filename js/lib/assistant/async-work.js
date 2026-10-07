// Optional preparation may finish in the background, but it must not keep Stop waiting.
export function waitForWork(work, signal) {
  if (!signal) return Promise.resolve(work);
  if (signal.aborted) return Promise.reject(new DOMException('The reply was stopped.', 'AbortError'));
  let abort;
  return new Promise((resolve, reject) => {
    abort = () => reject(new DOMException('The reply was stopped.', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(work).then(resolve, reject);
  }).finally(() => signal.removeEventListener('abort', abort));
}
