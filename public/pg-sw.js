/* ============================================================
   Toolbox Code Playground — synchronous input bridge (service worker)

   Python's input(), Lua's io.read() and JavaScript's prompt() are
   synchronous calls, but the answer comes from the terminal on the
   page. The runtime worker makes a blocking XMLHttpRequest to
   /__pg_sync/read?id=…; this service worker holds that request open
   until the page posts the student's line, then answers it.

   It intercepts ONLY /__pg_sync/* on this origin. Every other request
   is left alone, so the rest of Toolbox behaves exactly as if no
   service worker were installed.
   ============================================================ */

const PREFIX = '/__pg_sync/';
const waiting = new Map(); // id → resolve(value)
const early = new Map();   // id → value that arrived before the request

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type !== 'pg-sync-write' || !msg.id) return;
  const resolve = waiting.get(msg.id);
  if (resolve) {
    waiting.delete(msg.id);
    resolve(msg.value);
  } else {
    early.set(msg.id, msg.value);
    // Don't keep answers nobody asked for around forever.
    setTimeout(() => early.delete(msg.id), 10 * 60 * 1000);
  }
});

/* Notifications. This is the only service worker on the origin, so it also shows Toolbox's
   system notifications (mobile browsers require one) and opens Toolbox when one is tapped. */
async function pushOwner() {
  try {
    const cache=await caches.open('toolbox-push-consent');
    return await (await cache.match(`${self.location.origin}/__toolbox_push_owner`))?.json();
  } catch {return null;}
}
function pushLink(value) {
  // Push navigation is always internal. Do not accept URLs from a payload.
  return typeof value==='string' && /^#(?:home|messaging(?:\?conversation=[a-f0-9-]{36})?)$/i.test(value)?value:'#home';
}
self.addEventListener('push',(event)=>{
  event.waitUntil((async()=>{
    let payload={};
    try {payload=event.data?.json()||{};} catch {/* still show the required visible alert */}
    const owner=await pushOwner();
    const valid=typeof payload.userId==='string' && owner?.userId===payload.userId;
    // A shared phone must never expose another account's message or navigation.
    await self.registration.showNotification(valid?String(payload.title||'Toolbox').slice(0,120):'Toolbox',{
      body:valid?String(payload.body||'Open Toolbox to view your notification.').slice(0,300):'Open Toolbox to view your notification.',
      icon:'/logo.png',badge:'/logo.png',tag:valid?String(payload.sourceId||payload.id||'toolbox').slice(0,160):'toolbox',
      data:{link:valid?pushLink(payload.link):'#home',id:valid?payload.id:null,userId:valid?payload.userId:null},
    });
  })());
});
self.addEventListener('notificationclick', (event) => {
  const link = event.notification.data?.link || '';
  event.notification.close();
  event.waitUntil((async () => {
    const owner=event.notification.data?.userId ? await pushOwner() : null;
    const allowed=!event.notification.data?.userId || owner?.userId===event.notification.data.userId;
    const hash=allowed && link.startsWith('#')?link:'#home';
    const target = `${self.location.origin}/${hash}`;
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const own = clients.find(c => new URL(c.url).origin === self.location.origin);
    if (own) {
      if(own.navigate) await own.navigate(target);
      await own.focus();
      own.postMessage({ type: 'toolbox-open', link:hash, id: allowed?event.notification.data?.id:null });
      return;
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return;
  event.respondWith(handle(url));
});

async function handle(url) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const route = url.pathname.slice(PREFIX.length);
  if (route === 'ping') return new Response('pong', { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  if (route === 'read') {
    const id = url.searchParams.get('id') || '';
    if (early.has(id)) {
      const value = early.get(id);
      early.delete(id);
      return new Response(JSON.stringify(value ?? null), { headers });
    }
    const value = await new Promise((resolve) => {
      waiting.set(id, resolve);
      // Browsers stop long-running fetch events after a few minutes; answer
      // with a retry hint before that so the worker simply asks again.
      setTimeout(() => {
        if (waiting.get(id) === resolve) { waiting.delete(id); resolve({ retry: true }); }
      }, 4 * 60 * 1000);
    });
    if (value && value.retry) return new Response('retry', { status: 503, headers });
    return new Response(JSON.stringify(value ?? null), { headers });
  }
  return new Response('Not found', { status: 404 });
}
