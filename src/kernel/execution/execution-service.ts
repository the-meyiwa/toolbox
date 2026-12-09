export type ExecutionRuntimeId = 'shell' | 'js-worker' | 'wasm' | 'remote';

export interface ExecutionOutputChunk {
  stream: 'stdout' | 'stderr' | 'meta';
  text: string;
  at: number;
}

export interface ExecutionRequest {
  runtime: ExecutionRuntimeId;
  code: string;
  cwd: string;
  args?: string[];
  env?: Record<string, string>;
  timeoutMs?: number;
  binary?: Uint8Array;
  entryExport?: string;
}

export interface ExecutionResult {
  exitCode: number;
  durationMs: number;
  outputs: ExecutionOutputChunk[];
  providerId: string;
}

export interface ExecutionProvider {
  readonly id: ExecutionRuntimeId;
  readonly label: string;
  readonly available: boolean;
  readonly description: string;
  execute(
    req: ExecutionRequest,
    onOutput?: (chunk: ExecutionOutputChunk) => void,
  ): Promise<ExecutionResult>;
}

/**
 * Valid 41-byte WebAssembly module exporting add(i32, i32) -> i32.
 */
export function createSampleWasmAddModule(): Uint8Array {
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x07, 0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f,
    0x03, 0x02, 0x01, 0x00,
    0x07, 0x07, 0x01, 0x03, 0x61, 0x64, 0x64, 0x00, 0x00,
    0x0a, 0x09, 0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b,
  ]);
}

function formatArg(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val === undefined) return 'undefined';
  if (val === null || typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export class JsWorkerExecutionProvider implements ExecutionProvider {
  readonly id: ExecutionRuntimeId = 'js-worker';
  readonly label = 'JavaScript Sandbox Worker';
  readonly available = true;
  readonly description =
    'Isolated JavaScript execution context without DOM, VFS-root, or host privilege access.';

  async execute(
    req: ExecutionRequest,
    onOutput?: (chunk: ExecutionOutputChunk) => void,
  ): Promise<ExecutionResult> {
    const start = Date.now();
    const timeoutMs = Math.min(10_000, Math.max(100, req.timeoutMs ?? 4000));
    const outputs: ExecutionOutputChunk[] = [];
    const emit = (stream: ExecutionOutputChunk['stream'], text: string) => {
      const chunk: ExecutionOutputChunk = { stream, text, at: Date.now() };
      outputs.push(chunk);
      onOutput?.(chunk);
    };

    const proc = Object.freeze({
      cwd: req.cwd,
      argv: Object.freeze([...(req.args || [])]),
      env: Object.freeze({ ...(req.env || {}) }),
    });

    if (
      typeof Worker !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      return await new Promise<ExecutionResult>((resolve) => {
        const workerBootstrap = `
self.onmessage = async (ev) => {
  const { code, proc } = ev.data;
  const fmt = (a) => {
    if (typeof a === 'string') return a;
    if (a === undefined) return 'undefined';
    if (a === null || typeof a === 'number' || typeof a === 'boolean') return String(a);
    try { return JSON.stringify(a); } catch { return String(a); }
  };
  const emit = (stream, text) => self.postMessage({ type: 'chunk', stream, text });
  const fakeConsole = Object.freeze({
    log: (...args) => emit('stdout', args.map(fmt).join(' ')),
    info: (...args) => emit('stdout', args.map(fmt).join(' ')),
    warn: (...args) => emit('stderr', args.map(fmt).join(' ')),
    error: (...args) => emit('stderr', args.map(fmt).join(' ')),
  });
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const fn = new AsyncFunction('console', 'process', 'fetch', 'importScripts', 'XMLHttpRequest', code);
    const res = await fn(fakeConsole, proc, undefined, undefined, undefined);
    if (res !== undefined) {
      emit('stdout', fmt(res));
    }
    self.postMessage({ type: 'done', exitCode: 0 });
  } catch (err) {
    emit('stderr', err && err.message ? err.message : String(err));
    self.postMessage({ type: 'done', exitCode: 1 });
  }
};`;

        const blob = new Blob([workerBootstrap], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        let settled = false;
        let worker: Worker;

        const finish = (exitCode: number) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try {
            worker.terminate();
          } catch {
            /* ignore */
          }
          URL.revokeObjectURL(blobUrl);
          resolve({
            exitCode,
            durationMs: Date.now() - start,
            outputs,
            providerId: this.id,
          });
        };

        try {
          worker = new Worker(blobUrl);
        } catch (err) {
          URL.revokeObjectURL(blobUrl);
          emit('stderr', err instanceof Error ? err.message : 'Failed to start JavaScript Worker.');
          resolve({
            exitCode: 1,
            durationMs: Date.now() - start,
            outputs,
            providerId: this.id,
          });
          return;
        }

        const timer = setTimeout(() => {
          emit('stderr', `Execution timed out after ${timeoutMs}ms.`);
          finish(124);
        }, timeoutMs);

        worker.onmessage = (ev: MessageEvent<{ type: string; stream?: ExecutionOutputChunk['stream']; text?: string; exitCode?: number }>) => {
          const msg = ev.data;
          if (!msg) return;
          if (msg.type === 'chunk' && msg.stream && typeof msg.text === 'string') {
            emit(msg.stream, msg.text);
          } else if (msg.type === 'done') {
            finish(msg.exitCode ?? 0);
          }
        };

        worker.onerror = (err) => {
          emit('stderr', err.message || 'Worker runtime error.');
          finish(1);
        };

        worker.postMessage({ code: req.code, proc });
      });
    }

    // Fallback for test/headless environments without Web Worker support
    const fakeConsole = Object.freeze({
      log: (...args: unknown[]) => emit('stdout', args.map(formatArg).join(' ')),
      info: (...args: unknown[]) => emit('stdout', args.map(formatArg).join(' ')),
      warn: (...args: unknown[]) => emit('stderr', args.map(formatArg).join(' ')),
      error: (...args: unknown[]) => emit('stderr', args.map(formatArg).join(' ')),
    });

    try {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
        ...args: string[]
      ) => (...vals: unknown[]) => Promise<unknown>;
      const fn = new AsyncFunction('console', 'process', 'fetch', 'importScripts', req.code);
      const res = await fn(fakeConsole, proc, undefined, undefined);
      if (res !== undefined) {
        emit('stdout', formatArg(res));
      }
      return {
        exitCode: 0,
        durationMs: Date.now() - start,
        outputs,
        providerId: this.id,
      };
    } catch (err) {
      emit('stderr', err instanceof Error ? err.message : String(err));
      return {
        exitCode: 1,
        durationMs: Date.now() - start,
        outputs,
        providerId: this.id,
      };
    }
  }
}

export class WasmExecutionProvider implements ExecutionProvider {
  readonly id: ExecutionRuntimeId = 'wasm';
  readonly label = 'WebAssembly Runtime';
  readonly available = typeof WebAssembly !== 'undefined';
  readonly description = 'In-browser native WebAssembly module instantiation and execution.';

  async execute(
    req: ExecutionRequest,
    onOutput?: (chunk: ExecutionOutputChunk) => void,
  ): Promise<ExecutionResult> {
    const start = Date.now();
    const outputs: ExecutionOutputChunk[] = [];
    const emit = (stream: ExecutionOutputChunk['stream'], text: string) => {
      const chunk: ExecutionOutputChunk = { stream, text, at: Date.now() };
      outputs.push(chunk);
      onOutput?.(chunk);
    };

    if (!this.available) {
      emit('stderr', 'WebAssembly runtime is unavailable in this environment.');
      return { exitCode: 1, durationMs: Date.now() - start, outputs, providerId: this.id };
    }

    const binary = req.binary;
    if (!binary || binary.byteLength === 0) {
      emit('stderr', 'No WebAssembly binary provided.');
      return { exitCode: 1, durationMs: Date.now() - start, outputs, providerId: this.id };
    }

    try {
      const bufferCopy = binary.slice().buffer;
      const instantiated = await WebAssembly.instantiate(bufferCopy, {
        env: {
          print_i32: (val: number) => emit('stdout', String(val)),
          print_f64: (val: number) => emit('stdout', String(val)),
        },
      });
      const exports = instantiated.instance.exports as Record<string, unknown>;
      const preferredName = req.entryExport;
      let fn: ((...args: number[]) => unknown) | null = null;
      let resolvedName = '';

      if (preferredName && typeof exports[preferredName] === 'function') {
        fn = exports[preferredName] as (...args: number[]) => unknown;
        resolvedName = preferredName;
      } else if (!preferredName && typeof exports.main === 'function') {
        fn = exports.main as (...args: number[]) => unknown;
        resolvedName = 'main';
      } else if (!preferredName) {
        const firstEntry = Object.entries(exports).find(([, val]) => typeof val === 'function');
        if (firstEntry) {
          resolvedName = firstEntry[0];
          fn = firstEntry[1] as (...args: number[]) => unknown;
        }
      }

      if (!fn) {
        emit(
          'stderr',
          preferredName
            ? `Exported function "${preferredName}" not found in Wasm module.`
            : 'No callable exported function found in Wasm module.',
        );
        return { exitCode: 1, durationMs: Date.now() - start, outputs, providerId: this.id };
      }

      const numArgs = (req.args || []).map((a) => {
        const parsed = Number(a);
        return Number.isFinite(parsed) ? parsed : 0;
      });
      const result = fn(...numArgs);
      if (result !== undefined) {
        emit('stdout', String(result));
      } else if (outputs.length === 0) {
        emit('meta', `Executed Wasm export "${resolvedName}"`);
      }
      return {
        exitCode: 0,
        durationMs: Date.now() - start,
        outputs,
        providerId: this.id,
      };
    } catch (err) {
      emit('stderr', err instanceof Error ? err.message : String(err));
      return {
        exitCode: 1,
        durationMs: Date.now() - start,
        outputs,
        providerId: this.id,
      };
    }
  }
}

export interface LinuxToolInfo {
  installed: boolean;
  version: string | null;
}

export interface LinuxCapabilities {
  available: boolean;
  platform: string;
  arch: string;
  osType: string;
  release: string;
  isolation: string;
  workerMode: string;
  tools: Record<string, LinuxToolInfo>;
  authorized: boolean;
  authRequired: boolean;
  authMode: string;
  activeSessions: number;
  maxSessions: number;
  workspaceBytes: number;
}

export interface LinuxSessionInfo {
  id: string;
  name: string;
  status: 'running' | 'exited';
  pid: number;
  tty: string;
  isolation: string;
  cols: number;
  rows: number;
  exitCode: number | null;
  createdAt: number;
  lastActiveAt: number;
  attachedClients: number;
  cwd: string;
}

export interface LinuxSessionDetail extends LinuxSessionInfo {
  scrollbackBase64: string;
}

export interface LinuxExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  cwd: string;
}

export interface RemoteLinuxEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number;
  updatedAt: number;
}

export interface RemoteLinuxProviderOptions {
  getAccessToken?: () => string | null;
  apiBase?: string;
}

export class RemoteLinuxExecutionProvider implements ExecutionProvider {
  readonly id: ExecutionRuntimeId = 'remote';
  readonly label = 'Remote Linux (PTY)';
  available = true;
  readonly description =
    'Genuine persistent Linux userspace sessions (/bin/bash PTY, Python, Node.js, Git) hosted on Toolbox Render backend.';
  readonly capabilities = ['bash', 'pty', 'python', 'node', 'git', 'filesystem'];

  private readonly getAccessToken: () => string | null;
  private readonly apiBase: string;

  constructor(options: RemoteLinuxProviderOptions = {}) {
    this.getAccessToken = options.getAccessToken || (() => null);
    this.apiBase = (options.apiBase || '').replace(/\/$/, '');
  }

  private async requestJson<T>(route: string, init: RequestInit = {}): Promise<T> {
    const token = this.getAccessToken();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${this.apiBase}${route}`, {
      ...init,
      headers,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new Error(`Unexpected response from Linux backend (${res.status}).`);
      }
    }
    if (!res.ok) {
      throw new Error(
        typeof parsed.error === 'string'
          ? parsed.error
          : `Linux backend request failed (${res.status}).`,
      );
    }
    return parsed as unknown as T;
  }

  async initialize(): Promise<void> {
    await this.getCapabilities();
  }

  async getCapabilities(): Promise<LinuxCapabilities> {
    try {
      const caps = await this.requestJson<LinuxCapabilities>('/api/linux/capabilities');
      this.available = Boolean(caps.available);
      return caps;
    } catch {
      this.available = false;
      throw new Error('Remote Linux backend is currently unreachable.');
    }
  }

  async listSessions(): Promise<LinuxSessionInfo[]> {
    const res = await this.requestJson<{ sessions: LinuxSessionInfo[] }>('/api/linux/sessions');
    return res.sessions || [];
  }

  async createSession(opts: { name?: string; cols?: number; rows?: number } = {}): Promise<LinuxSessionInfo> {
    const res = await this.requestJson<{ session: LinuxSessionInfo }>('/api/linux/sessions', {
      method: 'POST',
      body: JSON.stringify(opts),
    });
    return res.session;
  }

  async getSession(sessionId: string): Promise<LinuxSessionDetail> {
    const res = await this.requestJson<{
      session: LinuxSessionInfo;
      scrollbackBase64: string;
    }>(`/api/linux/sessions/${encodeURIComponent(sessionId)}`);
    return { ...res.session, scrollbackBase64: res.scrollbackBase64 || '' };
  }

  async terminateSession(sessionId: string): Promise<void> {
    await this.requestJson(`/api/linux/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  }

  async createWsTicket(sessionId: string): Promise<string> {
    const res = await this.requestJson<{ ticket: string }>(
      `/api/linux/sessions/${encodeURIComponent(sessionId)}/ws-ticket`,
      { method: 'POST', body: '{}' },
    );
    return res.ticket;
  }

  buildWsUrl(ticket: string): string {
    if (this.apiBase && /^https?:\/\//i.test(this.apiBase)) {
      const url = new URL(`${this.apiBase}/api/linux/ws`);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('ticket', ticket);
      return url.href;
    }
    const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
    return `${proto}//${host}/api/linux/ws?ticket=${encodeURIComponent(ticket)}`;
  }

  async execInSession(
    sessionId: string,
    command: string,
    opts: { cwd?: string; timeoutMs?: number } = {},
  ): Promise<LinuxExecResult> {
    return this.requestJson<LinuxExecResult>(
      `/api/linux/sessions/${encodeURIComponent(sessionId)}/exec`,
      {
        method: 'POST',
        body: JSON.stringify({ command, cwd: opts.cwd, timeoutMs: opts.timeoutMs }),
      },
    );
  }

  async execWorkspace(
    command: string,
    opts: { cwd?: string; timeoutMs?: number } = {},
  ): Promise<LinuxExecResult> {
    return this.execInSession('default', command, opts);
  }

  async listRemoteFiles(relPath = ''): Promise<RemoteLinuxEntry[]> {
    const q = relPath ? `?path=${encodeURIComponent(relPath)}` : '';
    const res = await this.requestJson<{ files: RemoteLinuxEntry[] }>(
      `/api/linux/workspace/files${q}`,
    );
    return res.files || [];
  }

  async readRemoteFile(relPath: string): Promise<string> {
    const res = await this.requestJson<{ content: string }>(
      `/api/linux/workspace/file?path=${encodeURIComponent(relPath)}`,
    );
    return res.content ?? '';
  }

  async writeRemoteFile(
    relPath: string,
    content = '',
    kind: 'file' | 'directory' = 'file',
  ): Promise<void> {
    await this.requestJson('/api/linux/workspace/file', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, content, kind }),
    });
  }

  async deleteRemoteFile(relPath: string): Promise<void> {
    await this.requestJson(
      `/api/linux/workspace/file?path=${encodeURIComponent(relPath)}`,
      { method: 'DELETE' },
    );
  }

  async execute(
    req: ExecutionRequest,
    onOutput?: (chunk: ExecutionOutputChunk) => void,
  ): Promise<ExecutionResult> {
    const start = Date.now();
    const outputs: ExecutionOutputChunk[] = [];
    const emit = (stream: ExecutionOutputChunk['stream'], text: string) => {
      const chunk: ExecutionOutputChunk = { stream, text, at: Date.now() };
      outputs.push(chunk);
      onOutput?.(chunk);
    };

    try {
      const res = await this.execWorkspace(req.code, {
        cwd: req.cwd === '/home' || req.cwd === '/workspace' ? '' : req.cwd,
        timeoutMs: req.timeoutMs,
      });
      if (res.stdout) emit('stdout', res.stdout.replace(/\n$/, ''));
      if (res.stderr) emit('stderr', res.stderr.replace(/\n$/, ''));
      return {
        exitCode: res.exitCode,
        durationMs: res.durationMs || Date.now() - start,
        outputs,
        providerId: this.id,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Remote Linux execution failed.';
      emit('stderr', msg);
      return {
        exitCode: 1,
        durationMs: Date.now() - start,
        outputs,
        providerId: this.id,
      };
    }
  }
}

export class ExecutionService {
  private readonly providers = new Map<ExecutionRuntimeId, ExecutionProvider>();
  readonly linux: RemoteLinuxExecutionProvider;

  constructor(options: RemoteLinuxProviderOptions = {}) {
    this.linux = new RemoteLinuxExecutionProvider(options);
    this.registerProvider(new JsWorkerExecutionProvider());
    this.registerProvider(new WasmExecutionProvider());
    this.registerProvider(this.linux);
  }

  registerProvider(provider: ExecutionProvider): void {
    this.providers.set(provider.id, provider);
  }

  listProviders(): ExecutionProvider[] {
    return Array.from(this.providers.values());
  }

  getProvider(id: ExecutionRuntimeId): ExecutionProvider | undefined {
    return this.providers.get(id);
  }

  async execute(
    req: ExecutionRequest,
    onOutput?: (chunk: ExecutionOutputChunk) => void,
  ): Promise<ExecutionResult> {
    const provider = this.providers.get(req.runtime);
    if (!provider || !provider.available) {
      const msg = provider
        ? `Execution provider "${req.runtime}" is not available.`
        : `Execution runtime "${req.runtime}" is not registered.`;
      const chunk: ExecutionOutputChunk = { stream: 'stderr', text: msg, at: Date.now() };
      onOutput?.(chunk);
      return {
        exitCode: 1,
        durationMs: 0,
        outputs: [chunk],
        providerId: req.runtime,
      };
    }
    return provider.execute(req, onOutput);
  }
}
