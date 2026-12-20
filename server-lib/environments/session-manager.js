/* Environment & Terminal Session Manager.
   Enforces ownership, quotas, rate limits, short-lived single-use WS tickets,
   file ETag concurrency, preview port allowlisting, usage tracking, and audit logging. */

import crypto from 'node:crypto';
import {
  assertExecutionProvider,
  normalizeRelPath,
  ProviderError,
} from './provider.js';
import {
  listProfiles,
  listTemplates,
  readLimits,
  resolveProfile,
  resolveTemplate,
} from './profiles.js';

const SCROLLBACK_LIMIT_BYTES = 64 * 1024;
// Never allow user preview links to Daytona internal daemon/control ports
const BLOCKED_PREVIEW_PORTS = new Set([22, 2280, 22222, 33333]);

function computeEtag(buf) {
  return `"${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24)}"`;
}

function isLikelyText(buf) {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i += 1) {
    if (sample[i] === 0) return false;
  }
  return true;
}

export function toPublicEnvironment(env) {
  return {
    id: env.id,
    name: env.name,
    template: env.template,
    profile: env.profile,
    status: env.status,
    statusDetail: env.statusDetail || null,
    provider: env.provider,
    createdAt: env.createdAt,
    updatedAt: env.updatedAt,
    lastActiveAt: env.lastActiveAt,
    lastStartedAt: env.lastStartedAt || null,
  };
}

export function toPublicTerminal(session) {
  return {
    id: session.id,
    name: session.name,
    status: session.status,
    cols: session.cols,
    rows: session.rows,
    exitCode: session.exitCode,
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    attachedClients: session.attachedClients.size,
    cwd: session.cwd,
  };
}

export class EnvironmentManager {
  constructor({ provider, store, limits = readLimits() }) {
    this.provider = assertExecutionProvider(provider);
    this.store = store;
    this.limits = limits;

    /** @type {Map<string, Map<string, any>>} envId -> (sessionId -> session) */
    this.terminalsByEnv = new Map();
    /** @type {Map<string, { userId: string, envId: string, sessionId: string, expiresAt: number }>} */
    this.wsTickets = new Map();
    /** @type {Map<string, Array<{ port: number, url: string, expiresAt: number }>>} */
    this.previewsByEnv = new Map();
    /** @type {Map<string, number[]>} userId -> timestamps */
    this.rateBuckets = new Map();
    /** @type {Map<string, number[]>} userId -> env create timestamps */
    this.createBuckets = new Map();
    /** @type {Map<string, Promise<void>>} */
    this.inflightCreates = new Map();
    /** @type {Set<string>} */
    this.deletedDuringCreate = new Set();
    /** @type {Map<string, number>} */
    this.lastStateSyncAt = new Map();
  }

  getConfig() {
    const desc = this.provider.describe();
    return {
      provider: desc.id,
      available: desc.available,
      reason: desc.reason || null,
      profiles: listProfiles(),
      templates: listTemplates(),
      limits: {
        maxEnvironments: this.limits.maxEnvironmentsPerUser,
        maxRunning: this.limits.maxRunningPerUser,
        maxTerminals: this.limits.maxTerminalsPerEnvironment,
        idleStopMinutes: this.limits.idleStopMinutes,
      },
    };
  }

  checkRateLimit(userId, bucketMap = this.rateBuckets, limit = this.limits.requestsPerMinute, windowMs = 60_000) {
    const now = Date.now();
    const list = (bucketMap.get(userId) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= limit) {
      throw new ProviderError('Too many requests. Please wait a moment and try again.', 'rate_limited');
    }
    list.push(now);
    bucketMap.set(userId, list);
  }

  async requireOwnedEnvironment(userId, envId, { action = 'access', ipAddress = null } = {}) {
    const env = await this.store.getEnvironment(String(envId));
    if (!env) {
      throw new ProviderError('This environment was not found.', 'not_found');
    }
    if (env.userId !== userId) {
      await this.store.recordAudit({
        userId,
        environmentId: env.id,
        action,
        outcome: 'denied',
        detail: 'ownership_mismatch',
        ipAddress,
      });
      throw new ProviderError('You do not have access to this environment.', 'forbidden');
    }
    return env;
  }

  async requireRunningEnvironment(userId, envId, opts) {
    const env = await this.requireOwnedEnvironment(userId, envId, opts);
    if (env.status !== 'running' || !env.providerRef) {
      throw new ProviderError('Start this environment before using it.', 'not_running');
    }
    return env;
  }

  async listEnvironments(userId) {
    this.checkRateLimit(userId);
    const envs = await this.store.listEnvironments(userId);
    const now = Date.now();
    const reconciled = await Promise.all(
      envs.map(async (env) => {
        if (
          !env.providerRef ||
          env.status === 'creating' ||
          env.status === 'deleting' ||
          now - (this.lastStateSyncAt.get(env.id) || 0) < 10_000
        ) {
          return env;
        }
        this.lastStateSyncAt.set(env.id, now);
        try {
          const live = await this.provider.getState(env.providerRef);
          if (live === 'missing' && env.status !== 'error') {
            return (
              (await this.store.updateEnvironment(env.id, {
                status: 'error',
                statusDetail: 'The underlying sandbox is no longer present.',
              })) || env
            );
          }
          if (live !== 'missing' && live !== env.status) {
            return (
              (await this.store.updateEnvironment(env.id, {
                status: live,
                statusDetail: null,
                ...(live === 'running' && !env.lastStartedAt ? { lastStartedAt: now } : {}),
                ...(live === 'stopped' ? { lastStartedAt: null } : {}),
              })) || env
            );
          }
        } catch {
          /* keep last known state on momentary provider error */
        }
        return env;
      }),
    );
    return reconciled.map(toPublicEnvironment);
  }

  async getEnvironment(userId, envId, { syncState = true, ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    let env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.get', ipAddress });
    if (syncState && env.providerRef && env.status !== 'creating' && env.status !== 'deleting') {
      try {
        const live = await this.provider.getState(env.providerRef);
        if (live === 'missing') {
          env = (await this.store.updateEnvironment(env.id, {
            status: 'error',
            statusDetail: 'The underlying sandbox is no longer present.',
          })) || env;
        } else if (live !== env.status) {
          env = (await this.store.updateEnvironment(env.id, {
            status: live,
            statusDetail: null,
            ...(live === 'running' && !env.lastStartedAt ? { lastStartedAt: Date.now() } : {}),
          })) || env;
        }
      } catch {
        // Keep last known state if provider status poll momentarily fails
      }
    }
    return toPublicEnvironment(env);
  }

  async createEnvironment(userId, { name, template = 'general', profile = 'basic' } = {}, { ipAddress = null, waitForReady = false } = {}) {
    this.checkRateLimit(userId);
    this.checkRateLimit(userId, this.createBuckets, this.limits.createsPerHour, 3_600_000);

    const desc = this.provider.describe();
    if (!desc.available) {
      throw new ProviderError(desc.reason || 'Development environments are not configured.', 'provider_not_configured');
    }

    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      throw new ProviderError('Environment name must be between 1 and 80 characters.', 'invalid_request');
    }
    const resolvedTemplate = resolveTemplate(template);
    if (!resolvedTemplate) {
      throw new ProviderError('Select a valid environment template.', 'invalid_request');
    }
    const resolvedProfile = resolveProfile(profile);
    if (!resolvedProfile) {
      throw new ProviderError('Select a valid resource profile.', 'invalid_request');
    }

    const existing = await this.store.listEnvironments(userId);
    if (existing.length >= this.limits.maxEnvironmentsPerUser) {
      throw new ProviderError(
        `You have reached the limit of ${this.limits.maxEnvironmentsPerUser} environments. Delete an unused environment first.`,
        'quota_exceeded',
      );
    }
    const runningCount = existing.filter((e) => e.status === 'running' || e.status === 'creating' || e.status === 'starting').length;
    if (runningCount >= this.limits.maxRunningPerUser) {
      throw new ProviderError(
        `You can have at most ${this.limits.maxRunningPerUser} active environment(s) at a time. Stop another environment first.`,
        'quota_exceeded',
      );
    }

    const envId = crypto.randomUUID();
    const record = await this.store.createEnvironment({
      id: envId,
      userId,
      provider: this.provider.id,
      providerRef: null,
      name: cleanName,
      operatingSystem: 'ubuntu-24.04',
      template: resolvedTemplate.id,
      profile: resolvedProfile.id,
      status: 'creating',
      statusDetail: 'Provisioning isolated Linux environment...',
    });

    await this.store.recordAudit({
      userId,
      environmentId: envId,
      action: 'env.create',
      outcome: 'allowed',
      detail: `${resolvedTemplate.id}/${resolvedProfile.id}`,
      ipAddress,
    });

    const job = (async () => {
      try {
        const { ref } = await this.provider.createEnvironment({
          envId,
          ownerId: userId,
          name: cleanName,
          profile: resolvedProfile,
          template: resolvedTemplate,
        });
        if (this.deletedDuringCreate.has(envId)) {
          this.deletedDuringCreate.delete(envId);
          await this.provider.deleteEnvironment(ref).catch(() => {});
          return;
        }
        const now = Date.now();
        await this.store.updateEnvironment(envId, {
          providerRef: ref,
          status: 'running',
          statusDetail: null,
          lastActiveAt: now,
          lastStartedAt: now,
        });
      } catch (err) {
        if (this.deletedDuringCreate.has(envId)) {
          this.deletedDuringCreate.delete(envId);
          return;
        }
        const msg = err instanceof ProviderError ? err.message : 'Provisioning failed.';
        await this.store.updateEnvironment(envId, {
          status: 'error',
          statusDetail: msg,
        });
        await this.store.recordAudit({
          userId,
          environmentId: envId,
          action: 'env.create',
          outcome: 'error',
          detail: msg,
          ipAddress,
        });
      } finally {
        this.inflightCreates.delete(envId);
      }
    })();

    this.inflightCreates.set(envId, job);
    if (waitForReady) {
      await job;
      const refreshed = await this.store.getEnvironment(envId);
      return toPublicEnvironment(refreshed || record);
    }
    return toPublicEnvironment(record);
  }

  async startEnvironment(userId, envId, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.start', ipAddress });
    if (env.status === 'running') return toPublicEnvironment(env);
    if (!env.providerRef) {
      throw new ProviderError('This environment cannot be started because provisioning did not complete.', 'invalid_request');
    }

    const all = await this.store.listEnvironments(userId);
    const otherRunning = all.filter((e) => e.id !== env.id && (e.status === 'running' || e.status === 'starting')).length;
    if (otherRunning >= this.limits.maxRunningPerUser) {
      throw new ProviderError(
        `You can have at most ${this.limits.maxRunningPerUser} running environment(s) at a time. Stop another environment first.`,
        'quota_exceeded',
      );
    }

    await this.store.updateEnvironment(env.id, { status: 'starting', statusDetail: 'Starting environment...' });
    try {
      await this.provider.startEnvironment(env.providerRef);
      const now = Date.now();
      const updated = await this.store.updateEnvironment(env.id, {
        status: 'running',
        statusDetail: null,
        lastActiveAt: now,
        lastStartedAt: now,
      });
      await this.store.recordAudit({ userId, environmentId: env.id, action: 'env.start', outcome: 'allowed', ipAddress });
      return toPublicEnvironment(updated || env);
    } catch (err) {
      const msg = err instanceof ProviderError ? err.message : 'Could not start the environment.';
      await this.store.updateEnvironment(env.id, { status: 'error', statusDetail: msg });
      throw err instanceof ProviderError ? err : new ProviderError(msg, 'provider_unavailable', err);
    }
  }

  async stopEnvironment(userId, envId, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.stop', ipAddress });
    if (env.status === 'stopped') return toPublicEnvironment(env);

    await this.closeAllTerminalsForEnv(env.id);
    this.previewsByEnv.delete(env.id);

    if (env.providerRef) {
      await this.store.updateEnvironment(env.id, { status: 'stopping', statusDetail: 'Stopping environment...' });
      try {
        await this.provider.stopEnvironment(env.providerRef);
      } catch (err) {
        const msg = err instanceof ProviderError ? err.message : 'Could not stop the environment.';
        await this.store.updateEnvironment(env.id, { status: 'error', statusDetail: msg });
        throw err instanceof ProviderError ? err : new ProviderError(msg, 'provider_unavailable', err);
      }
    }

    const elapsedSec = env.lastStartedAt ? Math.max(0, Math.round((Date.now() - env.lastStartedAt) / 1000)) : 0;
    if (elapsedSec > 0) {
      await this.store.recordUsage({ userId, environmentId: env.id, runningSeconds: elapsedSec });
    }

    const updated = await this.store.updateEnvironment(env.id, {
      status: 'stopped',
      statusDetail: null,
      lastStartedAt: null,
    });
    await this.store.recordAudit({ userId, environmentId: env.id, action: 'env.stop', outcome: 'allowed', ipAddress });
    return toPublicEnvironment(updated || env);
  }

  async restartEnvironment(userId, envId, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.restart', ipAddress });
    if (!env.providerRef) {
      throw new ProviderError('This environment cannot be restarted because provisioning did not complete.', 'invalid_request');
    }
    if (env.status === 'running') {
      await this.stopEnvironment(userId, envId, { ipAddress });
    }
    return this.startEnvironment(userId, envId, { ipAddress });
  }

  async renameEnvironment(userId, envId, name, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      throw new ProviderError('Environment name must be between 1 and 80 characters.', 'invalid_request');
    }
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.rename', ipAddress });
    const updated = await this.store.updateEnvironment(env.id, { name: cleanName });
    await this.store.recordAudit({ userId, environmentId: env.id, action: 'env.rename', outcome: 'allowed', detail: cleanName, ipAddress });
    return toPublicEnvironment(updated || { ...env, name: cleanName });
  }

  async deleteEnvironment(userId, envId, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'env.delete', ipAddress });
    await this.closeAllTerminalsForEnv(env.id);
    this.previewsByEnv.delete(env.id);
    this.lastStateSyncAt.delete(env.id);

    if (this.inflightCreates.has(env.id)) {
      this.deletedDuringCreate.add(env.id);
    }

    await this.store.updateEnvironment(env.id, { status: 'deleting', statusDetail: 'Deleting environment...' });
    if (env.providerRef) {
      try {
        await this.provider.deleteEnvironment(env.providerRef);
      } catch (err) {
        const state = await this.provider.getState(env.providerRef).catch(() => 'missing');
        if (state !== 'missing') {
          const msg = err instanceof ProviderError ? err.message : 'Could not delete the environment.';
          await this.store.updateEnvironment(env.id, { status: 'error', statusDetail: msg });
          throw err instanceof ProviderError ? err : new ProviderError(msg, 'provider_unavailable', err);
        }
      }
    }
    await this.store.recordAudit({ userId, environmentId: env.id, action: 'env.delete', outcome: 'allowed', ipAddress });
    await this.store.deleteEnvironment(env.id);
  }

  // --- Terminal sessions ---

  getEnvTerminalsMap(envId) {
    let map = this.terminalsByEnv.get(envId);
    if (!map) {
      map = new Map();
      this.terminalsByEnv.set(envId, map);
    }
    return map;
  }

  async tryReattachStoredTerminals(env) {
    if (
      !env.providerRef ||
      env.status !== 'running' ||
      typeof this.provider.reattachTerminal !== 'function' ||
      typeof this.store.listTerminalSessions !== 'function'
    ) {
      return;
    }
    const map = this.getEnvTerminalsMap(env.id);
    if (map.size > 0) return;
    const stored = await this.store.listTerminalSessions(env.id).catch(() => []);
    for (const row of stored) {
      if (map.has(row.id)) continue;
      const session = {
        id: row.id,
        environmentId: env.id,
        userId: row.userId,
        providerRef: env.providerRef,
        providerSessionId: row.providerSessionId || row.id,
        name: row.name || 'Shell',
        status: 'running',
        cols: row.cols || 120,
        rows: row.rows || 32,
        exitCode: null,
        createdAt: row.createdAt || Date.now(),
        lastActiveAt: row.lastActiveAt || Date.now(),
        cwd: row.cwd || '/workspace',
        attachedClients: new Set(),
        scrollback: Buffer.alloc(0),
        handle: null,
      };
      try {
        const handle = await this.provider.reattachTerminal(env.providerRef, {
          sessionId: session.providerSessionId,
          onData: (chunk) => this.handleTerminalOutput(session, chunk),
          onExit: (code) => this.handleTerminalExit(session, code),
        });
        if (handle) {
          session.handle = handle;
          map.set(session.id, session);
        } else {
          await this.store.upsertTerminalSession({ ...session, status: 'exited', endedAt: Date.now() });
        }
      } catch {
        await this.store.upsertTerminalSession({ ...session, status: 'exited', endedAt: Date.now() });
      }
    }
  }

  async listTerminals(userId, envId) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'terminal.list' });
    await this.tryReattachStoredTerminals(env);
    const map = this.terminalsByEnv.get(envId);
    if (!map) return [];
    return Array.from(map.values()).map(toPublicTerminal);
  }

  async createTerminal(userId, envId, { name, cols = 120, rows = 32, cwd = '' } = {}, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'terminal.create', ipAddress });
    const map = this.getEnvTerminalsMap(env.id);
    const activeCount = Array.from(map.values()).filter((s) => s.status === 'running').length;
    if (activeCount >= this.limits.maxTerminalsPerEnvironment) {
      throw new ProviderError(
        `Maximum of ${this.limits.maxTerminalsPerEnvironment} open terminal sessions per environment.`,
        'quota_exceeded',
      );
    }

    const sessionId = crypto.randomUUID();
    const safeCols = Math.max(20, Math.min(400, Number(cols) || 120));
    const safeRows = Math.max(8, Math.min(200, Number(rows) || 32));
    const safeCwd = cwd ? normalizeRelPath(cwd) : '';
    const now = Date.now();

    const session = {
      id: sessionId,
      environmentId: env.id,
      userId,
      providerRef: env.providerRef,
      providerSessionId: sessionId,
      name: String(name || `Shell ${map.size + 1}`).slice(0, 64),
      status: 'running',
      cols: safeCols,
      rows: safeRows,
      exitCode: null,
      createdAt: now,
      lastActiveAt: now,
      cwd: safeCwd ? `/workspace/${safeCwd}` : '/workspace',
      attachedClients: new Set(),
      scrollback: Buffer.alloc(0),
      handle: null,
    };

    const handle = await this.provider.openTerminal(env.providerRef, {
      sessionId,
      cols: safeCols,
      rows: safeRows,
      cwd: safeCwd,
      onData: (chunk) => this.handleTerminalOutput(session, chunk),
      onExit: (code) => this.handleTerminalExit(session, code),
    });

    session.handle = handle;
    map.set(sessionId, session);

    await this.store.upsertTerminalSession(session);
    await this.store.updateEnvironment(env.id, { lastActiveAt: now });
    await this.store.recordAudit({ userId, environmentId: env.id, action: 'terminal.create', outcome: 'allowed', ipAddress });
    return toPublicTerminal(session);
  }

  handleTerminalOutput(session, chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (!buf.length) return;
    session.lastActiveAt = Date.now();
    const combined = Buffer.concat([session.scrollback, buf]);
    session.scrollback = combined.length > SCROLLBACK_LIMIT_BYTES
      ? combined.subarray(combined.length - SCROLLBACK_LIMIT_BYTES)
      : combined;

    const frame = JSON.stringify({ type: 'output', data: buf.toString('base64') });
    for (const ws of session.attachedClients) {
      if (ws.readyState === 1) {
        try { ws.send(frame); } catch { /* ignore broken socket */ }
      }
    }
  }

  handleTerminalExit(session, code) {
    if (session.status === 'exited') return;
    session.status = 'exited';
    session.exitCode = Number.isFinite(code) ? code : 0;
    session.endedAt = Date.now();
    const frame = JSON.stringify({ type: 'exit', code: session.exitCode });
    for (const ws of session.attachedClients) {
      if (ws.readyState === 1) {
        try { ws.send(frame); } catch { /* ignore */ }
      }
    }
    this.store.upsertTerminalSession(session).catch(() => {});
  }

  async deleteTerminal(userId, envId, sessionId) {
    this.checkRateLimit(userId);
    await this.requireOwnedEnvironment(userId, envId, { action: 'terminal.delete' });
    const map = this.terminalsByEnv.get(envId);
    const session = map?.get(sessionId);
    if (!session) throw new ProviderError('Terminal session not found.', 'not_found');
    try { await session.handle?.kill?.(); } catch { /* ignore */ }
    for (const ws of session.attachedClients) {
      try { ws.close(1000, 'Terminal closed'); } catch { /* ignore */ }
    }
    session.attachedClients.clear();
    session.status = 'exited';
    session.endedAt = Date.now();
    await this.store.upsertTerminalSession(session).catch(() => {});
    map.delete(sessionId);
  }

  async closeAllTerminalsForEnv(envId) {
    const map = this.terminalsByEnv.get(envId);
    if (!map) return;
    for (const session of map.values()) {
      try { await session.handle?.kill?.(); } catch { /* ignore */ }
      for (const ws of session.attachedClients) {
        try { ws.close(1001, 'Environment stopped'); } catch { /* ignore */ }
      }
      session.attachedClients.clear();
    }
    this.terminalsByEnv.delete(envId);
  }

  async issueWsTicket(userId, envId, sessionId) {
    this.checkRateLimit(userId);
    await this.requireRunningEnvironment(userId, envId, { action: 'terminal.ticket' });
    const map = this.terminalsByEnv.get(envId);
    const session = map?.get(sessionId);
    if (!session) throw new ProviderError('Terminal session not found.', 'not_found');

    const ticket = crypto.randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + this.limits.wsTicketTtlMs;
    this.wsTickets.set(ticket, { userId, envId, sessionId, expiresAt });

    // Prune expired tickets
    const now = Date.now();
    for (const [k, v] of this.wsTickets) {
      if (v.expiresAt <= now) this.wsTickets.delete(k);
    }
    return { ticket, expiresAt };
  }

  consumeWsTicket(ticket) {
    if (!ticket) return null;
    const entry = this.wsTickets.get(ticket);
    if (!entry) return null;
    this.wsTickets.delete(ticket); // single-use
    if (entry.expiresAt <= Date.now()) return null;
    const session = this.terminalsByEnv.get(entry.envId)?.get(entry.sessionId);
    if (!session || session.userId !== entry.userId) return null;
    return session;
  }

  sendTerminalError(session, message) {
    if (!session?.attachedClients) return;
    const frame = JSON.stringify({ type: 'error', message: String(message || 'Terminal operation failed.') });
    for (const ws of session.attachedClients) {
      if (ws.readyState === 1) {
        try { ws.send(frame); } catch { /* ignore */ }
      }
    }
  }

  writeTerminalInput(session, data) {
    if (!session || session.status !== 'running' || !session.handle) return;
    session.lastActiveAt = Date.now();
    Promise.resolve(session.handle.write(String(data))).catch((err) => {
      this.sendTerminalError(session, err?.message || 'Failed to send input to terminal.');
    });
  }

  resizeTerminal(session, cols, rows) {
    if (!session || session.status !== 'running' || !session.handle) return;
    const c = Math.max(20, Math.min(400, Number(cols) || session.cols));
    const r = Math.max(8, Math.min(200, Number(rows) || session.rows));
    session.cols = c;
    session.rows = r;
    Promise.resolve(session.handle.resize(c, r)).catch((err) => {
      this.sendTerminalError(session, err?.message || 'Failed to resize terminal.');
    });
  }

  signalTerminal(session, sig) {
    if (!session || session.status !== 'running' || !session.handle) return;
    if (sig === 'SIGINT') this.writeTerminalInput(session, '\x03');
    else if (sig === 'SIGHUP' || sig === 'SIGTERM') {
      Promise.resolve(session.handle.kill()).catch((err) => {
        this.sendTerminalError(session, err?.message || 'Failed to signal terminal.');
      });
    }
  }

  // --- Process execution ---

  async executeCommand(userId, envId, { command, cwd = '', timeoutMs = 30_000 } = {}, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'process.exec', ipAddress });
    const cmd = String(command || '').trim();
    if (!cmd) throw new ProviderError('Command must not be empty.', 'invalid_request');
    const safeCwd = cwd ? normalizeRelPath(cwd) : '';
    const clampedTimeout = Math.max(1000, Math.min(this.limits.execTimeoutMaxMs, Number(timeoutMs) || 30_000));

    const start = Date.now();
    const res = await this.provider.execute(env.providerRef, {
      command: cmd,
      cwd: safeCwd,
      timeoutMs: clampedTimeout,
    });
    const durationMs = Date.now() - start;

    await this.store.updateEnvironment(env.id, { lastActiveAt: Date.now() });
    await this.store.recordUsage({ userId, environmentId: env.id, commands: 1 });
    await this.store.recordAudit({
      userId,
      environmentId: env.id,
      action: 'process.exec',
      outcome: 'allowed',
      detail: cmd.slice(0, 120),
      ipAddress,
    });

    return {
      exitCode: res.exitCode,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs,
      cwd: safeCwd ? `/workspace/${safeCwd}` : '/workspace',
    };
  }

  // --- Filesystem ---

  async listFiles(userId, envId, relPath = '') {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.list' });
    const rel = normalizeRelPath(relPath);
    return this.provider.listFiles(env.providerRef, rel);
  }

  async statFile(userId, envId, relPath) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.stat' });
    const rel = normalizeRelPath(relPath);
    const info = await this.provider.statFile(env.providerRef, rel);
    if (!info) throw new ProviderError('File not found.', 'not_found');
    return info;
  }

  async readFile(userId, envId, relPath) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.read' });
    const rel = normalizeRelPath(relPath);
    if (!rel) throw new ProviderError('Specify a file path.', 'invalid_request');
    const [buf, stat] = await Promise.all([
      this.provider.readFile(env.providerRef, rel),
      this.provider.statFile(env.providerRef, rel).catch(() => null),
    ]);
    const text = isLikelyText(buf);
    return {
      path: rel,
      content: text ? buf.toString('utf8') : buf.toString('base64'),
      encoding: text ? 'utf8' : 'base64',
      size: buf.length,
      updatedAt: stat?.updatedAt || Date.now(),
      etag: computeEtag(buf),
    };
  }

  async downloadFileRaw(userId, envId, relPath) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.download' });
    const rel = normalizeRelPath(relPath);
    if (!rel) throw new ProviderError('Specify a file path.', 'invalid_request');
    const buffer = await this.provider.readFile(env.providerRef, rel);
    return { path: rel, buffer };
  }

  async writeFile(userId, envId, { path: relPath, content = '', kind = 'file', ifMatch, contentBase64 } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.write' });
    const rel = normalizeRelPath(relPath);
    if (!rel) throw new ProviderError('Specify a valid path.', 'invalid_request');

    if (kind === 'directory') {
      await this.provider.makeDirectory(env.providerRef, rel);
      const stat = await this.provider.statFile(env.providerRef, rel).catch(() => null);
      return {
        name: stat?.name || rel.split('/').pop(),
        path: rel,
        kind: 'directory',
        size: 0,
        updatedAt: stat?.updatedAt || Date.now(),
        etag: null,
      };
    }

    const buf = typeof contentBase64 === 'string'
      ? Buffer.from(contentBase64, 'base64')
      : Buffer.from(String(content), 'utf8');

    if (buf.length > this.limits.maxFileBytes) {
      throw new ProviderError(
        `File exceeds maximum size of ${Math.round(this.limits.maxFileBytes / (1024 * 1024))} MB.`,
        'invalid_request',
      );
    }

    if (ifMatch) {
      let existingBuf = null;
      try {
        existingBuf = await this.provider.readFile(env.providerRef, rel);
      } catch {
        existingBuf = null;
      }
      if (existingBuf !== null) {
        const currentEtag = computeEtag(existingBuf);
        if (currentEtag !== ifMatch) {
          throw new ProviderError(
            'This file was modified elsewhere since you opened it.',
            'conflict',
          );
        }
      }
    }

    await this.provider.writeFile(env.providerRef, rel, buf);
    const now = Date.now();
    await this.store.updateEnvironment(env.id, { lastActiveAt: now });
    await this.store.recordUsage({ userId, environmentId: env.id, bytesWritten: buf.length });

    return {
      name: rel.split('/').pop(),
      path: rel,
      kind: 'file',
      size: buf.length,
      updatedAt: now,
      etag: computeEtag(buf),
    };
  }

  async renamePath(userId, envId, from, to) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.rename' });
    const relFrom = normalizeRelPath(from);
    const relTo = normalizeRelPath(to);
    if (!relFrom || !relTo) throw new ProviderError('Specify both source and destination paths.', 'invalid_request');
    await this.provider.renamePath(env.providerRef, relFrom, relTo);
  }

  async removePath(userId, envId, relPath) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.delete' });
    const rel = normalizeRelPath(relPath);
    if (!rel) throw new ProviderError('Cannot delete the workspace root.', 'invalid_request');
    await this.provider.removePath(env.providerRef, rel);
  }

  async searchFiles(userId, envId, { q = '*', path: relPath = '' } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'files.search' });
    const rel = normalizeRelPath(relPath);
    const pattern = String(q || '*').trim() || '*';
    return this.provider.searchFiles(env.providerRef, rel, pattern);
  }

  // --- Previews ---

  async listPreviews(userId, envId) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'previews.list' });
    const now = Date.now();
    const cached = (this.previewsByEnv.get(env.id) || []).filter((p) => p.expiresAt > now);
    this.previewsByEnv.set(env.id, cached);

    let detectedPorts = [];
    try {
      const res = await this.provider.execute(env.providerRef, {
        command: `ss -tlnH 2>/dev/null | awk '{print $4}' | sed -E 's/.*:([0-9]+)$/\\1/' | sort -nu`,
        timeoutMs: 5000,
      });
      if (res.exitCode === 0 && res.stdout) {
        detectedPorts = res.stdout
          .split(/\r?\n/)
          .map((line) => Number.parseInt(line.trim(), 10))
          .filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535 && !BLOCKED_PREVIEW_PORTS.has(p));
      }
    } catch {
      detectedPorts = [];
    }

    return { previews: cached, detectedPorts };
  }

  async createPreview(userId, envId, port, { ipAddress = null } = {}) {
    this.checkRateLimit(userId);
    const env = await this.requireRunningEnvironment(userId, envId, { action: 'previews.create', ipAddress });
    const p = Number.parseInt(String(port), 10);
    if (!Number.isInteger(p) || p < 1024 || p > 65535 || BLOCKED_PREVIEW_PORTS.has(p)) {
      throw new ProviderError('Enter a valid development server port between 1024 and 65535.', 'invalid_request');
    }
    const { url, expiresAt } = await this.provider.getPreviewUrl(env.providerRef, p, {
      ttlSeconds: this.limits.previewTtlSeconds,
    });
    const entry = { port: p, url, expiresAt };
    const now = Date.now();
    const existing = (this.previewsByEnv.get(env.id) || []).filter((item) => item.port !== p && item.expiresAt > now);
    existing.push(entry);
    this.previewsByEnv.set(env.id, existing);

    await this.store.recordAudit({
      userId,
      environmentId: env.id,
      action: 'previews.create',
      outcome: 'allowed',
      detail: `port:${p}`,
      ipAddress,
    });
    return entry;
  }

  // --- Usage ---

  async getUsage(userId, envId) {
    this.checkRateLimit(userId);
    const env = await this.requireOwnedEnvironment(userId, envId, { action: 'usage.get' });
    const stored = await this.store.getUsageSummary(env.id);
    const liveSeconds = env.status === 'running' && env.lastStartedAt
      ? Math.max(0, Math.round((Date.now() - env.lastStartedAt) / 1000))
      : 0;
    const terminalSessions = this.terminalsByEnv.get(env.id)?.size || 0;
    let metrics = null;
    if (env.status === 'running' && env.providerRef) {
      metrics = await this.provider.getMetrics(env.providerRef).catch(() => null);
    }
    return {
      usage: {
        runningSeconds: (stored.runningSeconds || 0) + liveSeconds,
        commands: stored.commands || 0,
        terminalSessions,
        bytesWritten: stored.bytesWritten || 0,
      },
      metrics,
    };
  }
}
