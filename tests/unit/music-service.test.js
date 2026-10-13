/* ============================================================
   Music service: which service plays, the Assistant's library
   permission, and finding the right song, album or playlist.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const { createMusicService } = await import('../../js/lib/music/service.js');
const { matchScore } = await import('../../js/lib/music/util.js');
const { mapSpotify } = await import('../../js/lib/music/spotify.js');
const { mapPreview } = await import('../../js/lib/music/preview.js');

const track = (provider, title, artist, extra = {}) => ({ provider, kind: 'track', id: `${provider}:${title}`, uri: `${provider}:${title}`, title, artist, ...extra });

function fakeProvider(id, { connected = false, catalog = [], library = {}, suggestions = [], googleEmail = null } = {}) {
  const p = {
    id, libraryKinds: Object.keys(library), played: [], stopped: 0, libraryReads: 0,
    status: async () => ({ connected, ...(googleEmail ? { googleEmail } : {}) }),
    connect: async () => { connected = true; return { connected }; },
    disconnect: async () => { connected = false; },
    search: async (q, kind) => catalog.filter(i => kind === 'any' || i.kind === kind),
    library: async (kind) => { p.libraryReads++; return library[kind] || []; },
    tracks: async (item) => [item],
    suggestions: async () => suggestions,
    play: async (item) => { p.played.push(item); },
    control: async () => {},
    stop: () => { p.stopped++; },
    state: () => ({ playing: p.played.length > 0, item: [].concat(p.played.at(-1) || [])[0] || null }),
    onChange: () => () => {},
  };
  return p;
}

function setup({ youtube = {}, spotify = {}, prefs = {}, config = { youtube: { search: true } }, signedIn = true } = {}) {
  const settings = { service: 'auto', previews: true, assistantPlay: true, assistantLibrary: false, ...prefs };
  const providers = {
    youtube: fakeProvider('youtube', youtube), spotify: fakeProvider('spotify', spotify),
    preview: fakeProvider('preview', { connected: true, catalog: [track('preview', 'Danse Macabre', 'Saint-Saëns', { preview: true })] }),
  };
  const svc = createMusicService({ providers, settings: () => settings, setSetting: (k, v) => { settings[k] = v; }, config: async () => config, user: () => (signedIn ? { id: 'u1' } : null) });
  return { svc, providers, settings };
}

test('A Google sign-in starts on YouTube Music without choosing', async () => {
  const { svc, settings } = setup({ youtube: { googleEmail: 'ada@gmail.com' } });
  const picked = await svc.resolve();
  assert.equal(picked.id, 'youtube');
  assert.equal(picked.status.searchOnly, true);   // plays now; their library still needs their consent
  assert.equal(settings.service, 'youtube');
});

test('The chosen service plays; otherwise a connected one; otherwise previews', async () => {
  assert.equal((await setup({ spotify: { connected: true }, prefs: { service: 'spotify' } }).svc.resolve()).id, 'spotify');
  const fallback = await setup({ spotify: { connected: true }, prefs: { service: 'youtube' }, config: {} }).svc.resolve();
  assert.deepEqual([fallback.id, fallback.instead], ['spotify', 'youtube']);
  assert.equal((await setup({ config: {} }).svc.resolve()).id, 'preview');
  assert.equal(await setup({ config: {}, prefs: { previews: false } }).svc.resolve(), null);
});

test('Without permission the Assistant never reads the library, but can still play from the catalogue', async () => {
  const mine = { kind: 'playlist', provider: 'spotify', id: 'p1', uri: 'spotify:playlist:p1', title: 'Danse Macabre Mix', artist: 'Ada' };
  const { svc, providers } = setup({ prefs: { service: 'spotify' }, spotify: { connected: true, library: { playlists: [mine] }, catalog: [track('spotify', 'Danse Macabre, Op. 40', 'Camille Saint-Saëns')], suggestions: [mine] } });
  const played = await svc.request({ query: 'Danse Macabre Saint-Saëns' });
  assert.equal(played.from, 'catalog');
  assert.equal(providers.spotify.libraryReads, 0);
  await assert.rejects(svc.request({ query: 'my gym playlist', source: 'library' }), e => e.code === 'library_consent');
  await assert.rejects(svc.request({ query: '' }), e => e.code === 'need_query');
  assert.equal(providers.spotify.libraryReads, 0);
});

test('With permission, "my …" plays from the library and "play some music" picks from it', async () => {
  const gym = { kind: 'playlist', provider: 'spotify', id: 'p1', uri: 'spotify:playlist:p1', title: 'Gym Bangers', artist: 'Ada', library: true };
  const liked = [track('spotify', 'One', 'A'), track('spotify', 'Two', 'B'), track('spotify', 'Three', 'C')];
  const { svc, providers } = setup({ prefs: { service: 'spotify', assistantLibrary: true }, spotify: { connected: true, library: { playlists: [gym], songs: liked }, suggestions: liked } });
  const r = await svc.request({ query: 'gym bangers', source: 'library' });
  assert.deepEqual([r.from, r.item.id], ['library', 'p1']);
  const some = await svc.request({ query: '' });
  assert.equal(some.from, 'library');
  assert.equal(some.queued, 3);
  assert.ok(Array.isArray(providers.spotify.played.at(-1)));
  await assert.rejects(svc.request({ query: 'not there', source: 'library' }), e => e.code === 'not_found');
});

test('The best word match wins, accents and catalogue numbers aside', async () => {
  const cover = track('youtube', 'Danse Macabre (Piano Cover)', 'Someone');
  const real = track('youtube', 'Danse macabre, Op. 40', 'Camille Saint-Saëns');
  const { svc } = setup({ prefs: { service: 'youtube' } });
  svc.providers.youtube.search = async () => [cover, real];
  const r = await svc.request({ query: 'Danse Macabre by Saint-Saens' });
  assert.equal(r.item.id, real.id);
  assert.deepEqual(r.alternatives.map(a => a.id), [cover.id]);
  assert.ok(matchScore(real, 'danse macabre saint saens') > matchScore(cover, 'danse macabre saint saens'));
});

test('Only one service plays at a time', async () => {
  const { svc, providers } = setup({ spotify: { connected: true } });
  await svc.play(track('youtube', 'A', 'x'));
  await svc.play(track('spotify', 'B', 'y'));
  assert.ok(providers.youtube.stopped >= 1);
  assert.equal(svc.now().provider, 'spotify');
  await assert.rejects(setup().svc.control('pause'), e => e.code === 'idle');
});

test('Each service maps to the same item shape', () => {
  const s = mapSpotify({ type: 'album', id: 'al1', uri: 'spotify:album:al1', name: 'Carnival of the Animals', artists: [{ name: 'Saint-Saëns' }], images: [{ url: 'big', width: 640 }, { url: 'small', width: 64 }], total_tracks: 14 });
  assert.deepEqual([s.kind, s.title, s.artist, s.artwork, s.count], ['album', 'Carnival of the Animals', 'Saint-Saëns', 'big', 14]);
  const p = mapPreview({ trackId: 7, trackName: 'Danse Macabre', artistName: 'Saint-Saëns', previewUrl: 'https://audio/p.m4a', artworkUrl100: 'https://img/100x100bb.jpg' });
  assert.deepEqual([p.provider, p.preview, p.artwork], ['preview', true, 'https://img/300x300bb.jpg']);
  assert.equal(mapPreview({ trackId: 8 }), null);   // nothing to play
});

test('Spotify refreshes an expired token once, even for calls at the same time', async () => {
  const { createSpotify } = await import('../../js/lib/music/spotify.js');
  const { writeStored, readStored } = await import('../../js/lib/music/util.js');
  writeStored('spotify', { access_token: 'old', refresh_token: 'r1', expires_at: 0 });
  let refreshes = 0;
  const fetcher = async (url, options = {}) => {
    if (url.endsWith('/api/token')) {
      refreshes++;
      // Spotify rotates refresh tokens: a second use of r1 would fail and sign the person out.
      if (options.body.get('refresh_token') !== 'r1' || refreshes > 1) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      await new Promise(r => setTimeout(r, 10));
      return Response.json({ access_token: 'new', refresh_token: 'r2', expires_in: 3600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer new');
    return Response.json({ tracks: { items: [] }, items: [] });
  };
  const spotify = createSpotify({ getConfig: async () => ({ spotify: { clientId: 'c'.repeat(32) } }), fetcher });
  await Promise.all([spotify.search('a'), spotify.search('b'), spotify.library('playlists')]);
  assert.equal(refreshes, 1);
  assert.equal(readStored('spotify').refresh_token, 'r2');
  writeStored('spotify', null);
});

test('Spotify waits for a device Spotify has only just met, and says why when there is none', async () => {
  const { createSpotify } = await import('../../js/lib/music/spotify.js');
  const { writeStored } = await import('../../js/lib/music/util.js');
  writeStored('spotify', { access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 3_600_000 });
  let plays = 0;
  let devices = [{ id: 'phone', is_active: true }];
  const fetcher = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.pathname === '/v1/me/player/devices') return Response.json({ devices });
    if (u.pathname === '/v1/me/player/play') {
      plays++;
      if (plays < 3) return Response.json({ error: { status: 404, message: 'Device not found' } }, { status: 404 });
      assert.equal(u.searchParams.get('device_id'), 'phone');
      assert.deepEqual(JSON.parse(opts.body), { uris: ['spotify:track:1'] });
      return new Response(null, { status: 204 });
    }
    if (u.pathname === '/v1/me/player') return Response.json({ is_playing: true, item: null,device:{id:'phone',name:'Phone'} });
    return Response.json({});
  };
  const spotify = createSpotify({ getConfig: async () => ({ spotify: { clientId: 'c'.repeat(32) } }), fetcher });
  await spotify.chooseDevice('phone');
  await spotify.play({ provider: 'spotify', kind: 'track', id: '1', uri: 'spotify:track:1', title: 'Danse Macabre' });
  assert.equal(plays, 3, 'two "device not found" answers, then it plays');
  assert.equal(spotify.state().playing, false,'an accepted command is not playback confirmation');
  await new Promise(resolve=>setTimeout(resolve,900));
  assert.equal(spotify.state().playing, true);
  devices = [];
  await assert.rejects(spotify.play({ provider: 'spotify', kind: 'track', id: '1', uri: 'spotify:track:1' }), /device is unavailable/);
  await spotify.disconnect();
});

test('On an unsupported phone, Spotify keeps Toolbox open and requires an explicit device selection', async () => {
  const saved = { navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), window: globalThis.window, document: globalThis.document };
  const handlers = [];
  const doc = { visibilityState: 'hidden', addEventListener: (type, fn) => { if (type === 'visibilitychange') handlers.push(fn); } };
  const win = { location: { href: 'http://localhost/#music' } };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }, configurable: true });
  globalThis.window = win; globalThis.document = doc;
  try {
    const { createSpotify } = await import('../../js/lib/music/spotify.js');
    const { writeStored } = await import('../../js/lib/music/util.js');
    writeStored('spotify', { access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 3_600_000 });
    let devices = [];
    const played = [];
    const fetcher = async (url) => {
      const u = new URL(url);
      if (u.pathname === '/v1/me/player/devices') return Response.json({ devices });
      if (u.pathname === '/v1/me/player/play') { played.push(u.searchParams.get('device_id')); return new Response(null, { status: 204 }); }
      if (u.pathname === '/v1/me/player') return Response.json({ is_playing: true, item: null,device:{id:'my-phone',name:'Phone'} });
      return Response.json({});
    };
    const spotify = createSpotify({ getConfig: async () => ({ spotify: { clientId: 'c'.repeat(32) } }), fetcher });
    await spotify.prepare();
    await assert.rejects(spotify.play({ provider: 'spotify', kind: 'track', id: '1', uri: 'spotify:track:1', title: 'Song' }),error=>error.code==='browser_unavailable');
    assert.equal(win.location.href, 'http://localhost/#music');
    assert.equal(played.length, 0);
    devices = [{ id: 'my-phone', type: 'Smartphone', is_active: false }];
    doc.visibilityState = 'visible';
    handlers.forEach((fn) => fn());
    assert.deepEqual(played,[],'returning to Toolbox must not trigger playback elsewhere');
    await spotify.chooseDevice('my-phone');
    await spotify.play({ provider:'spotify',kind:'track',id:'1',uri:'spotify:track:1' });
    assert.deepEqual(played, ['my-phone']);
    assert.equal(spotify.state().playing,false);
    await new Promise(resolve=>setTimeout(resolve,900));
    assert.equal(spotify.state().playing, true);
    // Awake from now on: the next tap plays straight away.
    await spotify.play({ provider: 'spotify', kind: 'track', id: '2', uri: 'spotify:track:2' });
    assert.deepEqual(played, ['my-phone', 'my-phone']);
    await spotify.disconnect();
  } finally {
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); else delete globalThis.navigator;
    globalThis.window = saved.window; globalThis.document = saved.document;
    if (saved.window === undefined) delete globalThis.window;
    if (saved.document === undefined) delete globalThis.document;
  }
});
