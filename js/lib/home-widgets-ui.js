/* ============================================================
   Home widgets: drawing the chosen widgets under the Home search
   and the controls to add, remove, reorder and resize them.

   What each widget shows comes from js/lib/widgets.js; this file
   only presents it. Sizes are the iOS ones (1x1, 2x1, 2x2). A widget
   is resized by dragging its corner grip: the card takes the new
   size on the grid live, then snaps to the nearest size on release.
   How many cards a screen shows depends on its width, so Home never
   has to be scrolled to see them all.
   ============================================================ */

import {
  WIDGETS, SIZES, getWidget, widgetEntries, availableWidgets, addWidget, removeWidget,
  resizeWidget, maxWidgets, overflowCount, breakpoint,
} from './widgets.js';
import { onSettingsChange } from './settings.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Rows a card shows at each size, so no line is ever cut in half. */
const ROWS = { '1x1': 1, '2x1': 3, '2x2': 5 };
const parts = (size) => { const [c, r] = String(size).split('x').map(Number); return { cols: c || 1, rows: r || 1 }; };

let host = null;
let editing = false;
let queued = 0;
let drag = null;
let lastBp = null;

function rowHtml(widget, row) {
  const target = row.toolId ?? widget.toolId;
  const inner = `<span class="hw-label">${esc(row.label)}</span>${(row.when || row.meta) ? `<span class="hw-meta">${esc(row.when || row.meta)}</span>` : ''}`;
  return target
    ? `<a class="hw-row" href="#${esc(target)}">${inner}</a>`
    : `<span class="hw-row">${inner}</span>`;
}

function cardHtml(entry) {
  const widget = getWidget(entry.id);
  if (!widget) return '';
  const result = widget.read();
  const rows = Array.isArray(result.rows) ? result.rows : [];
  const shown = rows.slice(0, ROWS[entry.size] || 1);
  const head = widget.toolId
    ? `<a class="hw-title" href="#${esc(widget.toolId)}">${esc(widget.title)}</a>`
    : `<span class="hw-title">${esc(widget.title)}</span>`;
  const controls = editing ? `<span class="hw-acts">
      <button type="button" class="hw-btn" data-hw="remove" data-id="${entry.id}" aria-label="Remove ${esc(widget.title)}">${icon('x', { size: 14 })}</button>
    </span>` : '';
  const quote = entry.size === '2x2' ? (shown.find((r) => r.quote) || {}).quote : '';
  const groups = entry.size === '2x2' && Array.isArray(result.groups) && result.groups.length
    ? `<div class="hw-tags">${result.groups.map((g) => `<span class="hw-tag">${esc(g.label)}<b>${g.count}</b></span>`).join('')}</div>`
    : '';
  const more = entry.size !== '1x1' && result.total > shown.length
    ? `<a class="hw-more" href="#${esc(widget.toolId || 'mind')}">${result.total - shown.length} more in ${esc(widget.title)}</a>`
    : '';
  const body = shown.length
    ? `${shown.map((r) => rowHtml(widget, r)).join('')}${quote ? `<p class="hw-quote">${esc(quote)}</p>` : ''}${groups}${more}`
    : `<p class="hw-empty">${esc(result.empty || 'Nothing yet.')}</p>`;
  // The grip is one arc tracing the card's own corner. It is invisible until
  // the corner is under the pointer: no arrows, no chrome, nothing on the card
  // that is not wanted at that moment.
  const grip = editing
    ? `<button type="button" class="hw-grip" data-id="${entry.id}" aria-label="Resize ${esc(widget.title)}, ${esc(entry.size)}. Arrow keys, or drag from this corner."><svg viewBox="0 0 22 22" aria-hidden="true" focusable="false"><path d="M0.5 21A20.5 20.5 0 0 1 21 0.5" /></svg></button>`
    : '';
  return `<section class="hw-card" data-widget="${entry.id}" data-size="${entry.size}" aria-label="${esc(widget.title)}">
    <header class="hw-head">${head}${controls}</header>
    <div class="hw-body">${body}</div>
    ${grip}
  </section>`;
}

/** Where every card sits before a redraw, so the new layout can grow out of it. */
function rects() {
  const map = new Map();
  for (const card of host.querySelectorAll('.hw-card')) map.set(card.dataset.widget, card.getBoundingClientRect());
  return map;
}

/**
 * A size change is a change of shape, not a jump cut. Each card is placed at the
 * rectangle it had a moment ago and springs to the one it has now, so the layout
 * appears to pull itself into the new arrangement and neighbours slide to make
 * room. Web Animations does the work; nothing here touches the grid itself, so a
 * drag still tracks the pointer frame for frame.
 */
function morph(before) {
  if (!before || !before.size || !host) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const card of host.querySelectorAll('.hw-card')) {
    const was = before.get(card.dataset.widget);
    const now = card.getBoundingClientRect();
    if (!was || !now.width || !now.height) continue;
    const sx = was.width / now.width;
    const sy = was.height / now.height;
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (Math.abs(sx - 1) < .012 && Math.abs(sy - 1) < .012 && Math.abs(dx) < .5 && Math.abs(dy) < .5) continue;
    card.animate([
      { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: .6 },
      { transformOrigin: '0 0', transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
    ], { duration: 460, easing: 'cubic-bezier(.19, 1, .22, 1)' });
  }
}

function render() {
  if (!host) return;
  const before = rects();
  const entries = widgetEntries();
  const free = availableWidgets();
  const full = entries.length >= maxWidgets();
  const hidden = overflowCount();
  const toolbar = editing
    ? `<div class="hw-bar">
        ${free.length && !full ? `<span class="hw-bar-label">Add</span>${free.map((w) => `<button type="button" class="lp-btn hw-add" data-hw="add" data-id="${w.id}">${icon('plus', { size: 14 })}${esc(w.title)}</button>`).join('')}` : ''}
        <button type="button" class="lp-btn hw-done" data-hw="done">Done</button>
      </div>`
    : `<div class="hw-bar"><button type="button" class="hw-link" data-hw="edit">${entries.length ? 'Edit widgets' : 'Add widgets'}</button>${hidden ? `<button type="button" class="hw-link" data-hw="edit">${hidden} more, add room</button>` : ''}</div>`;
  host.innerHTML = `${entries.length ? `<div class="hw-grid">${entries.map((e) => cardHtml(e)).join('')}</div>` : ''}${toolbar}<p class="hw-say" aria-live="polite"></p>`;
  morph(before);
}

/** Redraw soon, once, however many changes arrive together. */
function refreshSoon() {
  if (queued) return;
  queued = setTimeout(() => { queued = 0; render(); }, 150);
}

function say(text) {
  const line = host?.querySelector('.hw-say');
  if (!line) return;
  line.textContent = text || '';
  clearTimeout(line._t);
  line._t = setTimeout(() => { line.textContent = ''; }, 2600);
}

/** One cell on this grid, in pixels, so a drag in pixels becomes a size. */
function cellMetrics(grid) {
  const style = getComputedStyle(grid);
  const cols = String(style.gridTemplateColumns || '').split(' ').filter(Boolean).map(parseFloat);
  const rows = String(style.gridAutoRows || '0px').split(' ').filter(Boolean).map(parseFloat);
  const gapX = parseFloat(style.columnGap) || 12;
  const gapY = parseFloat(style.rowGap) || 12;
  return { col: (cols[0] || 120) + gapX, row: (rows[0] || 96) + gapY };
}

function startResize(e, card) {
  if (e.button != null && e.button !== 0) return;
  e.preventDefault();
  const grid = card.parentElement;
  const { col, row } = cellMetrics(grid);
  drag = { id: card.dataset.widget, card, col, row, startX: e.clientX, startY: e.clientY, from: parts(card.dataset.size), size: card.dataset.size };
  card.classList.add('is-resizing');
  try { host.setPointerCapture(e.pointerId); } catch { /* Pointer capture is a nicety; the listeners still work. */ }
  host.addEventListener('pointermove', onResizeMove);
  host.addEventListener('pointerup', endResize, { once: true });
  host.addEventListener('pointercancel', endResize, { once: true });
}

function onResizeMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
  const allowed = getWidget(drag.id)?.sizes || ['1x1'];
  const cols = Math.min(2, Math.max(1, Math.round(drag.from.cols + dx / drag.col)));
  const rows = Math.min(2, Math.max(1, Math.round(drag.from.rows + dy / drag.row)));
  const size = cols + 'x' + rows;
  if (allowed.includes(size) && size !== drag.size) {
    drag.size = size;
    drag.card.dataset.size = size;
    drag.card.setAttribute('aria-label', (getWidget(drag.id)?.title || 'Widget') + ' ' + size);
  }
}

function endResize() {
  host.removeEventListener('pointermove', onResizeMove);
  host.removeEventListener('pointerup', endResize);
  host.removeEventListener('pointercancel', endResize);
  const done = drag; drag = null;
  if (!done) return;
  done.card.classList.remove('is-resizing');
  const ok = resizeWidget(done.id, done.size);
  const title = getWidget(done.id)?.title || 'Widget';
  if (!ok) say('No room for that here. Remove a widget first.');
  else say(title + ' ' + done.size + '.');
  render();
}

export function mountHomeWidgets(container) {
  if (!container || host) return;
  host = document.createElement('div');
  host.className = 'hw';
  host.id = 'home-widgets';
  container.prepend(host);

  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hw]');
    if (!b) return;
    const { hw: act, id } = b.dataset;
    if (act === 'edit') editing = true;
    else if (act === 'done') editing = false;
    else if (act === 'add') {
      const added = addWidget(id);
      if (!added.some((w) => w.id === id)) say('No room. Remove a widget first.');
    } else if (act === 'remove') removeWidget(id);
    render();
    host.querySelector(`[data-hw="${act}"][data-id="${id}"]:not(:disabled)`)?.focus({ preventScroll: true });
  });

  host.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.hw-grip');
    const card = grip?.closest('.hw-card');
    if (card) startResize(e, card);
  });

  // Arrow keys on a focused grip: every size, without a pointer.
  host.addEventListener('keydown', (e) => {
    const grip = e.target.closest('.hw-grip');
    const card = grip?.closest('.hw-card');
    if (!card) return;
    if (e.key === 'Escape') { editing = false; render(); return; }
    const id = card.dataset.widget;
    const now = parts(card.dataset.size);
    const grow = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const shrink = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
    if (!grow && !shrink) return;
    if (e.key.startsWith('Arrow')) e.preventDefault();
    const step = grow ? 1 : -1;
    const cols = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') ? Math.min(2, Math.max(1, now.cols + step)) : now.cols;
    const rows = (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? Math.min(2, Math.max(1, now.rows + step)) : now.rows;
    const size = cols + 'x' + rows;
    const allowed = getWidget(id)?.sizes || ['1x1'];
    if (!SIZES.includes(size) || !allowed.includes(size)) return;
    if (!resizeWidget(id, size)) { say('No room for that here. Remove a widget first.'); return; }
    render();
    host.querySelector('.hw-card[data-widget="' + id + '"] .hw-grip')?.focus({ preventScroll: true });
  });

  onSettingsChange((next, prev) => { if (next.homeWidgets !== prev?.homeWidgets) refreshSoon(); });
  for (const name of new Set(WIDGETS.flatMap((w) => w.events))) window.addEventListener(name, refreshSoon);
  window.addEventListener('toolbox:authchange', refreshSoon);

  // A different width is a different number of cards, so redraw on the break.
  for (const q of ['(min-width: 640px)', '(min-width: 1024px)']) {
    const mq = window.matchMedia?.(q);
    mq?.addEventListener?.('change', () => {
      const bp = breakpoint();
      if (bp === lastBp) return;
      lastBp = bp;
      render();
    });
  }
  lastBp = breakpoint();
  render();
}
