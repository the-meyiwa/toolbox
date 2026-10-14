/* ============================================================
   TOOLBOX — app shell.

   This file routes, renders and instruments. It holds no tool metadata:
   that all lives in js/registry/, and search ranking lives in
   js/lib/search.js, so adding a tool never means editing the shell.
   ============================================================ */

import { LONG_CONTENT_TOOL_IDS, BARE_TOOL_IDS, WIDE_TOOL_IDS, FILL_TOOL_IDS, toolScrollOwner } from './registry/layout.js';
import './lib/tempo.js';   // one animation speed for the whole app (first, before anything animates)
import {isUploadOnlyEntry} from './lib/tool-layout.js';
import { TOOLS, PUBLIC_TOOLS, CATEGORY_LABELS, OFFLINE_TOOLS, categorised, popular, resolveRoute, BY_ID, canUseTool, listedTool } from './registry/index.js';
import { interfaceAvailable } from './registry/mobile.js';
import { icon } from './lib/icons.js';
import { installPlaceholderLearning, rankForUser, suggestionReason, dismissSuggestion } from './lib/personalization.js';
import { activities, localActivities, rememberActivity } from './lib/continuity.js';
installPlaceholderLearning();
import { mountToolMenubar } from './lib/tool-menubar.js';
import { installAdminAccess, refreshAdminAccess } from './lib/admin-access.js';
import { search, relatedTools } from './lib/search.js';
import { track, toolSession } from './lib/analytics.js';
import * as artifacts from './lib/artifacts.js';
import { mountArtifactStrip, incomingBanner } from './lib/artifact-ui.js';
import { installPalette, openPalette, openSearch, searchRows, detectAiIntent } from './lib/palette.js';
import { openAssistant, openAssistantTab } from './lib/assistant-popup.js';
import { getSetting, onSettingsChange } from './lib/settings.js';
import { quickDeviceLookup, openQuickResult, quickResultHint, quickResultTitle } from './lib/devices/quick-search.js';
const loadSavedView = () => import('./views/saved.js');
const offerModuleUpdate = error => import('./lib/app-update.js').then(module => module.offerModuleUpdate(error)).catch(() => false);
const reloadCurrentApp = async event => {
  if (event?.currentTarget) { event.currentTarget.disabled = true; event.currentTarget.textContent = 'Reloading…'; }
  try { await (await import('./lib/app-update.js')).reloadApp(); } catch { location.reload(); }
};
import { homeShortcutTools, editableShortcutIds, setShortcutIds } from './lib/home-shortcuts.js';
import { openContextMenu, menuOpenedRecently } from './lib/context-menu.js';
import { showDialog } from './lib/dialog.js';
import { openToolSurface } from './lib/tool-opening.js';
import { arriveMobilePage } from './lib/page-motion.js';
import { observeToolOutputs } from './lib/output-cleanup.js';
import { createSuggestionWeb, webSuits } from './lib/suggestion-web.js';
import { createSuggestionThread } from './lib/suggestion-thread.js';
import { installSquircleSelection } from './lib/squircle-selection.js';
import { installTouchSelection } from './lib/touch-selection.js';
import { installViewportSize } from './lib/viewport.js';
import { animateToolGrid, installChipIndicator, installToolCardLight } from './tools-motion.js';
import { copyText, showToast } from './utils.js';
import { initTheme } from './lib/theme.js';
import { installSettingsUI, openSettings } from './lib/settings-ui.js';
import { hasToolSettings } from './lib/tool-settings.js';
import { installHeaderMenu } from './lib/header-menu.js';
import { getCurrentUser, parseAuthRedirect, validateSession } from './lib/supabase.js';
import { isTestAccountEmail, isIssuedAccessToken, TEST_ACCOUNT_MESSAGE } from './lib/account-policy.js';
import { openAccountModal } from './views/account-modal.js';
import { initWorkspace } from './lib/workspace.js';
import { initScrollNarrative } from './about-scroll.js';
import { initSupporterProfile } from './lib/supporter.js';
import './lib/dialog.js';
import '../css/menu-motion.css';
import '../css/automobile-viewer.css';
import '../css/code-playground.css';
import { initHomeScrollNarrative } from './home-scroll.js';
import { listJoinedSpaces } from './lib/space-engine.js';
import { deliverToFileInput, giveToTool } from './lib/interop.js';
import { installGlobalMenus, installLongPress } from './lib/global-menus.js';
import { installTextActions } from './lib/text-actions.js';
import { installAssistantShortcut } from './lib/assistant-shortcut.js';
import { installWebAppMode } from './lib/web-app.js';
import { installGestures } from './lib/gestures.js';
import { popBack } from './lib/back-stack.js';
import { mountInstallBanner } from './lib/install-app.js';
import { setContextSource } from './lib/assistant-context.js';
import { installFileSurface } from './lib/file-surface.js';
import { installMotion } from './lib/motion.js';
import { initMessageNotifications } from './lib/message-notifications.js';
import { installSessionKeeper } from './lib/session-keeper.js';
import { startReminderClock } from './lib/reminders.js';
import { startAutomationClock } from './lib/automations.js';
import { keepToolWork } from './lib/tool-state.js';
import { isToolboxBirthday } from './lib/calendar-dates.js';

function refreshBirthdayBanner() {
  const banner = document.getElementById('home-birthday-banner');
  if (banner) banner.hidden = !isToolboxBirthday();
}
refreshBirthdayBanner();
setInterval(refreshBirthdayBanner, 60000);
document.addEventListener('visibilitychange', refreshBirthdayBanner);

installSessionKeeper();
// Private tools: known before anything renders, so the right tools are on screen at once.
installAdminAccess();
// Check the stored session with the auth provider once the page has settled. Sessions it never
// issued (old simulated or test accounts) are signed out; a real one keeps the provider's identity.
(window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => { validateSession().catch(() => {}); });

/* --------------- state --------------- */

let currentToolId = null;
let continuityAt = 0, continuityOwner = null, continuityRows = [], continuityRequest = 0;
async function refreshContinuations() {
  const row = $('home-continuations'); if (!row) return;
  const account = getCurrentUser()?.id || 'anon', request = ++continuityRequest;
  if (continuityOwner !== account || Date.now()-continuityAt > 60000) {
    continuityOwner=account; continuityAt=Date.now(); continuityRows=localActivities();
    void activities().then(rows => { if (continuityOwner===account && (getCurrentUser()?.id||'anon')===account) { continuityRows=rows; void refreshContinuations(); } });
  }
  if (request !== continuityRequest) return;
  const merged=new Map(); for(const r of [...localActivities(),...continuityRows].sort((a,b)=>b.at-a.at)) if(!merged.has(r.toolId))merged.set(r.toolId,r);
  const rows=[...merged.values()].filter(r=>BY_ID.has(r.toolId)&&canUseTool(BY_ID.get(r.toolId))).slice(0,4);
  row.hidden = !rows.length || getSetting('keepToolWork')===false;
  row.innerHTML = row.hidden ? '' : rows.map(r=>`<a class="home-quick-item" data-tool="${escapeHtml(r.toolId)}" href="${escapeHtml(r.route)}" title="Continue ${escapeHtml(r.title)} · ${escapeHtml(r.device)}">${icon('arrow-right',14)}<span>Continue ${escapeHtml(r.title)}</span></a>`).join('');
}
let toolNavigationVersion = 0;
let currentToolInstance = null;
window.addEventListener('toolbox:incomingwork', async e => {
  if (e.detail?.toolId !== currentToolId || !currentToolInstance) return;
  const incoming = artifacts.takeHandoff(currentToolId); if (!incoming) return;
  try { await toolWork?.detach?.(); if (!await giveToTool(currentToolInstance, viewportContent, incoming)) throw new Error('The tool did not accept this input.'); artifacts.acknowledgeHandoff(incoming); }
  catch (error) { artifacts.acknowledgeHandoff(incoming,error); }
});
let toolWork = null;              // keeps what is typed, picked and opened in the open tool (lib/tool-state.js)
let unmountToolMenubar = null;
let currentToolObj = null;
let currentSession = null;
let currentPage = 'home';
/** Teardown for whatever the artifact layer mounted around the open tool. */
let unmountArtifacts = null;
/** Teardown for the saved-work view. */
let unmountSaved = null;
/** Watches the open tool so output wells stay free of template whitespace. */
let outputObserver = null;
/** Teardown for the spaces view. */

/* --------------- DOM --------------- */

const $ = (id) => document.getElementById(id);

const homeView = $('home-view');
const toolsView = $('tools-view');
const viewport = $('tool-viewport');
const supportView = $('support-view');
const viewportTitle = $('viewport-title');
const viewportDesc = $('viewport-desc');
let viewportContent = $('viewport-content');
const relatedBar = $('tool-related');
const backBtn = $('back-btn');
const searchInput = $('search');
const searchWrapper = $('search-wrapper');
const logo = $('logo');
const grid = $('tool-grid');
const navLinks = document.querySelectorAll('.nav-link');

const savedView = $('saved-view');
const navSaved = $('nav-saved');
const donateView = $('donate-view');

const VIEWS = { home: homeView, tools: toolsView, about: supportView, support: supportView, saved: savedView, files: savedView, donate: supportView, tool: viewport };

const toolModules = import.meta.glob('./tools/*.js');
const moduleJobs=new Map();
const loadToolModule=id=>{
  const key=`./tools/${id}.js`,loader=toolModules[key];
  if(!loader)return Promise.reject(new Error(`No module for "${id}"`));
  if(!moduleJobs.has(id)){
    const job=loader().catch(error=>{if(moduleJobs.get(id)===job)moduleJobs.delete(id);throw error;});
    job.catch(()=>{});moduleJobs.set(id,job);
  }
  return moduleJobs.get(id);
};
let openingSource=null;
document.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.isPrimary===false)return;
  const source=event.target.closest?.('a[href^="#"]'),id=source?.getAttribute('href')?.slice(1).split('?')[0],tool=BY_ID.get(id);
  if (/^(files|saved)(\/|$)/.test(id || '')) { loadSavedView().catch(()=>{}); return; }
  if(!tool||tool.external||!interfaceAvailable(id)||tool.account&&!getCurrentUser()||tool.admin&&!canUseTool(tool))return;
  openingSource={source,id,at:performance.now()};
  loadToolModule(id).catch(()=>{});
},{passive:true});
// Warm the large 3D modules only when someone approaches Container Builder.
// The blank initial canvas then needs no unit mesh on its first frame.
let containerWarmup = null;
document.addEventListener('pointerover', e => {
  if (containerWarmup || !e.target.closest?.('a[href="#container-planner"], [data-tool="container-planner"]')) return;
  containerWarmup = Promise.allSettled([
    import('./lib/viewer3d.js'), import('./lib/container-mesh.js'),
    import('./lib/render-materials.js'), import('./lib/container-structure.js'), import('./lib/container-parts.js'),
  ]);
}, { passive: true });

/* --------------- helpers --------------- */

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toolCard(tool, { compact = false, index = 0 } = {}) {
  return `
    <a class="tool-card${compact ? ' tool-card-sm' : ''}" href="#${tool.id}" id="card-${tool.id}" style="--i:${index}">
      <div class="tool-card-icon">${tool.icon}</div>
      <div class="tool-card-info">
        <div class="tool-card-name">${escapeHtml(tool.name)}</div>
        <div class="tool-card-desc">${escapeHtml(tool.description)}</div>
      </div>
      ${tool.external ? '<svg class="tool-card-ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Opens in a new tab"><path d="M7 17 17 7M8 7h9v9"/></svg>'
        : tool.badge === 'Beta' ? '<span class="tool-card-badge beta-badge">Beta</span>' : tool.badge ? `<span class="tool-card-badge">${escapeHtml(tool.badge)}</span>`
        : tool.offline === false ? '<span class="tool-card-flag" title="Needs an internet connection">Online</span>' : ''}
    </a>`;
}

export { LONG_CONTENT_TOOL_IDS } from './registry/layout.js';

export function isFitScreenTool(id) {
  return !LONG_CONTENT_TOOL_IDS.has(id);
}

/* --------------- rendering --------------- */

export function getVisibleTools({ isMobile = (typeof window !== 'undefined' && window.innerWidth <= 768) } = {}) {
  const user = getCurrentUser();
  return TOOLS.filter(t => {
    if (!listedTool(t)) return false;
    if (!user && t.account) return false;   // the Assistant and tools built on it need an account
    if (user && t.id === 'file-drop') return false;
    return true;
  });
}

function renderGrid(originalList, { query = '', noResult = false } = {}) {
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const user = getCurrentUser();
  const source = originalList || getVisibleTools({ isMobile });
  const list = source.filter(t => {
    if (!listedTool(t)) return false;
    if (!user && t.account) return false;   // the Assistant and tools built on it need an account
    if (user && t.id === 'file-drop') return false;
    return true;
  });

  grid.innerHTML = '';

  // A weak best match is still a miss. Showing one barely-related card with
  // no explanation is worse than saying plainly that nothing fits, so the
  // prompt appears whenever the engine reports no useful result — and any
  // near-misses are demoted to "closest matches" rather than passed off
  // as answers.
  if (query && noResult) {
    grid.innerHTML = `
      <div class="no-results">
        <p class="no-results-title">No tool for “${escapeHtml(query)}” yet</p>
        <p class="no-results-text">Try describing the job — “compress photo”, “png to webp”, “format json”.</p>
        <a class="btn btn-secondary btn-sm" href="mailto:meyigbenee@icloud.com?subject=${encodeURIComponent('Toolbox: no tool for "' + query + '"')}">Ask for this tool</a>
      </div>
      ${list.length ? `
        <section class="grid-category">
          <div class="grid-category-head"><h2 class="category-label">Closest matches</h2></div>
          <div class="category-tools">${list.slice(0, 6).map((t, i) => toolCard(t, { index: i })).join('')}</div>
        </section>` : ''}`;
    animateToolGrid(grid, { query });
    return;
  }

  // A search result is a ranked list; browsing is grouped by category.
  if (query) {
    grid.innerHTML = `
      <section class="grid-category">
        <div class="grid-category-head"><h2 class="category-label">Results</h2><span class="category-count">${list.length}</span></div>
        <div class="category-tools">${list.map((t, i) => toolCard(t, { index: i })).join('')}</div>
      </section>`;
    animateToolGrid(grid, { query });
    return;
  }

  const popularTools = popular(8).filter(t => list.some(lt => lt.id === t.id));
  const groups = categorised(list);
  const sections = [
    `<section class="grid-category" id="cat-popular">
       <div class="grid-category-head"><h2 class="category-label">Popular</h2><span class="category-count">${popularTools.length}</span></div>
       <p class="category-blurb">What people open most.</p>
       <div class="category-tools">${popularTools.map((t, i) => toolCard(t, { index: i })).join('')}</div>
     </section>`,
    ...groups.map(c => `
      <section class="grid-category" id="cat-${c.id}">
        <div class="grid-category-head"><h2 class="category-label">${escapeHtml(c.label)}</h2><span class="category-count">${c.tools.length}</span></div>
        <p class="category-blurb">${escapeHtml(c.blurb)}</p>
        <div class="category-tools">${c.tools.map((t, i) => toolCard(t, { index: i })).join('')}</div>
      </section>`),
  ];
  grid.innerHTML = sections.join('');
  renderCategoryChips(groups);
  animateToolGrid(grid);
  installToolCardLight(grid);
  const count = $('tools-count');
  if (count) count.textContent = String(list.length);
}

let prevNavIndicatorLeft = null;
let prevNavIndicatorWidth = null;
let stretchTimer = null;

export function updateMobileNavIndicator() {
  const nav = document.getElementById('mobile-nav');
  const indicator = document.getElementById('mob-nav-indicator');
  if (!nav || !indicator) return;
  const active = nav.querySelector('.mob-nav-item.active');
  if (!active || getComputedStyle(nav).display === 'none') { indicator.style.width = '0px'; return; }
  indicator.style.width = `${active.offsetWidth}px`;
  indicator.style.transform = `translateX(${active.offsetLeft}px)`;
}

function renderCategoryChips(groups) {
  const bar = document.getElementById('category-chip-bar');
  if (!bar) return;
  bar.innerHTML = [
    `<button type="button" class="chip category-chip active" data-cat="all">All</button>`,
    `<button type="button" class="chip category-chip" data-cat="popular">Popular</button>`,
    ...groups.map(c => `<button type="button" class="chip category-chip" data-cat="${c.id}">${escapeHtml(c.label)}</button>`),
  ].join('');
  installCategoryChips();
  installChipIndicator(bar);
}

function installCategoryChips() {
  const chipBar = document.getElementById('category-chip-bar');
  if (!chipBar) return;
  const chips = chipBar.querySelectorAll('.category-chip');

  chips.forEach(chip => {
    chip.setAttribute('aria-pressed', chip.classList.contains('active') ? 'true' : 'false');
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      try { navigator.vibrate?.(6); } catch (err) {}
      chips.forEach(c => { c.classList.remove('active'); c.setAttribute('aria-pressed', 'false'); });
      chip.classList.add('active');
      chip.setAttribute('aria-pressed', 'true');
      chip.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });

      const catId = chip.dataset.cat;
      if (catId === 'all') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const targetEl = document.getElementById(`cat-${catId}`);
      if (targetEl) {
        const headerOffset = 130;
        const elementPosition = targetEl.getBoundingClientRect().top;
        const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
        window.scrollTo({
          top: offsetPosition,
          behavior: 'smooth'
        });
      }
    });
  });
}


const FILE_UPLOAD_TOOL_IDS = new Set([
  'audio-tag-editor',
  'document-analyzer',
  'file-compressor',
  'file-decompressor',
  'file-drop',
  'file-hash',
  'image-compressor',
  'image-converter',
  'image-cropper',
  'image-metadata',
  'image-resizer',
  'image-to-pdf',
  'legal-document-analyzer',
  'legal-pdf',
  'pdf-editor',
  'pdf-merge',
  'pdf-split',
  'video-player',
  'watermark-remover'
]);

function isSimpleFileUploadTool(tool, container) {
  if (!tool) return false;
  if (FILE_UPLOAD_TOOL_IDS.has(tool.id)) return true;
  if (!container) return false;
  const excluded = ['assistant', 'container-planner', 'mail', 'messaging', 'calendar', 'data-bot', 'financial-analyzer', 'notes', 'code-playground', 'flowchart'];
  if (excluded.includes(tool.id)) return false;

  const hasDropzone = !!container.querySelector('.fz, .compressor-dropzone, [id*="dropzone"], [class*="dropzone"], [class*="drop-zone"], [id*="drop-zone"]');
  const hasFileInput = !!container.querySelector('input[type="file"]');
  const hasTextarea = !!container.querySelector('textarea');
  const hasEditor = !!container.querySelector('.editor, [contenteditable="true"], canvas, table');
  return (hasDropzone || hasFileInput) && !hasTextarea && !hasEditor;
}

function renderRelated(tool) {
  if (!relatedBar) return;
  if (tool?.id === 'assistant' || tool?.id === 'container-planner') {
    relatedBar.innerHTML = '';
    relatedBar.hidden = true;
    return;
  }
  // User Rule: Remove "Related Tools" from all tools except the ones that simply just ask you to upload a file
  if (!isSimpleFileUploadTool(tool, viewportContent)) {
    relatedBar.innerHTML = '';
    relatedBar.hidden = true;
    return;
  }
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const visible = getVisibleTools({ isMobile });
  const rel = relatedTools(tool, visible, 4);
  if (!rel.length) { relatedBar.innerHTML = ''; relatedBar.hidden = true; return; }
  relatedBar.hidden = false;
  relatedBar.innerHTML = `
    <h2 class="related-h">Related tools</h2>
    <div class="related-list">${rel.map((t, i) => toolCard(t, { compact: true, index: i })).join('')}</div>`;
}


/* Opening a tool: the heading (crumbs, title, description) settles in, then the workspace rises
   into place once the tool has rendered. Transform and opacity only; reduced motion skips it. */
const TOOL_GLIDE = 'cubic-bezier(.22, 1, .36, 1)';
const motionOk = () => typeof Element.prototype.animate === 'function' && !matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function animateToolHeader(viewport) {
  if (!motionOk() || matchMedia('(max-width: 768px)').matches || currentToolId === 'code-playground') return;
  viewport.querySelectorAll(':scope .viewport-crumbs, :scope .viewport-header').forEach((el, i) => {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 0, easing: 'ease-out', fill: 'backwards' });
  });
}
function animateToolBody(el) {
  if (!motionOk() || !el?.isConnected) return;
  if(matchMedia('(max-width: 768px)').matches) { arriveMobilePage(el,{content:true});return; }
  if(currentToolId==='code-playground')return;
  el.animate([{opacity:0},{opacity:1}],{duration:160,easing:'ease-out'});
}

/* --------------- page transitions ---------------
   Every move between pages has the same two halves, so Toolbox reads as one place:
   the page being left lifts away (a still copy of it, so the real one can be cleared
   at once) while the next settles in on the same curve. Pages with their own
   choreography (Home, Tools, an opening tool) add theirs on top. Transform and
   opacity only. */
const PAGE_OUT = 'cubic-bezier(.4, 0, .2, 1)';
let lastDeparture = 0;
function departView(next) {
  if (!motionOk() || matchMedia('(min-width: 769px)').matches) return;
  const leaving = [...new Set(Object.values(VIEWS))].find(v => v && !v.classList.contains('hidden'));
  if (!leaving || leaving === next) return;
  const now = performance.now();
  if (now - lastDeparture < 120) return;   // a redirect straight after a move is one move
  lastDeparture = now;
  const box = leaving.getBoundingClientRect();
  const visibleOpacity = getComputedStyle(leaving).opacity;
  if (!box.width || !box.height) return;
  const ghost = leaving.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  ghost.querySelectorAll('video, audio, iframe').forEach(n => n.remove());
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.classList.add('page-ghost');
  ghost.style.cssText = `position:fixed;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${Math.min(box.height, window.innerHeight - box.top + 40)}px;margin:0;overflow:hidden;pointer-events:none;z-index:5;`;
  document.body.appendChild(ghost);
  // A sideways swipe between Home, Tools and Files carries the page off the way the finger went.
  const away = swipeDir ? `translateX(${-swipeDir * 44}px)` : 'translateY(-10px) scale(.994)';
  ghost.animate([{ opacity: visibleOpacity, transform: 'none' }, { opacity: 0, transform: away }], { duration: 280, easing: PAGE_OUT, fill: 'forwards' })
    .finished.then(() => ghost.remove(), () => ghost.remove());
}
function arriveView(view, page) {
  arriveMobilePage(view,{direction:swipeDir});
}

/* --------------- routing --------------- */

function showPage(page) {
  // Queries are a transient interaction, never restored when returning to a page.
  if(searchInput)searchInput.value='';
  const heroSearch=document.querySelector('#home-hero-input');if(heroSearch)heroSearch.value='';
  if (page !== currentPage) departView(VIEWS[page]);
  teardownTool();

  if (page !== 'saved' && page !== 'files') {
    unmountSaved?.();
    unmountSaved = null;
    if (savedView) savedView.innerHTML = '';
  }

  for (const v of Object.values(VIEWS)) {
    if (!v) continue;
    v.classList.add('hidden');
  }
  const view = VIEWS[page];
  if (view) {
    view.classList.remove('hidden');
    void view.offsetWidth;
    if (page !== currentPage) arriveView(view, page);
  }

  // Route & Scroll Restoration: always start at the top
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  const mainEl = document.getElementById('main');
  if (mainEl) mainEl.scrollTop = 0;
  if (view) view.scrollTop = 0;

  // Toggle snap scrolling on html for home
  document.documentElement.classList.toggle('page-snap-active', page === 'home');

  currentPage = page;
  document.body.classList.remove('in-tool');
  document.body.removeAttribute('data-tool-id');
  document.body.classList.remove('tool-fit-screen');
  document.body.classList.remove('tool-bare', 'tool-wide', 'tool-fill');
  document.body.classList.toggle('in-files', page === 'saved' || page === 'files');
  // Home has its own search in the middle of the page, so the corner one steps aside there.
  document.body.classList.toggle('on-home', page === 'home');
  for (const link of navLinks) {
    link.classList.toggle('active', link.dataset.page === page || (page === 'about' && link.dataset.page === 'support') || (page === 'support' && link.dataset.page === 'about'));
  }
  if (page === 'donate') openSettings('contribution');

  requestAnimationFrame(updateMobileNavIndicator);
}

function initAboutShowcase() {
  const nav = document.getElementById('pipeline-flow-nav');
  const details = document.getElementById('pipeline-details');
  if (!nav || !details || nav.dataset.installed) return;
  nav.dataset.installed = 'true';

  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.pipeline-step-btn');
    if (!btn) return;
    try { navigator.vibrate?.(6); } catch {}
    const step = btn.dataset.step;
    nav.querySelectorAll('.pipeline-step-btn').forEach(b => b.classList.toggle('active', b === btn));
    details.querySelectorAll('[data-step-panel]').forEach(panel => {
      if (panel.dataset.stepPanel === step) {
        panel.style.display = 'block';
        panel
      } else {
        panel.style.display = 'none';
        panel
      }
    });
  });
}

function teardownTool() {
  unmountToolMenubar?.();
  unmountToolMenubar = null;
  toolNavigationVersion++;
  outputObserver?.disconnect();
  outputObserver = null;
  document.body.classList.remove('in-tool');
  document.body.removeAttribute('data-tool-id');
  document.body.classList.remove('tool-fit-screen');
  document.body.classList.remove('tool-bare', 'tool-wide', 'tool-fill');
  unmountArtifacts?.();
  unmountArtifacts = null;
  unmountSaved?.();
  unmountSaved = null;
  savedView?.replaceChildren();
  savedView?.removeAttribute('aria-busy');
    currentSession?.dispose();
  currentSession = null;
  // Saved before the tool tears down its page.
  try { toolWork?.detach(); } catch (err) { console.error('could not keep the tool\'s work', err); }
  toolWork = null;
  try { currentToolInstance?.destroy?.(); }
  catch (err) { console.error('tool failed to clean up', err); }
  currentToolInstance = null;
  currentToolId = null;
  currentToolObj = null;
}

async function openTool(id, routeState = {}) {
  const requestVersion=++toolNavigationVersion;
  const tool = BY_ID.get(id);
  
  // The Assistant, and the tools built on it (Messages, Mind, Automations), need an account:
  // signed out, a link to one goes home and asks the person to sign in.
  if (tool?.account && !getCurrentUser()) {
    window.location.hash = '';
    showPage('home');
    openAccountModal();
    return;
  }

  if (!tool) return showPage('home');
  if (!interfaceAvailable(tool.id)) {
    window.location.hash = '#home';
    showPage('home');
    const { tbAlert } = await import('./lib/dialog.js');
    await tbAlert(`${tool.name} is available on desktop. Your saved files remain available in Files.`, 'Desktop tool');
    return;
  }

  // Private tools open only for the owner and the people given them; for anyone else the link
  // goes nowhere. A person given access on another device is asked about once before that.
  if (tool.admin && !canUseTool(tool)) {
    if (getCurrentUser()) await refreshAdminAccess();
    if (!canUseTool(tool)) {
      if (window.location.hash.slice(1).split('?')[0] === id) window.location.hash = '#home';
      showPage('home');
      if (!getCurrentUser()) openAccountModal();
      return;
    }
  }

  if(toolNavigationVersion!==requestVersion)return;
  const moduleJob=loadToolModule(id);moduleJob.catch(()=>{});
  const source=openingSource?.id===id&&performance.now()-openingSource.at<800?openingSource.source:null;
  openingSource=null;
  let navigationVersion,session,incoming,freshContent;
  const finishOpening=await openToolSurface(source,viewport,()=>{
    if(toolNavigationVersion!==requestVersion)return;
  // Leaving a page (or another tool) for this tool: the old one lifts away as this one arrives.
  if (!matchMedia('(max-width: 768px)').matches && (currentPage !== 'tool' || currentToolId !== id)) departView(viewport);
  teardownTool();

  navigationVersion = toolNavigationVersion;

  for (const v of Object.values(VIEWS)) {
    if (!v) continue;
    v.classList.add('hidden');
  }
  viewportTitle.innerHTML = `<span class="viewport-title-icon" aria-hidden="true">${tool.icon}</span><span>${escapeHtml(tool.name)}</span>${tool.badge === 'Beta' ? '<span class="beta-badge" title="In beta: still being improved, so expect rough edges.">Beta</span>' : ''}`;
  const categoryLink = $('viewport-category');
  if (categoryLink) {
    categoryLink.textContent = CATEGORY_LABELS[tool.category] || 'Tools';
    categoryLink.href = '#tools';
    categoryLink.dataset.cat = tool.category;
  }
  // Name and description both come from the registry, so a tool can
  // never describe itself differently here than on its card.
  if (viewportDesc) viewportDesc.textContent = tool.description;

  // Swap in a fresh container rather than clearing the old one.
  // 17 tools bind input/change listeners to the container itself (biz.js
  // liveCompute does exactly that), and innerHTML = '' clears children
  // while leaving those listeners attached. They then fired on the *next*
  // tool's inputs and threw on elements that no longer existed. Replacing
  // the node drops every listener bound to it, for every tool at once.
  freshContent = document.createElement('div');
  freshContent.id = 'viewport-content';
  freshContent.setAttribute('aria-busy', 'true');
  viewportContent.replaceWith(freshContent);
  viewportContent = freshContent;
  if (relatedBar) relatedBar.hidden = true;
  const prefsBtn = $('tool-prefs-btn');
  if (prefsBtn) prefsBtn.hidden = !hasToolSettings(id);
  viewport.classList.remove('hidden');
  // The tool arrives rather than appears: its heading settles first, then its workspace rises in.
  animateToolHeader(viewport);

  for (const link of navLinks) link.classList.toggle('active', link.dataset.page === 'tools');
  requestAnimationFrame(updateMobileNavIndicator);

  currentPage = 'tool';
  document.body.classList.remove('on-home');
  document.documentElement.classList.remove('page-snap-active');
  document.body.classList.add('in-tool');
  document.body.classList.remove('in-files');
  document.body.setAttribute('data-tool-id', id);
  document.body.dataset.toolScroll = toolScrollOwner(id);
  document.body.classList.toggle('tool-fit-screen', isFitScreenTool(id));
  document.body.classList.toggle('tool-bare', BARE_TOOL_IDS.has(id));
  document.body.classList.toggle('tool-wide', WIDE_TOOL_IDS.has(id));
  document.body.classList.toggle('tool-fill', FILL_TOOL_IDS.has(id));
  currentToolObj = tool;
  currentToolId = id;

  // Give the tool its own instrumentation handle. Success is the tool's
  // to declare; the shell only records that it was opened.
  session = toolSession(tool.id, tool.category);
  currentSession = session;
  session.viewed();
  rememberActivity(tool);

  // Anything another tool (or the saved list) handed over, collected once.
  incoming = artifacts.takeHandoff(id);

  },tool.name);
  if(navigationVersion!==toolNavigationVersion||currentToolId!==id){finishOpening();return;}

  try {
    const module = await moduleJob;
    // Guard against a fast back-navigation resolving into a dead viewport.
    if (toolNavigationVersion !== navigationVersion) return;
    currentToolInstance = module.default;
    await currentToolInstance.render(viewportContent, { ...routeState, analytics: session, tool, artifact: incoming });
    finishOpening();
    if (toolNavigationVersion !== navigationVersion) return;
    document.body.classList.toggle('tool-bare', BARE_TOOL_IDS.has(id) || !isUploadOnlyEntry(viewportContent));
    unmountToolMenubar = mountToolMenubar(viewportContent, tool);
    if (id !== 'notes' || matchMedia('(max-width: 768px)').matches) animateToolBody(viewportContent);

    /* The artifact layer wraps the tool rather than living inside it: a tool
       that declares neither hook gets nothing, sees nothing, and is
       completely unaffected by any of this. */
    if (incoming) {
      try {
        const accepted = await giveToTool(currentToolInstance, viewportContent, incoming);
        if (!accepted) throw new Error('This tool did not accept the input.');
        if (toolNavigationVersion !== navigationVersion) throw new Error('Navigation changed before the transfer finished.');
        artifacts.acknowledgeHandoff(incoming);
        if (!currentToolInstance.ownFileChrome) viewportContent.prepend(incomingBanner(incoming, BY_ID.get(incoming.from)));
      } catch (err) {
        artifacts.acknowledgeHandoff(incoming, err);
        console.error('tool could not accept the artifact', err);
      }
    }
    unmountArtifacts = mountArtifactStrip(viewportContent, {
      tool, instance: currentToolInstance, incoming,
    });

    // Work left here last time comes back (unless the tool was opened with something new to work on).
    toolWork = keepToolWork({ toolId: id, root: viewportContent, instance: currentToolInstance, mergedFrom: incoming ? null : new URLSearchParams(window.location.hash.split('?')[1] || '').get('mergedFrom'), skipRestore: !!incoming || window.location.hash.includes('?') || Object.keys(routeState).length > 0 });

    renderRelated(tool);
    outputObserver?.disconnect();
    outputObserver = observeToolOutputs(viewportContent);
    freshContent.setAttribute('aria-busy', 'false');
  } catch (err) {
    finishOpening();
    if (toolNavigationVersion !== navigationVersion) return;
    console.error(err);
    session.error('load_failed');
    viewportContent.innerHTML = `
      <div class="no-results">
        <p class="no-results-title">This tool failed to load</p>
        <p class="no-results-text">Reload Toolbox to try again. Your current tool link is kept.</p>
        <button type="button" class="btn btn-secondary" data-reload-app>Reload Toolbox</button>
      </div>`;
    viewportContent.querySelector('[data-reload-app]').onclick = reloadCurrentApp;
    offerModuleUpdate(err).then(outdated => {
      if (!outdated || toolNavigationVersion !== navigationVersion) return;
      viewportContent.querySelector('.no-results-title').textContent = 'Toolbox has been updated';
      viewportContent.querySelector('.no-results-text').textContent = 'Reload to open this tool with the new version.';
    });
    freshContent.setAttribute('aria-busy', 'false');
  }
}

let lastRoutedHash = null;

/* In-app history depth. Every entry the app creates is stamped with how deep it is, so "Back" can
   tell a page it came from (go back to it) from the front door (go to Tools instead). */
let navIdx = 0;
let replacingEntry = false;
function stampHistory() {
  try {
    const st = window.history.state;
    if (st && Number.isInteger(st.tbIdx)) { navIdx = st.tbIdx; return; }
    // A swipe between the main pages replaces the entry (they are tabs, not steps): same depth.
    const idx = lastRoutedHash === null ? 0 : (replacingEntry ? navIdx : navIdx + 1);
    replacingEntry = false;
    window.history.replaceState({ ...(st || {}), tbIdx: idx }, '');
    navIdx = idx;
  } catch { /* sandboxed frame */ }
}

/** Leaves the open tool: back to where the person came from, or to Tools when they opened it directly. */
export function leaveTool() {
  if (navIdx > 0 && window.history.length > 1) { window.history.back(); return; }
  window.location.hash = '#tools';
}

/** The back gesture: close the sheet that is open, else leave the tool, else step back through pages. */
function backGesture() {
  if (popBack()) return true;
  if (currentPage === 'tool') { leaveTool(); return true; }
  if (currentPage && currentPage !== 'home') {
    if (navIdx > 0 && window.history.length > 1) window.history.back(); else window.location.hash = '#home';
    return true;
  }
  return false;
}

let swipeDir = 0;
const MAIN_PAGE = { home: 'home', tools: 'tools', saved: 'saved', files: 'saved' };
function goMainPage(name, dir) {
  swipeDir = dir;
  setTimeout(() => { swipeDir = 0; }, 900);
  replacingEntry = true;
  window.location.replace(`#${name}`);
}

function handleHash() {
  stampHistory();
  // Check for auth recovery, email confirmation, or redirect parameters
  const redirect = parseAuthRedirect();
  if (redirect) {
    if (redirect.type === 'recovery' && redirect.accessToken) {
      try {
        window.history.replaceState(null, '', window.location.pathname + '#home');
      } catch {}
      openAccountModal('set-new-password', redirect);
      showPage('home');
      return;
    }

    if ((redirect.type === 'signup' || redirect.type === 'email_change' || redirect.type === 'token') && redirect.accessToken) {
      try {
        window.history.replaceState(null, '', window.location.pathname + '#home');
      } catch {}

      // Only a token the auth provider issued, for a real person's address, becomes a session.
      if (!isIssuedAccessToken(redirect.accessToken) || !redirect.userId || isTestAccountEmail(redirect.email)) {
        showToast(isTestAccountEmail(redirect.email) ? TEST_ACCOUNT_MESSAGE : 'That sign-in link is not valid. Please sign in again.', 'error', 6000);
        showPage('home');
        return;
      }

      const isOwner = (redirect.email && ['meyigbenee@gmail.com', 'meyigbenee@icloud.com', 'laoluwaabiodun1@gmail.com'].includes(redirect.email.toLowerCase()));
      const meta = redirect.userMetadata || {};
      const rawUsername = meta.user_name || meta.preferred_username || meta.username || (redirect.email ? redirect.email.split('@')[0].replace(/[^a-z0-9_-]/gi, '').toLowerCase() : 'user');
      const rawDisplayName = meta.full_name || meta.name || meta.display_name || (redirect.email ? redirect.email.split('@')[0] : 'Toolbox User');

      const userSession = {
        id: redirect.userId,
        email: String(redirect.email || '').toLowerCase(),
        token: redirect.accessToken,
        refreshToken: redirect.refreshToken || '',
        username: isOwner ? 'madselkie' : rawUsername,
        displayName: isOwner ? 'madselkie' : rawDisplayName,
        avatarUrl: meta.avatar_url || meta.picture || '',
        createdAt: new Date().toISOString()
      };
      localStorage.setItem('toolbox_supabase_session', JSON.stringify(userSession));
      localStorage.setItem('supabase_auth_session', JSON.stringify(userSession));
      window.dispatchEvent(new CustomEvent('toolbox:authchange', { detail: { user: userSession } }));
      // Confirm the identity with the auth provider; anything that does not check out is signed out.
      validateSession().catch(() => {});

      const successMsg = redirect.type === 'email_change'
        ? 'Email address confirmed and updated successfully.'
        : 'Welcome to Toolbox!';
      showToast(successMsg, 'success');
      showPage('home');
      if (redirect.type === 'signup' || localStorage.getItem('toolbox_mail_onboarding_pending')) {
        localStorage.removeItem('toolbox_mail_onboarding_pending');
        openAccountModal('mail-onboarding');
      }
      return;
    }

    if (redirect.type === 'error') {
      try {
        window.history.replaceState(null, '', window.location.pathname + '#home');
      } catch {}
      showToast(redirect.error || 'Authentication error during verification.', 'error', 5000);
      showPage('home');
      return;
    }
  }

  const raw = decodeURIComponent(window.location.hash.slice(1) || 'home');
  const cameFrom = lastRoutedHash;
  lastRoutedHash = window.location.hash || '#home';

  // The Assistant always gets its own tab. A tab opened straight onto #assistant keeps it.
  if (raw === 'assistant' && cameFrom !== null && cameFrom !== '#assistant' && getCurrentUser() && getSetting('assistantNewTab') && openAssistantTab()) {
    lastRoutedHash = cameFrom;
    try { window.history.replaceState(null, '', cameFrom); } catch { /* ignore */ }
    return;
  }

  if (raw === '' || raw === 'home') return showPage('home');
  if (raw === 'tools') { showPage('tools'); return; }
  if (raw === 'about' || raw === 'support') return showPage('about');
  if (raw === 'donate') return showPage('donate');
  if (raw === 'set-new-password') {
    openAccountModal('set-new-password');
    return showPage('home');
  }
  if (raw === 'reset' || raw === 'reset-password') {
    openAccountModal('reset');
    return showPage('home');
  }
  if (raw === 'verify-pending') {
    openAccountModal('verify-pending');
    return showPage('home');
  }

  // #saved or #files, or #saved/<artifact id> / #files/<artifact id>
  if (raw === 'saved' || raw.startsWith('saved/') || raw === 'files' || raw.startsWith('files/')) {
    showPage('saved');
    const fileId = raw.startsWith('files/') ? raw.slice(6) : (raw.startsWith('saved/') ? raw.slice(6) : null);
    const revision = toolNavigationVersion;
    savedView.setAttribute('aria-busy', 'true');
    savedView.innerHTML = '<div class="sv"><header class="sv-top"><div class="sv-top-text"><h1 class="sv-title">Files</h1><p class="sv-lede" role="status">Opening Files…</p></div></header></div>';
    loadSavedView().then(({ renderSaved }) => {
      if (revision !== toolNavigationVersion || currentPage !== 'saved') return;
      unmountSaved = renderSaved(savedView, fileId || null);
      savedView.setAttribute('aria-busy', 'false');
    }).catch(error => {
      if (revision !== toolNavigationVersion || currentPage !== 'saved') return;
      savedView.setAttribute('aria-busy', 'false');
      savedView.innerHTML = '<div class="no-results"><p class="no-results-title">Files couldn’t be opened</p><button type="button" class="btn btn-secondary" data-reload-app>Reload Toolbox</button></div>';
      savedView.querySelector('[data-reload-app]').onclick = reloadCurrentApp;
      offerModuleUpdate(error).then(outdated => { if (outdated && revision === toolNavigationVersion && currentPage === 'saved') savedView.querySelector('.no-results-title').textContent = 'Toolbox has been updated'; });
    });
    return;
  }

  // #spaces, or #spaces/<code> to join via a shared link - redirect to messaging
  if (raw === 'spaces' || raw.startsWith('spaces/')) {
    const code = raw.startsWith('spaces/') ? raw.slice(7) : '';
    window.location.hash = code ? `#messaging?code=${encodeURIComponent(code)}` : '#messaging';
    return;
  }

  if (raw.startsWith('messaging?')) {
    const messagingParams = new URLSearchParams(raw.slice(raw.indexOf('?') + 1));
    const roomCode = messagingParams.get('code');
    const conversationId = messagingParams.get('conversation');
    if (roomCode && /^[A-Za-z0-9_-]{1,80}$/.test(roomCode)) {
      openTool('messaging', { roomCode });
      return;
    }
    openTool('messaging', { conversationId: /^[0-9a-f-]{36}$/i.test(conversationId || '') ? conversationId : null });
    return;
  }

  if (raw.startsWith('assistant?')) {
    const researchTaskId = new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('research');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(researchTaskId || '')) {
      openTool('assistant', { researchTaskId });
      return;
    }
  }

  const { id, redirected, query } = resolveRoute(raw);
  if (!id) return showPage('home');
  if (redirected) {
    // Replace so a retired link does not linger in history.
    window.location.replace(`#${id}${query}`);
    return;
  }
  openTool(id);
}

/* --------------- search --------------- */

let searchTimer = null;
let lastLoggedQuery = '';

function runSearch() {
  // The Tools page has no filter box of its own any more (the header search finds tools);
  // the grid is filtered only when something sets a query.
  const q = searchInput?.value.trim() || '';
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const filteredTools = getVisibleTools({ isMobile });

  if (!q) { renderGrid(filteredTools); return; }

  const found = search(q, filteredTools, { labels: CATEGORY_LABELS });
  const results = rankForUser(found.results), noResult = found.noResult;
  renderGrid(results.map(r => r.tool), { query: q, noResult });

  // Debounced so a single search is logged, not every keystroke.
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (q === lastLoggedQuery || q.length < 2) return;
    lastLoggedQuery = q;
    track('search_performed', { query: q, queryLength: q.length, resultCount: results.length, resultTop: results[0]?.tool.id });
    // The queries nobody can serve are the roadmap.
    if (noResult) track('search_no_result', { query: q, queryLength: q.length });
  }, 700);
}

/* --------------- bindings --------------- */

/* `/` opens the palette, the one way in from anywhere. Ctrl/Cmd+K opens the
   Assistant over whatever is open (js/lib/assistant-shortcut.js). */
installPalette();
import('./lib/music/popup.js').then(m => m.installMusicShortcut()).catch(() => {});
import('./lib/glass-contrast.js').then(m => m.installGlassContrast()).catch(() => {});
import('./lib/app-update.js').then(m => m.installAppUpdate()).catch(() => {});
import('./lib/quickstart/guide.js').then(m => { m.installQuickStart(); m.showQuickStartAtLaunch(); }).catch(() => {});

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape') {
    if (searchInput && document.activeElement === searchInput) {
      searchInput.blur();
      if (searchInput.value) { searchInput.value = ''; runSearch(); }
    } else if (popBack()) {
      /* a sheet was open: it closed */
    } else if (currentPage === 'tool') {
      window.location.hash = '#tools';
    }
  }
});

searchInput?.addEventListener('input', runSearch);
window.addEventListener('pageshow',()=>{if(searchInput)searchInput.value='';const hero=document.querySelector('#home-hero-input');if(hero)hero.value='';if(currentPage==='tools')runSearch();});
grid.addEventListener('click', (e) => {
  const card = e.target.closest('.tool-card');
  if (card && searchInput?.value.trim()) {
    track('search_selected', { query: searchInput.value.trim(), resultTop: card.id.replace(/^card-/, '') });
  }
});
backBtn.addEventListener('click', () => { window.location.hash = '#tools'; });
$('back-btn-mobile')?.addEventListener('click', () => leaveTool());
$('header-tool-back')?.addEventListener('click', () => leaveTool());
$('header-search-btn')?.addEventListener('click', (e) => {
  openSearch();
});
$('viewport-category')?.addEventListener('click', (e) => {
  const cat = e.currentTarget.dataset.cat;
  if (!cat) return;
  e.preventDefault();
  window.location.hash = '#tools';
  requestAnimationFrame(() => setTimeout(() => {
    document.querySelector(`.category-chip[data-cat="${cat}"]`)?.click();
  }, 60));
});
const onScrollState = () => document.body.classList.toggle('is-scrolled', window.scrollY > 4);
window.addEventListener('scroll', onScrollState, { passive: true });
onScrollState();
$('tool-prefs-btn')?.addEventListener('click', () => { if (currentToolId) openSettings(`tool:${currentToolId}`); });
logo.addEventListener('click', (e) => { e.preventDefault(); window.location.hash = '#home'; });
// The pixel mark assembles once on entry; drop the class afterwards so ending
// a hover ripple doesn't replay the entrance (shell.css .logo.is-entering).
setTimeout(() => logo.classList.remove('is-entering'), 2400);
window.addEventListener('hashchange', handleHash);
// Tools that live on another site (KoreLearn) open there in a new tab, straight from the click.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0) return;
  const a = e.target.closest?.('a[href^="#"]');
  const tool = a && BY_ID.get(a.getAttribute('href').slice(1));
  if (!tool?.external) return;
  e.preventDefault();
  window.open(tool.external, '_blank', 'noopener');
}, true);
// Plain clicks on Assistant links open it in a new tab straight from the click,
// so popup blockers see a user gesture. Signed out, the normal route shows sign-in.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href="#assistant"]');
  if (!a || window.location.hash === '#assistant' || !getCurrentUser() || !getSetting('assistantNewTab')) return;
  if (!openAssistantTab()) return;
  e.preventDefault();
}, true);
window.addEventListener('pagehide', () => currentSession?.dispose());

// Central Search & AI Prompt Box on Home Page
const homeHeroInput = $('home-hero-input');
const homeHeroDropdown = $('home-hero-dropdown');
const homeHeroSubmitBtn = $('home-hero-submit-btn');

function updateSearchPlaceholder() {
  if (!homeHeroInput) return;
  const user = getCurrentUser();
  const narrow = window.innerWidth <= 560;
  homeHeroInput.placeholder = user || narrow ? 'Ask anything, or search tools…' : 'Ask anything, or search: compress a photo, merge PDFs…';
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')) document.querySelectorAll('#home-search-keys .k-mod').forEach(k => { k.textContent = '⌘'; });
}

export function renderHomeAssistantBanner() {
  const bannerEl = $('home-assistant-banner');
  if (!bannerEl) return;

  const user = getCurrentUser();
  const titleText = user ? 'The Assistant is ready' : 'Meet the Assistant';
  const descText = user
    ? 'Write code, transform files, work out maths and run any tool — just ask.'
    : 'Sign in to have it write code, transform files, work out maths and run tools for you.';
  const btnText = user ? 'Open Assistant' : 'Sign in';

  bannerEl.innerHTML = `
    <div class="lp-ask">
      <span class="lp-ask-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M21 5h-4"/></svg></span>
      <div class="lp-ask-text">
        <h3 class="home-assistant-title">${titleText}</h3>
        <p class="home-assistant-desc">${descText}</p>
      </div>
      <button type="button" class="lp-btn" id="btn-open-assistant">${btnText}</button>
    </div>
  `;


  bannerEl.querySelector('#btn-open-assistant')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!getCurrentUser()) {
      openAccountModal();
      return;
    }
    openAssistant();
  });
}

updateSearchPlaceholder();
renderHomeAssistantBanner();
// authchange also fires when a session token is refreshed or a profile detail is saved. Those
// must not rebuild the page: a refresh in the middle of a reply used to reopen the Assistant on
// a new chat, and the reply then arrived only as a notification.
let authUserId = getCurrentUser()?.id || null;
const reflectSignedIn = () => document.documentElement.classList.toggle('tb-signed-out', !getCurrentUser());
reflectSignedIn();
window.addEventListener('toolbox:authchange', () => {
  updateSearchPlaceholder();
  reflectSignedIn();
  const nextId = getCurrentUser()?.id || null;
  if (nextId === authUserId) return;
  authUserId = nextId;
  if (!nextId && currentPage === 'tool' && currentToolObj?.account) window.location.hash = '#home';
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  renderGrid(getVisibleTools({ isMobile }));
  renderHomeAssistantBanner();
  renderQuickRow();
  if (window.location.hash === '#assistant') {
    openTool('assistant');
  }
});

if (homeHeroInput && homeHeroDropdown) {
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const firstKey = isMac ? '⌘ Enter' : 'Ctrl Enter';
  const homeView = $('home-view');
  const ASK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M21 5h-4"/></svg>';
  const DEVICE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="4" width="7" height="12" rx="1.5"/><rect x="13" y="8" width="7" height="12" rx="1.5"/><path d="M7.5 16v2M16.5 20v2"/></svg>';
  let heroTools = [];
  let heroDevice = null;   // quick device/compare match for the current query, once resolved
  let heroGen = 0;

  // Desktop: suggestions grow out of the search as a web. Phones and touch: a simple thread
  // of rows under the field, which the on-screen keyboard cannot push out of place.
  const web = createSuggestionWeb({
    host: $('home-slide-1'),
    field: homeHeroInput.closest('.home-search-field'),
    input: homeHeroInput,
    avoid: () => [...document.querySelectorAll('#home-slide-1 .lp-kicker, #home-slide-1 .lp-title, #home-slide-1 .lp-sub')],
    onPick: (item) => pick(item),
  });
  const setWebbing = (on) => homeView?.classList.toggle('is-webbing', on);
  // Phones: the rows slide out from under the field and fold up into each other as the query narrows.
  const thread = createSuggestionThread({ list: homeHeroDropdown, field: homeHeroInput.closest('.home-search-field') });

  function suggestionItems(q) {
    const items = [];
    if (heroDevice) items.push({ key: `device:${quickResultTitle(heroDevice)}`, title: quickResultTitle(heroDevice), hint: quickResultHint(heroDevice), icon: DEVICE_ICON, kind: 'device', device: heroDevice });
    for (const t of heroTools) items.push({ key: `tool:${t.id}`, title: t.name, hint: t.description, icon: t.icon, href: `#${t.id}`, tool: t });
    const ask = { key: 'ask', title: 'Ask Assistant', hint: `“${q.length > 60 ? `${q.slice(0, 60)}…` : q}”: answered here, over this page`, icon: ASK_ICON, kind: 'ai' };
    // A question goes to the Assistant first; a job description finds tools first.
    if (!getCurrentUser()) return items;   // the Assistant needs an account
    if (detectAiIntent(q) || !heroTools.length) items.unshift(ask); else items.push(ask);
    return items;
  }

  function pick(item) {
    if (!item) return;
    if (item.kind === 'ai') { askFromHome(homeHeroInput.value.trim()); return; }
    if (item.kind === 'device') { openDevice(item.device); return; }
    if (item.tool) {
      track('search_selected', { query: homeHeroInput.value.trim(), resultTop: item.tool.id });
      closeSuggestions();
      if (item.tool.external) { window.open(item.tool.external, '_blank', 'noopener'); return; }
      window.location.hash = `#${item.tool.id}`;
    }
  }

  function deviceRowHtml(hit) {
    return `
      <div class="hero-dd-row hero-dd-device" role="option" tabindex="-1" data-key="device">
        <span class="hero-dd-icon">${DEVICE_ICON}</span>
        <span class="hero-dd-text">
          <span class="hero-dd-name">${escapeHtml(quickResultTitle(hit))}</span>
          <span class="hero-dd-desc">${escapeHtml(quickResultHint(hit))}</span>
        </span>
      </div>`;
  }

  /** Phones: rows on a thread under the field, in the same order as the web (best first, in ink). */
  function paintThread(q) {
    const isMobile = window.innerWidth <= 768;
    const items = suggestionItems(q);
    if (!getCurrentUser() && !items.some(it => it.kind === 'ai')) items.push({ key: 'ask', kind: 'ai' });
    const firstTool = items.find(it => it.tool)?.key;
    const html = items.map((it, i) => {
      const best = i === 0 ? ' is-best' : '';
      if (it.kind === 'device') return deviceRowHtml(heroDevice).replace('class="hero-dd-row hero-dd-device', `class="hero-dd-row hero-dd-device${best}`);
      if (it.kind === 'ai') return `
      <div class="hero-dd-row hero-dd-ai${best}" role="option" tabindex="-1" data-key="ask" data-ai-prompt="${escapeHtml(q)}">
        <span class="hero-dd-icon">${ASK_ICON}</span>
        <span class="hero-dd-text">
          <span class="hero-dd-name">Ask Assistant</span>
          <span class="hero-dd-desc">“${escapeHtml(q)}”</span>
        </span>
      </div>`;
      const t = it.tool;
      return `
        <a href="#${t.id}" class="hero-dd-row${best}" role="option" data-key="tool:${t.id}">
          <span class="hero-dd-icon">${t.icon}</span>
          <span class="hero-dd-text">
            <span class="hero-dd-name">${escapeHtml(t.name)}</span>
            <span class="hero-dd-desc">${escapeHtml(t.description)}</span>
          </span>
          ${it.key === firstTool && !isMobile ? `<kbd>${firstKey}</kbd>` : ''}
        </a>`;
    }).join('');
    thread.paint(html);
    homeHeroInput.setAttribute('aria-expanded', 'true');
  }

  function paintSuggestions() {
    const q = homeHeroInput.value.trim();
    if (!q) { closeSuggestions(); return; }
    if (webSuits()) {
      thread.clear();
      setWebbing(true);
      web.update(suggestionItems(q));
    } else {
      web.clear();
      setWebbing(false);
      paintThread(q);
    }
  }

  function renderHomeHeroResults() {
    const q = homeHeroInput.value.trim();
    const gen = ++heroGen;
    heroDevice = null;
    if (!q) { heroTools = []; closeSuggestions({ retract: true }); return; }
    const isMobile = window.innerWidth <= 768;
    heroTools = rankForUser(search(q, getVisibleTools({ isMobile }), { labels: CATEGORY_LABELS }).results).map(r => r.tool).slice(0, 6);
    paintSuggestions();
    if (q.length >= 3) {
      setTimeout(() => {
        if (gen !== heroGen) return;
        quickDeviceLookup(q).then(hit => {
          if (gen !== heroGen || !hit) return;
          heroDevice = hit;
          paintSuggestions();
        }).catch(() => {});
      }, 150);
    }
  }

  function closeSuggestions({ retract = false } = {}) {
    web.clear();
    setWebbing(false);
    if (retract) thread.retract(); else thread.clear();
    homeHeroInput.setAttribute('aria-expanded', 'false');
  }

  function askFromHome(q) {
    if (!q) return;
    closeSuggestions();
    homeHeroInput.value = '';
    homeHeroInput.blur();
    openAssistant({ prompt: q });
  }

  function openDevice(hit) {
    closeSuggestions();
    homeHeroInput.value = '';
    homeHeroInput.blur();
    openQuickResult(hit);
  }

  function openFirstSuggestion() {
    if (!heroTools.length && !heroDevice) renderHomeHeroResults();
    if (heroDevice) { openDevice(heroDevice); return true; }
    const first = heroTools[0];
    if (!first) return false;
    closeSuggestions();
    window.location.hash = `#${first.id}`;
    return true;
  }

  function submitHomeHero() {
    const chosen = web.active();
    if (chosen) { pick(chosen); return; }
    if (heroDevice) { openDevice(heroDevice); return; }
    askFromHome(homeHeroInput.value.trim());
  }

  homeHeroInput.addEventListener('input', () => {
    const query = homeHeroInput.value;
    closeSuggestions();
    if (query.trim()) openPalette(query);
  });
  homeHeroInput.addEventListener('focus', () => closeSuggestions());
  homeHeroInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (web.isOpen() || !homeHeroDropdown.hidden) { e.preventDefault(); closeSuggestions({ retract: true }); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (web.isOpen()) { e.preventDefault(); web.move(e.key === 'ArrowDown' ? 1 : -1); return; }
      const first = homeHeroDropdown.querySelector('.hero-dd-row');
      if (e.key === 'ArrowDown' && first && !homeHeroDropdown.hidden) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.ctrlKey) askFromHome(homeHeroInput.value.trim());
      else { const first = searchRows(homeHeroInput.value.trim())[0]; if (first) first.go(); else openPalette(homeHeroInput.value.trim()); }
    }
  });
  // Leaving the field (tabbing away, clicking elsewhere) folds the web back in.
  homeHeroInput.addEventListener('blur', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (a === homeHeroInput || homeHeroDropdown.contains(a)) return;
      closeSuggestions();
    }, 120);
  });

  homeHeroSubmitBtn?.addEventListener('click', () => openPalette(homeHeroInput.value.trim()));
  homeHeroDropdown.addEventListener('keydown', (e) => {
    const rows = [...homeHeroDropdown.querySelectorAll('.hero-dd-row')];
    const i = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' && i > -1) { e.preventDefault(); rows[Math.min(i + 1, rows.length - 1)].focus(); }
    if (e.key === 'ArrowUp' && i > -1) { e.preventDefault(); (i === 0 ? homeHeroInput : rows[i - 1]).focus(); }
    if (e.key === 'Enter' && document.activeElement?.classList.contains('hero-dd-row') && document.activeElement.tagName !== 'A') { e.preventDefault(); document.activeElement.click(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openFirstSuggestion(); }
    if (e.key === 'Escape') { closeSuggestions(); homeHeroInput.focus(); }
  });

  homeHeroDropdown.addEventListener('click', (e) => {
    const deviceRow = e.target.closest('.hero-dd-device');
    if (deviceRow && heroDevice) { openDevice(heroDevice); return; }
    const aiRow = e.target.closest('.hero-dd-ai');
    if (aiRow) askFromHome(aiRow.dataset.aiPrompt || homeHeroInput.value.trim());
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#home-search-wrap') && !e.target.closest('.sw')) closeSuggestions();
  });
  // Leaving Home folds the web away; resizing across the desktop/phone line switches style.
  window.addEventListener('hashchange', () => closeSuggestions());
  let wasWeb = webSuits();
  window.addEventListener('resize', () => {
    const now = webSuits();
    if (now !== wasWeb) { wasWeb = now; if (homeHeroInput.value.trim() && document.activeElement === homeHeroInput) paintSuggestions(); else closeSuggestions(); }
  });
}

/* Mailto link reliability on desktop & mobile */
document.addEventListener('click', (e) => {
  const mailAnchor = e.target.closest('a[href^="mailto:"]');
  if (mailAnchor) {
    mailAnchor.setAttribute('target', '_top');
  }
});

/* --------------- init --------------- */

// Both the hero eyebrow and the feature tile count come from the registry,
// so the number on the page can never drift from the number of tools.
for (const id of ['home-tool-count']) {
  const el = $(id);
  if (el) el.textContent = `${PUBLIC_TOOLS.length}`;
}

// The privacy claim is counted, not asserted: mark one more tool `offline:
// false` and the sentence on the home page corrects itself.
const onlineCount = $('home-online-count');
if (onlineCount) onlineCount.textContent = `${PUBLIC_TOOLS.length - OFFLINE_TOOLS.length}`;

// "Start fresh" (tool menu): the open tool is opened again with nothing kept.
window.addEventListener('toolbox:reopen-tool', (e) => { if (currentPage === 'tool' && currentToolId === e.detail?.id) openTool(currentToolId); });

/* Shortcuts under the Home search: the person's own choice from Settings, or the most used. */
function renderQuickRow() {
  const quickRow = $('home-quick');
  if (!quickRow) return;
  void refreshContinuations();
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const tools = homeShortcutTools(getVisibleTools({ isMobile }));
  // Icons only (Settings → General): no visible label; the name stays for screen readers.
  const iconsOnly = getSetting('homeShortcutStyle') === 'icons';
  const tiles = getSetting('homeShortcutStyle') === 'tiles';
  quickRow.dataset.style = tiles ? 'tiles' : iconsOnly ? 'icons' : 'text';
  // Even rows: 5 or 6 icons make 3 and 3 on a phone, 7 or 8 make 4 and 4.
  const n = tools.length;
  quickRow.style.setProperty('--qcols', String(isMobile ? (n <= 4 ? n : n <= 6 ? 3 : 4) : (n <= 6 ? n : 4)));
  quickRow.innerHTML = tools.map((t, i) => iconsOnly
    ? `<a class="home-quick-item lp-chip" data-shortcut="${t.id}" href="#${t.id}" style="--k:${i}" aria-label="${escapeHtml(t.name)}">
        <span class="home-quick-icon">${t.icon}</span>
      </a>`
    : `<a class="home-quick-item lp-chip" data-shortcut="${t.id}" href="#${t.id}" style="--k:${i}">
        <span class="home-quick-icon">${t.icon}</span>
        <span>${escapeHtml(t.name)}</span>
        ${tiles ? `<small>${escapeHtml(t.description || '')}</small>` : ''}
      </a>`).join('');
}
renderQuickRow();
// Lifting the finger after opening a long-press menu is not a shortcut tap.
$('home-quick')?.addEventListener('click', (event) => {
  if (event.target.closest('[data-shortcut]') && menuOpenedRecently()) {
    event.preventDefault(); event.stopPropagation();
  }
}, true);
const shortcutMenu = (event) => {
  const tile = event.target.closest('[data-shortcut]');
  if (!tile) return;
  event.preventDefault(); event.stopPropagation();
  const id = tile.dataset.shortcut, tool = BY_ID.get(id);
  const visible = getVisibleTools({ isMobile: innerWidth <= 768 });
  openContextMenu({ x: event.clientX, y: event.clientY, title: tool.name, items: [
    { label: 'Edit', action: async () => {
      const ids = editableShortcutIds(visible);
      const { pickTool } = await import('./lib/tool-picker.js');
      const choice = await pickTool({ title: 'Edit shortcut', message: 'Choose the tool for this shortcut.',
        tools: visible.filter(t => !t.hidden && t.id !== 'assistant' && (t.id === id || !ids.includes(t.id))) });
      if (choice && ids.includes(id)) { setShortcutIds(ids.map(value => value === id ? choice : value)); $('home-quick')?.querySelector(`[data-shortcut="${choice}"]`)?.focus({ preventScroll: true }); }
    } },
    ...(suggestionReason(id) ? [{label:'Suggest this tool less',action:()=>{dismissSuggestion(id);renderQuickRow();}}] : []),
    { label: 'Remove', danger: true, action: async () => {
      if (await showDialog({ type: 'confirm', title: 'Remove shortcut?', message: `Remove ${tool.name} from Home? You can add it again in Settings.`, confirmText: 'Remove', destructive: true })) setShortcutIds(editableShortcutIds(visible).filter(value => value !== id));
    } },
  ] });
};
$('home-quick')?.addEventListener('contextmenu', shortcutMenu);
$('home-quick')?.addEventListener('keydown', (event) => {
  if (!(event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) return;
  const tile = event.target.closest('[data-shortcut]'); if (!tile) return;
  event.preventDefault(); event.stopPropagation(); const rect = tile.getBoundingClientRect();
  shortcutMenu({ target: tile, clientX: rect.left + rect.width / 2, clientY: rect.bottom, preventDefault() {}, stopPropagation() {} });
});
onSettingsChange((next, prev) => { if (next.homeShortcuts !== prev?.homeShortcuts || next.homeShortcutStyle !== prev?.homeShortcutStyle || next.usageLearning !== prev?.usageLearning || next.keepToolWork !== prev?.keepToolWork) renderQuickRow(); });
let usageRefresh = null;
window.addEventListener('toolbox:usagechange', () => { clearTimeout(usageRefresh); usageRefresh=setTimeout(()=>{if(currentPage==='home'&&!$('home-hero-input')?.value)renderQuickRow();},500); });
let catalogueMobile = window.innerWidth <= 768;
window.addEventListener('resize', () => {
  const mobile = window.innerWidth <= 768;
  if (mobile === catalogueMobile) return;
  catalogueMobile = mobile;
  renderGrid(getVisibleTools({isMobile:mobile})); renderQuickRow();
  if (currentPage === 'tool' && !interfaceAvailable(currentToolId,mobile)) window.location.hash = '#home';
}, {passive:true});
// Private tools given or taken away: the grid and shortcuts follow, and an open one that is no
// longer allowed closes.
window.addEventListener('toolbox:admin-access', () => {
  runSearch();
  renderQuickRow();
  if (currentPage === 'tool' && currentToolObj?.admin && !canUseTool(currentToolObj)) window.location.hash = '#home';
});

/* Files stay reachable from the primary navigation at all times. */
function reflectSavedWork() {
  document.querySelectorAll('.nav-link[data-page="saved"]').forEach(el => { el.hidden = false; });
}
artifacts.onChange(reflectSavedWork);
reflectSavedWork();

// Right-click menus for tool links, the open tool and the page (js/lib/global-menus.js).
installLongPress();
// Files behave the same everywhere: drag, Space to preview, the file menu (before the page menu).
installFileSurface();
installGlobalMenus({ getTool: () => (currentPage === 'tool' && currentToolObj ? { tool: currentToolObj, instance: currentToolInstance } : null) });
installTextActions();
installSquircleSelection();
installTouchSelection();
installViewportSize();
installAssistantShortcut();
// What Ctrl/Cmd+K brings into the Assistant: the open tool (or Files) as it is right now.
setContextSource(() => ({ page: currentPage === 'files' ? 'saved' : currentPage, tool: currentToolObj, instance: currentToolInstance, root: viewportContent }));

initTheme();
installMotion();

installSettingsUI();
initSupporterProfile();
installHeaderMenu();
initMessageNotifications();
startReminderClock();
startAutomationClock();
// Newsletters from the owner (Toolbox Admin → Newsletter) arrive in notifications while they are live.
import('./lib/broadcasts.js').then(m => m.startBroadcasts()).catch(() => {});
// Signed-in visitors usually ask the Assistant something: wake its service early, off the critical path.
if (getCurrentUser()) (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => {
  import('./lib/model-gateway.js').then(m => m.warmGateway()).catch(() => {});
  // Fetch the Assistant's code ahead of time, so the pop-up opens and answers without a download.
  if (!navigator.connection?.saveData) import('./tools/assistant.js').catch(() => {});
}, { timeout: 6000 });
  initWorkspace({ main: () => ({ id: currentPage === 'tool' ? currentToolId : null, instance: currentToolInstance, host: viewportContent }) });
  initScrollNarrative();
  initHomeScrollNarrative();

const isStandalone = new URLSearchParams(window.location.search).get('standalone') === 'true';
if (isStandalone) {
  document.body.classList.add('standalone-mode');
}

// Installed or in a tab? (html.webapp, and the browser's own install prompt for the banner.)
installWebAppMode();
mountInstallBanner($('install-banner'));

// Swipe from the left edge to go back; swipe sideways between Home, Tools and Files (Settings → General).
installGestures({ back: backGesture, main: () => MAIN_PAGE[currentPage] || null, goMain: goMainPage });

const isMobileInit = typeof window !== 'undefined' && window.innerWidth <= 768;
renderGrid(getVisibleTools({ isMobile: isMobileInit }));
installCategoryChips();
handleHash();

// Mobile Nav Indicator & Micro-haptics
window.addEventListener('resize', updateMobileNavIndicator, { passive: true });
document.getElementById('mobile-nav')?.addEventListener('click', (e) => {
  if (e.target.closest('.mob-nav-item')) {
    try { navigator.vibrate?.(6); } catch (err) {}
    setTimeout(updateMobileNavIndicator, 50);
  }
});
requestAnimationFrame(updateMobileNavIndicator);

// Assistant evaluation harness (js/lib/assistant/eval/README.md). Lazy: nothing loads until called.
window.toolboxEvalLoad = () => import('./lib/assistant/eval/runner.js');
if (/assistant-eval/.test(window.location.search) || window.__TOOLBOX_EVAL__) {
  window.toolboxEvalLoad().then((m) => { window.toolboxEval = { run: m.run, cases: m.cases }; }).catch(() => {});
}

