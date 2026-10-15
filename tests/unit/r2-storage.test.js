import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStorage } from '../../worker/storage.js';
import { publicCacheKey } from '../../worker/public-cache.js';
const uid = '00000000-0000-4000-8000-000000000001';
const files = new Map();
const env = { SUPABASE_URL: 'https://auth.example.test', SUPABASE_ANON_KEY: 'anon', STORAGE_SIGNING_SECRET: 's'.repeat(40), STORAGE_SERVICE_SECRET: 'j'.repeat(40), FILES: {
  async put(key, body, options) { const blob = await new Response(body).blob(); files.set(key, { body: blob, size: blob.size, httpEtag: '"v1"', httpMetadata: options?.httpMetadata }); },
  async get(key, options) { const object = files.get(key); return object && options?.range ? { ...object, body: object.body.slice(options.range.offset, options.range.offset + options.range.length) } : object; }, async head(key) { return files.get(key); }, async delete(key) { files.delete(key); },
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

test('private media supports signed byte ranges and seeking without buffering the file', async () => {
  const address = url.replace('file.txt', 'clip.mp4');
  await handleStorage(new Request(address, { method: 'PUT', headers: { Authorization: 'Bearer valid', 'Content-Length': '10', 'Content-Type': 'video/mp4' }, body: '0123456789' }), env);
  const signed = (await (await handleStorage(request(address + '?sign', 'POST'), env)).json()).url;
  for (const [range, expected, contentRange] of [['bytes=2-5','2345','bytes 2-5/10'],['bytes=-3','789','bytes 7-9/10'],['bytes=7-','789','bytes 7-9/10'],['bytes=8-999','89','bytes 8-9/10']]) {
    const res = await handleStorage(new Request(signed, { headers: { Range: range } }), env);
    assert.equal(res.status, 206); assert.equal(await res.text(), expected);
    assert.equal(res.headers.get('Content-Range'), contentRange);
    assert.equal(res.headers.get('Content-Length'), String(expected.length));
    assert.equal(res.headers.get('Content-Type'), 'video/mp4');
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  }
  for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=0-1,4-5', 'bytes=wat']) {
    const res = await handleStorage(new Request(signed, { headers: { Range: range } }), env);
    assert.equal(res.status, 416); assert.equal(res.headers.get('Content-Range'), 'bytes */10');
  }
  const changed = await handleStorage(new Request(signed, { headers: { Range: 'bytes=2-3', 'If-Range': '"old"' } }), env);
  assert.equal(changed.status, 200); assert.equal(await changed.text(), '0123456789');
  const head = await handleStorage(new Request(signed, { method: 'HEAD' }), env);
  assert.equal(head.status, 200); assert.equal(head.headers.get('Content-Length'), '10'); assert.equal(await head.text(), '');
  assert.equal((await handleStorage(new Request(address, { headers: { Range: 'bytes=0-1' } }), env)).status, 401);
});

test('active uploads cannot execute as same-origin inline pages', async () => {
  const address = url.replace('file.txt', 'unsafe.html');
  await handleStorage(new Request(address, { method: 'PUT', headers: { Authorization: 'Bearer valid', 'Content-Length': '2', 'Content-Type': 'text/html' }, body: '<>' }), env);
  const res = await handleStorage(request(address), env);
  assert.equal(res.headers.get('Content-Type'), 'application/octet-stream');
  assert.match(res.headers.get('Content-Disposition'), /^attachment/);
  assert.match(res.headers.get('Content-Security-Policy'), /sandbox/);
});
test('edge cache only accepts anonymous public device lookup GETs', () => {
  const publicUrl = 'https://toolbox.test/api/devices/lookup?model=X&brand=Y';
  assert.ok(publicCacheKey(new Request(publicUrl)));
  assert.equal(publicCacheKey(new Request(publicUrl, { headers: { Authorization: 'Bearer private' } })), null);
  assert.equal(publicCacheKey(new Request(publicUrl, { headers: { Cookie: 'session=x' } })), null);
  for (const path of ['/api/assistant/v2/chat', '/api/storage/objects/private', '/api/mail/messages']) assert.equal(publicCacheKey(new Request('https://toolbox.test' + path)), null);
});

test('Study objects require a current grant and cannot be read or signed through a public URL', async () => {
  const oldFetch=globalThis.fetch;let allowed=true;
  globalThis.fetch=async (address,options)=>{
    if(options.headers.Authorization!=='Bearer valid')return Response.json({}, {status:401});
    if(String(address).endsWith('/rpc/study_access'))return allowed?Response.json({authorized:true}):Response.json({}, {status:403});
    return Response.json({id:uid,email_confirmed_at:'2026-01-01'});
  };
  try {
    const address=`https://toolbox.test/api/storage/objects/toolbox-work/${uid}/study/session/snapshot.json`;
    assert.equal((await handleStorage(request(address,'PUT','valid','private note'),env)).status,200);
    assert.equal(await (await handleStorage(request(address),env)).text(),'private note');
    assert.equal((await handleStorage(new Request(address),env)).status,401);
    assert.equal((await handleStorage(request(address+'?sign','POST'),env)).status,403);
    assert.equal((await handleStorage(request(address+'?signature='+'a'.repeat(64)+'&expires='+String(Date.now()+60000)),env)).status,403);
    allowed=false;
    for(const method of ['GET','HEAD','PUT','DELETE','POST'])assert.equal((await handleStorage(request(address,method,'valid',method==='PUT'?'modified':undefined),env)).status,403);
  } finally {globalThis.fetch=oldFetch;}
});
