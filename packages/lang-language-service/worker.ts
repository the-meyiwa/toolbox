import { LoomLanguageService } from './service';
import type { WorkerRequest, WorkerResponse } from './protocol';

/**
 * Pure request dispatcher shared by the real Web Worker (`worker.ts`)
 * and deterministic async message-port worker harnesses in tests.
 */
export function createWorkerDispatcher(
  service: LoomLanguageService = new LoomLanguageService(),
): {
  handleMessage: (req: WorkerRequest, post: (res: WorkerResponse) => void) => Promise<void>;
  service: LoomLanguageService;
} {
  const cancelledIds = new Set<number>();

  const handleMessage = async (
    req: WorkerRequest,
    post: (res: WorkerResponse) => void,
  ): Promise<void> => {
    if (req.type === 'cancel') {
      cancelledIds.add(req.targetRequestId);
      post({ id: req.id, ok: true, data: { cancelled: req.targetRequestId } });
      return;
    }

    if (cancelledIds.has(req.id)) {
      cancelledIds.delete(req.id);
      post({ id: req.id, ok: false, cancelled: true, error: 'Request cancelled.' });
      return;
    }

    try {
      let data: unknown;
      let version: number | undefined;

      switch (req.type) {
        case 'init':
          data = { ready: true, protocol: 'loom-ls.v1' };
          break;
        case 'openWorkspace':
          data = service.openWorkspace(req.workspaceId, req.files);
          break;
        case 'openDocument':
          service.openDocument(req.workspaceId, req.path, req.content, req.version);
          version = req.version;
          data = { ok: true };
          break;
        case 'changeDocument':
          service.changeDocument(req.workspaceId, req.path, req.content, req.version);
          version = req.version;
          data = { ok: true };
          break;
        case 'closeDocument':
          service.closeDocument(req.workspaceId, req.path);
          data = { ok: true };
          break;
        case 'deleteDocument':
          service.deleteDocument(req.workspaceId, req.path);
          data = { ok: true };
          break;
        case 'renameDocument':
          service.renameDocument(req.workspaceId, req.oldPath, req.newPath);
          data = { ok: true };
          break;
        case 'diagnostics': {
          if (req.path && req.version !== undefined) {
            const currentVer = service.getDocumentVersion(req.workspaceId, req.path);
            if (currentVer !== undefined && req.version < currentVer) {
              post({ id: req.id, ok: false, cancelled: true, error: 'Stale document version.' });
              return;
            }
          }
          data = await service.getDiagnostics(req.workspaceId, req.path);
          version = req.path ? service.getDocumentVersion(req.workspaceId, req.path) : undefined;
          break;
        }
        case 'completion': {
          if (req.version !== undefined) {
            const currentVer = service.getDocumentVersion(req.workspaceId, req.path);
            if (currentVer !== undefined && req.version < currentVer) {
              post({ id: req.id, ok: false, cancelled: true, error: 'Stale document version.' });
              return;
            }
          }
          data = service.getCompletions(req.workspaceId, req.path, req.offset);
          version = service.getDocumentVersion(req.workspaceId, req.path);
          break;
        }
        case 'hover': {
          data = service.getHover(req.workspaceId, req.path, req.offset);
          version = service.getDocumentVersion(req.workspaceId, req.path);
          break;
        }
        case 'definition': {
          data = service.getDefinition(req.workspaceId, req.path, req.offset);
          version = service.getDocumentVersion(req.workspaceId, req.path);
          break;
        }
        case 'references': {
          data = service.getReferences(req.workspaceId, req.path, req.offset);
          version = service.getDocumentVersion(req.workspaceId, req.path);
          break;
        }
        case 'documentSymbols':
          data = service.getDocumentSymbols(req.workspaceId, req.path);
          break;
        case 'workspaceSymbols':
          data = service.getWorkspaceSymbols(req.workspaceId, req.query);
          break;
        case 'format':
          data = service.formatDocument(req.workspaceId, req.path, req.content);
          break;
        case 'permissions':
          data = await service.inspectPermissions(req.workspaceId);
          break;
        case 'projectInfo':
          data = service.getProjectInfo(req.workspaceId);
          break;
        case 'build':
          data = await service.buildProject(req.workspaceId, req.targetOverride);
          break;
        case 'runScript':
          data = await service.runPortableScript(req.workspaceId, req.entryOverride);
          break;
        case 'runTests':
          data = await service.runTests(req.workspaceId, req.files);
          break;
        case 'shutdown':
          data = { ok: true };
          break;
      }

      if (cancelledIds.has(req.id)) {
        cancelledIds.delete(req.id);
        post({ id: req.id, ok: false, cancelled: true, error: 'Request cancelled.' });
        return;
      }

      post({ id: req.id, ok: true, ...(version !== undefined ? { version } : {}), data });
    } catch (err) {
      post({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return { handleMessage, service };
}

// Dedicated Web Worker bootstrap when executed in a real Worker global scope
const workerGlobal = globalThis as unknown as {
  postMessage?: (msg: WorkerResponse) => void;
  addEventListener?: (type: string, listener: (ev: MessageEvent<WorkerRequest>) => void) => void;
  close?: () => void;
  document?: unknown;
};

if (
  typeof workerGlobal.postMessage === 'function' &&
  typeof workerGlobal.addEventListener === 'function' &&
  typeof workerGlobal.document === 'undefined'
) {
  const { handleMessage } = createWorkerDispatcher();
  workerGlobal.addEventListener('message', (ev: MessageEvent<WorkerRequest>) => {
    const req = ev.data;
    if (!req || typeof req !== 'object') return;
    void handleMessage(req, (res) => {
      workerGlobal.postMessage!(res);
      if (req.type === 'shutdown' && typeof workerGlobal.close === 'function') {
        workerGlobal.close();
      }
    });
  });
}
