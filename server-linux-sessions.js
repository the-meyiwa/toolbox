/* ============================================================
   Toolbox Remote Linux Sessions, Persistent Workspaces & PTY Gateway
   Runs real per-user /bin/bash PTY sessions on Render or forwards cleanly
   to a dedicated remote Linux worker fleet when configured.
   ============================================================ */

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  isAllowedRequestOrigin,
  isLocalDevelopmentRequest,
  privateResponseHeaders,
} from './server-security.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PTY_SHIM_PATH = path.join(ROOT_DIR, 'server-linux-pty.py');
const MAX_SCROLLBACK_BYTES = 128 * 1024;
const MAX_EXEC_OUTPUT_BYTES = 512 * 1024;
const MAX_READ_FILE_BYTES = 2 * 1024 * 1024;
const WS_TICKET_TTL_MS = 60_000;
const HEARTBEAT_MS = 25_000;

function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload exceeds maximum allowed size.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload.'));
      }
    });
    request.on('error', reject);
  });
}

function sendJson(response, status, payload) {
  privateResponseHeaders(response);
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
  });
  response.end(body);
}

function execBinaryCheck(bin, args = ['--version']) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 2500 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ installed: false, version: null });
        return;
      }
      const line = String(stdout || stderr || '').trim().split(/\r?\n/)[0] || '';
      resolve({ installed: true, version: line.slice(0, 120) });
    });
  });
}

export async function detectLinuxCapabilities() {
  const pythonBin = process.env.TOOLBOX_PYTHON_BIN || 'python3';
  const [bash, python3, node, npm, git, curl, gcc] = await Promise.all([
    execBinaryCheck('/bin/bash', ['--version']),
    execBinaryCheck(pythonBin, ['--version']),
    execBinaryCheck('node', ['--version']),
    execBinaryCheck('npm', ['--version']),
    execBinaryCheck('git', ['--version']),
    execBinaryCheck('curl', ['--version']),
    execBinaryCheck('gcc', ['--version']),
  ]);

  return {
    available: os.platform() === 'linux' && fs.existsSync('/bin/bash') && python3.installed,
    platform: os.platform(),
    arch: os.arch(),
    osType: os.type(),
    release: os.release(),
    isolation: process.env.TOOLBOX_LINUX_ISOLATION === 'bwrap' ? 'bwrap' : 'pty-sandbox',
    workerMode: process.env.TOOLBOX_LINUX_WORKER_URL ? 'remote-worker' : 'render-local-pty',
    tools: { bash, python3, node, npm, git, curl, gcc },
  };
}

export function resolveSafeWorkspacePath(workspaceDir, rawRelPath = '') {
  const raw = String(rawRelPath ?? '');
  if (raw.includes('\0')) {
    throw new Error('Invalid path: null bytes are not permitted.');
  }
  const trimmed = raw.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(workspaceDir);
  const candidate = path.resolve(resolvedRoot, trimmed || '.');
  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Access outside the workspace directory is prohibited.');
  }

  const realRoot = fs.existsSync(resolvedRoot) ? fs.realpathSync(resolvedRoot) : resolvedRoot;
  // Walk up until an existing ancestor exists so symlinks cannot escape workspace root
  let probe = candidate;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (fs.existsSync(probe)) {
    const realProbe = fs.realpathSync(probe);
    if (realProbe !== realRoot && !realProbe.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error('Symbolic link target escapes the workspace boundary.');
    }
  }

  const relative = path.relative(resolvedRoot, candidate).split(path.sep).join('/');
  return { absPath: candidate, relPath: relative || '' };
}

function buildScrubbedEnv(workspaceDir, sessionId = 'exec') {
  return {
    HOME: workspaceDir,
    PWD: workspaceDir,
    USER: 'toolbox',
    LOGNAME: 'toolbox',
    SHELL: '/bin/bash',
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HISTFILE: path.join(workspaceDir, '.bash_history'),
    TOOLBOX_SESSION_ID: sessionId,
  };
}

export async function resolveLinuxUser(request, authenticatedUser, allowLocalDev = process.env.TOOLBOX_LINUX_LOCAL_DEV !== '0') {
  if (typeof authenticatedUser === 'function') {
    const authed = await authenticatedUser(request);
    if (authed && authed.id) {
      return {
        id: String(authed.id),
        email: authed.email ? String(authed.email) : undefined,
        mode: 'authenticated',
      };
    }
  }

  if (allowLocalDev && isLocalDevelopmentRequest(request)) {
    return {
      id: 'local-dev',
      email: 'local@localhost',
      mode: 'local-dev',
    };
  }

  return null;
}

export class LinuxSessionManager {
  constructor(options = {}) {
    this.workspacesRoot = path.resolve(
      options.workspacesRoot ||
        process.env.TOOLBOX_LINUX_WORKSPACES_ROOT ||
        path.join(os.tmpdir(), 'toolbox-linux-workspaces'),
    );
    this.maxSessionsPerUser = Math.max(
      1,
      Number(options.maxSessionsPerUser || process.env.TOOLBOX_LINUX_MAX_SESSIONS || 4),
    );
    this.idleTimeoutMs = Math.max(
      60_000,
      Number(options.idleTimeoutMs || process.env.TOOLBOX_LINUX_IDLE_MS || 30 * 60_000),
    );
    this.pythonBin = options.pythonBin || process.env.TOOLBOX_PYTHON_BIN || 'python3';
    this.isolationMode =
      options.isolationMode || (process.env.TOOLBOX_LINUX_ISOLATION === 'bwrap' ? 'bwrap' : 'pty');

    this.sessions = new Map();
    this.wsTickets = new Map();
    this.auditLog = [];
    this.disposed = false;

    this.reapTimer = setInterval(() => this.reapIdleAndExpired(), 60_000);
    this.reapTimer.unref?.();
  }

  recordAudit(ownerUserId, action, detail = {}) {
    const userHash = crypto.createHash('sha256').update(String(ownerUserId)).digest('hex').slice(0, 12);
    this.auditLog.push({
      at: Date.now(),
      userHash,
      action,
      ...detail,
    });
    if (this.auditLog.length > 200) {
      this.auditLog.splice(0, this.auditLog.length - 200);
    }
  }

  userWorkspaceDir(ownerUserId) {
    const userHash = crypto.createHash('sha256').update(String(ownerUserId)).digest('hex').slice(0, 24);
    return path.join(this.workspacesRoot, userHash, 'workspace');
  }

  ensureWorkspaceSync(ownerUserId) {
    const wsDir = this.userWorkspaceDir(ownerUserId);
    const existed = fs.existsSync(wsDir);
    fs.mkdirSync(wsDir, { recursive: true });
    if (!existed) {
      try {
        const entries = fs.readdirSync(wsDir);
        if (entries.length === 0) {
          fs.writeFileSync(
            path.join(wsDir, 'README.md'),
            '# Toolbox Linux Workspace\n\nPersistent per-user home directory for shell, Python, Node.js, and Git workflows.\n',
            'utf8',
          );
        }
      } catch {
        /* ignore seed errors */
      }
    }
    return wsDir;
  }

  async measureWorkspaceBytes(ownerUserId) {
    const wsDir = this.userWorkspaceDir(ownerUserId);
    if (!fs.existsSync(wsDir)) return 0;
    let total = 0;
    const walk = async (dir, depth = 0) => {
      if (depth > 8) return;
      const items = await fsp.readdir(dir, { withFileTypes: true });
      for (const item of items) {
        if (item.name === 'node_modules' || item.name === '.git') continue;
        const full = path.join(dir, item.name);
        try {
          if (item.isDirectory()) {
            await walk(full, depth + 1);
          } else if (item.isFile()) {
            const st = await fsp.stat(full);
            total += st.size;
          }
        } catch {
          /* skip unreadable entry */
        }
      }
    };
    await walk(wsDir);
    return total;
  }

  toPublicSession(sess) {
    return {
      id: sess.id,
      name: sess.name,
      status: sess.status,
      pid: sess.pid,
      tty: sess.tty,
      isolation: sess.isolation,
      cols: sess.cols,
      rows: sess.rows,
      exitCode: sess.exitCode,
      createdAt: sess.createdAt,
      lastActiveAt: sess.lastActiveAt,
      attachedClients: sess.attachedClients.size,
      cwd: sess.workspaceDir,
    };
  }

  listSessions(ownerUserId) {
    const out = [];
    for (const sess of this.sessions.values()) {
      if (sess.ownerUserId === ownerUserId) {
        out.push(this.toPublicSession(sess));
      }
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  getSessionForUser(sessionId, ownerUserId) {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.ownerUserId !== ownerUserId) return null;
    return sess;
  }

  async createSession(ownerUserId, opts = {}) {
    if (this.disposed) {
      throw new Error('Linux session manager has shut down.');
    }
    const existing = this.listSessions(ownerUserId).filter((s) => s.status === 'running');
    if (existing.length >= this.maxSessionsPerUser) {
      throw new Error(`Maximum concurrent Linux sessions (${this.maxSessionsPerUser}) reached.`);
    }

    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    const id = `lin-${crypto.randomBytes(8).toString('hex')}`;
    const cols = Math.max(20, Math.min(500, Math.round(Number(opts.cols || 80))));
    const rows = Math.max(8, Math.min(500, Math.round(Number(opts.rows || 24))));
    const name = String(opts.name || `Linux ${existing.length + 1}`).trim().slice(0, 40) || 'Linux Shell';

    const proc = spawn(
      this.pythonBin,
      [
        PTY_SHIM_PATH,
        '--cwd',
        wsDir,
        '--cols',
        String(cols),
        '--rows',
        String(rows),
        '--session-id',
        id,
        '--isolation',
        this.isolationMode,
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' },
      },
    );

    const session = {
      id,
      ownerUserId,
      name,
      workspaceDir: wsDir,
      cols,
      rows,
      status: 'running',
      pid: proc.pid || 0,
      tty: '/dev/pts/?',
      isolation: this.isolationMode,
      exitCode: null,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      proc,
      attachedClients: new Set(),
      scrollback: Buffer.alloc(0),
      stdoutBuffer: '',
    };

    this.sessions.set(id, session);

    const appendScrollback = (chunkBuf) => {
      const combined = Buffer.concat([session.scrollback, chunkBuf]);
      session.scrollback =
        combined.length > MAX_SCROLLBACK_BYTES
          ? combined.subarray(combined.length - MAX_SCROLLBACK_BYTES)
          : combined;
    };

    const emitFrameToClients = (frameObj) => {
      const text = JSON.stringify(frameObj);
      for (const client of session.attachedClients) {
        if (client.readyState === 1) {
          try {
            client.send(text);
          } catch {
            /* ignore closed client */
          }
        }
      }
    };

    let readyResolved = false;
    await new Promise((resolve, reject) => {
      const readyTimer = setTimeout(() => {
        if (!readyResolved) {
          readyResolved = true;
          reject(new Error('Timed out initializing Linux PTY session.'));
        }
      }, 6000);

      proc.on('error', (err) => {
        clearTimeout(readyTimer);
        session.status = 'exited';
        if (!readyResolved) {
          readyResolved = true;
          reject(err);
        }
      });

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (!text) return;
        const b64 = Buffer.from(text, 'utf8').toString('base64');
        appendScrollback(Buffer.from(text, 'utf8'));
        emitFrameToClients({ type: 'output', data: b64 });
      });

      proc.stdout.on('data', (chunk) => {
        session.stdoutBuffer += chunk.toString('utf8');
        let nl = session.stdoutBuffer.indexOf('\n');
        while (nl !== -1) {
          const line = session.stdoutBuffer.slice(0, nl).trim();
          session.stdoutBuffer = session.stdoutBuffer.slice(nl + 1);
          nl = session.stdoutBuffer.indexOf('\n');
          if (!line) continue;
          let frame;
          try {
            frame = JSON.parse(line);
          } catch {
            continue;
          }
          if (frame.type === 'ready') {
            session.pid = Number(frame.pid) || session.pid;
            session.tty = String(frame.tty || '/dev/pts/0');
            session.isolation = String(frame.isolation || 'pty-sandbox');
            if (!readyResolved) {
              readyResolved = true;
              clearTimeout(readyTimer);
              resolve(session);
            }
          } else if (frame.type === 'output' && typeof frame.data === 'string') {
            session.lastActiveAt = Date.now();
            try {
              appendScrollback(Buffer.from(frame.data, 'base64'));
            } catch {
              /* ignore invalid base64 */
            }
            emitFrameToClients({ type: 'output', data: frame.data });
          } else if (frame.type === 'exit') {
            session.status = 'exited';
            session.exitCode = typeof frame.code === 'number' ? frame.code : 0;
            emitFrameToClients({ type: 'exit', code: session.exitCode });
          }
        }
      });

      proc.on('exit', (code) => {
        clearTimeout(readyTimer);
        if (session.status !== 'exited') {
          session.status = 'exited';
          session.exitCode = typeof code === 'number' ? code : 0;
          emitFrameToClients({ type: 'exit', code: session.exitCode });
        }
        if (!readyResolved) {
          readyResolved = true;
          resolve(session);
        }
      });
    });

    this.recordAudit(ownerUserId, 'session.create', { sessionId: id, isolation: session.isolation });
    return this.toPublicSession(session);
  }

  writeInput(sessionId, b64Data) {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.status !== 'running' || !sess.proc?.stdin?.writable) return false;
    sess.lastActiveAt = Date.now();
    try {
      sess.proc.stdin.write(`${JSON.stringify({ type: 'input', data: String(b64Data || '') })}\n`);
      return true;
    } catch {
      return false;
    }
  }

  resizeSession(sessionId, cols, rows) {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.status !== 'running' || !sess.proc?.stdin?.writable) return false;
    sess.cols = Math.max(20, Math.min(500, Math.round(Number(cols || sess.cols))));
    sess.rows = Math.max(8, Math.min(500, Math.round(Number(rows || sess.rows))));
    sess.lastActiveAt = Date.now();
    try {
      sess.proc.stdin.write(
        `${JSON.stringify({ type: 'resize', cols: sess.cols, rows: sess.rows })}\n`,
      );
      return true;
    } catch {
      return false;
    }
  }

  signalSession(sessionId, sig = 'SIGINT') {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.status !== 'running' || !sess.proc?.stdin?.writable) return false;
    sess.lastActiveAt = Date.now();
    try {
      sess.proc.stdin.write(`${JSON.stringify({ type: 'signal', sig })}\n`);
      return true;
    } catch {
      return false;
    }
  }

  terminateSession(sessionId, ownerUserId) {
    const sess = this.getSessionForUser(sessionId, ownerUserId);
    if (!sess) return false;
    this.killSessionInternal(sess);
    this.sessions.delete(sessionId);
    this.recordAudit(ownerUserId, 'session.terminate', { sessionId });
    return true;
  }

  killSessionInternal(sess) {
    try {
      for (const client of sess.attachedClients) {
        try {
          client.close(1000, 'Session terminated');
        } catch {
          /* ignore */
        }
      }
      sess.attachedClients.clear();
      if (sess.proc && !sess.proc.killed) {
        try {
          sess.proc.stdin?.end();
        } catch {
          /* ignore */
        }
        sess.proc.kill('SIGTERM');
      }
    } catch {
      /* ignore */
    }
    sess.status = 'exited';
  }

  issueWsTicket(sessionId, ownerUserId) {
    const sess = this.getSessionForUser(sessionId, ownerUserId);
    if (!sess) return null;
    const ticket = crypto.randomBytes(24).toString('hex');
    this.wsTickets.set(ticket, {
      sessionId,
      ownerUserId,
      expiresAt: Date.now() + WS_TICKET_TTL_MS,
    });
    return ticket;
  }

  consumeWsTicket(ticket) {
    if (!ticket || typeof ticket !== 'string') return null;
    const entry = this.wsTickets.get(ticket);
    if (!entry) return null;
    // Strict single-use ticket consumption
    this.wsTickets.delete(ticket);
    if (Date.now() > entry.expiresAt) return null;
    const session = this.getSessionForUser(entry.sessionId, entry.ownerUserId);
    if (!session) return null;
    return session;
  }

  async execInWorkspace(ownerUserId, { sessionId = null, command, cwd = '', timeoutMs = 15_000 } = {}) {
    if (typeof command !== 'string' || !command.trim()) {
      throw new Error('Command must be a non-empty string.');
    }
    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    let targetCwd = wsDir;
    let relCwd = '';
    if (cwd) {
      const resolved = resolveSafeWorkspacePath(wsDir, cwd);
      targetCwd = resolved.absPath;
      relCwd = resolved.relPath;
      if (!fs.existsSync(targetCwd) || !fs.statSync(targetCwd).isDirectory()) {
        throw new Error(`Working directory "${cwd}" does not exist.`);
      }
    }

    if (sessionId) {
      const sess = this.getSessionForUser(sessionId, ownerUserId);
      if (!sess) {
        const notFoundErr = new Error('Session not found.');
        notFoundErr.statusCode = 404;
        throw notFoundErr;
      }
      sess.lastActiveAt = Date.now();
    }

    const boundedTimeout = Math.min(60_000, Math.max(500, Number(timeoutMs) || 15_000));
    const started = Date.now();

    const result = await new Promise((resolve) => {
      const child = spawn('/bin/bash', ['-lc', command], {
        cwd: targetCwd,
        env: buildScrubbedEnv(wsDir, sessionId || 'exec'),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdoutBuf = '';
      let stderrBuf = '';
      let truncated = false;
      let timedOut = false;

      const append = (which, chunk) => {
        const text = chunk.toString('utf8');
        const currentTotal = Buffer.byteLength(stdoutBuf) + Buffer.byteLength(stderrBuf);
        if (currentTotal >= MAX_EXEC_OUTPUT_BYTES) {
          truncated = true;
          return;
        }
        const remaining = MAX_EXEC_OUTPUT_BYTES - currentTotal;
        const slice = text.slice(0, remaining);
        if (which === 'stdout') stdoutBuf += slice;
        else stderrBuf += slice;
      };

      child.stdout.on('data', (c) => append('stdout', c));
      child.stderr.on('data', (c) => append('stderr', c));

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGTERM');
          setTimeout(() => child.kill('SIGKILL'), 400).unref?.();
        } catch {
          /* ignore */
        }
      }, boundedTimeout);

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          exitCode: 1,
          stdout: stdoutBuf,
          stderr: stderrBuf || err.message,
          durationMs: Date.now() - started,
          cwd: relCwd ? `/${relCwd}` : '/workspace',
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        if (truncated) {
          stderrBuf += '\n[output truncated at 512 KB limit]';
        }
        if (timedOut) {
          stderrBuf += `\n[command timed out after ${boundedTimeout}ms]`;
        }
        resolve({
          exitCode: timedOut ? 124 : (typeof code === 'number' ? code : 0),
          stdout: stdoutBuf,
          stderr: stderrBuf,
          durationMs: Date.now() - started,
          cwd: relCwd ? `/${relCwd}` : '/workspace',
        });
      });
    });

    this.recordAudit(ownerUserId, 'session.exec', {
      sessionId: sessionId || 'workspace',
      exitCode: result.exitCode,
      durationMs: result.durationMs,
    });
    return result;
  }

  async listWorkspaceFiles(ownerUserId, relPath = '') {
    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    const { absPath, relPath: cleanRel } = resolveSafeWorkspacePath(wsDir, relPath);
    const st = await fsp.stat(absPath);
    if (!st.isDirectory()) {
      throw new Error('Requested path is not a directory.');
    }
    const items = await fsp.readdir(absPath, { withFileTypes: true });
    const out = [];
    for (const item of items) {
      const itemFull = path.join(absPath, item.name);
      try {
        const stat = await fsp.stat(itemFull);
        const childRel = cleanRel ? `${cleanRel}/${item.name}` : item.name;
        out.push({
          name: item.name,
          path: childRel,
          kind: stat.isDirectory() ? 'directory' : 'file',
          size: stat.isDirectory() ? 0 : stat.size,
          updatedAt: Math.round(stat.mtimeMs),
        });
      } catch {
        /* skip unreadable entry */
      }
    }
    return out.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async readWorkspaceFile(ownerUserId, relPath) {
    if (!relPath) throw new Error('File path is required.');
    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    const { absPath, relPath: cleanRel } = resolveSafeWorkspacePath(wsDir, relPath);
    const st = await fsp.stat(absPath);
    if (!st.isFile()) {
      throw new Error('Requested path is not a file.');
    }
    if (st.size > MAX_READ_FILE_BYTES) {
      throw new Error('File exceeds 2 MB editor read limit.');
    }
    const content = await fsp.readFile(absPath, 'utf8');
    return {
      path: cleanRel,
      size: st.size,
      updatedAt: Math.round(st.mtimeMs),
      content,
    };
  }

  async writeWorkspaceFile(ownerUserId, relPath, { content = '', kind = 'file' } = {}) {
    if (!relPath) throw new Error('Target path is required.');
    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    const { absPath, relPath: cleanRel } = resolveSafeWorkspacePath(wsDir, relPath);
    if (!cleanRel) throw new Error('Cannot overwrite workspace root.');
    if (kind === 'directory') {
      await fsp.mkdir(absPath, { recursive: true });
      return { path: cleanRel, kind: 'directory' };
    }
    const str = String(content ?? '');
    if (Buffer.byteLength(str, 'utf8') > MAX_READ_FILE_BYTES) {
      throw new Error('File exceeds 2 MB write limit.');
    }
    await fsp.mkdir(path.dirname(absPath), { recursive: true });
    await fsp.writeFile(absPath, str, 'utf8');
    const st = await fsp.stat(absPath);
    return { path: cleanRel, kind: 'file', size: st.size, updatedAt: Math.round(st.mtimeMs) };
  }

  async deleteWorkspaceFile(ownerUserId, relPath) {
    if (!relPath) throw new Error('Target path is required.');
    const wsDir = this.ensureWorkspaceSync(ownerUserId);
    const { absPath, relPath: cleanRel } = resolveSafeWorkspacePath(wsDir, relPath);
    if (!cleanRel) throw new Error('Cannot delete workspace root.');
    await fsp.rm(absPath, { recursive: true, force: true });
    return { path: cleanRel, deleted: true };
  }

  reapIdleAndExpired() {
    const now = Date.now();
    for (const [ticket, entry] of this.wsTickets.entries()) {
      if (now > entry.expiresAt) this.wsTickets.delete(ticket);
    }
    for (const [id, sess] of this.sessions.entries()) {
      if (sess.attachedClients.size === 0 && now - sess.lastActiveAt > this.idleTimeoutMs) {
        this.killSessionInternal(sess);
        this.sessions.delete(id);
      }
    }
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.reapTimer);
    for (const sess of this.sessions.values()) {
      this.killSessionInternal(sess);
    }
    this.sessions.clear();
    this.wsTickets.clear();
  }
}

async function maybeProxyToRemoteWorker(request, response, url, user) {
  const workerBase = process.env.TOOLBOX_LINUX_WORKER_URL;
  if (!workerBase) return false;
  const target = new URL(url.pathname + url.search, workerBase);
  const headers = {
    'X-Toolbox-User-Id': user.id,
    'X-Toolbox-Worker-Secret': process.env.TOOLBOX_LINUX_WORKER_SECRET || '',
  };
  if (request.headers['content-type']) {
    headers['Content-Type'] = request.headers['content-type'];
  }
  const body =
    request.method === 'POST' || request.method === 'PUT'
      ? JSON.stringify(await readJsonBody(request))
      : undefined;
  const upstream = await fetch(target.href, {
    method: request.method,
    headers,
    body,
  });
  const text = await upstream.text();
  privateResponseHeaders(response);
  response.writeHead(upstream.status, {
    'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
  });
  response.end(text);
  return true;
}

export function createLinuxHttpHandler({ manager, authenticatedUser, allowLocalDev } = {}) {
  return async function handleLinuxHttp(request, response, url) {
    if (!url.pathname.startsWith('/api/linux/')) return false;

    const user = await resolveLinuxUser(request, authenticatedUser, allowLocalDev);

    if (url.pathname === '/api/linux/capabilities' && request.method === 'GET') {
      const caps = await detectLinuxCapabilities();
      const activeSessions = user ? manager.listSessions(user.id).filter((s) => s.status === 'running').length : 0;
      const workspaceBytes = user ? await manager.measureWorkspaceBytes(user.id) : 0;
      sendJson(response, 200, {
        ...caps,
        authorized: Boolean(user),
        authRequired: !user,
        authMode: user?.mode || 'unauthenticated',
        activeSessions,
        maxSessions: manager.maxSessionsPerUser,
        workspaceBytes,
      });
      return true;
    }

    if (!user) {
      sendJson(response, 401, {
        success: false,
        error: 'Sign in required to access remote Linux workspaces.',
      });
      return true;
    }

    if (await maybeProxyToRemoteWorker(request, response, url, user)) {
      return true;
    }

    try {
      if (url.pathname === '/api/linux/sessions' && request.method === 'GET') {
        sendJson(response, 200, {
          success: true,
          sessions: manager.listSessions(user.id),
          workspaceBytes: await manager.measureWorkspaceBytes(user.id),
        });
        return true;
      }

      if (url.pathname === '/api/linux/sessions' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const session = await manager.createSession(user.id, body);
        sendJson(response, 201, { success: true, session });
        return true;
      }

      const sessMatch = url.pathname.match(/^\/api\/linux\/sessions\/([a-zA-Z0-9_-]+)(?:\/(ws-ticket|exec))?$/);
      if (sessMatch) {
        const sessionId = sessMatch[1];
        const subRoute = sessMatch[2] || '';

        if (!subRoute && request.method === 'GET') {
          const sess = manager.getSessionForUser(sessionId, user.id);
          if (!sess) {
            sendJson(response, 404, { success: false, error: 'Linux session not found.' });
            return true;
          }
          sendJson(response, 200, {
            success: true,
            session: manager.toPublicSession(sess),
            scrollbackBase64: sess.scrollback.toString('base64'),
          });
          return true;
        }

        if (!subRoute && request.method === 'DELETE') {
          const removed = manager.terminateSession(sessionId, user.id);
          if (!removed) {
            sendJson(response, 404, { success: false, error: 'Linux session not found.' });
            return true;
          }
          sendJson(response, 200, { success: true, terminated: true });
          return true;
        }

        if (subRoute === 'ws-ticket' && request.method === 'POST') {
          const ticket = manager.issueWsTicket(sessionId, user.id);
          if (!ticket) {
            sendJson(response, 404, { success: false, error: 'Linux session not found.' });
            return true;
          }
          sendJson(response, 200, { success: true, ticket, expiresInMs: WS_TICKET_TTL_MS });
          return true;
        }

        if (subRoute === 'exec' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const res = await manager.execInWorkspace(user.id, {
            sessionId: sessionId === 'default' ? null : sessionId,
            command: body.command,
            cwd: body.cwd,
            timeoutMs: body.timeoutMs,
          });
          sendJson(response, 200, { success: true, ...res });
          return true;
        }
      }

      if (url.pathname === '/api/linux/workspace/files' && request.method === 'GET') {
        const relPath = url.searchParams.get('path') || '';
        const files = await manager.listWorkspaceFiles(user.id, relPath);
        sendJson(response, 200, { success: true, path: relPath || '/', files });
        return true;
      }

      if (url.pathname === '/api/linux/workspace/file') {
        if (request.method === 'GET') {
          const relPath = url.searchParams.get('path') || '';
          const file = await manager.readWorkspaceFile(user.id, relPath);
          sendJson(response, 200, { success: true, ...file });
          return true;
        }
        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          const written = await manager.writeWorkspaceFile(user.id, body.path, {
            content: body.content,
            kind: body.kind,
          });
          sendJson(response, 200, { success: true, ...written });
          return true;
        }
        if (request.method === 'DELETE') {
          const relPath = url.searchParams.get('path') || '';
          const deleted = await manager.deleteWorkspaceFile(user.id, relPath);
          sendJson(response, 200, { success: true, ...deleted });
          return true;
        }
      }

      sendJson(response, 404, { success: false, error: `Unknown Linux endpoint: ${url.pathname}` });
      return true;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        sendJson(response, 404, { success: false, error: 'File or directory not found.' });
        return true;
      }
      if (err?.code === 'EACCES' || err?.code === 'EPERM') {
        sendJson(response, 403, { success: false, error: 'Permission denied.' });
        return true;
      }
      const msg = err instanceof Error ? err.message : 'Linux operation failed.';
      const status =
        err?.statusCode ||
        (/not found/i.test(msg) ? 404 : /prohibited|outside|escape/i.test(msg) ? 403 : 400);
      sendJson(response, status, { success: false, error: msg });
      return true;
    }
  };
}

export function createLinuxWsUpgradeHandler({ manager } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  return function handleUpgrade(request, socket, head) {
    let url;
    try {
      url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (url.pathname !== '/api/linux/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = request.headers.origin;
    if (origin && !isAllowedRequestOrigin(origin, request)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const ticket = url.searchParams.get('ticket') || '';
    const session = manager.consumeWsTicket(ticket);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      session.attachedClients.add(ws);
      session.lastActiveAt = Date.now();

      try {
        ws.send(JSON.stringify({ type: 'ready', session: manager.toPublicSession(session) }));
        if (session.scrollback.length > 0) {
          ws.send(JSON.stringify({ type: 'replay', data: session.scrollback.toString('base64') }));
        }
        if (session.status === 'exited') {
          ws.send(JSON.stringify({ type: 'exit', code: session.exitCode ?? 0 }));
        }
      } catch {
        /* ignore early disconnect */
      }

      const heartbeat = setInterval(() => {
        if (ws.readyState === 1) {
          try {
            ws.send(JSON.stringify({ type: 'ping', at: Date.now() }));
          } catch {
            /* ignore */
          }
        }
      }, HEARTBEAT_MS);
      heartbeat.unref?.();

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'input' && typeof msg.data === 'string') {
          manager.writeInput(session.id, msg.data);
        } else if (msg.type === 'resize') {
          manager.resizeSession(session.id, msg.cols, msg.rows);
        } else if (msg.type === 'signal') {
          manager.signalSession(session.id, msg.sig);
        } else if (msg.type === 'ping') {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong', at: Date.now() }));
        }
      });

      ws.on('close', () => {
        clearInterval(heartbeat);
        session.attachedClients.delete(ws);
        // Deliberately keep session running while detached so reconnect preserves state
      });
    });
  };
}

export const linuxSessionManager = new LinuxSessionManager();

export async function handleLinuxHttpRequest(request, response, url, authenticatedUser) {
  const handler = createLinuxHttpHandler({ manager: linuxSessionManager, authenticatedUser });
  return handler(request, response, url);
}

export const handleLinuxWebSocketUpgrade = createLinuxWsUpgradeHandler({
  manager: linuxSessionManager,
});
