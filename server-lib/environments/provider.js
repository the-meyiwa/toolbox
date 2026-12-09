/* ExecutionProvider contract for Development Environments.

   The environment service talks only to this contract. Daytona is one implementation; a local
   Docker implementation exists for development and for verifying the pipeline against genuine
   Linux without a cloud account. Methods a provider cannot really perform must throw
   UnsupportedOperationError - never return a fabricated success.

   Every provider method that targets an existing environment receives `ref`: the opaque
   provider-side identifier returned by createEnvironment. Refs never leave the server.

   interface ExecutionProvider {
     id: string
     describe(): { id, label, available, reason|null }
     capabilities(): { persistentStorage, terminal, files, previews, metrics, networkPolicy }
     createEnvironment({ envId, ownerId, name, profile, template }) -> { ref }
     getState(ref) -> 'running'|'stopped'|'starting'|'stopping'|'error'|'missing'
     startEnvironment(ref), stopEnvironment(ref), deleteEnvironment(ref)
     execute(ref, { command, cwd, env, timeoutMs }) -> { exitCode, stdout, stderr }
     openTerminal(ref, { sessionId, cols, rows, cwd, onData, onExit }) -> TerminalHandle
       TerminalHandle: { write(string), resize(cols, rows), kill(), detach() }
     reattachTerminal(ref, { sessionId, cols, rows, onData, onExit }) -> TerminalHandle | null
     listFiles(ref, relPath) -> [{ name, path, kind, size, updatedAt }]
     statFile(ref, relPath) -> { name, path, kind, size, updatedAt } | null
     readFile(ref, relPath) -> Buffer
     writeFile(ref, relPath, Buffer)
     makeDirectory(ref, relPath)
     removePath(ref, relPath)
     renamePath(ref, from, to)
     searchFiles(ref, relPath, pattern) -> string[]
     getPreviewUrl(ref, port, { ttlSeconds }) -> { url, expiresAt }
     getMetrics(ref) -> { cpuUsedPct?, memUsedBytes?, memTotalBytes?, diskUsedBytes?, diskTotalBytes? } | null
   } */

export class ProviderError extends Error {
  constructor(message, code = 'provider_unavailable', cause) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

export class UnsupportedOperationError extends ProviderError {
  constructor(operation, providerId) {
    super(`${operation} is not available for this environment.`, 'unsupported');
    this.name = 'UnsupportedOperationError';
    this.operation = operation;
    this.providerId = providerId;
  }
}

export class NotConfiguredError extends ProviderError {
  constructor(message) {
    super(message, 'provider_not_configured');
    this.name = 'NotConfiguredError';
  }
}

const REQUIRED_METHODS = [
  'describe', 'capabilities', 'createEnvironment', 'getState', 'startEnvironment', 'stopEnvironment',
  'deleteEnvironment', 'execute', 'openTerminal', 'reattachTerminal', 'listFiles', 'statFile', 'readFile',
  'writeFile', 'makeDirectory', 'removePath', 'renamePath', 'searchFiles', 'getPreviewUrl', 'getMetrics',
];

export function assertExecutionProvider(provider) {
  const missing = REQUIRED_METHODS.filter((m) => typeof provider?.[m] !== 'function');
  if (!provider?.id || missing.length) {
    throw new Error(`Invalid ExecutionProvider "${provider?.id ?? 'unknown'}": missing ${missing.join(', ') || 'id'}`);
  }
  return provider;
}

/** Normalises a user supplied workspace-relative path. Throws on traversal or invalid input. */
export function normalizeRelPath(raw = '') {
  const input = String(raw ?? '').replace(/\\/g, '/');
  if (input.includes('\0')) throw new ProviderError('That path is not valid.', 'invalid_request');
  const parts = [];
  for (const part of input.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') throw new ProviderError('That path is outside the workspace.', 'invalid_request');
    parts.push(part);
  }
  const joined = parts.join('/');
  if (joined.length > 1024) throw new ProviderError('That path is too long.', 'invalid_request');
  return joined;
}

/** Quotes a string for safe use as one POSIX shell word. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function toEpochMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value > 1e12 ? value : value * 1000;
  const ms = Date.parse(String(value ?? ''));
  return Number.isFinite(ms) ? ms : 0;
}
