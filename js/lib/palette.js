/* ============================================================
   Command palette.

   One way in, from anywhere: tools, saved work, and the few commands
   that are not tools. It is a navigator, not an assistant — every row
   goes somewhere, and pressing Enter always does the obvious thing.

   Tool ranking is the same engine the Tools page uses, so "png to
   webp" finds the same thing in both places.
   ============================================================ */

import { pushBack, afterBack } from './back-stack.js';
import { showToast } from '../utils.js';
import { TOOLS, CATEGORY_LABELS, BY_ID, popular } from '../registry/index.js';
import { search } from './search.js';
import { track } from './analytics.js';
import { rankForUser, suggestedTools } from './personalization.js';
import * as store from './artifacts.js';
const DEVICE_QUERY_RE = /\d|\b(?:iphone|ipad|macbook|galaxy|pixel|ryzen|rtx|gtx|snapdragon|vs\.?|versus|airpods|watch|laptop|monitor|tv|phone|tablet|gpu|cpu)\b/i;
import { kindLabel } from '../registry/kinds.js';
import { getCurrentUser } from './supabase.js';
import { openAssistant } from './assistant-popup.js';
import { detect, looksLikeData } from './smart-detect.js';
const searchWorkspaceRows = query => import('./workspace-search.js').then(module => module.searchWorkspaceRows(query));
import { morph } from './morph.js';
import { viewportBounds } from './viewport.js';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const COMMANDS = [
  { id: 'cmd-tools', label: 'Browse all tools', hint: 'Every tool, by category', go: () => { window.location.hash = '#tools'; } },
  { id: 'cmd-modules', label: 'Modules', hint: 'Build, install and manage your custom Modules', go: () => { window.location.hash = '#modules'; } },
  { id: 'cmd-saved', label: 'Saved work', hint: 'What you have kept in this browser', go: () => { window.location.hash = '#saved'; } },
  { id: 'cmd-settings', label: 'Settings', hint: 'Preferences, appearance and every tool setting', go: () => import('./settings-ui.js').then(m => m.openSettings()) },
  { id: 'cmd-home', label: 'Home', hint: 'Start again', go: () => { window.location.hash = '#home'; } },
  { id: 'cmd-support', label: 'Support and privacy', hint: 'How Toolbox works, and how to reach a person', go: () => { window.location.hash = '#support'; } },
];

let root = null;
let input = null;
let listEl = null;
let rows = [];
let cursor = 0;
let userNavigated = false;
let open = false;
let returnFocus = null;
/* The palette field is one line, so a paste loses its line breaks. The full
   clipboard text is kept here for detection until the query is edited. */
let pasted = null;
let pastedShown = null;   // what the field showed for it
let pasteNext = false;

function build() {
  root = document.createElement('div');
  root.className = 'pal';
  root.hidden = true;
  root.innerHTML = `
    <div class="pal-scrim" data-close></div>
    <div class="pal-panel" role="dialog" aria-modal="true" aria-label="Search Toolbox">
      <div class="pal-field">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>
        </svg>
        <input type="text" id="pal-input" placeholder="Search Toolbox" autocomplete="off" spellcheck="false" aria-label="Search Toolbox" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list">
        <button type="button" class="pal-close" data-close aria-label="Close search">Esc</button>
      </div>
      <p class="pal-hint"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate · <kbd>Enter</kbd> Open</span><button type="button" class="pal-ask">Ask Assistant <kbd>Ctrl ↵</kbd></button></p>
      <div class="pal-list" id="pal-list" role="listbox"></div>
    </div>`;
  document.body.appendChild(root);
  const fitViewport = () => {
    const viewport = viewportBounds();
    root.style.setProperty('--pal-height', `${viewport.height}px`);
    root.style.top = `${viewport.top}px`;
  };
  window.visualViewport?.addEventListener('resize', fitViewport);
  window.visualViewport?.addEventListener('scroll', fitViewport);
  window.addEventListener('resize', fitViewport);
  // Route changes can originate outside the palette (Assistant handoffs,
  // tool navigation). Do not leave its scrim covering the new page/header.
  window.addEventListener('hashchange', () => close());
  fitViewport();

  input = root.querySelector('#pal-input');
  listEl = root.querySelector('#pal-list');
  input.addEventListener('input', () => {
    if (pasteNext) { pastedShown = input.value; pasteNext = false; }
    else if (pasted != null && input.value !== pastedShown) pasted = null;
    render();
  });
  input.addEventListener('paste', (e) => {
    const t = e.clipboardData?.getData('text');
    if (t && looksLikeData(t)) { pasted = t; pasteNext = true; }
  });
  input.addEventListener('keydown', onKeys);
  root.querySelector('.pal-ask').addEventListener('click', askAssistant);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    const play = e.target.closest('[data-play-idx]');
    if (play) {
      e.stopPropagation();
      play.disabled = true;
      Promise.resolve().then(() => rows[Number(play.dataset.playIdx)]?.play?.()).catch(error => showToast(error.message || 'Could not play this song.', 'error')).finally(() => { play.disabled = false; });
      return;
    }
    const row = e.target.closest('[data-idx]');
    if (row) run(Number(row.dataset.idx));
  });
  root.addEventListener('mousemove', (e) => {
    const row = e.target.closest('[data-idx]');
    if (row && Number(row.dataset.idx) !== cursor) {
      userNavigated = true;
      cursor = Number(row.dataset.idx);
      paintCursor({ scroll: false });
    }
  });
}

export function detectAiIntent(query) {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  const words = q.split(/\s+/);
  
  const promptStarters = [
    'how', 'what', 'why', 'who', 'where', 'when', 'which',
    'can you', 'could you', 'please', 'tell me', 'write', 'create',
    'generate', 'summarize', 'explain', 'convert this', 'analyze',
    'help me', 'solve', 'calculate', 'code a', 'make a', 'fix',
    'translate', 'describe', 'find out', 'build', 'give me'
  ];

  if (promptStarters.some(s => q.startsWith(s))) return true;
  if (q.endsWith('?')) return true;
  if (words.length >= 4) return true;
  return false;
}

/* ---------------- results ---------------- */

const flat = (t) => String(t).replace(/\r?\n/g, ' ').trim();

/** "Open in …" rows for pasted data, one per tool that can take it. */
function detectedRows(text) {
  const hits = detect(text);
  const seen = new Set();
  const out = [];
  for (const h of hits) {
    for (const id of h.tools) {
      const tool = BY_ID.get(id);
      if (!tool || tool.hidden || seen.has(id)) continue;
      seen.add(id);
      out.push({
        key: `data:${id}`,
        group: `Looks like ${h.label}`,
        title: `Open in ${tool.name}`,
        hint: tool.description,
        icon: tool.icon,
        go: () => { store.handOff({ kind: h.kind, text, name: h.label }); window.location.hash = `#${id}`; },
      });
    }
  }
  return out.slice(0, 5);
}

function collect(query) {
  const q = query.trim();

  const saved = store.list();
  const savedRows = (q
    ? saved.filter(m => `${m.name} ${m.kind} ${m.from || ''} ${store.get(m.id)?.text || ''}`.toLowerCase().includes(q.toLowerCase()))
    : saved.slice(0, 3)
  ).slice(0, 6).map(m => ({
    key: `saved:${m.id}`,
    group: 'Saved work',
    title: m.name,
    hint: `${kindLabel(m.kind)}${m.from && BY_ID.has(m.from) ? ` · from ${BY_ID.get(m.from).name}` : ''}`,
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
    go: () => { window.location.hash = `#saved/${m.id}`; },
  }));

  const user = getCurrentUser();
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const availableTools = TOOLS.filter(t => {
    if (t.hidden) return false;
    if (!user && t.account) return false;
    if (!user && isMobile && t.id === 'code-playground') return false;
    if (user && t.id === 'file-drop') return false;
    return true;
  });

  const toolRows = (q
    ? rankForUser(search(q, availableTools, { labels: CATEGORY_LABELS }).results, q).map(r => r.tool)
    : [...suggestedTools(availableTools, 4), ...popular(8)].filter((t, i, all) => all.findIndex(o => o.id === t.id) === i).filter(t => {
        if (!user && t.account) return false;
        if (!user && isMobile && t.id === 'code-playground') return false;
        if (user && t.id === 'file-drop') return false;
        return true;
      })
  ).slice(0, 8).map(t => ({
    key: `tool:${t.id}`,
    toolId: t.id,
    group: q ? 'Tools' : 'Suggested',
    title: t.name,
    badge: t.badge || '',
    hint: t.description,
    icon: t.icon,
    // A tool on another site opens there, from the same keypress or click.
    go: () => { if (t.external) window.open(t.external, '_blank', 'noopener'); else window.location.hash = `#${t.id}`; },
  }));

  const cmdRows = COMMANDS
    .filter(c => !q || c.label.toLowerCase().includes(q.toLowerCase()))
    .map(c => ({ key: c.id, group: 'Go to', title: c.label, hint: c.hint, icon: '', go: c.go }));

  const dataRows = q ? detectedRows(pasted ?? q) : [];
  // Tools come first; saved items, commands, and async settings/devices merge smoothly.
  const words = q.toLowerCase().split(/\s+/);
  const direct = row => q && words.every(w => row.title.toLowerCase().includes(w));
  const extra = [...savedRows, ...cmdRows];
  return [...dataRows, ...toolRows, ...extra.filter(direct), ...extra.filter(row => !direct(row))];
}

/** The same results Spotlight shows, for other search surfaces (the header search). */
export function searchRows(query) { return collect(query); }

/** Device/comparison row for a query that resolves to something in the device
    database (a specific product, or "A vs B"). Resolved async and spliced
    into `rows` once ready, without blocking the rest of the results. */
function deviceRow(hit, mod) {
  return {
    key: `device:${mod.quickResultTitle(hit)}`,
    group: hit.kind === 'compare' ? 'Compare' : 'Specs',
    title: mod.quickResultTitle(hit),
    hint: mod.quickResultHint(hit),
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="7" height="12" rx="1.5"/><rect x="13" y="8" width="7" height="12" rx="1.5"/><path d="M7.5 16v2M16.5 20v2"/></svg>',
    go: () => mod.openQuickResult(hit),
  };
}

let searchGen = 0;

function mergeRowsPreservingSelection(incoming, { prepend = false } = {}) {
  const seen = new Set(rows.map((r) => r.key));
  const unique = incoming.filter((r) => r && !seen.has(r.key));
  if (!unique.length) return;
  const selected = rows[cursor]?.key;
  rows = prepend ? [...unique, ...rows] : [...rows, ...unique];
  cursor = userNavigated ? Math.max(0, rows.findIndex((row) => row.key === selected)) : 0;
  paint();
}

function render() {
  const gen = ++searchGen;
  rows = collect(input.value);
  cursor = 0;
  userNavigated = false;
  listEl.scrollTop = 0;
  paint();

  const q = input.value.trim();
  if (q.length) {
    setTimeout(() => {
      if (gen !== searchGen) return;
      searchWorkspaceRows(q).then(hits => {
        if (gen !== searchGen || !open || !hits.length) return;
        mergeRowsPreservingSelection(hits);
      }).catch(() => {});
      if (q.length >= 2) import('./settings-ui.js').then(m => m.searchSettingsRows(q)).then(hits => {
        if (gen !== searchGen || !open || !hits.length) return;
        mergeRowsPreservingSelection(hits);
      }).catch(() => {});
      if (q.length >= 2) import('./music/search.js').then(m => m.searchMusicLibraryRows(q)).then(hits => {
        if (gen !== searchGen || !open || !hits.length) return;
        const selected = rows[cursor]?.key;
        const words = q.toLowerCase().split(/\s+/);
        const direct = row => words.every(word => row.title.toLowerCase().includes(word));
        rows = [...rows.filter(direct), ...hits, ...rows.filter(row => !direct(row))];
        cursor = userNavigated ? Math.max(0, rows.findIndex(row => row.key === selected)) : 0;
        paint();
      }).catch(() => {});
      if (q.length >= 3 && DEVICE_QUERY_RE.test(q)) import('./devices/quick-search.js').then(mod =>
        mod.quickDeviceLookup(q).then(hit => {
          if (gen !== searchGen || !open || !hit) return;
          mergeRowsPreservingSelection([deviceRow(hit, mod)], { prepend: true });
        })
      ).catch(() => {});
    }, 150);
  }
}

function paint() {
  const top = listEl.scrollTop;
  morph(listEl, paintList, { shape: false });
  listEl.scrollTop = top;
  root.querySelector('.pal-ask').disabled = !input.value.trim();
}

function paintList() {
  if (!rows.length) {
    listEl.innerHTML = `<p class="pal-empty">Nothing matches “${escapeHtml(input.value.trim())}”. Try the job rather than the name — “format json”, “compress photo”.</p>`;
    return;
  }

  let html = '';
  let group = null;
  rows.forEach((row, i) => {
    if (row.group !== group) {
      group = row.group;
      html += `<p class="pal-group">${escapeHtml(group)}</p>`;
    }
    html += `
      <div class="pal-result${row.play ? ' has-play' : ''}"><button class="pal-row" id="pal-option-${i}" data-idx="${i}" role="option" tabindex="-1">
        <span class="pal-icon">${row.icon}</span>
        <span class="pal-text"><strong>${escapeHtml(row.title)}${row.badge === 'Beta' ? ' <span class="beta-badge">Beta</span>' : ''}</strong><em>${escapeHtml(row.hint)}</em></span>
      </button>${row.play ? `<button type="button" class="pal-play" data-play-idx="${i}" aria-label="Play ${escapeHtml(row.title)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button>` : ''}</div>`;
  });
  listEl.innerHTML = html;
  paintCursor({ scroll: false });
}

function paintCursor({ scroll = true } = {}) {
  input.setAttribute('aria-activedescendant', rows.length ? `pal-option-${cursor}` : '');
  for (const el of listEl.querySelectorAll('.pal-row')) {
    const on = Number(el.dataset.idx) === cursor;
    el.classList.toggle('is-cursor', on);
    el.setAttribute('aria-selected', String(on));
    if (on && scroll) el.scrollIntoView({ block: 'nearest' });
  }
}

function run(index) {
  const row = rows[index];
  if (!row) return;
  const query = input.value.trim();
  if (row.toolId) track('search_selected', { query, resultTop: row.toolId });
  close();
  afterBack(() => row.go());
}

function askAssistant() {
  const prompt = input.value.trim();
  if (!prompt) return;
  close();
  afterBack(() => openAssistant({ prompt }));
}

function onKeys(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') userNavigated = true;
  if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); askAssistant(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); cursor = Math.min(cursor + 1, rows.length - 1); paintCursor(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cursor = Math.max(cursor - 1, 0); paintCursor(); }
  else if (e.key === 'Enter') { e.preventDefault(); run(cursor); }
  else if (e.key === 'Escape') { e.preventDefault(); close(); }
}

/* ---------------- open / close ---------------- */

let offBack = null;
export function openPalette(prefill = '', { data = null } = {}) {
  if (!root) build();
  if (!open) { returnFocus = document.activeElement; offBack?.(); offBack = pushBack(() => close()); }
  open = true;
  clearTimeout(root._closeTimer);
  root.classList.remove('is-closing');
  root.inert = false;
  root.hidden = false;
  pasted = data;
  input.value = data != null ? flat(data).slice(0, 500) : prefill;
  pastedShown = input.value;
  render();
  requestAnimationFrame(() => { if (open) input.focus(); });
}

export function close() {
  if (!root || !open) return;
  open = false;
  searchGen++;
  input.value = ''; pasted = null; pastedShown = '';
  if (root.contains(document.activeElement)) {
    document.activeElement.blur();
    if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
  }
  offBack?.(); offBack = null;
  // Fade out, then hide; reopening during the fade cancels it.
  root.classList.add('is-closing');
  root.inert = true;
  clearTimeout(root._closeTimer);
  root._closeTimer = setTimeout(() => { if (!open) root.hidden = true; root.classList.remove('is-closing'); }, 150);
}

export const isOpen = () => open;

export function focusHomeSearch() {
  const input = document.getElementById('home-hero-input');
  if (!input) return false;
  input.scrollIntoView({ block: 'center', behavior: 'smooth' });
  input.focus({ preventScroll: true });
  input.select?.();
  return true;
}

/** The same Spotlight panel on every route and screen size. */
export function openSearch(prefill = '') {
  openPalette(prefill);
}

/** Bind the global shortcut once. */
export function installPalette() {
  let accountId = getCurrentUser()?.id || null;
  window.addEventListener('toolbox:authchange', () => {
    const next = getCurrentUser()?.id || null;
    if (next === accountId) return; // Token/profile refresh must not interrupt typing.
    accountId = next;
    close();
  });
  document.addEventListener('keydown', (e) => {
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)
      || document.activeElement?.isContentEditable;

    // Ctrl/Cmd+K belongs to the Assistant (js/lib/assistant-shortcut.js); `/` is the way into search.
    // A bare slash is the quick way in, but only when not already typing.
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !inField && !open) {
      e.preventDefault();
      openSearch();
    }
  });

  /* Smart paste: pasting a token, JSON, a certificate… anywhere outside a
     tool (or into the home search) offers the tools that can open it. */
  document.addEventListener('paste', (e) => {
    if (open || document.body.classList.contains('in-tool')) return;
    const el = document.activeElement;
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName) || el?.isContentEditable;
    if (inField && el?.id !== 'home-hero-input') return;
    const text = e.clipboardData?.getData('text');
    if (!text || !detect(text).length) return;
    e.preventDefault();
    openPalette('', { data: text });
  });
}
