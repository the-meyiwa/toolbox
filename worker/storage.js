// Private object contents live in R2. Durable references, never access tokens,
// are stored by the Files metadata layer in PostgreSQL.
const PREFIX = '/api/storage/objects/';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const MB = 1024 * 1024;

/** The plan's limits, read from the database with the caller's own session. */
async function storageLimits(env, request) {
  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/toolbox_storage_limits`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: request.headers.get('Authorization'), 'Content-Type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const value = await res.json();
    return Number.isFinite(value?.maxUploadMb) && Number.isFinite(value?.cloudStorageMb) ? value : null;
  } catch { return null; }
}

/** Bytes this account already stores. Paged: a big library must not be an excuse. */
async function usedBytes(env, ownerPrefix) {
  let cursor, total = 0, pages = 0;
  do {
    const listed = await env.FILES.list({ prefix: ownerPrefix, cursor, limit: 1000 });
    for (const object of listed.objects) total += object.size || 0;
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor && ++pages < 50);
  return total;
}
const json = (body, status = 200) => Response.json(body, { status, headers });
function partsOf(path) {
  const parts = path.slice(PREFIX.length).split('/').map(decodeURIComponent);
  if (parts.length < 3 || parts.some(p => !p || p === '.' || p === '..' || /[\\/\u0000-\u001f]/.test(p)) || !/^[a-z0-9_-]+$/i.test(parts[0])) throw new Error('Invalid file address.');
  return parts;
}
async function signingKey(env) {
  if (!env.STORAGE_SIGNING_SECRET || env.STORAGE_SIGNING_SECRET.length < 32) throw new Error('Storage access is not configured.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.STORAGE_SIGNING_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const message = (key, expires) => new TextEncoder().encode(`${key}\n${expires}`);
const hex = bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
async function userOf(request, env) {
  if (!/^Bearer [\w.-]+$/.test(request.headers.get('Authorization') || '')) return null;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: request.headers.get('Authorization') }, signal: AbortSignal.timeout(8000) });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error('Account verification is unavailable.');
  const user = await res.json();
  return user.id && user.email_confirmed_at ? user : null;
}
export async function handleStorage(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/storage/config' && !url.pathname.startsWith(PREFIX)) return null;
  if (url.pathname === '/api/storage/config') return request.method === 'GET' ? json({ provider: 'r2', ready: Boolean(env.FILES && env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.STORAGE_SIGNING_SECRET?.length >= 32) }) : json({ error: 'Method not allowed.' }, 405);
  if (!env.FILES || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !(env.STORAGE_SIGNING_SECRET?.length >= 32)) return json({ error: 'Online files are not configured yet.' }, 503);
  let parts;
  try { parts = partsOf(url.pathname); } catch { return json({ error: 'Invalid file address.' }, 400); }
  const key = parts.join('/');
  try {
    if (parts[0] === 'toolbox-work' && parts[2] === 'study') {
      const user = await userOf(request, env);
      if (!user) return json({ error: 'Sign in to open Study files.' }, 401);
      if (parts[1] !== user.id) return json({ error: 'You do not have access to this file.' }, 403);
      const grant = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/study_access`, {
        method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: request.headers.get('Authorization'), 'Content-Type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(8000),
      });
      if (!grant.ok || !(await grant.json()).authorized) return json({ error: 'Study access is required.' }, 403);
      if (url.searchParams.has('signature') || url.searchParams.has('sign')) return json({ error: 'Study files require authenticated access.' }, 403);
    }
    if (['GET', 'HEAD'].includes(request.method) && url.searchParams.has('signature')) {
      const expires = url.searchParams.get('expires'), signature = url.searchParams.get('signature');
      if (!/^\d+$/.test(expires || '') || Number(expires) < Date.now() || Number(expires) > Date.now() + 65_000 || !/^[a-f0-9]{64}$/.test(signature || '')) return json({ error: 'This file link expired.' }, 403);
      const bytes = new Uint8Array(signature.match(/../g).map(x => parseInt(x, 16)));
      if (!await crypto.subtle.verify('HMAC', await signingKey(env), bytes, message(key, expires))) return json({ error: 'Invalid file link.' }, 403);
    } else {
      const internal = request.method === 'PUT' && parts[0] === 'toolbox-research' && /^[0-9a-f-]{36}$/i.test(parts[1]) && env.STORAGE_SERVICE_SECRET?.length >= 32 && request.headers.get('X-Toolbox-Storage-Secret') === env.STORAGE_SERVICE_SECRET;
      if (!internal) {
        const user = await userOf(request, env);
        if (!user) return json({ error: 'Sign in to open online files.' }, 401);
        if (parts[1] !== user.id) return json({ error: 'You do not have access to this file.' }, 403);
      }
      if (request.method === 'POST' && url.searchParams.has('sign')) {
        if (!await env.FILES.head(key)) return json({ error: 'File not found.' }, 404);
        const expires = String(Date.now() + 60_000);
        const signature = hex(await crypto.subtle.sign('HMAC', await signingKey(env), message(key, expires)));
        url.search = new URLSearchParams({ expires, signature }).toString();
        return json({ url: url.href });
      }
    }
    if (request.method === 'PUT') {
      const length = Number(request.headers.get('Content-Length'));
      const globalMax = Number(env.STORAGE_MAX_UPLOAD_BYTES) || 100 * 1024 * 1024;
      if (!Number.isSafeInteger(length) || length < 0 || length > globalMax || !request.headers.has('Content-Length')) return json({ error: 'File exceeds the upload limit.' }, 413);
      const internal = request.headers.get('X-Toolbox-Storage-Secret') === env.STORAGE_SERVICE_SECRET && env.STORAGE_SERVICE_SECRET?.length >= 32;
      if (!internal) {
        // The plan decides both the single-file ceiling and the account total.
        // js/lib/plans.js is a display convenience, not the enforcement point.
        const limits = await storageLimits(env, request);
        if (limits) {
          if (length > limits.maxUploadMb * MB) return json({ error: 'This file is larger than your plan allows (' + limits.maxUploadMb + ' MB).' }, 413);
          const used = await usedBytes(env, parts[0] + '/' + parts[1] + '/');
          const replaced = await env.FILES.head(key);
          if (used - (replaced?.size || 0) + length > limits.cloudStorageMb * MB) return json({ error: 'Your plan storage of ' + limits.cloudStorageMb + ' MB is full. Delete something, or upgrade.' }, 413);
        }
      }
      // Unique versions avoid overwriting another saved file with the same name.
      await env.FILES.put(key, request.body, { httpMetadata: { contentType: request.headers.get('Content-Type') || 'application/octet-stream' } });
      return json({ path: parts.slice(1).join('/'), url: url.pathname });
    }
    if (request.method === 'DELETE') { await env.FILES.delete(key); return json({ success: true }); }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Method not allowed.' }, 405);
    let range = null;
    if (request.method === 'GET' && request.headers.has('Range')) {
      const info = await env.FILES.head(key);
      if (!info) return json({ error: 'File not found.' }, 404);
      const ifRange = request.headers.get('If-Range');
      if (!ifRange || ifRange === info.httpEtag) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range'));
        let start, end;
        if (match && (match[1] || match[2])) {
          start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
          end = match[1] && match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1;
        }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= info.size || end < start) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${info.size}`, 'Accept-Ranges': 'bytes' } });
        range = { offset: start, length: end - start + 1 };
      }
    }
    const object = request.method === 'HEAD' ? await env.FILES.head(key) : await env.FILES.get(key, range ? { range } : undefined);
    if (!object) return json({ error: 'File not found.' }, 404);
    // Only inert, browser-decodable media gets a native MIME type. Arbitrary
    // uploads remain downloads with scripts forbidden on the application origin.
    const mime = (object.httpMetadata?.contentType || '').split(';')[0].toLowerCase();
    const media = /^(video\/(mp4|webm|quicktime|x-m4v)|audio\/(mpeg|mp4|aac|ogg|wav|x-wav|flac|webm))$/.test(mime);
    return new Response(request.method === 'HEAD' ? null : object.body, { status: range ? 206 : 200, headers: { ...headers, 'Content-Type': media ? mime : 'application/octet-stream', 'Content-Length': String(range?.length ?? object.size), 'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}` } : {}), 'Content-Disposition': `${media ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(parts.at(-1))}`, 'Content-Security-Policy': "sandbox; default-src 'none'", ETag: object.httpEtag } });
  } catch { return json({ error: 'Online files are temporarily unavailable.' }, 503); }
}
