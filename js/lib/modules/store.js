/* ============================================================
   TOOLBOX — Authoritative Module Store

   IndexedDB-first persistence for user- and Assistant-created Modules
   (with an in-memory fallback when storage is unavailable) plus
   isolated per-Module key-value storage and optional account sync.
   ============================================================ */

import {
  MAX_REVISIONS,
  bumpPatchVersion,
  normalizeModuleId,
  parseModulePackage,
  serializeModulePackage,
  toManifestSummary,
  validateModuleManifest,
} from './schema.js';
import { writeModuleIndexCache, syncRegistryWithSummaries } from './boot.js';
import { invalidateModuleCache } from '../../registry/loader.js';
import { unregisterDynamicTool } from '../../registry/index.js';
import { getCurrentUser } from '../supabase.js';

const DB_NAME = 'toolbox_modules_v1';
const DB_VERSION = 1;
const STORE_MODULES = 'modules';
const STORE_DATA = 'module_data';

export const MAX_DATA_KEYS_PER_MODULE = 64;
export const MAX_DATA_BYTES_PER_MODULE = 256 * 1024;
export const MAX_DATA_KEY_LEN = 120;

let dbPromise = null;
const memModules = new Map();
const memData = new Map();
const listeners = new Set();

function useMemoryFallback() {
  return typeof indexedDB === 'undefined';
}

function getDB() {
  if (useMemoryFallback()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MODULES)) {
          db.createObjectStore(STORE_MODULES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DATA)) {
          const dataStore = db.createObjectStore(STORE_DATA, { keyPath: 'compoundKey' });
          dataStore.createIndex('byModule', 'moduleId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbTx(db, storeName, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = run(tx.objectStore(storeName));
    let settled = false;
    tx.oncomplete = () => {
      if (!settled) { settled = true; resolve(req?.result); }
    };
    tx.onerror = () => {
      if (!settled) { settled = true; reject(tx.error || new Error('Storage request failed.')); }
    };
    tx.onabort = () => {
      if (!settled) { settled = true; reject(tx.error || new Error('Storage request cancelled.')); }
    };
  });
}

function announce(detail) {
  for (const fn of listeners) {
    try { fn(detail); } catch (err) { console.error('module listener failed', err); }
  }
}

export function onModulesChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function readAllRaw() {
  const db = await getDB();
  if (!db) return [...memModules.values()];
  const rows = await idbTx(db, STORE_MODULES, 'readonly', store => store.getAll());
  return Array.isArray(rows) ? rows : [];
}

async function refreshCacheAndRegistry(modulesList = null) {
  const all = modulesList ?? await readAllRaw();
  const summaries = all.map(toManifestSummary);
  writeModuleIndexCache(summaries);
  syncRegistryWithSummaries(summaries);
  return summaries;
}

export async function listModules() {
  const rows = await readAllRaw();
  return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getModule(id) {
  if (!id || typeof id !== 'string') return null;
  const db = await getDB();
  if (!db) return memModules.get(id) || null;
  return (await idbTx(db, STORE_MODULES, 'readonly', store => store.get(id))) || null;
}

function contentChanged(a, b) {
  if (!a) return false;
  if (a.kind !== b.kind) return true;
  if (b.kind === 'declarative') {
    return JSON.stringify(a.definition) !== JSON.stringify(b.definition);
  }
  return JSON.stringify(a.source) !== JSON.stringify(b.source);
}

async function queueSync(mod, deleted = false) {
  const user = getCurrentUser();
  if (!user?.id) return;
  try {
    const { queueWorkspace } = await import('../workspace-sync.js');
    await queueWorkspace(user.id, 'tool', `module:${mod.id}`, mod.name || mod.id, deleted ? null : mod, deleted);
  } catch {
    /* local save stays durable even if sync queue is unavailable */
  }
}

export async function saveModule(input, { note = '', bumpVersion = false, sync = true } = {}) {
  const hasExplicitId = Boolean(input?.id && String(input.id).trim());
  let targetId = hasExplicitId ? normalizeModuleId(input.id, input.name) : normalizeModuleId(input?.name);
  const existing = hasExplicitId ? await getModule(targetId) : null;

  if (!hasExplicitId) {
    const allIds = new Set((await readAllRaw()).map(m => m.id));
    const baseId = targetId;
    let suffix = 2;
    while (allIds.has(targetId)) {
      targetId = normalizeModuleId(`${baseId}-${suffix++}`);
    }
  }

  let nextRevisions = Array.isArray(input?.revisions) ? input.revisions : (existing?.revisions || []);
  let version = input?.version || existing?.version || '1.0.0';
  if (existing && bumpVersion) {
    version = bumpPatchVersion(existing.version);
  }

  const next = validateModuleManifest(
    { ...input, id: existing?.id || targetId, version, revisions: nextRevisions, updatedAt: Date.now() },
    { existing }
  );

  if (existing && contentChanged(existing, next)) {
    const snapshot = {
      version: existing.version,
      savedAt: existing.updatedAt || Date.now(),
      note: String(note || 'Saved revision').trim().slice(0, 120),
      kind: existing.kind,
      source: existing.source,
      definition: existing.definition,
    };
    next.revisions = [snapshot, ...(existing.revisions || [])].slice(0, MAX_REVISIONS);
  }

  const db = await getDB();
  if (!db) {
    memModules.set(next.id, next);
  } else {
    await idbTx(db, STORE_MODULES, 'readwrite', store => store.put(next));
  }

  invalidateModuleCache(next.id);
  await refreshCacheAndRegistry();
  if (sync) void queueSync(next, false);
  announce({ type: existing ? 'update' : 'create', module: next });
  return next;
}

export async function setModuleEnabled(id, enabled) {
  const existing = await getModule(id);
  if (!existing) throw new Error('That Module was not found.');
  return saveModule({ ...existing, enabled: Boolean(enabled) }, { note: enabled ? 'Enabled' : 'Disabled' });
}

export async function forkModule(id, { name } = {}) {
  const existing = await getModule(id);
  if (!existing) throw new Error('That Module was not found.');
  const forkName = String(name || `${existing.name} Remix`).trim().slice(0, 64);
  const allIds = new Set((await listModules()).map(m => m.id));
  const baseId = normalizeModuleId(forkName);
  let targetId = baseId;
  let counter = 2;
  while (allIds.has(targetId)) {
    targetId = normalizeModuleId(`${baseId}-${counter++}`);
  }
  return saveModule({
    ...existing,
    id: targetId,
    name: forkName,
    version: '1.0.0',
    revisions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
}

export async function rollbackModule(id, revisionIndex) {
  const existing = await getModule(id);
  if (!existing) throw new Error('That Module was not found.');
  const rev = existing.revisions?.[revisionIndex];
  if (!rev) throw new Error('That saved revision was not found.');
  return saveModule({
    ...existing,
    kind: rev.kind,
    source: rev.source,
    definition: rev.definition,
  }, {
    note: `Restored v${rev.version}`,
    bumpVersion: true,
  });
}

export async function exportModulePackage(id) {
  const mod = await getModule(id);
  if (!mod) throw new Error('That Module was not found.');
  return {
    filename: `${mod.id}.tbmod`,
    mime: 'application/vnd.toolbox.module+json',
    text: serializeModulePackage(mod),
    module: mod,
  };
}

export async function importModulePackage(raw, { overwrite = false } = {}) {
  const parsed = parseModulePackage(raw);
  let targetId = parsed.id;
  if (!overwrite) {
    const existing = await getModule(targetId);
    if (existing) {
      const allIds = new Set((await listModules()).map(m => m.id));
      let n = 2;
      while (allIds.has(normalizeModuleId(`${targetId}-${n}`))) n++;
      targetId = normalizeModuleId(`${targetId}-${n}`);
    }
  }
  return saveModule({
    ...parsed,
    id: targetId,
    enabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
}

export async function deleteModule(id, { sync = true } = {}) {
  const existing = await getModule(id);
  if (!existing) return false;

  const db = await getDB();
  if (!db) {
    memModules.delete(id);
  } else {
    await idbTx(db, STORE_MODULES, 'readwrite', store => store.delete(id));
  }
  await clearModuleData(id);

  invalidateModuleCache(id);
  await refreshCacheAndRegistry();
  unregisterDynamicTool(id);
  if (sync) void queueSync(existing, true);
  announce({ type: 'delete', id });
  return true;
}

export async function syncModulesFromAccount() {
  const user = getCurrentUser();
  if (!user?.id) return [];
  try {
    const { pullWorkspace } = await import('../workspace-sync.js');
    const rows = await pullWorkspace(user.id, 'tool', null, { prefix: 'module:' });
    const changed = [];
    for (const row of rows) {
      const id = String(row.id || '').replace(/^module:/, '');
      if (!id) continue;
      if (row.deleted) {
        if (await getModule(id)) {
          await deleteModule(id, { sync: false });
          changed.push({ id, action: 'deleted' });
        }
        continue;
      }
      const remote = row.value;
      if (!remote || typeof remote !== 'object' || !remote.name || !remote.kind) continue;
      const local = await getModule(id);
      if (local && (local.updatedAt || 0) >= (remote.updatedAt || 0)) continue;
      const saved = await saveModule({ ...remote, id }, { sync: false });
      changed.push({ id: saved.id, action: 'synced' });
    }
    return changed;
  } catch {
    return [];
  }
}

/* ---------------- Isolated per-Module KV Storage ---------------- */

function normalizeDataKey(key) {
  const k = String(key ?? '').trim();
  if (!k || k.length > MAX_DATA_KEY_LEN) {
    throw new Error(`Storage key must be 1–${MAX_DATA_KEY_LEN} characters.`);
  }
  return k;
}

function measureEntryBytes(key, jsonText) {
  return new TextEncoder().encode(`${key}:${jsonText}`).length;
}

async function listModuleEntries(moduleId) {
  const prefix = `${moduleId}:`;
  const db = await getDB();
  if (!db) {
    const out = [];
    for (const row of memData.values()) {
      if (row.moduleId === moduleId) out.push(row);
    }
    return out;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_DATA, 'readonly');
    const index = tx.objectStore(STORE_DATA).index('byModule');
    const req = index.getAll(moduleId);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => resolve([]);
  });
}

export async function listModuleDataKeys(moduleId) {
  const rows = await listModuleEntries(moduleId);
  return rows.map(r => r.key).sort();
}

export async function getModuleData(moduleId, key) {
  const cleanKey = normalizeDataKey(key);
  const compoundKey = `${moduleId}:${cleanKey}`;
  const db = await getDB();
  const row = !db
    ? memData.get(compoundKey)
    : await idbTx(db, STORE_DATA, 'readonly', store => store.get(compoundKey));
  if (!row) return null;
  try {
    return JSON.parse(row.json);
  } catch {
    return null;
  }
}

export async function setModuleData(moduleId, key, value) {
  if (value === undefined) {
    await removeModuleData(moduleId, key);
    return true;
  }
  const cleanKey = normalizeDataKey(key);
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    throw new Error('Stored value must be JSON-serializable.');
  }
  if (typeof json !== 'string') throw new Error('Stored value must be JSON-serializable.');

  const rows = await listModuleEntries(moduleId);
  const existingKeys = new Set(rows.map(r => r.key));
  if (!existingKeys.has(cleanKey) && existingKeys.size >= MAX_DATA_KEYS_PER_MODULE) {
    throw new Error(`This Module reached its ${MAX_DATA_KEYS_PER_MODULE}-key storage limit.`);
  }

  let totalBytes = measureEntryBytes(cleanKey, json);
  for (const r of rows) {
    if (r.key !== cleanKey) totalBytes += measureEntryBytes(r.key, r.json || '');
  }
  if (totalBytes > MAX_DATA_BYTES_PER_MODULE) {
    throw new Error(`This Module exceeded its ${Math.round(MAX_DATA_BYTES_PER_MODULE / 1024)} KB storage limit.`);
  }

  const compoundKey = `${moduleId}:${cleanKey}`;
  const record = { compoundKey, moduleId, key: cleanKey, json, updatedAt: Date.now() };
  const db = await getDB();
  if (!db) {
    memData.set(compoundKey, record);
  } else {
    await idbTx(db, STORE_DATA, 'readwrite', store => store.put(record));
  }
  return true;
}

export async function removeModuleData(moduleId, key) {
  const cleanKey = normalizeDataKey(key);
  const compoundKey = `${moduleId}:${cleanKey}`;
  const db = await getDB();
  if (!db) {
    memData.delete(compoundKey);
  } else {
    await idbTx(db, STORE_DATA, 'readwrite', store => store.delete(compoundKey));
  }
  return true;
}

export async function clearModuleData(moduleId) {
  const rows = await listModuleEntries(moduleId);
  if (!rows.length) return;
  const db = await getDB();
  if (!db) {
    for (const r of rows) memData.delete(r.compoundKey);
    return;
  }
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DATA, 'readwrite');
    const store = tx.objectStore(STORE_DATA);
    for (const r of rows) store.delete(r.compoundKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function resetMemoryModuleStore() {
  for (const id of memModules.keys()) {
    invalidateModuleCache(id);
    unregisterDynamicTool(id);
  }
  memModules.clear();
  memData.clear();
  writeModuleIndexCache([]);
}
