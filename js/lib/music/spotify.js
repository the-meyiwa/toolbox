/* Spotify: Authorization Code with PKCE in the browser (no secret on the
   server), the Web API for search and the library, and playback through
   the Web Playback SDK. Phones cannot run the SDK, so there Toolbox
   plays on the person's Spotify app instead (Spotify Connect).
   Playback needs Spotify Premium; search and the library do not. */

import { loadScript, readStored, writeStored, MusicError, openPopup, awaitPopupMessage } from './util.js';

const API = 'https://api.spotify.com/v1';
const AUTH = 'https://accounts.spotify.com';
const SCOPES = [
  'streaming', 'user-read-email', 'user-read-private',
  'user-library-read', 'user-library-modify', 'playlist-modify-public', 'playlist-modify-private', 'playlist-read-private', 'playlist-read-collaborative',
  'user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'user-top-read', 'user-read-recently-played',
].join(' ');
const STORE = 'spotify';

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = (n = 64) => b64url(crypto.getRandomValues(new Uint8Array(n))).slice(0, n);
const redirectUri = () => `${window.location.origin}/music-callback.html`;
const big = (images = []) => [...images].sort((a, b) => (b.width || 0) - (a.width || 0)).find(i => (i.width || 300) <= 640)?.url || images[0]?.url || '';

export function mapSpotify(o, library = false) {
  if (!o?.id) return null;
  const type = o.type === 'track' ? 'track' : o.type === 'album' ? 'album' : o.type === 'playlist' ? 'playlist' : null;
  if (!type) return null;
  return {
    provider: 'spotify', kind: type, id: o.id, uri: o.uri, library,
    title: o.name || '', artist: (o.artists || []).map(a => a.name).join(', ') || o.owner?.display_name || '',
    album: o.album?.name || '', artwork: big(o.images || o.album?.images), duration: o.duration_ms || undefined,
    count: o.tracks?.total ?? o.items?.total ?? o.total_tracks ?? undefined, explicit: !!o.explicit,
  };
}

export function createSpotify({ getConfig, fetcher = (...a) => fetch(...a) } = {}) {
  let me = null, sdk = null, deviceId = null, sdkFailed = false, sdkError = '', transferred = false, starting = null;
  let state = { playing: false, item: null, position: 0, duration: 0 };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(state); } catch { /* listener */ } });
  let poll = 0;

  async function clientId() {
    const id = (await getConfig())?.spotify?.clientId;
    if (!id) throw new MusicError('Spotify is not set up on this Toolbox yet.', 'unconfigured');
    return id;
  }

  // Spotify rotates refresh tokens: two refreshes at once would sign the person out, so one is shared.
  let refreshing = null;
  async function tokens() {
    const t = readStored(STORE);
    if (!t?.access_token) return null;
    if (t.expires_at > Date.now() + 60_000) return t;
    if (!t.refresh_token) return null;
    refreshing ||= refresh(t).finally(() => { refreshing = null; });
    return refreshing;
  }
  async function refresh(t) {
    const res = await fetcher(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: await clientId() }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) { writeStored(STORE, null); me = null; return null; }
    const next = { ...t, access_token: data.access_token, refresh_token: data.refresh_token || t.refresh_token, expires_at: Date.now() + data.expires_in * 1000 };
    writeStored(STORE, next);
    return next;
  }

  async function api(path, { method = 'GET', body, query } = {}) {
    const t = await tokens();
    if (!t) throw new MusicError('Connect Spotify first.', 'not_connected');
    const url = new URL(path.startsWith('http') ? path : `${API}${path}`);
    if (url.origin !== new URL(API).origin) throw new MusicError('Spotify returned an unexpected address.');
    for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, v);
    const res = await fetcher(url.href, { method, headers: { Authorization: `Bearer ${t.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (res.status === 204 || res.status === 202) return null;
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    const msg = data?.error?.message || '';
    if (res.status === 401) { writeStored(STORE, null); me = null; throw new MusicError('Spotify signed you out. Connect it again.', 'reauth'); }
    if (res.status === 403 && /premium/i.test(msg)) throw new MusicError('Playing on Spotify needs Spotify Premium.', 'premium');
    if (res.status === 404 && /device/i.test(msg)) throw new MusicError('Open Spotify on one of your devices, then try again.', 'no_device');
    if (res.status === 429) throw new MusicError('Spotify is busy. Try again in a moment.', 'rate');
    throw new MusicError(msg || `Spotify did not answer (${res.status}).`);
  }

  async function connect() {
    const popup = openPopup('toolbox-spotify');   // first, while the click still counts
    try {
      const id = await clientId();
      const verifier = randomString(64);
      const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
      const stateToken = randomString(24);
      const url = `${AUTH}/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state: stateToken })}`;
      if (!popup) throw new MusicError('Allow pop-ups for Toolbox to connect Spotify.', 'popup');
      popup.location.href = url;
      const reply = await awaitPopupMessage(popup, 'toolbox:spotify-auth');
      if (reply.state !== stateToken) throw new MusicError('Spotify sign-in did not match. Try again.');
      if (reply.error || !reply.code) throw new MusicError(reply.error === 'access_denied' ? 'Spotify access was not allowed.' : 'Spotify sign-in did not finish.', 'cancelled');
      const res = await fetcher(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: reply.code, redirect_uri: redirectUri(), client_id: id, code_verifier: verifier }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new MusicError('Spotify did not finish signing you in.');
      writeStored(STORE, { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000, scope: data.scope });
      me = null;
      return status();
    } catch (error) { try { popup?.close(); } catch { /* gone */ } throw error; }
  }

  async function disconnect() {
    try { sdk?.disconnect(); } catch { /* not loaded */ }
    sdk = null; deviceId = null; me = null; transferred = false; sdkFailed = false; sdkError = '';
    writeStored(STORE, null);
    stopPolling();
    state = { playing: false, item: null, position: 0, duration: 0 }; emit();
  }

  async function status() {
    if (!readStored(STORE)) return { connected: false };
    try {
      me ||= await api('/me');
      return { connected: true, account: me.display_name || me.email || 'Spotify', premium: me.product === 'premium' };
    } catch (error) {
      return { connected: false, error: error.message };
    }
  }

  /* -------- playback -------- */
  const mobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));

  const FAILED_KEY = 'toolbox_spotify_player_failed';
  const failedBefore = () => { try { return sessionStorage.getItem(FAILED_KEY) || ''; } catch { return ''; } };
  async function browserDevice() {
    if (!sdkFailed && failedBefore()) { sdkFailed = true; sdkError = failedBefore(); }
    if (sdkFailed || mobile()) return null;
    if (deviceId) return deviceId;
    // One start at a time: a warm-up and a click must not make two players.
    starting ||= startPlayer().finally(() => { starting = null; });
    return starting;
  }
  async function startPlayer() {
    try {
      await loadScript('https://sdk.scdn.co/spotify-player.js', { ready: (done) => {
        if (window.Spotify?.Player) { done(); return; }
        window.onSpotifyWebPlaybackSDKReady = () => done();
      } });
      sdk = new window.Spotify.Player({ name: 'Toolbox', volume: 0.8, getOAuthToken: (cb) => { tokens().then(t => cb(t?.access_token || '')); } });
      const ready = new Promise((resolve, reject) => {
        sdk.addListener('ready', ({ device_id }) => resolve(device_id));
        for (const e of ['initialization_error', 'authentication_error', 'account_error']) sdk.addListener(e, ({ message }) => reject(new MusicError(message)));
        setTimeout(() => reject(new MusicError('The Spotify player did not start.')), 8000);
      });
      // A dropped connection gives the player a new device id; Spotify must be pointed at it again.
      sdk.addListener('not_ready', () => { transferred = false; });
      sdk.addListener('ready', ({ device_id }) => { if (deviceId && device_id !== deviceId) { deviceId = device_id; transferred = false; } });
      sdk.addListener('player_state_changed', (s) => {
        if (!s) return;
        const t = s.track_window?.current_track;
        const item = t ? mapSpotify({ ...t, type: 'track' }) : null;
        state = { playing: !s.paused, item, position: s.position, duration: s.duration, context: state.context };
        emit();
      });
      if (!(await sdk.connect())) throw new MusicError('The Spotify player could not connect.');
      deviceId = await ready;
      return deviceId;
    } catch (error) {
      // Fall back to the person's own Spotify app, and remember why for the message.
      try { sdk?.disconnect(); } catch { /* not started */ }
      sdk = null;
      sdkFailed = true;
      sdkError = error?.message || '';
      // This browser cannot run it (often missing DRM support): go straight to the Spotify app from now on.
      try { sessionStorage.setItem(FAILED_KEY, sdkError || 'unavailable'); } catch { /* private window */ }
      return null;
    }
  }

  /* Phones cannot run Spotify's in-browser player, so Toolbox plays on the Spotify app (Spotify
     Connect). The app is only reachable while it is awake: when it is not, a tap on a song opens
     it (still inside the tap, which the browser requires), and the song starts on the phone as
     soon as the person comes back to Toolbox. */
  let known = [];             // Spotify devices last seen, so a tap can decide without waiting
  let pending = null;         // { item, offset } waiting for the app to wake
  const usable = (list) => list.filter(d => !d.is_restricted);
  const pickDevice = (list) => { const ok = usable(list); return ok.find(d => d.is_active) || ok.find(d => d.type === 'Smartphone') || ok[0] || null; };
  async function refreshDevices() {
    if (!readStored(STORE)) return known = [];
    try { known = ((await api('/me/player/devices')) || {}).devices || []; } catch { /* keep what we had */ }
    return known;
  }
  const appUri = (item) => { const first = Array.isArray(item) ? item[0] : item; return /^spotify:/.test(first?.uri || '') ? first.uri : 'spotify:'; };
  function wakeApp(item, offset) {
    pending = { item, offset, at: Date.now() };
    try { window.location.href = appUri(item); } catch { /* no app */ }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || !mobile() || !readStored(STORE)) return;
      await refreshDevices();
      if (!pending) return;
      const job = pending;
      if (Date.now() - job.at > 10 * 60 * 1000) { pending = null; return; }
      // The app may take a moment to register with Spotify after it wakes.
      for (let i = 0; i < 6 && pending === job; i++) {
        if (!pickDevice(known)) { await new Promise(r => setTimeout(r, 1000)); await refreshDevices(); continue; }
        pending = null;
        try { await startPlayback(job.item, job.offset); } catch (error) { state = { ...state, playing: false, error: error.message }; emit(); }
        return;
      }
    });
  }

  /** Starts the in-browser player ahead of the first click, so that click can start sound. */
  async function prepare() {
    if (!readStored(STORE)) return;
    if (mobile()) { await refreshDevices(); return; }
    const st = await status();
    if (st.connected && st.premium !== false) await browserDevice();
  }

  async function targetDevice() {
    const own = await browserDevice();
    if (own) return own;
    const pick = pickDevice(await refreshDevices());
    if (!pick) {
      const why = sdkError ? `Spotify could not play in this browser (${sdkError}). ` : '';
      throw new MusicError(`${why}Open the Spotify app on your phone or computer, then try again. Toolbox will play there.`, 'no_device');
    }
    return pick.id;
  }

  async function refreshState() {
    const s = await api('/me/player').catch(() => null);
    if (!s) return;
    state = { playing: !!s.is_playing, item: mapSpotify(s.item), position: s.progress_ms || 0, duration: s.item?.duration_ms || 0, device: s.device?.name, context: state.context };
    emit();
  }
  function startPolling() { if (!poll && !sdk) poll = setInterval(refreshState, 5000); }
  function stopPolling() { clearInterval(poll); poll = 0; }

  async function play(item, { offset = 0 } = {}) {
    sdk?.activateElement?.();   // lets the browser start sound from this click
    // On a phone with no Spotify app awake: open it now, while the tap still counts.
    if (mobile() && !pickDevice(known)) {
      const first = Array.isArray(item) ? item[0] : item;
      state = { ...state, playing: false, item: first?.kind === 'track' ? first : state.item, context: first, device: 'Spotify app', error: '' };
      emit();
      wakeApp(item, offset);
      return;
    }
    // Show it as playing at once; Spotify confirms (or this is undone) a moment later.
    const before = state;
    const first = Array.isArray(item) ? item[0] : item;
    state = { ...state, playing: true, item: first?.kind === 'track' ? first : state.item, context: first, position: 0 };
    emit();
    try { await startPlayback(item, offset); } catch (error) { state = before; emit(); throw error; }
  }

  async function startPlayback(item, offset) {
    const device = await targetDevice();
    const body = Array.isArray(item) ? { uris: item.map(t => t.uri).slice(0, 50) }
      : item.kind === 'track' ? { uris: [item.uri] } : { context_uri: item.uri, ...(offset ? { offset: { position: offset } } : {}) };
    if (Array.isArray(item)) item = item[0];
    // Point Spotify at the browser player first; a brand-new player is not always known yet.
    if (device === deviceId && !transferred) {
      await api('/me/player', { method: 'PUT', body: { device_ids: [device], play: false } }).catch(() => {});
      transferred = true;
    }
    for (let attempt = 0; ; attempt++) {
      try { await api('/me/player/play', { method: 'PUT', query: { device_id: device }, body }); break; } catch (error) {
        if (error.code === 'no_device' && attempt < 3) { await new Promise(r => setTimeout(r, 700 * (attempt + 1))); continue; }
        // The app went to sleep since it was last seen: wake it and play when the person is back.
        if (error.code === 'no_device' && mobile()) { known = []; wakeApp(item, offset); return; }
        throw error;
      }
    }
    state = { ...state, playing: true, item: item.kind === 'track' ? item : state.item, context: item };
    emit();
    if (!sdk) { startPolling(); setTimeout(refreshState, 800); }
  }

  async function control(action, value) {
    // Pause and play answer at once; Spotify's own state follows.
    if (action === 'pause' || action === 'resume') { state = { ...state, playing: action === 'resume' }; emit(); }
    if (sdk && deviceId) {
      if (action === 'pause') return sdk.pause();
      if (action === 'resume') return sdk.resume();
      if (action === 'next') return sdk.nextTrack();
      if (action === 'previous') return sdk.previousTrack();
      if (action === 'volume') return sdk.setVolume(Math.max(0, Math.min(1, Number(value))));
      if (action === 'seek') return sdk.seek(Math.max(0, Number(value) * 1000));
    }
    const paths = { pause: ['PUT', '/me/player/pause'], resume: ['PUT', '/me/player/play'], next: ['POST', '/me/player/next'], previous: ['POST', '/me/player/previous'] };
    if (paths[action]) await api(paths[action][1], { method: paths[action][0] });
    else if (action === 'volume') await api('/me/player/volume', { method: 'PUT', query: { volume_percent: Math.round(Math.max(0, Math.min(1, Number(value))) * 100) } });
    else if (action === 'seek') await api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(Number(value) * 1000) } });
    setTimeout(refreshState, 500);
  }

  /* -------- catalogue and library -------- */
  async function search(query, kind = 'any', limit = 8) {
    const types = kind === 'any' ? 'track,album,playlist' : kind;
    const data = await api('/search', { query: { q: query, type: types, limit: Math.min(10, limit) } });
    const out = [];
    for (const key of ['tracks', 'albums', 'playlists']) for (const o of data?.[key]?.items || []) { const m = mapSpotify(o); if (m) out.push(m); }
    return out;
  }

  async function library(kind = 'playlists', { all = false } = {}) {
    const paths = { playlists: '/me/playlists', albums: '/me/albums', songs: '/me/tracks' };
    if (paths[kind]) {
      const items = [], seenPages = new Set();
      let url = paths[kind];
      while (url && !seenPages.has(url)) {
        seenPages.add(url);
        const data = await api(url, { query: { limit: 50 } });
        items.push(...(data?.items || []).map(item => mapSpotify(kind === 'albums' ? item.album : kind === 'songs' ? item.track : item, true)).filter(Boolean));
        url = all ? data?.next : null;
      }
      return items;
    }
    if (kind === 'recent') {
      const seen = new Set();
      return ((await api('/me/player/recently-played', { query: { limit: 30 } }))?.items || []).map(t => mapSpotify(t.track, true)).filter(t => t && !seen.has(t.id) && seen.add(t.id));
    }
    if (kind === 'top') return ((await api('/me/top/tracks', { query: { limit: 30, time_range: 'short_term' } }))?.items || []).map(t => mapSpotify(t, true)).filter(Boolean);
    return [];
  }

  async function tracks(item) {
    if (item.kind === 'album') return ((await api(`/albums/${encodeURIComponent(item.id)}/tracks`, { query: { limit: 50 } }))?.items || []).map(t => mapSpotify({ ...t, album: { name: item.title, images: [{ url: item.artwork }] } })).filter(Boolean);
    if (item.kind === 'playlist') {
      // Spotify renamed playlist tracks to items; either answers depending on the app's API version.
      const data = await api(`/playlists/${encodeURIComponent(item.id)}/items`, { query: { limit: 50 } }).catch(() => api(`/playlists/${encodeURIComponent(item.id)}/tracks`, { query: { limit: 50 } }));
      return (data?.items || []).map(t => mapSpotify(t.item || t.track)).filter(Boolean);
    }
    return [item];
  }

  async function setLibrary(item, saved) {
    if (!['track', 'album', 'playlist'].includes(item.kind) || !/^[a-zA-Z0-9]+$/.test(item.id)) throw new MusicError('That music item cannot be saved.');
    const t = await tokens();
    const required = item.kind === 'playlist' ? 'playlist-modify-public' : 'user-library-modify';
    if (!String(t?.scope || '').split(' ').includes(required)) throw new MusicError('Reconnect Spotify in Settings → Music to allow library changes.', 'scope');
    await api('/me/library', { method: saved ? 'PUT' : 'DELETE', query: { uris: `spotify:${item.kind}:${item.id}` } });
    return { ...item, library: saved };
  }

  /** "Play some music": what the person has been listening to lately. */
  async function suggestions() {
    for (const kind of ['top', 'recent', 'songs']) {
      const items = await library(kind).catch(() => []);
      if (items.length) return items;
    }
    return [];
  }

  return {
    id: 'spotify', label: 'Spotify', libraryKinds: ['playlists', 'albums', 'songs', 'recent'],
    connect, disconnect, status, search, library, setLibrary, tracks, play, control, suggestions, prepare,
    state: () => state, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => control('pause').catch(() => {}),
  };
}
