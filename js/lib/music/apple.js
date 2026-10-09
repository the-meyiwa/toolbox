/* Apple Music through MusicKit JS. The server signs the developer token;
   the person signs in with their Apple ID in Apple's own window and
   MusicKit keeps their Music User Token. Full songs play with an Apple
   Music subscription; without one MusicKit plays 30-second previews. */

import { loadScript, MusicError, readStored, writeStored } from './util.js';

const SDK = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';

const art = (a, size = 300) => (a?.url ? a.url.replace('{w}', size).replace('{h}', size).replace('{f}', 'jpg') : '');

export function mapApple(o) {
  if (!o?.id) return null;
  const t = o.type || '';
  const kind = /songs/.test(t) ? 'track' : /albums/.test(t) ? 'album' : /playlists/.test(t) ? 'playlist' : null;
  if (!kind) return null;
  const a = o.attributes || {};
  return {
    provider: 'apple', kind, id: o.id, uri: `apple:${t}:${o.id}`, library: t.startsWith('library-'),
    title: a.name || '', artist: a.artistName || a.curatorName || '', album: a.albumName || '',
    artwork: art(a.artwork), duration: a.durationInMillis || undefined, count: a.trackCount || undefined,
  };
}

export function createApple({ fetcher = (...a) => fetch(...a) } = {}) {
  let music = null;
  let state = { playing: false, item: null, position: 0, duration: 0 };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(state); } catch { /* listener */ } });

  async function instance() {
    if (music) return music;
    const res = await fetcher('/api/music/apple/token');
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) throw new MusicError(data.error || 'Apple Music is not set up on this Toolbox yet.', 'unconfigured');
    await loadScript(SDK, { ready: (done) => {
      if (window.MusicKit) done();
      else document.addEventListener('musickitloaded', () => done(), { once: true });
    } });
    await window.MusicKit.configure({ developerToken: data.token, app: { name: 'Toolbox', build: '1.0' } });
    music = window.MusicKit.getInstance();
    const sync = () => {
      const now = music.nowPlayingItem;
      state = {
        playing: music.playbackState === window.MusicKit.PlaybackStates.playing,
        item: now ? { provider: 'apple', kind: 'track', id: now.id, uri: `apple:songs:${now.id}`, title: now.title || now.attributes?.name || '', artist: now.artistName || now.attributes?.artistName || '', album: now.albumName || '', artwork: art(now.artwork || now.attributes?.artwork) } : null,
        position: (music.currentPlaybackTime || 0) * 1000, duration: (music.currentPlaybackDuration || 0) * 1000,
        preview: !music.isAuthorized || undefined,
      };
      emit();
    };
    for (const e of ['playbackStateDidChange', 'nowPlayingItemDidChange']) music.addEventListener(e, sync);
    return music;
  }

  const storefront = (m) => m.storefrontId || m.storefrontCountryCode || 'us';
  async function api(path, params) {
    const m = await instance();
    try {
      const res = await m.api.music(path.replace('{storefront}', storefront(m)), params);
      return res?.data ?? res;
    } catch (error) {
      if (error?.errorCode === 'UNAUTHORIZED' || error?.status === 401 || error?.status === 403) throw new MusicError('Sign in to Apple Music again.', 'reauth');
      throw new MusicError('Apple Music did not answer. Try again in a moment.');
    }
  }

  async function connect() {
    const m = await instance();
    await m.authorize();
    if (!m.isAuthorized) throw new MusicError('Apple Music access was not allowed.', 'cancelled');
    writeStored('apple', { connected: true });
    return status();
  }
  async function disconnect() {
    writeStored('apple', null);
    if (!music) { try { await instance(); } catch { return; } }
    try { await music.stop(); } catch { /* idle */ }
    await music.unauthorize();
    state = { playing: false, item: null, position: 0, duration: 0 }; emit();
  }
  async function status() {
    // MusicKit is only loaded for people who chose Apple Music on this account.
    if (!readStored('apple') && !music) return { connected: false };
    try {
      const m = await instance();
      return { connected: !!m.isAuthorized, account: m.isAuthorized ? 'Apple Music' : null, premium: m.isAuthorized };
    } catch (error) { return { connected: false, error: error.message }; }
  }

  async function search(query, kind = 'any', limit = 8) {
    const types = kind === 'track' ? 'songs' : kind === 'album' ? 'albums' : kind === 'playlist' ? 'playlists' : 'songs,albums,playlists';
    const data = await api('/v1/catalog/{storefront}/search', { term: query, types, limit: Math.min(25, limit) });
    const results = data?.results || {};
    return ['songs', 'albums', 'playlists'].flatMap(k => (results[k]?.data || []).map(mapApple)).filter(Boolean);
  }

  async function library(kind = 'playlists') {
    const path = { playlists: '/v1/me/library/playlists', albums: '/v1/me/library/albums', songs: '/v1/me/library/songs', recent: '/v1/me/recent/played/tracks' }[kind];
    if (!path) return [];
    const data = await api(path, { limit: kind === 'recent' ? 30 : 100 });
    return (Array.isArray(data) ? data : data?.data || []).map(mapApple).filter(Boolean).map(i => ({ ...i, library: kind !== 'recent' }));
  }

  async function tracks(item) {
    if (item.kind === 'track') return [item];
    const type = item.library ? `library-${item.kind}s` : `${item.kind}s`;
    const path = item.library ? `/v1/me/library/${item.kind}s/${encodeURIComponent(item.id)}/tracks` : `/v1/catalog/{storefront}/${type}/${encodeURIComponent(item.id)}/tracks`;
    const data = await api(path, { limit: 100 });
    return (Array.isArray(data) ? data : data?.data || []).map(mapApple).filter(Boolean);
  }

  /** "Play some music": Apple's own picks for the person, else what they played lately. */
  async function suggestions() {
    const picks = await api('/v1/me/recommendations', { limit: 5 }).catch(() => null);
    const lists = (Array.isArray(picks) ? picks : picks?.data || []).flatMap(r => r.relationships?.contents?.data || []).map(mapApple).filter(i => i && i.kind !== 'track');
    if (lists.length) return lists;
    return library('recent').catch(() => []);
  }

  async function play(item) {
    const m = await instance();
    const many = Array.isArray(item);
    const first = many ? item[0] : item;
    const key = first.kind === 'track' ? 'song' : first.kind;
    await m.setQueue(many ? { songs: item.map(t => t.id) } : { [key]: first.id, startPlaying: false });
    await m.play();
    state = { ...state, playing: true, item: first.kind === 'track' ? first : state.item, context: first }; emit();
  }

  async function control(action, value) {
    const m = await instance();
    if (action === 'pause') return m.pause();
    if (action === 'resume') return m.play();
    if (action === 'next') return m.skipToNextItem();
    if (action === 'previous') return m.skipToPreviousItem();
    if (action === 'volume') { m.volume = Math.max(0, Math.min(1, Number(value))); return; }
    if (action === 'seek') return m.seekToTime(Math.max(0, Number(value)));
  }

  return {
    // Loads MusicKit ahead of a click, so Apple's sign-in window opens inside the click.
    warm: () => instance().catch(() => {}),
    // Another Toolbox account signed in on this browser: sign Apple out only if it was in use.
    forget: () => (music?.isAuthorized ? music.unauthorize().catch(() => {}) : undefined),
    id: 'apple', label: 'Apple Music', libraryKinds: ['playlists', 'albums', 'songs', 'recent'],
    connect, disconnect, status, search, library, tracks, play, control, suggestions,
    state: () => state, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => (music ? music.pause() : undefined),
  };
}
