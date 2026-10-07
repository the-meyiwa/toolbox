import { getCurrentUser } from '../supabase.js';

let database;
const pendingRecovery = new Map();
export const draftOwner = () => { const id = getCurrentUser()?.id; return id ? `user:${id}` : 'anonymous'; };
async function db() {
  if (!globalThis.indexedDB) throw new Error('Local project storage is unavailable. Save a project file to keep your edit.');
  database ??= new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open('toolbox-video-editor', 2);
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains('draft') ? request.transaction.objectStore('draft') : request.result.createObjectStore('draft');
      if (!store.indexNames.contains('owner')) store.createIndex('owner', 'owner');
    };
    request.onblocked = () => { blocked = true; database = null; reject(new Error('Close older Video Editor tabs, then reopen this editor to enable safe draft saving.')); };
    request.onsuccess = () => { const connection = request.result; if (blocked) { connection.close(); return; } connection.onversionchange = () => { connection.close(); database = null; }; resolve(connection); };
    request.onerror = () => { database = null; reject(request.error); };
  });
  return database;
}
/** One session per editor. IndexedDB serializes competing read/write transactions. */
export function createDraftSession() {
  const owner = draftOwner(), key = `current:${owner}`;
  const recoveryKey = `recovery:${owner}:${crypto.randomUUID()}`;
  let revision = null, queue = Promise.resolve();
  const checkOwner = () => {
    if (draftOwner() !== owner) throw Object.assign(new Error('Your account changed. Reopen Video Editor before saving.'), { code: 'DRAFT_ACCOUNT_CHANGED' });
  };
  const run = async (action, value, savedAt) => {
    checkOwner(); const connection = await db(); checkOwner();
    return new Promise((resolve, reject) => {
      const tx = connection.transaction('draft', action === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('draft');
      let result, nextRevision, error;
      const request = action === 'get' ? store.index('owner').getAll(owner) : store.get(key);
      request.onsuccess = () => {
        try {
          checkOwner();
          const stored = action === 'get' ? request.result.find(record => record?.owner === owner && record?.kind !== 'recovery') : request.result;
          const currentRevision = stored?.revision || 0;
          if (action === 'get') {
            const recoveries = request.result.filter(record => record?.owner === owner && record.kind === 'recovery');
            const latest = [...recoveries, stored].filter(Boolean).sort((a, b) => b.savedAt - a.savedAt)[0];
            result = pendingRecovery.get(owner)?.snapshot || latest?.snapshot; nextRevision = currentRevision; return;
          }
          if (revision === null || revision !== currentRevision) throw Object.assign(new Error('Another editor saved a newer draft. Your edit is still open; download a project to keep your version, then reopen the editor.'), { code: 'DRAFT_CONFLICT' });
          nextRevision = currentRevision + 1;
          store.put({ owner, revision: nextRevision, snapshot: value, savedAt }, key);
          store.delete(recoveryKey);
          result = value;
        } catch (cause) { error = cause; tx.abort(); }
      };
      tx.oncomplete = () => { revision = nextRevision; if (action === 'put' && draftOwner() === owner) pendingRecovery.delete(owner); resolve(result); };
      tx.onerror = () => reject(error || tx.error);
      tx.onabort = () => reject(error || tx.error || new Error('Local save was interrupted.'));
    });
  };
  return { owner,
    async legacyAvailable() {
      checkOwner(); const connection = await db(); checkOwner();
      return new Promise((resolve, reject) => {
        const tx = connection.transaction('draft', 'readonly'), request = tx.objectStore('draft').get('current');
        let available = false;
        request.onsuccess = () => { available = !!request.result && (!request.result.claimedOwner || request.result.claimedOwner === owner); };
        tx.oncomplete = () => { try { checkOwner(); resolve(available); } catch (error) { reject(error); } };
        tx.onerror = () => reject(tx.error);
      });
    },
    /** Called only after the person explicitly confirms this older device project is theirs. */
    async claimLegacy() {
      checkOwner(); const connection = await db(); checkOwner();
      return new Promise((resolve, reject) => {
        const tx = connection.transaction('draft', 'readwrite'), store = tx.objectStore('draft'), request = store.get('current');
        let snapshot, error;
        request.onsuccess = () => {
          try {
            checkOwner(); const legacy = request.result;
            if (!legacy || (legacy.claimedOwner && legacy.claimedOwner !== owner)) throw new Error('This older project is unavailable for this account.');
            snapshot = legacy.snapshot || legacy;
            store.put({ owner, kind: 'recovery', snapshot, savedAt: Date.now() }, `legacy-recovery:${owner}`);
            store.put({ ...legacy, claimedOwner: owner }, 'current');
          } catch (cause) { error = cause; tx.abort(); }
        };
        tx.oncomplete = () => resolve(snapshot);
        tx.onerror = tx.onabort = () => reject(error || tx.error || new Error('Legacy recovery was interrupted.'));
      });
    },
    async preserveOnAccountChange(snapshot) {
      if (draftOwner() === owner) return;
      const pending = { snapshot, savedAt: Date.now() };
      pendingRecovery.set(owner, pending);
      const connection = await db();
      await new Promise((resolve, reject) => {
        const tx = connection.transaction('draft', 'readwrite');
        tx.objectStore('draft').put({ owner, kind: 'recovery', ...pending }, recoveryKey);
        tx.oncomplete = () => { if (pendingRecovery.get(owner) === pending) pendingRecovery.delete(owner); resolve(); }; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
    },
    draft(action, value) {
      if (!['get', 'put'].includes(action)) return Promise.reject(new Error('Unknown draft action.'));
      const savedAt = Date.now();
      const next = queue.then(() => run(action, value, savedAt)); queue = next.catch(() => {}); return next;
    },
  };
}
