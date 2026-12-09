/* ============================================================
   TOOLBOX — Files: Go to Folder

   Like Go > Go to Folder on a Mac: type a path, Tab completes it,
   the list below shows what matches as you type, Enter goes there.
   Paths can be absolute (/Documents/Taxes), start from Home (~/Notes),
   be relative to the open folder (Drafts, ../Images), and use any
   letter case. A path to a file goes to its folder and opens the file.

   The path logic is plain functions (tested on their own); the sheet
   only wires them to an input.
   ============================================================ */

import { pushBack } from './back-stack.js';

const HOME = '/Home';

const clean = (segments) => {
  const out = [];
  for (const s of segments) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return '/' + out.join('/');
};

/**
 * The absolute path a typed path means, before matching letter case.
 * '' is null; '~' is Home; a leading '/' is absolute; anything else is inside `cwd`.
 */
export function resolveGoPath(input, { cwd = '/' } = {}) {
  let text = String(input ?? '').trim().replace(/^["']|["']$/g, '').replace(/\\/g, '/');
  if (!text || text.includes('\0')) return null;
  if (text === '~' || text.startsWith('~/')) text = HOME + text.slice(1);
  const base = text.startsWith('/') ? [] : String(cwd || '/').split('/');
  return clean([...base, ...text.split('/')]);
}

/**
 * Finds the item at `path`, matching each folder name without regard to case.
 * `listDir(dir)` gives a folder's items ({ name, path, isDirectory }). Returns the item, or null.
 */
export function findPath(path, listDir) {
  if (!path) return null;
  if (path === '/') return { path: '/', name: '/', isDirectory: true };
  const segs = path.split('/').filter(Boolean);
  let dir = '/', item = null;
  for (let i = 0; i < segs.length; i++) {
    const kids = listDir(dir) || [];
    item = kids.find((k) => k.name === segs[i]) || kids.find((k) => k.name.toLowerCase() === segs[i].toLowerCase()) || null;
    if (!item || (!item.isDirectory && i < segs.length - 1)) return null;   // only the last part can be a file
    dir = item.path;
  }
  return item;
}

/**
 * What the typed text could become: the items in the folder it names whose names start with
 * the part after the last '/'. Folders first; each with the text that completes to it.
 */
export function goCompletions(input, { cwd = '/', listDir, limit = 8 } = {}) {
  const text = String(input ?? '');
  const cut = text.lastIndexOf('/');
  const typedDir = cut >= 0 ? text.slice(0, cut + 1) : '';
  const partial = (cut >= 0 ? text.slice(cut + 1) : text).toLowerCase();
  if (text === '~') return [{ path: HOME, name: 'Home', isDirectory: true, text: '~/' }];
  const dirPath = typedDir ? resolveGoPath(typedDir, { cwd }) : (cwd || '/');
  const dir = findPath(dirPath, listDir);
  if (!dir?.isDirectory) return [];
  return (listDir(dir.path) || [])
    .filter((k) => k.name.toLowerCase().startsWith(partial) && !k.name.startsWith('.'))
    .sort((a, b) => (b.isDirectory - a.isDirectory) || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((k) => ({ ...k, text: typedDir + k.name + (k.isDirectory ? '/' : '') }));
}

/** The longest start every completion shares, so Tab can fill in as much as is certain. */
export function commonStart(list) {
  if (!list.length) return '';
  let start = list[0].text;
  for (const { text } of list) {
    let i = 0;
    while (i < start.length && i < text.length && start[i].toLowerCase() === text[i].toLowerCase()) i++;
    start = start.slice(0, i);
  }
  return start;
}

/* ---------------- The sheet ---------------- */

const LAST_KEY = 'toolbox_files_goto_last';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FOLDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';

/**
 * Opens Go to Folder. `listDir(path)` lists any folder (the top level '/' lists the places);
 * `go(item)` is called with the found folder or file.
 */
export function openGoToFolder({ cwd = '/', listDir, go }) {
  document.querySelector('.tb-goto')?.remove();
  const returnFocus = document.activeElement;
  let last = '';
  try { last = localStorage.getItem(LAST_KEY) || ''; } catch {}

  const backdrop = document.createElement('div');
  backdrop.className = 'custom-dialog-backdrop tb-goto';
  backdrop.innerHTML = `
    <div class="custom-dialog-window tb-goto-window" role="dialog" aria-modal="true" aria-labelledby="tb-goto-title">
      <div class="custom-dialog-header"><h3 id="tb-goto-title" class="custom-dialog-title">Go to Folder</h3></div>
      <div class="custom-dialog-body">
        <div class="tb-goto-field">
          <input class="tool-input tb-goto-input" type="text" value="${esc(last)}" placeholder="~/Documents" autocomplete="off" autocapitalize="off" spellcheck="false"
            role="combobox" aria-expanded="false" aria-controls="tb-goto-list" aria-autocomplete="list" aria-describedby="tb-goto-hint">
        </div>
        <p class="tb-goto-error" role="alert" hidden></p>
        <ul class="tb-goto-list" id="tb-goto-list" role="listbox" aria-label="Matching folders and files"></ul>
        <p class="tb-goto-hint" id="tb-goto-hint">Type a path such as <code>~/Documents</code>, <code>/Online</code> or <code>../Images</code>. Tab completes it.</p>
      </div>
      <div class="custom-dialog-footer">
        <button type="button" class="btn btn-secondary custom-dialog-btn" data-goto="cancel">Cancel</button>
        <button type="button" class="btn btn-primary custom-dialog-btn" data-goto="go">Go</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('is-open'));

  const input = backdrop.querySelector('.tb-goto-input');
  const list = backdrop.querySelector('.tb-goto-list');
  const error = backdrop.querySelector('.tb-goto-error');
  let matches = [], active = -1;

  const paint = () => {
    matches = goCompletions(input.value, { cwd, listDir });
    if (active >= matches.length) active = -1;
    list.innerHTML = matches.map((m, i) => `<li role="option" id="tb-goto-opt-${i}" class="tb-goto-opt ${i === active ? 'is-active' : ''}" aria-selected="${i === active}" data-i="${i}">${m.isDirectory ? FOLDER : FILE}<span>${esc(m.text)}</span></li>`).join('');
    input.setAttribute('aria-expanded', String(matches.length > 0));
    if (active >= 0) input.setAttribute('aria-activedescendant', `tb-goto-opt-${active}`); else input.removeAttribute('aria-activedescendant');
  };

  let offBack = null, closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    offBack?.(); offBack = null;
    backdrop.classList.remove('is-open');
    backdrop.classList.add('is-closing');
    setTimeout(() => { backdrop.remove(); try { returnFocus?.focus?.(); } catch {} }, 160);
  };
  offBack = pushBack(() => { offBack = null; close(); });

  const submit = () => {
    const typed = active >= 0 ? matches[active].text : input.value;
    const item = findPath(resolveGoPath(typed, { cwd }), listDir);
    if (!item || item.path === '/') {
      error.textContent = `The folder “${typed.trim() || '/'}” can’t be found.`;
      error.hidden = false;
      input.select();
      return;
    }
    try { localStorage.setItem(LAST_KEY, typed.trim()); } catch {}
    close();
    go(item);
  };

  input.addEventListener('input', () => { error.hidden = true; active = -1; paint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!matches.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length + 1) % (matches.length + 1);
      if (active === matches.length) active = -1;
      paint();
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && matches.length) {
      e.preventDefault();
      const next = matches.length === 1 ? matches[0].text : commonStart(matches);
      if (next.length > input.value.length) input.value = next;
      active = -1;
      paint();
    }
  });
  list.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the keyboard up on phones
  list.addEventListener('click', (e) => {
    const opt = e.target.closest('.tb-goto-opt');
    if (!opt) return;
    const m = matches[Number(opt.dataset.i)];
    input.value = m.text;
    active = -1;
    error.hidden = true;
    if (m.isDirectory) { paint(); input.focus(); } else submit();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
    const btn = e.target.closest('[data-goto]');
    if (btn?.dataset.goto === 'cancel') close();
    if (btn?.dataset.goto === 'go') submit();
  });

  paint();
  input.focus();
  input.select();
  return { close };
}
