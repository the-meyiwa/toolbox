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
import { sceneHtml as scene, demoHtml as demoScene, playScene } from './scenes.js';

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

export async function openQuickStart({ tool = null, chapter = 0, fromLaunch = false } = {}) {
  if (typeof document === 'undefined') return null;
  if (current) { current.go({ tool, chapter }); return current; }
  const R = await import('../../registry/index.js');
  // Only what this person can use: tools folded into the viewers (hidden) and private tools
  // they have no access to are left out, and so are the chapters and ideas that need them.
  const usable = (t) => !!t && !t.hidden && R.canUseTool(t);
  const visible = R.TOOLS.filter(usable);
  const usableId = (id) => id === 'files' || usable(R.BY_ID.get(id));
  const CHAPTERS = ALL_CHAPTERS.filter((c) => (!c.tool || usableId(c.tool)) && !(innerWidth <= 768 && c.id === 'keys'));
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

  let playingScene = null, sceneObserver = null, sceneVisible = true;
  const stopScene = () => { sceneObserver?.disconnect(); sceneObserver = null; playingScene?.stop(); playingScene = null; };
  const startScene = (id) => {
    const stage = main.querySelector('.qs-stage'); if (!stage) return;
    stage.dataset.scene = id;
    sceneVisible = true;
    playingScene = playScene(stage, id);
    if (typeof IntersectionObserver === 'function') {
      sceneObserver = new IntersectionObserver(([entry]) => { sceneVisible = entry.isIntersecting; if (sceneVisible && !document.hidden) playingScene?.play(); else playingScene?.pause(); }, { root: main });
      sceneObserver.observe(stage);
    }
  };
  const sceneVisibility = () => document.hidden || !sceneVisible ? playingScene?.pause() : playingScene?.play();
  document.addEventListener('visibilitychange', sceneVisibility);
  /* ----- quick start ----- */
  const paintStartRail = () => {
    rail.innerHTML = `<ol class="qs-chapters">${CHAPTERS.map((c, i) => `<li><button type="button" data-chapter="${i}" class="${i === state.chapter ? 'is-on' : ''} ${i < state.chapter ? 'is-done' : ''}"><span class="qs-num">${i < state.chapter ? icon('check') : i + 1}</span><span><small>${esc(c.kicker)}</small>${esc(c.title)}</span></button></li>`).join('')}</ol>`;
  };
  const paintChapter = () => {
    stopScene();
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
    startScene(c.scene);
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
    stopScene();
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
      ${g.ask.length ? `<section><h3>Or just ask the Assistant</h3><ul class="qs-asks">${g.ask.map((x) => `<li>${icon('assistant')}<span>${esc(x)}</span></li>`).join('')}</ul></section>` : ''}
      ${related.length ? `<section><h3>Works well with</h3><div class="qs-related">${related.map((t) => `<button type="button" data-tool="${t.id}"><span class="qs-ti">${t.icon || ''}</span><span>${esc(t.name)}</span></button>`).join('')}</div></section>` : ''}
      ${g.aka.length ? `<section><h3>Also known as</h3><p class="qs-aka">${g.aka.map(esc).join(' · ')}</p></section>` : ''}
      <section><h3>Tips</h3><ul class="qs-tips">${g.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
    </article>`;
    main.scrollTop = 0;
    startScene('demo');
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
    stopScene();
    document.removeEventListener('visibilitychange', sceneVisibility);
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
