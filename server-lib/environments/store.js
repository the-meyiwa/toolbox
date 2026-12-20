/* Persistence layer for Development Environments.
   Production uses Supabase REST with SUPABASE_SERVICE_ROLE_KEY (server-side only).
   In-memory store exists strictly for unit tests and local development when Supabase is not set. */

import crypto from 'node:crypto';
import { NotConfiguredError, ProviderError } from './provider.js';

function rowToEnv(r) {
  return {
    id: r.id,
    userId: r.user_id,
    provider: r.provider,
    providerRef: r.provider_environment_id || null,
    name: r.name,
    operatingSystem: r.operating_system || 'ubuntu-24.04',
    template: r.template || 'general',
    profile: r.resource_profile || 'basic',
    status: r.status || 'creating',
    statusDetail: r.status_detail || null,
    createdAt: Date.parse(r.created_at) || Date.now(),
    updatedAt: Date.parse(r.updated_at) || Date.now(),
    lastActiveAt: Date.parse(r.last_active_at) || Date.now(),
    lastStartedAt: r.last_started_at ? Date.parse(r.last_started_at) : null,
  };
}

export function createSupabaseEnvironmentStore({ url, serviceRoleKey }) {
  const baseUrl = String(url || '').replace(/\/+$/, '');
  const key = String(serviceRoleKey || '');

  async function rest(pathname, { method = 'GET', body, prefer } = {}) {
    if (!baseUrl || !key) {
      throw new NotConfiguredError('Server database credentials are not configured (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).');
    }
    const headers = {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;

    const res = await fetch(`${baseUrl}/rest/v1/${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new ProviderError(`Database request failed (${res.status}).`, 'provider_unavailable', text);
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  return {
    mode: 'supabase',

    async listEnvironments(userId) {
      const q = `development_environments?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc`;
      const rows = (await rest(q)) || [];
      return rows.map(rowToEnv);
    },

    async getEnvironment(envId) {
      const q = `development_environments?id=eq.${encodeURIComponent(envId)}&limit=1`;
      const rows = (await rest(q)) || [];
      return rows[0] ? rowToEnv(rows[0]) : null;
    },

    async createEnvironment(rec) {
      const rows = await rest('development_environments', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          id: rec.id,
          user_id: rec.userId,
          provider: rec.provider,
          provider_environment_id: rec.providerRef || null,
          name: rec.name,
          operating_system: rec.operatingSystem || 'ubuntu-24.04',
          template: rec.template,
          resource_profile: rec.profile,
          status: rec.status,
          status_detail: rec.statusDetail || null,
        },
      });
      return rowToEnv(rows[0]);
    },

    async updateEnvironment(envId, patch) {
      const body = {};
      if ('providerRef' in patch) body.provider_environment_id = patch.providerRef;
      if ('status' in patch) body.status = patch.status;
      if ('statusDetail' in patch) body.status_detail = patch.statusDetail;
      if ('name' in patch) body.name = patch.name;
      if ('lastActiveAt' in patch) body.last_active_at = new Date(patch.lastActiveAt).toISOString();
      if ('lastStartedAt' in patch) {
        body.last_started_at = patch.lastStartedAt ? new Date(patch.lastStartedAt).toISOString() : null;
      }
      const rows = await rest(`development_environments?id=eq.${encodeURIComponent(envId)}`, {
        method: 'PATCH',
        prefer: 'return=representation',
        body,
      });
      return rows?.[0] ? rowToEnv(rows[0]) : null;
    },

    async deleteEnvironment(envId) {
      await rest(`development_environments?id=eq.${encodeURIComponent(envId)}`, { method: 'DELETE' });
    },

    async upsertTerminalSession(s) {
      await rest('terminal_sessions?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: {
          id: s.id,
          environment_id: s.environmentId,
          user_id: s.userId,
          provider_session_id: s.providerSessionId,
          name: s.name,
          status: s.status,
          cols: s.cols,
          rows: s.rows,
          cwd: s.cwd,
          exit_code: s.exitCode ?? null,
          last_active_at: new Date(s.lastActiveAt).toISOString(),
          ended_at: s.endedAt ? new Date(s.endedAt).toISOString() : null,
        },
      }).catch(() => {});
    },

    async listTerminalSessions(envId) {
      try {
        const rows =
          (await rest(
            `terminal_sessions?environment_id=eq.${encodeURIComponent(envId)}&status=eq.running&order=created_at.asc`,
          )) || [];
        return rows.map((r) => ({
          id: r.id,
          environmentId: r.environment_id,
          userId: r.user_id,
          providerSessionId: r.provider_session_id || r.id,
          name: r.name || 'Shell',
          status: r.status || 'running',
          cols: Number(r.cols) || 120,
          rows: Number(r.rows) || 32,
          cwd: r.cwd || '/workspace',
          exitCode: r.exit_code ?? null,
          createdAt: Date.parse(r.created_at) || Date.now(),
          lastActiveAt: Date.parse(r.last_active_at) || Date.now(),
        }));
      } catch {
        return [];
      }
    },

    async recordUsage(u) {
      await rest('environment_usage', {
        method: 'POST',
        body: {
          user_id: u.userId,
          environment_id: u.environmentId,
          cpu_usage: u.cpuUsedPct ?? null,
          memory_usage: u.memUsedBytes ?? null,
          storage_usage: u.diskUsedBytes ?? null,
          execution_seconds: u.runningSeconds ?? 0,
          commands_count: u.commands ?? 0,
          bytes_written: u.bytesWritten ?? 0,
        },
      }).catch(() => {});
    },

    async getUsageSummary(envId) {
      const rows = (await rest(`environment_usage?environment_id=eq.${encodeURIComponent(envId)}&select=execution_seconds,commands_count,bytes_written`)) || [];
      return rows.reduce(
        (acc, r) => ({
          runningSeconds: acc.runningSeconds + (Number(r.execution_seconds) || 0),
          commands: acc.commands + (Number(r.commands_count) || 0),
          bytesWritten: acc.bytesWritten + (Number(r.bytes_written) || 0),
        }),
        { runningSeconds: 0, commands: 0, bytesWritten: 0 },
      );
    },

    async recordAudit(entry) {
      await rest('environment_audit_log', {
        method: 'POST',
        body: {
          user_id: entry.userId || null,
          environment_id: entry.environmentId || null,
          action: entry.action,
          outcome: entry.outcome,
          detail: entry.detail ? String(entry.detail).slice(0, 400) : null,
          ip_address: entry.ipAddress || null,
        },
      }).catch(() => {});
    },
  };
}

export function createMemoryEnvironmentStore() {
  const envs = new Map();
  const terminals = new Map();
  const usageByEnv = new Map();
  const auditLog = [];

  return {
    mode: 'memory',
    auditLog,

    async listEnvironments(userId) {
      return Array.from(envs.values())
        .filter((e) => e.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    async getEnvironment(envId) {
      return envs.get(envId) || null;
    },

    async createEnvironment(rec) {
      const now = Date.now();
      const row = {
        id: rec.id || crypto.randomUUID(),
        userId: rec.userId,
        provider: rec.provider,
        providerRef: rec.providerRef || null,
        name: rec.name,
        operatingSystem: rec.operatingSystem || 'ubuntu-24.04',
        template: rec.template || 'general',
        profile: rec.profile || 'basic',
        status: rec.status || 'creating',
        statusDetail: rec.statusDetail || null,
        createdAt: now,
        updatedAt: now,
        lastActiveAt: now,
        lastStartedAt: null,
      };
      envs.set(row.id, row);
      return { ...row };
    },

    async updateEnvironment(envId, patch) {
      const cur = envs.get(envId);
      if (!cur) return null;
      const next = { ...cur, ...patch, updatedAt: Date.now() };
      envs.set(envId, next);
      return { ...next };
    },

    async deleteEnvironment(envId) {
      envs.delete(envId);
      usageByEnv.delete(envId);
      for (const [k, v] of terminals) {
        if (v.environmentId === envId) terminals.delete(k);
      }
    },

    async upsertTerminalSession(s) {
      terminals.set(s.id, { ...s });
    },

    async listTerminalSessions(envId) {
      return Array.from(terminals.values()).filter(
        (s) => s.environmentId === envId && s.status === 'running',
      );
    },

    async recordUsage(u) {
      const cur = usageByEnv.get(u.environmentId) || { runningSeconds: 0, commands: 0, bytesWritten: 0 };
      cur.runningSeconds += Number(u.runningSeconds) || 0;
      cur.commands += Number(u.commands) || 0;
      cur.bytesWritten += Number(u.bytesWritten) || 0;
      usageByEnv.set(u.environmentId, cur);
    },

    async getUsageSummary(envId) {
      return { ...(usageByEnv.get(envId) || { runningSeconds: 0, commands: 0, bytesWritten: 0 }) };
    },

    async recordAudit(entry) {
      auditLog.push({ ...entry, createdAt: Date.now() });
      if (auditLog.length > 1000) auditLog.shift();
    },
  };
}
