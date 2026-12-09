/**
 * Integration tests A–I against a genuine Daytona Linux sandbox.
 *
 * Requires DAYTONA_API_KEY in the environment. When absent, the suite is explicitly
 * skipped — NEVER mocked or reported as passed without real Linux execution.
 *
 * Run with:
 *   DAYTONA_API_KEY=... npx vitest run tests/integration/daytona-linux.test.ts
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDaytonaProvider } from '../../server-lib/environments/daytona-provider.js';
import { createMemoryEnvironmentStore } from '../../server-lib/environments/store.js';
import { EnvironmentManager } from '../../server-lib/environments/session-manager.js';
import { readLimits } from '../../server-lib/environments/profiles.js';

const HAS_DAYTONA = Boolean(process.env.DAYTONA_API_KEY);
const describeDaytona = HAS_DAYTONA ? describe : describe.skip;

describeDaytona('Genuine Daytona Linux Environment Integration (Tests A–I)', () => {
  let manager: EnvironmentManager;
  let envAId: string;
  let envBId: string;

  beforeAll(async () => {
    const provider = createDaytonaProvider({ env: process.env });
    const store = createMemoryEnvironmentStore();
    manager = new EnvironmentManager({
      provider,
      store,
      limits: { ...readLimits(process.env), maxEnvironmentsPerUser: 4, maxRunningPerUser: 2 },
    });
    const envA = await manager.createEnvironment(
      'integration-user-a',
      { name: 'it-env-a', template: 'general', profile: 'basic' },
      { waitForReady: true },
    );
    expect(envA.status).toBe('running');
    envAId = envA.id;
  }, 180_000);

  afterAll(async () => {
    if (envAId) await manager.deleteEnvironment('integration-user-a', envAId).catch(() => {});
    if (envBId) await manager.deleteEnvironment('integration-user-b', envBId).catch(() => {});
  }, 120_000);

  it('Test A: genuine Linux kernel and OS release', async () => {
    const r1 = await manager.executeCommand('integration-user-a', envAId, { command: 'uname -a' });
    expect(r1.exitCode).toBe(0);
    expect(r1.stdout).toMatch(/Linux/i);

    const r2 = await manager.executeCommand('integration-user-a', envAId, { command: 'cat /etc/os-release' });
    expect(r2.exitCode).toBe(0);
    expect(r2.stdout.length).toBeGreaterThan(10);

    const r3 = await manager.executeCommand('integration-user-a', envAId, { command: 'whoami && pwd' });
    expect(r3.exitCode).toBe(0);
    expect(r3.stdout.trim().length).toBeGreaterThan(0);
  }, 30_000);

  it('Test B: filesystem create, write, and read', async () => {
    const res = await manager.executeCommand('integration-user-a', envAId, {
      command: 'mkdir -p toolbox-test && cd toolbox-test && echo "Toolbox Linux" > test.txt && cat test.txt',
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('Toolbox Linux');
  }, 30_000);

  it('Test C: Python 3 execution', async () => {
    const res = await manager.executeCommand('integration-user-a', envAId, {
      command: `python3 -c "print('Python works')"`,
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('Python works');
  }, 30_000);

  it('Test D: Node.js execution', async () => {
    const res = await manager.executeCommand('integration-user-a', envAId, {
      command: `node -e "console.log('Node works')"`,
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('Node works');
  }, 30_000);

  it('Test E: Git version and repository init', async () => {
    const res = await manager.executeCommand('integration-user-a', envAId, {
      command: 'git --version && mkdir -p git-check && cd git-check && git init',
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toMatch(/git version/i);
  }, 30_000);

  it('Test F: filesystem persistence across stop and restart', async () => {
    await manager.writeFile('integration-user-a', envAId, {
      path: 'persist-check.txt',
      content: 'persisted-across-restart',
    });
    await manager.stopEnvironment('integration-user-a', envAId);
    const restarted = await manager.startEnvironment('integration-user-a', envAId);
    expect(restarted.status).toBe('running');

    const file = await manager.readFile('integration-user-a', envAId, 'persist-check.txt');
    expect(file.content).toBe('persisted-across-restart');
  }, 120_000);

  it('Test G: multi-user isolation', async () => {
    const envB = await manager.createEnvironment(
      'integration-user-b',
      { name: 'it-env-b', template: 'general', profile: 'basic' },
      { waitForReady: true },
    );
    envBId = envB.id;
    await expect(manager.readFile('integration-user-b', envAId, 'persist-check.txt')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(manager.readFile('integration-user-b', envBId, 'persist-check.txt')).rejects.toThrow();
  }, 180_000);

  it('Test H: PTY session creation and ticket issuance', async () => {
    const term = await manager.createTerminal('integration-user-a', envAId, { name: 'it-shell' });
    expect(term.status).toBe('running');
    const { ticket } = await manager.issueWsTicket('integration-user-a', envAId, term.id);
    expect(ticket.length).toBeGreaterThan(20);
    await manager.deleteTerminal('integration-user-a', envAId, term.id);
  }, 45_000);

  it('Test I: HTTP dev server signed preview reachable', async () => {
    await manager.executeCommand('integration-user-a', envAId, {
      command: 'mkdir -p preview-app && echo "<h1>Toolbox Preview OK</h1>" > preview-app/index.html && nohup python3 -m http.server 8123 --directory preview-app >/tmp/http.log 2>&1 & sleep 1',
    });
    const preview = await manager.createPreview('integration-user-a', envAId, 8123);
    expect(preview.url).toMatch(/^https?:\/\//);
    const resp = await fetch(preview.url);
    expect(resp.ok).toBe(true);
    const body = await resp.text();
    expect(body).toContain('Toolbox Preview OK');
  }, 45_000);
});
