export interface WorkerTaskOptions {
  timeoutMs?: number;
}

const WORKER_SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none';";

/**
 * Executes an untrusted app worker snippet inside an isolated null-origin
 * sandboxed iframe (`sandbox="allow-scripts"`) with `connect-src 'none'`,
 * preventing access to host IndexedDB, cookies, BroadcastChannel, or network.
 */
export class AppWorkerRunner {
  private iframe: HTMLIFrameElement | null = null;
  private onMessage: ((ev: MessageEvent) => void) | null = null;

  constructor(private readonly workerSource: string) {}

  run<T = unknown>(payload: unknown, opts: WorkerTaskOptions = {}): Promise<T> {
    this.terminate();
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return Promise.reject(new Error('Worker sandbox is unavailable in this environment.'));
    }

    const timeoutMs = Math.max(250, Math.min(30_000, opts.timeoutMs ?? 15_000));
    const nonce = `tbw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const safeSource = String(this.workerSource || '').replace(/<\/script/gi, '<\\/script');
    const safePayload = JSON.stringify(payload ?? null).replace(/</g, '\\u003c');

    const srcdoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${WORKER_SANDBOX_CSP}" />
</head>
<body>
<script>
(async function () {
  'use strict';
  var nonce = ${JSON.stringify(nonce)};
  try {
    var userFn = (${safeSource});
    var result = typeof userFn === 'function' ? await userFn(${safePayload}) : null;
    parent.postMessage({ type: 'tb:worker-res', nonce: nonce, ok: true, result: result }, '*');
  } catch (err) {
    parent.postMessage({
      type: 'tb:worker-res',
      nonce: nonce,
      ok: false,
      error: err && err.message ? String(err.message) : String(err)
    }, '*');
  }
})();
</script>
</body>
</html>`;

    return new Promise<T>((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText =
        'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px;top:-9999px;';
      this.iframe = iframe;

      const timer = globalThis.setTimeout(() => {
        this.terminate();
        reject(new Error(`Worker timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      const handleMsg = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow) return;
        const data = ev.data as { type?: string; nonce?: string; ok?: boolean; result?: T; error?: string } | null;
        if (!data || data.type !== 'tb:worker-res' || data.nonce !== nonce) return;
        globalThis.clearTimeout(timer);
        this.terminate();
        if (data.ok) resolve(data.result as T);
        else reject(new Error(data.error || 'Worker task failed.'));
      };

      this.onMessage = handleMsg;
      window.addEventListener('message', handleMsg);
      iframe.srcdoc = srcdoc;
      document.body.appendChild(iframe);
    });
  }

  terminate(): void {
    if (this.onMessage && typeof window !== 'undefined') {
      window.removeEventListener('message', this.onMessage);
      this.onMessage = null;
    }
    if (this.iframe) {
      try {
        this.iframe.remove();
      } catch {
        /* ignore */
      }
      this.iframe = null;
    }
  }
}
