/* ============================================================
   TOOLBOX — "Update Toolbox" when a new version goes live

   Every build stamps an id into the app (__TOOLBOX_BUILD__) and publishes
   the same id at /version.json. An installed Toolbox can stay open for
   days on the build it started with, so the app looks at /version.json
   now and then (on start, on coming back to the app, and every so often
   while it is open). When the id there is newer, a card offers to update:
   reloading picks up the new version.
   ============================================================ */

import { normalizeRelease } from './updates.js';

const CURRENT = typeof __TOOLBOX_BUILD__ === 'string' ? __TOOLBOX_BUILD__ : '';
const EVERY = 15 * 60 * 1000;      // look while the app stays open
const MIN_GAP = 2 * 60 * 1000;     // at most this often when coming back to the app
const LATER_KEY = 'toolbox_update_later';

let lastLook = 0, shownFor = '', card = null;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The live build id and release notes from /version.json, or null when unreadable. */
export async function liveRelease(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher(`/version.json?t=${Date.now()}`, { cache: 'no-store', signal: globalThis.AbortSignal?.timeout?.(4000) });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.build !== 'string' || !data.build) return null;
    return { build: data.build, release: normalizeRelease(data.release) };
  } catch { return null; }
}

/** The live build's id, or '' when it cannot be read. */
export async function liveBuild(fetcher = globalThis.fetch) {
  const info = await liveRelease(fetcher);
  return info?.build || '';
}

/** Whether `live` is a different build from the running one. */
export const isNewer = (live, current = CURRENT) => Boolean(live && current && live !== current);

export async function newerBuildForModuleError(error, { current = CURRENT, fetcher = globalThis.fetch } = {}) {
  if (!current || !/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(error?.message || '')) return '';
  const live = await liveBuild(fetcher);
  return isNewer(live, current) ? live : '';
}

export async function checkForUpdate({ current = CURRENT, fetcher = globalThis.fetch } = {}) {
  if (!current) return { available: false, dev: true, unreachable: false, build: '', release: null };
  const info = await liveRelease(fetcher);
  if (!info) return { available: false, dev: false, unreachable: true, build: '', release: null };
  return {
    available: isNewer(info.build, current),
    dev: false,
    unreachable: false,
    build: info.build,
    release: info.release,
  };
}

let recovery;
export function offerModuleUpdate(error) {
  if (!recovery) recovery = newerBuildForModuleError(error).then(async (live) => {
    if (!live) return false;
    const info = (!card || shownFor !== live) ? await liveRelease() : null;
    if (!card || shownFor !== live) show(live, info?.release || null);
    return true;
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
  const info = await liveRelease();
  if (!info || !isNewer(info.build) || info.build === shownFor) return;
  try { if (sessionStorage.getItem(LATER_KEY) === info.build) return; } catch {}
  show(info.build, info.release);
}

function close(el) {
  if (card === el) card = null;
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 240);
}

export function showUpdateCard(live, release = null) {
  shownFor = live;
  if (card) close(card);
  const hasNotes = Boolean(release && (release.title || release.highlights?.length));
  const el = card = document.createElement('div');
  el.className = `tb-update${hasNotes ? ' has-notes' : ''}`;
  el.setAttribute('role', 'alert');
  const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const refreshIcon = '<svg class="tb-update-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/></svg>';

  if (hasNotes) {
    const items = (release.highlights || []).slice(0, 3);
    el.innerHTML = `
      <div class="tb-update-head">
        ${refreshIcon}
        <div class="tb-update-text">
          <div class="tb-update-title-row"><strong>Update Toolbox</strong>${release.version ? `<span class="tb-update-ver">${esc(release.version)}</span>` : ''}</div>
          <span>${esc(release.title || 'A new version is ready.')}</span>
        </div>
        <button type="button" class="tb-update-go">Update</button>
        <button type="button" class="tb-update-later" aria-label="Later">${closeIcon}</button>
      </div>
      <div class="tb-update-body">
        <p class="tb-update-kicker">What’s new</p>
        ${items.length
          ? `<ul class="tb-update-list">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
          : (release.summary ? `<p class="tb-update-summary">${esc(release.summary)}</p>` : '')}
        <div class="tb-update-foot">
          <button type="button" class="tb-update-history">Update history</button>
        </div>
      </div>`;
  } else {
    el.innerHTML = `
      ${refreshIcon}
      <div class="tb-update-text"><strong>Update Toolbox</strong><span>A new version is ready.</span></div>
      <button type="button" class="tb-update-go">Update</button>
      <button type="button" class="tb-update-later" aria-label="Later">${closeIcon}</button>`;
  }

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
  el.querySelector('.tb-update-history')?.addEventListener('click', () => {
    import('./settings-ui.js').then((m) => m.openSettings('updates')).catch(() => {});
  });
  document.body.appendChild(el);
  return el;
}

const show = showUpdateCard;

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
