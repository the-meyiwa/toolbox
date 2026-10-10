/* ============================================================
   TOOLBOX — Quick start (the window)

   Shown when Toolbox opens (unless the person turns that off), from
   the Guide button in the header, and with ? anywhere (inside a tool,
   ? opens that tool's own guide).

   Two halves: the Quick start (chapters, each with an animated scene
   of the real interface, worked examples and the shortcuts) and Tool
   guides (every tool in the catalogue, searchable, each with an
   animated demo and a full guide written from the registry).

     openQuickStart({ tool, chapter })   showQuickStartAtLaunch()
     installQuickStart()                 (header button and the ? key)
   ============================================================ */

import { CHAPTERS as ALL_CHAPTERS, EXAMPLES as ALL_EXAMPLES, SHORTCUTS, toolGuide } from './content.js';
import { icon } from '../icons.js';
import { pushBack } from '../back-stack.js';

const STARTUP_KEY = 'toolbox_quickstart_startup';     // 'off' to stop showing at launch
const SEEN_KEY = 'toolbox_quickstart_seen';           // this session already saw it
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get: (k, area = 'local') => { try { return (area === 'local' ? localStorage : sessionStorage).getItem(k); } catch { return null; } },
  set: (k, v, area = 'local') => { try { (area === 'local' ? localStorage : sessionStorage).setItem(k, v); } catch { /* private */ } },
};
export const showsAtStartup = () => store.get(STARTUP_KEY) !== 'off';
export function setShowAtStartup(on) { store.set(STARTUP_KEY, on ? 'on' : 'off'); }

let current = null;

/* ---------------- scenes: the interface, animated ---------------- */

const cursor = (cls = '') => `<span class="qs-cursor ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="currentColor" stroke="var(--surface)" stroke-width="1.4" stroke-linejoin="round"/></svg></span>`;

function scene(id, ctx) {
  const tiles = ctx.tools.slice(0, 12);
  switch (id) {
    case 'welcome':
      return `<div class="qs-sc qs-sc-welcome">
        <div class="qs-tiles">${tiles.map((t, i) => `<span class="qs-tile" style="--i:${i}"><span class="qs-tile-ico">${t.icon || ''}</span><small>${esc(t.name)}</small></span>`).join('')}</div>
        <span class="qs-mark">${icon('grid')}</span>
      </div>`;
    case 'find':
      return `<div class="qs-sc qs-sc-find">
        <div class="qs-search"><span class="qs-search-ico">${icon('search')}</span><span class="qs-type" data-text="shrink a pdf"></span><kbd>/</kbd></div>
        <div class="qs-results">${[['Repair & shrink', 'In the PDF viewer · makes PDFs smaller'], ['Compress', 'In Files · right-click any file or folder'], ['Image Compressor', 'In the picture viewer']].map(([a, b], i) => `<div class="qs-result" style="--i:${i}"><span class="qs-result-ico">${icon(i === 1 ? 'folder' : 'file')}</span><span><strong>${a}</strong><small>${b}</small></span></div>`).join('')}</div>
        ${cursor('qs-cursor-find')}
      </div>`;
    case 'files':
      return `<div class="qs-sc qs-sc-files">
        <div class="qs-win"><div class="qs-win-bar"><i></i><i></i><i></i><span>Files</span></div>
          <div class="qs-files">${['Report.pdf', 'Budget.xlsx', 'Brief.docx', 'Holiday.jpg', 'Notes.md', 'Song.mp3'].map((n, i) => `<span class="qs-file" style="--i:${i}"><span class="qs-file-ico k-${n.split('.').pop()}">${n.split('.').pop().toUpperCase()}</span><small>${n}</small></span>`).join('')}
            <span class="qs-file qs-file-drop"><span class="qs-file-ico k-png">PNG</span><small>Sunset.png</small></span></div></div>
        <div class="qs-zoom"><div class="qs-zoom-pic"></div><span>Sunset.png</span></div>
        ${cursor('qs-cursor-files')}
      </div>`;
    case 'viewer':
      return `<div class="qs-sc qs-sc-viewer">
        <div class="qs-win"><div class="qs-win-bar qs-menus"><span>File</span><span class="is-on">Edit</span><span>Tools</span><span>View</span></div>
          <div class="qs-vbody"><div class="qs-vpic"></div>
            <div class="qs-vside"><strong>Details</strong>${[['Size', '2.4 MB'], ['Dimensions', '4000 × 3000'], ['Type', 'image/jpeg']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}
              <div class="qs-vtray"><strong>Result ready</strong><div><span>Sunset-compressed.webp</span><b>−91%</b></div></div></div></div></div>
        <div class="qs-dropmenu">${['Copy image', 'Compress…', 'Convert…', 'Resize…', 'Crop…'].map((n, i) => `<span class="${i === 1 ? 'is-hit' : ''}">${n}</span>`).join('')}</div>
        ${cursor('qs-cursor-viewer')}
      </div>`;
    case 'assistant':
      return `<div class="qs-sc qs-sc-assistant">
        <div class="qs-doc"><b></b><i></i><i></i><i></i><i class="short"></i><b></b><i></i><i></i></div>
        <div class="qs-ans"><small>When is it due?</small><span>The report is due on <b>14 March</b>, with a draft by the 1st.</span></div>
        <div class="qs-mini"><span class="qs-mini-ico">${icon('sparkle')}</span><span class="qs-type" data-text="When is it due?"></span><span class="qs-mini-send">${icon('arrow-up')}</span></div>
      </div>`;
    case 'together':
      return `<div class="qs-sc qs-sc-together">
        ${[['image', 'Picture'], ['collapse', 'Compress'], ['file', 'Make PDF'], ['folder', 'Files']].map(([ic, n], i) => `<span class="qs-node" style="--i:${i}"><span>${icon(ic)}</span><small>${n}</small></span>`).join('<span class="qs-link"></span>')}
        <span class="qs-traveller">${icon('file')}</span>
      </div>`;
    case 'learn':
      return `<div class="qs-sc qs-sc-learn">
        <div class="qs-course"><span class="qs-course-ico">${ctx.learnIcon || icon('bookmark')}</span><span><strong>Biology · Cell structure</strong><small>Lesson 3 of 8</small></span><span class="qs-course-bar"><i></i></span></div>
        <div class="qs-quiz"><small>Practice question</small><strong>Which part of the cell makes energy?</strong>
          ${['Nucleus', 'Mitochondrion', 'Ribosome'].map((o, i) => `<span class="qs-opt${i === 1 ? ' is-right' : ''}" style="--i:${i}"><i>${'ABC'[i]}</i>${o}${i === 1 ? `<b>${icon('check')}</b>` : ''}</span>`).join('')}</div>
        <div class="qs-streak">${icon('sparkle')}<span>Study plan: 20 min a day · exam in 6 weeks</span></div>
        ${cursor('qs-cursor-learn')}
      </div>`;
    case 'keys':
      return `<div class="qs-sc qs-sc-keys">${['/', 'Ctrl', 'K', '?', 'Space', 'E', 'I', 'F', '←', '→'].map((k, i) => `<kbd class="qs-key" style="--i:${i}">${esc(k)}</kbd>`).join('')}</div>`;
    case 'ready':
      return `<div class="qs-sc qs-sc-ready"><svg class="qs-tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>${Array.from({ length: 14 }, (_, i) => `<i class="qs-spark" style="--i:${i}"></i>`).join('')}</div>`;
    case 'examples':
    default:
      return '';
  }
}

/** A tool's own demo: what goes in, the tool at work, what comes out. */
const demoScene = (tool, g) => `<div class="qs-sc qs-sc-demo">
  <span class="qs-chip qs-in">${icon('file')}<span>${esc(g.demo.input)}</span></span>
  <span class="qs-flow"><i></i><i></i><i></i></span>
  <span class="qs-tool"><span class="qs-tool-ring"></span><span class="qs-tool-ico">${tool.icon || icon('grid')}</span><small>${esc(tool.name)}</small></span>
  <span class="qs-flow"><i></i><i></i><i></i></span>
  <span class="qs-chip qs-out">${icon('check')}<span>${esc(g.demo.output)}</span></span>
</div>`;

/* ---------------- the window ---------------- */

export async function openQuickStart({ tool = null, chapter = 0, fromLaunch = false } = {}) {
  if (typeof document === 'undefined') return null;
  if (current) { current.go({ tool, chapter }); return current; }
  const R = await import('../../registry/index.js');
  // Only what this person can use: tools folded into the viewers (hidden) and private tools
  // they have no access to are left out, and so are the chapters and ideas that need them.
  const usable = (t) => !!t && !t.hidden && R.canUseTool(t);
  const visible = R.TOOLS.filter(usable);
  const usableId = (id) => id === 'files' || usable(R.BY_ID.get(id));
  const CHAPTERS = ALL_CHAPTERS.filter((c) => !c.tool || usableId(c.tool));
  const EXAMPLES = ALL_EXAMPLES.filter((e) => usableId(e.tool));
  const popular = (R.popular ? R.popular(24) : visible).filter(usable).slice(0, 12);
  const categoryLabel = (c) => R.CATEGORY_LABELS[c] || c;
  const groups = R.CATEGORIES.map((c) => ({ id: c.id, label: c.label, tools: visible.filter((t) => t.category === c.id).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.tools.length);
  const ctx = { tools: popular, learnIcon: R.BY_ID.get('korelearn')?.icon };

  const root = document.createElement('div');
  root.className = 'qs';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Quick start');
  root.innerHTML = `
    <header class="qs-top">
      <span class="qs-brand">${icon('sparkle')}<strong>Guide</strong></span>
      <nav class="qs-tabs" role="tablist" aria-label="Guide">
        <button type="button" role="tab" data-tab="start" aria-selected="true">Quick start</button>
        <button type="button" role="tab" data-tab="tools" aria-selected="false">Tool guides <small>${visible.length}</small></button>
      </nav>
      <button type="button" class="qs-x" data-qs="close" aria-label="Close the guide" title="Close (Esc)">${icon('x')}</button>
    </header>
    <div class="qs-body">
      <aside class="qs-rail" data-rail></aside>
      <main class="qs-main" data-main tabindex="-1"></main>
    </div>
    <footer class="qs-foot">
      <label class="qs-startup"><input type="checkbox" ${showsAtStartup() ? 'checked' : ''}><span>Show when Toolbox opens</span></label>
      <span class="qs-dots" data-dots></span>
      <span class="qs-nav">
        <button type="button" class="btn btn-secondary btn-sm" data-qs="prev">Back</button>
        <button type="button" class="btn btn-primary btn-sm" data-qs="next">Next</button>
      </span>
    </footer>`;
  // On desktop the guide is a window over the page; the page behind dims and a click on it closes the guide.
  const scrim = document.createElement('div');
  scrim.className = 'qs-scrim';
  scrim.addEventListener('click', () => close());
  document.body.append(scrim, root);
  document.documentElement.classList.add('qs-open');
  requestAnimationFrame(() => { root.classList.add('is-open'); scrim.classList.add('is-open'); });

  const $ = (s) => root.querySelector(s);
  const rail = $('[data-rail]'), main = $('[data-main]'), dots = $('[data-dots]');
  const state = { tab: 'start', chapter: 0, tool: null, query: '', example: null, listOnly: false };

  /* ----- quick start ----- */
  const paintStartRail = () => {
    rail.innerHTML = `<ol class="qs-chapters">${CHAPTERS.map((c, i) => `<li><button type="button" data-chapter="${i}" class="${i === state.chapter ? 'is-on' : ''} ${i < state.chapter ? 'is-done' : ''}"><span class="qs-num">${i < state.chapter ? icon('check') : i + 1}</span><span><small>${esc(c.kicker)}</small>${esc(c.title)}</span></button></li>`).join('')}</ol>`;
  };
  const paintChapter = () => {
    const c = CHAPTERS[state.chapter];
    let body = '';
    if (c.id === 'examples') {
      const ex = state.example && EXAMPLES.find((e) => e.id === state.example);
      body = ex ? `<div class="qs-example">
          <button type="button" class="qs-back" data-example="">${icon('arrow-left')}<span>All ideas</span></button>
          <h3>${esc(ex.title)}</h3>
          <ol class="qs-steps">${ex.steps.map((s, i) => `<li style="--i:${i}"><span class="qs-step-n">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol>
          <button type="button" class="btn btn-primary" data-try="${esc(ex.tool)}">${icon('play')}<span>Try it now</span></button>
        </div>`
        : `<div class="qs-cards">${EXAMPLES.map((e, i) => `<button type="button" class="qs-card" style="--i:${i}" data-example="${e.id}"><small>${esc(e.tags.join(' · '))}</small><strong>${esc(e.title)}</strong><span>${e.steps.length} steps ${icon('arrow-right')}</span></button>`).join('')}</div>`;
    } else if (c.id === 'keys') {
      body = `<dl class="qs-keys">${SHORTCUTS.map(([k, v], i) => `<div style="--i:${i}"><dt>${k.split(' + ').map((x) => `<kbd>${esc(x)}</kbd>`).join(' + ')}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    } else if (c.points) {
      body = `<ul class="qs-points">${c.points.map(([h, t], i) => `<li style="--i:${i}"><span class="qs-point-ico">${icon('check')}</span><span><strong>${esc(h)}</strong>${esc(t)}</span></li>`).join('')}</ul>`;
    }
    if (c.cta) body += `<div class="qs-ready-actions qs-cta"><button type="button" class="btn btn-primary" data-try="${esc(c.tool)}">${icon(c.ctaIcon || 'arrow-right')}<span>${esc(c.cta)}</span></button></div>`;
    if (c.id === 'ready') body = `<div class="qs-ready-actions">
        <button type="button" class="btn btn-primary" data-qs="close">Start using Toolbox</button>
        <button type="button" class="btn btn-secondary" data-tab-go="tools">Browse the tool guides</button></div>`;
    const sc = scene(c.scene, ctx);
    main.innerHTML = `<article class="qs-chapter qs-ch-${c.id}" data-chapter-id="${c.id}">
      ${sc ? `<div class="qs-stage">${sc}</div>` : ''}
      <div class="qs-copy"><small class="qs-kicker">${esc(c.kicker)}</small><h2>${esc(c.title)}</h2><p class="qs-lead">${esc(c.lead)}</p>${body}</div>
    </article>`;
    typeIn(main);
    dots.innerHTML = CHAPTERS.map((_, i) => `<i class="${i === state.chapter ? 'is-on' : ''}"></i>`).join('');
    $('[data-qs="prev"]').disabled = state.chapter === 0;
    $('[data-qs="next"]').textContent = state.chapter === CHAPTERS.length - 1 ? 'Done' : 'Next';
    main.scrollTop = 0;
  };

  /* ----- tool guides ----- */
  const matches = (t) => {
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    return [t.name, t.description, ...(t.keywords || []), ...(t.intents || []), ...(t.synonyms || [])].join(' ').toLowerCase().includes(q);
  };
  const paintToolRail = () => {
    const keepFocus = document.activeElement?.matches?.('.qs-find input');
    const html = groups.map((g) => {
      const ts = g.tools.filter(matches);
      return ts.length ? `<section><h4>${esc(g.label)} <small>${ts.length}</small></h4>${ts.map((t) => `<button type="button" data-tool="${t.id}" class="${state.tool === t.id ? 'is-on' : ''}"><span class="qs-ti">${t.icon || ''}</span><span>${esc(t.name)}</span></button>`).join('')}</section>` : '';
    }).join('');
    rail.innerHTML = `<label class="qs-find">${icon('search')}<input type="search" placeholder="Find a tool’s guide" value="${esc(state.query)}" aria-label="Find a tool’s guide"></label>
      <div class="qs-toollist">${html || '<p class="qs-none">No tool matches that.</p>'}</div>`;
    if (keepFocus) { const i = rail.querySelector('.qs-find input'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  const paintToolGuide = () => {
    const tool = R.BY_ID.get(state.tool) || visible[0];
    state.tool = tool.id;
    const related = (tool.related || []).map((id) => R.BY_ID.get(id)).filter((t) => t && !t.hidden);
    const g = toolGuide(tool, { categoryLabel, related: related.map((t) => t.id) });
    main.innerHTML = `<article class="qs-guide">
      <button type="button" class="qs-back qs-back-list" data-list>${icon('arrow-left')}<span>All tools</span></button>
      <header class="qs-guide-head"><span class="qs-guide-ico">${tool.icon || ''}</span><div><small>${esc(g.category)}</small><h2>${esc(g.name)}</h2><p>${esc(g.summary)}</p></div>
        <button type="button" class="btn btn-primary" data-try="${esc(tool.id)}">${icon(tool.external ? 'external' : 'play')}<span>Open ${esc(g.name)}</span></button></header>
      <div class="qs-stage qs-stage-demo">${demoScene(tool, g)}</div>
      ${g.takes || g.makes ? `<dl class="qs-io">${g.takes ? `<div><dt>Takes</dt><dd>${esc(g.takes)}</dd></div>` : ''}${g.makes ? `<div><dt>Makes</dt><dd>${esc(g.makes)}</dd></div>` : ''}</dl>` : ''}
      <section><h3>How to use it</h3><ol class="qs-steps">${g.steps.map((s, i) => `<li style="--i:${i}"><span class="qs-step-n">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol></section>
      ${g.goodFor.length ? `<section><h3>Good for</h3><ul class="qs-tags">${g.goodFor.map((x, i) => `<li style="--i:${i}">${esc(x)}</li>`).join('')}</ul></section>` : ''}
      ${g.ask.length ? `<section><h3>Or just ask the Assistant</h3><ul class="qs-asks">${g.ask.map((x) => `<li>${icon('sparkle')}<span>${esc(x)}</span></li>`).join('')}</ul></section>` : ''}
      ${related.length ? `<section><h3>Works well with</h3><div class="qs-related">${related.map((t) => `<button type="button" data-tool="${t.id}"><span class="qs-ti">${t.icon || ''}</span><span>${esc(t.name)}</span></button>`).join('')}</div></section>` : ''}
      ${g.aka.length ? `<section><h3>Also known as</h3><p class="qs-aka">${g.aka.map(esc).join(' · ')}</p></section>` : ''}
      <section><h3>Tips</h3><ul class="qs-tips">${g.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
    </article>`;
    main.scrollTop = 0;
    rail.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('is-on', b.dataset.tool === tool.id));
  };

  const paint = () => {
    root.dataset.tab = state.tab;
    root.classList.toggle('is-list', state.tab === 'tools' && state.listOnly);
    root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
    if (state.tab === 'start') { paintStartRail(); paintChapter(); } else { paintToolRail(); paintToolGuide(); }
  };

  const go = ({ tool: t = null, chapter: c = null } = {}) => {
    if (t && R.BY_ID.get(t)) { state.tab = 'tools'; state.tool = t; state.listOnly = false; }
    else if (c != null) { state.tab = 'start'; state.chapter = Math.max(0, Math.min(CHAPTERS.length - 1, c)); }
    paint();
  };

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button, [data-example]');
    if (!b) return;
    if (b.dataset.qs === 'close') close();
    else if (b.dataset.qs === 'next') { if (state.chapter >= CHAPTERS.length - 1) close(); else { state.chapter++; state.example = null; paint(); } }
    else if (b.dataset.qs === 'prev') { if (state.chapter > 0) { state.chapter--; state.example = null; paint(); } }
    else if (b.dataset.tab || b.dataset.tabGo) { state.tab = b.dataset.tab || b.dataset.tabGo; state.listOnly = state.tab === 'tools' && matchMedia('(max-width: 768px)').matches && !state.tool; paint(); }
    else if (b.dataset.chapter != null) { state.chapter = Number(b.dataset.chapter); state.example = null; paint(); }
    else if (b.dataset.example != null) { state.example = b.dataset.example || null; paintChapter(); }
    else if (b.dataset.tool) { state.tool = b.dataset.tool; state.listOnly = false; root.classList.remove('is-list'); paintToolGuide(); holdListBack(); }
    else if (b.hasAttribute('data-list')) { state.listOnly = true; root.classList.add('is-list'); dropListBack(); }
    else if (b.dataset.try) {
      const id = b.dataset.try, t = R.BY_ID.get(id);
      // An outside service (KoreLearn) opens in its own tab and the guide stays put.
      if (t?.external) { window.open(t.external, '_blank', 'noopener'); return; }
      close(); location.hash = id === 'files' ? '#files' : `#${id}`;
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.matches('.qs-find input')) { state.query = e.target.value; paintToolRail(); }
    if (e.target.matches('.qs-startup input')) setShowAtStartup(e.target.checked);
  });
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.target.closest?.('input, textarea')) return;
    if (state.tab === 'start' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault(); e.stopPropagation();
      root.querySelector(`[data-qs="${e.key === 'ArrowRight' ? 'next' : 'prev'}"]`)?.click();
    }
  };
  document.addEventListener('keydown', keys, true);
  let dropBack = pushBack(() => { dropBack = null; close(); });
  // On a phone a tool's guide sits over the list of tools: Back returns to the list first.
  let listBack = null;
  const narrow = () => matchMedia('(max-width: 768px)').matches;
  function holdListBack() { if (narrow() && !listBack) listBack = pushBack(() => { listBack = null; state.listOnly = true; root.classList.add('is-list'); }); }
  function dropListBack() { if (listBack) { const d = listBack; listBack = null; d(); } }

  function close() {
    if (!root.isConnected) return;
    dropListBack();
    document.removeEventListener('keydown', keys, true);
    root.classList.remove('is-open');
    root.classList.add('is-leaving');
    scrim.classList.remove('is-open');
    document.documentElement.classList.remove('qs-open');
    setTimeout(() => { root.remove(); scrim.remove(); }, 160);
    if (dropBack) { const d = dropBack; dropBack = null; d(); }
    current = null;
  }

  if (fromLaunch) store.set(SEEN_KEY, '1', 'session');
  current = { close, go, root };
  go({ tool, chapter });
  main.focus({ preventScroll: true });
  return current;
}

/** Typewriter text for the scenes (the CSS cursor blinks after it). */
function typeIn(scope) {
  scope.querySelectorAll('.qs-type[data-text]').forEach((el) => {
    const text = el.dataset.text;
    if (matchMedia?.('(prefers-reduced-motion: reduce)').matches) { el.textContent = text; return; }
    let i = 0;
    const tick = () => { if (!el.isConnected) return; el.textContent = text.slice(0, ++i); if (i < text.length) setTimeout(tick, 70 + Math.random() * 60); };
    setTimeout(tick, 600);
  });
}

/** At launch: shown once a session, unless turned off (and never to automated browsers). */
export function showQuickStartAtLaunch() {
  if (typeof window === 'undefined' || !showsAtStartup()) return false;
  const forced = /[?&]guide\b/.test(location.search);
  if (!forced && (store.get(SEEN_KEY, 'session') || navigator.webdriver)) return false;
  openQuickStart({ fromLaunch: true });
  return true;
}

/** The Guide button in the header and the ? key. */
export function installQuickStart() {
  if (typeof document === 'undefined' || window.__toolboxQuickStart) return;
  window.__toolboxQuickStart = true;
  const actions = document.getElementById('header-actions');
  if (actions && !actions.querySelector('[data-guide]')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-icon header-guide-btn';
    b.dataset.guide = '';
    b.title = 'Guide (?)';
    b.setAttribute('aria-label', 'Open the guide');
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.6 9.2a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17.2h.01"/></svg>';
    b.addEventListener('click', () => openQuickStart({ tool: inTool() }));
    actions.insertBefore(b, actions.querySelector('.theme-toggle') || actions.firstChild);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || current) return;
    if (e.target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor')) return;
    if (document.querySelector('.custom-dialog-backdrop, .fv, #toolbox-context-menu')) return;
    e.preventDefault();
    openQuickStart({ tool: inTool() });
  });
}
const inTool = () => (document.body.dataset.toolId && document.body.dataset.toolId !== 'assistant' ? document.body.dataset.toolId : null);
