import { describe, expect, it } from 'vitest';
import { EnvironmentManager } from '../../server-lib/environments/session-manager.js';
import { createMemoryEnvironmentStore } from '../../server-lib/environments/store.js';
import { createDaytonaProvider } from '../../server-lib/environments/daytona-provider.js';
import { normalizeRelPath, ProviderError } from '../../server-lib/environments/provider.js';
import { listProfiles, listTemplates, readLimits } from '../../server-lib/environments/profiles.js';

/** Minimal in-memory provider stub for testing EnvironmentManager security, quotas, tickets & ETag logic. */
function makeStubProvider() {
  const sandboxes = new Map<string, { state: string; files: Map<string, Buffer> }>();
  let seq = 0;

  return {
    id: 'stub',
    describe: () => ({ id: 'stub', label: 'Stub', available: true, reason: null }),
    capabilities: () => ({
      persistentStorage: true,
      terminal: true,
      files: true,
      previews: true,
      metrics: true,
      networkPolicy: false,
    }),
    async createEnvironment() {
      const ref = `sb-${++seq}`;
      sandboxes.set(ref, { state: 'running', files: new Map() });
      return { ref };
    },
    async getState(ref: string) {
      return sandboxes.get(ref)?.state || 'missing';
    },
    async startEnvironment(ref: string) {
      const sb = sandboxes.get(ref);
      if (sb) sb.state = 'running';
    },
    async stopEnvironment(ref: string) {
      const sb = sandboxes.get(ref);
      if (sb) sb.state = 'stopped';
    },
    async deleteEnvironment(ref: string) {
      sandboxes.delete(ref);
    },
    async execute(_ref: string, { command }: { command: string }) {
      return { exitCode: 0, stdout: `ran:${command}`, stderr: '' };
    },
    async openTerminal() {
      return {
        write() {},
        resize() {},
        kill() {},
        detach() {},
      };
    },
    async reattachTerminal() {
      return null;
    },
    async listFiles(ref: string) {
      const sb = sandboxes.get(ref);
      if (!sb) return [];
      return Array.from(sb.files.entries()).map(([p, buf]) => ({
        name: p.split('/').pop() || p,
        path: p,
        kind: 'file',
        size: buf.length,
        updatedAt: Date.now(),
      }));
    },
    async statFile(ref: string, relPath: string) {
      const buf = sandboxes.get(ref)?.files.get(relPath);
      if (!buf) return null;
      return { name: relPath.split('/').pop() || relPath, path: relPath, kind: 'file', size: buf.length, updatedAt: Date.now() };
    },
    async readFile(ref: string, relPath: string) {
      const buf = sandboxes.get(ref)?.files.get(relPath);
      if (!buf) throw new ProviderError('File not found', 'not_found');
      return buf;
    },
    async writeFile(ref: string, relPath: string, buf: Buffer) {
      sandboxes.get(ref)?.files.set(relPath, Buffer.from(buf));
    },
    async makeDirectory() {},
    async removePath(ref: string, relPath: string) {
      sandboxes.get(ref)?.files.delete(relPath);
    },
    async renamePath(ref: string, from: string, to: string) {
      const sb = sandboxes.get(ref);
      if (!sb) return;
      const buf = sb.files.get(from);
      if (buf) {
        sb.files.set(to, buf);
        sb.files.delete(from);
      }
    },
    async searchFiles(ref: string) {
      return Array.from(sandboxes.get(ref)?.files.keys() || []);
    },
    async getPreviewUrl(ref: string, port: number, { ttlSeconds }: { ttlSeconds: number }) {
      return { url: `https://preview.example/${ref}/${port}?signed=1`, expiresAt: Date.now() + ttlSeconds * 1000 };
    },
    async getMetrics() {
      return { cpuUsedPct: 4.2, memUsedBytes: 128_000_000, memTotalBytes: 2_000_000_000 };
    },
  };
}

describe('Development Environments backend (unit)', () => {
  it('exposes central resource profiles and templates', () => {
    expect(listProfiles().map((p) => p.id)).toEqual(['basic', 'standard', 'advanced']);
    expect(listTemplates().map((t) => t.id)).toEqual(['general', 'node', 'python', 'web']);
  });

  it('rejects path traversal and null bytes in normalizeRelPath', () => {
    expect(normalizeRelPath('src/app.ts')).toBe('src/app.ts');
    expect(normalizeRelPath('/a/b/')).toBe('a/b');
    expect(() => normalizeRelPath('../etc/passwd')).toThrow(ProviderError);
    expect(() => normalizeRelPath('foo/../../bar')).toThrow(ProviderError);
    expect(() => normalizeRelPath('bad\0path')).toThrow(ProviderError);
  });

  it('reports Daytona provider unavailable when DAYTONA_API_KEY is missing', async () => {
    const provider = createDaytonaProvider({ env: {}, apiKey: '' });
    const desc = provider.describe();
    expect(desc.available).toBe(false);
    expect(desc.reason).toContain('DAYTONA_API_KEY');
    await expect(
      provider.createEnvironment({ envId: '1', ownerId: 'u1', name: 'x', profile: listProfiles()[0], template: listTemplates()[0] }),
    ).rejects.toMatchObject({ code: 'provider_not_configured' });
  });

  it('enforces multi-user ownership isolation and records audit denials', async () => {
    const store = createMemoryEnvironmentStore();
    const manager = new EnvironmentManager({ provider: makeStubProvider(), store, limits: readLimits({}) });

    const envA = await manager.createEnvironment('user-a', { name: 'Alpha', template: 'node', profile: 'basic' }, { waitForReady: true });
    expect(envA.status).toBe('running');

    // User B must be denied across get, exec, files, and delete
    await expect(manager.getEnvironment('user-b', envA.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(manager.executeCommand('user-b', envA.id, { command: 'whoami' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(manager.listFiles('user-b', envA.id, '')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(manager.deleteEnvironment('user-b', envA.id)).rejects.toMatchObject({ code: 'forbidden' });

    const deniedEvents = store.auditLog.filter((e: { outcome: string }) => e.outcome === 'denied');
    expect(deniedEvents.length).toBeGreaterThanOrEqual(4);
  });

  it('enforces file ETag optimistic concurrency (409 conflict)', async () => {
    const store = createMemoryEnvironmentStore();
    const manager = new EnvironmentManager({ provider: makeStubProvider(), store, limits: readLimits({}) });
    const env = await manager.createEnvironment('user-a', { name: 'EditorEnv' }, { waitForReady: true });

    const saved1 = await manager.writeFile('user-a', env.id, { path: 'hello.txt', content: 'v1' });
    expect(saved1.etag).toBeTruthy();

    // Update with matching ETag succeeds
    const saved2 = await manager.writeFile('user-a', env.id, {
      path: 'hello.txt',
      content: 'v2',
      ifMatch: saved1.etag,
    });
    expect(saved2.etag).not.toBe(saved1.etag);

    // Stale ETag is rejected with conflict
    await expect(
      manager.writeFile('user-a', env.id, { path: 'hello.txt', content: 'v3', ifMatch: saved1.etag }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('issues single-use short-lived WS tickets and blocks internal preview ports', async () => {
    const store = createMemoryEnvironmentStore();
    const manager = new EnvironmentManager({ provider: makeStubProvider(), store, limits: readLimits({}) });
    const env = await manager.createEnvironment('user-a', { name: 'TermEnv' }, { waitForReady: true });

    const term = await manager.createTerminal('user-a', env.id, { name: 'Shell 1' });
    const { ticket } = await manager.issueWsTicket('user-a', env.id, term.id);

    // First consume succeeds; replay fails
    expect(manager.consumeWsTicket(ticket)?.id).toBe(term.id);
    expect(manager.consumeWsTicket(ticket)).toBeNull();

    // Internal Daytona control ports and privileged ports must be blocked
    await expect(manager.createPreview('user-a', env.id, 22222)).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(manager.createPreview('user-a', env.id, 2280)).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(manager.createPreview('user-a', env.id, 80)).rejects.toMatchObject({ code: 'invalid_request' });

    const preview = await manager.createPreview('user-a', env.id, 5173);
    expect(preview.port).toBe(5173);
    expect(preview.url).toContain('signed=1');
  });

  it('enforces per-user quotas on environment creation', async () => {
    const store = createMemoryEnvironmentStore();
    const limits = { ...readLimits({}), maxEnvironmentsPerUser: 2, maxRunningPerUser: 1 };
    const manager = new EnvironmentManager({ provider: makeStubProvider(), store, limits });

    const env1 = await manager.createEnvironment('user-a', { name: 'One' }, { waitForReady: true });
    // Second running env blocked by maxRunningPerUser
    await expect(
      manager.createEnvironment('user-a', { name: 'Two' }, { waitForReady: true }),
    ).rejects.toMatchObject({ code: 'quota_exceeded' });

    // Stopping env1 allows creating env2
    await manager.stopEnvironment('user-a', env1.id);
    await manager.createEnvironment('user-a', { name: 'Two' }, { waitForReady: true });
    // Third env blocked by maxEnvironmentsPerUser
    await expect(
      manager.createEnvironment('user-a', { name: 'Three' }, { waitForReady: true }),
    ).rejects.toMatchObject({ code: 'quota_exceeded' });
  });
});
