/* ============================================================
   TOOLBOX — Authoritative Tool & Lazy Stylesheet Loader

   One place to load any built-in tool or dynamic Module, and
   one place to load optional per-tool / per-view stylesheets
   on demand instead of blocking first paint.
   ============================================================ */

const toolModules = typeof import.meta.glob === 'function'
  ? import.meta.glob('../tools/*.js')
  : null;

const cssModules = typeof import.meta.glob === 'function'
  ? import.meta.glob([
      '../../css/*.css',
      '!../../css/style.css',
      '!../../css/tokens.css',
      '!../../css/base.css',
      '!../../css/shell.css',
      '!../../css/legacy.css',
      '!../../css/kit.css',
      '!../../css/motion.css',
      '!../../css/menu-motion.css',
      '!../../css/fit.css',
      '!../../css/assistant-popup.css',
      '!../../css/glass.css',
      '!../../css/text-actions.css',
      '!../../css/landing.css',
      '!../../css/home-widgets.css',
      '!../../css/suggestion-web.css',
      '!../../css/tools-page.css',
      '!../../css/notification-center.css',
      '!../../css/tool-kit.css',
      '!../../css/install-app.css',
      '!../../css/mobile-viewport.css',
      '!../../css/shape.css',
      '!../../css/navigation-search.css',
      '!../../css/glass-contrast.css',
      '!../../css/app-update.css',
      '!../../css/prompt-focus.css',
    ])
  : null;

const moduleJobs = new Map();
const styleJobs = new Map();
const externalResolvers = new Set();

export const TOOL_STYLES = Object.freeze({
  '3d-lab': ['lab3d.css'],
  'anatomy-explorer': ['vehicle-injuries.css', 'automobile-viewer.css'],
  assistant: ['assistant.css'],
  automations: ['automations.css'],
  'automobile-guide': ['automobile-viewer.css', 'vehicle-controls.css', 'vehicle-injuries.css'],
  'books-library': ['books-library.css'],
  calculator: ['calculator.css'],
  calendar: ['calendar.css'],
  chess: ['chess.css'],
  'code-playground': ['code-playground.css'],
  'code-tutor': ['code-tutor.css'],
  'composition-studio': ['music-workbench.css', 'music.css'],
  'audio-analysis': ['music-workbench.css'],
  'concrete-estimator': ['construction.css'],
  'container-planner': ['container-builder.css'],
  'cosmetics-database': ['cosmetics.css'],
  'image-to-pdf': ['pdf.css'],
  'interactive-map': ['maps.css'],
  'invoice-generator': ['invoicing.css'],
  ledger: ['docs.css'],
  'legal-workbench': ['legal.css'],
  mail: ['mail.css'],
  'math-utility': ['math.css'],
  messaging: ['messaging.css'],
  mind: ['mind.css'],
  modules: ['modules.css'],
  music: ['music.css', 'music-full-player.css', 'music-library.css'],
  'music-theory-library': ['music-library.css'],
  notes: ['notes.css', 'docs.css'],
  'pdf-colour': ['pdf.css'],
  'pdf-compare': ['pdf.css'],
  'pdf-crop': ['pdf.css'],
  'pdf-editor': ['pdf.css'],
  'pdf-merge': ['pdf.css'],
  'pdf-nup': ['pdf.css'],
  'pdf-ocr': ['pdf.css'],
  'pdf-page-tools': ['pdf.css'],
  'pdf-protect': ['pdf.css'],
  'pdf-repair': ['pdf.css'],
  'pdf-split': ['pdf.css'],
  'pdf-tables': ['pdf.css'],
  'pdf-to-image': ['pdf.css'],
  'pdf-workflow': ['pdf.css'],
  podium: ['docs.css'],
  scribe: ['docs.css'],
  study: ['study.css'],
  sudoku: ['sudoku.css'],
  'tech-device-comparisons': ['devices.css'],
  'toolbox-admin': ['admin.css', 'admin-subscribers.css'],
  'video-editor': ['video-editor.css'],
});

const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/i;

/**
 * Extension hook for installed Modules: resolver(id) may return a
 * loader function `() => Promise<{ default }>` or module object directly.
 */
export function registerModuleResolver(fn) {
  if (typeof fn !== 'function') return () => {};
  externalResolvers.add(fn);
  return () => { externalResolvers.delete(fn); };
}

export function invalidateModuleCache(id) {
  if (id) moduleJobs.delete(id);
  else moduleJobs.clear();
}

export function hasToolModule(id) {
  if (!id || !SAFE_ID.test(id)) return false;
  if (toolModules && typeof toolModules[`../tools/${id}.js`] === 'function') return true;
  for (const resolver of externalResolvers) {
    try { if (resolver(id)) return true; } catch { /* ignore */ }
  }
  return !toolModules;
}

export function loadToolModule(id) {
  if (!id || !SAFE_ID.test(id)) {
    return Promise.reject(new Error(`Invalid tool id "${id}"`));
  }
  if (moduleJobs.has(id)) return moduleJobs.get(id);

  let resolverJob = null;
  for (const resolver of externalResolvers) {
    try {
      const hit = resolver(id);
      if (hit) {
        resolverJob = Promise.resolve(typeof hit === 'function' ? hit() : hit);
        break;
      }
    } catch { /* try next resolver */ }
  }

  let rawJob = resolverJob;
  if (!rawJob) {
    const key = `../tools/${id}.js`;
    if (toolModules) {
      const loader = toolModules[key];
      if (!loader) return Promise.reject(new Error(`No module for "${id}"`));
      rawJob = loader();
    } else {
      rawJob = import(`../tools/${id}.js`);
    }
  }

  const job = rawJob.catch((err) => {
    if (moduleJobs.get(id) === job) moduleJobs.delete(id);
    throw err;
  });
  job.catch(() => {});
  moduleJobs.set(id, job);
  return job;
}

/**
 * Lazily load one or more stylesheets from `/css/`.
 * Safe no-op in headless/Node test environments without `document`.
 */
export function ensureStyle(...names) {
  if (typeof document === 'undefined' || !cssModules) return Promise.resolve();
  const flat = names.flat().filter(Boolean);
  if (!flat.length) return Promise.resolve();

  const tasks = [];
  for (const raw of flat) {
    const file = raw.endsWith('.css') ? raw : `${raw}.css`;
    if (styleJobs.has(file)) {
      tasks.push(styleJobs.get(file));
      continue;
    }
    const loader = cssModules[`../../css/${file}`];
    if (!loader) continue;
    const job = loader().catch((err) => {
      if (styleJobs.get(file) === job) styleJobs.delete(file);
      throw err;
    });
    job.catch(() => {});
    styleJobs.set(file, job);
    tasks.push(job);
  }
  return Promise.all(tasks);
}

export function ensureToolStyles(id) {
  const files = TOOL_STYLES[id];
  return files ? ensureStyle(files) : Promise.resolve();
}

export function preloadTool(id) {
  ensureToolStyles(id).catch(() => {});
  return loadToolModule(id);
}
