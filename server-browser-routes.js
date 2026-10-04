/* ============================================================
   Toolbox — /api/browser/* (the Assistant's live browser)

   POST   /api/browser/session        start (or replace) your browser   → { id }
   POST   /api/browser/act            { id, actions[], observe?, find?, shot? }
   POST   /api/browser/extract        { id, kind, query?, limit?, sort? }
   POST   /api/browser/screenshot     { id, look? }   look: small, for a model
   POST   /api/browser/input          { id, kind, x?, y?, dy?, text?, key?, url? }   (you, taking over)
   GET    /api/browser/live?id=…      the page as a live stream (Server-Sent Events)
   DELETE /api/browser/session?id=…

   Signed-in people only (the engine is a real Chromium on this server); one browser each.
   ============================================================ */

import { authenticatedUser } from './server-assistant.js';
import {
  createSession, getSession, closeSession, act, extract, screenshot, input, watch, sessionInfo, browsingLeft,
} from './server-browser.js';

const MAX_BODY = 64 * 1024;

function send(response, status, body) {
  if (response.headersSent) return true;
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
  return true;
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) { reject(Object.assign(new Error('That request is too large.'), { status: 413 })); request.destroy(); }
    });
    request.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(Object.assign(new Error('Invalid JSON.'), { status: 400 })); } });
    request.on('error', reject);
  });
}

export async function handleBrowserRequest(request, response, url) {
  let user = null;
  try { user = await authenticatedUser(request); } catch { user = null; }
  if (!user) return send(response, 401, { success: false, error: 'Sign in to Toolbox to use the live browser.' });
  const route = url.pathname.replace(/\/+$/, '');

  try {
    if (route === '/api/browser/session' && request.method === 'POST') {
      const s = await createSession(user);
      return send(response, 200, { success: true, ...sessionInfo(s), left: Number.isFinite(browsingLeft(user)) ? browsingLeft(user) : null });
    }
    if (route === '/api/browser/session' && request.method === 'DELETE') {
      const s = getSession(url.searchParams.get('id'), user);
      if (s) await closeSession(s.id);
      return send(response, 200, { success: true });
    }
    if (route === '/api/browser/live' && request.method === 'GET') {
      const s = getSession(url.searchParams.get('id'), user);
      if (!s) return send(response, 410, { success: false, error: 'This browser has closed.' });
      await watch(s, response);
      return true;
    }

    if (request.method !== 'POST') return send(response, 405, { success: false, error: 'Method not allowed.' });
    const body = await readJson(request);
    const s = getSession(body.id, user);
    if (!s) return send(response, 410, { success: false, error: 'This browser has closed.', gone: true });

    if (route === '/api/browser/act') {
      if (browsingLeft(user) <= 0) return send(response, 429, { success: false, error: 'You have used today\'s browsing time. It resets at midnight UTC.' });
      const out = await act(s, body.actions, { observe: body.observe !== false, find: String(body.find || '').slice(0, 120), shot: body.shot !== false });
      return send(response, 200, { success: !out.error, ...out, page: out.page ? { text: out.page.text, unchanged: !!out.page.unchanged } : null });
    }
    if (route === '/api/browser/extract') return send(response, 200, { success: true, ...(await extract(s, body)), url: s.url });
    if (route === '/api/browser/screenshot') return send(response, 200, { success: true, image: await screenshot(s, { forModel: !!body.look }), url: s.url, title: s.title });
    if (route === '/api/browser/input') return send(response, 200, { success: true, ...(await input(s, body)) });
    return send(response, 404, { success: false, error: 'Unknown browser route.' });
  } catch (err) {
    return send(response, err.status || 500, { success: false, error: err.message || 'The browser could not do that.' });
  }
}
