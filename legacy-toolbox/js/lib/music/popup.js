/* ============================================================
   TOOLBOX — Music as a pop-up (desktop)

   While something plays and the mini player is showing, opening Music
   (the mini player's title, or Ctrl+M) brings it up in a window over the
   page instead of leaving the page. Phones, and desktop with nothing
   playing, open the Music page as usual.

   Ctrl+M always opens the pop-up, including before anything is playing.
   Ctrl+M is taken only where it is safe: never while typing (fields,
   editors), never in tools whose editors use it, never over a dialog.
   Ctrl only, not ⌘: on a Mac ⌘M minimises the window.
   ============================================================ */

import { pushBack } from '../back-stack.js';

const wide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 769px)').matches;
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor, [data-native-selection]';
// Tools where Ctrl+M already means something (editors' tab trapping, formatting) or typing is the point.
const KEEP_CTRL_M = new Set(['code-playground', 'code-tutor', 'scribe', 'ledger', 'podium', 'pdf-editor', 'video-editor', 'notes', 'mail']);

let pop = null;

export const isMusicPopupOpen = () => !!pop;
export function isMiniPlayerOpen() {
  const dock = document.querySelector('.music-dock');
  return !!dock && !dock.hidden;
}

export async function openMusicPopup({ item = null } = {}) {
  if (typeof document === 'undefined') return;
  if (pop) { if (item) await pop.instance.openItem?.(item); return; }
  if (document.body.dataset.toolId === 'music') {
    if (item) window.dispatchEvent(new CustomEvent('toolbox:music-open', { detail: { item } }));
    return;
  }
  const returnFocus = document.activeElement;
  const el = document.createElement('div');
  el.className = 'mu-pop';
  el.innerHTML = `
    <div class="mu-pop-scrim" data-pop-close></div>
    <section class="mu-pop-win" role="dialog" aria-modal="true" aria-label="Music">
      <header class="mu-pop-bar">
        <strong>Music</strong>
        <span class="mu-pop-hint"><kbd>Ctrl</kbd> <kbd>M</kbd></span>
        <button type="button" class="mu-pop-btn" data-pop-page title="Open the Music page">Open page</button>
        <button type="button" class="mu-pop-x" data-pop-close aria-label="Close Music" title="Close (Esc)">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <div class="mu-pop-body"></div>
    </section>`;
  document.body.appendChild(el);
  document.body.classList.add('has-music-pop');
  const body = el.querySelector('.mu-pop-body');
  await Promise.allSettled([
    import('../../../css/music.css'),
    import('../../../css/music-full-player.css'),
  ]);
  const mod = await import('../../tools/music.js');
  const instance = Object.create(mod.default);
  pop = { el, instance, returnFocus, dropBack: null };
  pop.dropBack = pushBack(() => { if (pop) { pop.dropBack = null; closeMusicPopup(); } });
  window.dispatchEvent(new CustomEvent('toolbox:music-popup', { detail: { open: true } }));
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-pop-close]')) closeMusicPopup();
    else if (e.target.closest('[data-pop-page]')) { closeMusicPopup(); location.hash = '#music'; }
    // Links inside Music that leave it (a tool, Preferences) close the pop-up on the way.
    else if (e.target.closest('a[href^="#"]:not([href="#music"])')) closeMusicPopup();
  });
  el.querySelector('.mu-pop-win').focus?.();
  try { await instance.render(body, { item }); } catch (err) { console.warn('Music could not open', err); }
}

export function closeMusicPopup() {
  if (!pop) return;
  const { el, instance, returnFocus, dropBack } = pop;
  pop = null;
  try { instance.destroy?.(); } catch { /* gone */ }
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 90);
  document.body.classList.remove('has-music-pop');
  dropBack?.();
  window.dispatchEvent(new CustomEvent('toolbox:music-popup', { detail: { open: false } }));
  if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
}

/** Music the way this moment calls for: the pop-up on desktop while the mini player shows, else the page. */
export function openMusic() {
  if (wide() && isMiniPlayerOpen()) return openMusicPopup();
  closeMusicPopup();
  if (location.hash !== '#music') location.hash = '#music';
}

let installed = false;
export function installMusicShortcut() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('keydown', (e) => {
    if(document.querySelector('.music-full-player'))return;
    if (pop && e.key === 'Escape' && !document.querySelector('#toolbox-context-menu, .custom-dialog-backdrop')) {
      e.preventDefault(); e.stopPropagation(); closeMusicPopup(); return;
    }
    const isM = (e.key || '').toLowerCase() === 'm' || e.code === 'KeyM';
    if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || !isM) return;
    if (e.defaultPrevented || e.target?.closest?.(EDITABLE)) return;
    if (KEEP_CTRL_M.has(document.body.dataset.toolId)) return;
    if (document.querySelector('.custom-dialog-backdrop, .settings-modal-backdrop.is-open, .fv.is-editing, .ast-modal')) return;
    e.preventDefault();
    if (pop) closeMusicPopup();
    else if (document.body.dataset.toolId !== 'music') openMusicPopup();
  }, true);
  // Going anywhere else closes the pop-up; arriving at Music itself replaces it.
  window.addEventListener('hashchange', () => closeMusicPopup());
}
