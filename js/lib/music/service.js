/* ============================================================
   TOOLBOX — Music

   One player for the Music tool, the mini player and the Assistant,
   over the two services the person signs in to (YouTube Music and
   Spotify) and 30-second previews before they do.

   Which service plays: the one chosen in Music (Preferences → Tools →
   Music), if it can play; otherwise any connected one; otherwise
   previews. Someone signed in to Toolbox with Google starts on
   YouTube Music without choosing.

   The Assistant may only look inside the person's library (playlists,
   saved albums, liked songs, history) after they allow it in
   Preferences: music.assistantLibrary.
   ============================================================ */

import { getCurrentUser, onAuthChange } from '../supabase.js';
import { getToolSettings, setToolSetting } from '../tool-settings.js';
import { createSpotify } from './spotify.js';
import { createYouTube } from './youtube.js';
import { createPreview } from './preview.js';
import { MusicError, matchScore, uniqueMusicItems } from './util.js';
import { installMediaSession, preparePlaybackSession } from './media-session.js';

export const SERVICES = ['youtube', 'spotify'];
export const SERVICE_LABEL = { youtube: 'YouTube Music', spotify: 'Spotify', preview: 'Previews' };

let configJob = null;
export function musicConfig({ fetcher = (...a) => fetch(...a) } = {}) {
  configJob ||= fetcher('/api/music/config').then(r => r.json()).catch(() => ({})).then(c => {
    if (!c || c.success === false) configJob = null;
    return c || {};
  });
  return configJob;
}

export function createMusicService({ providers, settings = () => getToolSettings('music'), setSetting = (k, v) => setToolSetting('music', k, v), config = musicConfig, user = getCurrentUser } = {}) {
  // YouTube's player lives in the mini player, which mounts a moment after the service.
  let setHost;
  const dockHost = new Promise(resolve => { setHost = resolve; });
  providers ||= {
    youtube: createYouTube({ getHost: () => dockHost.then(fn => fn()) }),
    spotify: createSpotify({ getConfig: config }),
    preview: createPreview(),
  };
  let currentId = null;
  const libraryCache = new Map();
  const favoriteCache = new Map();
  let libraryGeneration = 0;
  const clearLibraryCache = () => { libraryGeneration++; libraryCache.clear(); };
  const listeners = new Set();
  const snapshot = () => (currentId ? { provider: currentId, label: SERVICE_LABEL[currentId], ...providers[currentId].state() } : { provider: null, playing: false, item: null });
  const emit = () => {
    const now = snapshot();
    listeners.forEach(fn => { try { fn(now); } catch { /* listener */ } });
    globalThis.window?.dispatchEvent?.(new CustomEvent('toolbox:music', { detail: now }));
  };
  for (const [id, p] of Object.entries(providers)) p.onChange(() => { if (id === currentId) emit(); });

  async function statuses() {
    const out = {};
    await Promise.all(SERVICES.map(async id => { out[id] = await providers[id].status().catch(e => ({ connected: false, error: e.message })); }));
    return out;
  }

  /** Can this service play right now? YouTube can search and play before an account is connected. */
  async function usable(id, cfg) {
    const status = await providers[id].status().catch(() => ({ connected: false }));
    if (status.connected) return status;
    if (id === 'youtube' && cfg?.youtube?.search) return { ...status, searchOnly: true };
    return null;
  }

  /** The service to use, and why. */
  async function resolve({ preview = settings().previews !== false } = {}) {
    const cfg = await config();
    let chosen = settings().service;
    if (!SERVICES.includes(chosen)) {
      // Signed in to Toolbox with Google: YouTube Music is theirs already.
      const yt = user() ? await providers.youtube.status().catch(() => null) : null;
      if (yt?.connected || (yt?.googleEmail && cfg?.youtube?.search)) { chosen = 'youtube'; setSetting('service', 'youtube'); }
    }
    if (SERVICES.includes(chosen)) {
      const status = await usable(chosen, cfg);
      if (status) return { id: chosen, provider: providers[chosen], status };
    }
    for (const id of SERVICES) {
      if (id === chosen) continue;
      const status = await providers[id].status().catch(() => ({ connected: false }));
      if (status.connected) return { id, provider: providers[id], status, instead: SERVICES.includes(chosen) ? chosen : null };
    }
    if (preview) return { id: 'preview', provider: providers.preview, status: { connected: true, preview: true }, instead: SERVICES.includes(chosen) ? chosen : null };
    return null;
  }

  async function choose(id) {
    if (!SERVICES.includes(id)) throw new MusicError('Choose YouTube Music or Spotify.');
    setSetting('service', id);
  }

  async function connect(id) {
    clearLibraryCache();
    const status = await providers[id].connect();
    setSetting('service', id);
    return status;
  }

  async function disconnect(id) {
    clearLibraryCache();
    if (currentId === id) { providers[id].stop?.(); currentId = null; emit(); }
    await providers[id].disconnect();
    if (settings().service === id) setSetting('service', 'auto');
  }

  async function provider(id) {
    if (id) return { id, provider: providers[id] };
    const picked = await resolve();
    if (!picked) throw new MusicError('Choose a music service in Music first.', 'no_service');
    return picked;
  }

  async function search(query, { kind = 'any', limit = 8, service } = {}) {
    const { id, provider: p } = await provider(service);
    return { service: id, items: uniqueMusicItems(await p.search(query, kind, limit)) };
  }

  async function library(kind, { service } = {}) {
    const { id, provider: p, status } = await provider(service);
    if (!status?.connected && !service) throw new MusicError(`Connect ${SERVICE_LABEL[id]} to see your library.`, 'not_connected');
    return { service: id, items: await p.library(kind) };
  }

  /** Direct Toolbox search over every connected library; separate from Assistant consent. */
  async function searchLibraries(query, { limit = 8, service } = {}) {
    const norm = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = norm(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const account = user()?.id || 'guest', generation = libraryGeneration;
    const status = await statuses();
    if (generation !== libraryGeneration || (user()?.id || 'guest') !== account) return [];
    const jobs = [];
    for (const id of SERVICES) if ((!service || service === id) && status[id]?.connected) {
      for (const kind of providers[id].libraryKinds || []) {
        const key = `${account}:${id}:${status[id].account || ''}:${kind}`;
        let entry = libraryCache.get(key);
        if (!entry || entry.expires < Date.now()) {
          entry = { expires: Infinity, job: null };
          const pending = entry;
          entry.job = Promise.resolve().then(() => providers[id].library(kind, { all: true })).then(items => {
            pending.expires = Date.now() + 60_000;
            return items;
          }).catch(error => { if (libraryCache.get(key) === pending) libraryCache.delete(key); throw error; });
          libraryCache.set(key, entry);
        }
        jobs.push(entry.job.then(items => items.map(item => ({ ...item, library: true, section: kind }))));
      }
    }
    const batches = await Promise.allSettled(jobs);
    if (generation !== libraryGeneration || (user()?.id || 'guest') !== account) return [];
    return uniqueMusicItems(batches.flatMap(batch => batch.status === 'fulfilled' ? batch.value : [])
      .filter(item => words.every(word => norm(`${item.title} ${item.artist || ''} ${item.album || ''}`).includes(word)))
      .sort((a, b) => Number(norm(b.title) === norm(query).trim()) - Number(norm(a.title) === norm(query).trim()) || matchScore(b, query) - matchScore(a, query))
      ).slice(0, limit);
  }

  async function play(item, options = {}) {
    const first = Array.isArray(item) ? item[0] : item;
    if (!first) throw new MusicError('Nothing to play.');
    const id = first.provider;
    if (!providers[id]) throw new MusicError('That music service is not available.');
    if (id !== 'youtube') preparePlaybackSession();
    // One thing plays at a time, across services and the Assistant's preview cards.
    for (const [other, p] of Object.entries(providers)) if (other !== id) p.stop?.();
    globalThis.window?.dispatchEvent?.(new CustomEvent('toolbox:music-start'));
    currentId = id;
    await providers[id].play(item, options);
    emit();
    return snapshot();
  }

  async function setLibrary(item, saved) {
    const p = providers[item?.provider];
    if (!p?.setLibrary) throw new MusicError('This service does not support library changes.');
    const account = user()?.id || 'guest';
    let result;
    try { result = await p.setLibrary(item, saved); }
    finally { if ((user()?.id || 'guest') === account) clearLibraryCache(); }
    if ((user()?.id || 'guest') !== account) return result;
    favoriteCache.set(`${account}:${item.provider}:${item.kind}:${item.id}`,{value:!!saved,at:Date.now()});
    globalThis.window?.dispatchEvent?.(new CustomEvent('toolbox:music-library', { detail: { item: result, saved } }));
    return result;
  }
  async function isSaved(item) {
    const p=providers[item?.provider];if(!p?.setLibrary)return false;
    const account=user()?.id||'guest',generation=libraryGeneration,key=`${account}:${item.provider}:${item.kind}:${item.id}`;
    const cached=favoriteCache.get(key);if(cached&&Date.now()-cached.at<60000)return cached.value;
    const status=await p.status();if(!status.connected)return false;
    let value;
    if(p.isSaved)value=await p.isSaved(item);
    else {
      const libraryKey=`${account}:${item.provider}:${status.account || ''}:songs`;
      let entry=libraryCache.get(libraryKey);
      if(!entry || entry.expires<Date.now()){entry={expires:Infinity,job:null};const pending=entry;entry.job=Promise.resolve().then(()=>p.library('songs',{all:true})).then(items=>{pending.expires=Date.now()+60000;return items;}).catch(error=>{if(libraryCache.get(libraryKey)===pending)libraryCache.delete(libraryKey);throw error;});libraryCache.set(libraryKey,entry);}
      value=(await entry.job).some(track=>track.id===item.id);
    }
    if((user()?.id||'guest')!==account)return false;
    if(generation!==libraryGeneration)return favoriteCache.get(key)?.value || false;
    favoriteCache.set(key,{value,at:Date.now()});while(favoriteCache.size>100)favoriteCache.delete(favoriteCache.keys().next().value);return value;
  }
  const playlistOwners = new WeakMap();
  async function editablePlaylists(item) {
    const p = providers[item?.provider], account = user()?.id || 'guest', generation = libraryGeneration;
    if (item?.kind !== 'track' || !p?.editablePlaylists || !p.addToPlaylist) throw new MusicError('This service does not support adding songs to playlists.');
    const playlists = await p.editablePlaylists();
    if ((user()?.id || 'guest') !== account || generation !== libraryGeneration) throw new MusicError('Your music account changed. Open the playlist picker again.', 'account_changed');
    for (const playlist of playlists) playlistOwners.set(playlist, { account, generation, provider: item.provider });
    return playlists;
  }
  async function addToPlaylist(item, playlist) {
    const owner = playlistOwners.get(playlist), account = user()?.id || 'guest';
    if (!owner || owner.account !== account || owner.generation !== libraryGeneration || owner.provider !== item?.provider) throw new MusicError('Your music account changed. Open the playlist picker again.', 'account_changed');
    const result = await providers[item.provider].addToPlaylist(item, playlist);
    if ((user()?.id || 'guest') !== account) throw new MusicError('Your account changed while adding the song.', 'account_changed');
    clearLibraryCache();
    return result;
  }
  const playbackDevices=()=>providers[currentId]?.devices?.()||Promise.resolve([]);
  const setPlaybackDevice=id=>providers[currentId]?.chooseDevice?.(id);

  async function control(action, value) {
    if (!currentId) throw new MusicError('Nothing is playing.', 'idle');
    await providers[currentId].control(action, value);
    emit();
    return snapshot();
  }

  /**
   * Finds and plays what someone asked for: "Danse Macabre by Saint-Saëns",
   * an album, one of their playlists, or anything when the query is empty.
   * source: 'catalog' | 'library' | 'auto' (library first when allowed).
   */
  async function request({ query = '', kind = 'any', source = 'auto', service } = {}) {
    const picked = service ? { id: service, provider: providers[service], status: await providers[service].status() } : await resolve();
    if (!picked) throw new MusicError('Choose a music service in Music first.', 'no_service');
    const { id, provider: p, status } = picked;
    const canLibrary = settings().assistantLibrary === true && status.connected && !status.preview && p.libraryKinds.length > 0;
    const libraryKinds = kind === 'playlist' ? ['playlists'] : kind === 'album' ? ['albums'] : kind === 'track' ? ['songs'] : ['playlists', 'albums', 'songs'];
    query = String(query || '').trim();

    if (!query) {
      if (!canLibrary) {
        if (source === 'library') throw new MusicError('Allow the Assistant to use your music library in Preferences → Tools → Music.', 'library_consent');
        throw new MusicError('Say what to play, or allow the Assistant to use your library to pick from it.', 'need_query');
      }
      const picks = await p.suggestions();
      if (!picks.length) throw new MusicError(`Nothing in your ${SERVICE_LABEL[id]} library to play yet.`, 'empty');
      const lists = picks.filter(i => i.kind !== 'track');
      const chosen = lists.length && !picks.some(i => i.kind === 'track') ? lists[Math.floor(Math.random() * lists.length)] : shuffle(picks.filter(i => i.kind === 'track')).slice(0, 50);
      const now = await play(chosen);
      return { service: id, item: Array.isArray(chosen) ? chosen[0] : chosen, queued: Array.isArray(chosen) ? chosen.length : undefined, from: 'library', now };
    }

    if (source === 'library' && !canLibrary) throw new MusicError(status.connected ? 'Allow the Assistant to use your music library in Preferences → Tools → Music.' : `Connect ${SERVICE_LABEL[id]} in Music to play from your library.`, status.connected ? 'library_consent' : 'not_connected');

    if (canLibrary && source !== 'catalog') {
      const own = (await Promise.all(libraryKinds.filter(k => p.libraryKinds.includes(k)).map(k => p.library(k).catch(() => [])))).flat();
      const best = own.map(i => ({ i, s: matchScore(i, query) })).filter(x => x.s >= 0.75).sort((a, b) => b.s - a.s || (a.i.kind === 'track') - (b.i.kind === 'track'))[0];
      if (best) return { service: id, item: best.i, from: 'library', now: await play(best.i) };
      if (source === 'library') throw new MusicError(`"${query}" is not in your ${SERVICE_LABEL[id]} library.`, 'not_found');
    }

    const found = await p.search(query, kind, 8);
    const wanted = kind === 'any' ? found : found.filter(i => i.kind === kind);
    // Best word match, keeping the service's own order between equals.
    const best = wanted.map((i, n) => ({ i, n, s: matchScore(i, query) })).sort((a, b) => b.s - a.s || a.n - b.n)[0]?.i;
    if (!best) throw new MusicError(`Nothing on ${SERVICE_LABEL[id]} matched "${query}".`, 'not_found');
    return { service: id, item: best, from: 'catalog', alternatives: wanted.filter(i => i !== best).slice(0, 4), now: await play(best), instead: picked.instead || null };
  }

  return {
    providers, statuses, resolve, choose, connect, disconnect, search, library, searchLibraries, setLibrary, isSaved, editablePlaylists, addToPlaylist, playbackDevices, setPlaybackDevice, play, control, request,
    tracks: (item) => providers[item.provider].tracks(item),
    now: snapshot,
    async queue(){const id=currentId;if(!id)return {items:[],index:0};if(!providers[id].queue)throw new MusicError('The current service does not expose its queue.');const result=await providers[id].queue();if(id!==currentId)throw new MusicError('Playback changed while the queue was loading.');return result;},
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    setDockHost(fn) { setHost(fn); },
    reset() { clearLibraryCache(); favoriteCache.clear(); currentId = null; for (const [id,p] of Object.entries(providers)) { if(id!=='spotify'||!p.reset)p.stop?.();p.reset?.(); } emit(); },
  };
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

let shared = null;
/** The one Music service of this page. */
export function music() {
  if (shared) return shared;
  shared = createMusicService();
  installMediaSession(shared, { onError: error => import('../../utils.js').then(m => m.showToast(error?.message || 'The music control could not be completed.', 'error')).catch(() => {}) });
  let lastUser = getCurrentUser()?.id || null;
  onAuthChange(() => {
    const id = getCurrentUser()?.id || null;
    if (id === lastUser) return;
    // Another person's music must not keep playing.
    shared.reset();
    lastUser = id;
  });
  import('./dock.js').then(m => m.mountMusicDock(shared)).catch(() => {});
  return shared;
}
