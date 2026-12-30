/* ============================================================
   Toolbox API Request Handler
   Unified handler for /api/assistant/* and /api/payment/*
   Used by both standalone server.js and Vite dev server middleware.
   ============================================================ */

import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { handleSupporterRequest } from './server-supporters.js';
import { handleBillingRequest } from './server-billing.js';
import { handleDeviceRequest } from './server-device-specs.js';
import { handleLinuxHttpRequest } from './server-linux-sessions.js';
import { handleEnvironmentsHttpRequest } from './server-lib/environments/http-handler.js';
import { handleAssistantGateway, authenticatedUser } from './server-assistant.js';
import { handleDeveloperGatewayRequest } from './server-developer-gateway.js';
import { reserveAssistantTurn, releaseAssistantTurn, commitAssistantTurn } from './server-assistant-quota.js';
import { handleMail } from './server-mail.js';
import { handleMusic } from './server-music.js';
import { handlePushRequest } from './server-push.js';
import { handleMaps, searchNearby, searchPlaces } from './server-maps.js';
import { handleBrowserRequest } from './server-browser-routes.js';
import { handleResearch } from './server-research.js';
import { handleSpeechRequest } from './server-speech.js';
import { linkPreview } from './server-link-preview.js';
import { isBlockedHost, parseWebPage } from './server-lib/web-scraper-engine.js';
import { fetchPublicUrl, isAllowedRequestOrigin, isLocalDevelopmentRequest, privateResponseHeaders } from './server-security.js';
import {
  getWorkspaceDir,
  listWorkspaceFiles,
  writeWorkspaceFile,
  readWorkspaceFile,
  deleteWorkspaceFile,
  syncWorkspace,
  detectSystemTools,
  spawnProcess,
  killProcess,
  getProcess,
  listWorkspaceProcesses,
  proxyDevServerRequest,
  executionManager,
  exportWorkspaceArchive,
  importWorkspaceArchive
} from './server-execution-engine.js';

function appendVary(existing, token) {
  const parts = String(existing || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === token.toLowerCase())) parts.push(token);
  return parts.join(', ');
}

export function sendJson(request, response, status, payload, extraHeaders = {}) {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const raw = Buffer.from(json, 'utf8');
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  const acceptEnc = String(request?.headers?.['accept-encoding'] || '');
  const canGzip = status !== 204 && raw.length >= 2048 && /\bgzip\b/i.test(acceptEnc);
  const prevVary = response.getHeader?.('Vary');
  if (raw.length >= 2048) {
    response.setHeader?.('Vary', appendVary(prevVary, 'Accept-Encoding'));
  }
  if (canGzip) {
    const gz = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_SPEED });
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = String(gz.length);
    response.writeHead(status, headers);
    response.end(gz);
    return;
  }
  headers['Content-Length'] = String(raw.length);
  response.writeHead(status, headers);
  response.end(raw);
}

// Anonymous File Drop P2P WebRTC Signaling Relay
const fileDropRooms = new Map(); // roomCode -> { signals: [], lastActive: number }
const FILEDROP_ROOM_TTL_MS = 15 * 60 * 1000;

function cleanFileDropRooms() {
  const now = Date.now();
  for (const [room, data] of fileDropRooms.entries()) {
    if (now - data.lastActive > FILEDROP_ROOM_TTL_MS) {
      fileDropRooms.delete(room);
    }
  }
}

// Cross-origin callers allowed to read API responses. The app itself calls
// same-origin /api/... (through the Cloudflare Worker), which needs no CORS
// header at all. Extra origins come from TOOLBOX_ALLOWED_ORIGINS
// (comma-separated, e.g. "https://toolbox.example.com").
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function isAllowedOrigin(origin, request) {
  return isAllowedRequestOrigin(origin, request);
}

// The page-reading routes fetch the open web for the Assistant and the Browser tool. Signed-in
// people use them freely; anonymous callers get a small allowance per address and in total,
// so a deployment is never an open, unlimited proxy for anyone on the internet.
const ANON_PROXY = { perAddress: 30, total: 300, windowMs: 60_000 };
const anonByAddress = new Map();
let anonTotal = [];
// A WebRTC signal is an SDP blob or an ICE candidate. 128 KB is far more
// than any real one, and keeps the relay from being used as free storage.
const FILEDROP_MAX_SIGNAL_BYTES = 128 * 1024;

// File Drop is anonymous, so it needs a limit of its own. It cannot share the
// proxy bucket above: a receiver polls every two seconds and two people on one
// home address would exhaust 30 requests a minute before a transfer finished.
//
// The relay is also the only way to discover a room, so a room code is the
// secret. Codes are ten characters from a 32-symbol alphabet (~2^50), which is
// why guessing is hopeless even at the tolerated miss rate; six characters
// (2^30) was enumerable in a few hours at polling speed.
const FILEDROP_LIMITS = {
  pollPerMinute: 150,
  signalPerMinute: 60,
  missPerMinute: 60,
  maxRooms: 2000,
  maxRoomBytes: 512 * 1024
};
const FILEDROP_ROOM_CODE_RE = /^[A-Z0-9]{6,16}$/;
const filedropBuckets = new Map(); // address -> { poll: [], signal: [], miss: [], lastSeen }

function filedropLimited(kind, address) {
  const now = Date.now();
  const key = address || 'unknown';
  let bucket = filedropBuckets.get(key);
  if (bucket) filedropBuckets.delete(key);
  else bucket = { poll: [], signal: [], miss: [], lastSeen: now };
  filedropBuckets.set(key, bucket);
  bucket.lastSeen = now;
  const limit = FILEDROP_LIMITS[`${kind}PerMinute`];
  bucket[kind] = bucket[kind].filter(at => now - at < 60_000);
  if (bucket[kind].length >= limit) return true;
  bucket[kind].push(now);
  if (filedropBuckets.size > 5000) {
    for (const [key2, b] of filedropBuckets) {
      if (now - b.lastSeen > 60_000) filedropBuckets.delete(key2);
    }
    while (filedropBuckets.size > 5000) {
      const oldestKey = filedropBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      filedropBuckets.delete(oldestKey);
    }
  }
  return false;
}

function filedropReject(response, status, error, retryAfter) {
  const headers = { 'Content-Type': 'application/json' };
  if (retryAfter) headers['Retry-After'] = String(retryAfter);
  response.writeHead(status, headers);
  response.end(JSON.stringify({ success: false, error }));
}

const PROXY_ROUTES = new Set(['/api/link-preview', '/api/assistant/search', '/api/assistant/browser/search', '/api/assistant/browser/fetch', '/api/assistant/browser/scrape', '/api/assistant/browser/images', '/api/assistant/browser/fetch-binary', '/api/music/youtube/search', '/api/music/youtube/playlist']);

function callerAddress(request) {
  const forwarded = String(request.headers['cf-connecting-ip'] || request.headers['x-real-ip'] || String(request.headers['x-forwarded-for'] || '').split(',')[0] || '').trim();
  return forwarded || request.socket?.remoteAddress || 'unknown';
}

async function proxyAllowed(request, response) {
  if (isLocalDevelopmentRequest(request)) return true;
  let user = null;
  try { user = await authenticatedUser(request); } catch { user = null; }
  if (user) return true;
  const now = Date.now();
  anonTotal = anonTotal.filter(at => now - at < ANON_PROXY.windowMs);
  const address = callerAddress(request);
  const hits = (anonByAddress.get(address) || []).filter(at => now - at < ANON_PROXY.windowMs);
  if (hits.length >= ANON_PROXY.perAddress || anonTotal.length >= ANON_PROXY.total) {
    const oldest = Math.min(...(hits.length >= ANON_PROXY.perAddress ? hits : anonTotal));
    response.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(Math.max(1, Math.ceil((oldest + ANON_PROXY.windowMs - now) / 1000))) });
    response.end(JSON.stringify({ success: false, error: 'Too many web requests. Sign in to Toolbox or wait a minute.' }));
    return false;
  }
  hits.push(now);
  anonByAddress.delete(address);
  anonByAddress.set(address, hits);
  anonTotal.push(now);
  if (anonByAddress.size > 5000) {
    for (const [key, list] of anonByAddress) if (!list.some(at => now - at < ANON_PROXY.windowMs)) anonByAddress.delete(key);
    while (anonByAddress.size > 5000) {
      const oldestKey = anonByAddress.keys().next().value;
      if (oldestKey === undefined) break;
      anonByAddress.delete(oldestKey);
    }
  }
  return true;
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export async function handleApiRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  privateResponseHeaders(response);

  // Developer Platform Runtime Gateway (/api/developer/v1/*) manages its own
  // per-API-key CORS (allowed_origins) and server-to-server Bearer verification.
  if (url.pathname.startsWith('/api/developer/v1')) {
    if (await handleDeveloperGatewayRequest(request, response, url)) return true;
  }

  // CORS headers: only echo back origins we trust, never '*'.
  const origin = request.headers.origin || '';
  if (origin && !isAllowedOrigin(origin, request)) {
    response.writeHead(403, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ success: false, error: 'This origin is not allowed to access Toolbox.' }));
    return true;
  }
  if (isAllowedOrigin(origin, request)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
  }
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Toolbox-Signature, X-Idempotency-Key, X-Turn-Id');

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return true;
  }

  if (await handleSupporterRequest(request, response, url)) return true;
  if (await handleBillingRequest(request, response, url)) return true;
  if (await handlePushRequest(request, response, url, authenticatedUser)) return true;

  // --- Toolbox Development Environments API (Daytona / provider-independent) ---
  if (await handleDeviceRequest(request, response, url)) return true;
  if (
    (url.pathname === '/api/environments' || url.pathname.startsWith('/api/environments/')) &&
    (await handleEnvironmentsHttpRequest(request, response, url, authenticatedUser))
  ) {
    return true;
  }

  // Legacy host-level /api/linux/* is strictly disabled in production so arbitrary user
  // commands never run on the Render API server.
  if (url.pathname.startsWith('/api/linux/')) {
    if (process.env.NODE_ENV === 'production' || process.env.TOOLBOX_LINUX_LOCAL_DEV !== '1') {
      response.writeHead(410, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({
        success: false,
        code: 'unsupported',
        error: 'Legacy host Linux endpoint is disabled. Use /api/environments instead.',
      }));
      return true;
    }
    if (await handleLinuxHttpRequest(request, response, url, authenticatedUser)) {
      return true;
    }
  }

  if (url.pathname.startsWith('/api/ide/')) {
    // These endpoints run real shell commands on the host machine. They are
    // only served to the developer's own browser on a local dev server:
    // loopback connection, no proxy in between, and a localhost Origin
    // (blocks drive-by requests from other websites). Deployed servers
    // behind Vercel/Render always get 403.
    // In production the whole API is off unless TOOLBOX_IDE_HOST_EXEC=1.
    const remote = request.socket?.remoteAddress || '';
    const loopback = /^(::1|127\.|::ffff:127\.)/.test(remote);
    const sameMachineOrigin = isLocalDevelopmentRequest(request);
    const proxied = Boolean(request.headers['x-forwarded-for'] || request.headers['x-real-ip'] || request.headers['x-vercel-id'] || request.headers['x-forwarded-host'] || request.headers['cf-connecting-ip']);
    const disabled = process.env.TOOLBOX_IDE_HOST_EXEC === '0'
      || (process.env.NODE_ENV === 'production' && process.env.TOOLBOX_IDE_HOST_EXEC !== '1');
    if (disabled || !loopback || proxied || !sameMachineOrigin) {
      response.writeHead(403, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: 'Host command execution is only available on a local development server.' }));
      return true;
    }
    if (request.method === 'POST' && !/application\/json/i.test(request.headers['content-type'] || '')) {
      response.writeHead(415, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: 'Expected application/json.' }));
      return true;
    }
    // 1. Dev Server Reverse Proxy Preview (/api/ide/preview/:port/*)
    const previewMatch = url.pathname.match(/^\/api\/ide\/preview\/(\d+)/);
    if (previewMatch) {
      proxyDevServerRequest(previewMatch[1], request, response);
      return true;
    }

    // Helper to read request body as JSON
    const readJsonBody = () => new Promise((resolve, reject) => {
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch (err) {
          reject(new Error('Invalid JSON payload'));
        }
      });
      request.on('error', reject);
    });

    try {
      // 2. Health & Capabilities Toolchain Detection
      if ((url.pathname === '/api/ide/health' || url.pathname === '/api/ide/capabilities') && request.method === 'GET') {
        const tools = await detectSystemTools();
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          success: true,
          status: 'ok',
          platform: process.platform,
          arch: process.arch,
          tools,
          capabilities: executionManager.getCapabilities()
        }));
        return true;
      }

      // 3. Workspace Archive Export & Import (Durable Storage Sync)
      if (url.pathname === '/api/ide/workspace/archive') {
        const wsId = url.searchParams.get('workspaceId') || url.searchParams.get('id') || 'default';
        if (request.method === 'GET') {
          const archive = await exportWorkspaceArchive(wsId);
          sendJson(request, response, 200, { success: true, archive });
          return true;
        }
        if (request.method === 'POST') {
          const data = await readJsonBody();
          const files = Array.isArray(data.files) ? data.files : [];
          const result = await importWorkspaceArchive(wsId, files);
          sendJson(request, response, 200, { success: true, ...result });
          return true;
        }
      }

      // 4. Workspace File Synchronization
      if (url.pathname === '/api/ide/workspace/sync' && request.method === 'POST') {
        const data = await readJsonBody();
        const wsId = data.workspaceId || data.id || 'default';
        const files = Array.isArray(data.files) ? data.files : [];
        const result = await syncWorkspace(wsId, files);
        sendJson(request, response, 200, { success: true, ...result });
        return true;
      }

      // 4. List Workspace Files on Disk
      if (url.pathname === '/api/ide/workspace/files' && request.method === 'GET') {
        const wsId = url.searchParams.get('workspaceId') || url.searchParams.get('id') || 'default';
        const files = await listWorkspaceFiles(wsId);
        sendJson(request, response, 200, { success: true, files });
        return true;
      }

      // 5. Read Workspace File
      if (url.pathname === '/api/ide/workspace/file' && request.method === 'GET') {
        const wsId = url.searchParams.get('workspaceId') || url.searchParams.get('id') || 'default';
        const filePath = url.searchParams.get('path') || '';
        const content = await readWorkspaceFile(wsId, filePath);
        response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end(content);
        return true;
      }

      // 6. Write Workspace File
      if (url.pathname === '/api/ide/workspace/file' && request.method === 'POST') {
        const data = await readJsonBody();
        const wsId = data.workspaceId || data.id || 'default';
        const filePath = data.path || '';
        const content = data.content ?? '';
        const meta = await writeWorkspaceFile(wsId, filePath, content);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: true, file: meta }));
        return true;
      }

      // 7. Delete Workspace File
      if (url.pathname === '/api/ide/workspace/file' && request.method === 'DELETE') {
        const wsId = url.searchParams.get('workspaceId') || 'default';
        const filePath = url.searchParams.get('path') || '';
        const deleted = await deleteWorkspaceFile(wsId, filePath);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: true, deleted }));
        return true;
      }

      // 8. Real Command Execution (Spawn)
      if (url.pathname === '/api/ide/exec' && request.method === 'POST') {
        const data = await readJsonBody();
        const wsId = data.workspaceId || data.id || 'default';
        const cmd = String(data.command || data.cmd || '').trim();
        if (!cmd) {
          response.writeHead(400, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: 'Command is required' }));
          return true;
        }

        const proc = spawnProcess(wsId, cmd, {
          cwd: data.cwd || '',
          env: data.env || {},
          timeoutMs: data.timeoutMs || 300000
        });

        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          success: true,
          processId: proc.id,
          pid: proc.pid,
          status: proc.status,
          cwd: proc.cwd,
          startedAt: proc.startedAt
        }));
        return true;
      }

      // 9. Real-time Output Streaming via Server-Sent Events (SSE)
      if (url.pathname === '/api/ide/exec/stream' && request.method === 'GET') {
        const processId = url.searchParams.get('processId');
        const proc = getProcess(processId);

        if (!proc) {
          response.writeHead(404, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: `Process ${processId} not found` }));
          return true;
        }

        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });

        // Flush any past output buffer
        for (const entry of proc.outputHistory) {
          response.write(`event: output\ndata: ${JSON.stringify(entry)}\n\n`);
        }

        // Flush any already-detected ports
        for (const port of proc.detectedPorts) {
          response.write(`event: port\ndata: ${JSON.stringify({ type: 'port', port })}\n\n`);
        }

        // If process already finished, send exit event and close stream
        if (proc.status !== 'RUNNING') {
          response.write(`event: exit\ndata: ${JSON.stringify({
            type: 'exit',
            exitCode: proc.exitCode,
            status: proc.status,
            durationMs: (proc.endedAt || Date.now()) - proc.startedAt
          })}\n\n`);
          response.end();
          return true;
        }

        // Listen for live events
        const listener = (event) => {
          try {
            response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
            if (event.type === 'exit') {
              proc.listeners.delete(listener);
              response.end();
            }
          } catch (err) {
            proc.listeners.delete(listener);
          }
        };

        proc.listeners.add(listener);
        request.on('close', () => {
          proc.listeners.delete(listener);
        });

        return true;
      }

      // 10. Kill / Terminate Process
      if (url.pathname === '/api/ide/exec/kill' && request.method === 'POST') {
        const data = await readJsonBody();
        const processId = data.processId;
        const signal = data.signal || 'SIGTERM';
        const killed = killProcess(processId, signal);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: true, killed }));
        return true;
      }

      // 11. List Active & Recent Processes
      if (url.pathname === '/api/ide/processes' && request.method === 'GET') {
        const wsId = url.searchParams.get('workspaceId') || 'default';
        const list = listWorkspaceProcesses(wsId);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: true, processes: list }));
        return true;
      }
    } catch (err) {
      console.error('[API /api/ide Error]:', err);
      response.writeHead(500, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: err.message }));
      return true;
    }
  }

  // --- Anonymous File Drop Signaling Relay ---
  if (url.pathname.startsWith('/api/filedrop/')) {
    cleanFileDropRooms();

    if (url.pathname === '/api/filedrop/signal' && request.method === 'POST') {
      if (filedropLimited('signal', callerAddress(request))) {
        filedropReject(response, 429, 'Too many signals. Slow down.', 60);
        request.resume();
        return true;
      }
      // A signal is a WebRTC offer/answer or ICE candidate: a few KB at most.
      // Without a cap, one request can hold the whole process's heap.
      let body = '';
      let tooBig = false;
      request.on('data', chunk => {
        if (tooBig) return;
        body += chunk;
        if (Buffer.byteLength(body) > FILEDROP_MAX_SIGNAL_BYTES) {
          tooBig = true;
          response.writeHead(413, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: 'That signal is too large.' }));
          request.destroy();
        }
      });
      request.on('end', () => {
        if (tooBig) return;
        try {
          const data = JSON.parse(body);
          const roomCode = String(data.roomCode || data.room || '').toUpperCase().trim();
          const senderId = data.senderId || data.clientId;
          if (!roomCode || !senderId) {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ success: false, error: 'roomCode and senderId required.' }));
            return;
          }
          if (!FILEDROP_ROOM_CODE_RE.test(roomCode)) {
            filedropReject(response, 400, 'That room code is not valid.');
            return;
          }
          if (String(senderId).length > 128) {
            filedropReject(response, 400, 'That sender id is not valid.');
            return;
          }

          if (!fileDropRooms.has(roomCode)) {
            if (fileDropRooms.size >= FILEDROP_LIMITS.maxRooms) {
              cleanFileDropRooms();
              if (fileDropRooms.size >= FILEDROP_LIMITS.maxRooms) {
                filedropReject(response, 503, 'The relay is busy. Try again shortly.', 30);
                return;
              }
            }
            fileDropRooms.set(roomCode, { signals: [], bytes: 0, lastActive: Date.now() });
          }
          const room = fileDropRooms.get(roomCode);
          room.lastActive = Date.now();
          const payload = JSON.stringify(data.payload ?? null);
          if (payload.length > FILEDROP_MAX_SIGNAL_BYTES) {
            response.writeHead(413, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ success: false, error: 'That signal is too large.' }));
            return;
          }
          const signal = {
            id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            sender_id: senderId,
            senderId: senderId,
            message_type: data.type,
            type: data.type,
            payload: data.payload,
            created_at: new Date().toISOString(),
            timestamp: Date.now()
          };
          signal.bytes = Buffer.byteLength(payload, 'utf8') + 96;
          room.signals.push(signal);
          room.bytes = (room.bytes || 0) + signal.bytes;
          // 80 signals is the old cap; the byte ceiling is what actually bounds
          // memory now that a single signal can be 128 KB.
          while (room.signals.length > 80 || room.bytes > FILEDROP_LIMITS.maxRoomBytes) {
            const dropped = room.signals.shift();
            if (!dropped) break;
            room.bytes -= dropped.bytes || 0;
          }
          if (room.bytes < 0) room.bytes = 0;

          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: true }));
        } catch (err) {
          response.writeHead(500, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: err.message }));
        }
      });
      return true;
    }

    if (url.pathname === '/api/filedrop/poll' && request.method === 'GET') {
      const address = callerAddress(request);
      if (filedropLimited('poll', address)) {
        filedropReject(response, 429, 'Too many polls. Slow down.', 60);
        return true;
      }
      const roomCode = String(url.searchParams.get('room') || url.searchParams.get('roomCode') || '').toUpperCase().trim();
      const clientId = url.searchParams.get('clientId') || url.searchParams.get('senderId') || '';
      const since = url.searchParams.get('since') || '0';
      if (!FILEDROP_ROOM_CODE_RE.test(roomCode)) {
        filedropReject(response, 400, 'That room code is not valid.');
        return true;
      }

      const room = fileDropRooms.get(roomCode);
      if (!room) {
        // A receiver polls before the sender has signalled, so a miss is normal;
        // a burst of them from one address is someone guessing at room codes.
        if (filedropLimited('miss', address)) {
          filedropReject(response, 429, 'Too many unknown rooms. Slow down.', 60);
          return true;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: true, signals: [] }));
        return true;
      }

      room.lastActive = Date.now();
      const sinceMs = isNaN(Number(since)) ? new Date(since).getTime() : Number(since);
      const filtered = room.signals.filter(s => {
        const isNotSelf = s.senderId !== clientId && s.sender_id !== clientId;
        const isAfter = s.timestamp > sinceMs || new Date(s.created_at).getTime() > sinceMs;
        return isNotSelf && isAfter;
      });

      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: true, signals: filtered, timestamp: Date.now() }));
      return true;
    }
  }

  // --- Toolbox Payment REST API ---
  if (url.pathname.startsWith('/api/payment/')) {
    // No payment provider is wired to these routes (real contributions go
    // through /api/supporters/verify, which checks with Flutterwave), so never
    // claim a payment was verified.
    if (url.pathname === '/api/payment/verify' && request.method === 'GET') {
      const ref = url.searchParams.get('reference');
      response.writeHead(501, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ status: 'unavailable', reference: ref, verified: false, error: 'Payment verification is not configured on this server.' }));
      return true;
    }

    if (url.pathname === '/api/payment/webhook' && request.method === 'POST') {
      let body = '';
      let tooBig = false;
      request.on('data', chunk => {
        if (tooBig) return;
        body += chunk;
        if (body.length > 256 * 1024) {
          tooBig = true;
          response.writeHead(413, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ received: false, verified: false, error: 'That webhook payload is too large.' }));
          request.destroy();
        }
      });
      request.on('end', () => {
        if (tooBig) return;
        const secret = process.env.TOOLBOX_WEBHOOK_SECRET || '';
        if (!secret) {
          response.writeHead(503, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ received: false, verified: false, error: 'Webhook secret is not configured.' }));
          return;
        }
        const signature = request.headers['x-toolbox-signature'] || request.headers['x-paystack-signature'] || '';
        const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
        const isValid = safeEqualHex(signature, expected);
        response.writeHead(isValid ? 200 : 401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ received: isValid, verified: isValid }));
      });
      return true;
    }
  }

  // --- Toolbox Automotive Data Proxy API ---
  if (url.pathname.startsWith('/api/automotive/')) {
    if (url.pathname === '/api/automotive/resolve' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Query parameter "q" is required.' }));
        return true;
      }
      try {
        const parts = q.split(/\s+/);
        const make = parts[0];
        const modelQuery = parts.slice(1).join(' ').toLowerCase();

        // 1. Fetch NHTSA Data
        let nhtsaResults = [];
        try {
          const vpicUrl = `https://vpic.nhtsa.dot.gov/api/vehicles/getmodelsformake/${encodeURIComponent(make)}?format=json`;
          const vpicRes = await fetch(vpicUrl, { headers: { 'User-Agent': 'ToolboxAutomotiveProxy/1.0' } });
          if (vpicRes.ok) {
            const data = await vpicRes.json();
            const apiResults = data.Results || [];
            nhtsaResults = modelQuery 
              ? apiResults.filter(r => r.Model_Name.toLowerCase().includes(modelQuery))
              : apiResults;
          }
        } catch (e) {
          console.warn('[Automotive Proxy] NHTSA error:', e.message);
        }

        // 2. Fetch Wikipedia Meta (Search)
        let wikiExtract = null;
        let wikiImage = null;
        let wikiTitle = null;
        try {
          const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q + ' car')}&utf8=&format=json&srlimit=1`;
          const searchRes = await fetch(searchUrl, { headers: { 'User-Agent': 'ToolboxAutomotiveProxy/1.0' } });
          const searchData = await searchRes.json();
          const firstResult = searchData.query?.search?.[0];
          
          if (firstResult) {
            wikiTitle = firstResult.title;
            const detailUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|pageimages&exintro=1&explaintext=1&pithumbsize=800&titles=${encodeURIComponent(firstResult.title)}&format=json`;
            const detailRes = await fetch(detailUrl, { headers: { 'User-Agent': 'ToolboxAutomotiveProxy/1.0' } });
            const detailData = await detailRes.json();
            const pages = detailData.query?.pages || {};
            const pageId = Object.keys(pages)[0];
            if (pageId && pageId !== '-1') {
              wikiExtract = pages[pageId].extract;
              wikiImage = pages[pageId].thumbnail?.source;
            }
          }
        } catch (e) {
          console.warn('[Automotive Proxy] Wikipedia error:', e.message);
        }
          
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ 
          success: true, 
          results: nhtsaResults,
          meta: {
            title: wikiTitle,
            extract: wikiExtract,
            image: wikiImage
          }
        }));
        return true;
      } catch (err) {
        response.writeHead(500, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: err.message }));
        return true;
      }
    }

    if (url.pathname === '/api/automotive/specs' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ 
        success: true, 
        specs: { note: 'Server-side specs proxy operational.', query: q }
      }));
      return true;
    }

    if (url.pathname === '/api/automotive/assets' && request.method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      // Securely serve from /assets/automotive
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: 'Asset pending licensing or unavailable.' }));
      return true;
    }
  }

  // --- Toolbox Mail Client API (server-mail.js) ---
  if (url.pathname.startsWith('/api/mail/')) return handleMail(request, response, url);
  if (url.pathname.startsWith('/api/music/')) {
    if (PROXY_ROUTES.has(url.pathname) && !(await proxyAllowed(request, response))) return true;
    return handleMusic(request, response, url);
  }
  if (url.pathname.startsWith('/api/maps/')) {
    // Maps calls spend paid third-party quota (TomTom/Foursquare/HERE/Google),
    // so they get the same anonymous rate limit as every other proxy route.
    if (!(await proxyAllowed(request, response))) return true;
    return handleMaps(request, response, url);
  }

  // --- Link previews for Messages ---
  if (url.pathname === '/api/link-preview' && request.method === 'GET') {
    if (!(await proxyAllowed(request, response))) return true;
    try {
      const data = await linkPreview(url.searchParams.get('url'));
      sendJson(request, response, 200, { success: true, ...data }, { 'Cache-Control': 'private, max-age=3600' });
    } catch (err) {
      sendJson(request, response, err.status || 200, { success: false, error: err.message || 'No preview.' });
    }
    return true;
  }

  // --- The Assistant's live browser (a real Chromium over CDP) ---
  if (url.pathname.startsWith('/api/browser/')) return handleBrowserRequest(request, response, url);
  if (url.pathname.startsWith('/api/assistant/tasks')) return handleResearch(request, response, url);

  if (PROXY_ROUTES.has(url.pathname) && !(await proxyAllowed(request, response))) return true;

  // --- Assistant Binary Proxy ---
  if (url.pathname === '/api/assistant/browser/fetch-binary' && request.method === 'GET') {
    const targetUrl = (url.searchParams.get('url') || '').trim();
    if (!targetUrl) {
      response.writeHead(400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: 'URL parameter is required.' }));
      return true;
    }
    try {
      const u = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
      if (isBlockedHost(u.hostname)) {
        response.writeHead(403, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Host is blocked.' }));
        return true;
      }
      const binRes = await fetchPublicUrl(u.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(15000)
      });
      if (!binRes.ok) {
        response.writeHead(binRes.status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: `HTTP ${binRes.status}` }));
        return true;
      }
      const contentType = binRes.headers.get('content-type') || 'application/octet-stream';
      const buffer = Buffer.from(await binRes.arrayBuffer());
      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': buffer.length,
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'X-Content-Type-Options': 'nosniff'
      });
      response.end(buffer);
      return true;
    } catch (err) {
      response.writeHead(500, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: err.message }));
      return true;
    }
  }

  // --- Assistant Proxy API ---
  if (await handleSpeechRequest(request, response, url)) return true;
  if (url.pathname.startsWith('/api/assistant/v2/')) {
    return handleAssistantGateway(request, response, url);
  }

  if (url.pathname.startsWith('/api/assistant/')) {
    if (url.pathname === '/api/assistant/status' && request.method === 'GET') {
      const hasGeminiKey = !!process.env.GEMINI_API_KEY;
      const hasGroqKey = !!process.env.GROQ_API_KEY;
      const hasOpenAiKey = !!process.env.OPENAI_API_KEY;
      const hasOpenRouterKey = !!process.env.OPENROUTER_API_KEY;
      const hasDeepSeekKey = !!process.env.DEEPSEEK_API_KEY;
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({
        status: 'ready',
        hasGeminiKey,
        hasGroqKey,
        hasOpenAiKey,
        hasOpenRouterKey,
        hasDeepSeekKey,
        supportedProviders: ['gemini', 'groq', 'openai', 'openrouter', 'deepseek', 'ollama', 'local'],
        timestamp: Date.now()
      }));
      return true;
    }

    if (url.pathname === '/api/assistant/chat' && request.method === 'POST') {
      let user = null;
      try { user = await authenticatedUser(request); } catch {
        response.writeHead(503, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Could not verify your Toolbox session. Try again.' }));
        return true;
      }
      if (!user) {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Sign in to Toolbox to use the Assistant.' }));
        return true;
      }
      let rawBody = '';
      for await (const chunk of request) {
        rawBody += chunk;
        if (Buffer.byteLength(rawBody) > 2 * 1024 * 1024) {
          response.writeHead(413, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: 'The request is too large.' }));
          return true;
        }
      }
      let reservation = null;
      try {
        let payload;
        try { payload = rawBody ? JSON.parse(rawBody) : {}; }
        catch { throw Object.assign(new Error('Invalid request'), { status: 400 }); }
        if (!payload || typeof payload!=='object' || Array.isArray(payload)) throw Object.assign(new Error('Invalid request'), { status: 400 });
        const { history = [], systemInstruction = '' } = payload;
        if (!Array.isArray(history) || !history.length || history.length>240 || history.some(message => !message || !['user','assistant'].includes(message.role) || typeof message.content!=='string' || !message.content.trim()) || !history.some(message => message.role==='user') || typeof systemInstruction!=='string') {
          response.writeHead(400, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ success: false, error: 'A conversation is required.' }));
          return true;
        }
        // Older clients use the same authenticated routing, daily allowances and budget.
        const messages=[...(systemInstruction?[{role:'system',content:systemInstruction}]:[]),...history];
        const forwarded={method:'POST',headers:request.headers,socket:request.socket,
          async *[Symbol.asyncIterator](){yield JSON.stringify({messages,mode:'auto'});}};
        let output='',status=200;
        const bridge={headersSent:false,destroyed:false,
          writeHead(code){status=code;this.headersSent=true;},
          write(chunk){output+=String(chunk);return true;},end(chunk=''){output+=String(chunk);},
          on:(...args)=>response.on?.(...args),off:(...args)=>response.off?.(...args)};
        await handleAssistantGateway(forwarded,bridge,new URL('http://localhost/api/assistant/v2/chat'));
        let text='',error='';
        for(const line of output.split('\n')){
          if(!line.startsWith('data:'))continue;
          try {const event=JSON.parse(line.slice(5));
            if(event.error){error=typeof event.error==='string'?event.error:event.error.message;status=event.status||503;}
            for(const choice of event.choices||[])text+=choice.delta?.content||'';
          }catch{/* Stream terminator. */}
        }
        if(status!==200||error||!text){
          if(!error)try{error=JSON.parse(output).error;}catch{/* Generic retry copy below. */}
          response.writeHead(status===200?503:status,{'Content-Type':'application/json'});
          response.end(JSON.stringify({success:false,error:error||'The Assistant is temporarily busy. Please try again shortly.'}));
          return true;
        }
        response.writeHead(200,{'Content-Type':'application/json'});
        response.end(JSON.stringify({success:true,text}));
      } catch (error) {
        if (reservation?.allowed) await releaseAssistantTurn(user, reservation, request);
        response.writeHead(error.status || 500, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'The Assistant request could not be completed.' }));
      }
      return true;
    }

    if (url.pathname === '/api/assistant/search' && (request.method === 'GET' || request.method === 'POST')) {
      const q = (url.searchParams.get('q') || url.searchParams.get('query') || '').trim();
      const searchType = (url.searchParams.get('type') || 'places').toLowerCase();
      const lat = parseFloat(url.searchParams.get('lat'));
      const lng = parseFloat(url.searchParams.get('lng'));

      if (!q) {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Query parameter "q" is required.' }));
        return true;
      }

      if (searchType === 'web') {
        // 1. Direct domain/URL check: if user passes an explicit URL or domain name (e.g. containerbrick.com)
        const domainRegex = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/.*)?$/i;
        if (domainRegex.test(q)) {
          const targetUrl = q.startsWith('http') ? q : `https://${q}`;
          try {
            const targetU = new URL(targetUrl);
            if (!isBlockedHost(targetU.hostname)) {
              const pageRes = await fetchPublicUrl(targetUrl, {
                headers: { 'User-Agent': 'ToolboxBrowser/2.0 (Direct URL Reader)' },
                signal: AbortSignal.timeout(10000)
              });
              if (pageRes.ok) {
                const html = await pageRes.text();
                const parsed = parseWebPage(html, targetUrl);
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({
                  success: true,
                  query: q,
                  isDirectUrl: true,
                  results: [{
                    title: parsed.title || targetU.hostname,
                    url: targetUrl,
                    snippet: parsed.description || (parsed.textExcerpt ? parsed.textExcerpt.slice(0, 260) : '') || `Web page from ${targetU.hostname}`,
                    verified: true
                  }]
                }));
                return true;
              }
            }
          } catch (err) {
            console.warn('[Assistant Search] Direct URL fetch error:', err);
          }
        }

        // 2. Multi-source web search via DuckDuckGo HTML
        try {
          const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
          const ddgRes = await fetch(ddgUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9'
            },
            signal: AbortSignal.timeout(12000)
          });

          if (ddgRes.ok) {
            const html = await ddgRes.text();
            const results = [];
            const resultBlocks = html.split(/class="result__body/g).slice(1, 9);
            for (const block of resultBlocks) {
              const urlMatch = block.match(/href="([^"]+uddg=([^"&]+)[^"]*)"/) || block.match(/class="result__url"[^>]*href="([^"]+)"/);
              let itemUrl = '';
              if (urlMatch) {
                itemUrl = urlMatch[2] ? decodeURIComponent(urlMatch[2]) : urlMatch[1];
              }
              const titleMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/) || block.match(/class="result__title"[^>]*>([\s\S]*?)<\/h2>/);
              let title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : '';
              const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
              let snippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, '').trim() : '';

              if (itemUrl && (itemUrl.startsWith('http') || itemUrl.startsWith('//'))) {
                const fullItemUrl = itemUrl.startsWith('//') ? `https:${itemUrl}` : itemUrl;
                try {
                  const u = new URL(fullItemUrl);
                  if (!isBlockedHost(u.hostname) && !u.hostname.includes('duckduckgo.com')) {
                    results.push({
                      title: title || u.hostname,
                      url: fullItemUrl,
                      snippet: snippet || `Web result for "${q}"`,
                      verified: true
                    });
                  }
                } catch {}
              }
            }

            if (results.length > 0) {
              response.writeHead(200, { 'Content-Type': 'application/json' });
              response.end(JSON.stringify({
                success: true,
                query: q,
                results: results.slice(0, 6)
              }));
              return true;
            }
          }
        } catch (err) {
          console.warn('[Assistant Search] Multi-source DDG search error:', err);
        }

        // 3. Fallback to Wikipedia summary if search engine is unreachable
        try {
          const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`;
          const u = new URL(wikiUrl);
          if (!isBlockedHost(u.hostname)) {
            const wikiRes = await fetch(wikiUrl, { headers: { 'User-Agent': 'ToolboxAssistant/2.0' } });
            if (wikiRes.ok) {
              const data = await wikiRes.json();
              response.writeHead(200, { 'Content-Type': 'application/json' });
              response.end(JSON.stringify({
                success: true,
                query: q,
                results: [{
                  title: data.title || q,
                  url: data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(q)}`,
                  snippet: data.extract || data.description || '',
                  verified: true
                }]
              }));
              return true;
            }
          }
        } catch (err) {
          console.warn('[Assistant Search] Wikipedia fallback fetch failed:', err);
        }

        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          success: true,
          query: q,
          results: [{
            title: q,
            url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
            snippet: `Web search for "${q}". Verified results available via the browser tool.`,
            verified: true
          }]
        }));
        return true;
      }

      // Places: live OpenStreetMap search around the given point (see server-maps.js).
      const near = Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
      try {
        const { places, radius } = near
          ? await searchNearby({ q, near, limit: 20 })
          : { places: (await searchPlaces(q, { limit: 10 })).map(p => ({ ...p })), radius: null };
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({
          success: true,
          query: q,
          type: 'places',
          radius,
          places: places.map(p => ({ ...p, distanceKm: Number.isFinite(p.distanceM) ? Math.round(p.distanceM / 100) / 10 : undefined })),
          count: places.length,
        }));
      } catch (err) {
        response.writeHead(502, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, query: q, type: 'places', places: [], error: err?.message || 'Place search failed' }));
      }
      return true;
    }

    // --- Browser Live Web Search Endpoint ---
    if (url.pathname === '/api/assistant/browser/search') {
      const q = (url.searchParams.get('query') || url.searchParams.get('q') || '').trim();
      if (!q) {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Query parameter "query" is required.' }));
        return true;
      }

      try {
        const searchResults = [];
        const searchCtrl = new AbortController();
        const searchTimer = setTimeout(() => searchCtrl.abort(), 12000);

        // 1. Live Web Search via DuckDuckGo HTML engine
        try {
          const ddgRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 ToolboxBrowser/2.0',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9'
            },
            signal: searchCtrl.signal
          });

          if (ddgRes.ok) {
            const html = await ddgRes.text();
            const titleRegex = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
            const snippetRegex = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

            const links = [];
            let m;
            while ((m = titleRegex.exec(html)) !== null) {
              let rawUrl = m[1];
              const uddgMatch = rawUrl.match(/[?&]uddg=([^&]+)/);
              if (uddgMatch) {
                try { rawUrl = decodeURIComponent(uddgMatch[1]); } catch {}
              }
              const cleanTitle = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
              if (rawUrl && !rawUrl.includes('duckduckgo.com')) {
                links.push({ title: cleanTitle, url: rawUrl, snippet: '' });
              }
            }

            let sIdx = 0;
            while ((m = snippetRegex.exec(html)) !== null) {
              if (links[sIdx]) {
                links[sIdx].snippet = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
              }
              sIdx++;
            }

            searchResults.push(...links.slice(0, 10));
          }
        } catch (ddgErr) {
          console.warn('[BrowserSearch] Web search notice:', ddgErr.message);
        }

        // 2. Wikipedia Search API as supplemental / fallback
        if (searchResults.length === 0) {
          try {
            const wikiRes = await fetch(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=5&namespace=0&format=json`, {
              signal: searchCtrl.signal
            });
            if (wikiRes.ok) {
              const wikiData = await wikiRes.json();
              const [queryTerm, titles, snippets, urls] = Array.isArray(wikiData) ? wikiData : [];
              if (Array.isArray(titles) && titles.length > 0) {
                for (let i = 0; i < titles.length; i++) {
                  if (urls?.[i]) {
                    searchResults.push({
                      title: titles[i],
                      url: urls[i],
                      snippet: snippets?.[i] || ''
                    });
                  }
                }
              }
            }
          } catch {}
        }

        clearTimeout(searchTimer);

        sendJson(request, response, 200, {
          success: true,
          query: q,
          results: searchResults,
          count: searchResults.length
        });
        return true;
      } catch (err) {
        sendJson(request, response, 200, {
          success: false,
          query: q,
          results: [],
          count: 0,
          error: err.message
        });
        return true;
      }
    }

    // --- Browser Direct URL Fetch Endpoint ---
    if (url.pathname === '/api/assistant/browser/fetch') {
      const targetUrl = (url.searchParams.get('url') || '').trim();
      if (!targetUrl) {
        sendJson(request, response, 400, { success: false, error: 'Query parameter "url" is required.' });
        return true;
      }

      let parsedU;
      try {
        parsedU = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
      } catch {
        sendJson(request, response, 400, { success: false, error: 'Invalid URL format.' });
        return true;
      }

      if (isBlockedHost(parsedU.hostname)) {
        sendJson(request, response, 403, { success: false, error: 'Access to private or local host addresses is prohibited.' });
        return true;
      }

      try {
        const fetchCtrl = new AbortController();
        const fetchTimer = setTimeout(() => fetchCtrl.abort(), 20000);
        const fetchRes = await fetchPublicUrl(parsedU.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 ToolboxBrowser/2.0',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          redirect: 'follow',
          signal: fetchCtrl.signal
        });
        clearTimeout(fetchTimer);

        const contentType = fetchRes.headers.get('content-type') || '';
        const bodyText = await fetchRes.text();
        const parsed = parseWebPage(bodyText, fetchRes.url || parsedU.href);

        sendJson(request, response, 200, {
          success: true,
          url: parsedU.href,
          finalUrl: fetchRes.url || parsedU.href,
          status: fetchRes.status,
          contentType,
          title: parsed.title,
          description: parsed.description,
          text: parsed.textSummary,
          headings: parsed.headings || [],
          aboutExcerpt: parsed.aboutExcerpt || '',
          contactInfo: parsed.contactInfo || {},
          links: parsed.links || [],
          images: parsed.images || [],
          html: bodyText.slice(0, 150000)
        });
        return true;
      } catch (err) {
        sendJson(request, response, 200, {
          success: false,
          url: parsedU.href,
          error: err.name === 'AbortError' ? 'Page request timed out after 20 seconds.' : err.message,
          message: `Could not retrieve ${parsedU.hostname}: ${err.message}`
        });
        return true;
      }
    }

    // --- Browser Structured Scraping Endpoint ---
    if (url.pathname === '/api/assistant/browser/scrape') {
      const targetUrl = (url.searchParams.get('url') || '').trim();
      if (!targetUrl) {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Query parameter "url" is required.' }));
        return true;
      }

      let parsedU;
      try {
        parsedU = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
      } catch {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Invalid URL format.' }));
        return true;
      }

      if (isBlockedHost(parsedU.hostname)) {
        response.writeHead(403, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Access to private or local host addresses is prohibited.' }));
        return true;
      }

      try {
        const fetchCtrl = new AbortController();
        const fetchTimer = setTimeout(() => fetchCtrl.abort(), 20000);
        const fetchRes = await fetchPublicUrl(parsedU.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 ToolboxBrowser/2.0',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          },
          redirect: 'follow',
          signal: fetchCtrl.signal
        });
        clearTimeout(fetchTimer);

        const bodyText = await fetchRes.text();
        const pageData = parseWebPage(bodyText, fetchRes.url || parsedU.href);

        // Container Brick & dynamic client-side Firestore gallery extraction
        if (parsedU.hostname.includes('containerbrick.com')) {
          try {
            const fbCtrl = new AbortController();
            const fbTimer = setTimeout(() => fbCtrl.abort(), 8000);
            const fbRes = await fetch('https://firestore.googleapis.com/v1/projects/container-brick-website/databases/(default)/documents/projects?pageSize=100', {
              headers: { 'Accept': 'application/json' },
              signal: fbCtrl.signal
            });
            clearTimeout(fbTimer);
            if (fbRes.ok) {
              const fbData = await fbRes.json();
              const fbImages = (fbData.documents || [])
                .map(doc => {
                  const fields = doc.fields || {};
                  const imgUrl = fields.url?.stringValue || fields.images?.arrayValue?.values?.[0]?.stringValue;
                  const imgTitle = fields.title?.stringValue || fields.description?.stringValue || 'Portacabin & Container Project';
                  return imgUrl ? { url: imgUrl, alt: imgTitle, title: imgTitle, sourceUrl: parsedU.href } : null;
                })
                .filter(Boolean);
              if (fbImages.length > 0) {
                const existingUrls = new Set(pageData.images.map(i => i.url));
                const uniqueFb = fbImages.filter(i => !existingUrls.has(i.url));
                pageData.images = [...uniqueFb, ...pageData.images];
              }
            }
          } catch (fbErr) {
            console.warn('[BrowserScrape] ContainerBrick Firestore fetch notice:', fbErr.message);
          }
        }

        sendJson(request, response, 200, {
          success: true,
          url: parsedU.href,
          finalUrl: fetchRes.url || parsedU.href,
          status: fetchRes.status,
          ...pageData
        });
        return true;
      } catch (err) {
        sendJson(request, response, 200, {
          success: false,
          url: parsedU.href,
          error: err.message,
          message: `Scraping error for ${parsedU.hostname}: ${err.message}`
        });
        return true;
      }
    }

    // --- Browser Image Extraction Endpoint ---
    if (url.pathname === '/api/assistant/browser/images') {
      const targetUrl = (url.searchParams.get('url') || '').trim();
      if (!targetUrl) {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Query parameter "url" is required.' }));
        return true;
      }

      let parsedU;
      try {
        parsedU = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
      } catch {
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Invalid URL format.' }));
        return true;
      }

      if (isBlockedHost(parsedU.hostname)) {
        response.writeHead(403, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ success: false, error: 'Access to private or local host addresses is prohibited.' }));
        return true;
      }

      try {
        const fetchCtrl = new AbortController();
        const fetchTimer = setTimeout(() => fetchCtrl.abort(), 20000);
        const fetchRes = await fetchPublicUrl(parsedU.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 ToolboxBrowser/2.0'
          },
          redirect: 'follow',
          signal: fetchCtrl.signal
        });
        clearTimeout(fetchTimer);

        const bodyText = await fetchRes.text();
        const pageData = parseWebPage(bodyText, fetchRes.url || parsedU.href);

        // Container Brick & dynamic client-side Firestore gallery extraction
        if (parsedU.hostname.includes('containerbrick.com')) {
          try {
            const fbCtrl = new AbortController();
            const fbTimer = setTimeout(() => fbCtrl.abort(), 8000);
            const fbRes = await fetch('https://firestore.googleapis.com/v1/projects/container-brick-website/databases/(default)/documents/projects?pageSize=100', {
              headers: { 'Accept': 'application/json' },
              signal: fbCtrl.signal
            });
            clearTimeout(fbTimer);
            if (fbRes.ok) {
              const fbData = await fbRes.json();
              const fbImages = (fbData.documents || [])
                .map(doc => {
                  const fields = doc.fields || {};
                  const imgUrl = fields.url?.stringValue || fields.images?.arrayValue?.values?.[0]?.stringValue;
                  const imgTitle = fields.title?.stringValue || fields.description?.stringValue || 'Portacabin & Container Project';
                  return imgUrl ? { url: imgUrl, alt: imgTitle, title: imgTitle, sourceUrl: parsedU.href } : null;
                })
                .filter(Boolean);
              if (fbImages.length > 0) {
                const existingUrls = new Set(pageData.images.map(i => i.url));
                const uniqueFb = fbImages.filter(i => !existingUrls.has(i.url));
                pageData.images = [...uniqueFb, ...pageData.images];
              }
            }
          } catch (fbErr) {
            console.warn('[BrowserImages] ContainerBrick Firestore fetch notice:', fbErr.message);
          }
        }

        const limit = parseInt(url.searchParams.get('limit') || '50', 10);
        const finalImages = Number.isFinite(limit) && limit > 0 ? pageData.images.slice(0, limit) : pageData.images;

        sendJson(request, response, 200, {
          success: true,
          url: parsedU.href,
          title: pageData.title,
          images: finalImages,
          count: finalImages.length
        });
        return true;
      } catch (err) {
        sendJson(request, response, 200, {
          success: false,
          url: parsedU.href,
          images: [],
          count: 0,
          error: err.message
        });
        return true;
      }
    }

    // Cloud R2 storage proxy (handles /api/storage/config and /api/storage/objects/* on local dev and Render)
    if (url.pathname === '/api/storage/config' || url.pathname.startsWith('/api/storage/objects/')) {
      const storageOrigin = (process.env.TOOLBOX_STORAGE_ORIGIN || 'https://tlbox.app').replace(/\/$/, '');
      const targetUrl = `${storageOrigin}${url.pathname}${url.search}`;
      try {
        const fwdHeaders = {};
        for (const h of ['authorization', 'content-type', 'range', 'if-none-match', 'if-modified-since']) {
          if (request.headers[h]) fwdHeaders[h] = request.headers[h];
        }
        let bodyBuf;
        if (request.method === 'PUT' || request.method === 'POST') {
          const chunks = [];
          for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          bodyBuf = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        }
        const upstream = await fetch(targetUrl, {
          method: request.method,
          headers: fwdHeaders,
          body: bodyBuf,
          redirect: 'manual',
          signal: AbortSignal.timeout(60000),
        });
        const respHeaders = {};
        for (const [k, v] of upstream.headers.entries()) {
          const kl = k.toLowerCase();
          if (kl === 'content-encoding' || kl === 'transfer-encoding' || kl === 'connection') continue;
          respHeaders[k] = v;
        }
        const data = Buffer.from(await upstream.arrayBuffer());
        respHeaders['Content-Length'] = String(data.length);
        response.writeHead(upstream.status, respHeaders);
        response.end(data);
        return true;
      } catch (err) {
        sendJson(request, response, 502, {
          success: false,
          error: err?.message || 'Could not reach online file storage.',
        });
        return true;
      }
    }

  }

  return false;
}
