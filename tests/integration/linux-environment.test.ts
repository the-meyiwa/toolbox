// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  createLinuxHttpHandler,
  createLinuxWsUpgradeHandler,
  LinuxSessionManager,
} from '../../server-linux-sessions.js';

function startTestServer() {
  const workspacesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-linux-test-'));
  const manager = new LinuxSessionManager({
    workspacesRoot,
    maxSessionsPerUser: 3,
    isolationMode: 'pty',
  });

  const authenticatedUser = async (request: http.IncomingMessage) => {
    const auth = request.headers.authorization || '';
    if (auth === 'Bearer token-alpha') {
      return { id: 'user-alpha-uuid', email: 'alpha@toolbox.test' };
    }
    if (auth === 'Bearer token-beta') {
      return { id: 'user-beta-uuid', email: 'beta@toolbox.test' };
    }
    return null;
  };

  const handleHttp = createLinuxHttpHandler({
    manager,
    authenticatedUser,
    allowLocalDev: false,
  });
  const handleUpgrade = createLinuxWsUpgradeHandler({ manager });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const handled = await handleHttp(req, res, url);
    if (!handled) {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  server.on('upgrade', (req, socket, head) => {
    handleUpgrade(req, socket, head);
  });

  return new Promise<{
    baseUrl: string;
    wsBaseUrl: string;
    workspacesRoot: string;
    manager: LinuxSessionManager;
    server: http.Server;
  }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        wsBaseUrl: `ws://127.0.0.1:${addr.port}`,
        workspacesRoot,
        manager,
        server,
      });
    });
  });
}

async function apiJson<T = Record<string, unknown>>(
  baseUrl: string,
  route: string,
  token: string | null,
  init: RequestInit = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, { ...init, headers });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

function collectWsOutput(
  ws: WebSocket,
  matchRe: RegExp,
  timeoutMs = 6000,
): Promise<{ fullText: string; frames: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    let text = '';
    const frames: Array<Record<string, unknown>> = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${matchRe}; received:\n${text}`));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      try {
        const frame = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        frames.push(frame);
        if ((frame.type === 'output' || frame.type === 'replay') && typeof frame.data === 'string') {
          text += Buffer.from(frame.data, 'base64').toString('utf8');
          if (matchRe.test(text)) {
            clearTimeout(timer);
            ws.off('message', onMsg);
            resolve({ fullText: text, frames });
          }
        }
      } catch {
        /* ignore parse failures */
      }
    };
    ws.on('message', onMsg);
  });
}

describe('Remote Linux PTY Infrastructure & Security', () => {
  let ctx: Awaited<ReturnType<typeof startTestServer>>;
  const prevSecret = process.env.TOOLBOX_SECRET_LEAK_CHECK;

  beforeAll(async () => {
    process.env.TOOLBOX_SECRET_LEAK_CHECK = 'host-secret-must-never-leak';
    ctx = await startTestServer();
  });

  afterAll(async () => {
    ctx.manager.dispose();
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    fs.rmSync(ctx.workspacesRoot, { recursive: true, force: true });
    if (prevSecret === undefined) delete process.env.TOOLBOX_SECRET_LEAK_CHECK;
    else process.env.TOOLBOX_SECRET_LEAK_CHECK = prevSecret;
  });

  it('detects Linux host toolchain, enforces auth, spawns real PTY, runs bash/python/node/git, persists across reconnect, and isolates users', async () => {
    // 1. Capabilities endpoint works without auth and reports real toolchain
    const unauthCaps = await apiJson<{ available: boolean; authorized: boolean; tools: Record<string, { installed: boolean }> }>(
      ctx.baseUrl,
      '/api/linux/capabilities',
      null,
    );
    expect(unauthCaps.status).toBe(200);
    expect(unauthCaps.data.available).toBe(true);
    expect(unauthCaps.data.authorized).toBe(false);
    expect(unauthCaps.data.tools.bash?.installed).toBe(true);
    expect(unauthCaps.data.tools.python3?.installed).toBe(true);
    expect(unauthCaps.data.tools.node?.installed).toBe(true);

    // 2. Unauthenticated session/workspace requests must be rejected with 401
    const unauthCreate = await apiJson(ctx.baseUrl, '/api/linux/sessions', null, {
      method: 'POST',
      body: '{}',
    });
    expect(unauthCreate.status).toBe(401);

    // 3. Create real PTY session as alpha
    const created = await apiJson<{ session: { id: string; pid: number; tty: string; status: string } }>(
      ctx.baseUrl,
      '/api/linux/sessions',
      'token-alpha',
      { method: 'POST', body: JSON.stringify({ name: 'Alpha Terminal', cols: 100, rows: 30 }) },
    );
    expect(created.status).toBe(201);
    const sessionId = created.data.session.id;
    expect(created.data.session.pid).toBeGreaterThan(0);
    expect(created.data.session.tty).toContain('/dev/pts/');

    // 4. Cross-user isolation: beta must NOT read, exec, ticket, or delete alpha's session
    const betaGet = await apiJson(ctx.baseUrl, `/api/linux/sessions/${sessionId}`, 'token-beta');
    expect(betaGet.status).toBe(404);
    const betaTicket = await apiJson(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/ws-ticket`,
      'token-beta',
      { method: 'POST', body: '{}' },
    );
    expect(betaTicket.status).toBe(404);
    const betaExec = await apiJson(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/exec`,
      'token-beta',
      { method: 'POST', body: JSON.stringify({ command: 'pwd' }) },
    );
    expect(betaExec.status).toBe(404);
    const betaDel = await apiJson(ctx.baseUrl, `/api/linux/sessions/${sessionId}`, 'token-beta', {
      method: 'DELETE',
    });
    expect(betaDel.status).toBe(404);

    // 5. Mint single-use WS ticket & connect via WebSocket to real bash PTY
    const ticketRes = await apiJson<{ ticket: string }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/ws-ticket`,
      'token-alpha',
      { method: 'POST', body: '{}' },
    );
    expect(ticketRes.status).toBe(200);
    const ticket = ticketRes.data.ticket;

    const ws1 = new WebSocket(`${ctx.wsBaseUrl}/api/linux/ws?ticket=${ticket}`);
    await new Promise<void>((resolve, reject) => {
      ws1.once('open', () => resolve());
      ws1.once('error', reject);
    });

    // Single-use guarantee: replaying the exact same ticket must fail HTTP 401
    await expect(
      new Promise<void>((resolve, reject) => {
        const replayWs = new WebSocket(`${ctx.wsBaseUrl}/api/linux/ws?ticket=${ticket}`);
        replayWs.once('open', () => {
          replayWs.close();
          reject(new Error('Replayed ticket unexpectedly succeeded'));
        });
        replayWs.once('unexpected-response', (_req, res) => {
          expect(res.statusCode).toBe(401);
          resolve();
        });
        replayWs.once('error', () => resolve());
      }),
    ).resolves.toBeUndefined();

    // Run real uname -a, pwd, ls, mkdir, file creation & check secret scrubbing
    const waiter1 = collectWsOutput(ws1, /UNAME=Linux/);
    ws1.send(
      JSON.stringify({
        type: 'input',
        data: Buffer.from(
          'mkdir -p demo_proj && echo persisted-hello > demo_proj/note.txt && env && printf "UNAME=%s DONE\\n" "$(uname -s)"\n',
        ).toString('base64'),
      }),
    );
    const ptyOut1 = await waiter1;
    expect(ptyOut1.fullText).toContain('UNAME=Linux');
    expect(ptyOut1.fullText).not.toContain('host-secret-must-never-leak');

    // Close WebSocket 1 WITHOUT terminating session (disconnect)
    await new Promise<void>((resolve) => {
      ws1.once('close', () => resolve());
      ws1.close();
    });

    // 6. Verify session remains running & files persist across reconnect
    const stillRunning = await apiJson<{ session: { status: string } }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}`,
      'token-alpha',
    );
    expect(stillRunning.status).toBe(200);
    expect(stillRunning.data.session.status).toBe('running');

    const ticketRes2 = await apiJson<{ ticket: string }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/ws-ticket`,
      'token-alpha',
      { method: 'POST', body: '{}' },
    );
    const ws2 = new WebSocket(`${ctx.wsBaseUrl}/api/linux/ws?ticket=${ticketRes2.data.ticket}`);
    const reconnectWaiter = collectWsOutput(ws2, /RECONNECTED=persisted-hello/);
    await new Promise<void>((resolve) => ws2.once('open', () => resolve()));
    ws2.send(
      JSON.stringify({
        type: 'input',
        data: Buffer.from('printf "RECONNECTED=%s\\n" "$(cat demo_proj/note.txt)"\n').toString('base64'),
      }),
    );
    const ptyOut2 = await reconnectWaiter;
    expect(ptyOut2.fullText).toContain('UNAME=Linux');
    expect(ptyOut2.fullText).toContain('RECONNECTED=persisted-hello');
    expect(ptyOut2.frames.some((f) => f.type === 'replay')).toBe(true);
    ws2.close();

    // 7. Execute real Python 3, Node.js, Git, and secret-scrubbing checks via exec API
    const pyRes = await apiJson<{ exitCode: number; stdout: string }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/exec`,
      'token-alpha',
      { method: 'POST', body: JSON.stringify({ command: 'python3 -c "print(6 * 7)"' }) },
    );
    expect(pyRes.data.exitCode).toBe(0);
    expect(pyRes.data.stdout.trim()).toBe('42');

    const nodeRes = await apiJson<{ exitCode: number; stdout: string }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/exec`,
      'token-alpha',
      {
        method: 'POST',
        body: JSON.stringify({ command: 'node -e "console.log(process.versions.node)"' }),
      },
    );
    expect(nodeRes.data.exitCode).toBe(0);
    expect(nodeRes.data.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);

    const gitRes = await apiJson<{ exitCode: number; stdout: string }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}/exec`,
      'token-alpha',
      {
        method: 'POST',
        body: JSON.stringify({ command: 'git init demo_proj && git -C demo_proj status --short' }),
      },
    );
    expect(gitRes.data.exitCode).toBe(0);
    expect(gitRes.data.stdout).toContain('note.txt');

    // 8. Workspace File API + traversal guard + cross-user workspace separation
    const readAlphaFile = await apiJson<{ content: string }>(
      ctx.baseUrl,
      '/api/linux/workspace/file?path=demo_proj/note.txt',
      'token-alpha',
    );
    expect(readAlphaFile.status).toBe(200);
    expect(readAlphaFile.data.content.trim()).toBe('persisted-hello');

    // Beta's workspace is a completely separate hash directory and must NOT see alpha's file
    const betaRead = await apiJson(
      ctx.baseUrl,
      '/api/linux/workspace/file?path=demo_proj/note.txt',
      'token-beta',
    );
    expect(betaRead.status).toBe(404);

    // Path traversal attack must be blocked
    const escapeRes = await apiJson(
      ctx.baseUrl,
      '/api/linux/workspace/file?path=../../etc/passwd',
      'token-alpha',
    );
    expect(escapeRes.status).toBe(403);

    // Verify alpha and beta hash directories exist separately on disk
    const alphaHash = crypto.createHash('sha256').update('user-alpha-uuid').digest('hex').slice(0, 24);
    expect(fs.existsSync(path.join(ctx.workspacesRoot, alphaHash, 'workspace', 'demo_proj', 'note.txt'))).toBe(
      true,
    );

    // 9. Terminate session cleanly and verify files on disk remain intact
    const delRes = await apiJson<{ terminated: boolean }>(
      ctx.baseUrl,
      `/api/linux/sessions/${sessionId}`,
      'token-alpha',
      { method: 'DELETE' },
    );
    expect(delRes.status).toBe(200);
    expect(delRes.data.terminated).toBe(true);
    expect(fs.existsSync(path.join(ctx.workspacesRoot, alphaHash, 'workspace', 'demo_proj', 'note.txt'))).toBe(
      true,
    );
  });
});
