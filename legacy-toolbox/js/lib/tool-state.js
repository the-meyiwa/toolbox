/* ============================================================
   TOOLBOX — Tools keep your work

   Leave a tool and come back (or reload, or come back tomorrow) and
   it is as you left it: what you typed, the options you picked, the
   tab you were on, the file you opened and the result it gave.
   Settings → General → Keep work in tools turns it off (and clears
   what was kept).

   It works for every tool without the tool knowing:
     - fields (inputs, text areas, selects, editable text) are saved
       as they change and put back, with the same input/change events
       a person would cause, so the tool recomputes its result;
     - the selected tab (role="tab") is clicked back;
     - files chosen or dropped are kept (IndexedDB, size-capped) and
       handed back the way Files hands a file to a tool;
     - a plain result panel (.tool-output with no controls in it) is
       put back if the tool did not produce it again by itself.
   A tool can do better by exporting getState() / setState(state), or
   opt out with `persist: false`.

   Kept per account, on this device only.
   ============================================================ */

import { getSetting } from './settings.js';
import { getCurrentUser } from './supabase.js';
import { TOOL_MERGES } from '../registry/merges.js';

const DB = 'toolbox_tool_state';
const STORE = 'tools';
const MAX_TOOLS = 60;
const MAX_FIELD = 400_000;            // characters in one field
const MAX_FILE = 25 * 1024 * 1024;    // bytes in one file
const MAX_FILES = 40 * 1024 * 1024;   // bytes of files per tool

// Tools that keep their own work already (conversations, projects, notes, the graph), or where
// putting old values back would be wrong (sending mail, admin, live sharing).
export const OWN_STATE = new Set([
  'assistant', 'mind', 'code-playground', 'notes', 'study', 'calendar', 'automations', 'mail', 'messaging', 'music',
  'file-drop', 'toolbox-admin', 'study-admin', 'browser', 'concrete-estimator', 'chess', 'code-tutor',
]);
const SKIP_TYPES = new Set(['password', 'hidden', 'file', 'submit', 'button', 'reset', 'image']);

export const enabled = () => getSetting('keepToolWork') !== false;
const scope = () => getCurrentUser()?.id || 'anon';
const keyFor = (toolId) => `${scope()}:${toolId}`;

/* ---------------- storage ---------------- */

let dbp = null;
function db() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('No IndexedDB'));
  return (dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  }));
}
const wait = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function get(key) {
  let local;
  try {
    const d = await db();
    local = await wait(d.transaction(STORE).objectStore(STORE).get(key));
  } catch { /* ignore local db error */ }
  const account = getCurrentUser()?.id;
  let cloud;
  if (account && key.startsWith(`${account}:`)) {
    try {
      const pullPromise = (async () => {
        const { pullWorkspace } = await import('./workspace-sync.js');
        const row = (await pullWorkspace(account, 'tool', key.slice(account.length + 1)))[0];
        if (row && getCurrentUser()?.id === account) {
          return row.deleted ? null : (await import('./workspace-snapshot.js')).decodeSnapshot(row.value);
        }
        return undefined;
      })();
      cloud = await Promise.race([
        pullPromise,
        new Promise((resolve) => setTimeout(() => resolve(undefined), 700)),
      ]);
    } catch { /* Restore local work when cloud is unavailable. */ }
  }
  if (cloud !== undefined) {
    const localAt = Number(local?.at || 0);
    const cloudAt = Number(cloud?.at || 0);
    // Never overwrite newer local work with stale or older cloud snapshots.
    if (local && (cloud === null ? localAt > 0 : localAt > cloudAt)) {
      return local;
    }
    try {
      const d = await db(), tx = d.transaction(STORE, 'readwrite');
      if (cloud === null) tx.objectStore(STORE).delete(key); else tx.objectStore(STORE).put(cloud, key);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    } catch { /* best effort */ }
    return cloud;
  }
  return local;
}
async function put(key, value) {
  const d = await db();
  const tx = d.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(value, key);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  const account = getCurrentUser()?.id;
  if (account && key.startsWith(`${account}:`)) {
    void (async () => {
      const { queueWorkspace } = await import('./workspace-sync.js');
      await queueWorkspace(account, 'tool', key.slice(account.length + 1), key.slice(account.length + 1), value);
    })().catch(() => {});
  }
}
async function del(key) { const d = await db(); const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); return new Promise(r => { tx.oncomplete = r; tx.onerror = r; }); }
async function prune() {
  try {
    const d = await db();
    const all = await wait(d.transaction(STORE).objectStore(STORE).getAll());
    const keys = await wait(d.transaction(STORE).objectStore(STORE).getAllKeys());
    const order = keys.map((k, i) => [k, all[i]?.at || 0]).sort((a, b) => b[1] - a[1]);
    for (const [k] of order.slice(MAX_TOOLS)) await del(k);
  } catch { /* best effort */ }
}

/** Forget every tool's kept work (all accounts on this device when `everyone`). */
export async function clearToolState(everyone = false) {
  try {
    const d = await db();
    if (everyone) { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); return new Promise(r => { tx.oncomplete = r; tx.onerror = r; }); }
    const keys = await wait(d.transaction(STORE).objectStore(STORE).getAllKeys());
    for (const k of keys) if (String(k).startsWith(scope() + ':')) await forgetTool(String(k).slice(scope().length + 1));
  } catch { /* nothing kept */ }
}
export const forgetTool = async (toolId) => {
  const account = getCurrentUser()?.id;
  await del(keyFor(toolId)).catch(() => {});
  if (account) {
    const { queueWorkspace } = await import('./workspace-sync.js');
    await queueWorkspace(account, 'tool', toolId, toolId, null, true);
  }
};

// "Start fresh": the open session must not save on its way out, and the next one must not restore.
const fresh = new Set();
export async function startFresh(toolId) {
  fresh.add(toolId);
  await forgetTool(toolId);
  window.dispatchEvent(new CustomEvent('toolbox:reopen-tool', { detail: { id: toolId } }));
}

/* ---------------- reading the page ---------------- */

const persistable = (el) => {
  if (el.closest('[data-no-persist]')) return false;
  if (el.isContentEditable) return el.getAttribute('contenteditable') !== 'false' && !el.parentElement?.closest('[contenteditable="true"]');
  if (el.tagName === 'INPUT') return !SKIP_TYPES.has((el.type || 'text').toLowerCase()) && el.autocomplete !== 'one-time-code' && !/cc-number|cc-csc|current-password|new-password/.test(el.autocomplete || '');
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
};
const FIELDS = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

/** A stable name for an element inside the tool: its id, its name (and which one), or where it sits. */
export function fieldKey(el, root) {
  const tag = el.tagName.toLowerCase();
  const type = tag === 'input' ? (el.type || 'text') : '';
  if (el.id && !/^[0-9a-f-]{16,}$|^\d+$/.test(el.id)) return `#${el.id}`;
  if (el.name) {
    if (type === 'radio') return `@${el.name}`;
    const same = [...root.querySelectorAll(`${tag}[name="${CSS.escape(el.name)}"]`)];
    return `@${el.name}:${same.indexOf(el)}`;
  }
  const label = el.getAttribute('aria-label') || el.dataset?.key || el.dataset?.field || el.dataset?.name;
  if (label) {
    const same = [...root.querySelectorAll(FIELDS)].filter(x => (x.getAttribute('aria-label') || x.dataset?.key || x.dataset?.field || x.dataset?.name) === label);
    return `~${tag}${type}:${label}:${same.indexOf(el)}`;
  }
  const path = [];
  for (let n = el; n && n !== root; n = n.parentElement) {
    let i = 0;
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
    path.unshift(`${n.tagName.toLowerCase()}${i ? `:${i}` : ''}`);
  }
  return `/${path.join('/')}`;
}

function readFields(root) {
  const out = [];
  for (const el of root.querySelectorAll(FIELDS)) {
    if (!persistable(el)) continue;
    const key = fieldKey(el, root);
    if (el.isContentEditable) { const html = el.innerHTML; if (html.length <= MAX_FIELD) out.push({ key, kind: 'html', value: html }); continue; }
    const type = el.tagName === 'INPUT' ? (el.type || 'text').toLowerCase() : el.tagName.toLowerCase();
    if (type === 'radio') { if (el.checked) out.push({ key, kind: 'radio', value: el.value }); continue; }
    if (type === 'checkbox') { out.push({ key, kind: 'check', value: !!el.checked }); continue; }
    if (type === 'select' && el.multiple) { out.push({ key, kind: 'multi', value: [...el.selectedOptions].map(o => o.value) }); continue; }
    const value = String(el.value ?? '');
    if (value.length > MAX_FIELD) continue;
    out.push({ key, kind: type === 'select' ? 'select' : 'value', value, readOnly: !!el.readOnly });
  }
  return out;
}
function readTabs(root) {
  return [...root.querySelectorAll('[role="tab"][aria-selected="true"]')].map(t => ({ key: fieldKey(t, root), text: t.textContent.trim().slice(0, 60) }));
}
/** Result panels that are plain to look at (no controls, no live images): safe to put back as they were. */
function readOutputs(root) {
  const out = [];
  for (const el of root.querySelectorAll('.tool-output')) {
    if (el.closest('[data-no-persist]') || el.querySelector('button, input, textarea, select, canvas, video, audio, iframe, a[href^="blob:"], img[src^="blob:"]')) continue;
    const html = el.innerHTML.trim();
    if (!html || html.length > MAX_FIELD) continue;
    out.push({ key: fieldKey(el, root), html });
  }
  return out;
}

/* ---------------- putting it back ---------------- */

/** Kept HTML goes back without anything that could run (it came from this page, but be safe). */
function clean(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  for (const bad of t.content.querySelectorAll('script, iframe, object, embed, link, meta, style, base, form')) bad.remove();
  for (const el of t.content.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src|xlink:href|action|formaction)$/i.test(a.name) && /^\s*(javascript|data:text\/html)/i.test(a.value))) el.removeAttribute(a.name);
    }
  }
  return t.innerHTML;
}

const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
const settle = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 40)));

function findField(root, key, kind, value) {
  if (key.startsWith('@') && kind === 'radio') {
    const name = key.slice(1);
    return [...root.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`)].find(r => r.value === value) || null;
  }
  for (const el of root.querySelectorAll(FIELDS)) if (persistable(el) && fieldKey(el, root) === key) return el;
  return null;
}

function applyField(el, f) {
  if (f.kind === 'html') { if (el.innerHTML === f.value) return false; el.innerHTML = clean(f.value); fire(el, 'input'); return true; }
  if (f.kind === 'radio') { if (el.checked) return false; el.checked = true; fire(el, 'input'); fire(el, 'change'); return true; }
  if (f.kind === 'check') { if (el.checked === f.value) return false; el.checked = f.value; fire(el, 'input'); fire(el, 'change'); return true; }
  if (f.kind === 'multi') { let changed = false; for (const o of el.options) { const on = f.value.includes(o.value); if (o.selected !== on) { o.selected = on; changed = true; } } if (changed) fire(el, 'change'); return changed; }
  if (f.kind === 'select') { if (el.value === f.value || ![...el.options].some(o => o.value === f.value)) return false; el.value = f.value; fire(el, 'input'); fire(el, 'change'); return true; }
  if (el.value === f.value) return false;
  if (el.type === 'range' || el.type === 'number' || el.type === 'date' || el.type === 'time' || el.type === 'color') { el.value = f.value; if (el.value !== f.value && f.value !== '') return false; }
  else el.value = f.value;
  if (!f.readOnly) { fire(el, 'input'); fire(el, 'change'); }
  return true;
}

async function applyState(root, state, { instance } = {}) {
  let restored = false;
  // Tabs first: they decide which fields exist.
  for (const t of state.tabs || []) {
    const tab = [...root.querySelectorAll('[role="tab"]')].find(x => fieldKey(x, root) === t.key) || [...root.querySelectorAll('[role="tab"]')].find(x => x.textContent.trim().slice(0, 60) === t.text);
    if (tab && tab.getAttribute('aria-selected') !== 'true') { tab.click(); restored = true; await settle(); }
  }
  // Fields: selects and switches first (they change the form), then the text. A few passes, because
  // a change can add fields of its own. Edited documents (contenteditable) wait until after the file
  // is back, so the file does not overwrite the edits made to it.
  const order = { select: 0, radio: 1, check: 1, multi: 1, value: 2, html: 3 };
  const fields = [...(state.fields || [])].sort((a, b) => order[a.kind] - order[b.kind]);
  const applyFields = async (list, passes = 3) => {
    const done = new Set();
    for (let pass = 0; pass < passes; pass++) {
      let any = false;
      for (const f of list) {
        const id = f.key + '|' + f.kind + '|' + (f.kind === 'radio' ? f.value : '');
        if (done.has(id)) continue;
        const el = findField(root, f.key, f.kind, f.value);
        if (!el) continue;
        done.add(id);
        try { if (applyField(el, f)) { any = true; restored = true; } } catch { /* a field that refuses a value keeps its own */ }
      }
      if (!any && pass > 0) break;
      await settle();
    }
  };
  await applyFields(fields.filter(f => f.kind !== 'html'));
  // Files.
  if (state.files?.length) {
    try {
      const { giveToTool } = await import('./interop.js');
      const input = root.querySelector('input[type="file"]');
      if (input && state.files.length > 1 && input.multiple && typeof DataTransfer === 'function') {
        const dt = new DataTransfer();
        for (const f of state.files) dt.items.add(new File([f.blob], f.name, { type: f.type || f.blob.type, lastModified: f.lastModified || Date.now() }));
        input.files = dt.files; fire(input, 'change'); restored = true;
      } else {
        const f = state.files[0];
        const kind = kindOf(f);
        const text = kind === 'text' && f.size < 2_000_000 ? await f.blob.text().catch(() => undefined) : undefined;
        const ok = await giveToTool(instance, root, { name: f.name, blob: f.blob, mime: f.type, type: f.type, kind, text, restored: true });
        if (ok) restored = true;
      }
      await settle(); await settle();
    } catch { /* the tool did not take the file back */ }
  }
  // Then the edits: documents, and anything the file put back to its own values.
  if (state.files?.length || fields.some(f => f.kind === 'html')) await applyFields(fields, 2);
  // Plain results the tool did not make again.
  for (const o of state.outputs || []) {
    const el = [...root.querySelectorAll('.tool-output')].find(x => fieldKey(x, root) === o.key);
    if (el && !el.textContent.trim() && !el.querySelector('img, svg, canvas, table')) { el.innerHTML = clean(o.html); restored = true; }
  }
  return restored;
}
const kindOf = (f) => (/^image\//.test(f.type) ? 'image' : /^audio\//.test(f.type) ? 'audio' : /^video\//.test(f.type) ? 'video' : /pdf$/.test(f.type) ? 'pdf' : /^text\/|json|csv|xml/.test(f.type) ? 'text' : 'file');

/* ---------------- the session for one open tool ---------------- */

/**
 * Starts keeping the work of the tool that was just rendered into `root`.
 * Returns { restored: Promise<boolean>, detach() } — detach() saves one last time and stops.
 *   skipRestore   true when the tool was opened with something to work on (a file handed over,
 *                 a link with its own parameters): that wins over yesterday's work.
 */
export function keepToolWork({ toolId, root, instance, skipRestore = false, mergedFrom = null }) {
  const off = { restored: Promise.resolve(false), detach() {} };
  if (!toolId || !root || OWN_STATE.has(toolId) || instance?.persist === false || !enabled()) return off;
  const key = keyFor(toolId);
  let files = [];
  const wasFresh = fresh.has(toolId);
  let timer = null, firstChange = 0, alive = true, ready = false;

  const snapshot = () => {
    const scrolls = [root,root.parentElement,...root.querySelectorAll('[id]')].filter(el=>el&&(el.scrollTop||el.scrollLeft)).slice(0,24).map(el=>({key:el===root?'@root':el===root.parentElement?'@parent':el.id,top:el.scrollTop,left:el.scrollLeft}));
    const state = { v: 1, at: Date.now(), fields: readFields(root), tabs: readTabs(root), outputs: readOutputs(root), files, scrolls };
    if (typeof instance?.getState === 'function') { try { state.custom = instance.getState(); } catch { /* tool state not serialisable */ } }
    return state;
  };
  const save = () => {
    clearTimeout(timer); timer = null; firstChange = 0;
    if (!alive || !ready || !enabled() || fresh.has(toolId)) return;
    const state = snapshot();
    put(key, state).catch(() => {});
  };
  // Save soon after a change, and at least every few seconds while someone keeps typing.
  const later = (ms = 500) => {
    if (!ready) return;
    const now = Date.now();
    firstChange ||= now;
    clearTimeout(timer);
    timer = setTimeout(save, now - firstChange > 4000 ? 0 : ms);
  };

  const onInput = (e) => { if (e.target?.matches?.(FIELDS) || e.target?.isContentEditable) later(); };
  const onFile = async (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'file' || !input.files?.length) return;
    takeFiles([...input.files]);
  };
  const onDrop = (e) => { const list = [...(e.dataTransfer?.files || [])]; if (list.length) takeFiles(list); };
  function takeFiles(list) {
    let total = 0;
    files = [];
    for (const f of list) {
      if (f.size > MAX_FILE || total + f.size > MAX_FILES) continue;
      total += f.size;
      files.push({ name: f.name, type: f.type, size: f.size, lastModified: f.lastModified, blob: f });
    }
    later(800);
  }
  // A tool's own Clear / Reset empties it: what was kept of its files goes too.
  const onClick = (e) => {
    const b = e.target?.closest?.('button, [role="button"]');
    if (!b || !root.contains(b)) return;
    const label = `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`.trim();
    if (/^(clear|reset|start (over|fresh|again)|remove all|clear all|discard|new)\b/i.test(label)) { files = []; later(300); }
  };
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => later(1200)) : null;
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };

  root.addEventListener('input', onInput, true);
  const onScroll = () => later(600);
  root.addEventListener('scroll', onScroll, true);
  root.parentElement?.addEventListener('scroll', onScroll);
  root.addEventListener('change', onInput, true);
  root.addEventListener('change', onFile, true);
  root.addEventListener('drop', onDrop, true);
  root.addEventListener('click', onClick, true);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);

  const restored = (async () => {
    let ok = false;
    try {
      const legacy = TOOL_MERGES[mergedFrom]?.target === toolId;
      if ((!skipRestore || legacy) && !wasFresh) {
        let state = await get(legacy ? keyFor(mergedFrom) : key);
        if (legacy && state) {
          const input = root.querySelector('textarea,input[type="text"]');
          const old = (state.fields || []).find(f => ['#sl-input','#rd-input','#jf-input','#csv-input'].includes(f.key));
          // Keep old drafts untouched. Restore their input into the merged
          // tool while its URL preset supplies the equivalent operation.
          state = { ...state, fields: input && old ? [{ ...old, key: fieldKey(input,root) }] : [], tabs: [], outputs: [], custom: null };
        }
        if (state && alive) {
          files = state.files || [];
          await whenFieldsAppear(root);
          if (!alive) return false;
          if (state.custom != null && typeof instance?.setState === 'function') { try { await instance.setState(state.custom); ok = true; } catch { /* keep going with the fields */ } }
          ok = (await applyState(root, state, { instance })) || ok;
          for (const scroll of state.scrolls || []) {
            const el = scroll.key === '@root' ? root : scroll.key === '@parent' ? root.parentElement : root.querySelector(`#${CSS.escape(scroll.key)}`);
            if (el && Number.isFinite(scroll.top) && Number.isFinite(scroll.left)) { el.scrollTop=scroll.top; el.scrollLeft=scroll.left; }
          }
        }
      }
    } catch { /* nothing kept, or storage unavailable */ }
    if (wasFresh) fresh.delete(toolId);
    if (alive) {
      ready = true;
      mo?.observe(root, { childList: true, subtree: true, characterData: true });
    }
    return ok;
  })();

  return {
    restored,
    detach() {
      if (!alive) return;
      if (ready) save();
      alive = false;
      clearTimeout(timer);
      mo?.disconnect();
      root.removeEventListener('input', onInput, true);
      root.removeEventListener('scroll', onScroll, true);
      root.parentElement?.removeEventListener('scroll', onScroll);
      root.removeEventListener('change', onInput, true);
      root.removeEventListener('change', onFile, true);
      root.removeEventListener('drop', onDrop, true);
      root.removeEventListener('click', onClick, true);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
      prune();
    },
  };
}

/** Tools often draw their form a moment after render resolves; wait for it (briefly). */
function whenFieldsAppear(root, ms = 1500) {
  if (root.querySelector(FIELDS)) return settle();
  return new Promise((resolve) => {
    const mo = new MutationObserver(() => { if (root.querySelector(FIELDS)) { mo.disconnect(); clearTimeout(t); settle().then(resolve); } });
    const t = setTimeout(() => { mo.disconnect(); resolve(); }, ms);
    mo.observe(root, { childList: true, subtree: true });
  });
}
