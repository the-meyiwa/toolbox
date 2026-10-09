/* ============================================================
   TOOLBOX — Music
   Sign in to YouTube Music, Spotify or Apple Music and play your
   own music: search, your playlists, albums and liked songs. What
   plays keeps playing in the mini player across Toolbox, and the
   Assistant can play for you ("play Danse Macabre by Saint-Saëns").
   ============================================================ */

import { music, musicConfig, SERVICES, SERVICE_LABEL } from '../lib/music/service.js';
import { esc } from '../lib/music/util.js';
import { getCurrentUser } from '../lib/supabase.js';
import { getToolSettings, onToolSettings } from '../lib/tool-settings.js';

const NOTE = {
  youtube: 'Your playlists and liked songs. Plays in a small video window.',
  spotify: 'Your playlists, albums and liked songs. Playing needs Premium.',
  apple: 'Your library and Apple\'s picks. Full songs need a subscription.',
};
const LIBRARY_LABEL = { playlists: 'Playlists', albums: 'Albums', songs: 'Liked songs', recent: 'Recently played' };
const KIND_LABEL = { track: 'Song', album: 'Album', playlist: 'Playlist' };

let cleanup = [];

export default {
  async render(container) {
    this.destroy();
    const svc = music();
    const view = { mode: 'loading', service: null, status: null, statuses: {}, config: {}, tab: 'search', kind: 'any', query: '', items: [], detail: null, message: '', busy: false, libraryKind: null };
    container.innerHTML = '<div class="mu" aria-busy="true"><div class="mu-shell"></div></div>';
    const shell = container.querySelector('.mu-shell');

    const say = (message) => { view.message = message; paint(); };
    const safely = async (fn) => {
      view.busy = true; view.message = ''; paint();
      try { await fn(); } catch (error) { view.message = error.message || 'Something went wrong.'; }
      finally { view.busy = false; paint(); }
    };

    async function load() {
      view.config = await musicConfig();
      view.statuses = await svc.statuses();
      const picked = await svc.resolve({ preview: false });
      const chosen = getToolSettings('music').service;
      if (picked && (SERVICES.includes(chosen) || picked.status.connected)) {
        view.service = picked.id; view.status = picked.status; view.mode = 'player';
        view.libraryKind ||= svc.providers[picked.id].libraryKinds[0] || null;
      } else view.mode = view.mode === 'preview' ? 'preview' : 'picker';
      paint();
    }

    /* -------- picker: the three services -------- */
    function pickerHtml() {
      const signedIn = !!getCurrentUser();
      const google = view.statuses.youtube?.googleEmail;
      const cards = SERVICES.map(id => {
        const s = view.statuses[id] || {};
        const ready = id === 'youtube' ? (view.config.youtube?.connect || view.config.youtube?.search) : id === 'spotify' ? !!view.config.spotify?.clientId : !!view.config.apple?.ready;
        let action = s.connected ? 'Open' : 'Connect';
        let hint = NOTE[id];
        if (id === 'youtube' && !s.connected) {
          if (google && view.config.youtube?.connect) action = `Continue as ${google}`;
          else if (!signedIn) { action = view.config.youtube?.search ? 'Use without an account' : 'Sign in to Toolbox first'; hint = 'Sign in to Toolbox to bring your playlists and liked songs.'; }
        }
        return `<li class="mu-card${s.connected ? ' is-connected' : ''}" data-service="${id}">
          <span class="mu-card-mark mu-mark-${id}" aria-hidden="true">${SERVICE_LABEL[id].split(' ').map(w => w[0]).join('')}</span>
          <span class="mu-card-copy"><strong>${SERVICE_LABEL[id]}</strong><small>${esc(s.connected ? `Connected${s.account ? ` as ${s.account}` : ''}` : hint)}</small></span>
          <button type="button" class="btn ${s.connected ? 'btn-secondary' : 'btn-primary'} btn-sm" data-connect="${id}" ${ready && (signedIn || id !== 'youtube' || view.config.youtube?.search) ? '' : 'disabled'}>${esc(ready ? action : 'Not set up here yet')}</button>
        </li>`;
      }).join('');
      return `<header class="mu-head"><p class="mu-sub">Choose where your music lives. You can switch any time.</p></header>
        <ul class="mu-cards" role="list">${cards}</ul>
        <p class="mu-alt"><button type="button" class="mu-link" data-preview>Or play 30-second previews without an account</button></p>`;
    }

    /* -------- player: search and library -------- */
    function rowHtml(item, i) {
      return `<li class="mu-row" data-index="${i}">
        <button type="button" class="mu-row-main" data-open="${i}" aria-label="${esc(`${item.kind === 'track' ? 'Play' : 'Open'} ${item.title}`)}">
          <span class="mu-art">${item.artwork ? `<img src="${esc(item.artwork)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>
          <span class="mu-row-text"><strong>${esc(item.title)}</strong><small>${esc([KIND_LABEL[item.kind], item.artist, item.count ? `${item.count} songs` : ''].filter(Boolean).join(' · '))}</small></span>
        </button>
        <button type="button" class="btn btn-ghost btn-sm mu-play" data-play="${i}" aria-label="Play ${esc(item.title)}">Play</button>
      </li>`;
    }

    function playerHtml() {
      const id = view.service;
      const p = svc.providers[id];
      const preview = id === 'preview';
      const s = view.status || {};
      const switcher = SERVICES.filter(x => view.statuses[x]?.connected || x === id).map(x => `<button type="button" role="tab" aria-selected="${x === id}" data-switch="${x}">${SERVICE_LABEL[x]}</button>`).join('');
      const banner = preview ? '<p class="mu-banner">Previews play 30 seconds of each song. <button type="button" class="mu-link" data-picker>Connect a service</button> for whole songs and your library.</p>'
        : id === 'youtube' && !s.connected ? `<p class="mu-banner">${getCurrentUser() ? `Bring your playlists and liked songs. <button type="button" class="mu-link" data-connect="youtube">${view.statuses.youtube?.googleEmail ? `Continue as ${esc(view.statuses.youtube.googleEmail)}` : 'Connect YouTube'}</button>` : 'Sign in to Toolbox to bring your playlists and liked songs.'}</p>`
          : id === 'spotify' && s.premium === false ? '<p class="mu-banner">Your Spotify account is not Premium, so songs cannot play here. Search and your library still work.</p>' : '';
      const kinds = (preview ? ['track'] : ['any', 'track', 'album', 'playlist']).map(k => `<button type="button" role="radio" aria-checked="${view.kind === k || preview}" data-kind="${k}">${k === 'any' ? 'All' : `${KIND_LABEL[k]}s`}</button>`).join('');
      const libraryTabs = !preview && s.connected ? p.libraryKinds.map(k => `<button type="button" role="tab" aria-selected="${view.tab === 'library' && view.libraryKind === k}" data-library="${k}">${LIBRARY_LABEL[k]}</button>`).join('') : '';
      const detail = view.detail;
      const list = view.items.length ? `<ul class="mu-list" role="list">${view.items.map(rowHtml).join('')}</ul>`
        : `<p class="mu-empty">${view.busy ? 'Loading…' : view.tab === 'library' ? 'Nothing here yet.' : 'Search for a song, album or playlist.'}</p>`;
      return `<header class="mu-head mu-head-row">
          ${preview ? '' : `<div class="mu-switch" role="tablist" aria-label="Service">${switcher}</div>`}
          <button type="button" class="mu-link mu-change" data-picker>${preview ? 'Services' : 'Change service'}</button>
        </header>
        ${banner}
        <nav class="mu-tabs" role="tablist"><button type="button" role="tab" aria-selected="${view.tab === 'search'}" data-tab="search">Search</button>${libraryTabs}</nav>
        ${view.tab === 'search' && !detail ? `<form class="mu-search" role="search"><input type="search" class="tool-input" name="q" placeholder="${preview ? 'Search songs' : 'Songs, albums, artists, playlists'}" value="${esc(view.query)}" autocomplete="off" enterkeyhint="search"><button class="btn btn-primary" type="submit">Search</button></form>
        <div class="mu-kinds" role="radiogroup" aria-label="Show">${kinds}</div>` : ''}
        ${detail ? `<div class="mu-detail"><button type="button" class="mu-link" data-back>← Back</button>
          <div class="mu-detail-head"><span class="mu-art mu-art-lg">${detail.item.artwork ? `<img src="${esc(detail.item.artwork)}" alt="" referrerpolicy="no-referrer">` : ''}</span>
          <span><small>${KIND_LABEL[detail.item.kind]}</small><strong>${esc(detail.item.title)}</strong><small>${esc(detail.item.artist || '')}</small>
          <button type="button" class="btn btn-primary btn-sm" data-play-detail>Play</button></span></div></div>` : ''}
        <p class="mu-message" role="status">${esc(view.message)}</p>
        ${list}`;
    }

    function paint() {
      const root = container.querySelector('.mu');
      if (!root) return;
      root.setAttribute('aria-busy', String(view.busy || view.mode === 'loading'));
      const focus = document.activeElement?.name === 'q' ? document.activeElement.selectionStart : null;
      shell.innerHTML = view.mode === 'loading' ? '<p class="mu-empty">Loading Music…</p>' : view.mode === 'picker' ? pickerHtml() : playerHtml();
      if (view.mode === 'picker') shell.insertAdjacentHTML('beforeend', `<p class="mu-message" role="status">${esc(view.message)}</p>`);
      if (focus != null) { const q = shell.querySelector('input[name="q"]'); q?.focus(); q?.setSelectionRange(focus, focus); }
    }

    async function runSearch() {
      if (!view.query.trim()) return;
      view.detail = null;
      await safely(async () => {
        const { items } = await svc.search(view.query, { kind: view.service === 'preview' ? 'track' : view.kind, limit: 12, service: view.service });
        view.items = items;
        if (!items.length) view.message = `Nothing matched "${view.query}".`;
      });
    }

    async function openLibrary(kind) {
      view.tab = 'library'; view.libraryKind = kind; view.detail = null; view.items = [];
      await safely(async () => { view.items = (await svc.library(kind, { service: view.service })).items; });
    }

    async function play(target) {
      await safely(async () => { await svc.play(target); });
    }

    const warm = (e) => { if (e.target.closest?.('[data-connect="apple"]')) svc.providers.apple.warm?.(); };
    for (const type of ['pointerover', 'focusin', 'touchstart']) shell.addEventListener(type, warm, { passive: true });

    shell.addEventListener('submit', (e) => {
      e.preventDefault();
      view.query = new FormData(e.target).get('q') || '';
      runSearch();
    });
    shell.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      const d = t.dataset;
      if (d.connect) {
        const id = d.connect;
        const s = view.statuses[id] || {};
        if (s.connected) { await svc.choose(id); await load(); return; }
        if (id === 'youtube' && !getCurrentUser()) { await svc.choose('youtube'); await load(); return; }
        await safely(async () => { await svc.connect(id); });
        await load();
        return;
      }
      if (d.preview != null) { view.mode = 'player'; view.service = 'preview'; view.status = { connected: true, preview: true }; view.items = []; view.tab = 'search'; paint(); return; }
      if (d.picker != null) { view.mode = 'picker'; view.message = ''; view.statuses = await svc.statuses(); paint(); return; }
      if (d.switch) { await svc.choose(d.switch); view.items = []; view.detail = null; view.tab = 'search'; view.libraryKind = null; await load(); return; }
      if (d.tab) { view.tab = 'search'; view.detail = null; view.items = []; paint(); return; }
      if (d.library) { openLibrary(d.library); return; }
      if (d.kind) { view.kind = d.kind; paint(); if (view.query) runSearch(); return; }
      if (d.back != null) { const back = view.detail?.back || []; view.detail = null; view.items = back; paint(); return; }
      if (d.playDetail != null && view.detail) { play(view.detail.item); return; }
      const index = d.play ?? d.open;
      if (index != null) {
        const item = view.items[Number(index)];
        if (!item) return;
        if (d.play != null || item.kind === 'track') {
          // A song from a list plays with what follows it, like any music app.
          play(item.kind === 'track' && view.detail ? view.items.slice(Number(index)) : item);
          return;
        }
        const back = view.items;
        await safely(async () => { view.items = await svc.tracks(item); view.detail = { item, back }; });
      }
    });

    cleanup.push(onToolSettings('music', () => { if (view.mode !== 'loading') load(); }));
    try { await load(); } catch (error) { view.mode = 'picker'; say(error.message); }
  },

  destroy() { cleanup.forEach(fn => { try { fn(); } catch { /* gone */ } }); cleanup = []; },
};
