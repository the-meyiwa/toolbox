/* Shared pieces for the music services: script loading, per-account
   browser storage and the normalised item shape every service returns.

   An item is { provider, kind: 'track'|'album'|'playlist', id, uri,
   title, artist, album?, artwork, duration? (ms), count?, library? }. */

import { getCurrentUser } from '../supabase.js';

/** Canonical provider links also let a person continue in its native app. */
export function providerItemUrl(item) {
  if (item?.provider === 'spotify' && ['track','album','playlist'].includes(item.kind) && /^[a-zA-Z0-9]+$/.test(item.id || '')) return `https://open.spotify.com/${item.kind}/${item.id}`;
  if (item?.provider === 'youtube' && /^[a-zA-Z0-9_-]+$/.test(item.id || '')) return item.kind === 'playlist' || item.kind === 'album' ? `https://music.youtube.com/playlist?list=${item.id}` : `https://music.youtube.com/watch?v=${item.id}`;
  return null;
}

const scripts = new Map();
/** Loads a third-party SDK once. */
export function loadScript(src, { ready, timeout = 20000 } = {}) {
  if (scripts.has(src)) return scripts.get(src);
  const job = new Promise((resolve, reject) => {
    if (typeof document === 'undefined') { reject(new Error('Music playback needs a browser.')); return; }
    const timer = setTimeout(() => reject(new Error('The music player did not load. Check your connection.')), timeout);
    const done = (value) => { clearTimeout(timer); resolve(value); };
    if (ready) ready(done);
    const el = document.createElement('script');
    el.src = src; el.async = true;
    el.onload = () => { if (!ready) done(); };
    el.onerror = () => { clearTimeout(timer); scripts.delete(src); reject(new Error('The music player could not be loaded.')); };
    document.head.appendChild(el);
  });
  scripts.set(src, job);
  job.catch(()=>{if(scripts.get(src)===job)scripts.delete(src);});
  return job;
}

/** Tokens a service keeps in this browser belong to the Toolbox account signed in now. */
export const accountKey = (name) => `toolbox_music_${name}:${getCurrentUser()?.id || 'guest'}`;
export function readStored(name) {
  try { return JSON.parse(localStorage.getItem(accountKey(name)) || 'null'); } catch { return null; }
}
export function writeStored(name, value) {
  try { if (value == null) localStorage.removeItem(accountKey(name)); else localStorage.setItem(accountKey(name), JSON.stringify(value)); } catch { /* private mode */ }
}

export class MusicError extends Error {
  constructor(message, code = '') { super(message); this.code = code; }
}

/** Opens a sign-in popup synchronously (inside the click) so browsers do not block it. */
export function openPopup(name) {
  if (typeof window === 'undefined') return null;
  const w = 480, h = 680;
  const left = Math.max(0, (window.screenX || 0) + ((window.outerWidth || w) - w) / 2);
  const top = Math.max(0, (window.screenY || 0) + ((window.outerHeight || h) - h) / 2);
  return window.open('about:blank', name, `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
}

/** Resolves with the first same-origin message of this type, or rejects when the popup closes first. */
export function awaitPopupMessage(popup, type, { timeout = 5 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    let poll = 0;
    const finish = (fn, value) => { clearInterval(poll); clearTimeout(timer); window.removeEventListener('message', onMessage); fn(value); };
    const onMessage = (e) => { if (e.origin === window.location.origin && e.data?.type === type) finish(resolve, e.data); };
    const timer = setTimeout(() => finish(reject, new MusicError('Signing in took too long. Try again.', 'timeout')), timeout);
    window.addEventListener('message', onMessage);
    poll = setInterval(() => { if (popup?.closed) setTimeout(() => finish(reject, new MusicError('Sign-in window was closed.', 'cancelled')), 400); }, 500);
  });
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Keep one recording per service, including catalogue reissues with different ids.
 * Version words (live, remix, acoustic…) stay in the key: those are distinct songs. */
export function uniqueMusicItems(items) {
  const seen = new Set();
  const norm = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return items.filter(item => {
    const id = `${item.provider}:${item.kind}:${item.id}`;
    const recording = item.kind === 'track' && item.artist && item.title
      ? `${item.provider}:recording:${norm(item.title)}:${norm(item.artist)}:${item.explicit ? 'explicit' : 'clean'}` : id;
    if (seen.has(id) || seen.has(recording)) return false;
    seen.add(id); seen.add(recording); return true;
  });
}

/** How well an item matches words the person said: used to pick from search results and libraries. */
export function matchScore(item, query) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const words = norm(query).split(' ').filter(w => w.length > 1 && !['by', 'the', 'of', 'and', 'in', 'op', 'no'].includes(w));
  if (!words.length) return 0;
  const hay = norm(`${item.title} ${item.artist} ${item.album || ''}`);
  const title = norm(item.title);
  let score = 0;
  for (const w of words) if (hay.includes(w)) score += title.includes(w) ? 2 : 1;
  return score / (words.length * 2);
}

/* YouTube Music's video can be switched off: the song keeps playing, Toolbox shows the artwork. */
const VIDEO_KEY = 'toolbox_music_video';
export function videoOn() { try { return localStorage.getItem(VIDEO_KEY) !== 'off'; } catch { return true; } }
export function setVideoOn(on) {
  try { localStorage.setItem(VIDEO_KEY, on ? 'on' : 'off'); } catch { /* private mode: this visit only */ }
  window.dispatchEvent(new CustomEvent('toolbox:music-video', { detail: { on: !!on } }));
}
