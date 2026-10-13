/* Previews: 30-second clips from Apple's public iTunes Search API, with no
   account. This is what the old "Spotify Player" tool really did; it is
   kept as the fallback before anyone connects a service, and for the
   Assistant when nothing is connected. */

import { MusicError } from './util.js';

const art = (url) => String(url || '').replace(/\/\d+x\d+bb\./, '/300x300bb.');

export function mapPreview(r) {
  if (!r?.previewUrl || !r.trackId) return null;
  return {
    provider: 'preview', kind: 'track', id: String(r.trackId), uri: r.previewUrl, preview: true,
    title: r.trackName || '', artist: r.artistName || '', album: r.collectionName || '',
    artwork: art(r.artworkUrl100 || r.artworkUrl60), duration: 30_000,
  };
}

export function createPreview({ fetcher = (...a) => fetch(...a) } = {}) {
  let audio = null, queue = [], index = 0, repeat = 'off';
  let state = { playing: false, item: null, position: 0, duration: 0, preview: true };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => { try { fn(state); } catch { /* listener */ } });

  function element() {
    if (audio || typeof Audio === 'undefined') return audio;
    audio = new Audio();
    audio.preload = 'auto';
    const sync = () => { state = { ...state, playing: !audio.paused && !audio.ended, position: audio.currentTime * 1000, duration: (audio.duration || 30) * 1000 }; emit(); };
    for (const e of ['play', 'pause', 'timeupdate', 'loadedmetadata']) audio.addEventListener(e, sync);
    audio.addEventListener('ended', () => { if(repeat==='one')start(index);else if(index<queue.length-1)start(index+1);else if(repeat==='all'&&queue.length)start(0);else sync(); });
    return audio;
  }

  function start(i) {
    index = i;
    const item = queue[i];
    state = { ...state, item, position: 0 };
    const a = element();
    if (!a) return Promise.resolve();
    a.src = item.uri;
    emit();
    return a.play().catch(() => { /* blocked until the next click; the dock shows Play */ });
  }

  async function search(query, kind = 'any', limit = 8) {
    if (kind === 'album' || kind === 'playlist') return [];
    const term = String(query || '').replace(/\b(play|some|song|songs|track|music)\b/gi, ' ').replace(/\s+/g, ' ').trim() || query;
    const res = await fetcher(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=${Math.min(25, limit + 5)}`);
    if (!res.ok) throw new MusicError('Song search is unavailable right now.');
    const data = await res.json();
    return (data.results || []).map(mapPreview).filter(Boolean).slice(0, limit);
  }

  return {
    id: 'preview', label: 'Previews', libraryKinds: [],
    status: async () => ({ connected: true, account: null, preview: true }),
    connect: async () => ({ connected: true }), disconnect: async () => {},
    search, library: async () => [], tracks: async (item) => [item], suggestions: async () => [],
    async play(item) { queue = Array.isArray(item) ? item : [item]; await start(0); },
    async control(action, value) {
      const a = element();
      if (!a) return;
      if (action === 'pause') a.pause();
      else if (action === 'resume') await a.play();
      else if (action === 'next' && index < queue.length - 1) await start(index + 1);
      else if (action === 'previous') { if (a.currentTime > 3 || index === 0) a.currentTime = 0; else await start(index - 1); }
      else if (action === 'volume') a.volume = Math.max(0, Math.min(1, Number(value)));
      else if (action === 'seek') a.currentTime = Math.max(0, Number(value));
      else if(action==='repeat'){if(!['off','all','one'].includes(value))throw new MusicError('Choose a supported repeat state.');repeat=value;emit();}
    },
    state: () => ({...state,repeat}), queue:async()=>({items:[...queue],index}),onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => { try { audio?.pause(); } catch { /* idle */ } },
  };
}
