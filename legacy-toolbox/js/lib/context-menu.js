import { pushBack } from './back-stack.js';
import { installSheetDismiss } from './sheet-dismiss.js';
/* ============================================================
   TOOLBOX — Unified Context Menu Engine
   Shared between Files, Notes, and other Toolbox modules.
   Guarantees no item overlap, text wrapping fixes, and smart
   viewport boundary collision detection.
   ============================================================ */

import { removeMenu } from './menu-motion.js';
import { viewportBounds } from './viewport.js';
let activeMenu = null;

/* ---- Native menu guard ----------------------------------------------
   Toolbox draws its own menus, so the browser's menu must never appear
   on top of them. Two cases slipped through before:
   1. Openers that react to pointerup (the 3D viewer, so a right-drag can
      still pan) or to a touch long-press. On Windows the `contextmenu`
      event fires *after* mouseup, and by then our menu is sitting under
      the cursor, so the event targets the menu itself - an element no
      opener listens on - and the native menu opened over ours.
   2. Right-clicking inside an open Toolbox menu.
   One capture listener covers every menu in the app (the shared engine
   plus the Files and Playground menus). Editable fields are left alone
   so copy/paste/spellcheck still work there. */
const TOOLBOX_MENU_SELECTOR = '#toolbox-context-menu, #sv-finder-menu, #cpg-ctx-menu, .finder-context-menu';
const SAME_GESTURE_MS = 600;
let lastMenuOpenedAt = -Infinity;
let lastOpenPoint = null;

/** True while a menu opened by the current gesture is on screen (long-press handlers use it). */
export function menuOpenedRecently(ms = SAME_GESTURE_MS) {
  return performance.now() - lastMenuOpenedAt < ms && Boolean(document.querySelector(TOOLBOX_MENU_SELECTOR));
}

function isEditableTarget(el) {
  return Boolean(el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'));
}

function eventElement(e) {
  const t = e.target;
  return t instanceof Element ? t : t?.parentElement || null;
}

function justOpenedMenu() {
  return performance.now() - lastMenuOpenedAt < SAME_GESTURE_MS && document.querySelector(TOOLBOX_MENU_SELECTOR);
}

// Closing a phone menu owns the entire outside tap, including the browser's
// later compatibility click. This guard survives menu cleanup, but a new
// pointerdown ends it so the person's next deliberate tap works normally.
function consumeDismissGesture(openingEvent) {
  const types = ['pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'contextmenu'];
  let timer;
  const options = { capture: true, passive: false };
  const cleanup = () => {
    clearTimeout(timer);
    for (const type of types) window.removeEventListener(type, consume, true);
    window.removeEventListener('pointerdown', cleanup, true);
    window.removeEventListener('pagehide', cleanup, true);
  };
  const consume = (e) => {
    if (e.type.startsWith('pointer') && e.pointerId !== openingEvent.pointerId) return;
    // Keyboard activation is a separate action, not a touch compatibility click.
    if (e.type === 'click' && e.detail === 0 && !e.pointerType && !e.sourceCapabilities?.firesTouchEvents) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') cleanup();
    else if (['pointerup', 'pointercancel', 'touchend', 'touchcancel'].includes(e.type)) {
      clearTimeout(timer);
      timer = setTimeout(cleanup, 500);
    }
  };
  if (openingEvent.cancelable) openingEvent.preventDefault();
  openingEvent.stopImmediatePropagation();
  for (const type of types) window.addEventListener(type, consume, options);
  window.addEventListener('pointerdown', cleanup, true);
  window.addEventListener('pagehide', cleanup, true);
}

/* ---- Long-press safety --------------------------------------------------
   A menu opened by holding a finger down appears under that finger. Lifting
   it must not choose whatever item is there, so such a menu ignores taps
   until the finger has come up and a moment has passed. */
let fingerDown = false;
let lastTouchAt = -Infinity;
let liftedAt = -Infinity;
const ARM_DELAY_MS = 260;
if (typeof window !== 'undefined' && !window.__toolboxTouchTracker) {
  window.__toolboxTouchTracker = true;
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { fingerDown = true; lastTouchAt = performance.now(); } }, true);
  const lift = (e) => { if (!e.pointerType || e.pointerType === 'touch') { fingerDown = false; liftedAt = performance.now(); } };
  window.addEventListener('pointerup', lift, true);
  window.addEventListener('pointercancel', lift, true);
  window.addEventListener('touchend', () => { fingerDown = false; liftedAt = performance.now(); }, true);
  window.addEventListener('touchcancel', () => { fingerDown = false; liftedAt = performance.now(); }, true);
}

if (typeof window !== 'undefined' && !window.__toolboxNativeMenuGuard) {
  window.__toolboxNativeMenuGuard = true;
  window.addEventListener('contextmenu', (e) => {
    const el = eventElement(e);
    if (!el) return;
    if (isEditableTarget(el)) return;
    if (el.closest(TOOLBOX_MENU_SELECTOR)) { e.preventDefault(); return; }
    if (justOpenedMenu()) e.preventDefault();
  }, true);
  // Menus built outside this engine (Files, Playground) are stamped as they
  // mount; observer callbacks run before the next input event is dispatched.
  const stamp = (records) => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType === 1 && n.matches(TOOLBOX_MENU_SELECTOR)) lastMenuOpenedAt = performance.now();
    }
  };
  const observe = () => new MutationObserver(stamp).observe(document.body, { childList: true });
  if (document.body) observe(); else document.addEventListener('DOMContentLoaded', observe, { once: true });
}

/**
 * Open a styled context menu
 * @param {Object} options
 * @param {number} options.x - Cursor X coordinate
 * @param {number} options.y - Cursor Y coordinate
 * @param {string} [options.title] - Optional header title
 * @param {Array<Object>} options.items - Menu action items
 */
/* The Assistant needs a Toolbox account: signed out, its menu entries ("Ask Assistant…",
   "Open Assistant") are left out (app.js keeps html.tb-signed-out in step with the session). */
const ASSISTANT_ITEM = /^(ask|open)\b.*\bassistant\b/i;
export function withoutAssistantWhenSignedOut(items) {
  if (typeof document === 'undefined' || !document.documentElement.classList.contains('tb-signed-out')) return items;
  const out = [];
  for (const item of items) {
    if (item && (item.assistant || ASSISTANT_ITEM.test(item.label || ''))) continue;
    out.push(item?.children ? { ...item, children: withoutAssistantWhenSignedOut(item.children) } : item);
  }
  // No separators left at the ends or doubled up.
  return out.filter((it, i, a) => !it?.separator || (i > 0 && i < a.length - 1 && !a[i - 1]?.separator));
}

export function openContextMenu({ x, y, title = '', items = [], className = '', focusFirst = false, label = '', presentation = 'regular', trigger = 'context' }) {
  // One gesture, one menu. A long press can reach here twice (a tool's own touch timer, then
  // the system's contextmenu event) and a right-click can bubble to two listeners: the second
  // request at the same spot keeps the menu that is already open instead of flickering it.
  const now = performance.now();
  if (activeMenu && lastOpenPoint && now - lastOpenPoint.at < 700 && Math.hypot(x - lastOpenPoint.x, y - lastOpenPoint.y) < 24) return;
  lastOpenPoint = { x, y, at: now };
  closeContextMenu();
  // Opened by a held finger: start below it, and stay inert until it lifts.
  const byTouch = fingerDown || (trigger !== 'button' && now - lastTouchAt < 900);
  const openedAt = now;
  // The grace runs from the first lift after opening; later taps are deliberate.
  let releasedAt = byTouch && fingerDown ? null : openedAt;
  const onRelease = () => { if (releasedAt == null) releasedAt = performance.now(); };
  if (releasedAt == null) {
    window.addEventListener('touchend', onRelease, { capture: true, once: true });
    window.addEventListener('pointerup', onRelease, { capture: true, once: true });
    window.addEventListener('touchcancel', onRelease, { capture: true, once: true });
    window.addEventListener('pointercancel', onRelease, { capture: true, once: true });
  }
  const armed = () => {
    if (!byTouch) return true;
    const t = performance.now();
    return releasedAt != null && t - releasedAt > 250 && t - openedAt > ARM_DELAY_MS;
  };
  if (byTouch && presentation !== 'horizontal') y += 28;
  // While the finger that opened it is still down, sliding it must not scroll the page away
  // (which would close the menu) - it is the same press, not a new gesture.
  let holdGuard = null;
  if (byTouch && fingerDown) {
    holdGuard = (e) => { if (fingerDown && e.cancelable) e.preventDefault(); };
    window.addEventListener('touchmove', holdGuard, { passive: false, capture: true });
  }
  items = withoutAssistantWhenSignedOut(items);

  // A menu tree shares a lifetime, focus handling and outside-click boundary.
  // Existing callers keep the regular menu; selected text uses the horizontal bar.
  const panels = [];
  let hoverTimer;
  const previousFocus = document.activeElement;
  const closeChildren = (level) => {
    while (panels.length > level + 1) {
      const removed = panels.pop();
      removed.parent?.setAttribute('aria-expanded', 'false');
      removeMenu(removed.element);
    }
  };
  const showChildren = (entry, item, level, keyboard = false) => {
    clearTimeout(hoverTimer);
    if (panels[level + 1]?.parent === entry) return;
    closeChildren(level);
    const rect = entry.getBoundingClientRect();
    entry.setAttribute('aria-expanded', 'true');
    const child = buildPanel(item.children, rect.right + 3, rect.top, level + 1, entry);
    if (keyboard) child.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  };

  function buildPanel(entries, px, py, level = 0, parent = null) {

  const menu = document.createElement('div');
  if (!level) menu.id = 'toolbox-context-menu';
  const mode = level && presentation === 'horizontal' ? 'regular' : presentation;
  menu.className = `finder-context-menu ${className} ${mode !== 'regular' ? `tb-menu-${mode}` : ''}`.trim();
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', parent?.getAttribute('aria-label') || label || title || 'Actions');
  if (mode === 'horizontal') menu.setAttribute('aria-orientation', 'horizontal');

  let html = !level && mode === 'regular' ? '<div class="tb-sheet-grip" aria-hidden="true"></div>' : '';
  if (title && !level && mode === 'regular') {
    html += `<div class="finder-menu-title">${escapeHtml(title)}</div>`;
  }

  entries.forEach((item, index) => {
    if (item.separator) {
      html += '<div class="finder-menu-separator"></div>';
      return;
    }
    if (item.customHtml) {
      html += item.customHtml;
      return;
    }
    if (item.heading) {
      html += `<div class="finder-menu-heading" role="presentation">${escapeHtml(item.heading)}</div>`;
      return;
    }

    html += `
      <div class="finder-menu-item ${item.destructive ? 'destructive' : ''}" style="--i:${Math.min(index, 14)}" data-item-index="${index}" role="menuitem" tabindex="-1" aria-label="${escapeHtml(item.label || '')}"${item.disabled ? ' aria-disabled="true"' : ''} title="${escapeHtml(item.hint || item.label || '')}"${item.children?.length ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>
        <div class="finder-menu-item-left">
          ${item.icon ? `<span class="finder-menu-icon">${item.icon}</span>` : ''}
          <span class="finder-menu-label">${escapeHtml(item.label || '')}</span>
        </div>
        ${item.children?.length ? '<span class="finder-menu-chevron" aria-hidden="true">›</span>' : item.shortcut ? `<span class="finder-menu-shortcut">${escapeHtml(item.shortcut)}</span>` : ''}
      </div>
    `;
  });

  lastMenuOpenedAt = performance.now();
  menu.innerHTML = html;
  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);
  const viewport = viewportBounds();
  menu.style.maxHeight = `${Math.max(44, viewport.height - 20)}px`;

  // Smart Viewport Collision Detection
  // Layout size, not getBoundingClientRect: the open animation starts the
  // menu scaled and tilted, which under-measures it and lets the bottom of a
  // tall menu run off the screen.
  const box = menu.getBoundingClientRect();
  const rect = { width: menu.offsetWidth || box.width, height: menu.offsetHeight || box.height };
  const margin = 10;
  const width = rect.width;
  let left = px;
  let top = py;

  if (left + width > viewport.left + viewport.width - margin) {
    left = parent ? parent.getBoundingClientRect().left - width - 3 : viewport.left + viewport.width - width - margin;
  }
  if (top + rect.height > viewport.top + viewport.height - margin) {
    top = viewport.top + viewport.height - rect.height - margin;
  }
  if (left < viewport.left + margin) left = viewport.left + margin;
  if (top < viewport.top + margin) top = viewport.top + margin;

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  // Unfold from the point that was clicked, even when the menu had to be
  // pushed back from a screen edge.
  menu.style.transformOrigin = `${Math.max(0, Math.min(rect.width, px - left))}px ${Math.max(0, Math.min(rect.height, py - top))}px`;
  menu.style.visibility = 'visible';
  panels.push({ element: menu, entries, parent });
  if (!level && focusFirst) menu.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus();

  // Event handlers
  const onMenuClick = (e) => {
    const itemEl = e.target.closest('[data-item-index]');
    if (itemEl && !armed()) { e.preventDefault(); e.stopPropagation(); return; }
    if (itemEl) {
      const idx = parseInt(itemEl.dataset.itemIndex, 10);
      const item = entries[idx];
      if (item?.children?.length && !item.disabled) { showChildren(itemEl, item, level, true); return; }
      if (item && !item.disabled && typeof item.action === 'function') {
        // The chosen row flashes while the menu fades, so the click visibly landed.
        itemEl.classList.add('is-chosen');
        closeContextMenu();
        Promise.resolve().then(() => item.action()).catch(async error => {
          const { showToast } = await import('../utils.js');
          showToast(error?.message || 'That action could not be completed.', 'error');
        });
      }
    }
  };

  menu.addEventListener('click', onMenuClick);
  menu.addEventListener('pointerdown', (e) => { if (e.target.closest('[role="menuitem"]')) e.preventDefault(); });
  menu.addEventListener('pointerover', (e) => {
    // A finger sliding off after the long press is not someone browsing the menu.
    if (e.pointerType === 'touch' && !armed()) return;
    clearTimeout(hoverTimer);
    const entry = e.target.closest('[data-item-index]');
    if (!entry) return;
    const item = entries[Number(entry.dataset.itemIndex)];
    if (item?.children?.length && !item.disabled) hoverTimer = setTimeout(() => showChildren(entry, item, level), 180);
    else closeChildren(level);
  });
  menu.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
  return menu;
  }

  const menu = buildPanel(items, x, y);
  const contains = (target) => panels.some(p => p.element.contains(target));

  const onGlobalPointerDown = (e) => {
    if (!contains(e.target)) {
      if (e.pointerType === 'touch' || window.innerWidth <= 768) consumeDismissGesture(e);
      closeContextMenu();
    }
  };

  // A right-click elsewhere closes this menu - but not the very event that
  // belongs to the gesture which opened it (Windows fires it after mouseup).
  const onGlobalContextMenu = (e) => {
    const el = eventElement(e);
    if (el && contains(el)) return;
    if (byTouch && !armed()) return;
    if (performance.now() - lastMenuOpenedAt < SAME_GESTURE_MS && el && !isEditableTarget(el)) return;
    closeContextMenu();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      closeContextMenu();
      previousFocus?.focus?.({ preventScroll: true });
      return;
    }
    if (e.key === 'Tab') { closeContextMenu(); return; }
    const level = Math.max(0, panels.findIndex(p => p.element.contains(document.activeElement)));
    const current = panels[level];
    const horizontal = current.element.classList.contains('tb-menu-horizontal');
    const entries = [...current.element.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')];
    const index = entries.indexOf(document.activeElement);
    const nextKey = horizontal ? 'ArrowRight' : 'ArrowDown';
    const prevKey = horizontal ? 'ArrowLeft' : 'ArrowUp';
    if ([nextKey, prevKey, 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? entries.length - 1
        : (index < 0 ? (e.key === prevKey ? entries.length - 1 : 0) : (index + (e.key === prevKey ? -1 : 1) + entries.length) % entries.length);
      entries[next]?.focus();
    } else if (e.key === 'ArrowRight' || (horizontal && e.key === 'ArrowDown')) {
      const entry = entries[index];
      const item = entry && current.entries[Number(entry.dataset.itemIndex)];
      if (item?.children?.length) { e.preventDefault(); showChildren(entry, item, level, true); }
    } else if (e.key === 'ArrowLeft' && level) {
      e.preventDefault(); const parent = current.parent; closeChildren(level - 1); parent?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (index >= 0) { e.preventDefault(); entries[index].click(); }
    }
  };

  // Delay global listeners so the triggering click doesn't instantly dismiss
  const listenerTimer = setTimeout(() => {
    window.addEventListener('pointerdown', onGlobalPointerDown, true);
    window.addEventListener('contextmenu', onGlobalContextMenu, true);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown, true);
  }, 10);
  function onScroll(e) {
    // Selection/keyboard settling can scroll the background as the opening
    // finger lifts. Ignore that gesture's tail, but dismiss on later scrolling.
    if (byTouch && (!armed() || fingerDown)) return;
    if (!contains(e.target)) closeContextMenu();
  }

  // Back (the phone's button or gesture, the browser's) closes the menu first, not the page under it.
  // The selection bar is the exception: it comes and goes as text is selected, and closes on Back itself.
  const offBack = String(className).includes('tb-selection-menu') ? null : pushBack(() => closeContextMenu({ instant: true }));
  const offSwipe = installSheetDismiss(menu, { handles: '.tb-sheet-grip,.finder-menu-title', exitDistance: gesture => gesture.height + 32, dismiss: () => closeContextMenu({ instant: true }) });
  activeMenu = {
    element: menu,
    cleanup: ({instant=false}={}) => {
      // A completed drag already owns the exit animation. Detach before its
      // gesture cleanup clears transforms; another fade would flash it at rest.
      instant ||= menu.hasAttribute('data-sheet-dragging');
      if(instant)panels.forEach(p=>p.element.remove());
      offSwipe();
      offBack?.();
      if (holdGuard) window.removeEventListener('touchmove', holdGuard, true);
      window.removeEventListener('touchend', onRelease, true);
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('touchcancel', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
      clearTimeout(listenerTimer);
      clearTimeout(hoverTimer);
      window.removeEventListener('pointerdown', onGlobalPointerDown, true);
      window.removeEventListener('contextmenu', onGlobalContextMenu, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown, true);
      if(!instant)panels.forEach(p => removeMenu(p.element));
    }
  };
}

export function closeContextMenu({ instant = false } = {}) {
  if (activeMenu) {
    activeMenu.cleanup({instant});
    activeMenu = null;
  }
  const existing = document.getElementById('toolbox-context-menu');
  if (existing) {
    // Fade out rather than vanish. The id goes at once, so a menu opened next never collides.
    existing.removeAttribute('id');
    existing.setAttribute('aria-hidden', 'true');
    existing.style.pointerEvents = 'none';
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (instant || reduce || typeof existing.animate !== 'function') existing.remove();
    else {
      const gone = () => existing.remove();
      const mobile = window.innerWidth <= 768;
      existing.animate([{ opacity: getComputedStyle(existing).opacity, transform: getComputedStyle(existing).transform }, { opacity: 0, transform: mobile ? 'translate3d(0,16px,0)' : 'none' }], { duration: mobile ? 180 : 70, easing: 'ease-out', fill: 'forwards' }).finished.then(gone, gone);
    }
  }
  const legacy = document.getElementById('sv-finder-menu');
  if (legacy) removeMenu(legacy);
}

/** Opens a menu under a button (an overflow "…" button), aligned to its edge. */
export function openMenuFromButton(button, options) {
  const r = button.getBoundingClientRect();
  button.setAttribute('aria-expanded', 'true');
  openContextMenu({ ...options, trigger: 'button', x: r.left, y: r.bottom + 6, focusFirst: true });
  const menu = document.getElementById('toolbox-context-menu');
  if (!menu) return;
  // Right-align when the button sits at the right of its row.
  if (r.left + menu.offsetWidth > window.innerWidth - 10) menu.style.left = `${Math.max(10, r.right - menu.offsetWidth)}px`;
  menu.style.transformOrigin = r.left + menu.offsetWidth > window.innerWidth - 10 ? '100% 0' : '0 0';
  const done = new MutationObserver(() => { if (!menu.isConnected || !menu.id) { button.setAttribute('aria-expanded', 'false'); done.disconnect(); } });
  done.observe(document.body, { childList: true });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
