/* ============================================================
   Toolbox Spaces — Dedicated Signaling Server for Render
   ============================================================ */

import { WebSocketServer } from 'ws';
import http from 'http';
import * as map from 'lib0/map';
import crypto from 'crypto';
import fs from 'fs';
import { handleApiRequest } from './server-handler.js';
import { handleLinuxWebSocketUpgrade } from './server-linux-sessions.js';
import { handleEnvironmentsWebSocketUpgrade } from './server-lib/environments/http-handler.js';
import { startPushDispatcher } from './server-push.js';
import { startResearchWorker } from './server-research.js';

const wsReadyStateConnecting = 0;
const wsReadyStateOpen = 1;

const pingTimeout = 30000;
const port = process.env.PORT || 4444;

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

try {
  if (fs.existsSync('.env')) {
    const envFile = fs.readFileSync('.env', 'utf-8');
    for (const line of envFile.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
} catch (e) {}

startPushDispatcher();
startResearchWorker();
const server = http.createServer(async (request, response) => {
  const urlPath = request.url?.split('?')[0] || '';
  if (urlPath === '/health' || urlPath === '/healthz') {
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    });
    response.end(JSON.stringify({ status: 'ok', service: 'toolbox-signaling', time: Date.now() }));
    return;
  }

  let handled;
  try { handled = await handleApiRequest(request, response); }
  catch {
    if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ success: false, error: 'The request could not be completed.' }));
    return;
  }
  if (handled) return;

  // An API path nothing handled is an error, not the status page below.
  if (urlPath.startsWith('/api/')) {
    response.writeHead(404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ success: false, error: `Unknown API endpoint: ${urlPath}` }));
    return;
  }

  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Toolbox Spaces Relay</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #fafafa; color: #111; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          .card { background: #fff; border: 1px solid #e5e5e5; border-radius: 12px; padding: 32px; box-shadow: 0 4px 20px rgba(0,0,0,0.06); text-align: center; max-width: 420px; }
          h1 { margin: 0 0 8px; font-size: 1.4rem; }
          p { color: #666; font-size: 0.9rem; line-height: 1.5; margin: 0; }
          .status { display: inline-flex; align-items: center; gap: 6px; color: #059669; font-weight: 600; font-size: 0.85rem; margin-top: 16px; background: #ecfdf5; padding: 4px 12px; border-radius: 999px; }
          .dot { width: 8px; height: 8px; border-radius: 50%; background: #059669; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Toolbox Spaces &amp; Payment Gateway</h1>
          <p>Signaling service &amp; Payment API are operational.</p>
          <div class="status"><span class="dot"></span> Operational</div>
        </div>
      </body>
    </html>
  `);
});

/**
 * Map from topic-name to set of subscribed clients.
 * @type {Map<string, Set<any>>}
 */
const topics = new Map();

/**
 * @param {any} conn
 * @param {object} message
 */
const sendRaw = (conn, serialized) => {
  if (conn.readyState !== wsReadyStateConnecting && conn.readyState !== wsReadyStateOpen) {
    conn.close();
    return;
  }
  try {
    conn.send(serialized);
  } catch {
    conn.close();
  }
};

const send = (conn, message) => {
  sendRaw(conn, JSON.stringify(message));
};

/**
 * Setup a new client
 * @param {any} conn
 */
const onconnection = (conn) => {
  const subscribedTopics = new Set();
  let closed = false;
  let pongReceived = true;

  const pingInterval = setInterval(() => {
    if (!pongReceived) {
      conn.close();
      clearInterval(pingInterval);
    } else {
      pongReceived = false;
      try {
        conn.ping();
      } catch (e) {
        conn.close();
      }
    }
  }, pingTimeout);

  conn.on('pong', () => {
    pongReceived = true;
  });

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pingInterval);
    subscribedTopics.forEach((topicName) => {
      const subs = topics.get(topicName);
      if (subs) {
        subs.delete(conn);
        if (subs.size === 0) {
          topics.delete(topicName);
        }
      }
    });
    subscribedTopics.clear();
  };

  conn.on('close', cleanup);
  conn.on('error', cleanup);

  conn.on('message', (message) => {
    if (typeof message === 'string' || message instanceof Buffer) {
      try {
        message = JSON.parse(message);
      } catch {
        return;
      }
    }
    if (message && message.type && !closed) {
      switch (message.type) {
        case 'subscribe':
          (Array.isArray(message.topics) ? message.topics.slice(0, 32) : []).forEach((topicName) => {
            if (typeof topicName === 'string' && topicName.length <= 256 && subscribedTopics.size < 32) {
              const topic = map.setIfUndefined(topics, topicName, () => new Set());
              topic.add(conn);
              subscribedTopics.add(topicName);
            }
          });
          break;
        case 'unsubscribe':
          (Array.isArray(message.topics) ? message.topics : []).forEach((topicName) => {
            const subs = topics.get(topicName);
            if (subs) {
              subs.delete(conn);
              subscribedTopics.delete(topicName);
              if (!subs.size) topics.delete(topicName);
            }
          });
          break;
        case 'publish':
          if (message.topic && subscribedTopics.has(message.topic)) {
            const receivers = topics.get(message.topic);
            if (receivers && receivers.size > 0) {
              message.clients = receivers.size;
              const serialized = JSON.stringify(message);
              receivers.forEach((receiver) => sendRaw(receiver, serialized));
            }
          }
          break;
        case 'ping':
          send(conn, { type: 'pong' });
      }
    }
  });
};

wss.on('connection', onconnection);

server.on('upgrade', (request, socket, head) => {
  const pathname = (request.url || '').split('?')[0];
  if (pathname === '/api/environments/ws') {
    handleEnvironmentsWebSocketUpgrade(request, socket, head);
    return;
  }
  if (pathname === '/api/linux/ws') {
    if (process.env.NODE_ENV === 'production' || process.env.TOOLBOX_LINUX_LOCAL_DEV !== '1') {
      socket.write('HTTP/1.1 410 Gone\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    handleLinuxWebSocketUpgrade(request, socket, head);
    return;
  }
  const handleAuth = (ws) => {
    wss.emit('connection', ws, request);
  };
  wss.handleUpgrade(request, socket, head, handleAuth);
});

server.listen(port, () => {
  console.log(`Toolbox Spaces Signaling Server running on port ${port}`);
});

process.on('uncaughtException', (err) => {
  console.error('[Signaling Server] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Signaling Server] Unhandled rejection:', reason);
});

