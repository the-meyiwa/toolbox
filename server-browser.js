/* ============================================================
   Toolbox — the Assistant's live browser (server)

   A real Chromium, driven over the Chrome DevTools Protocol (CDP).
   Toolbox runs in a browser tab, so the engine lives here, on the API
   server, and the person watches it in the chat (a live screencast)
   and can take over with their own clicks and typing.

   Engine     BROWSER_WS_ENDPOINT (any CDP browser: Browserless, a
              remote Chrome…) or a local Chromium (CHROME_PATH, ./.chrome
              from `npm run browser:install`, or a system install).
   Sessions   one isolated browser context (own cookies, storage) per
              person, closed when idle or too old. Every request the page
              makes goes through the Fetch domain: only public http(s)
              addresses load (no localhost, private ranges, metadata IPs,
              file:, chrome:), downloads are refused, media is skipped.
   For the model, pages are compact text (a numbered list of what can be
   clicked or typed into, plus the readable text), never raw HTML or
   images unless it asks to look. Prices, products, tables and links are
   extracted here without any model.
   ============================================================ */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import { resolvePublicUrl, isPublicAddress } from './server-security.js';

const VIEW = { width: 1280, height: 800 };
const LIMITS = {
  maxSessions: Number(process.env.BROWSER_MAX_SESSIONS) || 4,
  idleMs: 3 * 60_000,
  maxAgeMs: 20 * 60_000,
  actionsPerCall: 10,
  callMs: 60_000,
  navMs: 20_000,
  dailyMsPerPerson: 30 * 60_000,      // browsing time a day for everyone but the owner
};
const OWNER = new Set(['meyigbenee@gmail.com', 'meyigbenee@icloud.com']);
const allowPrivate = () => process.env.BROWSER_ALLOW_PRIVATE === '1';   // local tests only
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

/* ---------------- a minimal CDP client ---------------- */

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error')); else p.resolve(msg.result || {});
        return;
      }
      if (msg.method) {
        for (const key of [`${msg.sessionId || ''}:${msg.method}`, `*:${msg.method}`]) {
          for (const fn of this.listeners.get(key) || []) { try { fn(msg.params || {}, msg.sessionId); } catch { /* a listener's problem */ } }
        }
      }
    });
    ws.on('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('The browser closed.')); }
      this.pending.clear();
      this.onClose?.();
    });
    ws.on('error', () => {});
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
      const t = setTimeout(() => { ws.terminate(); reject(new Error('Could not reach the browser engine.')); }, 15_000);
      ws.once('open', () => { clearTimeout(t); resolve(new CDP(ws)); });
      ws.once('error', (e) => { clearTimeout(t); reject(e); });
    });
  }

  send(method, params = {}, sessionId, timeoutMs = 30_000) {
    if (this.closed) return Promise.reject(new Error('The browser closed.'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} took too long.`)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(sessionId, method, fn) {
    const key = `${sessionId || ''}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
    return () => this.listeners.get(key)?.delete(fn);
  }

  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

/* ---------------- the engine ---------------- */

/** Where a Chromium might be on this machine. */
export function findChrome() {
  const candidates = [process.env.CHROME_PATH];
  const local = path.resolve('.chrome');
  const walk = (dir, depth = 0) => {
    if (depth > 5 || !fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/^(chrome-headless-shell|chrome|chromium)$/.test(e.name)) candidates.push(p);
    }
  };
  walk(local);
  const pw = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  if (fs.existsSync(pw)) for (const d of fs.readdirSync(pw)) candidates.push(path.join(pw, d, 'chrome-linux', 'chrome'), path.join(pw, d, 'chrome-linux', 'headless_shell'));
  candidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

let engine = null;     // { cdp, proc }
let starting = null;

async function launchLocal() {
  const bin = findChrome();
  if (!bin) throw new Error('No browser engine is installed on the server. Run `npm run browser:install` (or set BROWSER_WS_ENDPOINT).');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-chrome-'));
  const args = [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-translate',
    '--disable-default-apps', '--mute-audio', '--hide-scrollbars', '--metrics-recording-only',
    '--disable-features=Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions',
    `--window-size=${VIEW.width},${VIEW.height}`,
  ];
  if (process.getuid?.() === 0 || (process.env.NODE_ENV === 'test' && process.env.BROWSER_TEST_NO_SANDBOX === '1')) args.push('--no-sandbox');
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const cleanup = () => {
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('tb-chrome-')) fs.rm(resolved, { recursive: true, force: true }, () => {});
  };
  proc.once('exit', cleanup);
  try {
    const url = await new Promise((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error('The browser engine did not start.')), 20_000);
    proc.stderr.on('data', (d) => {
      buf += d.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); resolve(m[1]); }
    });
    proc.once('exit', () => { clearTimeout(t); reject(new Error('The browser engine stopped while starting.')); });
    proc.once('error', error => { clearTimeout(t); reject(error); });
  });
  const cdp = await CDP.connect(url);
  return { cdp, proc };
  } catch (error) {
    proc.kill('SIGKILL'); cleanup();
    throw error;
  }
}

async function getEngine() {
  if (engine && !engine.cdp.closed) return engine;
  if (starting) return starting;
  starting = (async () => {
    const remote = process.env.BROWSER_WS_ENDPOINT;
    const e = remote ? { cdp: await CDP.connect(remote), proc: null } : await launchLocal();
    e.cdp.onClose = () => { if (engine === e) engine = null; for (const s of sessions.values()) s.dead = true; };
    engine = e;
    return e;
  })();
  try { return await starting; } finally { starting = null; }
}

process.once('exit', () => { try { engine?.proc?.kill('SIGKILL'); } catch { /* already gone */ } });

/** Shuts the engine down (tests, and when the server stops). */
export async function shutdownBrowser() {
  for (const id of [...sessions.keys()]) await closeSession(id).catch(() => {});
  if (engine) { engine.cdp.close(); engine.proc?.kill('SIGKILL'); engine = null; }
}

/* ---------------- sessions ---------------- */

const sessions = new Map();          // id → session
const usage = new Map();             // userId → { day, ms }
const hostVerdicts = new Map();      // hostname → { ok, until }

const today = () => new Date().toISOString().slice(0, 10);
function chargeTime(user, ms) {
  if (!user || OWNER.has(user.email)) return;
  const u = usage.get(user.id);
  if (!u || u.day !== today()) usage.set(user.id, { day: today(), ms });
  else u.ms += ms;
}
export function browsingLeft(user) {
  if (!user || OWNER.has(user.email)) return Infinity;
  const u = usage.get(user.id);
  return LIMITS.dailyMsPerPerson - (u && u.day === today() ? u.ms : 0);
}

async function hostAllowed(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (['data:', 'blob:', 'about:'].includes(u.protocol)) return true;
  if (!['http:', 'https:'].includes(u.protocol)) return false;
  if (allowPrivate()) return true;
  const key = `${u.hostname}:${u.port}`;
  const hit = hostVerdicts.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  try { await resolvePublicUrl(u.href); ok = true; } catch { ok = false; }
  hostVerdicts.set(key, { ok, until: Date.now() + 5 * 60_000 });
  if (hostVerdicts.size > 2000) hostVerdicts.delete(hostVerdicts.keys().next().value);
  return ok;
}

// Runs in every page before its own scripts: new windows open in this tab (the person watches one view).
const PAGE_PRELUDE = `(() => {
  try {
    const open = window.open;
    window.open = function (u) { if (u) location.href = new URL(u, location.href).href; return window; };
    document.addEventListener('click', (e) => { const a = e.target && e.target.closest && e.target.closest('a[target]'); if (a) a.target = '_self'; }, true);
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  } catch (e) {}
})();`;

export async function createSession(user) {
  if (browsingLeft(user) <= 0) throw httpError(429, 'You have used today\'s browsing time. It resets at midnight UTC.');
  // One live browser per person: a new one replaces the old.
  for (const [id, s] of sessions) if (s.userId === user.id) await closeSession(id).catch(() => {});
  if (sessions.size >= LIMITS.maxSessions) {
    const oldest = [...sessions.values()].sort((a, b) => a.lastUsed - b.lastUsed)[0];
    if (oldest && Date.now() - oldest.lastUsed > 30_000) await closeSession(oldest.id).catch(() => {});
    else throw httpError(503, 'The browser is busy. Try again in a minute.');
  }
  const { cdp } = await getEngine();
  const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId, ...VIEW });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = {
    id: crypto.randomUUID(), userId: user.id, user, cdp, browserContextId, targetId, sid: sessionId,
    created: Date.now(), lastUsed: Date.now(), viewers: new Set(), screencasting: false, log: [], dead: false, busy: null,
    url: 'about:blank', title: '',
  };
  const send = (m, p, t) => cdp.send(m, p, sessionId, t);
  s.send = send;
  await Promise.all([
    send('Page.enable'), send('Runtime.enable'),
    send('Page.setLifecycleEventsEnabled', { enabled: true }),
    send('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: 1, mobile: false }),
    send('Emulation.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-GB,en;q=0.9' }),
    send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_PRELUDE }),
    send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] }),
  ]);
  cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId }).catch(() => {});
  // The network guard: every request is checked before it leaves, in the page and in every frame
  // and worker it starts (cross-site frames are separate targets, attached here as they appear).
  s.off = [];
  const guard = (sid) => {
    s.off.push(cdp.on(sid, 'Fetch.requestPaused', async (e) => {
      const ok = e.resourceType !== 'Media' && await hostAllowed(e.request.url);
      const call = ok ? cdp.send('Fetch.continueRequest', { requestId: e.requestId }, sid) : cdp.send('Fetch.failRequest', { requestId: e.requestId, errorReason: 'BlockedByClient' }, sid);
      call.catch(() => {});
    }));
    // DNS can change between the check above and Chromium's own lookup (rebinding): every response
    // says which address it really came from, and a private one stops the page at once.
    s.off.push(cdp.on(sid, 'Network.responseReceived', (e) => {
      const ip = e.response?.remoteIPAddress;
      if (!ip || allowPrivate() || isPublicAddress(ip)) return;
      send('Page.navigate', { url: 'about:blank' }).catch(() => {});
      s.blocked = true;
    }));
    cdp.send('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, sid).catch(() => {});
    s.off.push(cdp.on(sid, 'Target.attachedToTarget', async (e) => {
      const child = e.sessionId;
      guard(child);
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] }, child).catch(() => {});
      await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, child).catch(() => {});
      cdp.send('Runtime.runIfWaitingForDebugger', {}, child).catch(() => {});
    }));
  };
  guard(sessionId);
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  s.off.push(
    cdp.on(sessionId, 'Page.frameNavigated', (e) => { if (!e.frame.parentId) { s.url = e.frame.url; broadcast(s, { type: 'nav', url: s.url }); } }),
    cdp.on(sessionId, 'Page.javascriptDialogOpening', () => { send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }),
    cdp.on(sessionId, 'Page.screencastFrame', (e) => {
      send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
      broadcast(s, { type: 'frame', data: e.data });
    }),
  );
  sessions.set(s.id, s);
  return s;
}

export async function closeSession(id) {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  for (const off of s.off || []) off();
  chargeTime(s.user, Math.max(0, s.lastUsed - (s.charged || s.created)));
  broadcast(s, { type: 'closed' });
  for (const v of s.viewers) { try { v.end(); } catch { /* gone */ } }
  s.viewers.clear();
  if (!s.dead) await s.cdp.send('Target.disposeBrowserContext', { browserContextId: s.browserContextId }).catch(() => {});
}

export function getSession(id, user) {
  const s = sessions.get(String(id || ''));
  if (!s || s.dead || s.userId !== user.id) return null;
  return s;
}

// Idle and old sessions are closed; the engine itself stops when nothing has used it for a while.
let lastActivity = Date.now();
setInterval(() => {
  const now = Date.now();
  for (const s of sessions.values()) {
    if (s.dead || now - s.lastUsed > LIMITS.idleMs || now - s.created > LIMITS.maxAgeMs) closeSession(s.id).catch(() => {});
  }
  if (!sessions.size && engine?.proc && now - lastActivity > 10 * 60_000) { engine.cdp.close(); engine.proc.kill('SIGKILL'); engine = null; }
}, 15_000).unref();

/* ---------------- live view ---------------- */

function broadcast(s, event) {
  if (!s.viewers.size) return;
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const v of s.viewers) { try { v.write(line); } catch { s.viewers.delete(v); } }
}

/** Streams the page to a viewer (Server-Sent Events) while they watch. */
export async function watch(s, response) {
  response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  response.write(`data: ${JSON.stringify({ type: 'nav', url: s.url, title: s.title })}\n\n`);
  s.viewers.add(response);
  const ping = setInterval(() => { try { response.write(': ping\n\n'); } catch { /* closed */ } }, 20_000);
  if (!s.screencasting) {
    s.screencasting = true;
    await s.send('Page.startScreencast', { format: 'jpeg', quality: 55, maxWidth: 1024, maxHeight: 640, everyNthFrame: 2 }).catch(() => { s.screencasting = false; });
  }
  // A still frame at once, so the view is never blank while the page sits idle.
  s.send('Page.captureScreenshot', { format: 'jpeg', quality: 55 }).then(r => broadcast(s, { type: 'frame', data: r.data })).catch(() => {});
  response.on('close', () => {
    clearInterval(ping);
    s.viewers.delete(response);
    if (!s.viewers.size && s.screencasting) { s.screencasting = false; s.send('Page.stopScreencast').catch(() => {}); }
  });
}

/* ---------------- waiting for pages ---------------- */

function waitForLoad(s, timeout = LIMITS.navMs) {
  return new Promise((resolve) => {
    let done = false, quietTimer = null;
    const finish = () => { if (done) return; done = true; offs.forEach(f => f()); clearTimeout(cap); clearTimeout(quietTimer); resolve(); };
    const offs = [
      s.cdp.on(s.sid, 'Page.lifecycleEvent', (e) => {
        if (e.name === 'networkAlmostIdle' || e.name === 'networkIdle') finish();
        if (e.name === 'load') { clearTimeout(quietTimer); quietTimer = setTimeout(finish, 1500); }
      }),
    ];
    const cap = setTimeout(finish, timeout);
  });
}

/** After a click or key press: if it starts a navigation, wait for it; otherwise give the page a moment. */
async function settle(s, beforeUrl, ms = 700) {
  const navigated = await new Promise((resolve) => {
    const off = s.cdp.on(s.sid, 'Page.frameStartedLoading', () => { off(); clearTimeout(t); resolve(true); });
    const t = setTimeout(() => { off(); resolve(false); }, ms);
  });
  if (navigated || s.url !== beforeUrl) await waitForLoad(s, 15_000);
  else await new Promise(r => setTimeout(r, 250));
}

/* ---------------- in-page scripts ---------------- */

// Marks what can be clicked or typed into with refs (e1, e2…) and returns a compact view of the page.
const SNAPSHOT = String.raw`(opts) => {
  const MAX = opts.max || 60, TEXT = opts.text || 1800;
  const find = (opts.find || '').toLowerCase().split(/\s+/).filter(w => w.length > 1);
  const H = innerHeight;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.05) return null;
    return r;
  };
  const clean = (t, n = 90) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const lab = el.labels && el.labels[0] && el.labels[0].innerText;
    return clean(el.getAttribute('aria-label') || (by && by.split(' ').map(i => document.getElementById(i)?.innerText || '').join(' ')) || lab
      || el.getAttribute('placeholder') || el.getAttribute('title') || el.innerText || el.value || el.getAttribute('alt')
      || el.querySelector?.('img[alt]')?.getAttribute('alt') || el.getAttribute('name') || '');
  };
  document.querySelectorAll('[data-tb]').forEach(e => e.removeAttribute('data-tb'));
  const sel = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=option], [role=combobox], [role=searchbox], [role=textbox], [contenteditable=""], [contenteditable=true], [onclick]';
  const items = [];
  let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    const r = visible(el);
    if (!r || r.bottom < -H * 0.25 || r.top > H * 2.2) continue;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    let kind = role || (tag === 'a' ? 'link' : tag === 'input' ? 'input' : tag);
    if (tag === 'input') kind = 'input[' + (el.type || 'text') + ']';
    const name = nameOf(el);
    if (!name && kind === 'link') continue;
    const ref = 'e' + (++n);
    el.setAttribute('data-tb', ref);
    let line = '[' + ref + '] ' + kind + (name ? ' "' + name + '"' : '');
    if ((tag === 'input' || tag === 'textarea') && el.value && el.type !== 'password') line += ' value="' + clean(el.value, 40) + '"';
    if (tag === 'select') line += ' = "' + clean(el.selectedOptions?.[0]?.text, 40) + '"';
    if (el.checked) line += ' (checked)';
    if (el.disabled) line += ' (disabled)';
    if (r.top > H) line += ' ↓';
    items.push({ el, name, line, hit: !find.length || find.some(w => line.toLowerCase().includes(w)), inView: r.top < H });
  }
  // Several controls with the same name ("View", "Add to cart"): each gets the title of its card.
  const counts = {};
  for (const i of items) if (i.name) counts[i.name] = (counts[i.name] || 0) + 1;
  for (const i of items) {
    if (!i.name || counts[i.name] < 2) continue;
    let c = i.el, ctx = '';
    for (let k = 0; k < 6 && c.parentElement && !ctx; k++) {
      c = c.parentElement;
      const h = c.querySelector('h1, h2, h3, h4, h5, [class*=title], [class*=name], [itemprop=name]');
      if (h && !h.contains(i.el)) ctx = clean(h.innerText, 50);
    }
    if (ctx) { i.line += ' (' + ctx + ')'; if (find.length && !i.hit) i.hit = find.some(w => ctx.toLowerCase().includes(w)); }
  }
  let chosen = items.filter(i => i.hit);
  if (chosen.length > MAX) chosen = [...chosen.filter(i => i.inView), ...chosen.filter(i => !i.inView)].slice(0, MAX);
  // Readable text: headings and paragraphs on and just below the screen, matching lines first when asked.
  const blocks = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('h1, h2, h3, h4, p, li, td, th, dt, dd, figcaption, blockquote, [class*=price], [itemprop]')) {
    if (el.closest('nav, footer, script, style, noscript, [aria-hidden=true]')) continue;
    const r = visible(el);
    if (!r || r.top > H * 2.2 || r.bottom < -H * 0.25) continue;
    const t = clean(el.innerText, 240);
    if (t.length < 3 || seen.has(t)) continue;
    seen.add(t);
    blocks.push({ t: /^H\d$/.test(el.tagName) ? '# ' + t : t, hit: !find.length || find.some(w => t.toLowerCase().includes(w)) });
  }
  let text = '';
  for (const b of [...blocks.filter(b => b.hit), ...blocks.filter(b => !b.hit)]) { if (text.length + b.t.length > TEXT) break; text += b.t + '\n'; }
  const doc = document.scrollingElement || document.documentElement;
  return {
    url: location.href, title: document.title,
    scroll: { y: Math.round(scrollY), height: Math.round(doc.scrollHeight), view: H },
    elements: chosen.map(i => i.line), more: Math.max(0, items.filter(i => i.hit).length - chosen.length), text: text.trim(),
  };
}`;

// Finds an element by ref, or by its visible name, label or placeholder.
const LOCATE = String.raw`(q) => {
  if (q.ref) return document.querySelector('[data-tb="' + q.ref + '"]') ? q.ref : null;
  const want = String(q.text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const field = q.field;
  const sel = field ? 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=""], [contenteditable=true], [role=searchbox], [role=textbox], [role=combobox]'
    : 'a[href], button, input[type=submit], input[type=button], summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [onclick], label';
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const nameOf = (el) => String(el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('placeholder') || el.getAttribute('title') || el.innerText || el.value || el.getAttribute('name') || '').toLowerCase().replace(/\s+/g, ' ').trim();
  let best = null, score = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (!shown(el)) continue;
    const n = nameOf(el);
    let s = !want ? (field ? (el.type === 'search' || /search|query|q$/i.test(el.name || '') ? 3 : 1) : 0)
      : n === want ? 5 : n.startsWith(want) ? 4 : n.includes(want) ? 3 : want.includes(n) && n.length > 2 ? 1 : 0;
    if (s && document.activeElement === el) s += 0.5;
    if (s > score) { score = s; best = el; }
  }
  if (!best) return null;
  if (!best.getAttribute('data-tb')) best.setAttribute('data-tb', 'x' + Math.random().toString(36).slice(2, 7));
  return best.getAttribute('data-tb');
}`;

// Prices, products, links, tables or the main text, read from the page itself.
const EXTRACT = String.raw`(o) => {
  const kind = o.kind || 'products', limit = o.limit || 25;
  const words = String(o.query || '').toLowerCase().split(/\s+/).filter(w => w.length > 1);
  const clean = (t, n = 160) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const matches = (t) => !words.length || words.every(w => t.toLowerCase().includes(w)) || words.filter(w => t.toLowerCase().includes(w)).length >= Math.ceil(words.length * 0.6);
  const abs = (h) => { try { return new URL(h, location.href).href; } catch { return ''; } };
  const PRICE = /(?:₦|NGN|N(?=\s?\d)|US\$|\$|£|€|GH₵|GHS|KSh|KES|R(?=\s?\d)|₹|¥|AED)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:NGN|USD|EUR|GBP|naira)/i;
  const num = (p) => { const m = String(p).replace(/,/g, '').match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
  const cur = (p) => { const m = String(p).match(/₦|NGN|naira|US\$|\$|£|€|GH₵|GHS|KSh|KES|₹|¥|AED|USD|EUR|GBP|\bR\b|\bN\b/i); const c = m ? m[0].toUpperCase() : ''; return ({ '₦': 'NGN', N: 'NGN', NAIRA: 'NGN', '$': 'USD', 'US$': 'USD', '£': 'GBP', '€': 'EUR', 'GH₵': 'GHS', KSH: 'KES', '₹': 'INR', '¥': 'JPY', R: 'ZAR' })[c] || c; };
  if (kind === 'links') {
    const out = [], seen = new Set();
    for (const a of document.querySelectorAll('a[href]')) {
      const t = clean(a.innerText || a.getAttribute('aria-label'), 120), h = abs(a.getAttribute('href'));
      if (!t || !h.startsWith('http') || seen.has(h) || !matches(t + ' ' + h)) continue;
      seen.add(h); out.push({ text: t, url: h });
      if (out.length >= limit) break;
    }
    return { kind, rows: out };
  }
  if (kind === 'tables') {
    return { kind, tables: [...document.querySelectorAll('table')].filter(t => matches(t.innerText)).slice(0, 3).map(t => [...t.rows].slice(0, limit).map(r => [...r.cells].map(c => clean(c.innerText, 60)))) };
  }
  if (kind === 'text') {
    let bestEl = document.querySelector('article, main, [role=main]') || document.body, bestLen = 0;
    for (const el of document.querySelectorAll('article, main, [role=main], section, div')) { const n = el.querySelectorAll(':scope > p').length; if (n > bestLen) { bestLen = n; bestEl = el; } }
    const paras = [...bestEl.querySelectorAll('h1, h2, h3, p, li')].map(e => clean(e.innerText, 600)).filter(t => t.length > 20 && matches(t));
    let text = ''; for (const p of paras) { if (text.length + p.length > (o.chars || 3000)) break; text += p + '\n'; }
    return { kind, title: document.title, text: text.trim() };
  }
  // Products and prices: structured data first, then what the page shows.
  const rows = [], seen = new Set();
  const add = (r) => {
    if (!r.title || r.price == null) return;
    const key = r.title.toLowerCase().slice(0, 80) + '|' + r.price;
    if (seen.has(key) || !matches(r.title)) return;
    seen.add(key); rows.push(r);
  };
  const walk = (v, depth = 0) => {
    if (!v || depth > 6) return;
    if (Array.isArray(v)) return v.forEach(x => walk(x, depth + 1));
    if (typeof v !== 'object') return;
    const t = [].concat(v['@type'] || []).join(' ');
    if (/Product/.test(t)) {
      const offers = [].concat(v.offers || []);
      for (const of of offers.length ? offers : [{}]) {
        const p = of.price ?? of.lowPrice ?? of.highPrice;
        if (p != null) add({ title: clean(v.name), price: Number(String(p).replace(/,/g, '')), currency: of.priceCurrency || '', url: abs(v.url || of.url || location.href), source: 'structured data', inStock: of.availability ? /InStock/i.test(of.availability) : undefined });
      }
    }
    for (const k of ['@graph', 'itemListElement', 'item', 'mainEntity']) if (v[k]) walk(v[k], depth + 1);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent)); } catch {} }
  // Cards on the page: an element showing a price, inside a block with a title and usually a link.
  const priceEls = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = tw.nextNode());) {
    const t = node.nodeValue; if (!t || t.length > 80 || !PRICE.test(t)) continue;
    const el = node.parentElement; if (!el || el.closest('script, style, nav, footer, del, s, strike, [class*=old], [class*=was]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    priceEls.push(el);
    if (priceEls.length > 400) break;
  }
  for (const el of priceEls) {
    let card = el, title = '', link = null;
    for (let i = 0; i < 7 && card.parentElement; i++) {
      card = card.parentElement;
      const txt = card.innerText || '';
      if (txt.length > 900) break;
      const h = card.querySelector('h1, h2, h3, h4, h5, [class*=title], [class*=name], [itemprop=name]');
      link = card.querySelector('a[href]');
      const cand = clean((h && h.innerText) || (link && (link.getAttribute('title') || link.innerText)) || '', 160);
      if (cand && !PRICE.test(cand) && cand.length > 4) { title = cand; break; }
    }
    const p = clean(el.innerText, 40).match(PRICE);
    if (title && p) add({ title, price: num(p[0]), currency: cur(p[0]), priceText: p[0], url: link ? abs(link.getAttribute('href')) : location.href, source: 'page' });
    if (rows.length >= 120) break;
  }
  if (o.sort === 'price_asc') rows.sort((a, b) => a.price - b.price);
  if (o.sort === 'price_desc') rows.sort((a, b) => b.price - a.price);
  return { kind: 'products', rows: rows.slice(0, limit), found: rows.length };
}`;

async function evaluate(s, fnSource, arg) {
  const r = await s.send('Runtime.evaluate', { expression: `(${fnSource})(${JSON.stringify(arg ?? {})})`, returnByValue: true, awaitPromise: true, userGesture: true }, 15_000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || 'The page script failed.');
  return r.result?.value;
}

/* ---------------- actions ---------------- */

const KEYS = {
  Enter: { code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }, Tab: { code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9 },
  Escape: { code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 }, Backspace: { code: 'Backspace', key: 'Backspace', windowsVirtualKeyCode: 8 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', windowsVirtualKeyCode: 40 }, ArrowUp: { code: 'ArrowUp', key: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowLeft: { code: 'ArrowLeft', key: 'ArrowLeft', windowsVirtualKeyCode: 37 }, ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 },
  PageDown: { code: 'PageDown', key: 'PageDown', windowsVirtualKeyCode: 34 }, PageUp: { code: 'PageUp', key: 'PageUp', windowsVirtualKeyCode: 33 },
  Space: { code: 'Space', key: ' ', windowsVirtualKeyCode: 32, text: ' ' },
};

async function pressKey(s, name) {
  if (name === 'SelectAll') {
    const mod = process.platform === 'darwin' ? 4 : 2;
    await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod, commands: ['selectAll'] });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod });
    return;
  }
  const k = KEYS[name] || KEYS[String(name).charAt(0).toUpperCase() + String(name).slice(1)];
  if (!k) throw new Error(`Unknown key "${name}".`);
  await s.send('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...k });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
}

async function clickAt(s, x, y) {
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/** The centre of a marked element, scrolled into view. */
async function centreOf(s, ref) {
  const r = await evaluate(s, `(q) => { const el = document.querySelector('[data-tb="' + q.ref + '"]'); if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }`, { ref });
  if (!r) throw new Error(`Could not find ${ref} on the page any more: look again.`);
  return r;
}

async function target(s, a, field = false) {
  const ref = await evaluate(s, LOCATE, { ref: a.ref, text: a.text ?? a.target, field });
  if (!ref) throw new Error(a.ref ? `${a.ref} is not on the page (it may have changed): look again.` : `Nothing on the page matches "${a.text ?? a.target ?? ''}".`);
  return ref;
}

export const SEARCH_ENGINES = {
  duckduckgo: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en`,
};

/** Normalises what the model typed as an address. */
export function normaliseUrl(u) {
  const v = String(u || '').trim();
  if (!v) throw new Error('No address given.');
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(v)) return `https://${v}`;
  throw new Error(`"${v}" is not a web address. Use {"do": "search"} to search for it.`);
}

async function navigate(s, url) {
  const href = normaliseUrl(url);
  if (!(await hostAllowed(href))) throw new Error('That address is not allowed (only public websites).');
  const r = await s.send('Page.navigate', { url: href }, LIMITS.navMs);
  if (r.errorText && r.errorText !== 'net::ERR_ABORTED') throw new Error(`Could not open the page (${r.errorText}).`);
  await waitForLoad(s);
}

/** Runs one action; returns a short line describing what happened (for the model and the step list). */
async function runAction(s, a) {
  const kind = String(a.do || a.action || '').toLowerCase();
  const before = s.url;
  switch (kind) {
    case 'open': case 'goto': case 'navigate':
      await navigate(s, a.url || a.text);
      return `opened ${s.url}`;
    case 'search': {
      const engine = SEARCH_ENGINES[a.engine] ? a.engine : 'duckduckgo';
      await navigate(s, SEARCH_ENGINES[engine](a.text || a.query || ''));
      return `searched ${engine} for "${a.text || a.query}"`;
    }
    case 'click': {
      const ref = await target(s, a);
      const { x, y } = await centreOf(s, ref);
      await clickAt(s, x, y);
      await settle(s, before);
      return `clicked ${a.ref || `"${a.text}"`}${s.url !== before ? ` → ${s.url}` : ''}`;
    }
    case 'type': case 'fill': {
      const ref = await target(s, { ref: a.ref, text: a.target ?? a.field }, true);
      const { x, y } = await centreOf(s, ref);
      await clickAt(s, x, y);
      await evaluate(s, `(q) => { const el = document.querySelector('[data-tb="' + q.ref + '"]'); if (!el) return; el.focus(); if ('value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } else if (el.isContentEditable) el.textContent = ''; }`, { ref });
      await s.send('Input.insertText', { text: String(a.text ?? a.value ?? '') });
      if (a.submit || a.enter) { await pressKey(s, 'Enter'); await settle(s, before, 1200); }
      return `typed "${String(a.text ?? a.value ?? '').slice(0, 60)}" into ${a.ref || a.target || a.field || 'the field'}${a.submit || a.enter ? ' and pressed Enter' : ''}`;
    }
    case 'select': {
      const ref = await target(s, { ref: a.ref, text: a.target }, true).catch(() => target(s, { ref: a.ref, text: a.target }));
      const ok = await evaluate(s, `(q) => { const el = document.querySelector('[data-tb="' + q.ref + '"]'); if (!el || el.tagName !== 'SELECT') return false; const o = [...el.options].find(o => o.text.trim().toLowerCase() === q.v || o.value.toLowerCase() === q.v) || [...el.options].find(o => o.text.toLowerCase().includes(q.v)); if (!o) return false; el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; }`, { ref, v: String(a.text ?? a.value ?? '').toLowerCase() });
      if (!ok) throw new Error(`No option "${a.text ?? a.value}" in that list.`);
      await settle(s, before);
      return `chose "${a.text ?? a.value}"`;
    }
    case 'press': case 'key':
      await pressKey(s, a.key || a.text || 'Enter');
      await settle(s, before, 900);
      return `pressed ${a.key || a.text || 'Enter'}`;
    case 'scroll': {
      const dir = /up|top/.test(String(a.text || a.direction || '')) ? -1 : 1;
      const amount = /top|bottom/.test(String(a.text || a.direction || '')) ? 1e6 : VIEW.height * 0.85;
      await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: VIEW.width / 2, y: VIEW.height / 2, deltaX: 0, deltaY: dir * amount });
      await new Promise(r => setTimeout(r, 450));
      return `scrolled ${dir > 0 ? 'down' : 'up'}`;
    }
    case 'back': {
      const h = await s.send('Page.getNavigationHistory');
      if (h.currentIndex > 0) { await s.send('Page.navigateToHistoryEntry', { entryId: h.entries[h.currentIndex - 1].id }); await waitForLoad(s, 12_000); }
      return `went back to ${s.url}`;
    }
    case 'wait':
      await new Promise(r => setTimeout(r, Math.min(5000, Number(a.ms) || 1000)));
      return 'waited';
    default:
      throw new Error(`Unknown action "${kind}". Use open, search, click, type, select, press, scroll, back or wait.`);
  }
}

/* ---------------- what callers use ---------------- */

/** The page as compact text for a model: title, address, numbered controls and readable text. */
export async function observe(s, { find = '', max = 60, text = 1800 } = {}) {
  const v = await evaluate(s, SNAPSHOT, { find, max, text });
  s.title = v.title;
  const lines = [
    `Page: ${v.title || '(untitled)'}`, `URL: ${v.url}`,
    `Scroll: ${v.scroll.y}/${Math.max(0, v.scroll.height - v.scroll.view)}px`,
    'Controls ([ref] kind "name"; ↓ = below the fold):', ...v.elements,
    v.more ? `…and ${v.more} more (use find to narrow, or scroll)` : '',
    'Text:', v.text,
  ].filter(Boolean);
  const out = lines.join('\n');
  const hash = crypto.createHash('sha1').update(out).digest('hex').slice(0, 12);
  const unchanged = s.lastHash === hash;
  s.lastHash = hash;
  return { text: out, unchanged, url: v.url, title: v.title };
}

export async function screenshot(s, { forModel = false } = {}) {
  const r = await s.send('Page.captureScreenshot', forModel
    ? { format: 'jpeg', quality: 50, clip: { x: 0, y: 0, ...VIEW, scale: 0.6 } }
    : { format: 'jpeg', quality: 60 });
  return `data:image/jpeg;base64,${r.data}`;
}

/**
 * Runs a batch of actions, stopping at the first failure. Returns the steps taken, the page as
 * the model sees it (unless observe is false) and a screenshot for the person.
 */
export async function act(s, actions, { observe: wantObserve = true, find = '', shot = true } = {}) {
  if (s.busy) throw httpError(409, 'The browser is still busy with the last step.');
  const list = (Array.isArray(actions) ? actions : [actions]).slice(0, LIMITS.actionsPerCall);
  const started = Date.now();
  s.busy = true;
  lastActivity = Date.now();
  const steps = [];
  let error = null;
  try {
    for (const a of list) {
      if (Date.now() - started > LIMITS.callMs) { error = 'Stopped: these steps took too long.'; break; }
      try {
        const line = await runAction(s, a || {});
        steps.push({ ok: true, did: line });
        s.log.push(line);
        broadcast(s, { type: 'step', did: line });
      } catch (e) {
        error = e.message || 'That step failed.';
        steps.push({ ok: false, did: `${a?.do || 'step'} failed: ${error}` });
        broadcast(s, { type: 'step', did: `failed: ${error}` });
        break;
      }
    }
    const page = wantObserve ? await observe(s, { find }).catch(e => ({ text: `Could not read the page: ${e.message}` })) : null;
    const image = shot ? await screenshot(s).catch(() => null) : null;
    return { steps, error, page, image, url: s.url, title: s.title };
  } finally {
    s.busy = null;
    s.lastUsed = Date.now();
    chargeTime(s.user, Date.now() - started);
    s.charged = Date.now();
  }
}

export async function extract(s, opts = {}) {
  s.lastUsed = Date.now();
  const kind = ['products', 'prices', 'links', 'tables', 'text'].includes(opts.kind) ? (opts.kind === 'prices' ? 'products' : opts.kind) : 'products';
  return evaluate(s, EXTRACT, { kind, query: opts.query || '', limit: Math.min(60, Number(opts.limit) || 25), sort: opts.sort || '', chars: Math.min(8000, Number(opts.chars) || 3000) });
}

/** The person's own input while they hold the controls (coordinates are 0..1 of the view). */
export async function input(s, e) {
  s.lastUsed = Date.now();
  const before = s.url;
  const x = Math.round(Math.max(0, Math.min(1, Number(e.x) || 0)) * VIEW.width), y = Math.round(Math.max(0, Math.min(1, Number(e.y) || 0)) * VIEW.height);
  if (e.kind === 'click') { await clickAt(s, x, y); await settle(s, before, 500); }
  else if (e.kind === 'scroll') await s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: Math.max(-2000, Math.min(2000, Number(e.dy) || 0)) });
  else if (e.kind === 'type') await s.send('Input.insertText', { text: String(e.text || '').slice(0, 2000) });
  else if (e.kind === 'key') { await pressKey(s, e.key); await settle(s, before, 500); }
  else if (e.kind === 'open') await navigate(s, e.url);
  else if (e.kind === 'back') await runAction(s, { do: 'back' });
  return { url: s.url };
}

export const sessionInfo = (s) => ({ id: s.id, url: s.url, title: s.title, steps: s.log.length });
export const browserLimits = LIMITS;

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
