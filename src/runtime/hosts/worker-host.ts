export interface WorkerTaskOptions {
  timeoutMs?: number;
}

export class AppWorkerRunner {
  private worker: Worker | null = null;
  private url: string | null = null;

  constructor(private readonly workerSource: string) {}

  run<T = unknown>(payload: unknown, opts: WorkerTaskOptions = {}): Promise<T> {
    this.terminate();
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
      return Promise.reject(new Error('Web Workers are unavailable in this environment.'));
    }

    const wrapped = `
      self.onmessage = async function (ev) {
        try {
          const userFn = ${this.workerSource};
          const result = typeof userFn === 'function' ? await userFn(ev.data) : null;
          self.postMessage({ ok: true, result });
        } catch (err) {
          self.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
        }
      };
    `;
    const blob = new Blob([wrapped], { type: 'application/javascript' });
    this.url = URL.createObjectURL(blob);
    const worker = new Worker(this.url, { type: 'module' });
    this.worker = worker;

    const timeoutMs = opts.timeoutMs ?? 15_000;

    return new Promise<T>((resolve, reject) => {
      const timer = globalThis.setTimeout(() => {
        this.terminate();
        reject(new Error(`Worker timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      worker.onmessage = (ev: MessageEvent<{ ok: boolean; result?: T; error?: string }>) => {
        globalThis.clearTimeout(timer);
        this.terminate();
        if (ev.data?.ok) resolve(ev.data.result as T);
        else reject(new Error(ev.data?.error || 'Worker task failed.'));
      };

      worker.onerror = (ev) => {
        globalThis.clearTimeout(timer);
        this.terminate();
        reject(new Error(ev.message || 'Worker execution failed.'));
      };

      worker.postMessage(payload);
    });
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = null;
    }
  }
}
