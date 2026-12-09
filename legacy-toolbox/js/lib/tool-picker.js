/* ============================================================
TOOLBOX — Tool picker
   A small dialog for choosing one tool: a search field and the
matching tools under it (the most used ones before anything is
typed). Home uses it to change a shortcut (right-click → Edit).
Same frame and glass as js/lib/dialog.js; the rows are the ones
the Home shortcuts editor in Settings uses.
   ↓ ↑ move through the tools, Enter picks, Escape or Back cancels.
============================================================ */
import { pushBack } from './back-stack.js';
import { search } from './search.js';
import { popular } from '../registry/index.js';
import { viewportBounds } from './viewport.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHOW = 6;
/**
* @param {object} o
* @param {string} o.title
* @param {string} [o.message]
* @param {object[]} o.tools   the tools that can be chosen
* @returns {Promise<string|null>} the chosen tool's id, or null
*/
export function pickTool({ title, message = '', tools }) {
const before = document.activeElement;
const pool = tools.filter(t => !t.hidden);
const allowed = new Set(pool.map(t => t.id));
const starters = () => {
const top = popular(SHOW * 3).filter(t => allowed.has(t.id));
return (top.length ? top : pool).slice(0, SHOW);
};
  return new Promise((resolve) => {
const backdrop = document.createElement('div');
backdrop.className = 'custom-dialog-backdrop tpk-backdrop';
backdrop.setAttribute('role', 'presentation');
const uid = `tpk-${Date.now()}`;
backdrop.innerHTML = `
<div class="custom-dialog-window tpk" role="dialog" aria-modal="true" aria-labelledby="${uid}-t"${message ? ` aria-describedby="${uid}-d"` : ''}>
<h3 class="custom-dialog-title" id="${uid}-t">${esc(title)}</h3>
${message ? `<p class="custom-dialog-message tpk-msg" id="${uid}-d">${esc(message)}</p>` : ''}
<input type="search" class="stg-sc-input tpk-input" placeholder="Search tools" aria-label="Search tools" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="${uid}-l" aria-autocomplete="list">
<div class="stg-sc-results tpk-list" id="${uid}-l" role="listbox" aria-label="Tools"></div>
<div class="custom-dialog-footer tpk-foot">
<button type="button" class="btn btn-secondary custom-dialog-btn" data-tpk="cancel">Cancel</button>
</div>
</div>`;
document.body.appendChild(backdrop);
    const viewport = window.visualViewport;
    const fitViewport = () => { const bounds = viewportBounds(); backdrop.style.height = `${bounds.height}px`; backdrop.style.top = `${bounds.top}px`; };
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
const input = backdrop.querySelector('.tpk-input');
const list = backdrop.querySelector('.tpk-list');
    const paint = () => {
const q = input.value.trim();
const found = q ? search(q, pool).results.map(r => r.tool).slice(0, SHOW) : starters();
list.innerHTML = found.length
? found.map(t => `<button type="button" class="stg-sc-result" role="option" tabindex="-1" data-id="${esc(t.id)}"><span class="stg-sc-icon" aria-hidden="true">${t.icon}</span><span>${esc(t.name)}</span></button>`).join('')
: `<p class="stg-sc-empty tpk-empty">No tool matches “${esc(q)}”.</p>`;
};
    let offBack = null;
let settled = false;
const close = (result) => {
if (settled) return;
settled = true;
offBack?.(); offBack = null;
window.removeEventListener('keydown', onKey, true);
    viewport?.removeEventListener('resize', fitViewport);
    viewport?.removeEventListener('scroll', fitViewport);
backdrop.classList.remove('is-open');
backdrop.classList.add('is-closing');
setTimeout(() => {
backdrop.remove();
try { before?.focus?.({ preventScroll: true }); } catch { /* gone */ }
resolve(result);
}, 160);
};
    const rows = () => [...list.querySelectorAll('.stg-sc-result')];
function onKey(e) {
if (e.isComposing || e.keyCode === 229) return;
if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
const all = rows();
const i = all.indexOf(document.activeElement);
if (e.key === 'ArrowDown') { e.preventDefault(); (all[i + 1] || all[0])?.focus(); return; }
if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? input : all[i - 1]).focus(); return; }
if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); all[0]?.click(); return; }
if (e.key === 'Tab') {
// Keep focus inside: the field, the tools, Cancel.
const stops = [input, ...all, backdrop.querySelector('[data-tpk="cancel"]')];
const at = stops.indexOf(document.activeElement);
e.preventDefault();
stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
}
}
    input.addEventListener('input', paint);
list.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) close(b.dataset.id); });
backdrop.querySelector('[data-tpk="cancel"]').addEventListener('click', () => close(null));
backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(null); });
window.addEventListener('keydown', onKey, true);
offBack = pushBack(() => { offBack = null; close(null); });
    paint();
requestAnimationFrame(() => backdrop.classList.add('is-open'));
input.focus({ preventScroll: true });
});
}
