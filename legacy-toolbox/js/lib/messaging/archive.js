/* ============================================================
   Messages — how long a chat is kept

   Online, a message never lives longer than 24 hours (the database
   enforces it), so large attachments are never stored online for
   long. Each person chooses, per chat, how long they keep it:

     1 hour      their own messages disappear for everyone after an hour
     24 hours    the default
     Forever     kept on this device only: every message (and every
                 attachment, as a file) is copied into this browser's
                 offline storage (IndexedDB) as it arrives, and stays
                 after the online copy is gone

   Per account; nothing here is ever uploaded.
   ============================================================ */

export const RETENTION = {
  '1h': { label: '1 hour', short: '1h', hours: 1, local: false, note: 'Your messages disappear after 1 hour.' },
  '24h': { label: '24 hours', short: '24h', hours: 24, local: false, note: 'Messages disappear after 24 hours.' },
  forever: { label: 'Forever (this device)', short: 'Forever', hours: 24, local: true, note: 'Kept forever on this device only. Online copies still disappear after 24 hours.' },
};
const SETTINGS_KEY = 'toolbox.messages.retention';
const MAX_FILE = 50 * 1024 * 1024;

const scope = (userId) => String(userId || 'anon');

/* ---------------- the setting ---------------- */

function readSettings(userId, storage = globalThis.localStorage) {
  try { return JSON.parse(storage?.getItem(`${SETTINGS_KEY}:${scope(userId)}`) || '{}') || {}; } catch { return {}; }
}

export function retentionFor(userId, conversationId, storage) {
  const v = readSettings(userId, storage)[conversationId];
  return RETENTION[v] ? v : '24h';
}

export function setRetention(userId, conversationId, value, storage = globalThis.localStorage) {
  if (!RETENTION[value]) throw new Error('Unknown duration.');
  const all = readSettings(userId, storage);
  all[conversationId] = value;
  try { storage?.setItem(`${SETTINGS_KEY}:${scope(userId)}`, JSON.stringify(all)); } catch { /* storage full or blocked */ }
}

/** When a message sent now should disappear online. */
export const expiresAtFor = (value, now = Date.now()) => new Date(now + (RETENTION[value] || RETENTION['24h']).hours * 3600_000).toISOString();

/* ---------------- the offline archive ---------------- */

let dbp = null;
function db() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser has no offline storage.'));
  return (dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('toolbox_messages_archive', 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('messages')) d.createObjectStore('messages', { keyPath: 'key' }).createIndex('conv', 'conv');
      if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  }));
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

/** Copies messages into this device's archive (new ones, and polls whose votes changed). */
export async function archiveMessages(userId, conversationId, messages) {
  if (!messages?.length) return 0;
  const d = await db();
  const tx = d.transaction('messages', 'readwrite');
  const store = tx.objectStore('messages');
  for (const m of messages) store.put({ key: `${scope(userId)}:${m.id}`, conv: `${scope(userId)}:${conversationId}`, message: m, archivedAt: Date.now() });
  await done(tx);
  return messages.length;
}

/** Every archived message of a chat, oldest first. */
export async function archivedMessages(userId, conversationId) {
  const d = await db();
  const tx = d.transaction('messages');
  const rows = await new Promise((res, rej) => {
    const req = tx.objectStore('messages').index('conv').getAll(`${scope(userId)}:${conversationId}`);
    req.onsuccess = () => res(req.result || []);
    req.onerror = () => rej(req.error);
  });
  return rows.map(r => r.message).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

/** Keeps an attachment's bytes on this device (so it opens after the online copy is gone). */
export async function archiveFile(userId, messageId, blob) {
  if (!blob || blob.size > MAX_FILE) return false;
  const d = await db();
  const tx = d.transaction('files', 'readwrite');
  tx.objectStore('files').put(blob, `${scope(userId)}:${messageId}`);
  await done(tx);
  return true;
}

export async function archivedFile(userId, messageId) {
  const d = await db();
  return new Promise((res) => {
    const req = d.transaction('files').objectStore('files').get(`${scope(userId)}:${messageId}`);
    req.onsuccess = () => res(req.result || null);
    req.onerror = () => res(null);
  });
}

/** Removes a chat's archive from this device. */
export async function forgetArchive(userId, conversationId) {
  const rows = await archivedMessages(userId, conversationId);
  const d = await db();
  const tx = d.transaction(['messages', 'files'], 'readwrite');
  for (const m of rows) { tx.objectStore('messages').delete(`${scope(userId)}:${m.id}`); tx.objectStore('files').delete(`${scope(userId)}:${m.id}`); }
  await done(tx);
  return rows.length;
}

/** Live and archived messages together, once each, oldest first (live copies win: votes change). */
export function mergeMessages(archived, live) {
  const byId = new Map();
  for (const m of archived || []) byId.set(m.id, m);
  for (const m of live || []) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}
