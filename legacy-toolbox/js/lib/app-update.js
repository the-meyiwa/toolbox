/* ============================================================
   TOOLBOX — "Update Toolbox" when a new version goes live

   Every build stamps an id into the app (__TOOLBOX_BUILD__) and publishes
   the same id at /version.json. An installed Toolbox can stay open for
   days on the build it started with, so the app looks at /version.json
   now and then (on start, on coming back to the app, and every so often
   while it is open). When the id there is newer, a card offers to update:
   reloading picks up the new version.
   ============================================================ */

const CURRENT = typeof __TOOLBOX_BUILD__ === 'string' ? __TOOLBOX_BUILD__ : '';
const EVERY = 15 * 60 * 1000;      // look while the app stays open
const MIN_GAP = 2 * 60 * 1000;     // at most this often when coming back to the app
const LATER_KEY = 'toolbox_update_later';

let lastLook = 0, shownFor = '', card = null;

/** The live build's id, or '' when it cannot be read. */
export async function liveBuild(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher(`/version.json?t=${Date.now()}`, { cache: 'no-store', signal: globalThis.AbortSignal?.timeout?.(4000) });
    if (!res.ok) return '';
    const { build } = await res.json();
    return typeof build === 'string' ? build : '';
  } catch { return ''; }
}

/** Whether `live` is a different build from the running one. */
export const isNewer = (live, current = CURRENT) => Boolean(live && current && live !== current);

export async function newerBuildForModuleError(error, { current = CURRENT, fetcher = globalThis.fetch } = {}) {
  if (!current || !/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(error?.message || '')) return '';
  const live = await liveBuild(fetcher);
  return isNewer(live, current) ? live : '';
}
let recovery;
export function offerModuleUpdate(error) {
  if (!recovery) recovery = newerBuildForModuleError(error).then(live => {
    if (live && (!card || shownFor !== live)) show(live);
    return Boolean(live);
  }).finally(() => { recovery = null; });
  return recovery;
}
export async function reloadApp() {
  try { await (await navigator.serviceWorker?.getRegistration?.('/'))?.update(); } catch {}
  location.reload();
}

async function look() {
  if (document.hidden || !navigator.onLine) return;
  lastLook = Date.now();
  const live = await liveBuild();
  if (!isNewer(live) || live === shownFor) return;
  try { if (sessionStorage.getItem(LATER_KEY) === live) return; } catch {}
  show(live);
}

function close(el) {
  if (card === el) card = null;
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 240);
}

function show(live) {
  shownFor = live;
  if (card) close(card);
  const el = card = document.createElement('div');
  el.className = 'tb-update';
  el.setAttribute('role', 'alert');
  el.innerHTML = `
    <svg class="tb-update-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/></svg>
    <div class="tb-update-text"><strong>Update Toolbox</strong><span>A new version is ready.</span></div>
    <button type="button" class="tb-update-go">Update</button>
    <button type="button" class="tb-update-later" aria-label="Later"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  el.querySelector('.tb-update-go').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Updating…';
    // The service worker is checked too, so the reload starts on the new one.
    await reloadApp();
  });
  el.querySelector('.tb-update-later').addEventListener('click', () => {
    try { sessionStorage.setItem(LATER_KEY, live); } catch {}
    close(el);
  });
  document.body.appendChild(el);
}

/** Starts looking for new versions (once). Does nothing in development. */
export function installAppUpdate() {
  if (typeof document === 'undefined' || !CURRENT || window.__toolboxAppUpdate) return;
  window.__toolboxAppUpdate = true;
  window.addEventListener('vite:preloadError', event => { offerModuleUpdate(event.payload).catch(() => {}); });
  setTimeout(look, 20000);
  setInterval(() => { if (!document.hidden) look(); }, EVERY);
  const back = () => { if (!document.hidden && Date.now() - lastLook > MIN_GAP) look(); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  window.addEventListener('online', back);
}
