import {runWorkspace} from '../lib/code-tutor/workspace-runner.js';
import {LANGS} from '../lib/playground/languages.js';
import {PipelineState,renderPipeline} from '../lib/playground/ml-pipeline.js';
/* ============================================================
   Code Tutor — a private tool

   Learn to code the freeCodeCamp way: certifications made of
   sections made of small steps. Each step explains one idea, gives
   starting code and a list of tests; "Check your code" runs the
   tests against what you wrote and marks each one, and passing them
   all unlocks the next step. Progress, your code for every step and
   a daily streak are kept for your account on this device; finishing
   a path earns its certificate.

     Map      every path, its sections, and a grid of steps you can
              jump into; the next step to do is one tap away
     Lesson   instructions and tests | editor | live preview (web)
              or console (JavaScript, Python); tabs on phones

   Tests run off the page: JavaScript in a Worker, web pages in a
   frame with scripts off, Python in Pyodide (lib/code-tutor/runner.js).
   Motion is transform and opacity only.
   ============================================================ */

import { PATHS, PATH_BY_ID, STEP_BY_ID, sectionOf, nextStep, prevStep, lessonHtml } from '../lib/code-tutor/curriculum.js';
import { runJs, runPython, warmPython, paintFrame, runWebChecks, stopPython } from '../lib/code-tutor/runner.js';
import { createProgress } from '../lib/code-tutor/progress.js';
import { runCompiled } from '../lib/code-tutor/compiled.js';
import { loadCodeMirror } from '../lib/playground/editor.js';
import { getCurrentUser } from '../lib/supabase.js';
import { tbConfirm } from '../lib/dialog.js';
import { withGlossary, lookupTerm, explainError, askTutor } from '../lib/code-tutor/tutor.js';

const GLIDE = 'cubic-bezier(.22, 1, .36, 1)';
const reduced = () => typeof document === 'undefined' || typeof document.body?.animate !== 'function'
  || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = (p, s = 18, w = 1.9) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M7 7l10 10M17 7 7 17"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 4v5h5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.8"/><path d="M12 17.2h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.3 1 2.2h5.2c0-.9.4-1.7 1-2.2A6 6 0 0 0 12 3z"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.6.3 1.6 1.2 2.6 2.2 2.6-.6-3 .3-5.6.8-8z"/>',
  award: '<circle cx="12" cy="9" r="5.5"/><path d="M8.6 13.4 7.5 21l4.5-2.5 4.5 2.5-1.1-7.6"/>',
  steps: '<path d="M4 18h5v-5h5V8h5V4"/>',
  map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  code: '<path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  term: '<path d="M4 6l6 6-6 6M12 18h8"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
};
// One glyph per path, drawn large on its card.
const GLYPH = {
  web: '<path d="M4 5h16v14H4z"/><path d="M4 9h16"/><path d="M9 13l-2 2 2 2M15 13l2 2-2 2"/>',
  javascript: '<path d="M4 4h16v16H4z"/><path d="M11 9v6.2a1.8 1.8 0 0 1-3.4.8"/><path d="M17 10.2a2 2 0 0 0-3.7.7c0 2.4 3.9 1.6 3.9 4a2 2 0 0 1-3.8.7"/>',
  python: '<path d="M12 3c-3 0-4.5 1.2-4.5 3v2.5H12v1H6c-2 0-3 1.6-3 3.6S4 16.5 6 16.5h1.5V14c0-1.7 1.3-3 3-3h3c1.7 0 3-1.3 3-3V6c0-1.8-1.6-3-4.5-3z"/><path d="M12 21c3 0 4.5-1.2 4.5-3v-2.5H12v-1h6c2 0 3-1.6 3-3.6S20 7.5 18 7.5h-1.5"/><path d="M10 5.6h.01M14 18.4h.01"/>',
  java: '<path d="M5 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M9 3.5c-1 1 1 2 0 3.5M12.5 3.5c-1 1 1 2 0 3.5"/><path d="M4 21h14"/>',
  cpp: '<path d="M11.5 7.5A5 5 0 1 0 11.5 16.5"/><path d="M15 12h4M17 10v4"/><path d="M15 6.5h3M16.5 5v3" opacity=".6"/>',
  swift: '<path d="M20 15c1.3 2.6.7 4.6-.2 5.3-.9-.8-2.6-1.4-4.6-.9-4.6 1.1-9.4-.9-12.2-5.4 2.8 2.2 6.4 3.4 9.6 2.4-3.4-2.3-6.4-5.6-8-8.6 2.6 2.6 6 5 8.8 6.4-1.9-2-3.6-4.6-4.6-7 3.6 3.3 7.4 6 9 7 .6-2.6-.5-6-2.8-8.4 4 2 6.3 6 5 10.2z"/>',
  // The workspace courses: a mark of their own each, in the language's own colour.
  'stack-vite-react': '<ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/><circle cx="12" cy="12" r="1.3"/>',
  'stack-vite-react-ts': '<ellipse cx="10" cy="11" rx="7.5" ry="3"/><ellipse cx="10" cy="11" rx="7.5" ry="3" transform="rotate(60 10 11)"/><ellipse cx="10" cy="11" rx="7.5" ry="3" transform="rotate(120 10 11)"/><rect x="14" y="14" width="8" height="8" rx="1.5"/><path d="M16 17h4M18 17v3.5"/>',
  'stack-vite-vanilla': '<path d="M3 4l9 16 9-16"/><path d="M13.5 3 9 11.5h4l-1.5 6.5 5-9h-4L14 3z"/>',
  'stack-vite-vue': '<path d="M2.5 4h4.2L12 13.2 17.3 4h4.2L12 20.5z"/><path d="M6.7 4 12 13.2 17.3 4h-3.4L12 7.4 10.1 4z"/>',
  'stack-game': '<path d="M6.5 8h11a4 4 0 0 1 3.9 4.9l-1 4.4a2.3 2.3 0 0 1-4 .9L14.6 16H9.4l-1.8 2.2a2.3 2.3 0 0 1-4-.9l-1-4.4A4 4 0 0 1 6.5 8z"/><path d="M7.5 11v3M6 12.5h3"/><path d="M15.5 12h.01M17.5 13.5h.01"/>',
  'stack-express': '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/><path d="M12 10v4"/><path d="M14 7h4M14 17h4"/>',
  'stack-node-cli': '<path d="M12 2.5 20.5 7.3v9.4L12 21.5 3.5 16.7V7.3z"/><path d="m8 10 3 2-3 2M12.5 15H16"/>',
  'stack-python-data': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8.5h18M9 3v18"/><path d="M12.5 17v-3M15.5 17v-5.5M18.5 17v-2"/>',
  'stack-php': '<ellipse cx="12" cy="12" rx="10" ry="6.5"/><path d="M6.2 14.5 7.3 9.5h1.9a1.4 1.4 0 0 1 0 2.8H7.8"/><path d="M11 8.5 10 14.5M10.6 11.2h2.2l-.6 3.3"/><path d="M14.8 14.5l1.1-5h1.9a1.4 1.4 0 0 1 0 2.8h-1.4"/>',
  'stack-ml-classification': '<path d="M4 20 20 4" stroke-dasharray="2.5 2.5"/><circle cx="7" cy="8" r="1.4"/><circle cx="10" cy="5.5" r="1.4"/><circle cx="5" cy="12" r="1.4"/><path d="M14 16.5h3M15.5 15v3"/><path d="M17.5 12.5h3M19 11v3"/><path d="M12.5 19.5h3M14 18v3"/>',
  'stack-ml-regression': '<path d="M3 3v18h18"/><path d="M6 17 19 7"/><circle cx="7.5" cy="13.5" r="1.2"/><circle cx="10.5" cy="14.5" r="1.2"/><circle cx="12" cy="10" r="1.2"/><circle cx="15.5" cy="10.5" r="1.2"/><circle cx="17.5" cy="6.5" r="1.2"/>',
  'stack-cpp-project': '<path d="M8 3h9l4 4v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M3 7v12a2 2 0 0 0 2 2h10"/><path d="M14 9.5a3 3 0 1 0 0 5"/><path d="M16.5 12h3M18 10.5v3" opacity=".7"/>',
  'stack-c': '<path d="M12 2.5 20.5 7.3v9.4L12 21.5 3.5 16.7V7.3z"/><path d="M14.8 9.4a4 4 0 1 0 0 5.2"/>',
  'stack-sql': '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13"/><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
  'stack-typescript': '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M6.5 11h6M9.5 11v7"/><path d="M18 11.6a2 2 0 0 0-3.6.6c0 2.2 3.8 1.5 3.8 3.7a2 2 0 0 1-3.8.7"/>',
  'stack-lua': '<circle cx="11" cy="13" r="7.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="13.5" cy="10.5" r="2" fill="currentColor"/>',
  'stack-blank': '<rect x="4" y="4" width="16" height="16" rx="2.5" stroke-dasharray="3 2.5"/><path d="M12 9v6M9 12h6"/>',
  'stack-csharp': '<path d="M12 2.5 20.5 7.3v9.4L12 21.5 3.5 16.7V7.3z"/><path d="M11.5 9.6a3.2 3.2 0 1 0 0 4.8"/><path d="M14.5 10.5h4M14.5 13.5h4M15.7 9v6M17.3 9v6"/>',
  'stack-go': '<path d="M2 9.5h4M1 12.5h4M3 15.5h3"/><path d="M17.5 8.6a5 5 0 1 0 .9 5.4H14"/><circle cx="20.5" cy="12" r="1.5"/>',
  'stack-rust': '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/><path d="M9.5 15V9h2.8a1.6 1.6 0 0 1 0 3.2H9.5M12 12.2l2.5 2.8"/>',
  'stack-ruby': '<path d="M7 3.5h10l4.5 5.5L12 21 2.5 9z"/><path d="M2.5 9h19M7 3.5 9.5 9 12 21l2.5-12L17 3.5"/>',
  'stack-scala': '<path d="M6 4.5c0 1.6 12 2.4 12 4V5.3c0-1.6-12-2.4-12-4z"/><path d="M6 10.5c0 1.6 12 2.4 12 4v-3.2c0-1.6-12-2.4-12-4z"/><path d="M6 16.5c0 1.6 12 2.4 12 4v-3.2c0-1.6-12-2.4-12-4z"/>',
  'stack-haskell': '<path d="M3 4l5 8-5 8"/><path d="M8 4l10 16"/><path d="M8 20l4-6.4"/><path d="M15 10h6M16.5 14H21"/>',
  'stack-perl': '<circle cx="12" cy="13" r="7.5"/><path d="M9 10.5a3.5 3.5 0 0 1 3-1.8"/><path d="M12 2.5v3M10 4h4"/>',
  'stack-bash': '<rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M2.5 8h19"/><path d="M8 11v6.5M6.3 12.5a1.7 1.7 0 0 1 3.4 0c0 2-3.4 1.5-3.4 3.3a1.7 1.7 0 0 0 3.4 0"/><path d="M12.5 17H17"/>',
  'stack-pascal': '<circle cx="12" cy="4.5" r="1.4"/><circle cx="9" cy="10" r="1.4"/><circle cx="15" cy="10" r="1.4"/><circle cx="6" cy="15.5" r="1.4"/><circle cx="12" cy="15.5" r="1.4"/><circle cx="18" cy="15.5" r="1.4"/><path d="M3 20.5h18"/>',
  'stack-r': '<ellipse cx="12" cy="10" rx="10" ry="6.5"/><path d="M9.5 20.5V8.5h5a2.6 2.6 0 0 1 0 5.2h-5M13.5 13.7l3.5 6.8"/>',
  'stack-ocaml': '<path d="M2.5 18c1.5 0 2-2 2.5-4 .6-2.3 1.6-6 4-6 2 0 2.2 2.6 3 2.6S13.4 6.5 16 6.5c2.3 0 3 2.7 3 5.5V18"/><path d="M19 12c1.5 0 2.5-1 2.5-2.5"/><path d="M6.5 14v6M15 14v6"/>',
  'stack-elixir': '<path d="M12 2.5c3.5 4.2 6 8 6 11.3a6 6 0 0 1-12 0C6 10.5 8.5 6.7 12 2.5z"/><path d="M10 16.5a2.5 2.5 0 0 1-1-2.5"/>',
  'stack-zig': '<path d="M3 5h11L4 19h17"/><path d="M14 5l3-2M7 19l-3 2"/><path d="M17 5h4M3 19h1"/>',
};
const OUT_LABEL = { web: 'Preview', js: 'Console', python: 'Console', java: 'Console', cpp: 'Console', swift: 'Console' };
const MODE = { web: 'htmlmixed', js: 'javascript', python: 'python', java: 'text/x-java', cpp: 'text/x-c++src', swift: 'swift' };
const COMPILED = new Set(['java', 'cpp', 'swift']);
const mod = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '') ? '⌘' : 'Ctrl';
const isPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 820px)').matches;

/** Elements rise into place, a step apart. */
function cascade(els, { y = 14, step = 50, dur = 460, delay = 0, scale = 1 } = {}) {
  if (reduced()) return;
  [...els].filter(Boolean).forEach((el, i) => el.animate(
    [{ opacity: 0, transform: `translateY(${y}px)${scale !== 1 ? ` scale(${scale})` : ''}` }, { opacity: 1, transform: 'none' }],
    { duration: dur, delay: delay + i * step, easing: GLIDE, fill: 'backwards' }));
}

function countUp(el, to, { suffix = '', dur = 700 } = {}) {
  if (!el) return;
  const target = Number(to) || 0;
  if (reduced() || target < 2) { el.textContent = `${target}${suffix}`; return; }
  const t0 = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    el.textContent = `${Math.round(target * (1 - Math.pow(1 - k, 3)))}${suffix}`;
    if (k < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const ring = (p, size = 54, stroke = 5) => {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<svg class="ct-ring-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ct-ring-track"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ct-ring-fill" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p)).toFixed(2)}" data-c="${c.toFixed(2)}" data-p="${p}"/></svg>`;
};

export default {
  render(container) {
    this.container = container;
    this._alive = true;
    const user = getCurrentUser();
    this.progress = createProgress(user?.id || 'anon');
    this.userName = user?.displayName || user?.username || '';
    this.open = new Set();
    this.tutorLog = new Map();   // step id → [{ q, a }] for this visit
    container.innerHTML = '<div class="ct"><div class="ct-stage"></div></div>';
    this.root = container.querySelector('.ct');
    this.stage = container.querySelector('.ct-stage');
    this.onClick = (e) => this.click(e);
    this.onKey = (e) => this.key(e);
    this.onSubmit = (e) => { if (e.target.closest('.ct-tutor-form')) { e.preventDefault(); this.tutorAsk('ask', e.target.querySelector('input').value); } };
    container.addEventListener('click', this.onClick);
    container.addEventListener('submit', this.onSubmit);
    document.addEventListener('keydown', this.onKey, true);
    this.showHome({ first: true });
  },

  destroy() {
    this._alive = false;
    clearTimeout(this.saveTimer);
    clearTimeout(this.previewTimer);
    this.container?.removeEventListener('click', this.onClick);
    this.container?.removeEventListener('submit', this.onSubmit);
    this.tutorAbort?.abort();
    this.workspaceAbort?.abort();
    document.removeEventListener('keydown', this.onKey, true);
    this.flushSave();
    stopPython();
    this.container = null;
  },

  /* ================= views ================= */

  /** Swaps the stage's content with a short cross-slide. */
  swap(html, dir = 1, after) {
    const paint = () => {
      this.stage.innerHTML = html;
      after?.();
      if (!reduced()) this.stage.firstElementChild?.animate([{ opacity: 0, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: 'none' }], { duration: 380, easing: GLIDE });
    };
    const old = this.stage.firstElementChild;
    if (!old || reduced()) { paint(); return; }
    old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 18}px)` }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.then(paint, paint);
  },

  /* ---------------- the map ---------------- */

  showHome({ first = false, focus = null } = {}) {
    this.flushSave();
    this.view = 'home';
    this.step = null;
    this.cm = null;
    const P = this.progress;
    const all = PATHS.flatMap(p => p.steps);
    const done = P.doneCount(all);
    const certs = PATHS.filter(p => P.state.certs[p.id]).length;
    const last = P.state.last && STEP_BY_ID.get(P.state.last);
    // Where to pick up: after the last step opened (or on it, if unfinished); the very first step on a first visit.
    const resume = last ? (P.isDone(last.id) ? nextStep(last) || last : last) : PATHS[0].steps[0];
    if (focus) this.open.add(focus);
    else if (!this.open.size) this.open.add(resume?.path || 'web');

    this.resumeId = resume?.id || null;
    const html = `<div class="ct-view ct-home">
      <header class="ct-hero">
        <div class="ct-hero-copy">
          <span class="ct-kicker">${ico(I.code, 15)} Code Tutor</span>
          <h2>${this.greeting(done)}</h2>
          <p>Small steps, real code, instant feedback. Pass every test in a step to unlock the next, and finish a path to earn its certificate.</p>
        </div>
        <div class="ct-stats">
          <div class="ct-stat"><span class="ct-stat-icon">${ico(I.steps, 18)}</span><b data-count="${done}">0</b><small>of ${all.length} steps</small></div>
          <div class="ct-stat"><span class="ct-stat-icon is-flame">${ico(I.flame, 18)}</span><b data-count="${P.streak()}">0</b><small>day streak</small></div>
          <div class="ct-stat"><span class="ct-stat-icon">${ico(I.award, 18)}</span><b data-count="${certs}">0</b><small>of ${PATHS.length} certificates</small></div>
        </div>
      </header>
      ${!done && !this.welcomeDismissed() ? this.welcomeHtml() : ''}
      ${resume ? this.resumeHtml(resume) : ''}
      <section class="ct-paths">${PATHS.map(p => this.pathHtml(p)).join('')}</section>
    </div>`;
    this.swap(html, first ? 0 : -1, () => {
      const v = this.stage.querySelector('.ct-home');
      cascade([v.querySelector('.ct-hero-copy'), ...v.querySelectorAll('.ct-stat'), v.querySelector('.ct-welcome'), v.querySelector('.ct-resume'), ...v.querySelectorAll('.ct-path')], { step: 60 });
      v.querySelectorAll('[data-count]').forEach(el => countUp(el, el.dataset.count));
      v.querySelectorAll('.ct-path.is-open .ct-cell').forEach((c, i) => this.popCell(c, i));
      this.animateRings(v);
    });
  },

  welcomeDismissed() { try { return localStorage.getItem('toolbox.codeTutor.welcomed') === '1'; } catch { return false; } },

  /** First visit: how a lesson works, in three steps, and where a beginner should start. */
  welcomeHtml() {
    const how = [
      [I.book, 'Read', 'Each step teaches one small idea in plain words. Tap an underlined word to see what it means.'],
      [I.code, 'Type', 'Change the code in the editor. Mistakes are normal: nothing breaks, and Reset brings the starting code back.'],
      [I.play, 'Check', `Press Check your code (${mod} ↵). Green ticks mean you got it; red ones tell you what to look at.`],
    ];
    return `<section class="ct-welcome" aria-label="New to coding?">
      <button type="button" class="ct-icon-btn ct-welcome-x" data-welcome-close aria-label="Hide this">${ico(I.x, 16)}</button>
      <div class="ct-welcome-head"><strong>New to coding? You are in the right place.</strong>
        <span>No experience needed. Start with <b>Responsive Web Design</b>: you see what your code does straight away.</span></div>
      <ol class="ct-welcome-steps">${how.map(([g, t, d], i) => `<li style="--i:${i}"><span class="ct-welcome-n">${ico(g, 18)}</span><div><strong>${i + 1}. ${t}</strong><span>${d}</span></div></li>`).join('')}</ol>
      <p class="ct-welcome-tutor">${ico(I.spark, 16)} Stuck? Every lesson has a tutor that explains things more simply, tells you why your code is not passing yet, and answers your questions without just giving the answer away.</p>
    </section>`;
  },

  greeting(done) {
    const name = this.userName ? esc(this.userName.split(/\s+/)[0]) : '';
    if (!done) return name ? `Welcome, ${name}. Let's write some code.` : 'Learn to code, one step at a time.';
    return name ? `Keep going, ${name}.` : 'Keep going.';
  },

  resumeHtml(step) {
    const path = PATH_BY_ID.get(step.path), sec = sectionOf(step);
    const fresh = !this.progress.doneCount(path.steps);
    return `<button type="button" class="ct-resume" data-step="${esc(step.id)}" style="--accent:${path.accent}">
      <span class="ct-resume-glyph">${ico(GLYPH[path.id]||I.code, 26, 1.6)}</span>
      <span class="ct-resume-text"><small>${fresh ? 'Start here' : 'Continue where you left off'}</small><strong>${esc(sec.title)}</strong><span>Step ${step.n}: ${esc(step.title)}</span></span>
      <span class="ct-resume-go">${fresh ? 'Start' : 'Continue'} ${ico(I.next, 16, 2.2)}</span>
    </button>`;
  },

  pathHtml(path) {
    const P = this.progress;
    const d = P.doneCount(path.steps), n = path.steps.length, p = d / n;
    const open = this.open.has(path.id);
    const cert = P.state.certs[path.id];
    return `<article class="ct-path${open ? ' is-open' : ''}${cert ? ' is-certified' : ''}" data-path="${path.id}" style="--accent:${path.accent}">
      <button type="button" class="ct-path-head" data-toggle-path="${path.id}" aria-expanded="${open}">
        <span class="ct-path-glyph">${ico(GLYPH[path.id]||I.code, 30, 1.5)}</span>
        <span class="ct-path-text"><strong>${esc(path.title)}</strong><small>${esc(path.blurb)}</small></span>
        <span class="ct-ring" title="${d} of ${n} steps">${ring(p)}<b>${Math.round(p * 100)}%</b></span>
        <span class="ct-chev">${ico(I.next, 18, 2.2)}</span>
      </button>
      <div class="ct-path-body"><div class="ct-path-inner">
        ${cert ? `<div class="ct-cert-banner">${ico(I.award, 18)} <span>Certified ${new Date(cert).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}</span><button type="button" class="ct-link" data-cert="${path.id}">View certificate</button></div>` : ''}
        ${path.sections.map((sec, i) => this.sectionHtml(path, sec, i)).join('')}
      </div></div>
    </article>`;
  },

  sectionHtml(path, sec, i) {
    const P = this.progress;
    const d = P.doneCount(sec.steps), n = sec.steps.length;
    const next = sec.steps.find(s => !P.isDone(s.id));
    return `<div class="ct-sec${d === n ? ' is-done' : ''}">
      <div class="ct-sec-head">
        <span class="ct-sec-n">${d === n ? ico(I.check, 14, 2.6) : i + 1}</span>
        <div class="ct-sec-title"><h4>${esc(sec.title)}</h4><p>${esc(sec.blurb)}</p></div>
        <span class="ct-sec-count">${d}/${n}</span>
      </div>
      <div class="ct-cells" role="list">${sec.steps.map(s => `<button type="button" role="listitem" class="ct-cell${P.isDone(s.id) ? ' is-done' : ''}${this.resumeId === s.id ? ' is-next' : ''}" data-step="${esc(s.id)}" title="Step ${s.n}: ${esc(s.title)}" aria-label="Step ${s.n}: ${esc(s.title)}${P.isDone(s.id) ? ' (done)' : ''}">${s.n}</button>`).join('')}</div>
      <button type="button" class="ct-sec-go" data-step="${esc((next || sec.steps[0]).id)}">${d === n ? 'Review' : d ? 'Continue' : 'Start'} ${ico(I.next, 15, 2.2)}</button>
    </div>`;
  },

  popCell(c, i) {
    if (reduced()) return;
    c.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 120 + Math.min(i, 40) * 14, easing: 'cubic-bezier(.32, .72, 0, 1)', fill: 'backwards' });
  },

  animateRings(scope) {
    scope.querySelectorAll('.ct-ring-fill').forEach((c) => {
      const full = Number(c.dataset.c), p = Number(c.dataset.p);
      if (reduced()) return;
      c.animate([{ strokeDashoffset: full }, { strokeDashoffset: full * (1 - p) }], { duration: 1000, delay: 200, easing: GLIDE, fill: 'backwards' });
    });
  },

  togglePath(id) {
    const card = this.stage.querySelector(`.ct-path[data-path="${id}"]`);
    if (!card) return;
    const open = !card.classList.contains('is-open');
    card.classList.toggle('is-open', open);
    card.querySelector('.ct-path-head').setAttribute('aria-expanded', String(open));
    if (open) { this.open.add(id); card.querySelectorAll('.ct-cell').forEach((c, i) => this.popCell(c, i)); cascade(card.querySelectorAll('.ct-sec, .ct-cert-banner'), { y: 8, step: 40, dur: 380 }); }
    else this.open.delete(id);
  },

  /* ---------------- a lesson ---------------- */

  async showLesson(id, dir = 1) {
    const step = STEP_BY_ID.get(id);
    if (!step) return;
    this.flushSave();
    const first = this.view !== 'lesson';
    this.view = 'lesson';
    this.tutorAbort?.abort();
    this.workspaceAbort?.abort();
    this.step = step;
    this.passed = false;
    this.lastRun = null;
    this.progress.open(step.id);
    const path = PATH_BY_ID.get(step.path), sec = sectionOf(step);
    const lang = path.lang;
    const code = this.progress.codeFor(step.id) ?? step.seed;
    const done = this.progress.isDone(step.id);

    // Same section and the lesson is already on screen: change its content in place, editor and all.
    if (!first && this.stage.querySelector('.ct-lesson')?.dataset.section === `${step.path}/${step.section}`) {
      this.fillLesson({ step, path, sec, lang, code, done, dir });
      return;
    }
    const html = `<div class="ct-view ct-lesson" data-lang="${lang}" data-section="${step.path}/${step.section}" style="--accent:${path.accent}">
      <div class="ct-lbar">
        <button type="button" class="ct-icon-btn" data-home aria-label="All lessons" title="All lessons">${ico(I.map, 18)}</button>
        <div class="ct-crumbs"><span class="ct-crumb-path">${esc(path.short)}</span><span class="ct-crumb-sep">/</span><span class="ct-crumb-sec">${esc(sec.title)}</span></div>
        <div class="ct-segs" aria-hidden="true"></div>
        <div class="ct-lnav">
          <button type="button" class="ct-icon-btn" data-prev aria-label="Previous step">${ico(I.back, 18, 2.2)}</button>
          <span class="ct-count"></span>
          <button type="button" class="ct-icon-btn" data-next aria-label="Next step">${ico(I.next, 18, 2.2)}</button>
        </div>
      </div>
      <div class="ct-tabs" role="tablist">
        <span class="ct-tab-pill" aria-hidden="true"></span>
        <button type="button" role="tab" data-tab="learn" aria-selected="true">${ico(I.book, 16)} Lesson</button>
        <button type="button" role="tab" data-tab="code" aria-selected="false">${ico(I.code, 16)} Code</button>
        <button type="button" role="tab" data-tab="out" aria-selected="false">${ico(lang === 'web' ? I.eye : I.term, 16)} ${(OUT_LABEL[lang]||(lang==='stack-web'?'Preview':'Console'))}</button>
      </div>
      <section class="ct-pane ct-learn" data-pane="learn"><div class="ct-learn-scroll"></div></section>
      <section class="ct-pane ct-code" data-pane="code">
        <div class="ct-file"><span class="ct-file-dot"></span><span class="ct-file-name">${esc(path.file)}</span><button type="button" class="ct-file-btn" data-reset title="Reset this step">${ico(I.reset, 15)} Reset</button></div>
        <div class="ct-editor"></div>
      </section>
      <section class="ct-pane ct-out" data-pane="out">
        <div class="ct-file"><span class="ct-file-dot is-out"></span><span class="ct-file-name">${(OUT_LABEL[lang]||(lang==='stack-web'?'Preview':'Console'))}</span>${lang === 'web' ? '' : '<button type="button" class="ct-file-btn" data-clear title="Clear the console">Clear</button>'}</div>
        ${lang === 'web'||lang==='stack-web' ? '<div class="ct-preview"><iframe class="ct-frame" title="Preview of your page" sandbox="allow-same-origin"></iframe></div>' : '<div class="ct-console" role="log" aria-live="polite"><p class="ct-console-empty">Output from your code appears here when you check it.</p></div>'}
      </section>
      <div class="ct-dock">
        <button type="button" class="ct-check" data-check><span class="ct-check-label">${ico(I.play, 15, 2.2)} Check your code</span><kbd>${mod} ↵</kbd></button>
        <button type="button" class="ct-ghost" data-help title="Ask the Assistant for a hint">${ico(I.help, 17)}<span>Get help</span></button>
      </div>
    </div>`;
    this.swap(html, dir, () => {
      const v = this.stage.querySelector('.ct-lesson');
      this.el = {
        view: v, learn: v.querySelector('.ct-learn-scroll'), editorHost: v.querySelector('.ct-editor'), frame: v.querySelector('.ct-frame'),
        console: v.querySelector('.ct-console'), segs: v.querySelector('.ct-segs'), count: v.querySelector('.ct-count'), check: v.querySelector('[data-check]'),
        tabs: v.querySelector('.ct-tabs'), pill: v.querySelector('.ct-tab-pill'),
      };
      this.tab('learn', false);
      this.mountEditor(code, lang);
      this.fillLesson({ step, path, sec, lang, code, done, dir, fresh: true });
      cascade(v.querySelectorAll('.ct-pane, .ct-dock'), { y: 10, step: 70, dur: 420 });
      if (lang === 'python') warmPython((s) => this.consoleStatus(s));
    });
  },

  /** Puts a step's text, tests, progress and code into the lesson that is on screen. */
  fillLesson({ step, path, sec, lang, code, done, dir, fresh = false }) {
    const el = this.el;
    if (!el?.view?.isConnected) return;
    const P = this.progress;
    el.view.style.setProperty('--accent', path.accent);
    el.count.textContent = `Step ${step.n} of ${sec.steps.length}`;
    el.view.querySelector('[data-prev]').disabled = !prevStep(step);
    el.view.querySelector('[data-next]').disabled = !nextStep(step);
    el.segs.innerHTML = sec.steps.map(s => `<i class="${P.isDone(s.id) ? 'is-done' : ''}${s.id === step.id ? ' is-here' : ''}" data-step="${esc(s.id)}" title="Step ${s.n}"></i>`).join('');
    el.learn.innerHTML = `
      <div class="ct-step-head"><span class="ct-step-n">Step ${step.n}</span>${done ? `<span class="ct-done-tag">${ico(I.check, 13, 2.6)} Completed</span>` : ''}</div>
      <h2 class="ct-step-title">${esc(step.title)}</h2>
      <div class="ct-text">${withGlossary(lessonHtml(step.text), lang)}</div>
      <div class="ct-tests">
        <h3>Tests</h3>
        <ul>${step.tests.map((t, i) => `<li class="ct-test" data-i="${i}" data-state="idle"><span class="ct-test-icon" aria-hidden="true"></span><div><span class="ct-test-text">${lessonHtml(t.text).replace(/^<p>|<\/p>$/g, '')}</span><small class="ct-test-msg" hidden></small></div></li>`).join('')}</ul>
      </div>
      ${this.tutorHtml(step)}
      <details class="ct-hint"><summary>${ico(I.bulb, 16)} Still stuck? Show the answer</summary><pre><code>${esc(step.hint)}</code></pre></details>
      <div class="ct-passed" hidden></div>`;
    el.learn.scrollTop = 0;
    this.setCheckState('idle');
    if (!fresh) {
      this.setCode(code);
      if (!reduced()) el.learn.animate([{ opacity: 0, transform: `translateX(${dir * 22}px)` }, { opacity: 1, transform: 'none' }], { duration: 360, easing: GLIDE });
    }
    cascade(el.learn.querySelectorAll('.ct-step-head, .ct-step-title, .ct-text > *, .ct-test, .ct-tutor, .ct-hint'), { y: 8, step: 34, dur: 380, delay: fresh ? 140 : 40 });
    if (lang === 'web') this.queuePreview(code, 0);
    else this.clearConsole();
    if (isPhone() && !fresh) this.tab('learn');
  },

  /* ---------------- the editor ---------------- */

  async mountEditor(code, lang) {
    const host = this.el.editorHost;
    const CM = await loadCodeMirror();
    if (!this._alive || !host.isConnected) return;
    const onChange = () => this.edited();
    if (!CM) {
      const ta = document.createElement('textarea');
      ta.className = 'ct-fallback'; ta.spellcheck = false; ta.value = this.pendingCode ?? code;
      ta.addEventListener('input', onChange);
      host.appendChild(ta);
      this.cm = { getValue: () => ta.value, setValue: (v) => { ta.value = v; }, focus: () => ta.focus(), refresh() {} };
      return;
    }
    const cm = CM(host, {
      value: this.pendingCode ?? code, mode: MODE[lang]||LANGS[lang]?.mode, lineNumbers: true, lineWrapping: true,
      tabSize: lang === 'python' || lang === 'swift' ? 4 : 2, indentUnit: lang === 'python' || lang === 'swift' ? 4 : 2, indentWithTabs: false,
      autoCloseBrackets: true, autoCloseTags: true, matchBrackets: true, matchTags: { bothTags: true }, styleActiveLine: true,
      viewportMargin: 40, scrollbarStyle: 'native',
      extraKeys: {
        Tab: (c) => (c.somethingSelected() ? c.indentSelection('add') : c.replaceSelection(' '.repeat(c.getOption('indentUnit')), 'end')),
        'Shift-Tab': (c) => c.indentSelection('subtract'),
        'Ctrl-Enter': () => this.primary(), 'Cmd-Enter': () => this.primary(),
        'Ctrl-/': 'toggleComment', 'Cmd-/': 'toggleComment',
      },
    });
    cm.getWrapperElement().classList.add('ct-cm');
    cm.on('change', onChange);
    this.pendingCode = null;
    this.cm = cm;
    requestAnimationFrame(() => cm.refresh());
  },

  setCode(code) {
    if (this.cm) {
      this.cm.setValue(code);
      this.cm.clearHistory?.();
      this.cm.refresh?.();
    } else this.pendingCode = code;
  },
  code() { return this.cm ? this.cm.getValue() : (this.pendingCode ?? this.step?.seed ?? ''); },

  edited() {
    if (!this.step) return;
    if (this.passed) { this.passed = false; this.setCheckState('idle'); this.hidePassed(); }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSave(), 500);
    if (PATH_BY_ID.get(this.step.path).lang === 'web') this.queuePreview(this.code());
  },
  flushSave() {
    clearTimeout(this.saveTimer);
    if (!this.step || !this.cm) return;
    const code = this.code();
    if (code === this.step.seed) this.progress.clearCode(this.step.id);
    else this.progress.saveCode(this.step.id, code);
  },

  /* ---------------- output ---------------- */

  queuePreview(code, wait = 280) {
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => { if (this.el?.frame?.isConnected) paintFrame(this.el.frame, code); }, wait);
  },
  clearConsole() {
    if (this.el?.console) this.el.console.innerHTML = '<p class="ct-console-empty">Output from your code appears here when you check it.</p>';
  },
  consoleStatus(text) {
    const c = this.el?.console;
    if (!c?.isConnected) return;
    let s = c.querySelector('.ct-console-status');
    if (!s) { c.querySelector('.ct-console-empty')?.remove(); s = document.createElement('p'); s.className = 'ct-console-status'; c.prepend(s); }
    s.innerHTML = `<span class="ct-spin" aria-hidden="true"></span>${esc(text)}`;
  },
  writeConsole(logs, error) {
    const c = this.el?.console;
    if (!c) return;
    const lines = logs.length ? logs : [{ kind: 'note', text: error ? '' : 'Your code ran without printing anything.' }];
    const plain = explainError(error || lines.filter(l => l.kind === 'error').map(l => l.text).join('\n'));
    c.innerHTML = lines.filter(l => l.text).map(l => `<pre class="ct-line is-${l.kind}">${esc(l.text)}</pre>`).join('')
      + (plain ? `<p class="ct-line is-plain">${ico(I.bulb, 14)} <span>${esc(plain)}</span></p>` : '');
    cascade(c.querySelectorAll('.ct-line'), { y: 4, step: 18, dur: 240 });
  },

  /* ---------------- checking ---------------- */

  /** Ctrl/Cmd+Enter and the main button: check, or once passed, go on. */
  primary() {
    if (this.running) return;
    if (this.passed) this.advance();
    else this.check();
  },

  async check() {
    const step = this.step;
    if (!step || this.running) return;
    this.running = true;
    this.flushSave();
    const lang = PATH_BY_ID.get(step.path).lang;
    const code = this.code();
    const tests = step.tests.map(t => t.test);
    this.el.view.querySelectorAll('.ct-runtime-progress').forEach(p=>p.remove());
    this.setCheckState('running');
    this.el.learn.querySelectorAll('.ct-test').forEach(li => { li.dataset.state = 'running'; li.querySelector('.ct-test-msg').hidden = true; });
    let res;
    try {
      const path=PATH_BY_ID.get(step.path);
      if(path.workspace){
        const runController=new AbortController();this.workspaceAbort=runController;
        const deadline=setTimeout(()=>runController.abort(),path.template?.startsWith('ml-')?300000:75000);
        let pipeline;
        if(path.template?.startsWith('ml-')){pipeline=new PipelineState();}
        const panel=document.createElement('div');panel.className='ct-runtime-progress';
        const stop=document.createElement('button');stop.type='button';stop.className='btn btn-sm';stop.textContent='Stop run';stop.addEventListener('click',()=>runController.abort());
        const visual=document.createElement('div');panel.append(stop,visual);this.el.view.querySelector('.ct-out').prepend(panel);
        try{res=await runWorkspace(path,code,tests,{signal:runController.signal,frame:this.el.frame,onStatus:s=>this.consoleStatus(s),onPipeline:m=>{pipeline?.update(m);if(pipeline)visual.innerHTML=renderPipeline(pipeline);}});}
        finally{clearTimeout(deadline);stop.remove();if(!pipeline)panel.remove();else{pipeline.update({event:'finish',status:runController.signal.aborted?'stopped':res?.error||!res?'failed':'complete'});visual.innerHTML=renderPipeline(pipeline);}}
      }
      else if (lang === 'js') res = await runJs(code, tests);
      else if (COMPILED.has(lang)) { this.consoleStatus('Compiling…'); res = await runCompiled(lang, code, tests, { onStatus: (st) => this.consoleStatus(st) }); }
      else if (lang === 'python') { this.consoleStatus('Running…'); res = await runPython(code, tests, { onStatus: (s) => this.consoleStatus(s) }); }
      else {
        clearTimeout(this.previewTimer);
        await paintFrame(this.el.frame, code);
        res = { results: runWebChecks(this.el.frame, code, tests), logs: [] };
      }
    } catch (e) {
      res = { results: tests.map(() => ({ pass: false, message: String(e?.message || e) })), logs: [] };
    }
    this.running = false;
    if (!this._alive || this.step !== step) return;
    if (lang !== 'web') this.writeConsole(res.logs || [], res.error);
    await this.showResults(res.results);
    if (this.step !== step) return;
    const ok = res.results.every(r => r.pass);
    if (ok) this.pass(step);
    else {
      this.setCheckState('idle');
      const why = this.el.learn.querySelector('[data-tutor-ask="why"]');
      if (why?.hidden) { why.hidden = false; if (!reduced()) why.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: GLIDE }); }
      const firstFail = this.el.learn.querySelector('.ct-test[data-state="fail"]');
      if (isPhone()) this.tab('learn');
      firstFail?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      if (!reduced()) this.el.check.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
    }
  },

  /** Marks the tests one after another, so the result reads like a checklist being ticked. */
  showResults(results) {
    const items = [...this.el.learn.querySelectorAll('.ct-test')];
    const said = new Set();   // one error can fail every test: explain it once
    return new Promise((resolve) => {
      const gap = reduced() ? 0 : 90;
      items.forEach((li, i) => setTimeout(() => {
        const r = results[i] || { pass: false, message: 'Not run' };
        li.dataset.state = r.pass ? 'pass' : 'fail';
        const msg = li.querySelector('.ct-test-msg');
        msg.hidden = r.pass || !r.message;
        msg.textContent = r.pass ? '' : r.message || '';
        // What it means, in plain words.
        li.querySelector('.ct-test-plain')?.remove();
        const plain = !r.pass && explainError(r.message);
        if (plain && !said.has(plain)) {
          said.add(plain);
          msg.insertAdjacentHTML('afterend', `<span class="ct-test-plain">${ico(I.bulb, 13)} ${esc(plain)}</span>`);
        }
        if (!reduced()) li.querySelector('.ct-test-icon').animate([{ transform: 'translateY(4px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.32, .72, 0, 1)' });
        if (i === items.length - 1) setTimeout(resolve, 160);
      }, i * gap));
      if (!items.length) resolve();
    });
  },

  pass(step) {
    const P = this.progress;
    const first = P.complete(step.id);
    this.passed = true;
    const path = PATH_BY_ID.get(step.path), sec = sectionOf(step);
    const secDone = P.doneCount(sec.steps) === sec.steps.length;
    const pathDone = P.doneCount(path.steps) === path.steps.length;
    const certified = pathDone && P.certify(path.id);
    const next = nextStep(step);
    // The step bar fills in.
    const seg = this.el.segs.querySelector(`[data-step="${CSS.escape(step.id)}"]`);
    if (seg && !seg.classList.contains('is-done')) { seg.classList.add('is-done'); if (!reduced()) seg.animate([{ transform: 'scaleY(.4)' }, { transform: 'scaleY(1.6)' }, { transform: 'none' }], { duration: 420, easing: GLIDE }); }
    const box = this.el.learn.querySelector('.ct-passed');
    const title = certified ? `You finished ${esc(path.title)}!` : secDone && first ? 'Section complete!' : 'Passed. Nice work!';
    const sub = certified ? 'Your certificate is ready.' : secDone && first ? `You have finished “${esc(sec.title)}”.` : next ? `Next: ${esc(next.title)}` : 'That was the last step of this path.';
    box.innerHTML = `<div class="ct-passed-mark">${ico(I.check, 26, 2.8)}</div>
      <div class="ct-passed-text"><strong>${title}</strong><span>${sub}</span></div>
      ${certified ? `<button type="button" class="ct-pill-btn" data-cert="${path.id}">${ico(I.award, 16)} View certificate</button>` : ''}`;
    box.hidden = false;
    if (!reduced()) {
      box.animate([{ opacity: 0, transform: 'translateY(10px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: GLIDE });
      box.querySelector('.ct-passed-mark path')?.animate([{ strokeDashoffset: 24 }, { strokeDashoffset: 0 }], { duration: 420, delay: 120, easing: GLIDE, fill: 'backwards' });
    }
    if (isPhone()) this.tab('learn');
    box.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    this.setCheckState(next ? 'passed' : 'finished');
    this.burst(this.el.check, secDone ? 34 : 18);
    if (certified) setTimeout(() => this.showCertificate(path.id), 900);
  },

  hidePassed() {
    const box = this.el?.learn.querySelector('.ct-passed');
    if (box) box.hidden = true;
  },

  setCheckState(state) {
    const b = this.el?.check;
    if (!b) return;
    b.dataset.state = state;
    const label = b.querySelector('.ct-check-label');
    label.innerHTML = state === 'running' ? '<span class="ct-spin" aria-hidden="true"></span> Checking…'
      : state === 'passed' ? `Submit and go to next step ${ico(I.next, 16, 2.4)}`
        : state === 'finished' ? `Back to the map ${ico(I.map, 16)}`
          : `${ico(I.play, 15, 2.2)} Check your code`;
    if (!reduced() && state !== 'running') label.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: GLIDE });
  },

  advance() {
    const next = this.step && nextStep(this.step);
    if (next) this.showLesson(next.id, 1);
    else this.showHome({ focus: this.step?.path });
  },

  /** A quick spray of confetti from an element. */
  burst(from, n = 18) {
    if (reduced() || !from) return;
    const r = from.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = 'ct-confetti';
    document.body.appendChild(layer);
    const colours = ['var(--accent, #6366f1)', '#22c55e', '#f59e0b', '#ec4899', '#3b82f6'];
    const anims = [];
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.left = `${r.left + r.width / 2}px`;
      p.style.top = `${r.top + r.height / 2}px`;
      p.style.background = colours[i % colours.length];
      layer.appendChild(p);
      const a = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.1;
      const d = 70 + Math.random() * 120;
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      anims.push(p.animate([
        { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(.9) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${x * 1.15}px), calc(-50% + ${y + 60}px)) scale(.6) rotate(${Math.random() * 540}deg)`, opacity: 0 },
      ], { duration: 900 + Math.random() * 400, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'forwards' }).finished);
    }
    Promise.allSettled(anims).then(() => layer.remove());
  },

  /* ---------------- certificate ---------------- */

  showCertificate(pathId) {
    const path = PATH_BY_ID.get(pathId);
    const at = this.progress.state.certs[pathId];
    if (!path || !at) return;
    document.querySelector('.ct-cert-wrap')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'ct-cert-wrap';
    wrap.innerHTML = `<div class="ct-cert" role="dialog" aria-modal="true" aria-label="Certificate" style="--accent:${path.accent}">
      <button type="button" class="ct-icon-btn ct-cert-x" data-close aria-label="Close">${ico(I.x, 18)}</button>
      <div class="ct-cert-paper">
        <span class="ct-cert-seal">${ico(I.award, 34, 1.6)}</span>
        <small>Toolbox · Code Tutor</small>
        <p class="ct-cert-lead">This certifies that</p>
        <h3>${esc(this.userName || 'You')}</h3>
        <p class="ct-cert-lead">has completed every step of</p>
        <h4>${esc(path.title)}</h4>
        <p class="ct-cert-meta">${path.steps.length} steps across ${path.sections.length} sections · ${new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </div>
      <div class="ct-cert-actions"><button type="button" class="ct-pill-btn" data-print>${ico(I.print, 16)} Print</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (reduced()) { wrap.remove(); return; }
      wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).finished.then(() => wrap.remove());
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-close]')) close();
      if (e.target.closest('[data-print]')) window.print();
    });
    if (!reduced()) {
      wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
      wrap.querySelector('.ct-cert').animate([{ opacity: 0, transform: 'translateY(24px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 560, easing: GLIDE });
      wrap.querySelector('.ct-cert-seal').animate([{ transform: 'scale(.2) rotate(-90deg)' }, { transform: 'scale(1.12) rotate(8deg)', offset: 0.7 }, { transform: 'none' }], { duration: 760, delay: 200, easing: GLIDE, fill: 'backwards' });
      cascade(wrap.querySelectorAll('.ct-cert-paper > :not(.ct-cert-seal)'), { y: 8, step: 70, delay: 260 });
      this.burst(wrap.querySelector('.ct-cert-seal'), 40);
    }
    wrap.querySelector('[data-close]').focus({ preventScroll: true });
  },

  /* ---------------- tabs (phones) ---------------- */

  tab(id, animate = true) {
    const v = this.el?.view;
    if (!v) return;
    v.dataset.tab = id;
    this.el.tabs.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    const btn = this.el.tabs.querySelector(`[data-tab="${id}"]`);
    const pill = this.el.pill;
    if (btn && pill) {
      pill.style.transition = animate && !reduced() ? '' : 'none';
      pill.style.width = `${btn.offsetWidth}px`;
      pill.style.transform = `translateX(${btn.offsetLeft}px)`;
    }
    if (id === 'code') requestAnimationFrame(() => this.cm?.refresh?.());
    const pane = v.querySelector(`[data-pane="${id}"]`);
    if (animate && pane && isPhone() && !reduced()) pane.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: GLIDE });
  },

  /* ================= input ================= */

  async click(e) {
    const t = e.target;
    const go = t.closest('[data-step]');
    if (go && !go.closest('.ct-segs')) { this.showLesson(go.dataset.step, 1); return; }
    if (go?.closest('.ct-segs')) { const cur = this.step ? sectionOf(this.step).steps.findIndex(s => s.id === this.step.id) : 0; const to = sectionOf(STEP_BY_ID.get(go.dataset.step)).steps.findIndex(s => s.id === go.dataset.step); this.showLesson(go.dataset.step, to >= cur ? 1 : -1); return; }
    const tp = t.closest('[data-toggle-path]');
    if (tp) { this.togglePath(tp.dataset.togglePath); return; }
    if (t.closest('[data-cert]')) { this.showCertificate(t.closest('[data-cert]').dataset.cert); return; }
    if (t.closest('[data-home]')) { this.showHome({ focus: this.step?.path }); return; }
    if (t.closest('[data-prev]')) { const p = this.step && prevStep(this.step); if (p) this.showLesson(p.id, -1); return; }
    if (t.closest('[data-next]')) { const n = this.step && nextStep(this.step); if (n) this.showLesson(n.id, 1); return; }
    if (t.closest('[data-check]')) { this.primary(); return; }
    const tabBtn = t.closest('[role="tab"][data-tab]');   // (the lesson itself carries data-tab: the tab on show)
    if (tabBtn) { this.tab(tabBtn.dataset.tab); return; }
    if (t.closest('[data-clear]')) { this.clearConsole(); return; }
    if (t.closest('[data-reset]')) {
      const step = this.step;
      if (!step) return;
      if (this.code() !== step.seed && !(await tbConfirm('Your code for this step goes back to the starting code.', { title: 'Reset this step', confirmText: 'Reset', destructive: true }))) return;
      if (this.step !== step) return;
      this.progress.clearCode(step.id);
      this.setCode(step.seed);
      if (PATH_BY_ID.get(step.path).lang === 'web') this.queuePreview(step.seed, 0); else this.clearConsole();
      this.passed = false; this.setCheckState('idle'); this.hidePassed();
      this.el.learn.querySelectorAll('.ct-test').forEach(li => { li.dataset.state = 'idle'; li.querySelector('.ct-test-msg').hidden = true; });
      return;
    }
    if (t.closest('[data-help]')) { this.openTutor(); return; }
    if (t.closest('[data-open-assistant]')) { this.askForHelp(); return; }
    const ask = t.closest('[data-tutor-ask]');
    if (ask) { this.tutorAsk(ask.dataset.tutorAsk, ask.textContent.trim()); return; }
    const term = t.closest('[data-term]');
    if (term) { this.showTerm(term); return; }
    if (t.closest('[data-term-ask]')) { const w = t.closest('[data-term-ask]').dataset.termAsk; this.closeTerm(); this.tutorAsk('ask', `What does "${w}" mean here, and how is it used in this step?`); return; }
    if (!t.closest('.ct-term-pop')) this.closeTerm();
    if (t.closest('[data-welcome-close]')) {
      try { localStorage.setItem('toolbox.codeTutor.welcomed', '1'); } catch { /* storage blocked */ }
      const card = t.closest('.ct-welcome');
      const done = () => card.remove();
      if (reduced()) done(); else card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px) scale(.98)' }], { duration: 220, easing: 'ease-in' }).finished.then(done, done);
    }
  },

  /* ================= the tutor (the Assistant, inside the lesson) ================= */

  tutorHtml(step) {
    const log = this.tutorLog.get(step.id) || [];
    return `<section class="ct-tutor" aria-label="Your tutor">
      <div class="ct-tutor-head"><span class="ct-tutor-mark">${ico(I.spark, 16)}</span><div><strong>Your tutor</strong><small>Ask anything about this step. It helps you get there; it will not just hand you the answer.</small></div></div>
      <div class="ct-tutor-chips">
        <button type="button" data-tutor-ask="simpler">Explain it more simply</button>
        <button type="button" data-tutor-ask="why" hidden>Why isn't it passing?</button>
        <button type="button" data-tutor-ask="next">What do I type next?</button>
      </div>
      <div class="ct-tutor-thread" aria-live="polite">${log.map(x => this.tutorTurnHtml(x)).join('')}</div>
      <form class="ct-tutor-form"><input type="text" maxlength="500" placeholder="Ask about this step…" aria-label="Ask the tutor" autocomplete="off"><button type="submit" aria-label="Ask">${ico(I.send, 16, 2.2)}</button></form>
      <button type="button" class="ct-tutor-more" data-open-assistant>${ico(I.help, 14)} Continue in the Assistant</button>
    </section>`;
  },

  tutorTurnHtml({ q, a, error }) {
    return `<div class="ct-tutor-turn"><p class="ct-tutor-q">${esc(q)}</p>${a ? `<div class="ct-tutor-a">${lessonHtml(a)}</div>`
      : error ? `<p class="ct-tutor-a is-error">${esc(error)}</p>` : '<div class="ct-tutor-a is-busy"><span class="ct-dots"><i></i><i></i><i></i></span></div>'}</div>`;
  },

  /** "Get help": the tutor, in view, ready for a question. */
  openTutor() {
    if (isPhone()) this.tab('learn');
    const box = this.el?.learn.querySelector('.ct-tutor');
    if (!box) return;
    box.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    if (!reduced()) box.animate([{ boxShadow: '0 0 0 0 color-mix(in srgb, var(--accent) 50%, transparent)' }, { boxShadow: '0 0 0 8px transparent' }], { duration: 700, easing: 'ease-out' });
    setTimeout(() => box.querySelector('input')?.focus({ preventScroll: true }), reduced() ? 0 : 350);
  },

  async tutorAsk(mode, label) {
    const step = this.step;
    const box = this.el?.learn.querySelector('.ct-tutor');
    if (!step || !box || this.tutorBusy) return;
    const question = mode === 'ask' ? String(label || '').trim() : '';
    if (mode === 'ask' && !question) return;
    const path = PATH_BY_ID.get(step.path);
    const failing = [...this.el.learn.querySelectorAll('.ct-test[data-state="fail"]')].map(li => `${li.querySelector('.ct-test-text').textContent} (${li.querySelector('.ct-test-msg').textContent})`);
    const turn = { q: mode === 'ask' ? question : label };
    const log = this.tutorLog.get(step.id) || [];
    log.push(turn); this.tutorLog.set(step.id, log);
    const thread = box.querySelector('.ct-tutor-thread');
    const input = box.querySelector('input');
    if (mode === 'ask') input.value = '';
    const paint = () => {
      const el = thread.lastElementChild?.dataset.busy ? thread.lastElementChild : null;
      const html = this.tutorTurnHtml(turn);
      if (el) el.outerHTML = html; else thread.insertAdjacentHTML('beforeend', html);
      const last = thread.lastElementChild;
      if (!turn.a && !turn.error) last.dataset.busy = '1';
      return last;
    };
    const node = paint();
    if (!reduced()) node.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: GLIDE });
    node.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    this.tutorBusy = true;
    box.classList.add('is-busy');
    this.tutorAbort = new AbortController();
    try {
      turn.a = await askTutor({ mode, question, step, pathTitle: path.title, file: path.file, code: this.code(), failing }, { signal: this.tutorAbort.signal });
    } catch (err) {
      turn.error = err?.name === 'AbortError' ? 'Stopped: you moved to another step.' : /quota|limit/i.test(err?.message || '') ? err.message : `The tutor could not answer just now: ${err?.message || err}`;
    } finally {
      this.tutorBusy = false;
      box.classList.remove('is-busy');
    }
    if (this.step !== step || !box.isConnected) return;
    const done = paint();
    if (!reduced()) done.querySelector('.ct-tutor-a')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    done.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  },

  /* ---------------- glossary words ---------------- */

  showTerm(btn) {
    this.closeTerm();
    const entry = lookupTerm(btn.dataset.term);
    if (!entry || !this.el?.view) return;
    const pop = document.createElement('div');
    pop.className = 'ct-term-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', entry.term);
    pop.innerHTML = `<strong>${esc(entry.term)}</strong><p>${esc(entry.def)}</p><button type="button" data-term-ask="${esc(entry.term)}">${ico(I.spark, 14)} Ask the tutor about it</button>`;
    this.el.view.appendChild(pop);
    const r = btn.getBoundingClientRect(), host = this.el.view.getBoundingClientRect();
    const w = Math.min(300, host.width - 24);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(12, Math.min(host.width - w - 12, r.left - host.left + r.width / 2 - w / 2))}px`;
    const below = r.bottom - host.top + 8;
    pop.style.top = `${below + pop.offsetHeight > host.height - 8 ? Math.max(8, r.top - host.top - pop.offsetHeight - 8) : below}px`;
    btn.setAttribute('aria-expanded', 'true');
    this.termBtn = btn;
    // A real scroll closes it (focusing the word can nudge the pane by a pixel or two).
    const learn = this.el.learn, top = learn.scrollTop;
    const onScroll = () => { if (Math.abs(learn.scrollTop - top) > 24) { learn.removeEventListener('scroll', onScroll); if (this.termBtn === btn) this.closeTerm(); } };
    learn.addEventListener('scroll', onScroll, { passive: true });
    if (!reduced()) pop.animate([{ opacity: 0, transform: 'translateY(-4px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: GLIDE });
  },
  closeTerm() {
    this.el?.view?.querySelector('.ct-term-pop')?.remove();
    this.termBtn?.setAttribute('aria-expanded', 'false');
    this.termBtn = null;
  },

  key(e) {
    if (!this.container?.isConnected || this.view !== 'lesson') return;
    if (e.key === 'Escape' && this.termBtn) { const b = this.termBtn; this.closeTerm(); b.focus(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      if (document.querySelector('.ct-cert-wrap')) return;
      e.preventDefault();
      e.stopPropagation();
      this.primary();
    }
  },

  async askForHelp() {
    const step = this.step;
    if (!step) return;
    const context = await this.getAssistantContext();
    const { openAssistant } = await import('../lib/assistant-popup.js');
    openAssistant({ prompt: `I'm stuck on step ${step.n}, "${step.title}". Give me a hint about what to change, without writing the whole answer.`, send: false, context, forcePopup: true });
  },

  /* ================= Assistant context (Ctrl/Cmd+K) ================= */

  async getAssistantContext() {
    if (this.view !== 'lesson' || !this.step) {
      const P = this.progress;
      const lines = PATHS.map(p => `${p.title}: ${P.doneCount(p.steps)} of ${p.steps.length} steps${P.state.certs[p.id] ? ' (certified)' : ''}`);
      return { toolId: 'code-tutor', label: 'Code Tutor', summary: `Code Tutor (the person's private coding course, like freeCodeCamp). They are on the map. Progress: ${lines.join('; ')}. Streak: ${P.streak()} days.`, text: '' };
    }
    const step = this.step, path = PATH_BY_ID.get(step.path), sec = sectionOf(step);
    const failing = [...(this.el?.learn.querySelectorAll('.ct-test[data-state="fail"]') || [])].map(li => `- ${li.querySelector('.ct-test-text').textContent} (${li.querySelector('.ct-test-msg').textContent})`);
    const summary = `Code Tutor (the person's private coding course, like freeCodeCamp). They are on ${path.short} › ${sec.title} › step ${step.n}: "${step.title}". `
      + 'Act as a patient tutor: explain and give hints that lead them to the answer; only write the full solution if they ask for it outright.'
      + (failing.length ? ` Failing tests:\n${failing.join('\n')}` : '');
    const text = `## Instructions\n${step.text}\n\n## Tests\n${step.tests.map(t => `- ${t.text}`).join('\n')}\n\n## Their code (${path.file})\n\`\`\`\n${this.code()}\n\`\`\``;
    return { toolId: 'code-tutor', label: `Code Tutor · ${step.title}`, summary, text };
  },
};
