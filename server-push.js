import webpush from 'web-push';

export function validSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    const host = url.hostname;
    const allowed = host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' ||
      host === 'web.push.apple.com' || host.endsWith('.push.apple.com') || host === 'wns2-par02p.notify.windows.com' || host.endsWith('.notify.windows.com');
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !allowed || value.endpoint.length > 2048) return null;
    const { p256dh, auth } = value.keys || {};
    if (!/^[\w-]{87}$/.test(p256dh || '') || !/^[\w-]{22}$/.test(auth || '')) return null;
    return { endpoint: url.href, keys: { p256dh, auth } };
  } catch { return null; }
}

export function createPushService({ env = process.env, fetcher = fetch, send = (...args) => webpush.sendNotification(...args), now = Date.now } = {}) {
  const base = () => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const configured = () => Boolean(base() && env.SUPABASE_SERVICE_ROLE_KEY && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
  async function db(path, method = 'GET', body) {
    const res = await fetcher(`${base()}/rest/v1/${path}`, {
      method, headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation,resolution=merge-duplicates' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error('Push storage is unavailable');
    return res.status === 204 ? null : res.json();
  }
  async function ready() {
    if (!configured()) return false;
    try { await db('toolbox_push_subscriptions?select=id&limit=1'); return true; } catch { return false; }
  }
  async function subscribe(userId, subscription) {
    const value = validSubscription(subscription);
    if (!value) throw new Error('Invalid push subscription');
    // One endpoint belongs to one account. Re-enabling on a shared device transfers it atomically.
    await db('toolbox_push_subscriptions?on_conflict=endpoint', 'POST', { user_id: userId, endpoint: value.endpoint, subscription: value, updated_at: new Date(now()).toISOString() });
  }
  async function unsubscribe(userId, endpoint) {
    if (typeof endpoint !== 'string' || endpoint.length > 2048) return;
    await db(`toolbox_push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&endpoint=eq.${encodeURIComponent(endpoint)}`, 'DELETE');
  }
  const recentTests = new Map();
  async function test(userId) {
    const at = now();
    if (recentTests.has(userId) && at - recentTests.get(userId) < 15000) throw Object.assign(new Error('Wait before sending another test.'), { statusCode: 429 });
    for (const [id, time] of recentTests) if (at - time >= 15000) recentTests.delete(id);
    recentTests.set(userId, at);
    const subscriptions = await db(`toolbox_push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=id`);
    if (!subscriptions.length) throw new Error('No push subscription');
    await db('toolbox_push_jobs', 'POST', subscriptions.map(s => ({ subscription_id: s.id, user_id: userId, payload: { title: 'Toolbox notifications are on', body: 'This alert was delivered through Web Push.', link: '#home', userId }, source_id: `test-${now()}-${s.id}` })));
  }
  let busy = false;
  async function drain() {
    if (busy || !configured()) return;
    busy = true;
    try {
      const jobs = await db('rpc/claim_toolbox_push_jobs', 'POST', {});
      for (const job of jobs || []) {
        try {
          const subscription = validSubscription(job.subscription);
          if (!subscription) throw Object.assign(new Error('Invalid stored subscription'), { statusCode: 410 });
          await send(subscription, JSON.stringify({ ...job.payload, userId: job.user_id, id: job.id }), { TTL: 3600, urgency: 'normal', timeout: 10000, vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY } });
          await db(`toolbox_push_jobs?id=eq.${job.id}`, 'PATCH', { sent_at: new Date(now()).toISOString(), claimed_until: null });
        } catch (error) {
          if ([404, 410].includes(error.statusCode)) await db(`toolbox_push_subscriptions?id=eq.${job.subscription_id}`, 'DELETE');
          else await db(`toolbox_push_jobs?id=eq.${job.id}`, 'PATCH', { claimed_until: null, not_before: new Date(now() + Math.min(3600000, 15000 * 2 ** job.attempts)).toISOString() });
        }
      }
    } catch { /* Durable jobs retain their lease and are retried; never log endpoint/key data. */ }
    finally { busy = false; }
  }
  return { ready, subscribe, unsubscribe, test, drain, publicKey: () => env.VAPID_PUBLIC_KEY };
}

const push = createPushService();
export function startPushDispatcher() {
  const timer = setInterval(() => void push.drain(), 15000);
  timer.unref?.();
  void push.drain();
  return () => clearInterval(timer);
}

export async function handlePushRequest(request, response, url, authenticate) {
  if (!url.pathname.startsWith('/api/notifications/')) return false;
  const reply = (status, data) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(data)); return true; };
  if (url.pathname === '/api/notifications/config' && request.method === 'GET') return reply(200, { ready: await push.ready(), publicKey: push.publicKey() || null });
  const user = await authenticate(request).catch(() => null);
  if (!user || user.id === 'local-development') return reply(401, { error: 'Sign in to enable closed-app notifications.' });
  if (!await push.ready()) return reply(503, { error: 'Closed-app notifications are not configured yet.' });
  try {
    if (url.pathname === '/api/notifications/test' && request.method === 'POST') { await push.test(user.id); void push.drain(); return reply(200, { success: true }); }
    if (url.pathname !== '/api/notifications/subscription' || !['POST', 'DELETE'].includes(request.method)) return reply(404, { error: 'Unknown notification action.' });
    const body = await new Promise((resolve, reject) => {
      let data = ''; let bytes = 0; let failed = false;
      request.on('data', chunk => { bytes += chunk.length; if (bytes > 8192) { if (!failed) reject(new Error('Too large')); failed = true; return; } data += chunk; });
      request.on('end', () => { if (failed) return; try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid request')); } });
      request.on('error', reject);
    });
    if (request.method === 'POST') await push.subscribe(user.id, body.subscription);
    else await push.unsubscribe(user.id, body.endpoint);
    return reply(200, { success: true });
  } catch (error) { return reply(error.statusCode === 429 ? 429 : 400, { error: error.statusCode === 429 ? 'Wait a few seconds before sending another test.' : 'Could not save notification settings. Try again.' }); }
}
