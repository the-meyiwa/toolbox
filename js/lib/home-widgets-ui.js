/* ============================================================
   Home widgets: drawing the chosen widgets under the Home search
   and the controls to add, remove and reorder them.

   What each widget shows comes from js/lib/widgets.js; this file
   only presents it.
   ============================================================ */

import { WIDGETS, getWidget, widgetLayout, availableWidgets, addWidget, removeWidget, moveWidget, MAX_WIDGETS } from './widgets.js';
import { onSettingsChange } from './settings.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let host = null;
let editing = false;
let queued = 0;

function rowHtml(widget, row) {
  const target = row.toolId ?? widget.toolId;
  const inner = `<span class="hw-label">${esc(row.label)}</span>${row.meta ? `<span class="hw-meta">${esc(row.meta)}</span>` : ''}`;
  return target
    ? `<li><a class="hw-row" href="#${esc(target)}">${inner}</a></li>`
    : `<li><span class="hw-row">${inner}</span></li>`;
}

function cardHtml(id, i, count) {
  const widget = getWidget(id);
  const { rows, empty } = widget.read();
  const head = widget.toolId
    ? `<a class="hw-title" href="#${esc(widget.toolId)}">${esc(widget.title)}</a>`
    : `<span class="hw-title">${esc(widget.title)}</span>`;
  const controls = editing ? `
    <span class="hw-acts">
      <button type="button" class="hw-btn" data-hw="up" data-id="${id}" aria-label="Move ${esc(widget.title)} earlier" ${i === 0 ? 'disabled' : ''}>${icon('arrow-up', { size: 14 })}</button>
      <button type="button" class="hw-btn" data-hw="down" data-id="${id}" aria-label="Move ${esc(widget.title)} later" ${i === count - 1 ? 'disabled' : ''}>${icon('arrow-down', { size: 14 })}</button>
      <button type="button" class="hw-btn" data-hw="remove" data-id="${id}" aria-label="Remove ${esc(widget.title)}">${icon('x', { size: 14 })}</button>
    </span>` : '';
  return `<section class="hw-card" data-widget="${id}" aria-label="${esc(widget.title)}">
    <header class="hw-head">${head}${controls}</header>
    ${rows.length ? `<ul class="hw-list">${rows.map((r) => rowHtml(widget, r)).join('')}</ul>` : `<p class="hw-empty">${esc(empty)}</p>`}
  </section>`;
}

function render() {
  if (!host) return;
  const ids = widgetLayout();
  const free = availableWidgets();
  const full = ids.length >= MAX_WIDGETS;
  const toolbar = editing
    ? `<div class="hw-bar">
        ${free.length && !full ? `<span class="hw-bar-label">Add</span>${free.map((w) => `<button type="button" class="lp-btn hw-add" data-hw="add" data-id="${w.id}">${icon('plus', { size: 14 })}${esc(w.title)}</button>`).join('')}` : ''}
        <button type="button" class="lp-btn hw-done" data-hw="done">Done</button>
      </div>`
    : `<div class="hw-bar"><button type="button" class="hw-link" data-hw="edit">${ids.length ? 'Edit widgets' : 'Add widgets'}</button></div>`;
  host.innerHTML = `${ids.length ? `<div class="hw-grid">${ids.map((id, i) => cardHtml(id, i, ids.length)).join('')}</div>` : ''}${toolbar}`;
}

/** Redraw soon, once, however many changes arrive together. */
function refreshSoon() {
  if (queued) return;
  queued = setTimeout(() => { queued = 0; render(); }, 150);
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
    else if (act === 'add') addWidget(id);
    else if (act === 'remove') removeWidget(id);
    else if (act === 'up') moveWidget(id, -1);
    else if (act === 'down') moveWidget(id, 1);
    render();
    host.querySelector(`[data-hw="${act}"][data-id="${id}"]:not(:disabled)`)?.focus({ preventScroll: true });
  });

  onSettingsChange((next, prev) => { if (next.homeWidgets !== prev?.homeWidgets) refreshSoon(); });
  for (const name of new Set(WIDGETS.flatMap((w) => w.events))) window.addEventListener(name, refreshSoon);
  window.addEventListener('toolbox:authchange', refreshSoon);
  render();
}
