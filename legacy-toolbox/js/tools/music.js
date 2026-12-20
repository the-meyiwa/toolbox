/* ============================================================
   TOOLBOX — Music
   Your own music from YouTube Music or Spotify, in Toolbox's app
   frame: a sidebar (your service, Home, Search, your library and
   what is playing) beside the music itself, shelves of artwork,
   track lists you can play from any song, and album and playlist
   pages. On phones the sections become a segmented control and
   every page is one column. What plays keeps playing in the mini
   player across Toolbox, and the Assistant can play for you.
   ============================================================ */

import { morphHtml } from '../lib/dom-morph.js';
import { music, musicConfig, SERVICES, SERVICE_LABEL } from '../lib/music/service.js';
import { esc, videoOn, setVideoOn, uniqueMusicItems } from '../lib/music/util.js';
import { showDialog } from '../lib/dialog.js';
import { getCurrentUser } from '../lib/supabase.js';
import { getToolSettings, onToolSettings } from '../lib/tool-settings.js';
import { openSettings } from '../lib/settings-ui.js';
import { icon } from '../lib/icons.js';

const P = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
  playlist: '<path d="M3 6h12M3 12h12M3 18h7"/><circle cx="17.5" cy="17.5" r="2.5"/><path d="M20 17.5V8l2-1"/>',
  album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
  heart: '<path d="M12 20s-7-4.4-9.2-8.6A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5.4C19 15.6 12 20 12 20z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  shuffle: '<path d="M3 7h3.5c3 0 4.5 10 8 10H21"/><path d="M3 17h3.5c1.4 0 2.4-2.1 3.3-4.3M14 9.6c.8-1.5 1.7-2.6 3-2.6H21"/><path d="m18 4 3 3-3 3M18 14l3 3-3 3"/>',
  wave: '<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>',
  yt: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>',
  sp: '<circle cx="12" cy="12" r="9"/><path d="M7.5 9.5c3-1 6.5-.7 9 .8M8 12.5c2.5-.7 5.2-.4 7.3.8M8.6 15.4c2-.5 4-.3 5.6.6"/>',
};
const svg = (name, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

const SECTION = {
  home: { label: 'Home', icon: 'home' },
  search: { label: 'Search', icon: null },
  playlists: { label: 'Playlists', icon: 'playlist' },
  albums: { label: 'Albums', icon: 'album' },
  songs: { label: 'Liked songs', icon: 'heart' },
  recent: { label: 'Recently played', icon: 'clock' },
};
const KIND_LABEL = { track: 'Song', album: 'Album', playlist: 'Playlist' };
const SERVICE_MARK = { youtube: 'yt', spotify: 'sp', preview: 'wave' };
const SERVICE_PERKS = {
  youtube: ['Your playlists and liked songs', 'Plays free, with a small video window', 'Works with your Google sign-in'],
  spotify: ['Your playlists, albums and liked songs', 'Recently played and your top songs', 'Playing needs Spotify Premium'],
};
const STARTERS = ['Afrobeats', 'Lo-fi beats', 'Classical piano', 'Jazz standards', 'Worship', 'Amapiano', 'Workout', 'Focus'];

const fmt = (ms) => { if (!ms) return ''; const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const requiresDoubleClick=event=>event.detail>0&&event.pointerType!=='touch'&&!event.sourceCapabilities?.firesTouchEvents&&matchMedia('(min-width: 769px)').matches;
/* Video on or off (YouTube only): off, the song plays on and the artwork shows instead. */
const VIDEO_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>';
const VIDEO_OFF_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 6H14a2 2 0 0 1 2 2v3.3l1 1 4-3v10"/><path d="M16 16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1"/><path d="m2 2 20 20"/></svg>';
const videoToggle = (now) => now.provider === 'youtube'
  ? `<button type="button" class="mu-icon-btn mu-video-toggle${videoOn() ? ' is-on' : ''}" data-control="video" aria-pressed="${videoOn()}" aria-label="${videoOn() ? 'Turn video off' : 'Turn video on'}" title="${videoOn() ? 'Video off: keep the music, hide the video' : 'Video on'}">${videoOn() ? VIDEO_ICON : VIDEO_OFF_ICON}</button>` : '';
const art = (item, cls = '') => `<span class="mu-art ${cls}">${svg(item?.kind === 'album' ? 'album' : item?.kind === 'playlist' ? 'playlist' : 'note', 22)}${item?.artwork ? `<img src="${esc(item.artwork)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`;

export default {
  async render(container, { item: initialItem = null } = {}) {
    this.destroy();
    // Per instance: Music can be open as a page and as the desktop pop-up.
    const cleanup = this._cleanup = [];
    let disposed = false; cleanup.push(() => { disposed = true; });
    const svc = music();
    const view = {
      mode: 'loading', service: null, status: {}, statuses: {}, config: {},
      section: 'home', query: '', kind: 'any', results: null, lists: {}, detail: null,
      busy: false, libraryBusy: new Set(), message: '', searchSeq: 0,
    };
    container.innerHTML = '<div class="mu" aria-busy="true"></div>';
    const root = container.querySelector('.mu');
    const p = () => svc.providers[view.service];
    const canLibrary = () => view.status.connected && !view.status.preview && (p()?.libraryKinds?.length || 0) > 0;

    /* -------- data -------- */
    async function load() {
      view.config = await musicConfig();
      view.statuses = await svc.statuses();
      const picked = await svc.resolve({ preview: false });
      const chosen = getToolSettings('music').service;
      if (picked && (SERVICES.includes(chosen) || picked.status.connected)) {
        if (view.service !== picked.id) { view.lists = {}; view.results = null; view.detail = null; view.section = 'home'; }
        view.service = picked.id; view.status = picked.status; view.mode = 'app';
      } else if (view.mode !== 'app' || view.service !== 'preview') view.mode = 'picker';
      paint();
      if (view.mode === 'app') loadHome();
      // Prepare the selected player without loading or starting a song.
      if (view.mode === 'app') p()?.prepare?.().catch(() => {});
    }

    async function list(kind) {
      if (view.lists[kind]) return view.lists[kind];
      const items = (await svc.library(kind, { service: view.service })).items.map(item => ({ ...item, section: kind }));
      view.lists[kind] = items;
      return items;
    }

    async function loadHome() {
      if (!canLibrary()) return;
      await Promise.all(p().libraryKinds.map(k => list(k).catch(() => (view.lists[k] = []))));
      if (view.section === 'home' && !view.detail) paint();
    }

    async function runSearch(query = view.query) {
      view.query = String(query).trim();
      view.section = 'search'; view.detail = null;
      if (!view.query) { view.results = null; paint(); return; }
      const seq = ++view.searchSeq;
      view.busy = true; view.message = ''; paint();
      try {
        const [catalogue, library] = await Promise.allSettled([
          svc.search(view.query, { kind: view.service === 'preview' ? 'track' : view.kind, limit: view.kind === 'any' ? 10 : 20, service: view.service }),
          svc.searchLibraries(view.query, { service: view.service, limit: 20 }),
        ]);
        if (seq !== view.searchSeq) return;
        view.results = uniqueMusicItems([...(library.status === 'fulfilled' ? library.value : []), ...(catalogue.status === 'fulfilled' ? catalogue.value.items : [])]
          .filter(item => view.kind === 'any' || item.kind === view.kind));
        if (!view.results.length && catalogue.status === 'rejected') view.message = catalogue.reason.message;
      } catch (error) { if (seq === view.searchSeq) { view.results = []; view.message = error.message; } }
      if (seq === view.searchSeq) { view.busy = false; paint(); }
    }

    async function openSection(section) {
      view.section = section; view.detail = null; view.message = '';
      paint();
      if (!['home', 'search'].includes(section) && !view.lists[section]) {
        view.busy = true; paint();
        try { await list(section); } catch (error) { view.message = error.message; view.lists[section] = []; }
        view.busy = false; paint();
      }
      root.querySelector('.mu-main')?.scrollTo?.({ top: 0 });
    }

    async function openDetail(item) {
      const detail = view.detail = { item, tracks: null, from: view.section, error: '' };
      view.message = '';
      paint();
      root.querySelector('.mu-main')?.scrollTo?.({ top: 0 });
      try { const tracks = await svc.tracks(item); if (disposed || view.detail !== detail) return; detail.tracks = tracks; }
      catch (error) { if (disposed || view.detail !== detail) return; detail.error = error.message || 'Songs could not be loaded.'; }
      paint();
    }

    // A Toolbox search result opens its exact item without starting playback.
    this.openItem = async item => {
      if (!svc.providers[item?.provider]) return;
      const status = await svc.providers[item.provider].status();
      if (!root.isConnected) return;
      if (view.service !== item.provider) { view.lists = {}; view.results = null; }
      view.service = item.provider; view.status = status; view.mode = 'app';
      view.section = item.section || (item.kind === 'album' ? 'albums' : item.kind === 'playlist' ? 'playlists' : 'songs');
      view.message = '';
      await openDetail(item);
    };
    const onOpenItem = e => this.openItem?.(e.detail?.item);
    window.addEventListener('toolbox:music-open', onOpenItem);
    cleanup.push(() => window.removeEventListener('toolbox:music-open', onOpenItem));

    let playRevision=0;
    const play = async (target) => {
      const revision=++playRevision;
      view.starting=Array.isArray(target)?target[0]:target;view.message='';paint();
      try { await svc.play(target); }
      catch (error) { if(revision===playRevision){view.message = error.message;paint();} }
      finally { if(revision===playRevision){view.starting=null;paint();} }
    };

    /* -------- pieces -------- */
    const playingId = () => { const n = svc.now(); return n.playing ? n.item?.id : null; };
    const contextId = () => svc.now().context?.id || null;
    const savedItem = item => item.library === true && item.section !== 'recent' || Object.values(view.lists).some(list => list?.some(i => i.id === item.id && i.kind === item.kind && i.provider === item.provider && i.library && i.section !== 'recent'));
    function libraryButton(item, target) {
      if (!canLibrary() || !p()?.setLibrary) return '';
      const saved = savedItem(item);
      // YouTube only exposes removal for playlists the person owns.
      if (view.service === 'youtube' && saved && item.kind !== 'track' && !item.owned) return '';
      const label = saved ? (view.service === 'youtube' && item.kind !== 'track' ? 'Delete playlist' : 'Remove from library')
        : view.service === 'youtube' && item.kind !== 'track' ? 'Save as playlist' : 'Add to library';
      const busy = view.libraryBusy.has(`${item.provider}:${item.kind}:${item.id}`);
      return `<button type="button" class="mu-library-btn" ${target} aria-label="${esc(label)}: ${esc(item.title)}" title="${esc(label)}" aria-busy="${busy}" ${busy ? 'disabled' : ''}>${svg(saved ? 'heart' : 'plus', 16)}<span>${label}</span></button>`;
    }

    function trackRows(tracks, { numbered = true, showAlbum = true } = {}) {
      if (!tracks?.length) return '';
      const indices=new Map(visibleTracks().map((item,index)=>[`${item.provider}:${item.id}`,index]));
      const now = playingId();
      return `<ol class="mu-tracks${showAlbum ? '' : ' no-album'}" role="list">${tracks.map((t, i) => `
        <li data-key="${esc(`${t.provider}:${t.kind}:${t.id}`)}" class="mu-track${t.id === now ? ' is-playing' : ''}">
          <button type="button" class="mu-track-main" data-play-track="${indices.get(`${t.provider}:${t.id}`) ?? -1}" aria-label="Play ${esc(t.title)}" aria-busy="${view.starting?.id===t.id&&view.starting?.provider===t.provider}">
            <span class="mu-track-n"><span class="mu-track-i">${t.id === now ? svg('wave', 15) : numbered ? i + 1 : ''}</span><span class="mu-track-go">${icon('play')}</span></span>
            ${art(t, 'is-sm')}
            <span class="mu-track-text"><strong>${esc(t.title)}</strong><small>${esc(t.artist || '')}${t.preview ? ' · preview' : ''}</small></span>
          </button>
          ${showAlbum ? `<span class="mu-track-album">${esc(t.album || '')}</span>` : ''}
          <span class="mu-track-time">${fmt(t.duration)}</span>
          ${libraryButton(t, `data-library-track="${indices.get(`${t.provider}:${t.id}`) ?? -1}"`)}
        </li>`).join('')}</ol>`;
    }

    function cards(items, key) {
      if (!items?.length) return '';
      const playing = contextId();
      return `<ul class="mu-cards" role="list">${items.map((it, i) => `
        <li data-key="${esc(`${it.provider}:${it.kind}:${it.id}`)}" class="mu-card${it.id === playing ? ' is-current' : ''}">
          <div class="mu-card-cover">
            <button type="button" class="mu-card-art" data-open="${listFor(key).findIndex(item => item.id === it.id && item.provider === it.provider)}" data-list="${esc(key)}" tabindex="-1" aria-hidden="true">${art(it, 'is-square')}</button>
            <button type="button" class="mu-card-play" data-play-card="${listFor(key).findIndex(item => item.id === it.id && item.provider === it.provider)}" data-list="${esc(key)}" aria-label="Play ${esc(it.title)}">${icon('play')}</button>
          </div>
          <button type="button" class="mu-card-open" data-open="${listFor(key).findIndex(item => item.id === it.id && item.provider === it.provider)}" data-list="${esc(key)}">
            <strong>${esc(it.title)}</strong>
            <small>${esc([it.kind === 'track' ? it.artist : KIND_LABEL[it.kind], it.kind !== 'track' ? it.artist : '', it.count ? `${it.count} songs` : ''].filter(Boolean).join(' · '))}</small>
          </button>
          ${libraryButton(it, `data-library-card="${listFor(key).findIndex(item => item.id === it.id && item.provider === it.provider)}" data-list="${esc(key)}"`)}
        </li>`).join('')}</ul>`;
    }

    function shelf(title, kind, items) {
      if (!items?.length) return '';
      return `<section class="mu-shelf"><header><h3>${esc(title)}</h3>${items.length > 6 ? `<button type="button" class="mu-link" data-section="${kind}">See all</button>` : ''}</header><div class="mu-shelf-row">${cards(items.slice(0, 12), kind)}</div></section>`;
    }

    const empty = (title, text) => `<div class="mu-empty"><span class="mu-empty-mark">${svg('note', 22)}</span><strong>${esc(title)}</strong><p>${esc(text)}</p></div>`;
    const starters = () => `<div class="mu-starters">${STARTERS.map(t => `<button type="button" class="mu-chip" data-query="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
    const skeleton = (rows = false) => `<div class="mu-skeleton${rows ? ' is-rows' : ''}" aria-hidden="true">${'<i></i>'.repeat(5)}</div>`;

    /* -------- picker -------- */
    function pickerHtml() {
      const signedIn = !!getCurrentUser();
      const google = view.statuses.youtube?.googleEmail;
      const ready = { youtube: view.config.youtube?.connect || view.config.youtube?.search, spotify: !!view.config.spotify?.clientId };
      const card = (id) => {
        const s = view.statuses[id] || {};
        const suggested = s.connected || (id === 'youtube' && google);
        let action = s.connected ? 'Open' : id === 'youtube' && google && view.config.youtube?.connect ? 'Continue with Google' : 'Connect';
        let note = '';
        if (id === 'youtube' && !s.connected && !signedIn) {
          action = view.config.youtube?.search ? 'Start listening' : 'Sign in to Toolbox first';
          note = 'Sign in to Toolbox later to bring your playlists.';
        }
        if (id === 'youtube' && google && !s.connected) note = `Ready for ${google}`;
        if (s.connected) note = `Connected${s.account ? ` as ${s.account}` : ''}`;
        const usable = ready[id] && (id !== 'youtube' || signedIn || view.config.youtube?.search);
        return `<article class="mu-service${suggested ? ' is-suggested' : ''}">
          <div class="mu-service-top"><span class="mu-service-mark">${svg(SERVICE_MARK[id], 24)}</span>${suggested ? `<span class="mu-badge">${s.connected ? 'Connected' : 'Suggested'}</span>` : ''}</div>
          <h3>${SERVICE_LABEL[id]}</h3>
          <p class="mu-service-note">${esc(note || (id === 'youtube' ? 'Sign in with your Google account.' : 'Sign in with your Spotify account.'))}</p>
          <ul>${SERVICE_PERKS[id].map(t => `<li>${icon('check')}<span>${esc(t)}</span></li>`).join('')}</ul>
          <button type="button" class="btn ${suggested ? 'btn-primary' : 'btn-secondary'} mu-service-go" data-connect="${id}" ${usable && !view.busy ? '' : 'disabled'}>${esc(usable ? action : 'Not set up here yet')}</button>
        </article>`;
      };
      return `<div class="mu-welcome">
        <header class="mu-welcome-head">
          <span class="mu-welcome-mark">${svg('note', 24)}</span>
          <h2>Your music, in Toolbox</h2>
          <p>Bring your playlists and liked songs, play anything, and let the Assistant put something on for you.</p>
        </header>
        <div class="mu-services">${SERVICES.map(card).join('')}</div>
        <footer class="mu-welcome-foot">
          <button type="button" class="mu-link" data-preview>Just browsing? Play 30-second previews without an account</button>
          <span>Add and remove music from your library. The Assistant asks before it looks through your library.</span>
        </footer>
        ${view.message ? `<p class="mu-message" role="status">${esc(view.message)}</p>` : ''}
      </div>`;
    }

    /* -------- the app -------- */
    function sidebarHtml() {
      const id = view.service, s = view.status;
      const kinds = canLibrary() ? p().libraryKinds : [];
      const nav = (key) => `<button type="button" class="mu-nav-item${view.section === key && !view.detail ? ' is-active' : ''}" data-section="${key}">${key === 'search' ? icon('search') : svg(SECTION[key].icon, 17)}<span>${SECTION[key].label}</span>${view.lists[key]?.length ? `<small>${view.lists[key].length}</small>` : ''}</button>`;
      const now = svc.now();
      const others = SERVICES.filter(x => x !== id && view.statuses[x]?.connected);
      return `<aside class="mu-side">
        <div class="mu-account">
          <span class="mu-account-mark">${svg(SERVICE_MARK[id] || 'note', 20)}</span>
          <span class="mu-account-text"><strong>${esc(SERVICE_LABEL[id] || 'Music')}</strong><small>${esc(id === 'preview' ? '30-second previews' : s.connected ? (s.account || 'Connected') : 'Search and play')}</small></span>
          <button type="button" class="mu-icon-btn" data-picker title="Change service" aria-label="Change service">${icon('swap')}</button>
        </div>
        ${others.length ? `<div class="mu-switch">${others.map(x => `<button type="button" class="mu-chip" data-switch="${x}">${svg(SERVICE_MARK[x], 14)}<span>Switch to ${SERVICE_LABEL[x]}</span></button>`).join('')}</div>` : ''}
        <nav class="mu-nav" aria-label="Music">${nav('home')}${nav('search')}</nav>
        ${kinds.length ? `<p class="mu-nav-label">Your library</p><nav class="mu-nav" aria-label="Your library">${kinds.map(nav).join('')}</nav>` : ''}
        ${!s.connected && id === 'youtube' && getCurrentUser() ? `<div class="mu-side-card"><strong>Bring your library</strong><p>Your YouTube playlists and liked songs, here and for the Assistant.</p><button type="button" class="btn btn-primary btn-sm" data-connect="youtube">${view.statuses.youtube?.googleEmail ? 'Continue with Google' : 'Connect YouTube'}</button></div>` : ''}
        ${id === 'preview' ? '<div class="mu-side-card"><strong>Whole songs</strong><p>Connect YouTube Music or Spotify for full songs and your library.</p><button type="button" class="btn btn-primary btn-sm" data-picker>Connect a service</button></div>' : ''}
        <div class="mu-side-spacer"></div>
        <button type="button" class="mu-side-prefs" data-prefs>${icon('more')}<span>Music preferences</span></button>
      </aside>`;
    }

    /* On phones the sidebar is gone; what is playing sits at the top instead of a floating player. */
    function mobileNowHtml() { return ""; }

    function homeHtml() {
      const id = view.service;
      if (!canLibrary()) {
        return `<header class="mu-hero"><h2>${greeting()}</h2><p>${id === 'preview' ? 'Search for any song and hear 30 seconds of it.' : 'Search for a song, an album or an artist, or start with one of these.'}</p></header>
          <form class="mu-search is-hero" role="search"><span class="mu-search-ico">${icon('search')}</span><input type="search" name="q" placeholder="What do you want to hear?" autocomplete="off" enterkeyhint="search" aria-label="Search music"></form>
          ${starters()}
          <div class="mu-hint">${svg('note', 18)}<span>Or ask the Assistant: “play Danse Macabre by Saint-Saëns”, “play some Afrobeats”, “pause”.</span></div>`;
      }
      const L = view.lists;
      const loading = p().libraryKinds.some(k => !L[k]);
      const liked = L.songs || [];
      const nothing = !loading && p().libraryKinds.every(k => !L[k]?.length);
      return `<header class="mu-hero mu-hero-row"><div><h2>${greeting()}</h2><p>From your ${SERVICE_LABEL[id]} library.</p></div>
          ${liked.length ? `<div class="mu-hero-actions"><button type="button" class="btn btn-primary" data-shuffle-list="songs">${svg('shuffle', 16)} Shuffle liked songs</button></div>` : ''}</header>
        ${loading && !Object.keys(L).length ? skeleton() : ''}
        ${shelf('Recently played', 'recent', L.recent)}
        ${shelf('Your playlists', 'playlists', L.playlists)}
        ${shelf('Saved albums', 'albums', L.albums)}
        ${liked.length ? `<section class="mu-shelf"><header><h3>Liked songs</h3>${liked.length > 6 ? '<button type="button" class="mu-link" data-section="songs">See all</button>' : ''}</header>${trackRows(liked.slice(0, 6), { numbered: false })}</section>` : ''}
        ${nothing ? empty('Your library is empty', `Nothing saved on ${SERVICE_LABEL[id]} yet. Search for something to play.`) : ''}
        <section class="mu-shelf"><header><h3>Start something</h3></header>${starters()}</section>`;
    }

    function searchHtml() {
      const preview = view.service === 'preview';
      const kinds = (preview ? ['track'] : ['any', 'track', 'album', 'playlist']).map(k => `<button type="button" role="radio" aria-checked="${view.kind === k || preview}" data-kind="${k}">${k === 'any' ? 'All' : `${KIND_LABEL[k]}s`}</button>`).join('');
      const r = view.results;
      let body = '';
      if (view.busy && !r) body = skeleton(true);
      else if (!r) body = `<div class="mu-search-start"><h3>Browse</h3>${starters()}</div>`;
      else if (!r.length) body = empty('No matches', `Nothing matched “${view.query}”. Check the spelling or try fewer words.`);
      else {
        const top = view.kind === 'any' ? r[0] : null;
        const tracks = r.filter(i => i.kind === 'track' && i !== top);
        const lists = r.filter(i => i.kind !== 'track' && i !== top);
        body = `${top ? `<div class="mu-top">
            <section class="mu-top-hit"><h3>Top result</h3>
              <div class="mu-top-card">
                <button type="button" class="mu-top-open" data-open-result="0">${art(top, 'is-top')}<strong>${esc(top.title)}</strong><small>${esc([KIND_LABEL[top.kind], top.artist].filter(Boolean).join(' · '))}</small></button>
                <button type="button" class="mu-play-btn is-lg" data-play-result="0" aria-label="Play ${esc(top.title)}">${icon('play')}</button>
                ${libraryButton(top, 'data-library-result="0"')}
              </div>
            </section>
            ${tracks.length ? `<section class="mu-top-songs"><h3>Songs</h3>${trackRows(tracks.slice(0, 5), { numbered: false, showAlbum: false })}</section>` : ''}
          </div>` : tracks.length ? `<section class="mu-shelf">${trackRows(tracks)}</section>` : ''}
          ${lists.length ? `<section class="mu-shelf"><header><h3>${view.kind === 'album' ? 'Albums' : view.kind === 'playlist' ? 'Playlists' : 'Albums and playlists'}</h3></header>${cards(lists, 'results-lists')}</section>` : ''}
          ${top && tracks.length > 5 ? `<section class="mu-shelf"><header><h3>More songs</h3></header>${trackRows(tracks.slice(5), { numbered: false })}</section>` : ''}`;
      }
      return `<form class="mu-search" role="search"><span class="mu-search-ico">${icon('search')}</span><input type="search" name="q" placeholder="${preview ? 'Songs and artists' : 'Songs, albums, artists, playlists'}" value="${esc(view.query)}" autocomplete="off" enterkeyhint="search" aria-label="Search music">${view.query ? `<button type="button" class="mu-icon-btn" data-clear aria-label="Clear search">${icon('x')}</button>` : ''}</form>
        <div class="mu-kinds" role="radiogroup" aria-label="Show">${kinds}</div>
        ${body}`;
    }

    function libraryHtml(kind) {
      const items = view.lists[kind];
      const tracks = kind === 'songs' || kind === 'recent';
      if (!items) return `<header class="mu-hero is-compact"><h2>${SECTION[kind].label}</h2></header>${skeleton(tracks)}`;
      return `<header class="mu-hero is-compact mu-hero-row"><div><h2>${SECTION[kind].label}</h2><p>${items.length} ${tracks ? (items.length === 1 ? 'song' : 'songs') : kind}</p></div>
          ${tracks && items.length ? `<div class="mu-hero-actions"><button type="button" class="btn btn-primary" data-play-list="${kind}">${icon('play')} Play</button><button type="button" class="btn btn-secondary" data-shuffle-list="${kind}">${svg('shuffle', 15)} Shuffle</button></div>` : ''}</header>
        ${!items.length ? empty(`No ${SECTION[kind].label.toLowerCase()} yet`, kind === 'albums' && view.service === 'youtube' ? 'YouTube does not share saved albums with other apps. Your playlists and liked songs are here.' : 'Anything you save on your music service appears here.') : tracks ? trackRows(items) : cards(items, kind)}`;
    }

    function detailHtml() {
      const { item, tracks, from, error } = view.detail;
      const total = (tracks || []).reduce((n, t) => n + (t.duration || 0), 0);
      const count = tracks ? tracks.length : item.count;
      return `<button type="button" class="mu-back" data-back>${icon('chevron-left')}<span>${from === 'search' ? 'Search' : SECTION[from]?.label || 'Back'}</span></button>
        <header class="mu-detail">
          ${art(item, 'is-cover')}
          <div class="mu-detail-text">
            <small>${KIND_LABEL[item.kind]}</small>
            <h2>${esc(item.title)}</h2>
            <p>${esc([item.artist, count ? `${count} songs` : '', total ? `${Math.max(1, Math.round(total / 60000))} min` : ''].filter(Boolean).join(' · '))}</p>
            <div class="mu-hero-actions"><button type="button" class="btn btn-primary" data-play-detail>${icon('play')} Play</button><button type="button" class="btn btn-secondary" data-shuffle-detail ${tracks?.length > 1 ? '' : 'disabled'}>${svg('shuffle', 15)} Shuffle</button>${libraryButton(item, 'data-library-detail')}</div>
          </div>
        </header>
        ${error ? `<div class="mu-empty" role="status"><h3>Songs couldn’t be loaded</h3><p>${esc(error)}</p><button type="button" class="btn btn-secondary" data-retry-detail>Try again</button></div>` : tracks ? (tracks.length ? trackRows(tracks, { showAlbum: item.kind !== 'album' }) : empty('Nothing to play', 'This list has no available songs.')) : skeleton(true)}`;
    }

    function banner() {
      const id = view.service, s = view.status;
      if (id === 'spotify' && s.premium === false) return '<p class="mu-banner">Your Spotify account is not Premium, so songs cannot play here. Search and your library still work.</p>';
      return '';
    }

    function appHtml() {
      const kinds = canLibrary() ? p().libraryKinds : [];
      const inLibrary = kinds.includes(view.section);
      const seg = (key, label, on) => `<button type="button" role="tab" aria-selected="${on}" data-section="${key}">${label}</button>`;
      const mobileTabs = `<nav class="mu-segments" role="tablist" aria-label="Music">
          ${seg('home', 'Home', view.section === 'home' && !view.detail)}${seg('search', 'Search', view.section === 'search' && !view.detail)}${kinds.length ? seg(inLibrary ? view.section : kinds[0], 'Library', inLibrary && !view.detail) : ''}</nav>
        ${inLibrary && !view.detail ? `<div class="mu-lib-chips">${kinds.map(k => `<button type="button" class="mu-chip${view.section === k ? ' is-on' : ''}" data-section="${k}">${SECTION[k].label}</button>`).join('')}</div>` : ''}`;
      const main = view.detail ? detailHtml() : view.section === 'search' ? searchHtml() : view.section === 'home' ? homeHtml() : libraryHtml(view.section);
      return `<div class="mu-frame">
        ${sidebarHtml()}
        <main class="mu-main">
          <div class="mu-mobile-bar">
            <button type="button" class="mu-account-pill" data-picker>${svg(SERVICE_MARK[view.service] || 'note', 16)}<span>${esc(SERVICE_LABEL[view.service])}</span>${icon('chevron-down')}</button>
            <button type="button" class="mu-icon-btn" data-prefs aria-label="Music preferences">${icon('more')}</button>
          </div>
          ${mobileNowHtml()}
          ${mobileTabs}
          ${banner()}
          <p class="mu-message" role="status" data-key="music-status" ${view.message ? '' : 'hidden'}>${esc(view.message)}</p>
          <div class="mu-page" data-key="music-page">${main}</div>
        </main>
        ${svc.now().item?`<footer class="mu-mini-container"><div data-music-mini-slot style="min-height:52px"></div></footer>`:''}
      </div>`;
    }

    function paint() {
      if(!root.isConnected)return;
      root.setAttribute('aria-busy', String(view.busy || view.mode === 'loading'));
      root.dataset.mode = view.mode;
      const active = document.activeElement;
      const typing = active?.name === 'q' && root.contains(active) ? active.selectionStart : null;
      const scroll = root.querySelector('.mu-main')?.scrollTop || 0;
      const html = view.mode === 'loading' ? `<div class="mu-frame is-loading">${skeleton()}</div>`
        : view.mode === 'picker' ? pickerHtml() : appHtml();
      // Change only what changed: artwork, scroll and focus stay put while the player updates.
      if (root.firstElementChild && root.dataset.painted === view.mode) morphHtml(root, html);
      else root.innerHTML = html;
      root.dataset.painted = view.mode;
      window.dispatchEvent(new Event('toolbox:music-layout'));
      const main = root.querySelector('.mu-main');
      if (main) main.scrollTop = scroll;
      if (typing != null) { const q = root.querySelector('input[name="q"]'); q?.focus(); q?.setSelectionRange(typing, typing); }
    }

    /* -------- events -------- */
    const listFor = (key) => key === 'results-lists' ? (view.results || []).filter(i => i.kind !== 'track') : view.lists[key] || [];
    const updateLibrary = ({ item, saved }) => {
      if (!item || item.provider !== view.service) return;
      const matches = entry => entry.id === item.id && entry.kind === item.kind && entry.provider === item.provider;
      for (const entry of [...(view.results || []), ...(view.detail?.tracks || []), ...(view.detail?.item ? [view.detail.item] : [])]) {
        if (matches(entry)) Object.assign(entry, item, { library: saved });
      }
      const kind = { track: 'songs', album: 'albums', playlist: 'playlists' }[item.kind];
      if (view.lists[kind]) {
        const found = view.lists[kind].find(matches);
        if (!saved) view.lists[kind] = view.lists[kind].filter(entry => !matches(entry));
        else if (found) Object.assign(found, item, { library: true });
        else view.lists[kind].unshift({ ...item, library: true, section: kind });
      }
      if (!disposed) paint();
    };
    const onLibrary = event => updateLibrary(event.detail || {});
    window.addEventListener('toolbox:music-library', onLibrary);
    cleanup.push(() => window.removeEventListener('toolbox:music-library', onLibrary));
    root.addEventListener('click', event => { if (event.target.closest('[data-retry-detail]') && view.detail) openDetail(view.detail.item); });
    const visibleTracks = () => {
      if (view.detail) return view.detail.tracks || [];
      if (view.section === 'search') return (view.results || []).filter(i => i.kind === 'track');
      if (view.section === 'home') return (view.lists.songs || []).slice(0, 6);
      return view.lists[view.section] || [];
    };

    const songTarget = button => {
      const d=button?.dataset;if(!d)return null;
      if(d.playTrack!=null){const tracks=visibleTracks(),index=Number(d.playTrack);return tracks[index]?.kind==='track'?(tracks.length>1?tracks.slice(index):tracks[index]):null;}
      if(d.openResult!=null||d.playResult!=null){const item=view.results?.[Number(d.openResult??d.playResult)];return item?.kind==='track'?item:null;}
      if(d.open!=null||d.playCard!=null){const items=listFor(d.list),item=items[Number(d.open??d.playCard)];if(item?.kind==='track'){const tracks=items.filter(t=>t.kind==='track');return tracks.slice(tracks.indexOf(item));}}
      return null;
    };
    // Touch playback runs on the release itself, while Safari still grants the
    // gesture. Scrolling/holding cancels it; its synthetic click is consumed once.
    let songTap=null,compatibilityTap=null;
    root.addEventListener('pointerdown',event=>{
      compatibilityTap=null;
      if(event.isPrimary===false){songTap=null;return;}
      if(event.pointerType!=='touch'&&event.pointerType!=='pen')return;
      const button=event.target.closest('button');
      songTap=button&&!button.disabled&&songTarget(button)?{button,id:event.pointerId,x:event.clientX,y:event.clientY,at:performance.now()}:null;
    });
    root.addEventListener('pointermove',event=>{if(songTap?.id===event.pointerId&&Math.hypot(event.clientX-songTap.x,event.clientY-songTap.y)>10)songTap=null;},{passive:true});
    root.addEventListener('pointercancel',()=>{songTap=null;});
    root.addEventListener('pointerup',event=>{
      const tap=songTap;songTap=null;
      if(!tap||tap.id!==event.pointerId||!tap.button.isConnected||performance.now()-tap.at>650||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>10)return;
      const target=songTarget(tap.button);if(!target)return;
      event.preventDefault();compatibilityTap={button:tap.button,at:performance.now()};void play(target);
    });
    root.addEventListener('click',event=>{
      if(compatibilityTap&&performance.now()-compatibilityTap.at<700&&event.detail>0&&(event.target===compatibilityTap.button||compatibilityTap.button.contains(event.target))){event.preventDefault();event.stopImmediatePropagation();compatibilityTap=null;}
    },true);
    cleanup.push(()=>{songTap=null;compatibilityTap=null;});

    let typingTimer = 0;
    const resetSearch=()=>{clearTimeout(typingTimer);view.searchSeq++;view.query='';view.results=null;view.busy=false;if(view.section==='search')view.section='home';root.querySelectorAll('input[name=q]').forEach(input=>input.value='');paint();};
    window.addEventListener('pageshow',resetSearch);cleanup.push(()=>window.removeEventListener('pageshow',resetSearch));
    cleanup.push(()=>{clearTimeout(typingTimer);view.searchSeq++;view.query='';view.results=null;root.querySelectorAll('input[name=q]').forEach(input=>input.value='');window.dispatchEvent(new Event('toolbox:music-layout'));});
    root.addEventListener('input', (e) => {
      if (e.target.name !== 'q') return;
      clearTimeout(typingTimer);
      // Searches cost quota: wait for a pause in typing.
      const value = e.target.value;
      typingTimer = setTimeout(() => runSearch(value), 500);
    });
    root.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(typingTimer); runSearch(new FormData(e.target).get('q') || ''); });
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t || t.disabled) return;
      const d = t.dataset;
      if (d.libraryTrack != null || d.libraryCard != null || d.libraryDetail != null || d.libraryResult != null) {
        const item = d.libraryResult != null ? view.results?.[Number(d.libraryResult)] : d.libraryDetail != null ? view.detail?.item : d.libraryTrack != null ? visibleTracks()[Number(d.libraryTrack)] : listFor(d.list)[Number(d.libraryCard)];
        const key = item && `${item.provider}:${item.kind}:${item.id}`;
        if (!item || view.libraryBusy.has(key)) return;
        const saved = savedItem(item), deleting = saved && item.provider === 'youtube' && item.kind !== 'track';
        if (saved && !await showDialog({ type: 'confirm', title: deleting ? 'Delete playlist?' : 'Remove from library?', message: deleting ? `Delete “${item.title}” from YouTube? This deletes your playlist and cannot be undone.` : `Remove “${item.title}” from your ${SERVICE_LABEL[item.provider]} library?`, confirmText: deleting ? 'Delete playlist' : 'Remove', destructive: true })) return;
        if (!saved && item.provider === 'youtube' && item.kind !== 'track' && !await showDialog({ type: 'confirm', title: 'Save as a private playlist?', message: `YouTube shares playlists rather than saved albums. Copy the songs from “${item.title}” into a private playlist in your account?`, confirmText: 'Save playlist' })) return;
        const serviceId = view.service;
        view.libraryBusy.add(key); paint();
        try {
          const updated = await svc.setLibrary(item, !saved);
          if (!root.isConnected || view.service !== serviceId) return;
          // Copy operations return a new playlist; keep the original search result intact.
          if (updated.id === item.id) Object.assign(item, updated);
          updateLibrary({ item: updated, saved: !saved });
          const { showToast } = await import('../utils.js');
          showToast(saved ? 'Removed from your library.' : 'Added to your library.');
        } catch (error) { view.message = error.message; }
        finally { view.libraryBusy.delete(key); if (root.isConnected) paint(); }
        return;
      }
      if (d.connect) {
        const id = d.connect;
        if (view.statuses[id]?.connected) { await svc.choose(id); await load(); return; }
        if (id === 'youtube' && !getCurrentUser()) { await svc.choose('youtube'); await load(); return; }
        view.busy = true; view.message = ''; paint();
        try { await svc.connect(id); } catch (error) { view.message = error.message; }
        view.busy = false;
        await load();
        return;
      }
      if (d.preview != null) { view.mode = 'app'; view.service = 'preview'; view.status = { connected: true, preview: true }; view.lists = {}; view.section = 'home'; view.results = null; view.detail = null; paint(); return; }
      if (d.picker != null) { view.mode = 'picker'; view.message = ''; view.statuses = await svc.statuses(); paint(); return; }
      if (d.prefs != null) { openSettings('tool:music'); return; }
      if (d.switch) { await svc.choose(d.switch); await load(); return; }
      if (d.section) {
        if (d.section === 'search') { view.section = 'search'; view.detail = null; paint(); root.querySelector('.mu-page input[name="q"]')?.focus(); }
        else openSection(d.section);
        return;
      }
      if (d.query) { runSearch(d.query); return; }
      if (d.clear != null) { view.query = ''; view.results = null; paint(); root.querySelector('input[name="q"]')?.focus(); return; }
      if (d.kind) { view.kind = d.kind; if (view.query) runSearch(); else paint(); return; }
      if (d.back != null) { const from = view.detail?.from || 'home'; view.detail = null; view.section = from; view.message = ''; paint(); return; }
      if (d.control === 'video') { setVideoOn(!videoOn()); return; }
      if (d.control === 'stop') { await svc.control('pause').catch(() => {}); svc.reset(); return; }
      if (d.control) { try { await svc.control(d.control); } catch (error) { view.message = error.message; paint(); } return; }
      if (d.playDetail != null && view.detail) { play(view.detail.item); return; }
      if (d.shuffleDetail != null && view.detail?.tracks?.length) { play(shuffle(view.detail.tracks)); return; }
      if (d.playList) { const l = view.lists[d.playList] || []; if (l.length) play(l); return; }
      if (d.shuffleList) { const l = view.lists[d.shuffleList] || await list(d.shuffleList).catch(() => []); if (l.length) play(shuffle(l)); return; }
      if (d.playTrack != null) {
        if(requiresDoubleClick(e))return;
        // A song plays with what follows it in the list, like any music app.
        const tracks = visibleTracks();
        const i = Number(d.playTrack);
        play(tracks.length > 1 ? tracks.slice(i) : tracks[i]);
        return;
      }
      if (d.openResult != null || d.playResult != null) {
        const item = view.results?.[Number(d.openResult ?? d.playResult)];
        if (!item) return;
        if(item.kind==='track'&&d.playResult==null&&requiresDoubleClick(e))return;
        if (d.playResult != null || item.kind==='track') play(item); else openDetail(item);
        return;
      }
      if (d.open != null || d.playCard != null) {
        const items = listFor(d.list);
        const item = items[Number(d.open ?? d.playCard)];
        if (!item) return;
        if(item.kind==='track'&&d.playCard==null&&requiresDoubleClick(e))return;
        if (item.kind === 'track') { const tracks = items.filter(x => x.kind === 'track'); play(tracks.slice(tracks.indexOf(item))); }
        else if (d.playCard != null) play(item);
        else openDetail(item);
      }
    });

    root.addEventListener('dblclick',event=>{
      if(!matchMedia('(min-width: 769px)').matches)return;
      event.target.closest('[data-play-track],[data-open-result],[data-open][data-list]')?.click();
    });
    cleanup.push(()=>{++playRevision;});

    // Video on/off repaints the now-playing card, here and wherever else it is open.
    const onVideo = () => { if (view.mode === 'app') paint(); };
    window.addEventListener('toolbox:music-video', onVideo);
    cleanup.push(() => window.removeEventListener('toolbox:music-video', onVideo));

    // Highlights follow the player: the playing song, its album or playlist, the sidebar card.
    let last = '';
    cleanup.push(svc.onChange((now) => {
      const sig = `${now.provider}|${now.item?.id}|${now.playing}|${now.context?.id}`;
      if (sig === last || view.mode !== 'app') return;
      last = sig;
      if (document.activeElement?.name !== 'q' || !root.contains(document.activeElement)) paint();
    }));
    // Reload only when the chosen service really changes; other settings (and other tools'
    // settings syncing in the background) must not rebuild the page under the person.
    let lastService = getToolSettings('music').service;
    cleanup.push(onToolSettings('music', (settings) => {
      const next = settings?.service ?? getToolSettings('music').service;
      if (next === lastService) return;
      lastService = next;
      load();
    }));
    try { await load(); if (initialItem) await this.openItem?.(initialItem); } catch (error) { view.mode = 'picker'; view.message = error.message; paint(); }
  },

  destroy() { (this._cleanup || []).forEach(fn => { try { fn(); } catch { /* gone */ } }); this._cleanup = []; this.openItem = null; },
};
