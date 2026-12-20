/* HTTP + WebSocket handlers for /api/environments/* and /api/environments/ws.
   Wired into server-handler.js (HTTP) and server.js + vite.config.ts (WS upgrade). */

import path from 'node:path';
import { WebSocketServer } from 'ws';
import { isAllowedRequestOrigin, isLocalDevelopmentRequest } from '../../server-security.js';
import { ProviderError } from './provider.js';
import { createDaytonaProvider } from './daytona-provider.js';
import { createDockerProvider } from './docker-provider.js';
import { createMemoryEnvironmentStore, createSupabaseEnvironmentStore } from './store.js';
import { EnvironmentManager, toPublicTerminal } from './session-manager.js';

const HEARTBEAT_MS = 25_000;

const CODE_TO_STATUS = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  quota_exceeded: 429,
  invalid_request: 400,
  not_running: 409,
  unsupported: 501,
  provider_not_configured: 503,
  provider_unavailable: 502,
};

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(payload));
}

function sendError(response, err) {
  if (err instanceof ProviderError) {
    const status = CODE_TO_STATUS[err.code] || 500;
    sendJson(response, status, { success: false, error: err.message, code: err.code });
    return;
  }
  console.error('[Environments API Error]:', err?.message || err);
  sendJson(response, 500, {
    success: false,
    error: 'The request could not be completed right now.',
    code: 'provider_unavailable',
  });
}

function readJsonBody(request, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new ProviderError('Request body is too large.', 'invalid_request'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ProviderError('Invalid JSON request body.', 'invalid_request'));
      }
    });
    request.on('error', () => reject(new ProviderError('Could not read request body.', 'invalid_request')));
  });
}

async function resolveUser(request, authenticatedUser) {
  if (typeof authenticatedUser === 'function') {
    const authed = await authenticatedUser(request);
    if (authed && authed.id) {
      return { id: String(authed.id), email: authed.email || '' };
    }
  }
  // Local dev stand-in ONLY when explicitly opted in off production from loopback
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.TOOLBOX_LOCAL_DEV_USER === '1' &&
    isLocalDevelopmentRequest(request)
  ) {
    return { id: '00000000-0000-0000-0000-000000000001', email: 'local@localhost' };
  }
  return null;
}

function clientIp(request) {
  const fwd = request.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return request.socket?.remoteAddress || null;
}

export function createEnvironmentsHttpHandler({ manager, authenticatedUser }) {
  return async function handleEnvironmentsHttp(request, response, url) {
    const pathname = url.pathname;
    if (pathname !== '/api/environments' && !pathname.startsWith('/api/environments/')) {
      return false;
    }

    try {
      // Config endpoint is readable by signed-in users (and also safe to return non-secret config)
      if (pathname === '/api/environments/config' && request.method === 'GET') {
        sendJson(response, 200, manager.getConfig());
        return true;
      }

      const user = await resolveUser(request, authenticatedUser);
      if (!user) {
        sendJson(response, 401, {
          success: false,
          error: 'Sign in to use Development Environments.',
          code: 'unauthenticated',
        });
        return true;
      }

      const ipAddress = clientIp(request);

      // /api/environments
      if (pathname === '/api/environments') {
        if (request.method === 'GET') {
          const environments = await manager.listEnvironments(user.id);
          sendJson(response, 200, { environments });
          return true;
        }
        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          const environment = await manager.createEnvironment(user.id, body, { ipAddress });
          sendJson(response, 202, { environment });
          return true;
        }
      }

      // Match /api/environments/:id(/...)
      const match = pathname.match(/^\/api\/environments\/([^/]+)(\/.*)?$/);
      if (!match) {
        sendJson(response, 404, { success: false, error: 'Route not found.', code: 'not_found' });
        return true;
      }
      const envId = decodeURIComponent(match[1]);
      const sub = match[2] || '';

      if (sub === '' || sub === '/') {
        if (request.method === 'GET') {
          const environment = await manager.getEnvironment(user.id, envId, { ipAddress });
          sendJson(response, 200, { environment });
          return true;
        }
        if (request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const environment = await manager.renameEnvironment(user.id, envId, body.name, { ipAddress });
          sendJson(response, 200, { environment });
          return true;
        }
        if (request.method === 'DELETE') {
          await manager.deleteEnvironment(user.id, envId, { ipAddress });
          sendJson(response, 200, { ok: true });
          return true;
        }
      }

      if (sub === '/start' && request.method === 'POST') {
        const environment = await manager.startEnvironment(user.id, envId, { ipAddress });
        sendJson(response, 200, { environment });
        return true;
      }

      if (sub === '/stop' && request.method === 'POST') {
        const environment = await manager.stopEnvironment(user.id, envId, { ipAddress });
        sendJson(response, 200, { environment });
        return true;
      }

      if (sub === '/restart' && request.method === 'POST') {
        const environment = await manager.restartEnvironment(user.id, envId, { ipAddress });
        sendJson(response, 200, { environment });
        return true;
      }

      if (sub === '/usage' && request.method === 'GET') {
        const data = await manager.getUsage(user.id, envId);
        sendJson(response, 200, data);
        return true;
      }

      if (sub === '/processes' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const result = await manager.executeCommand(user.id, envId, body, { ipAddress });
        sendJson(response, 200, result);
        return true;
      }

      // Terminals
      if (sub === '/terminals') {
        if (request.method === 'GET') {
          const sessions = await manager.listTerminals(user.id, envId);
          sendJson(response, 200, { sessions });
          return true;
        }
        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          const session = await manager.createTerminal(user.id, envId, body, { ipAddress });
          sendJson(response, 201, { session });
          return true;
        }
      }

      const termMatch = sub.match(/^\/terminals\/([^/]+)(\/ws-ticket)?$/);
      if (termMatch) {
        const sid = decodeURIComponent(termMatch[1]);
        if (termMatch[2] === '/ws-ticket' && request.method === 'POST') {
          const ticket = await manager.issueWsTicket(user.id, envId, sid);
          sendJson(response, 200, ticket);
          return true;
        }
        if (!termMatch[2] && request.method === 'DELETE') {
          await manager.deleteTerminal(user.id, envId, sid);
          sendJson(response, 200, { ok: true });
          return true;
        }
      }

      // Files
      if (sub === '/files') {
        if (request.method === 'GET') {
          const relPath = url.searchParams.get('path') || '';
          const files = await manager.listFiles(user.id, envId, relPath);
          sendJson(response, 200, { files });
          return true;
        }
        if (request.method === 'DELETE') {
          const relPath = url.searchParams.get('path') || '';
          await manager.removePath(user.id, envId, relPath);
          sendJson(response, 200, { ok: true });
          return true;
        }
      }

      if (sub === '/files/content') {
        if (request.method === 'GET') {
          const relPath = url.searchParams.get('path') || '';
          const data = await manager.readFile(user.id, envId, relPath);
          sendJson(response, 200, data);
          return true;
        }
        if (request.method === 'PUT' || request.method === 'POST') {
          const body = await readJsonBody(request);
          const file = await manager.writeFile(user.id, envId, body);
          sendJson(response, 200, { file });
          return true;
        }
      }

      if (sub === '/files/rename' && request.method === 'POST') {
        const body = await readJsonBody(request);
        await manager.renamePath(user.id, envId, body.from, body.to);
        sendJson(response, 200, { ok: true });
        return true;
      }

      if (sub === '/files/stat' && request.method === 'GET') {
        const relPath = url.searchParams.get('path') || '';
        const file = await manager.statFile(user.id, envId, relPath);
        sendJson(response, 200, { file });
        return true;
      }

      if (sub === '/files/search' && request.method === 'GET') {
        const q = url.searchParams.get('q') || '*';
        const relPath = url.searchParams.get('path') || '';
        const files = await manager.searchFiles(user.id, envId, { q, path: relPath });
        sendJson(response, 200, { files });
        return true;
      }

      if (sub === '/files/upload' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const file = await manager.writeFile(user.id, envId, {
          path: body.path,
          contentBase64: body.contentBase64,
        });
        sendJson(response, 200, { file });
        return true;
      }

      if (sub === '/files/download' && request.method === 'GET') {
        const relPath = url.searchParams.get('path') || '';
        const { buffer, path: cleanPath } = await manager.downloadFileRaw(user.id, envId, relPath);
        const filename = path.posix.basename(cleanPath).replace(/["\r\n]/g, '_');
        response.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(buffer.length),
        });
        response.end(buffer);
        return true;
      }

      // Previews
      if (sub === '/previews') {
        if (request.method === 'GET') {
          const data = await manager.listPreviews(user.id, envId);
          sendJson(response, 200, data);
          return true;
        }
        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          const preview = await manager.createPreview(user.id, envId, body.port, { ipAddress });
          sendJson(response, 200, { preview });
          return true;
        }
      }

      sendJson(response, 404, { success: false, error: 'Route not found.', code: 'not_found' });
      return true;
    } catch (err) {
      sendError(response, err);
      return true;
    }
  };
}

export function createEnvironmentsWsUpgradeHandler({ manager }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  return function handleEnvironmentsWsUpgrade(request, socket, head) {
    let url;
    try {
      url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (url.pathname !== '/api/environments/ws') {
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
        ws.send(JSON.stringify({ type: 'ready', session: toPublicTerminal(session) }));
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
          try { ws.send(JSON.stringify({ type: 'ping', at: Date.now() })); } catch { /* ignore */ }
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
          manager.writeTerminalInput(session, msg.data);
        } else if (msg.type === 'resize') {
          manager.resizeTerminal(session, msg.cols, msg.rows);
        } else if (msg.type === 'signal') {
          manager.signalTerminal(session, msg.sig);
        } else if (msg.type === 'ping') {
          if (ws.readyState === 1) {
            try { ws.send(JSON.stringify({ type: 'pong', at: msg.at ?? Date.now() })); } catch { /* ignore */ }
          }
        }
      });

      ws.on('close', () => {
        clearInterval(heartbeat);
        session.attachedClients.delete(ws);
        // Deliberately keep the PTY running so the browser can reconnect without losing work.
      });
    });
  };
}

// Default singleton wired for server.js / server-handler.js / vite.config.ts
function buildDefaultManager() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (process.env.NODE_ENV === 'production' && (!supabaseUrl || !serviceRoleKey)) {
    console.warn(
      '[Environments] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in production; falling back to volatile memory store.',
    );
  }
  const store = supabaseUrl && serviceRoleKey
    ? createSupabaseEnvironmentStore({ url: supabaseUrl, serviceRoleKey })
    : createMemoryEnvironmentStore();
  const providerChoice = String(process.env.TOOLBOX_EXECUTION_PROVIDER || 'daytona').trim().toLowerCase();
  const provider =
    providerChoice === 'docker'
      ? createDockerProvider({ env: process.env })
      : createDaytonaProvider({ env: process.env });
  return new EnvironmentManager({ provider, store });
}

export const defaultEnvironmentManager = buildDefaultManager();

export async function handleEnvironmentsHttpRequest(request, response, url, authenticatedUser) {
  const handler = createEnvironmentsHttpHandler({
    manager: defaultEnvironmentManager,
    authenticatedUser,
  });
  return handler(request, response, url);
}

export const handleEnvironmentsWebSocketUpgrade = createEnvironmentsWsUpgradeHandler({
  manager: defaultEnvironmentManager,
});
