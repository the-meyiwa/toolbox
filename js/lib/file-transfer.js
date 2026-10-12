// One transfer state follows a file across rerenders and file surfaces.
const transfers = new Map();
let observer;
let paintFrame = null;
const painted = new WeakMap();
const bytesLabel = bytes => { const units = ['B', 'KB', 'MB', 'GB']; let value = bytes, unit = 0; while (value >= 1024 && unit < 3) { value /= 1024; unit++; } return `${unit ? value.toFixed(1) : value} ${units[unit]}`; };
const notify = () => globalThis.window?.dispatchEvent?.(new CustomEvent('toolbox:filetransfers'));
export function pendingFiles(directory, storage) {
  return [...transfers.values()].filter(t => t.pending && t.file?.parentPath === directory && t.file.storage === storage).map(t => t.file);
}
export function transferForPath(path) { return [...transfers.values()].find(t => t.path === path); }
export function ringMarkup(t) {
  if (!t) return '';
  const percent = t.total > 0 ? Math.min(100, Math.round(t.loaded / t.total * 100)) : null;
  const label = t.state === 'error' ? 'Transfer failed' : t.state === 'done' ? 'Complete' : `${t.label}${percent === null ? '' : ` · ${percent}%`}`;
  const tooltip = label + (t.state === 'active' && t.loaded > 0 ? ` · ${bytesLabel(t.loaded)}${t.total > 0 ? ` of ${bytesLabel(t.total)}` : ' received'}` : '');
  return `<span class="tb-transfer-ring" data-transfer-id="${t.id}" data-tone="${t.tone}" data-state="${t.state}" ${percent === null && t.state === 'active' ? 'data-indeterminate="true"' : ''} role="progressbar" aria-label="${label.replace(/[&<>"']/g, '')}" aria-valuemin="0" aria-valuemax="100" ${percent === null ? '' : `aria-valuenow="${percent}"`} title="${tooltip.replace(/[&<>"']/g, '')}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="tb-transfer-track" cx="18" cy="18" r="15.5"/><circle class="tb-transfer-value" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${percent ?? 24} 100"/></svg><span class="tb-transfer-mark">${t.state === 'error' ? '!' : t.state === 'done' ? '✓' : ''}</span></span>`;
}
function paint() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-transfer-id]').forEach(el => { if (!transfers.has(el.dataset.transferId)) el.remove(); });
  const surfaces = [...document.querySelectorAll('[data-path], [data-tb-file], [data-transfer-key]')];
  for (const t of transfers.values()) {
    const roots = surfaces.filter(el => (t.path && el.dataset.path === t.path) || (t.sourcePath && el.dataset.path === t.sourcePath) || (t.refId && el.dataset.tbFile === t.refId) || (t.key && el.dataset.transferKey === t.key));
    const hosts = new Set();
    for (const root of roots) {
      const host = root.querySelector('.sv-grid-transfer, .sv-item-icon, .msx-file-icon, .ml-att-icon, .ast-file-icon, .ast-file-thumb') || root;
      if (hosts.has(host)) continue;
      hosts.add(host);
      host.classList.add('tb-transfer-host');
      const old = host.querySelector(`[data-transfer-id="${t.id}"]`);
      const markup = ringMarkup(t);
      if (old && painted.get(old) === markup) continue;
      if (old) {
        // Preserve the progress node and its indeterminate animation between chunks.
        const template = document.createElement('template'); template.innerHTML = markup;
        const next = template.content.firstElementChild;
        for (const name of ['data-state', 'data-indeterminate', 'aria-label', 'aria-valuenow', 'title']) {
          if (next.hasAttribute(name)) old.setAttribute(name, next.getAttribute(name)); else old.removeAttribute(name);
        }
        old.querySelector('.tb-transfer-value').setAttribute('stroke-dasharray', next.querySelector('.tb-transfer-value').getAttribute('stroke-dasharray'));
        const mark = old.querySelector('.tb-transfer-mark'), text = next.querySelector('.tb-transfer-mark').textContent;
        if (mark.textContent !== text) mark.textContent = text;
      } else host.insertAdjacentHTML('beforeend', markup);
      painted.set(old || host.querySelector(`[data-transfer-id="${t.id}"]`), markup);
    }
  }
}
function schedulePaint() {
  if (typeof document === 'undefined' || paintFrame !== null) return;
  paintFrame = requestAnimationFrame(() => { paintFrame = null; paint(); });
}
export function beginTransfer({ path, sourcePath, refId, key, file, tone = 'local', label = 'Transferring', pending = false } = {}) {
  const t = { id: `transfer-${crypto.randomUUID()}`, path, sourcePath, refId, key, file, tone, label, pending, state: 'active', loaded: 0, total: 0 };
  transfers.set(t.id, t);
  if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && !observer) {
    observer = new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes].some(node => node.nodeType === 1 && !node.closest('.tb-transfer-ring') && (node.matches('[data-path], [data-tb-file], [data-transfer-key]') || node.querySelector('[data-path], [data-tb-file], [data-transfer-key]'))))) schedulePaint();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  notify(); paint();
  const finish = state => {
    t.state = state; t.pending = state === 'error' && t.pending;
    t.loaded = t.total = 1; notify(); paint();
    const timer = setTimeout(() => { transfers.delete(t.id); notify(); paint(); if (!transfers.size) { observer?.disconnect(); observer = null; } }, state === 'error' ? 8000 : 1200); timer.unref?.();
  };
  return { update(loaded, total) { t.loaded = loaded; t.total = total; schedulePaint(); }, processing(label) { t.label = label || t.label; t.total = 0; schedulePaint(); }, complete() { finish('done'); }, fail() { finish('error'); }, state: t };
}
export async function responseBlob(response, onProgress) {
  if (!response.ok) throw new Error(`Download failed (${response.status}).`);
  if (!onProgress || !response.body?.getReader) return response.blob();
  const reader = response.body.getReader(), chunks = [];
  const total = Number(response.headers.get('Content-Length')) || 0;
  let loaded = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); loaded += value.byteLength; onProgress(loaded, total); } }
  catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  return new Blob(chunks, { type: response.headers.get('Content-Type') || 'application/octet-stream' });
}
