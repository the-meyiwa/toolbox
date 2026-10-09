/* ============================================================
   Music API: Apple developer tokens, YouTube Music mapping,
   quota-saving search, consent and the OAuth handshake.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signAppleToken, mapVideo, mapPlaylist, rankTracks, isAlbumId, createMusicService, handleMusic } from '../../server-music.js';

const ENV = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'anon',
  GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', MAIL_TOKEN_SECRET: 'x'.repeat(40),
  YOUTUBE_API_KEY: 'ytkey', YOUTUBE_REDIRECT_URI: 'https://toolbox.example/api/music/youtube/oauth/callback',
  SPOTIFY_CLIENT_ID: 'a'.repeat(32),
};

function memoryStore(initial = {}) {
  const rows = new Map(Object.entries(initial));
  return { rows, get: async (id) => rows.get(id) || null, put: async (id, a) => { rows.set(id, structuredClone(a)); }, remove: async (id) => { rows.delete(id); } };
}

function fakeResponse() {
  const r = { status: 0, headers: {}, body: '' };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  r.writeHead = (s, h = {}) => { r.status = s; for (const [k, v] of Object.entries(h)) r.headers[k.toLowerCase()] = v; };
  r.end = (b = '') => { r.body = b; };
  r.json = () => JSON.parse(r.body);
  return r;
}
const request = (path, { method = 'GET', headers = {} } = {}) => ({ method, url: path, headers: { host: 'toolbox.example', ...headers }, socket: { remoteAddress: '203.0.113.9' } });

/** A Supabase that knows one session, and a YouTube that answers from fixtures. */
function fakeNet({ identities = [], youtube = () => ({ items: [] }) } = {}) {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user')) {
      if (options.headers.Authorization !== 'Bearer good.session.token') return new Response('{}', { status: 401 });
      return Response.json({ id: 'user-1', email: 'ada@gmail.com', identities });
    }
    if (String(url).startsWith('https://www.googleapis.com/youtube/v3/')) {
      const answer = youtube(new URL(url), options);
      return answer instanceof Response ? answer : Response.json(answer);
    }
    if (String(url).startsWith('https://oauth2.googleapis.com/revoke')) return new Response('', { status: 200 });
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetcher, calls };
}

test('Apple Music developer tokens are ES256 JWTs Apple can verify', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n');   // as pasted into an env var
  const { token, expiresAt } = signAppleToken({ teamId: 'TEAM123', keyId: 'KEY456', privateKey: pem, origins: ['https://toolbox.example'], now: 1_700_000_000_000 });
  const [h, p, s] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY456' });
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(payload.iss, 'TEAM123');
  assert.deepEqual(payload.origin, ['https://toolbox.example']);
  assert.equal(expiresAt, (payload.exp) * 1000);
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('YouTube results map to songs, albums and playlists; the artist channel wins', () => {
  const topic = mapVideo({ id: { videoId: 'abcDEF12345' }, snippet: { title: 'Danse Macabre, Op. 40', channelTitle: 'Camille Saint-Saëns - Topic', thumbnails: { medium: { url: 'https://i.ytimg.com/a.jpg' } } } });
  assert.equal(topic.artist, 'Camille Saint-Saëns');
  assert.equal(topic.kind, 'track');
  const cover = mapVideo({ id: { videoId: 'zzzZZZ11111' }, snippet: { title: 'Danse Macabre (piano cover)', channelTitle: 'Some Pianist' } });
  assert.deepEqual(rankTracks([cover, topic]).map(t => t.id), ['abcDEF12345', 'zzzZZZ11111']);
  assert.equal(mapVideo({ id: { videoId: 'bad id"><script>' }, snippet: {} }), null);
  assert.ok(isAlbumId('OLAK5uy_kAbCdEfGhIjKlMnOp'));
  assert.equal(mapPlaylist({ id: { playlistId: 'OLAK5uy_kAbCdEfGhIjKlMnOp' }, snippet: { title: 'Album - Carnival of the Animals', channelTitle: 'Release - Topic' } }).kind, 'album');
  assert.equal(mapPlaylist({ id: 'PLmyOwnList12345', snippet: { title: 'Gym' } }).kind, 'playlist');
});

test('Searches share the answer to save YouTube quota, and quota exhaustion is explained', async () => {
  let hits = 0, exhausted = false;
  const net = fakeNet({ youtube: (url) => {
    hits++;
    if (exhausted) return new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 });
    assert.equal(url.searchParams.get('key'), 'ytkey');
    assert.equal(url.searchParams.get('videoCategoryId'), '10');
    return { items: [{ id: { videoId: 'abcDEF12345' }, snippet: { title: 'Danse Macabre', channelTitle: 'Saint-Saëns - Topic' } }] };
  } });
  let now = 0;
  const svc = createMusicService({ env: ENV, fetcher: net.fetcher, store: memoryStore(), now: () => now });
  const first = await svc.search({ q: 'Danse Macabre', type: 'track' });
  const again = await svc.search({ q: 'danse macabre ', type: 'track' });
  assert.equal(hits, 1);
  assert.deepEqual(again, first);
  now += 7 * 3600_000; exhausted = true;
  await assert.rejects(svc.search({ q: 'Danse Macabre', type: 'track' }), /search limit/);
});

test('Library routes need a signed-in, connected account and refresh expired tokens', async () => {
  const store = memoryStore();
  const token = [];
  const net = fakeNet({ youtube: (url, options) => {
    token.push(options.headers.Authorization);
    assert.equal(url.searchParams.get('key'), null);   // the person's token, never the API key
    return url.pathname.endsWith('/playlists') ? { items: [{ id: 'PLmyOwnList12345', snippet: { title: 'Gym' }, contentDetails: { itemCount: 12 } }] } : { items: [] };
  } });
  const fetcher = async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fresh', expires_in: 3600 });
    return net.fetcher(url, options);
  };
  const svc = createMusicService({ env: ENV, fetcher, store, now: () => 10_000_000 });
  const url = (p) => new URL(`https://toolbox.example/api/music/${p}`);

  let res = fakeResponse();
  await handleMusic(request('/api/music/youtube/library?kind=playlists'), res, url('youtube/library?kind=playlists'), svc);
  assert.equal(res.status, 401);

  res = fakeResponse();
  await handleMusic(request('/api/music/youtube/library', { headers: { authorization: 'Bearer good.session.token' } }), res, url('youtube/library?kind=playlists'), svc);
  assert.equal(res.status, 409);
  assert.equal(res.json().code, 'not_connected');

  await store.put('user-1', { email: 'ada@gmail.com', tokens: { access_token: 'old', refresh_token: 'r1', expires_at: 0 } });
  res = fakeResponse();
  await handleMusic(request('/api/music/youtube/library', { headers: { authorization: 'Bearer good.session.token' } }), res, url('youtube/library?kind=playlists'), svc);
  assert.equal(res.status, 200);
  assert.deepEqual(res.json().items.map(i => [i.title, i.kind, i.count]), [['Gym', 'playlist', 12]]);
  assert.deepEqual(token, ['Bearer fresh']);
  assert.equal(store.rows.get('user-1').tokens.access_token, 'fresh');
});

test('Google sign-in is offered to YouTube Music; consent is asked again only without a refresh token', async () => {
  const store = memoryStore();
  const net = fakeNet({ identities: [{ provider: 'google', identity_data: { email: 'ada@gmail.com' } }] });
  const svc = createMusicService({ env: ENV, fetcher: net.fetcher, store });
  const auth = { authorization: 'Bearer good.session.token', origin: 'https://toolbox.example' };

  let res = fakeResponse();
  await handleMusic(request('/api/music/youtube/status', { headers: auth }), res, new URL('https://toolbox.example/api/music/youtube/status'), svc);
  assert.deepEqual([res.json().connected, res.json().googleEmail], [false, 'ada@gmail.com']);

  res = fakeResponse();
  await handleMusic(request('/api/music/youtube/oauth/init', { headers: auth }), res, new URL('https://toolbox.example/api/music/youtube/oauth/init?origin=https://toolbox.example'), svc);
  const consentUrl = new URL(res.json().url);
  assert.equal(consentUrl.searchParams.get('login_hint'), 'ada@gmail.com');
  assert.equal(consentUrl.searchParams.get('prompt'), 'consent');
  const scopes = consentUrl.searchParams.get('scope').split(' ');
  assert.ok(scopes.includes('https://www.googleapis.com/auth/youtube.readonly'));
  assert.ok(!scopes.includes('https://www.googleapis.com/auth/youtube'));   // read-only, never manage
  assert.match(res.headers['set-cookie'], /HttpOnly/);

  await store.put('user-1', { email: 'ada@gmail.com', tokens: { access_token: 'a', refresh_token: 'kept', expires_at: Date.now() + 3600_000 } });
  res = fakeResponse();
  await handleMusic(request('/api/music/youtube/oauth/init', { headers: auth }), res, new URL('https://toolbox.example/api/music/youtube/oauth/init?origin=https://toolbox.example'), svc);
  assert.equal(new URL(res.json().url).searchParams.get('prompt'), null);

  res = fakeResponse();
  await handleMusic(request('/api/music/youtube/oauth/init', { headers: { ...auth, origin: 'https://evil.example' } }), res, new URL('https://toolbox.example/api/music/youtube/oauth/init?origin=https://evil.example'), svc);
  assert.equal(res.status, 403);
});

test('The OAuth callback refuses a forged state or a missing browser nonce', async () => {
  const svc = createMusicService({ env: ENV, fetcher: fakeNet().fetcher, store: memoryStore() });
  let res = fakeResponse();
  await handleMusic(request('/api/music/youtube/oauth/callback?code=c&state=forged.sig'), res, new URL('https://toolbox.example/api/music/youtube/oauth/callback?code=c&state=forged.sig'), svc);
  assert.equal(res.status, 400);
  assert.doesNotMatch(res.body, /postMessage/);

  const { encodeMailState } = await import('../../server-mail.js');
  const state = encodeMailState({ userId: 'user-1', provider: 'youtube', nonce: 'n1', expiresAt: Date.now() + 60_000, appOrigin: 'https://toolbox.example' }, ENV.GOOGLE_CLIENT_SECRET);
  res = fakeResponse();
  await handleMusic(request(`/api/music/youtube/oauth/callback`, { headers: { cookie: 'toolbox_music_nonce=other' } }), res, new URL(`https://toolbox.example/api/music/youtube/oauth/callback?code=c&state=${encodeURIComponent(state)}`), svc);
  assert.equal(res.status, 400);
  assert.match(res.body, /browser where you started/);
});

test('Config tells the browser which services this deployment offers', async () => {
  const svc = createMusicService({ env: { SPOTIFY_CLIENT_ID: 'not-a-client-id' }, fetcher: fakeNet().fetcher, store: memoryStore() });
  const res = fakeResponse();
  await handleMusic(request('/api/music/config'), res, new URL('https://toolbox.example/api/music/config'), svc);
  assert.deepEqual(res.json(), { success: true, spotify: { clientId: null }, apple: { ready: false }, youtube: { search: false, connect: false } });
  const apple = fakeResponse();
  await handleMusic(request('/api/music/apple/token'), apple, new URL('https://toolbox.example/api/music/apple/token'), svc);
  assert.equal(apple.status, 503);
});
