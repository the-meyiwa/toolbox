/* YouTube Music. There is no YouTube Music API, so this is YouTube's own:
   search and the person's playlists and liked songs through /api/music
   (the server keeps their Google token), and the official embedded
   player, which YouTube requires to stay visible (at least 200×200)
   while it plays. YouTube Music albums are playlists (OLAK5uy_…). */

import { getCurrentUser } from '../supabase.js';
import { loadScript, MusicError, openPopup, awaitPopupMessage } from './util.js';

export function createYouTube({ getHost, fetcher = (...a) => fetch(...a) } = {}) {
  let player = null, ready = null, playerReady=false, cachedStatus = null;
  let state = { playing: false, item: null, position: 0, duration: 0 };
  let current = null, repeat='off', queueItems=[], playRevision=0;   // what was asked to play: a track, or the album/playlist
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(state); } catch { /* listener */ } });

  async function api(path, params = {}, { method = 'GET' } = {}) {
    const user = getCurrentUser();
    const url = `/api/music/youtube/${path}${Object.keys(params).length ? `?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''))}` : ''}`;
    const res = await fetcher(url, { method, headers: user?.token ? { Authorization: `Bearer ${user.token}` } : {} });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      if (data.code === 'reauth' || data.code === 'not_connected') cachedStatus = null;
      throw new MusicError(data.error || 'YouTube Music did not answer.', data.code || (res.status === 429 ? 'rate' : ''));
    }
    return data;
  }

  async function status({ fresh = false } = {}) {
    if (!getCurrentUser()) return { connected: false, searchOnly: true, signedOut: true };
    if (cachedStatus && !fresh) return cachedStatus;
    try {
      const s = await api('status');
      cachedStatus = { connected: s.connected, account: s.email, googleEmail: s.googleEmail, searchOnly: !s.connected, ready: s.ready };
    } catch (error) { cachedStatus = { connected: false, searchOnly: true, error: error.message }; }
    return cachedStatus;
  }

  /** One tap for people who signed in to Toolbox with Google: Google offers that account and skips screens it can. */
  async function connect() {
    if (!getCurrentUser()) throw new MusicError('Sign in to Toolbox to bring your YouTube Music playlists and likes.', 'signin');
    const popup = openPopup('toolbox-youtube');
    try {
      const { url } = await api('oauth/init', { origin: window.location.origin });
      if (!popup) throw new MusicError('Allow pop-ups for Toolbox to connect YouTube Music.', 'popup');
      popup.location.href = url;
      const reply = await awaitPopupMessage(popup, 'toolbox:music-oauth');
      if (!reply.ok) throw new MusicError(reply.code === 'scope' ? 'Tick the YouTube permission so Toolbox can read your music.' : 'YouTube Music was not connected.', 'cancelled');
      cachedStatus = null;
      return status({ fresh: true });
    } catch (error) { try { popup?.close(); } catch { /* gone */ } throw error; }
  }

  async function disconnect() {
    await api('disconnect', {}, { method: 'POST' });
    cachedStatus = null;
  }

  /* -------- the embedded player -------- */
  function ensurePlayer() {
    if (ready) return ready;
    ready = (async () => {
      await loadScript('https://www.youtube.com/iframe_api', { ready: (done) => {
        if (window.YT?.Player) { done(); return; }
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { try { prev?.(); } catch { /* other page code */ } done(); };
      } });
      const host = await getHost?.();
      if (!host) throw new MusicError('The player has nowhere to appear.');
      const mount = document.createElement('div');
      host.replaceChildren(mount);
      await new Promise((resolve, reject) => {
        const timeout=setTimeout(() => reject(new MusicError('The YouTube player did not start.')), 15000);
        player = new window.YT.Player(mount, {
          width: 200, height: 200,
          playerVars: { playsinline: 1, controls: 0, rel: 0, fs: 0, origin: window.location.origin },
          events: {
            onReady: () => { playerReady=true;clearTimeout(timeout); resolve(); },
            onAutoplayBlocked: () => { state={...state,playing:false,error:'Tap Play to start audio in this browser.'};emit(); },
            onStateChange: sync,
            onError: (e) => {
              // 101/150: the owner does not allow embedding. Skip to the next one in a list.
              if ([100, 101, 150].includes(e.data) && current?.kind !== 'track') player.nextVideo();
              else { state = { ...state, playing: false, error: 'This video cannot play outside YouTube.' }; emit(); }
            },
          },
        });
      });
    })().catch((error) => { ready = null;playerReady=false;throw error; });
    return ready;
  }

  function sync() {
    if (!player?.getPlayerState) return;
    if(player.getPlayerState()===0&&(repeat==='one'||repeat==='all'&&!player.getPlaylist?.()?.length)){player.seekTo(0,true);player.playVideo();return;}
    const data = player.getVideoData?.() || {};
    const id = data.video_id;
    const known = current?.kind === 'track' && current.id === id ? current : null;
    state = {
      playing: player.getPlayerState() === 1,
      item: id ? { provider: 'youtube', kind: 'track', id, uri: `youtube:video:${id}`, title: known?.title || data.title || '', artist: known?.artist || String(data.author || '').replace(/\s+-\s+Topic$/i, ''), artwork: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } : null,
      position: (player.getCurrentTime?.() || 0) * 1000, duration: (player.getDuration?.() || 0) * 1000,
      context: current,
    };
    emit();
  }

  async function play(item) {
    const revision=++playRevision;
    // A warm player receives the command in the original mobile tap gesture.
    if(!playerReady)await ensurePlayer();
    if(revision!==playRevision)return;
    queueItems=Array.isArray(item)?item:item.kind==='track'?[item]:[];
    if (Array.isArray(item)) {
      current = { kind: 'queue', title: 'Your music' };
      player.loadPlaylist(item.map(t => t.id).slice(0, 200), 0);
    } else if (item.kind === 'track') { current = item; player.loadVideoById(item.id); }
    else { current = item; player.loadPlaylist({ list: item.id, listType: 'playlist', index: 0 }); }
    state = { ...state, playing: true, item: Array.isArray(item) ? item[0] : item.kind === 'track' ? item : state.item, context: current };
    emit();
    // Queue metadata must never delay YouTube's native playlist playback.
    if(!Array.isArray(item)&&item.kind!=='track')void tracks(item).then(items=>{if(revision===playRevision){queueItems=items;emit();}}).catch(()=>{});
  }

  async function control(action, value) {
    if (!player) throw new MusicError('Nothing is playing on YouTube Music.');
    if (action === 'pause') player.pauseVideo();
    else if (action === 'resume') player.playVideo();
    else if (action === 'next') player.nextVideo();
    else if (action === 'previous') player.previousVideo();
    else if (action === 'volume') player.setVolume(Math.round(Math.max(0, Math.min(1, Number(value))) * 100));
    else if (action === 'seek') player.seekTo(Math.max(0, Number(value)), true);
    else if(action==='repeat'){if(!['off','all','one'].includes(value))throw new MusicError('Choose a supported repeat state.');repeat=value;player.setLoop?.(repeat==='all');sync();}
    setTimeout(sync, 300);
  }

  async function search(query, kind = 'any', limit = 8) {
    if (kind !== 'any') return (await api('search', { q: query, type: kind, limit })).items || [];
    const [tracks, albums] = await Promise.all([
      api('search', { q: query, type: 'track', limit }).then(d => d.items || []),
      api('search', { q: query, type: 'album', limit: 4 }).then(d => d.items || []).catch(() => []),
    ]);
    return [...tracks, ...albums];
  }

  async function library(kind = 'playlists', { all = false } = {}) {
    if (kind === 'albums' || kind === 'recent') return [];   // not exposed by YouTube
    const items = [], seenPages = new Set();
    let pageToken = '';
    do {
      seenPages.add(pageToken);
      const data = await api('library', { kind: kind === 'songs' ? 'liked' : 'playlists', pageToken });
      items.push(...(data.items || []).map(i => ({ ...i, library: true })));
      pageToken = all ? data.nextPageToken : null;
    } while (pageToken && !seenPages.has(pageToken));
    return items;
  }

  async function tracks(item) {
    if (item.kind === 'track') return [item];
    const items = [], seen = new Set(); let pageToken = '';
    do {
      seen.add(pageToken);
      const page = await api('playlist', { id: item.id, pageToken });
      items.push(...(page.items || [])); pageToken = page.nextPageToken || '';
    } while (pageToken && !seen.has(pageToken));
    return items;
  }

  async function setLibrary(item, saved) {
    const result = await api('library', { id: item.id, kind: item.kind, title: item.title }, { method: saved ? 'PUT' : 'DELETE' });
    return { ...item, ...result.item, library: saved };
  }

  /** "Play some music": their liked songs, shuffled lightly by YouTube itself. */
  async function suggestions() {
    const liked = await library('songs').catch(() => []);
    if (liked.length) return liked;
    const lists = await library('playlists').catch(() => []);
    return lists;
  }

  return {
    id: 'youtube', label: 'YouTube Music', libraryKinds: ['playlists', 'songs'],
    connect, disconnect, status, search, library, setLibrary, prepare: ensurePlayer,
    editablePlaylists: async () => (await library('playlists', { all: true })).filter(item => item.owned && item.kind === 'playlist'),
    addToPlaylist: async (item, playlist) => {
      if (item?.provider !== 'youtube' || item.kind !== 'track' || playlist?.provider !== 'youtube' || playlist.kind !== 'playlist') throw new MusicError('Choose a YouTube song and playlist.');
      await api('playlist/add', { id: playlist.id, videoId: item.id }, { method: 'POST' });
      return playlist;
    }, tracks, play, control, suggestions,
    state: () => ({...state,repeat}),queue:async()=>({items:[...queueItems],index:Math.max(0,queueItems.findIndex(i=>i.id===state.item?.id))}),onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => { ++playRevision; try { player?.pauseVideo(); } catch { /* not ready */ } },
    reset: () => { ++playRevision; cachedStatus = null; },
    refresh: sync,
  };
}
