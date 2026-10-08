import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStorage } from '../../worker/storage.js';
import { publicCacheKey } from '../../worker/public-cache.js';
const uid = '00000000-0000-4000-8000-000000000001';
const files = new Map();
const env = { SUPABASE_URL: 'https://auth.example.test', SUPABASE_ANON_KEY: 'anon', STORAGE_SIGNING_SECRET: 's'.repeat(40), STORAGE_SERVICE_SECRET: 'j'.repeat(40), FILES: {
  async put(key, body) { const blob = await new Response(body).blob(); files.set(key, { body: blob, size: blob.size, httpEtag: '"v1"' }); },
  async get(key) { return files.get(key); }, async head(key) { return files.get(key); }, async delete(key) { files.delete(key); },
} };
globalThis.fetch = async (url, options) => options.headers.Authorization === 'Bearer valid' ? Response.json({ id: uid, email_confirmed_at: '2026-01-01' }) : Response.json({}, { status: 401 });
const url = `https://toolbox.test/api/storage/objects/toolbox-files/${uid}/file.txt`;
const request = (address = url, method = 'GET', auth = 'valid', body) => new Request(address, { method, headers: { Authorization: `Bearer ${auth}`, ...(body ? { 'Content-Length': String(body.length), 'Content-Type': 'text/plain' } : {}) }, body });
test('private upload, owner read and short-lived signed download round trip', async () => {
  assert.equal((await handleStorage(request(url, 'PUT', 'valid', 'hello'), env)).status, 200);
  const read = await handleStorage(request(), env); assert.equal(await read.text(), 'hello');
  assert.equal(read.headers.get('Cache-Control'), 'private, no-store'); assert.match(read.headers.get('Content-Disposition'), /attachment/);
  const signed = await (await handleStorage(request(url + '?sign', 'POST'), env)).json();
  assert.equal(await (await handleStorage(new Request(signed.url), env)).text(), 'hello');
  const forged = new URL(signed.url); forged.pathname += 'tampered'; assert.equal((await handleStorage(new Request(forged), env)).status, 403);
  const expired = new URL(signed.url); expired.searchParams.set('expires', String(Date.now() - 1)); assert.equal((await handleStorage(new Request(expired), env)).status, 403);
});
test('missing authentication, another account, encoded traversal and oversize uploads are blocked', async () => {
  assert.equal((await handleStorage(request(url, 'GET', 'bad'), env)).status, 401);
  assert.equal((await handleStorage(request(url.replace(uid, 'someone-else')), env)).status, 403);
  assert.equal((await handleStorage(request(url.replace('file.txt', '%2e%2e%2ffile')), env)).status, 400);
  assert.equal((await handleStorage(request(url, 'PUT', 'valid', 'hello'), { ...env, STORAGE_MAX_UPLOAD_BYTES: 2 })).status, 413);
});
test('signed downloads cannot authorize deletes or uploads', async () => {
  const signed = await (await handleStorage(request(url + '?sign', 'POST'), env)).json();
  assert.equal((await handleStorage(new Request(signed.url, { method: 'DELETE' }), env)).status, 401);
  assert.equal((await handleStorage(request(url, 'DELETE'), env)).status, 200);
});
test('background service can only upload to its dedicated report prefix', async () => {
  const headers = { 'X-Toolbox-Storage-Secret': env.STORAGE_SERVICE_SECRET, 'Content-Length': '2' };
  const address = url.replace('toolbox-files', 'toolbox-research');
  assert.equal((await handleStorage(new Request(address, { method: 'PUT', headers, body: '{}' }), env)).status, 200);
  assert.equal((await handleStorage(new Request(url, { method: 'PUT', headers, body: '{}' }), env)).status, 401);
  assert.equal((await handleStorage(new Request(address, { headers }), env)).status, 401);
});
test('edge cache only accepts anonymous public device lookup GETs', () => {
  const publicUrl = 'https://toolbox.test/api/devices/lookup?model=X&brand=Y';
  assert.ok(publicCacheKey(new Request(publicUrl)));
  assert.equal(publicCacheKey(new Request(publicUrl, { headers: { Authorization: 'Bearer private' } })), null);
  assert.equal(publicCacheKey(new Request(publicUrl, { headers: { Cookie: 'session=x' } })), null);
  for (const path of ['/api/assistant/v2/chat', '/api/storage/objects/private', '/api/mail/messages']) assert.equal(publicCacheKey(new Request('https://toolbox.test' + path)), null);
});
