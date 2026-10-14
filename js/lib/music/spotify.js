/* Spotify: Authorization Code with PKCE in the browser (no secret on the
   server), the Web API for search and the library, and playback through
   the Web Playback SDK. Mobile and desktop browsers try the SDK.
   Spotify Connect remains an explicitly selected playback target.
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
    ...(type === 'playlist' ? { ownerId: o.owner?.id, collaborative: !!o.collaborative } : {}),
  };
}

export function createSpotify({ getConfig, fetcher = (...a) => fetch(...a) } = {}) {
  let me = null, sdk = null, deviceId = null, sdkFailed = false, sdkError = '', transferred = false, starting = null;
  let selectedDevice=null, generation=0, playRevision=0, playbackJob=Promise.resolve();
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
    if(!refreshing){const attempt=refresh(t).finally(()=>{if(refreshing===attempt)refreshing=null;});refreshing=attempt;}
    return refreshing;
  }
  async function refresh(t) {
    const ownerGeneration=generation;
    const res = await fetcher(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: await clientId() }) });
    const data = await res.json().catch(() => ({}));
    if(ownerGeneration!==generation)return null;
    if (!res.ok || !data.access_token) { writeStored(STORE, null); me = null; return null; }
    const next = { ...t, access_token: data.access_token, refresh_token: data.refresh_token || t.refresh_token, expires_at: Date.now() + data.expires_in * 1000 };
    writeStored(STORE, next);
    return next;
  }

  async function api(path, { method = 'GET', body, query } = {}) {
    const ownerGeneration=generation;
    const t = await tokens();
    if(ownerGeneration!==generation)throw new MusicError('Your account changed. Try again.','account_changed');
    if (!t) throw new MusicError('Connect Spotify first.', 'not_connected');
    const url = new URL(path.startsWith('http') ? path : `${API}${path}`);
    if (url.origin !== new URL(API).origin) throw new MusicError('Spotify returned an unexpected address.');
    for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, v);
    const res = await fetcher(url.href, { method, headers: { Authorization: `Bearer ${t.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if(ownerGeneration!==generation)throw new MusicError('Your account changed. Try again.','account_changed');
    if (res.status === 204 || res.status === 202) return null;
    const data = await res.json().catch(() => null);
    if(ownerGeneration!==generation)throw new MusicError('Your account changed. Try again.','account_changed');
    if (res.ok) return data;
    const msg = data?.error?.message || '';
    if (res.status === 401) { writeStored(STORE, null); me = null; throw new MusicError('Spotify signed you out. Connect it again.', 'reauth'); }
    if (res.status === 403 && /premium/i.test(msg)) throw new MusicError('Playing on Spotify needs Spotify Premium.', 'premium');
    if (res.status === 404 && /device/i.test(msg)) throw new MusicError('Open Spotify on one of your devices, then try again.', 'no_device');
    if (res.status === 429) throw new MusicError('Spotify is busy. Try again in a moment.', 'rate');
    throw new MusicError(msg || `Spotify did not answer (${res.status}).`);
  }

  async function connect() {
    const ownerGeneration=generation;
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
      if(ownerGeneration!==generation)throw new MusicError('Your account changed. Connect Spotify again.','account_changed');
      if (reply.state !== stateToken) throw new MusicError('Spotify sign-in did not match. Try again.');
      if (reply.error || !reply.code) throw new MusicError(reply.error === 'access_denied' ? 'Spotify access was not allowed.' : 'Spotify sign-in did not finish.', 'cancelled');
      const res = await fetcher(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: reply.code, redirect_uri: redirectUri(), client_id: id, code_verifier: verifier }) });
      const data = await res.json().catch(() => ({}));
      if(ownerGeneration!==generation)throw new MusicError('Your account changed. Connect Spotify again.','account_changed');
      if (!res.ok || !data.access_token) throw new MusicError('Spotify did not finish signing you in.');
      writeStored(STORE, { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + data.expires_in * 1000, scope: data.scope });
      me = null;
      return status();
    } catch (error) { try { popup?.close(); } catch { /* gone */ } throw error; }
  }

  function reset(){generation++;playRevision++;playbackJob=Promise.resolve();try{sdk?.disconnect();}catch{}sdk=null;deviceId=null;me=null;starting=null;refreshing=null;transferred=false;sdkFailed=false;sdkError='';selectedDevice=null;stopPolling();state={playing:false,item:null,position:0,duration:0};emit();}
  async function disconnect() {
    reset();
    try { sdk?.disconnect(); } catch { /* not loaded */ }
    sdk = null; deviceId = null; me = null; transferred = false; sdkFailed = false; sdkError = '';
    selectedDevice=null;try{sessionStorage.removeItem(FAILED_KEY);}catch{}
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
  const FAILED_KEY = 'toolbox_spotify_player_failed';
  const failedBefore = () => { try { return sessionStorage.getItem(FAILED_KEY) || ''; } catch { return ''; } };
  async function browserDevice() {
    if (!sdkFailed && failedBefore()) { sdkFailed = true; sdkError = failedBefore(); }
    if (sdkFailed) return null;
    if (deviceId) return deviceId;
    // One start at a time: a warm-up and a click must not make two players.
    if(!starting){const attempt=startPlayer().finally(()=>{if(starting===attempt)starting=null;});starting=attempt;}
    return starting;
  }
  async function startPlayer() {
    let readyTimer, player;const initialGeneration=generation;
    try {
      await loadScript('https://sdk.scdn.co/spotify-player.js', { ready: (done) => {
        if (window.Spotify?.Player) { done(); return; }
        window.onSpotifyWebPlaybackSDKReady = () => done();
      } });
      if(initialGeneration!==generation)return null;
      sdk?.disconnect();
      // Toolbox owns system metadata and converts milliseconds to seconds once.
      // A second SDK media session can overwrite its duration/seek state on iOS.
      player = new window.Spotify.Player({ name: 'Toolbox', volume: 0.8, enableMediaSession:false, getOAuthToken: (cb) => { if(initialGeneration!==generation){cb('');return;}tokens().then(t => cb(initialGeneration===generation?t?.access_token || '':'')).catch(()=>cb('')); } });
      sdk=player;
      const current=()=>initialGeneration===generation && sdk===player;
      const ready = new Promise((resolve, reject) => {
        player.addListener('ready', ({ device_id }) => resolve(device_id));
        for (const e of ['initialization_error', 'authentication_error', 'account_error']) player.addListener(e, ({ message }) => reject(new MusicError(message,e)));
        readyTimer=setTimeout(() => reject(new MusicError('The Spotify player did not start.','timeout')), 12000);
        player.addListener('ready',()=>clearTimeout(readyTimer));
      });
      // A dropped connection gives the player a new device id; Spotify must be pointed at it again.
      player.addListener('not_ready', () => {if(!current())return;deviceId=null;transferred=false;if(!selectedDevice){state={...state,playing:false,error:'Reconnecting to Spotify…'};emit();} });
      player.addListener('ready', ({ device_id }) => {if(!current())return;if(deviceId!==device_id)transferred=false;deviceId=device_id;if(!selectedDevice){state={...state,error:'',device:'This browser'};emit();} });
      player.addListener('autoplay_failed',()=>{if(current()&&!selectedDevice){state={...state,playing:false,error:'Tap Play to start audio in this browser.'};emit();}});
      player.addListener('player_state_changed', (s) => {
        if (!current() || !s || selectedDevice) return;
        const t = s.track_window?.current_track;
        const item = t ? mapSpotify({ ...t, type: 'track' }) : null;
        state = { playing: !s.paused, item, position: s.position, duration: s.duration, context: state.context, repeat:({0:'off',1:'all',2:'one'})[s.repeat_mode]||state.repeat||'off' };
        emit();
      });
      // Observe early errors even when connect() has not resolved yet.
      ready.catch(()=>{});
      if (!(await player.connect())) throw new MusicError('The Spotify player could not connect.');
      const readyId = await ready;
      if(!current()){player.disconnect();return null;}
      deviceId = readyId;
      return deviceId;
    } catch (error) {
      // Fall back to the person's own Spotify app, and remember why for the message.
      try { player?.disconnect(); } catch { /* not started */ }
      if(initialGeneration!==generation || (player && sdk!==player))return null;
      sdk = null;
      sdkFailed = error.code==='initialization_error';
      sdkError = error?.message || '';
      // This browser cannot run it (often missing DRM support): go straight to the Spotify app from now on.
      try { if(sdkFailed)sessionStorage.setItem(FAILED_KEY, sdkError || 'unavailable'); } catch { /* private window */ }
      return null;
    } finally {clearTimeout(readyTimer);}
  }

  let known=[];
  const usable=list=>list.filter(device=>!device.is_restricted);
  async function refreshDevices(){if(!readStored(STORE))return known=[];known=((await api('/me/player/devices'))||{}).devices||[];return known;}

  /** Starts the in-browser player ahead of the first click, so that click can start sound. */
  async function prepare() {
    if (!readStored(STORE)) return;
    const st = await status();
    if (st.connected && st.premium !== false) await browserDevice();
  }

  async function targetDevice() {
    if(selectedDevice){const device=usable(await refreshDevices()).find(d=>d.id===selectedDevice);if(!device)throw new MusicError('That Spotify device is unavailable. Choose another device.','no_device');return selectedDevice;}
    const own = await browserDevice();
    if (own) return own;
    throw new MusicError(`${sdkError || 'Spotify could not start in this browser.'} Choose a Spotify device from playback actions, or try this browser again.`, 'browser_unavailable');
  }

  async function refreshState() {
    const ownerGeneration=generation,target=selectedDevice;
    const s = await api('/me/player').catch(() => null);
    if (!s || generation!==ownerGeneration || selectedDevice!==target || (target && s.device?.id!==target)) return;
    state = { playing: !!s.is_playing, item: mapSpotify(s.item), position: s.progress_ms || 0, duration: s.item?.duration_ms || 0, device: s.device?.name, context: state.context, repeat:({off:'off',context:'all',track:'one'})[s.repeat_state]||state.repeat||'off' };
    emit();
  }
  function startPolling() { if (!poll && (!sdk || selectedDevice)) poll = setInterval(refreshState, 5000); }
  function stopPolling() { clearInterval(poll); poll = 0; }
  function scheduleRefresh(delay){const current=generation;setTimeout(()=>{if(current===generation && selectedDevice)void refreshState();},delay);}

  async function play(item, { offset = 0 } = {}) {
    sdk?.activateElement?.();   // lets the browser start sound from this click
    const revision=++playRevision;
    // Keep playback paused until the SDK or selected device confirms it.
    const ownerGeneration=generation;
    const before = state;
    const first = Array.isArray(item) ? item[0] : item;
    state = { ...state, playing: false, error:'',device:selectedDevice?'Spotify device':'This browser',item: first?.kind === 'track' ? first : state.item, context: first, position: 0, duration: first?.kind === 'track' ? first.duration || 0 : 0 };
    emit();
    // Serialize writes; an older response must never replace the latest tap.
    const job=playbackJob.catch(()=>{}).then(()=>{
      if(revision!==playRevision||ownerGeneration!==generation)return;
      return startPlayback(item,offset,revision);
    });
    playbackJob=job;
    try { await job; } catch (error) { if(ownerGeneration===generation&&revision===playRevision){state = {...before,error:error.message};emit();throw error;} }
  }

  async function startPlayback(item, offset, revision) {
    const device = await targetDevice();
    if(revision!==playRevision)return;
    const body = Array.isArray(item) ? { uris: item.map(t => t.uri).slice(0, 50) }
      : item.kind === 'track' ? { uris: [item.uri] } : { context_uri: item.uri, ...(offset ? { offset: { position: offset } } : {}) };
    if (Array.isArray(item)) item = item[0];
    // Point Spotify at the browser player first; a brand-new player is not always known yet.
    if (device === deviceId && !transferred) {
      await api('/me/player', { method: 'PUT', body: { device_ids: [device], play: false } });
      transferred = true;
    }
    for (let attempt = 0; ; attempt++) {
      if(revision!==playRevision)return;
      try { await api('/me/player/play', { method: 'PUT', query: { device_id: device }, body }); break; } catch (error) {
        if (error.code === 'no_device' && attempt < 3) { await new Promise(r => setTimeout(r, 700 * (attempt + 1))); continue; }
        // The app went to sleep since it was last seen: wake it and play when the person is back.
        throw error;
      }
    }
    if(revision!==playRevision)return;
    state = { ...state, item: item.kind === 'track' ? item : state.item, context: item };
    emit();
    if (selectedDevice) { startPolling(); scheduleRefresh(800); }
  }

  async function control(action, value) {
    if(action==='repeat'){if(!['off','all','one'].includes(value))throw new MusicError('Choose a supported repeat state.');await api('/me/player/repeat',{method:'PUT',query:{device_id:await targetDevice(),state:{off:'off',all:'context',one:'track'}[value]}});state={...state,repeat:value};emit();return;}
    // Keep activation in the user's gesture, before any asynchronous work.
    if(action==='resume'&&!selectedDevice)sdk?.activateElement?.();
    if (sdk && deviceId && !selectedDevice) {
      if (action === 'pause') return sdk.pause();
      if (action === 'resume') return sdk.resume();
      if (action === 'next') return sdk.nextTrack();
      if (action === 'previous') return sdk.previousTrack();
      if (action === 'volume') return sdk.setVolume(Math.max(0, Math.min(1, Number(value))));
      if (action === 'seek') return sdk.seek(Math.max(0, Number(value) * 1000));
    }
    const target=await targetDevice();
    const paths = { pause: ['PUT', '/me/player/pause'], resume: ['PUT', '/me/player/play'], next: ['POST', '/me/player/next'], previous: ['POST', '/me/player/previous'] };
    if (paths[action]) await api(paths[action][1], { method: paths[action][0],query:{device_id:target} });
    else if (action === 'volume') await api('/me/player/volume', { method: 'PUT', query: { device_id:target,volume_percent: Math.round(Math.max(0, Math.min(1, Number(value))) * 100) } });
    else if (action === 'seek') await api('/me/player/seek', { method: 'PUT', query: { device_id:target,position_ms: Math.round(Number(value) * 1000) } });
    if(selectedDevice)scheduleRefresh(500);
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
    const ownerGeneration=generation;
    if (!['track', 'album', 'playlist'].includes(item.kind) || !/^[a-zA-Z0-9]+$/.test(item.id)) throw new MusicError('That music item cannot be saved.');
    const t = await tokens();
    if(generation!==ownerGeneration)throw new MusicError('Your account changed. Try again.','account_changed');
    const required = item.kind === 'playlist' ? 'playlist-modify-public' : 'user-library-modify';
    if (!String(t?.scope || '').split(' ').includes(required)) throw new MusicError('Reconnect Spotify in Settings → Music to allow library changes.', 'scope');
    await api('/me/library', { method: saved ? 'PUT' : 'DELETE', query: { uris: `spotify:${item.kind}:${item.id}` } });
    return { ...item, library: saved };
  }

  async function editablePlaylists() {
    const ownerGeneration = generation;
    if (!(await status()).connected) throw new MusicError('Connect Spotify to add songs to playlists.', 'not_connected');
    if(generation!==ownerGeneration)throw new MusicError('Your account changed. Try again.','account_changed');
    const owner = me.id;
    const playlists = await library('playlists', { all: true });
    if (generation !== ownerGeneration) throw new MusicError('Your account changed. Try again.', 'account_changed');
    return playlists.filter(playlist => playlist.ownerId === owner || playlist.collaborative);
  }

  async function addToPlaylist(item, playlist) {
    const ownerGeneration=generation;
    if (item?.provider !== 'spotify' || item.kind !== 'track' || !/^[a-zA-Z0-9]+$/.test(item.id || '') || playlist?.provider !== 'spotify' || playlist.kind !== 'playlist' || !/^[a-zA-Z0-9]+$/.test(playlist.id || '')) throw new MusicError('Choose a Spotify song and playlist.');
    const scopes = String((await tokens())?.scope || '').split(' ');
    if(generation!==ownerGeneration)throw new MusicError('Your account changed. Try again.','account_changed');
    if (!scopes.includes('playlist-modify-public') || !scopes.includes('playlist-modify-private')) throw new MusicError('Reconnect Spotify in Settings → Music to allow playlist changes.', 'scope');
    await api(`/playlists/${encodeURIComponent(playlist.id)}/items`, { method: 'POST', body: { uris: [`spotify:track:${item.id}`] } });
    return playlist;
  }

  async function isSaved(item){const result=await api('/me/library/contains',{query:{uris:`spotify:${item.kind}:${item.id}`}});return Array.isArray(result)?result[0]===true:result?.[`spotify:${item.kind}:${item.id}`]===true;}
  async function chooseDevice(id){sdk?.activateElement?.();if(id){if(!usable(await refreshDevices()).some(d=>d.id===id))throw new MusicError('That Spotify device is not available.');selectedDevice=id;}else{selectedDevice=null;sdkFailed=false;sdkError='';try{sessionStorage.removeItem(FAILED_KEY);}catch{}await prepare();}state={...state,playing:false,device:id?'Spotify device':'This browser'};emit();}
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
    connect, disconnect, status, search, library, setLibrary, isSaved, editablePlaylists, addToPlaylist, tracks, play, control, suggestions, prepare, devices:refreshDevices,chooseDevice,reset,
    queue:async()=>{const q=await api('/me/player/queue');return {items:[q?.currently_playing,...(q?.queue||[])].map(i=>mapSpotify(i)).filter(Boolean),index:0};},
    state: () => state, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => { ++playRevision; return state.playing ? control('pause').catch(() => {}) : Promise.resolve(); },
  };
}
