/* Daytona ExecutionProvider implementation using @daytona/sdk v2 (.v0 namespace).
   All sandbox operations happen server-side; DAYTONA_API_KEY never reaches the browser or database. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NotConfiguredError,
  ProviderError,
  assertExecutionProvider,
  normalizeRelPath,
  toEpochMs,
} from './provider.js';
import { readLimits } from './profiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCKERFILE = path.resolve(__dirname, '../../infra/daytona/Dockerfile.toolbox-env');

function mapDaytonaState(state) {
  const s = String(state || '').toLowerCase();
  if (s === 'started' || s === 'running') return 'running';
  if (s === 'stopped' || s === 'archived' || s === 'paused') return 'stopped';
  if (s === 'starting' || s === 'restoring' || s === 'creating' || s === 'pending_build' || s === 'building_snapshot' || s === 'pulling_snapshot') return 'starting';
  if (s === 'stopping' || s === 'archiving' || s === 'pausing') return 'stopping';
  if (s === 'destroyed' || s === 'destroying') return 'missing';
  if (s === 'error' || s === 'build_failed') return 'error';
  return 'error';
}

function ownerHash(ownerId) {
  return crypto.createHash('sha256').update(String(ownerId || '')).digest('hex').slice(0, 16);
}

function translateError(err, fallback) {
  if (err instanceof ProviderError) return err;
  const status = err?.statusCode ?? err?.status ?? err?.response?.status;
  const name = String(err?.name || 'Error');
  const rawMsg = String(err?.message || '').replace(/\s+/g, ' ').trim();
  console.error('[DaytonaProvider]', status ?? 'no-status', name, rawMsg.slice(0, 240));
  if (status === 404 || name.includes('NotFound')) {
    return new ProviderError('This environment could not be found.', 'not_found', err);
  }
  if (status === 429 || name.includes('RateLimit')) {
    return new ProviderError('The compute provider is temporarily rate-limited. Please try again shortly.', 'rate_limited', err);
  }
  if (status === 401 || status === 403 || name.includes('Authentication')) {
    return new ProviderError('The compute provider credentials were rejected. Check DAYTONA_API_KEY.', 'provider_not_configured', err);
  }
  if ((status === 400 || status === 422) && rawMsg && !/api[_-]?key|token|bearer|secret/i.test(rawMsg)) {
    return new ProviderError(rawMsg.slice(0, 220), 'invalid_request', err);
  }
  return new ProviderError(fallback || 'The compute provider could not complete that request.', 'provider_unavailable', err);
}

function toWorkspaceAbsPath(rootDir, relPath) {
  const rel = normalizeRelPath(relPath);
  const base = (rootDir || '/workspace').replace(/\/+$/, '') || '/workspace';
  return rel ? `${base}/${rel}` : base;
}

export function createDaytonaProvider(options = {}) {
  const env = options.env || process.env;
  const apiKey = options.apiKey ?? env.DAYTONA_API_KEY ?? '';
  const apiUrl = options.apiUrl ?? env.DAYTONA_API_URL ?? '';
  const target = options.target ?? env.DAYTONA_TARGET ?? '';
  const snapshot = options.snapshot ?? env.DAYTONA_SNAPSHOT ?? '';
  const dockerfilePath = options.dockerfilePath ?? env.DAYTONA_DOCKERFILE ?? DEFAULT_DOCKERFILE;
  const domainAllowList = options.domainAllowList ?? env.DAYTONA_DOMAIN_ALLOW_LIST ?? '';
  const networkBlockAll = options.networkBlockAll ?? env.DAYTONA_NETWORK_BLOCK_ALL === '1';
  const limits = readLimits(env);

  let sdkModulePromise = null;
  let rootClient = null;
  const workdirCache = new Map();

  async function loadSdk() {
    if (!sdkModulePromise) {
      sdkModulePromise = (async () => {
        const mainMod = await import('@daytona/sdk');
        const v0Mod = await import('@daytona/sdk/v0');
        return { Daytona: mainMod.Daytona, Image: v0Mod.Image };
      })();
    }
    return sdkModulePromise;
  }

  async function getClient() {
    if (!apiKey) {
      throw new NotConfiguredError(
        'Development environments are not configured on this server yet (missing DAYTONA_API_KEY).',
      );
    }
    if (!rootClient) {
      const { Daytona } = await loadSdk();
      const cfg = { apiKey };
      if (apiUrl) cfg.apiUrl = apiUrl;
      if (target) cfg.target = target;
      rootClient = new Daytona(cfg);
    }
    return rootClient.v0;
  }

  async function getSandbox(ref) {
    const client = await getClient();
    try {
      return await client.get(String(ref));
    } catch (err) {
      throw translateError(err, 'Could not reach this environment.');
    }
  }

  async function getWorkdir(sandbox, ref) {
    if (workdirCache.has(ref)) return workdirCache.get(ref);
    try {
      const dir = (await sandbox.getWorkDir?.()) || (await sandbox.getUserHomeDir?.()) || '/workspace';
      const normalized = dir.replace(/\/+$/, '') || '/workspace';
      workdirCache.set(ref, normalized);
      return normalized;
    } catch {
      return '/workspace';
    }
  }

  const provider = {
    id: 'daytona',

    describe() {
      if (!apiKey) {
        return {
          id: 'daytona',
          label: 'Daytona Cloud Sandboxes',
          available: false,
          reason: 'Server is missing DAYTONA_API_KEY. Set it on the backend to enable cloud Linux environments.',
        };
      }
      return {
        id: 'daytona',
        label: 'Daytona Cloud Sandboxes',
        available: true,
        reason: null,
      };
    },

    capabilities() {
      return {
        persistentStorage: true,
        terminal: true,
        files: true,
        previews: true,
        metrics: true,
        networkPolicy: Boolean(domainAllowList || networkBlockAll),
      };
    },

    async createEnvironment({ envId, ownerId, name, profile, template }) {
      const client = await getClient();
      const { Image } = await loadSdk();

      const baseParams = {
        name: `tbx-${String(envId).slice(0, 12)}`,
        autoStopInterval: limits.idleStopMinutes,
        autoArchiveInterval: 7 * 24 * 60, // 7 days before archival to object storage
        autoDeleteInterval: -1, // never auto-delete user workspaces
        public: false,
        labels: {
          toolbox_env_id: String(envId),
          toolbox_owner: ownerHash(ownerId),
          toolbox_template: String(template?.id || 'general'),
          toolbox_profile: String(profile?.id || 'basic'),
          toolbox_name: String(name || '').slice(0, 64),
        },
        envVars: {
          TERM: 'xterm-256color',
          LANG: 'C.UTF-8',
          TOOLBOX_ENV_NAME: String(name || '').slice(0, 64),
        },
      };

      if (target) baseParams.target = target;
      if (domainAllowList) baseParams.domainAllowList = domainAllowList;
      if (networkBlockAll) baseParams.networkBlockAll = true;

      let sandbox;
      try {
        if (snapshot) {
          sandbox = await client.create({ ...baseParams, snapshot }, { timeout: 120 });
        } else if (dockerfilePath && fs.existsSync(dockerfilePath)) {
          const image = Image.fromDockerfile(dockerfilePath);
          sandbox = await client.create(
            {
              ...baseParams,
              image,
              resources: {
                cpu: profile.cpu,
                memory: profile.memoryGb,
                disk: profile.diskGb,
              },
            },
            { timeout: 300 },
          );
        } else {
          sandbox = await client.create(
            {
              ...baseParams,
              image: 'ubuntu:24.04',
              resources: {
                cpu: profile.cpu,
                memory: profile.memoryGb,
                disk: profile.diskGb,
              },
            },
            { timeout: 120 },
          );
        }
      } catch (err) {
        throw translateError(err, 'Could not provision the Linux environment.');
      }

      const ref = sandbox.id;
      const workdir = await getWorkdir(sandbox, ref);

      // Run optional template bootstrap commands inside the sandbox
      const setupCmds = Array.isArray(template?.setup) ? template.setup : [];
      for (const cmd of setupCmds) {
        try {
          await sandbox.process.executeCommand(cmd, workdir, undefined, 30);
        } catch {
          // Template bootstrap is best-effort; environment itself is ready
        }
      }

      return { ref };
    },

    async getState(ref) {
      try {
        const sandbox = await getSandbox(ref);
        await sandbox.refreshData?.();
        return mapDaytonaState(sandbox.state);
      } catch (err) {
        if (err instanceof ProviderError && err.code === 'not_found') return 'missing';
        throw err;
      }
    },

    async startEnvironment(ref) {
      const sandbox = await getSandbox(ref);
      try {
        await sandbox.start(120);
        await sandbox.waitUntilStarted?.(120);
      } catch (err) {
        throw translateError(err, 'Could not start the environment.');
      }
    },

    async stopEnvironment(ref) {
      const sandbox = await getSandbox(ref);
      try {
        await sandbox.stop(60);
      } catch (err) {
        throw translateError(err, 'Could not stop the environment.');
      }
    },

    async deleteEnvironment(ref) {
      const client = await getClient();
      try {
        const sandbox = await client.get(String(ref));
        await client.delete(sandbox, 60, true);
      } catch (err) {
        const translated = translateError(err, 'Could not delete the environment.');
        if (translated.code === 'not_found') return;
        throw translated;
      } finally {
        workdirCache.delete(ref);
      }
    },

    async execute(ref, { command, cwd = '', env: extraEnv, timeoutMs = 30_000 }) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const absCwd = cwd ? toWorkspaceAbsPath(rootDir, cwd) : rootDir;
      const timeoutSec = Math.max(1, Math.ceil(timeoutMs / 1000));
      try {
        const res = await sandbox.process.executeCommand(String(command), absCwd, extraEnv, timeoutSec);
        return {
          exitCode: Number.isFinite(res?.exitCode) ? res.exitCode : 0,
          stdout: String(res?.result ?? res?.artifacts?.stdout ?? ''),
          stderr: '',
        };
      } catch (err) {
        throw translateError(err, 'Command execution failed.');
      }
    },

    async openTerminal(ref, { sessionId, cols = 120, rows = 32, cwd = '', onData, onExit }) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const absCwd = cwd ? toWorkspaceAbsPath(rootDir, cwd) : rootDir;
      try {
        const pty = await sandbox.process.createPty({
          id: sessionId,
          cwd: absCwd,
          envs: { TERM: 'xterm-256color', LANG: 'C.UTF-8' },
          cols,
          rows,
          onData: (chunk) => {
            onData?.(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          },
        });
        await pty.waitForConnection();
        pty.wait().then(
          (res) => onExit?.(res?.exitCode ?? 0),
          () => onExit?.(1),
        );
        return wrapPtyHandle(pty);
      } catch (err) {
        throw translateError(err, 'Could not start a terminal session.');
      }
    },

    async reattachTerminal(ref, { sessionId, cols, rows, onData, onExit }) {
      const sandbox = await getSandbox(ref);
      try {
        const pty = await sandbox.process.connectPty(sessionId, {
          onData: (chunk) => {
            onData?.(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          },
        });
        await pty.waitForConnection();
        if (cols && rows) {
          await pty.resize(cols, rows).catch(() => {});
        }
        pty.wait().then(
          (res) => onExit?.(res?.exitCode ?? 0),
          () => onExit?.(1),
        );
        return wrapPtyHandle(pty);
      } catch {
        return null;
      }
    },

    async listFiles(ref, relPath = '') {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const rel = normalizeRelPath(relPath);
      const abs = toWorkspaceAbsPath(rootDir, rel);
      try {
        const items = await sandbox.fs.listFiles(abs);
        return (items || []).map((f) => ({
          name: f.name,
          path: rel ? `${rel}/${f.name}` : f.name,
          kind: f.isDir ? 'directory' : 'file',
          size: Number(f.size) || 0,
          updatedAt: toEpochMs(f.modifiedAt || f.modTime),
        }));
      } catch (err) {
        throw translateError(err, 'Could not list files in this folder.');
      }
    },

    async statFile(ref, relPath) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const rel = normalizeRelPath(relPath);
      const abs = toWorkspaceAbsPath(rootDir, rel);
      try {
        const f = await sandbox.fs.getFileDetails(abs);
        if (!f) return null;
        return {
          name: f.name || path.posix.basename(rel || '/'),
          path: rel,
          kind: f.isDir ? 'directory' : 'file',
          size: Number(f.size) || 0,
          updatedAt: toEpochMs(f.modifiedAt || f.modTime),
        };
      } catch (err) {
        const translated = translateError(err, 'Could not inspect that file.');
        if (translated.code === 'not_found') return null;
        // Daytona toolbox returns 400/404/500 with "no such file" when missing
        if (/no such file|not found|enoent/i.test(String(err?.message || ''))) return null;
        throw translated;
      }
    },

    async readFile(ref, relPath) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const abs = toWorkspaceAbsPath(rootDir, relPath);
      try {
        const buf = await sandbox.fs.downloadFile(abs);
        return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
      } catch (err) {
        throw translateError(err, 'Could not read that file.');
      }
    },

    async writeFile(ref, relPath, buffer) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const abs = toWorkspaceAbsPath(rootDir, relPath);
      const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
      try {
        await sandbox.fs.uploadFile(data, abs);
      } catch (err) {
        throw translateError(err, 'Could not save that file.');
      }
    },

    async makeDirectory(ref, relPath) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const abs = toWorkspaceAbsPath(rootDir, relPath);
      try {
        await sandbox.fs.createFolder(abs, '755');
      } catch (err) {
        throw translateError(err, 'Could not create that folder.');
      }
    },

    async removePath(ref, relPath) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const abs = toWorkspaceAbsPath(rootDir, relPath);
      try {
        await sandbox.fs.deleteFile(abs, true);
      } catch (err) {
        throw translateError(err, 'Could not delete that item.');
      }
    },

    async renamePath(ref, from, to) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const absFrom = toWorkspaceAbsPath(rootDir, from);
      const absTo = toWorkspaceAbsPath(rootDir, to);
      try {
        await sandbox.fs.moveFiles(absFrom, absTo);
      } catch (err) {
        throw translateError(err, 'Could not rename that item.');
      }
    },

    async searchFiles(ref, relPath, pattern) {
      const sandbox = await getSandbox(ref);
      const rootDir = await getWorkdir(sandbox, ref);
      const abs = toWorkspaceAbsPath(rootDir, relPath || '');
      try {
        const res = await sandbox.fs.searchFiles(abs, String(pattern || '*'));
        const prefix = `${rootDir.replace(/\/+$/, '')}/`;
        return (res?.files || []).map((p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p));
      } catch (err) {
        throw translateError(err, 'Could not search workspace files.');
      }
    },

    async getPreviewUrl(ref, port, { ttlSeconds = limits.previewTtlSeconds } = {}) {
      const sandbox = await getSandbox(ref);
      const ttl = Math.max(60, Math.min(86_400, Number(ttlSeconds) || limits.previewTtlSeconds));
      try {
        const signed = await sandbox.getSignedPreviewUrl(Number(port), ttl);
        return {
          url: signed.url,
          expiresAt: Date.now() + ttl * 1000,
        };
      } catch (err) {
        throw translateError(err, 'Could not create a preview link for that port.');
      }
    },

    async getMetrics(ref) {
      const sandbox = await getSandbox(ref);
      try {
        const m = await sandbox.getMetricsLatest?.();
        if (!m) return null;
        return {
          cpuUsedPct: typeof m.cpuUsedPct === 'number' ? m.cpuUsedPct : undefined,
          memUsedBytes: typeof m.memUsed === 'number' ? m.memUsed : undefined,
          memTotalBytes: typeof m.memTotal === 'number' ? m.memTotal : undefined,
          diskUsedBytes: typeof m.diskUsed === 'number' ? m.diskUsed : undefined,
          diskTotalBytes: typeof m.diskTotal === 'number' ? m.diskTotal : undefined,
        };
      } catch {
        return null;
      }
    },
  };

  return assertExecutionProvider(provider);
}

function wrapPtyHandle(pty) {
  return {
    write(data) {
      return pty.sendInput(data);
    },
    resize(cols, rows) {
      return pty.resize(cols, rows);
    },
    kill() {
      return pty.kill();
    },
    detach() {
      return pty.disconnect();
    },
  };
}
