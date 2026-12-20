/**
 * Provider-independent Development Environments client.
 * Communicates with /api/environments/* and /api/environments/ws.
 * Kernel module: zero React imports, no implementation details in user-facing errors.
 */

export type EnvironmentTemplateId = 'general' | 'node' | 'python' | 'web';
export type EnvironmentProfileId = 'basic' | 'standard' | 'advanced';
export type EnvironmentStatus =
  | 'creating'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'error'
  | 'deleting';

export type EnvironmentsErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'provider_unavailable'
  | 'provider_not_configured'
  | 'invalid_request'
  | 'not_running'
  | 'unsupported'
  | 'network_error';

export class EnvironmentsError extends Error {
  readonly code: EnvironmentsErrorCode;
  readonly status: number;

  constructor(message: string, code: EnvironmentsErrorCode = 'provider_unavailable', status = 500) {
    super(message);
    this.name = 'EnvironmentsError';
    this.code = code;
    this.status = status;
  }
}

export interface Environment {
  id: string;
  name: string;
  template: EnvironmentTemplateId;
  profile: EnvironmentProfileId;
  status: EnvironmentStatus;
  statusDetail: string | null;
  provider: string;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  lastStartedAt: number | null;
}

export interface EnvironmentProfile {
  id: EnvironmentProfileId;
  label: string;
  cpu: number;
  memoryGb: number;
  diskGb: number;
  description: string;
}

export interface EnvironmentTemplate {
  id: EnvironmentTemplateId;
  label: string;
  description: string;
}

export interface EnvironmentConfig {
  provider: string;
  available: boolean;
  reason: string | null;
  profiles: EnvironmentProfile[];
  templates: EnvironmentTemplate[];
  limits: {
    maxEnvironments: number;
    maxRunning?: number;
    maxTerminals?: number;
    idleStopMinutes?: number;
  };
}

export interface EnvironmentMetrics {
  cpuUsedPct?: number;
  memUsedBytes?: number;
  memTotalBytes?: number;
  diskUsedBytes?: number;
  diskTotalBytes?: number;
}

export interface EnvironmentUsageResponse {
  usage: {
    runningSeconds: number;
    commands: number;
    terminalSessions: number;
    bytesWritten: number;
  };
  metrics: EnvironmentMetrics | null;
}

export interface TerminalSession {
  id: string;
  name: string;
  status: 'running' | 'exited';
  cols: number;
  rows: number;
  exitCode: number | null;
  createdAt: number;
  lastActiveAt: number;
  attachedClients: number;
  cwd: string;
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  cwd: string;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number;
  updatedAt: number;
}

export interface RemoteFileContent {
  path: string;
  content: string;
  encoding: 'utf8' | 'base64';
  size: number;
  updatedAt: number;
  etag: string;
}

export interface RemoteFileWriteResult {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number;
  updatedAt: number;
  etag: string | null;
}

export interface PreviewEntry {
  port: number;
  url: string;
  expiresAt: number;
}

export interface PreviewsResponse {
  previews: PreviewEntry[];
  detectedPorts: number[];
}

export interface EnvironmentsClientOptions {
  getAccessToken?: () => string | null;
  ensureAccessToken?: (forceRefresh?: boolean) => Promise<string | null>;
  apiBase?: string;
}

const ACTIVE_ENV_STORAGE_KEY = 'toolbox.v2.activeEnvironmentId';

/** Backend origin used when the frontend is served from a static host without an API. */
export const DEFAULT_BACKEND_ORIGIN = 'https://toolbox-signaling.onrender.com';

/**
 * Resolve the API base for environment requests.
 * Priority: explicit option > VITE_TOOLBOX_API_BASE > backend origin for static
 * preview hosts (*.vercel.app) > same origin.
 */
export function resolveEnvironmentsApiBase(explicit?: string): string {
  const strip = (v: string) => v.trim().replace(/\/+$/, '');
  if (explicit && explicit.trim()) return strip(explicit);
  let envBase = '';
  try {
    envBase = String((import.meta as { env?: Record<string, unknown> }).env?.VITE_TOOLBOX_API_BASE || '');
  } catch {
    envBase = '';
  }
  if (envBase.trim()) return strip(envBase);
  if (typeof window !== 'undefined' && window.location?.hostname?.endsWith('.vercel.app')) {
    return DEFAULT_BACKEND_ORIGIN;
  }
  return '';
}

function safeReadActiveEnvId(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_ENV_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function safeWriteActiveEnvId(id: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (id) localStorage.setItem(ACTIVE_ENV_STORAGE_KEY, id);
    else localStorage.removeItem(ACTIVE_ENV_STORAGE_KEY);
  } catch {
    /* ignore storage quota errors */
  }
}

export class EnvironmentsClient {
  private readonly getAccessToken: () => string | null;
  private readonly ensureAccessToken?: (forceRefresh?: boolean) => Promise<string | null>;
  private readonly apiBase: string;
  private activeEnvId: string | null = safeReadActiveEnvId();
  private readonly listeners = new Set<(envId: string | null) => void>();

  constructor(options: EnvironmentsClientOptions = {}) {
    this.getAccessToken = options.getAccessToken || (() => null);
    this.ensureAccessToken = options.ensureAccessToken;
    this.apiBase = resolveEnvironmentsApiBase(options.apiBase);
  }

  getActiveEnvironmentId(): string | null {
    return this.activeEnvId;
  }

  setActiveEnvironmentId(envId: string | null): void {
    const next = envId && envId.trim() ? envId.trim() : null;
    if (next === this.activeEnvId) return;
    this.activeEnvId = next;
    safeWriteActiveEnvId(next);
    for (const fn of this.listeners) {
      try {
        fn(next);
      } catch {
        /* ignore listener errors */
      }
    }
  }

  subscribeActiveEnvironment(listener: (envId: string | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async resolveToken(forceRefresh = false): Promise<string | null> {
    if (this.ensureAccessToken) {
      return this.ensureAccessToken(forceRefresh);
    }
    return this.getAccessToken();
  }

  private async requestJson<T>(route: string, init: RequestInit = {}): Promise<T> {
    const doFetch = async (token: string | null) => {
      const headers: Record<string, string> = {
        ...(init.headers as Record<string, string> | undefined),
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (init.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      return fetch(`${this.apiBase}${route}`, { ...init, headers });
    };

    let res: Response;
    const initialToken = await this.resolveToken(false);
    try {
      res = await doFetch(initialToken);
    } catch {
      throw new EnvironmentsError(
        'Could not connect to the development environment service. Check your network connection.',
        'network_error',
        0,
      );
    }

    if (res.status === 401 && this.ensureAccessToken) {
      const refreshed = await this.resolveToken(true).catch(() => null);
      if (refreshed && refreshed !== initialToken) {
        try {
          res = await doFetch(refreshed);
        } catch {
          throw new EnvironmentsError(
            'Could not connect to the development environment service. Check your network connection.',
            'network_error',
            0,
          );
        }
      }
    }

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new EnvironmentsError(
          res.ok
            ? 'The development environment service could not be reached from this address.'
            : 'The development environment service returned an unexpected response.',
          'provider_unavailable',
          res.status,
        );
      }
    }

    if (!res.ok) {
      const code = (typeof parsed.code === 'string'
        ? parsed.code
        : res.status === 401
          ? 'unauthenticated'
          : res.status === 403
            ? 'forbidden'
            : res.status === 404
              ? 'not_found'
              : res.status === 409
                ? 'conflict'
                : res.status === 429
                  ? 'rate_limited'
                  : res.status === 503
                    ? 'provider_not_configured'
                    : 'provider_unavailable') as EnvironmentsErrorCode;
      const message =
        typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error
          : 'The development environment request could not be completed.';
      throw new EnvironmentsError(message, code, res.status);
    }

    return parsed as unknown as T;
  }

  async getConfig(): Promise<EnvironmentConfig> {
    return this.requestJson<EnvironmentConfig>('/api/environments/config');
  }

  async listEnvironments(): Promise<Environment[]> {
    const res = await this.requestJson<{ environments: Environment[] }>('/api/environments');
    return res.environments || [];
  }

  async getEnvironment(envId: string): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>(
      `/api/environments/${encodeURIComponent(envId)}`,
    );
    return res.environment;
  }

  async createEnvironment(opts: {
    name: string;
    template?: EnvironmentTemplateId;
    profile?: EnvironmentProfileId;
  }): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>('/api/environments', {
      method: 'POST',
      body: JSON.stringify({
        name: opts.name,
        template: opts.template || 'general',
        profile: opts.profile || 'basic',
      }),
    });
    return res.environment;
  }

  async startEnvironment(envId: string): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>(
      `/api/environments/${encodeURIComponent(envId)}/start`,
      { method: 'POST', body: '{}' },
    );
    return res.environment;
  }

  async stopEnvironment(envId: string): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>(
      `/api/environments/${encodeURIComponent(envId)}/stop`,
      { method: 'POST', body: '{}' },
    );
    return res.environment;
  }

  async restartEnvironment(envId: string): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>(
      `/api/environments/${encodeURIComponent(envId)}/restart`,
      { method: 'POST', body: '{}' },
    );
    return res.environment;
  }

  async renameEnvironment(envId: string, name: string): Promise<Environment> {
    const res = await this.requestJson<{ environment: Environment }>(
      `/api/environments/${encodeURIComponent(envId)}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
    );
    return res.environment;
  }

  async deleteEnvironment(envId: string): Promise<void> {
    await this.requestJson(`/api/environments/${encodeURIComponent(envId)}`, {
      method: 'DELETE',
    });
    if (this.activeEnvId === envId) {
      this.setActiveEnvironmentId(null);
    }
  }

  async getUsage(envId: string): Promise<EnvironmentUsageResponse> {
    return this.requestJson<EnvironmentUsageResponse>(
      `/api/environments/${encodeURIComponent(envId)}/usage`,
    );
  }

  // --- Terminals ---

  async listTerminals(envId: string): Promise<TerminalSession[]> {
    const res = await this.requestJson<{ sessions: TerminalSession[] }>(
      `/api/environments/${encodeURIComponent(envId)}/terminals`,
    );
    return res.sessions || [];
  }

  async createTerminal(
    envId: string,
    opts: { name?: string; cols?: number; rows?: number; cwd?: string } = {},
  ): Promise<TerminalSession> {
    const res = await this.requestJson<{ session: TerminalSession }>(
      `/api/environments/${encodeURIComponent(envId)}/terminals`,
      { method: 'POST', body: JSON.stringify(opts) },
    );
    return res.session;
  }

  async deleteTerminal(envId: string, sessionId: string): Promise<void> {
    await this.requestJson(
      `/api/environments/${encodeURIComponent(envId)}/terminals/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
  }

  async createWsTicket(envId: string, sessionId: string): Promise<{ ticket: string; expiresAt: number }> {
    return this.requestJson<{ ticket: string; expiresAt: number }>(
      `/api/environments/${encodeURIComponent(envId)}/terminals/${encodeURIComponent(sessionId)}/ws-ticket`,
      { method: 'POST', body: '{}' },
    );
  }

  buildWsUrl(ticket: string): string {
    if (this.apiBase && /^https?:\/\//i.test(this.apiBase)) {
      const url = new URL(`${this.apiBase}/api/environments/ws`);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('ticket', ticket);
      return url.href;
    }
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')) {
      return `wss://toolbox-signaling.onrender.com/api/environments/ws?ticket=${encodeURIComponent(ticket)}`;
    }
    const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
    return `${proto}//${host}/api/environments/ws?ticket=${encodeURIComponent(ticket)}`;
  }

  // --- Processes ---

  async exec(
    envId: string,
    command: string,
    opts: { cwd?: string; timeoutMs?: number } = {},
  ): Promise<ExecResult> {
    return this.requestJson<ExecResult>(
      `/api/environments/${encodeURIComponent(envId)}/processes`,
      {
        method: 'POST',
        body: JSON.stringify({ command, cwd: opts.cwd, timeoutMs: opts.timeoutMs }),
      },
    );
  }

  // --- Files ---

  async listFiles(envId: string, relPath = ''): Promise<RemoteFileEntry[]> {
    const q = relPath ? `?path=${encodeURIComponent(relPath)}` : '';
    const res = await this.requestJson<{ files: RemoteFileEntry[] }>(
      `/api/environments/${encodeURIComponent(envId)}/files${q}`,
    );
    return res.files || [];
  }

  async readFile(envId: string, relPath: string): Promise<RemoteFileContent> {
    return this.requestJson<RemoteFileContent>(
      `/api/environments/${encodeURIComponent(envId)}/files/content?path=${encodeURIComponent(relPath)}`,
    );
  }

  async writeFile(
    envId: string,
    opts: { path: string; content?: string; kind?: 'file' | 'directory'; ifMatch?: string },
  ): Promise<RemoteFileWriteResult> {
    const res = await this.requestJson<{ file: RemoteFileWriteResult }>(
      `/api/environments/${encodeURIComponent(envId)}/files/content`,
      { method: 'PUT', body: JSON.stringify(opts) },
    );
    return res.file;
  }

  async renamePath(envId: string, from: string, to: string): Promise<void> {
    await this.requestJson(`/api/environments/${encodeURIComponent(envId)}/files/rename`, {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    });
  }

  async deletePath(envId: string, relPath: string): Promise<void> {
    await this.requestJson(
      `/api/environments/${encodeURIComponent(envId)}/files?path=${encodeURIComponent(relPath)}`,
      { method: 'DELETE' },
    );
  }

  async statFile(envId: string, relPath: string): Promise<RemoteFileEntry> {
    const res = await this.requestJson<{ file: RemoteFileEntry }>(
      `/api/environments/${encodeURIComponent(envId)}/files/stat?path=${encodeURIComponent(relPath)}`,
    );
    return res.file;
  }

  async searchFiles(envId: string, q: string, relPath = ''): Promise<string[]> {
    const params = new URLSearchParams({ q });
    if (relPath) params.set('path', relPath);
    const res = await this.requestJson<{ files: string[] }>(
      `/api/environments/${encodeURIComponent(envId)}/files/search?${params.toString()}`,
    );
    return res.files || [];
  }

  async uploadFile(envId: string, relPath: string, contentBase64: string): Promise<RemoteFileWriteResult> {
    const res = await this.requestJson<{ file: RemoteFileWriteResult }>(
      `/api/environments/${encodeURIComponent(envId)}/files/upload`,
      { method: 'POST', body: JSON.stringify({ path: relPath, contentBase64 }) },
    );
    return res.file;
  }

  async downloadFile(envId: string, relPath: string): Promise<Blob> {
    const fetchWithToken = async (token: string | null) => {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      return fetch(
        `${this.apiBase}/api/environments/${encodeURIComponent(envId)}/files/download?path=${encodeURIComponent(relPath)}`,
        { headers },
      );
    };
    const token = await this.resolveToken(false);
    let res = await fetchWithToken(token);
    if (res.status === 401 && this.ensureAccessToken) {
      const refreshed = await this.resolveToken(true).catch(() => null);
      if (refreshed && refreshed !== token) {
        res = await fetchWithToken(refreshed);
      }
    }
    if (!res.ok) {
      throw new EnvironmentsError('Could not download that file.', 'provider_unavailable', res.status);
    }
    return res.blob();
  }

  // --- Previews ---

  async listPreviews(envId: string): Promise<PreviewsResponse> {
    return this.requestJson<PreviewsResponse>(
      `/api/environments/${encodeURIComponent(envId)}/previews`,
    );
  }

  async createPreview(envId: string, port: number): Promise<PreviewEntry> {
    const res = await this.requestJson<{ preview: PreviewEntry }>(
      `/api/environments/${encodeURIComponent(envId)}/previews`,
      { method: 'POST', body: JSON.stringify({ port }) },
    );
    return res.preview;
  }
}
