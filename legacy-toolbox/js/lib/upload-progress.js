import { getFileTypeIcon } from './file-icons.js';
import { beginTransfer } from './file-transfer.js';
const watchers = new WeakMap();
export function reportFileProgress(file, loaded, total) { watchers.get(file)?.(loaded, total); }
export function readBlob(file, kind = 'arrayBuffer', onProgress) {
  if (typeof FileReader === 'undefined') return kind === 'text' ? file.text() : file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onprogress = e => { reportFileProgress(file, e.loaded, e.total || file.size); onProgress?.(e.loaded, e.total || file.size); };
    r.onerror = () => reject(r.error || new Error('Could not read file'));
    r.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    r.onload = () => { reportFileProgress(file, file.size, file.size); resolve(r.result); };
    kind === 'text' ? r.readAsText(file) : r.readAsArrayBuffer(file);
  });
}
// Compact file chips stay in the accepting surface; never an overlay.
export function uploadProgress(label, files = [], { target, tone = 'local', silent = false } = {}) {
  const rows = new Map(); let current;
  const host = !silent && typeof document !== 'undefined' ? target || document.querySelector('.tool-content, #tool-viewport, main') : null;
  const group = host ? document.createElement('div') : null;
  if (group) {
    group.className = 'tb-transfer-files'; group.setAttribute('aria-label', label);
    for (const file of files) {
      const chip = document.createElement('span'), key = crypto.randomUUID();
      chip.className = 'tb-transfer-file'; chip.dataset.transferKey = key;
      const glyph = document.createElement('span'); glyph.className = 'ast-file-icon'; glyph.innerHTML = getFileTypeIcon(file.name || 'file', null, 24);
      const name = document.createElement('span'); name.textContent = file.name || 'File';
      chip.append(glyph, name); group.append(chip);
      rows.set(file, { chip, key });
    }
    host.append(group); host.hidden = false;
    for (const [file, row] of rows) row.transfer = beginTransfer({ key: row.key, tone, label: `Preparing ${file.name || 'file'}` });
  }
  const release = () => { if (current) watchers.delete(current); current = null; };
  return {
    start(file) { release(); current = file; watchers.set(file, (loaded, total) => rows.get(file)?.transfer?.update(loaded, total)); },
    update(loaded, total) { rows.get(current || files[0])?.transfer?.update(loaded, total); },
    processing(text) { rows.get(current || files[0])?.transfer?.processing(text); },
    complete(file) { rows.get(file)?.transfer?.complete(); rows.get(file)?.chip?.remove(); if (current === file) release(); },
    fail() { rows.get(current)?.transfer?.fail(); release(); },
    finish() { release(); for (const row of rows.values()) if (row.transfer?.state.state === 'active') row.transfer.fail(); const timer = setTimeout(() => group?.remove(), 1600); timer.unref?.(); }
  };
}
