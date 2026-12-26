import type {
  BrowserBuildResult,
  BrowserScriptRunResult,
  BrowserTestRunResult,
  CompletionItem,
  DiagnosticItem,
  DocumentSymbolItem,
  FormatResponse,
  HoverResult,
  LocationResult,
  PermissionInspectionReport,
  ProjectInfo,
  WorkerRequest,
  WorkerResponse,
  WorkspaceFileSnapshot,
} from './protocol';

export type WorkerStatus = 'idle' | 'ready' | 'analyzing' | 'crashed' | 'disposed';

export interface WorkerLike {
  postMessage(msg: WorkerRequest): void;
  terminate(): void;
  onmessage: ((ev: { data: WorkerResponse }) => void) | null;
  onerror: ((ev: { message?: string }) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export interface LoomWorkerClientOptions {
  /** Custom worker factory (defaults to browser ES module Web Worker) */
  workerFactory?: WorkerFactory;
  onStatusChange?: (status: WorkerStatus, error?: string) => void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  expectedDocKey?: string;
  expectedVersion?: number;
}

export class LoomWorkerCancelledError extends Error {
  constructor(message = 'Language service request cancelled.') {
    super(message);
    this.name = 'LoomWorkerCancelledError';
  }
}

function defaultBrowserWorkerFactory(): WorkerLike {
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are unavailable in this runtime environment.');
  }
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

type WorkerRequestPayload = WorkerRequest extends infer U
  ? U extends WorkerRequest
    ? Omit<U, 'id'>
    : never
  : never;

/**
 * Main-thread client managing the dedicated Loom Language Service Web Worker.
 * - Correlates typed requests by monotonic ID.
 * - Rejects stale responses whose document version is older than the latest known version.
 * - Supports explicit cancellation of in-flight diagnostics/completions.
 * - Never silently falls back to blocking main-thread compilation on crash; exposes clean `restart()` recovery.
 */
export class LoomWorkerClient {
  private worker: WorkerLike | null = null;
  private status: WorkerStatus = 'idle';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly latestVersions = new Map<string, number>(); // `${workspaceId}::${path}` -> version
  private readonly workspaceSnapshots = new Map<string, Map<string, WorkspaceFileSnapshot>>();
  private readonly factory: WorkerFactory;
  private readonly onStatusChange?: (status: WorkerStatus, error?: string) => void;
  private activeDiagnosticsReqId: number | null = null;
  private lastError: string | undefined;

  constructor(options: LoomWorkerClientOptions = {}) {
    this.factory = options.workerFactory ?? defaultBrowserWorkerFactory;
    this.onStatusChange = options.onStatusChange;
  }

  getStatus(): { status: WorkerStatus; error?: string } {
    return { status: this.status, error: this.lastError };
  }

  private setStatus(next: WorkerStatus, error?: string): void {
    this.status = next;
    this.lastError = error;
    this.onStatusChange?.(next, error);
  }

  async start(): Promise<void> {
    if (this.worker && this.status !== 'crashed' && this.status !== 'disposed') return;
    try {
      const w = this.factory();
      w.onmessage = (ev) => this.handleResponse(ev.data);
      w.onerror = (ev) => this.handleCrash(ev.message || 'Loom language worker crashed.');
      this.worker = w;
      this.setStatus('ready');
      await this.send({ type: 'init' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus('crashed', msg);
      throw err;
    }
  }

  async restart(): Promise<void> {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore termination error on crashed worker
      }
      this.worker = null;
    }
    this.rejectAllPending(new Error('Language worker restarting.'));
    await this.start();
    // Re-hydrate all tracked workspaces after recovery
    for (const [wsId, filesMap] of this.workspaceSnapshots.entries()) {
      await this.send({
        type: 'openWorkspace',
        workspaceId: wsId,
        files: [...filesMap.values()],
      });
    }
  }

  async dispose(): Promise<void> {
    if (this.worker) {
      try {
        this.worker.postMessage({ id: this.nextId++, type: 'shutdown' });
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.rejectAllPending(new LoomWorkerCancelledError('Worker disposed.'));
    this.setStatus('disposed');
  }

  private handleCrash(message: string): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.rejectAllPending(new Error(message));
    this.setStatus('crashed', message);
  }

  private rejectAllPending(err: Error): void {
    for (const req of this.pending.values()) req.reject(err);
    this.pending.clear();
  }

  private handleResponse(res: WorkerResponse): void {
    const entry = this.pending.get(res.id);
    if (!entry) return;
    this.pending.delete(res.id);

    if (this.pending.size === 0 && this.status === 'analyzing') {
      this.setStatus('ready');
    }

    if (!res.ok) {
      if (res.cancelled) {
        entry.reject(new LoomWorkerCancelledError(res.error));
      } else {
        entry.reject(new Error(res.error));
      }
      return;
    }

    // Stale-response rejection: if a newer document version arrived while this request was in flight, discard!
    if (entry.expectedDocKey && entry.expectedVersion !== undefined) {
      const latest = this.latestVersions.get(entry.expectedDocKey);
      if (latest !== undefined && entry.expectedVersion < latest) {
        entry.reject(new LoomWorkerCancelledError('Discarded stale worker response.'));
        return;
      }
    }

    entry.resolve(res.data);
  }

  private send<T>(
    payload: WorkerRequestPayload,
    meta?: { expectedDocKey?: string; expectedVersion?: number },
  ): Promise<T> {
    if (!this.worker || this.status === 'crashed' || this.status === 'disposed') {
      return Promise.reject(
        new Error(this.lastError || 'Loom language worker is not running. Restart to recover.'),
      );
    }
    const id = this.nextId++;
    const req = { ...payload, id } as WorkerRequest;
    if (
      req.type === 'diagnostics' ||
      req.type === 'build' ||
      req.type === 'runTests' ||
      req.type === 'permissions'
    ) {
      this.setStatus('analyzing');
    }
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        expectedDocKey: meta?.expectedDocKey,
        expectedVersion: meta?.expectedVersion,
      });
      this.worker!.postMessage(req);
    });
  }

  cancel(requestId: number): void {
    if (!this.worker || this.status === 'crashed' || this.status === 'disposed') return;
    const entry = this.pending.get(requestId);
    if (entry) {
      this.pending.delete(requestId);
      entry.reject(new LoomWorkerCancelledError());
    }
    this.worker.postMessage({ id: this.nextId++, type: 'cancel', targetRequestId: requestId });
  }

  async openWorkspace(workspaceId: string, files: WorkspaceFileSnapshot[]): Promise<ProjectInfo> {
    const map = new Map<string, WorkspaceFileSnapshot>();
    for (const f of files) {
      map.set(f.path, { ...f });
      this.latestVersions.set(`${workspaceId}::${f.path}`, f.version);
    }
    this.workspaceSnapshots.set(workspaceId, map);
    return this.send<ProjectInfo>({ type: 'openWorkspace', workspaceId, files });
  }

  async openDocument(workspaceId: string, path: string, content: string, version: number): Promise<void> {
    this.latestVersions.set(`${workspaceId}::${path}`, version);
    const map = this.workspaceSnapshots.get(workspaceId) ?? new Map();
    map.set(path, { path, content, version });
    this.workspaceSnapshots.set(workspaceId, map);
    await this.send({ type: 'openDocument', workspaceId, path, content, version });
  }

  async changeDocument(workspaceId: string, path: string, content: string, version: number): Promise<void> {
    this.latestVersions.set(`${workspaceId}::${path}`, version);
    const map = this.workspaceSnapshots.get(workspaceId) ?? new Map();
    map.set(path, { path, content, version });
    this.workspaceSnapshots.set(workspaceId, map);
    await this.send({ type: 'changeDocument', workspaceId, path, content, version });
  }

  async closeDocument(workspaceId: string, path: string): Promise<void> {
    await this.send({ type: 'closeDocument', workspaceId, path });
  }

  async deleteDocument(workspaceId: string, path: string): Promise<void> {
    this.workspaceSnapshots.get(workspaceId)?.delete(path);
    this.latestVersions.delete(`${workspaceId}::${path}`);
    await this.send({ type: 'deleteDocument', workspaceId, path });
  }

  async renameDocument(workspaceId: string, oldPath: string, newPath: string): Promise<void> {
    const map = this.workspaceSnapshots.get(workspaceId);
    const prev = map?.get(oldPath);
    if (map && prev) {
      map.delete(oldPath);
      map.set(newPath, { ...prev, path: newPath });
    }
    this.latestVersions.delete(`${workspaceId}::${oldPath}`);
    if (prev) this.latestVersions.set(`${workspaceId}::${newPath}`, prev.version);
    await this.send({ type: 'renameDocument', workspaceId, oldPath, newPath });
  }

  async getDiagnostics(workspaceId: string, path?: string): Promise<DiagnosticItem[]> {
    // Cancel any obsolete in-flight diagnostics request
    if (this.activeDiagnosticsReqId !== null) {
      this.cancel(this.activeDiagnosticsReqId);
      this.activeDiagnosticsReqId = null;
    }
    const version = path ? this.latestVersions.get(`${workspaceId}::${path}`) : undefined;
    const expectedId = this.nextId;
    this.activeDiagnosticsReqId = expectedId;
    try {
      return await this.send<DiagnosticItem[]>(
        { type: 'diagnostics', workspaceId, path, version },
        path && version !== undefined
          ? { expectedDocKey: `${workspaceId}::${path}`, expectedVersion: version }
          : undefined,
      );
    } finally {
      if (this.activeDiagnosticsReqId === expectedId) this.activeDiagnosticsReqId = null;
    }
  }

  getCompletions(workspaceId: string, path: string, offset: number): Promise<CompletionItem[]> {
    const version = this.latestVersions.get(`${workspaceId}::${path}`);
    return this.send<CompletionItem[]>(
      { type: 'completion', workspaceId, path, offset, version },
      version !== undefined
        ? { expectedDocKey: `${workspaceId}::${path}`, expectedVersion: version }
        : undefined,
    );
  }

  getHover(workspaceId: string, path: string, offset: number): Promise<HoverResult | null> {
    const version = this.latestVersions.get(`${workspaceId}::${path}`);
    return this.send<HoverResult | null>(
      { type: 'hover', workspaceId, path, offset, version },
      version !== undefined
        ? { expectedDocKey: `${workspaceId}::${path}`, expectedVersion: version }
        : undefined,
    );
  }

  getDefinition(workspaceId: string, path: string, offset: number): Promise<LocationResult | null> {
    const version = this.latestVersions.get(`${workspaceId}::${path}`);
    return this.send<LocationResult | null>({ type: 'definition', workspaceId, path, offset, version });
  }

  getReferences(workspaceId: string, path: string, offset: number): Promise<LocationResult[]> {
    const version = this.latestVersions.get(`${workspaceId}::${path}`);
    return this.send<LocationResult[]>({ type: 'references', workspaceId, path, offset, version });
  }

  getDocumentSymbols(workspaceId: string, path: string): Promise<DocumentSymbolItem[]> {
    return this.send<DocumentSymbolItem[]>({ type: 'documentSymbols', workspaceId, path });
  }

  getWorkspaceSymbols(workspaceId: string, query = ''): Promise<DocumentSymbolItem[]> {
    return this.send<DocumentSymbolItem[]>({ type: 'workspaceSymbols', workspaceId, query });
  }

  formatDocument(workspaceId: string, path: string, content?: string): Promise<FormatResponse> {
    return this.send<FormatResponse>({ type: 'format', workspaceId, path, content });
  }

  inspectPermissions(workspaceId: string): Promise<PermissionInspectionReport> {
    return this.send<PermissionInspectionReport>({ type: 'permissions', workspaceId });
  }

  getProjectInfo(workspaceId: string): Promise<ProjectInfo> {
    return this.send<ProjectInfo>({ type: 'projectInfo', workspaceId });
  }

  buildProject(
    workspaceId: string,
    targetOverride?: 'toolbox' | 'script' | 'library',
  ): Promise<BrowserBuildResult> {
    return this.send<BrowserBuildResult>({ type: 'build', workspaceId, targetOverride });
  }

  runScript(workspaceId: string, entryOverride?: string): Promise<BrowserScriptRunResult> {
    return this.send<BrowserScriptRunResult>({ type: 'runScript', workspaceId, entryOverride });
  }

  runTests(workspaceId: string, files?: string[]): Promise<BrowserTestRunResult> {
    return this.send<BrowserTestRunResult>({ type: 'runTests', workspaceId, files });
  }
}
