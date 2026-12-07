// Local writes are durable first; a per-account outbox retries cloud snapshots.
// PostgreSQL owns versions and permissions, R2 owns snapshot bytes.
import { getCurrentUser, getStorageMode, getSupabaseConfig, uploadToSupabaseStorage, resolveStorageDownloadUrl, onAuthChange } from './supabase.js';
import { getToolSettings } from './tool-settings.js';
let connection;
const queues = new Map();
const pendingTimers = new Map();
const enqueues = new Map();
const active = (account, explicit = false) => getCurrentUser()?.id === account && (explicit ? getToolSettings('code-playground').workspaceStorage === 'online' : getStorageMode() === 'supabase');
function db() {
  return connection ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('toolbox_workspace_sync', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('outbox', { keyPath: 'key' }); req.result.createObjectStore('versions'); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => { connection = null; reject(req.error); };
  });
}
async function operation(store, mode, run) {
  const d = await db(), tx = d.transaction(store, mode), req = run(tx.objectStore(store));
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
}
const keyFor = (account, namespace, id) => `${account}:${namespace}:${id}`;
function status(account, state, detail = '') {
  if (getCurrentUser()?.id !== account) return;
  globalThis.window?.dispatchEvent?.(new CustomEvent('toolbox:syncstatus', { detail: { account, state, detail } }));
}
async function request(account, path, { explicit = false, ...options } = {}) {
  if (!active(account,explicit)) throw new Error('The account or save location changed.');
  const config = getSupabaseConfig(), user = getCurrentUser();
  const response = await fetch(`${config.url}/rest/v1/${path}`, { ...options, headers: { apikey: config.anonKey, Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json', ...options.headers }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) { const e = new Error(response.status === 409 ? 'This work changed on another device. Your local work is preserved.' : 'Cloud sync is unavailable. Your local work is preserved.'); e.conflict = response.status === 409; throw e; }
  if (!active(account,explicit)) throw new Error('The account or save location changed.');
  return response.json();
}
let hasPendingOutbox = true;
export async function queueWorkspace(account, namespace, id, title, value, deleted = false, { explicit = false } = {}) {
  if (!active(account,explicit) && !(explicit && getCurrentUser()?.id===account)) return;
  hasPendingOutbox = true;
  const key = keyFor(account, namespace, id);
  const at = value?.at || value?.session?.updatedAt || Date.now();
  const save = (enqueues.get(key) || Promise.resolve()).then(async () => {
    const existing = await operation('outbox', 'readonly', store => store.get(key));
    if (existing?.at > at) return;
    await operation('outbox', 'readwrite', store => store.put({ key, account, namespace, id, title, value, deleted, explicit, at, ticket: crypto.randomUUID() }));
  });
  enqueues.set(key, save);
  await save.finally(() => { if (enqueues.get(key) === save) enqueues.delete(key); });
  status(account, active(account,explicit) ? 'syncing' : 'offline');
  clearTimeout(pendingTimers.get(account));
  pendingTimers.set(account, setTimeout(() => { pendingTimers.delete(account); void flushWorkspace(account); }, 1500));
}
export function flushWorkspace(account = getCurrentUser()?.id) {
  if (!active(account) && !active(account,true)) return Promise.resolve();
  clearTimeout(pendingTimers.get(account)); pendingTimers.delete(account);
  if (queues.has(account)) return queues.get(account);
  const work = (async () => {
    let wrote = false;
    for (;;) {
      const allPending = await operation('outbox', 'readonly', store => store.getAll());
      if (!allPending.length) hasPendingOutbox = false;
      const pending = allPending.filter(row => row.account === account && active(account,row.explicit));
      const conflicts = pending.filter(row => row.conflict);
      const ready = pending.filter(row => !row.conflict);
      if (!ready.length) { if (conflicts.length) status(account, 'conflict', 'Some work changed on another device. Your local work is preserved.'); else if (wrote) status(account, 'saved'); break; }
      for (const row of ready) {
        if (!active(account,row.explicit)) return;
        const version = await operation('versions', 'readonly', store => store.get(row.key)) || 0;
        let address = '';
        if (!row.deleted) {
          const value = row.namespace === 'tool' ? await (await import('./workspace-snapshot.js')).encodeSnapshot(row.value) : row.value;
          const result = await uploadToSupabaseStorage('toolbox-work', `${row.namespace}/${encodeURIComponent(row.id)}/${row.ticket}.json`, new Blob([JSON.stringify(value)], { type: 'application/json' }));
          address = result.url;
        }
        try {
          const saved = await request(account, 'rpc/save_workspace_item', { explicit:row.explicit, method: 'POST', body: JSON.stringify({ p_namespace: row.namespace, p_id: row.id, p_title: row.title, p_object_url: address, p_revision: version, p_deleted: row.deleted }) });
          await operation('versions', 'readwrite', store => store.put(saved.revision, row.key));
          wrote = true;
          // A save arriving during upload must remain queued.
          const latest = await operation('outbox', 'readonly', store => store.get(row.key));
          if (latest?.ticket === row.ticket) await operation('outbox', 'readwrite', store => store.delete(row.key));
        } catch (error) {
          status(account, error.conflict ? 'conflict' : 'offline', error.message);
          if (!error.conflict) throw error;
          const latest = await operation('outbox', 'readonly', store => store.get(row.key));
          if (latest?.ticket === row.ticket) await operation('outbox', 'readwrite', store => store.put({ ...latest, conflict: true }));
        }
      }
    }
  })().catch(error => status(account, error.conflict ? 'conflict' : 'offline', error.message)).finally(() => queues.delete(account));
  queues.set(account, work); return work;
}
export async function pullWorkspace(account, namespace, id = null, { prefix = null, explicit = false } = {}) {
  if (!active(account,explicit)) return [];
  await flushWorkspace(account);
  const pending = new Set((await operation('outbox', 'readonly', store => store.getAll())).map(row => row.key));
  const rows = await request(account, `workspace_items?namespace=eq.${encodeURIComponent(namespace)}${id ? `&id=eq.${encodeURIComponent(id)}` : prefix ? `&id=like.${encodeURIComponent(prefix)}*` : ''}&order=updated_at.desc&limit=200`,{explicit});
  const result = [];
  for (const row of rows) {
    const key = keyFor(account, namespace, row.id);
    if (pending.has(key)) continue;
    if (row.deleted) { result.push({ id: row.id, deleted: true }); }
    else {
      // Study files require a live grant, not a bearer-free signed URL.
      const response = namespace === 'study'
        ? await fetch(row.object_url, { headers: { Authorization: `Bearer ${getCurrentUser()?.token}` }, cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) })
        : await fetch(await resolveStorageDownloadUrl(row.object_url), { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Saved work could not be downloaded.');
      result.push({ id: row.id, value: await response.json() });
    }
    if (!active(account,explicit)) return [];
    await operation('versions', 'readwrite', store => store.put(row.revision, key));
  }
  return result;
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('online', () => { hasPendingOutbox = true; void flushWorkspace(); });
  window.addEventListener('toolbox:storagemodechange', () => { hasPendingOutbox = true; void flushWorkspace(); });
  window.addEventListener('toolbox:toolsettings', e => { if (e.detail?.id === 'code-playground') { hasPendingOutbox = true; void flushWorkspace(); } });
  onAuthChange(() => { hasPendingOutbox = true; void flushWorkspace(); });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && hasPendingOutbox) void flushWorkspace();
    });
  }
  setInterval(() => {
    if (globalThis.document?.hidden || !hasPendingOutbox) return;
    void flushWorkspace();
  }, 60_000).unref?.();
}
