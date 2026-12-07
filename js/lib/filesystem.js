/* ============================================================
   TOOLBOX — Authoritative Hierarchical Filesystem (ToolboxFilesystem)
   Standardized browser-based filesystem abstraction with nested folders,
   dual Offline (IndexedDB / Local) and Online (Supabase) providers,
   streaming binary/blob support, PKZIP compression/decompression,
   and bidirectional synchronization with legacy Saved Work artifacts.
   ============================================================ */

import { createZip, extractZip } from './archive-engine.js';
import * as legacyArtifacts from './artifacts.js';
import { kindFromFilename } from '../registry/kinds.js';
import { getCurrentUser, uploadToSupabaseStorage, deleteFromSupabaseStorage, getSupabaseConfig } from './supabase.js';
import { canReadFile, fileVersion } from './file-identity.js';

const DB_NAME = 'toolbox_filesystem_db_v1';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_META = 'metadata';

const LOCAL_FALLBACK_INDEX = 'toolbox.fs.index.v1';
const MIRROR_TEXT_LIMIT = 64 * 1024;   // text kept in memory for quick synchronous reads
const LOCAL_FALLBACK_PREFIX = 'toolbox.fs.file.v1.';

/**
 * Normalizes filesystem path (e.g. "Projects\\MyApp/index.html" -> "/Projects/MyApp/index.html")
 * @param {string} p
 * @returns {string}
 */
export function normalizePath(p = '/') {
  let str = String(p || '/').trim().replace(/\\/g, '/');
  if (!str.startsWith('/')) str = '/' + str;
  str = str.replace(/\/+/g, '/');
  if (str.length > 1 && str.endsWith('/')) {
    str = str.slice(0, -1);
  }
  return str || '/';
}

/**
 * Computes parent path (e.g. "/Projects/MyApp" -> "/Projects", "/Projects" -> "/")
 */
export function getParentPath(p = '/') {
  const norm = normalizePath(p);
  if (norm === '/' || !norm) return '/';
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return '/';
  return norm.slice(0, idx);
}

/**
 * Computes base name from path
 */
export function getBaseName(p = '') {
  const norm = normalizePath(p);
  if (norm === '/') return 'Home';
  return norm.split('/').pop() || '';
}

const onlineFilePath = (owner, id, name) => `/Online/${encodeURIComponent(owner)}/${encodeURIComponent(id)}/${String(name).replace(/[\\/\0]/g, '-')}`;

/**
 * Determines MIME type from extension
 */
export function getMimeType(filename = '') {
  const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
  const map = {
    'txt': 'text/plain',
    'md': 'text/markdown',
    'html': 'text/html',
    'htm': 'text/html',
    'css': 'text/css',
    'js': 'application/javascript',
    'mjs': 'application/javascript',
    'json': 'application/json',
    'csv': 'text/csv',
    'tsv': 'text/tab-separated-values',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'webp': 'image/webp',
    'gif': 'image/gif',
    'svg': 'image/svg+xml',
    'pdf': 'application/pdf',
    'zip': 'application/zip',
    'mp3': 'audio/mpeg',
    'wav': 'audio/wav',
    'mid': 'audio/midi',
    'midi': 'audio/midi',
    'tbmusic': 'application/vnd.toolbox.music+json',
    'tbmod': 'application/vnd.toolbox.module+json',
    'mp4': 'video/mp4',
    'webm': 'video/webm'
  };
  return map[ext] || 'application/octet-stream';
}

/**
 * IndexedDB Driver for large files and binary blobs
 */
class IndexedDBDriver {
  constructor() {
    this._pendingIndex = new Map();
    this._indexTimer = 0;
    this.dbPromise = null;
    this._metaRevision = 0;
    this.isSupported = typeof indexedDB !== 'undefined';
  }

  async getDB() {
    if (!this.isSupported) return null;
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            db.createObjectStore(STORE_FILES, { keyPath: 'path' });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            const metaStore = db.createObjectStore(STORE_META, { keyPath: 'path' });
            metaStore.createIndex('parentPath', 'parentPath', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          console.warn('[ToolboxFilesystem] IndexedDB open error, falling back to local store');
          resolve(null);
        };
      } catch (err) {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  async get(path) {
    const db = await this.getDB();
    if (!db) return this.getFallback(path);

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_FILES, STORE_META], 'readonly');
        const req = tx.objectStore(STORE_FILES).get(path), meta = tx.objectStore(STORE_META).get(path);
        tx.oncomplete = () => resolve(req.result ? { ...req.result, ...(meta.result?.processedMetadata ? {processedMetadata:meta.result.processedMetadata} : {}) } : null);
        tx.onerror = tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async put(fileRecord, {owner} = {}) {
    const db = await this.getDB();
    if (!db) {
      if(fileRecord.binaryData instanceof Blob){
        if(fileRecord.binaryData.size>1024*1024)throw new Error('Device file storage is unavailable. Enable website storage and try again.');
        fileRecord={...fileRecord,binaryData:new Uint8Array(await fileRecord.binaryData.arrayBuffer())};
      }
      if(owner && (getCurrentUser()?.id||'anonymous')!==owner)throw new Error('The account changed during save. Nothing was written.');
      return this.putFallback(fileRecord);
    }
    if(owner && (getCurrentUser()?.id||'anonymous')!==owner)throw new Error('The account changed during save. Nothing was written.');

    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
        const { content, binaryData, ...meta } = fileRecord;
        tx.objectStore(STORE_FILES).put(fileRecord);
        tx.objectStore(STORE_META).put(meta);
        tx.oncomplete = () => { this.mirrorMeta(fileRecord); resolve(true); };
        tx.onerror = () => reject(tx.error || new Error('File write failed.'));
        tx.onabort = () => reject(tx.error || new Error('File write was cancelled.'));
      } catch (err) {
        reject(err);
      }
    });
  }

  async attachProcessed(path, metadata, { owner, version }) {
    const db = await this.getDB();
    const valid = record => record && !record.isDirectory && canReadFile(record, owner) && (!version || fileVersion(record) === version) && (getCurrentUser()?.id || 'anonymous') === owner;
    if (!db) {
      const record = this.getFallback(path);
      if (!valid(record)) return false;
      return this.putFallback({ ...record, processedMetadata: metadata });
    }
    // Derived text belongs in the metadata index; never rewrite the file's bytes.
    return new Promise(resolve => {
      const tx = db.transaction([STORE_META], 'readwrite'), store = tx.objectStore(STORE_META);
      let applied = false, updated;
      const request = store.get(path);
      request.onsuccess = () => {
        if (!valid(request.result)) return;
        updated = { ...request.result, processedMetadata: metadata };
        store.put(updated); applied = true;
      };
      tx.oncomplete = () => { if (updated) this.mirrorMeta(updated); resolve(applied); };
      tx.onerror = tx.onabort = () => resolve(false);
    });
  }

  async delete(path) {
    const db = await this.getDB();
    if (!db) return this.deleteFallback(path);

    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
        tx.objectStore(STORE_FILES).delete(path);
        tx.objectStore(STORE_META).delete(path);
        tx.oncomplete = () => { this.deleteFallback(path); resolve(true); };
        tx.onerror = () => reject(tx.error || new Error('File deletion failed.'));
        tx.onabort = () => reject(tx.error || new Error('File deletion was cancelled.'));
      } catch (err) {
        reject(err);
      }
    });
  }

  /** Deletes many records in one transaction (one index rewrite for the fallback). */
  async deleteMany(paths) {
    if (!paths.length) return true;
    const db = await this.getDB();
    const fallback = () => this.deleteManyFallback(paths);
    if (!db) return fallback();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
        const files = tx.objectStore(STORE_FILES), meta = tx.objectStore(STORE_META);
        for (const p of paths) { files.delete(p); meta.delete(p); }
        tx.oncomplete = () => { fallback(); resolve(true); };
        tx.onerror = () => reject(tx.error || new Error('File deletion failed.'));
        tx.onabort = () => reject(tx.error || new Error('File deletion was cancelled.'));
      } catch (err) {
        reject(err);
      }
    });
  }

  deleteManyFallback(paths) {
    this.invalidateMetadata();
    try {
      const gone = new Set(paths);
      gone.forEach((p) => inMemoryStore.delete(p));
      if (typeof localStorage === 'undefined') return true;
      gone.forEach((p) => localStorage.removeItem(LOCAL_FALLBACK_PREFIX + p));
      const index = this.listAllMetaFallback();
      if (index.some((m) => gone.has(m.path))) localStorage.setItem(LOCAL_FALLBACK_INDEX, JSON.stringify(index.filter((m) => !gone.has(m.path))));
      return true;
    } catch {
      return false;
    }
  }

  async listAllMeta({ strict = false } = {}) {
    const db = await this.getDB();
    if (!db) return this.listAllMetaFallback();

    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([STORE_META], 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        tx.oncomplete = () => resolve(req.result || []);
        tx.onerror = tx.onabort = () => strict ? reject(tx.error || new Error('Files could not be refreshed.')) : resolve([]);
      } catch (error) {
        strict ? reject(error) : resolve([]);
      }
    });
  }

  // LocalStorage / In-memory fallback
  getFallback(path) {
    try {
      if (typeof localStorage === 'undefined') return inMemoryStore.get(path) || null;
      const raw = localStorage.getItem(LOCAL_FALLBACK_PREFIX + path);
      if (!raw) return inMemoryStore.get(path) || null;
      const rec = JSON.parse(raw);
      if (rec && rec.binaryData && !(rec.binaryData instanceof Uint8Array) && !(rec.binaryData instanceof Blob)) {
        rec.binaryData = new Uint8Array(Object.values(rec.binaryData));
      }
      return rec;
    } catch {
      return inMemoryStore.get(path) || null;
    }
  }

  putFallback(record) {
    if(typeof localStorage !== 'undefined' && record.binaryData && record.size>1024*1024)throw new Error('Device file storage is unavailable. Enable website storage and try again.');
    this.invalidateMetadata();
    try {
      inMemoryStore.set(record.path, record);
      if (typeof localStorage === 'undefined') {
        return true;
      }
      localStorage.setItem(LOCAL_FALLBACK_PREFIX + record.path, JSON.stringify(record));
      const index = this.listAllMetaFallback();
      const meta = { ...record };
      delete meta.content;
      delete meta.binaryData;
      const nextIndex = index.filter(m => m.path !== record.path).concat([meta]);
      localStorage.setItem(LOCAL_FALLBACK_INDEX, JSON.stringify(nextIndex));
      return true;
    } catch {
      inMemoryStore.set(record.path, record);
      return true;
    }
  }

  /**
   * Keeps the quick, synchronous view of a file that IndexedDB already holds: its details and,
   * for small text, the text. Never the bytes: copying every upload's bytes into memory and
   * localStorage (as JSON, many times their size) made a phone tab run out of memory after a
   * few dozen pictures. The localStorage index is written once per burst of writes.
   */
  mirrorMeta(record) {
    this.invalidateMetadata();
    const { content, binaryData, ...meta } = record;
    if (!binaryData && typeof content === 'string' && content.length <= MIRROR_TEXT_LIMIT) meta.content = content;
    inMemoryStore.set(record.path, meta);
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(LOCAL_FALLBACK_PREFIX + record.path); } catch {}
    this._pendingIndex.set(record.path, (({ content: _c, ...m }) => m)(meta));
    if (!this._indexTimer) this._indexTimer = setTimeout(() => this._flushIndex(), 250);
    return true;
  }

  _flushIndex() {
    this._indexTimer = 0;
    if (!this._pendingIndex.size) return;
    const pending = this._pendingIndex;
    this._pendingIndex = new Map();
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(LOCAL_FALLBACK_INDEX);
      const index = raw ? JSON.parse(raw) : [];
      const next = (Array.isArray(index) ? index : []).filter(m => !pending.has(m.path)).concat([...pending.values()]);
      localStorage.setItem(LOCAL_FALLBACK_INDEX, JSON.stringify(next));
    } catch {}
  }

  deleteFallback(path) {
    this.invalidateMetadata();
    try {
      inMemoryStore.delete(path);
      this._pendingIndex.delete(path);
      if (typeof localStorage === 'undefined') {
        return true;
      }
      localStorage.removeItem(LOCAL_FALLBACK_PREFIX + path);
      const index = this.listAllMetaFallback();
      localStorage.setItem(LOCAL_FALLBACK_INDEX, JSON.stringify(index.filter(m => m.path !== path)));
      return true;
    } catch {
      return false;
    }
  }

  listAllMetaFallback() {
    return this.metadataIndex().items.map(item => ({ ...item }));
  }

  invalidateMetadata() { this._metaCache = null; this._metaRevision++; }

  async reloadMetadata() {
    if (!await this.getDB()) { this.invalidateMetadata(); return; }
    // A write that commits while reading must not be replaced by an older snapshot.
    let records, revision;
    do { revision = this._metaRevision; records = await this.listAllMeta({ strict: true }); }
    while (revision !== this._metaRevision);
    const previous = new Map(inMemoryStore);
    inMemoryStore.clear();
    for (const record of records) {
      const old = previous.get(record.path);
      inMemoryStore.set(record.path, old?.content != null && fileVersion(old) === fileVersion(record) ? { ...record, content: old.content } : record);
    }
    this._pendingIndex.clear(); clearTimeout(this._indexTimer); this._indexTimer = 0;
    try { localStorage.setItem(LOCAL_FALLBACK_INDEX, JSON.stringify(records)); } catch {}
    this.invalidateMetadata();
  }

  // Derived from the existing metadata mirror. Directory reads and stat lookups
  // share one index until a write or a changed fallback index invalidates it.
  metadataIndex() {
    let raw = null;
    try { raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LOCAL_FALLBACK_INDEX) : null; } catch {}
    if (this._metaCache?.raw === raw) return this._metaCache;
    const map = new Map();
    for (const [k, v] of inMemoryStore.entries()) {
      const { content, binaryData, ...m } = v;
      map.set(k, m);
    }
    try {
      if (typeof localStorage !== 'undefined') {
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            for (const item of arr) {
              if (item && typeof item.path === 'string' && !map.has(item.path)) map.set(item.path, item);
            }
          }
        }
      }
    } catch {}
    const items = [...map.values()], parents = new Map(), names = new Map(), ids = new Map();
    for (const item of items) {
      const parent = normalizePath(item.parentPath || getParentPath(item.path));
      if (!parents.has(parent)) parents.set(parent, []);
      parents.get(parent).push(item);
      if (!names.has(item.name)) names.set(item.name, []);
      names.get(item.name).push(item);
      if (item.id) ids.set(item.id, item);
    }
    return this._metaCache = { raw, items, parents, names, ids, paths: map };
  }
}

const inMemoryStore = new Map();
const dbDriver = new IndexedDBDriver();

/**
 * Standard System Default Folders
 */
const DEFAULT_FOLDERS = [
  { path: '/Home', name: 'Home' },
  { path: '/Projects', name: 'Projects' },
  { path: '/Documents', name: 'Documents' },
  { path: '/Images', name: 'Images' },
  { path: '/Downloads', name: 'Downloads' }
];

// Pre-seed default folders into in-memory store so listSync('/') always works immediately
for (const f of DEFAULT_FOLDERS) {
  inMemoryStore.set(f.path, {
    path: f.path,
    name: f.name,
    parentPath: '/',
    isDirectory: true,
    type: 'directory',
    size: 0,
    mimeType: 'inode/directory',
    createdAt: 0,
    updatedAt: 0,
    storage: 'offline'
  });
}

export class ToolboxFilesystem {
  constructor() {
    this._listeners = new Set();
    this._initialized = false;
  }

  /**
   * Subscribe to filesystem mutations
   * @param {() => void} fn
   * @returns {() => void} unsubscribe
   */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  async attachProcessedMetadata(path, metadata, { storage = 'offline', owner, version } = {}) {
    if (!owner || owner !== (getCurrentUser()?.id || 'anonymous')) return false;
    const applied = await dbDriver.attachProcessed(normalizePath(path), metadata, { owner, version });
    if (applied) this._notify();
    return applied;
  }

  _notify() {
    for (const fn of this._listeners) {
      try { fn(); } catch (err) { console.error('[ToolboxFilesystem] listener error', err); }
    }
  }

  /**
   * Initializes standard folders and migrates legacy artifacts
   */
  init() {
    if (this._initialized) return Promise.resolve();
    if (!this._initJob) this._initJob = this._initialize().then(() => { this._initialized = true; }).finally(() => { this._initJob = null; });
    return this._initJob;
  }

  async _initialize() {

    // 0. Hydrate in-memory and local fallback store from IndexedDB if available
    try {
      const db = await dbDriver.getDB();
      if (db) {
        const allMeta = await dbDriver.listAllMeta();
        for (const m of allMeta) {
          dbDriver.mirrorMeta(m);
        }
        // Earlier versions also kept every file's bytes in localStorage; IndexedDB has them.
        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key?.startsWith(LOCAL_FALLBACK_PREFIX)) localStorage.removeItem(key);
          }
        } catch {}
      }
    } catch (err) {
      console.warn('[ToolboxFilesystem] Hydration warning:', err);
    }

    // 1. Ensure default root folders exist
    for (const f of DEFAULT_FOLDERS) {
      const existing = await dbDriver.get(f.path);
      if (!existing) {
        await dbDriver.put({
          path: f.path,
          name: f.name,
          parentPath: '/',
          isDirectory: true,
          type: 'directory',
          size: 0,
          mimeType: 'inode/directory',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          storage: 'offline'
        });
      }
    }

    // 2. Synchronize legacy artifacts from artifacts.js. Text files written here are also
    //    mirrored into artifacts under the same id; those mirrors are the files themselves, so
    //    they must not be copied into Documents (that made every saved file reappear in Home).
    try {
      const metas = await dbDriver.listAllMeta();
      const byId = new Map();
      for (const m of metas) if (m.id && !m.isDirectory) (byId.get(m.id) || byId.set(m.id, []).get(m.id)).push(m);
      // Remove copies an earlier version made: same id, in Documents, identical to the real file.
      for (const [, records] of byId) {
        if (records.length < 2) continue;
        const real = records.find(r => r.parentPath !== '/Documents');
        if (!real) continue;
        for (const copy of records.filter(r => r !== real && r.parentPath === '/Documents')) {
          const [a, b] = await Promise.all([dbDriver.get(real.path), dbDriver.get(copy.path)]);
          if (a && b && !a.binaryData && !b.binaryData && a.content === b.content) await dbDriver.delete(copy.path);
        }
      }
      const legacyList = legacyArtifacts.list ? legacyArtifacts.list() : [];
      for (const item of legacyList) {
        if (byId.has(item.id) || item.from === 'filesystem') continue;
        const destPath = `/Documents/${item.name}`;
        const existing = await dbDriver.get(destPath);
        if (!existing) {
          const full = legacyArtifacts.get(item.id);
          if (full && full.text != null) {
            await dbDriver.put({
              id: item.id,
              path: destPath,
              name: item.name,
              parentPath: '/Documents',
              isDirectory: false,
              size: item.bytes || new Blob([full.text]).size,
              mimeType: getMimeType(item.name),
              kind: item.kind,
              createdAt: item.createdAt || Date.now(),
              updatedAt: item.updatedAt || Date.now(),
              storage: 'offline',
              content: full.text
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ToolboxFilesystem] Legacy sync skipped:', err);
    }
  }

  /** Re-read authoritative metadata without changing file bytes or the current folder. */
  async refresh({ storage = 'offline' } = {}) {
    await this.init();
    if (storage === 'online') return this._listOnline('/Online');
    await dbDriver.reloadMetadata();
    this._notify();
  }

  /**
   * Synchronous listing for immediate DOM rendering & tests
   */
  listSync(dirPath = '/', { storage = 'offline' } = {}) {
    const target = normalizePath(dirPath);
    const index = dbDriver.metadataIndex(), userId = getCurrentUser()?.id;
    const visible = item => canReadFile(item, userId) && (item.storage !== 'online' || item.onlineOwner === userId);
    const all = [...(index.parents.get(target) || []), ...(target === '/Home' ? index.parents.get('/Documents') || [] : [])].filter(visible).map(item => ({ ...item }));

    // Include legacy artifacts if available
    try {
      const legacy = (target === '/Home' || target === '/Documents') && legacyArtifacts.list ? legacyArtifacts.list() : [];
      for (const item of legacy) {
        if (item.from === 'filesystem') continue;   // a mirror of a file listed at its real path
        if (!(index.names.get(item.name) || []).some(visible) && !(index.ids.has(item.id) && visible(index.ids.get(item.id))) && !all.some(m => m.name === item.name || m.id === item.id)) {
          all.push({
            id: item.id,
            path: `/Documents/${item.name}`,
            name: item.name,
            parentPath: '/Documents',
            isDirectory: false,
            size: item.bytes || 0,
            mimeType: getMimeType(item.name),
            kind: item.kind,
            createdAt: item.createdAt || Date.now(),
            updatedAt: item.updatedAt || Date.now(),
            storage: 'offline'
          });
        }
      }
    } catch {}

    const children = all.filter(item => {
      const p = normalizePath(item.parentPath || getParentPath(item.path));
      return (p === target || (target === '/Home' && p === '/Documents')) && normalizePath(item.path) !== target;
    });

    return children.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Synchronous stat lookup
   */
  statSync(filePath) {
    const norm = normalizePath(filePath);
    const index = dbDriver.metadataIndex();
    const match = index.paths.get(norm) || index.ids.get(filePath);
    if (match && canReadFile(match, getCurrentUser()?.id)) return { ...match };
    if (match) return null;
    try {
      const art = legacyArtifacts.get(filePath);
      if (art) {
        return {
          id: art.id,
          name: art.name,
          path: `/Documents/${art.name}`,
          parentPath: '/Documents',
          isDirectory: false,
          size: art.bytes || 0,
          mimeType: getMimeType(art.name),
          kind: art.kind,
          storage: 'offline'
        };
      }
    } catch {}
    return null;
  }

  /**
   * Synchronous file read from memory/fallback cache
   */
  readFileSync(filePath, { encoding = 'utf-8' } = {}) {
    const norm = normalizePath(filePath);
    const rec = dbDriver.getFallback(norm);
    if (rec && !canReadFile(rec, getCurrentUser()?.id)) return null;
    if (!rec || rec.isDirectory) {
      try {
        const art = legacyArtifacts.get(filePath);
        if (art && art.text != null) return art.text;
      } catch {}
      return null;
    }
    if (rec.binaryData instanceof Blob) return encoding === 'blob' ? rec.binaryData : null;
    if (rec.binaryData) {
      const bytes = rec.binaryData instanceof Uint8Array ? rec.binaryData : new Uint8Array(Object.values(rec.binaryData));
      if (encoding === 'utf8' || encoding === 'utf-8') {
        try {
          return new TextDecoder().decode(bytes);
        } catch {
          return '';
        }
      }
    }
    if (typeof rec.content === 'string') {
      return rec.content;
    }
    return rec.content != null ? String(rec.content) : null;
  }

  /**
   * List files and folders inside a given directory path
   * @param {string} dirPath
   * @param {{storage?: 'offline'|'online'}} options
   * @returns {Promise<Array<Object>>}
   */
  async list(dirPath = '/', { storage = 'offline' } = {}) {
    await this.init();
    const target = normalizePath(dirPath);

    if (storage === 'online') {
      return this._listOnline(target);
    }

    const all = await dbDriver.listAllMeta();
    const children = all.filter(item => {
      const p = normalizePath(item.parentPath || getParentPath(item.path));
      return canReadFile(item, getCurrentUser()?.id) && p === target && normalizePath(item.path) !== target;
    });

    return children.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Get metadata for a file or directory
   * @param {string} filePath
   * @param {{storage?: 'offline'|'online'}} options
   * @returns {Promise<Object|null>}
   */
  async stat(filePath, { storage = 'offline' } = {}) {
    await this.init();
    const norm = normalizePath(filePath);
    if (storage === 'online') return (await this._listOnline('/Online')).find(item => item.path === norm) || null;
    if (norm === '/') {
      return {
        path: '/',
        name: 'Root',
        parentPath: '',
        isDirectory: true,
        type: 'directory',
        size: 0,
        mimeType: 'inode/directory',
        createdAt: 0,
        updatedAt: 0,
        storage
      };
    }

    const rec = await dbDriver.get(norm);
    if (!rec || !canReadFile(rec, getCurrentUser()?.id)) return null;
    const { content, binaryData, ...meta } = rec;
    meta.type = meta.isDirectory ? 'directory' : 'file';
    return meta;
  }

  /** Resolve a permanent identity using the authoritative metadata index. */
  async statById(id, { storage = 'offline' } = {}) {
    const records = storage === 'online' ? await this._listOnline('/Online',{id}) : await this.listAllMeta();
    return records.find(record => record.id === id && (record.storage || 'offline') === storage) || null;
  }

  /**
   * Reads content of a file
   * @param {string} filePath
   * @param {{encoding?: 'utf-8'|'binary'|'blob'|'dataurl', storage?: 'offline'|'online'}} options
   * @returns {Promise<string|Uint8Array|Blob>}
   */
  async readFile(filePath, { encoding = 'utf-8', storage = 'offline', onProgress, expectedVersion } = {}) {
    await this.init();
    const norm = normalizePath(filePath);
    const cached = await dbDriver.get(norm);
    if(expectedVersion && (!cached || fileVersion(cached)!==expectedVersion))throw new Error('The file changed before it could be processed.');
    let rec = storage === 'online' && !expectedVersion ? (await this._listOnline('/Online',{id:cached?.id})).find(item => item.path === norm) : cached;

    if (!rec || !canReadFile(rec, getCurrentUser()?.id)) throw new Error(`File not found: ${norm}`);
    if (rec.isDirectory) throw new Error(`Cannot read directory as file: ${norm}`);

    if (rec.storageUrl) {
      const { resolveStorageDownloadUrl } = await import('./supabase.js');
      const blob = rec.packed ? await (await import('./transfer-pack.js')).fetchTransfer(rec.storageUrl, { type: rec.mimeType, onProgress }) : await (async () => {
        const response = await fetch(await resolveStorageDownloadUrl(rec.storageUrl), { referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error('Could not download this file.');
        return new Blob([await (await import('./file-transfer.js')).responseBlob(response, onProgress)], { type: rec.mimeType });
      })();
      rec = { ...rec, binaryData: blob };
    }

    if (rec.binaryData instanceof Blob) {
      const blob=rec.binaryData.type ? rec.binaryData : rec.binaryData.slice(0,rec.binaryData.size,rec.mimeType||'application/octet-stream');
      if (encoding === 'blob') return blob;
      if (encoding === 'binary') return new Uint8Array(await blob.arrayBuffer());
      if (encoding === 'dataurl') {
        if(blob.size>20*1024*1024)throw new Error('This file is too large for an inline preview. Open or download it instead.');
        return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
      }
      return blob.text();
    }
    if (rec.binaryData) {
      let bytes;
      if (rec.binaryData instanceof Uint8Array) {
        bytes = rec.binaryData;
      } else if (Array.isArray(rec.binaryData) || (typeof rec.binaryData === 'object' && rec.binaryData !== null)) {
        bytes = new Uint8Array(Object.values(rec.binaryData));
      } else {
        bytes = new Uint8Array(0);
      }
      if (encoding === 'binary') return bytes;
      if (encoding === 'blob') return new Blob([bytes], { type: rec.mimeType || 'application/octet-stream' });
      if (encoding === 'dataurl') {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const base64 = btoa(bin);
        return `data:${rec.mimeType || 'application/octet-stream'};base64,${base64}`;
      }
      return new TextDecoder('utf-8').decode(bytes);
    }

    const text = rec.content || '';
    if (encoding === 'binary') return new TextEncoder().encode(text);
    if (encoding === 'blob') return new Blob([text], { type: rec.mimeType || 'text/plain' });
    if (encoding === 'dataurl') {
      return `data:${rec.mimeType || 'text/plain'};charset=utf-8,${encodeURIComponent(text)}`;
    }
    return text;
  }

  /**
   * Write file to filesystem
   * @param {string} filePath
   * @param {string|Uint8Array|ArrayBuffer|Blob} content
   * @param {{encoding?: string, mimeType?: string, storage?: 'offline'|'online'}} options
   * @returns {Promise<Object>} File metadata
   */
  async writeFile(filePath, content, { encoding = 'utf-8', mimeType = '', storage = 'offline', onProgress, sourcePreviewId, identity, contentVersion, expectedVersion } = {}) {
    const writingOwner=getCurrentUser()?.id||'anonymous';
    await this.init();
    let norm = normalizePath(filePath);
    if(storage==='online'&&getCurrentUser()?.id) {
      const prior=await dbDriver.get(norm);
      identity ||= prior&&canReadFile(prior,getCurrentUser()?.id)?prior.id:crypto.randomUUID();
      norm=onlineFilePath(getCurrentUser().id,identity,getBaseName(norm));
    }
    const name = getBaseName(norm);

    if (!name || name === '.' || name === '..' || /[<>:"|?*]/.test(name)) {
      throw new Error(`Invalid file name: "${name}"`);
    }

    const parentPath = storage==='online'?'/Online':getParentPath(norm);

    // Auto-create parent directory recursively if it does not exist
    if (parentPath !== '/' && storage !== 'online') {
      const parent = await this.stat(parentPath);
      if (!parent) await this.mkdir(parentPath, { storage });
      else if (!parent.isDirectory) throw new Error(`Folder not found: ${parentPath}`);
    }

    const existing = await dbDriver.get(norm);
    if(expectedVersion && (!existing || fileVersion(existing)!==expectedVersion))throw new Error('This file changed. Read its current version before editing.');
    if (existing && !canReadFile(existing, getCurrentUser()?.id)) throw new Error('This location belongs to another account. Choose another location.');
    if (existing && existing.isDirectory) {
      throw new Error(`A directory already exists at ${norm}`);
    }

    const now = Date.now();
    const calculatedMime = mimeType || getMimeType(name);

    let isBinary = false;
    let binaryData = null;
    let textContent = '';
    let size = 0;

    if (content instanceof Uint8Array || content instanceof ArrayBuffer || (typeof Blob !== 'undefined' && content instanceof Blob)) {
      isBinary = true;
      if (content instanceof Blob) {
        // Preserve synchronous reads for small source/text files; large media
        // stays a Blob so uploading it never duplicates the full JS heap.
        binaryData = content.size <= 1_000_000 && /^(text\/|application\/(json|xml|javascript|x-javascript|yaml))/.test(calculatedMime)
          ? new Uint8Array(await content.arrayBuffer()) : content;
      } else if (content instanceof ArrayBuffer) {
        binaryData = new Uint8Array(content);
      } else {
        binaryData = content;
      }
      size = binaryData instanceof Blob ? binaryData.size : binaryData.length;
    } else if (typeof content === 'string') {
      if (content.startsWith('data:') && content.includes(';base64,')) {
        // Base64 Data URL to binary
        const parts = content.split(';base64,');
        const b64 = parts[1];
        const binStr = atob(b64);
        const len = binStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
        isBinary = true;
        binaryData = bytes;
        size = bytes.length;
      } else {
        textContent = content;
        size = new TextEncoder().encode(content).length;
      }
    }

    const record = {
      id: existing?.id || identity || `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      path: norm,
      name,
      parentPath,
      isDirectory: false,
      type: 'file',
      size,
      mimeType: calculatedMime,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      storage,
      fileOwner: existing?.fileOwner || getCurrentUser()?.id || 'anonymous',
      contentVersion: contentVersion || crypto.randomUUID(),
      syncTicket: crypto.randomUUID(),
      ...(sourcePreviewId ? { sourcePreviewId } : {}),
      ...(storage === 'online' ? { remoteVersion: existing?.remoteVersion || null, syncStatus: 'pending' } : { syncStatus: 'local' }),
      ...(storage === 'online' ? { onlineOwner: getCurrentUser()?.id } : {}),
      content: isBinary ? '' : textContent,
      binaryData: isBinary ? binaryData : null
    };

    if (storage === 'offline' && size > 16*1024*1024 && typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const estimate=await navigator.storage.estimate().catch(()=>null);
      if(estimate?.quota && size>estimate.quota-(estimate.usage||0))throw new Error('There is not enough device storage for this file. Free some space or save it online.');
    }
    if((getCurrentUser()?.id||'anonymous')!==writingOwner) throw new Error('The account changed during save. Nothing was written.');
    try { await dbDriver.put(record,{owner:writingOwner}); } catch(error) { if(error?.name==='QuotaExceededError')throw new Error('Device storage is full. Free some space or save the file online.'); throw error; }
    if(storage==='offline')onProgress?.(size,size);

    // Mirror to legacy artifacts if text-based and within limit
    if (!isBinary && size < 1_000_000) {
      try {
        legacyArtifacts.save({
          id: record.id,
          name: record.name,
          kind: kindFromFilename(record.name) || 'text',
          text: textContent,
          from: 'filesystem'
        });
      } catch (err) {}
    }

    // Sync to Supabase Online if requested and signed in
    if (storage === 'online') {
      try { await this._syncOnline(record, onProgress); }
      catch (error) { record.syncStatus = error.conflict ? 'conflict' : 'failed'; record.syncError = error.message; await dbDriver.put(record); this._notify(); throw error; }
    }

    this._notify();
    const { content: c, binaryData: b, ...meta } = record;
    if (typeof window !== 'undefined') {
      void import('./file-processing.js').then(({ queueFileProcessing }) => queueFileProcessing({ ...meta, key:record.id, version:fileVersion(record), type:record.mimeType, from:'files' })).catch(() => {});
    }
    return meta;
  }

  /**
   * Creates directory recursively
   * @param {string} dirPath
   * @param {{storage?: 'offline'|'online'}} options
   * @returns {Promise<Object>} Directory metadata
   */
  async mkdir(dirPath, { storage = 'offline' } = {}) {
    await this.init();
    const norm = normalizePath(dirPath);
    if (norm === '/') return await this.stat('/');

    const name = getBaseName(norm);
    if (!name || name === '.' || name === '..' || /[<>:"|?*]/.test(name)) {
      throw new Error(`Invalid folder name: "${name}"`);
    }

    const existing = await dbDriver.get(norm);
    if (existing) {
      if (!canReadFile(existing, getCurrentUser()?.id)) throw new Error('This folder belongs to another account.');
      if (existing.isDirectory) return existing;
      throw new Error(`A file already exists at ${norm}`);
    }

    const parentPath = getParentPath(norm);
    if (parentPath !== '/') {
      const parent = await this.stat(parentPath);
      if (!parent) await this.mkdir(parentPath, { storage });
      else if (!parent.isDirectory) throw new Error(`Folder not found: ${parentPath}`);
    }

    const now = Date.now();
    const dirRecord = {
      path: norm,
      name,
      parentPath,
      isDirectory: true,
      type: 'directory',
      size: 0,
      mimeType: 'inode/directory',
      createdAt: now,
      updatedAt: now,
      fileOwner: getCurrentUser()?.id || 'anonymous',
      storage
    };

    await dbDriver.put(dirRecord);
    this._notify();
    return dirRecord;
  }

  /**
   * Renames or moves a file or directory
   * @param {string} oldPath
   * @param {string} newPath
   * @returns {Promise<Object>}
   */
  async rename(oldPath, newPath, { expectedVersion, owner = getCurrentUser()?.id || 'anonymous' } = {}) {
    await this.init();
    const src = normalizePath(oldPath);
    const targetDst = newPath.includes('/') ? newPath : `${getParentPath(src)}/${newPath}`;
    const dst = normalizePath(targetDst);
    const record = await dbDriver.get(src);
    if (!record || !canReadFile(record, getCurrentUser()?.id)) throw new Error(`Not found: ${src}`);
    if (owner !== (getCurrentUser()?.id || 'anonymous') || (expectedVersion && fileVersion(record) !== expectedVersion)) throw new Error('This item changed. Select its current version first.');
    if (src === dst) return await this.stat(src);
    // Refuse moves that would orphan the item or silently replace another one.
    const dstParent = getParentPath(dst);
    if (dstParent && dstParent !== '/') {
      const parent = await dbDriver.get(dstParent);
      if ((!parent || !parent.isDirectory) && record.storage !== 'online') throw new Error(`Folder not found: ${dstParent}`);
    }
    if (await dbDriver.get(dst)) throw new Error(`Something already exists at ${dst}`);
    if (record.isDirectory && (dst + '/').startsWith(src + '/')) throw new Error('A folder cannot be moved into itself.');

    if (record.isDirectory) {
      // Move directory and all descendants
      const all = await dbDriver.listAllMeta();
      const descendants = all.filter(m => m.path === src || m.path.startsWith(src + '/'));
      if(descendants.some(item=>!canReadFile(item,getCurrentUser()?.id)))throw new Error('This folder contains work from another account.');

      // Write the destination before removing anything from the source. A
      // failed write must leave the original folder intact.
      for (const item of descendants) {
        const full = await dbDriver.get(item.path);
        const subSuffix = item.path.slice(src.length);
        const nextSubPath = normalizePath(dst + subSuffix);
        const nextSubParent = getParentPath(nextSubPath);

        await dbDriver.put({
          ...full,
          path: nextSubPath,
          name: getBaseName(nextSubPath),
          parentPath: nextSubParent,
          updatedAt: Date.now()
        });
      }
      for (const item of descendants) await dbDriver.delete(item.path);
    } else {
      const updated = {
        ...record,
        contentVersion: fileVersion(record),
        syncTicket: crypto.randomUUID(),
        path: dst,
        name: getBaseName(dst),
        parentPath: getParentPath(dst),
        updatedAt: Date.now()
      };
      if (record.storage === 'online') {
        updated.syncStatus = 'pending';
        updated.metadataOnly = !!record.storageUrl;
        updated.binaryData = await this.readFile(src,{encoding:'blob',storage:'online'});
        await dbDriver.put(updated);
        try { await this._syncOnline(updated); }
        catch (error) { updated.syncStatus = error.conflict ? 'conflict' : 'failed'; updated.syncError = error.message; await dbDriver.put(updated); throw error; }
      }
      await dbDriver.put(updated);
      await dbDriver.delete(src);
    }

    this._notify();
    return await this.stat(dst);
  }

  /**
   * Moves a file or directory
   * @param {string} srcPath
   * @param {string} dstPath
   */
  async move(srcPath, dstPath) {
    return await this.rename(srcPath, dstPath);
  }

  /**
   * Copies a file or folder
   * @param {string} srcPath
   * @param {string} dstPath
   */
  async copy(srcPath, dstPath, { expectedVersion } = {}) {
    await this.init();
    const src = normalizePath(srcPath);
    const dst = normalizePath(dstPath);
    const record = await dbDriver.get(src);
    if (!record || !canReadFile(record, getCurrentUser()?.id)) throw new Error(`Source not found: ${src}`);
    if (expectedVersion && fileVersion(record) !== expectedVersion) throw new Error('This item changed. Select its current version first.');
    if (src === dst || (record.isDirectory && dst.startsWith(src + '/'))) throw new Error('A folder cannot be copied into itself.');
    if (await dbDriver.get(dst)) throw new Error(`Something already exists at ${dst}`);

    if (record.isDirectory) {
      await this.mkdir(dst);
      const all = await dbDriver.listAllMeta();
      const descendants = all.filter(m => m.path.startsWith(src + '/'));
      if(descendants.some(item=>!canReadFile(item,getCurrentUser()?.id)))throw new Error('This folder contains work from another account.');
      for (const item of descendants) {
        const full = await dbDriver.get(item.path);
        const suffix = item.path.slice(src.length);
        const targetPath = normalizePath(dst + suffix);
        if (full.isDirectory) {
          await this.mkdir(targetPath);
        } else {
          await this.writeFile(targetPath, full.binaryData || full.content || '', {
            mimeType: full.mimeType
          });
        }
      }
    } else {
      await this.writeFile(dst, record.binaryData || record.content || '', {
        mimeType: record.mimeType
      });
    }

    this._notify();
    return await this.stat(dst);
  }

  /**
   * Deletes a file or directory recursively
   * @param {string} targetPath
   * @returns {Promise<boolean>}
   */
  async delete(targetPath, { expectedVersion, owner = getCurrentUser()?.id || 'anonymous' } = {}) {
    await this.init();
    const norm = normalizePath(targetPath);
    if (norm === '/' || DEFAULT_FOLDERS.some(f => f.path === norm)) {
      throw new Error(`Cannot delete protected system directory: ${norm}`);
    }

    const record = await dbDriver.get(norm);
    if (!record || !canReadFile(record, getCurrentUser()?.id)) return false;
    if (owner !== (getCurrentUser()?.id || 'anonymous') || (expectedVersion && fileVersion(record) !== expectedVersion)) throw new Error('This item changed. Select its current version first.');

    if (record.isDirectory) {
      const all = await dbDriver.listAllMeta();
      const targets = all.filter(m => m.path === norm || m.path.startsWith(norm + '/'));
      if(targets.some(item=>!canReadFile(item,getCurrentUser()?.id)))throw new Error('This folder contains work from another account.');
      for (const t of targets) {
        if (!t.isDirectory && t.storage === 'online' && t.id) await this._deleteOnline(t.id);
        await dbDriver.delete(t.path);
        // Text files are mirrored into the artifact store; drop the mirror
        // too, or the file resurfaces in Home after its folder is gone.
        if (!t.isDirectory && t.id) {
          try { legacyArtifacts.remove(t.id); } catch {}
        }
      }
    } else {
      if (record.storage === 'online' && record.id) await this._deleteOnline(record.id);
      await dbDriver.delete(norm);
      if (record.id) {
        try { legacyArtifacts.remove(record.id); } catch {}
      }
    }

    this._notify();
    return true;
  }

  /**
   * Deletes many files and folders at once: one listing, the online copies removed together,
   * one local transaction, one change notification. Folders take everything inside them.
   * @param {string[]} targetPaths
   * @returns {Promise<{ deleted: string[], missing: string[], failed: Array<{ path: string, error: string }> }>}
   */
  async deleteMany(targetPaths = []) {
    await this.init();
    const wanted = [...new Set(targetPaths.map(normalizePath))];
    const failed = [], missing = [];
    const all = await dbDriver.listAllMeta();
    const byPath = new Map(all.map((m) => [m.path, m]));
    const roots = [];
    for (const p of wanted) {
      if (p === '/' || DEFAULT_FOLDERS.some((f) => f.path === p)) { failed.push({ path: p, error: 'This folder cannot be deleted.' }); continue; }
      if (!byPath.has(p)) { missing.push(p); continue; }
      roots.push(p);
    }
    // Everything inside the folders being deleted goes too.
    const inside = (p) => roots.some((r) => p === r || p.startsWith(r + '/'));
    const targets = all.filter((m) => inside(m.path));
    // Online copies first, a hundred to a request, all requests at once. A root whose online
    // copies could not be removed is kept, so nothing is lost locally that still exists online.
    const online = targets.filter((t) => !t.isDirectory && t.storage === 'online' && t.id);
    const blocked = new Set();
    if (online.length) {
      const chunks = [];
      for (let i = 0; i < online.length; i += 100) chunks.push(online.slice(i, i + 100));
      const results = await Promise.allSettled(chunks.map((c) => this._deleteOnlineMany(c.map((t) => t.id))));
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') return;
        for (const t of chunks[i]) {
          const root = roots.find((x) => t.path === x || t.path.startsWith(x + '/'));
          if (root) blocked.add(root);
        }
      });
      for (const root of blocked) failed.push({ path: root, error: 'Could not remove the online copy. Check the connection and try again.' });
    }
    const done = roots.filter((r) => !blocked.has(r));
    const doomed = targets.filter((t) => done.some((r) => t.path === r || t.path.startsWith(r + '/')));
    if (doomed.length) {
      await dbDriver.deleteMany(doomed.map((t) => t.path));
      try { legacyArtifacts.removeMany?.(doomed.filter((t) => !t.isDirectory && t.id).map((t) => t.id)); } catch { /* mirror only */ }
      this._notify();
    }
    return { deleted: done, missing, failed };
  }

  /**
   * Returns all file and directory metadata records across the filesystem
   * @returns {Promise<Array<Object>>}
   */
  async listAllMeta() {
    await this.init();
    const records = await dbDriver.listAllMeta();
    const owner = getCurrentUser()?.id;
    return records.filter(record => canReadFile(record, owner) && (record.storage !== 'online' || (owner && record.onlineOwner === owner)));
  }

  /**
   * Deletes a file
   * @param {string} targetPath
   */
  async deleteFile(targetPath) {
    return this.delete(targetPath);
  }

  /**
   * Deletes a folder and all its contents
   * @param {string} targetPath
   */
  async deleteFolder(targetPath) {
    return this.delete(targetPath);
  }

  /**
   * Sets tags for a file or directory
   * @param {string} targetPath
   * @param {Array<string>} tags
   * @returns {Promise<Object|null>}
   */
  async setTags(targetPath, tags = []) {
    await this.init();
    const norm = normalizePath(targetPath);
    const record = await dbDriver.get(norm);
    if (!record) return null;
    const cleanTags = Array.isArray(tags) ? Array.from(new Set(tags.map(t => String(t).trim()).filter(Boolean))) : [];
    const updated = { ...record, tags: cleanTags, updatedAt: Date.now() };
    await dbDriver.put(updated);
    this._notify();
    return updated;
  }

  /**
   * Retrieves tags for a file or directory
   * @param {string} targetPath
   * @returns {Promise<Array<string>>}
   */
  async getTags(targetPath) {
    await this.init();
    const norm = normalizePath(targetPath);
    const record = await dbDriver.get(norm);
    return record?.tags || [];
  }

  /**
   * Adds a single tag
   * @param {string} targetPath
   * @param {string} tag
   */
  async addTag(targetPath, tag) {
    if (!tag) return;
    const current = await this.getTags(targetPath);
    if (!current.includes(tag)) {
      await this.setTags(targetPath, [...current, tag]);
    }
  }

  /**
   * Removes a single tag
   * @param {string} targetPath
   * @param {string} tag
   */
  async removeTag(targetPath, tag) {
    if (!tag) return;
    const current = await this.getTags(targetPath);
    await this.setTags(targetPath, current.filter(t => t !== tag));
  }

  /**
   * Search filesystem for matching names and text contents
   * @param {string} query
   * @param {string} rootPath
   * @returns {Promise<Array<Object>>}
   */
  async search(query = '', rootPath = '/') {
    await this.init();
    const q = String(query).toLowerCase().trim();
    if (!q) return [];
    const root = normalizePath(rootPath);

    const all = await dbDriver.listAllMeta();
    const owner = getCurrentUser()?.id;
    const inRoot = all.filter(m => canReadFile(m,owner) && (m.storage !== 'online' || m.onlineOwner === owner) && (root === '/' || m.path.startsWith(root + '/') || m.path === root));

    const results = [];
    for (const meta of inRoot) {
      if (meta.name.toLowerCase().includes(q) || meta.path.toLowerCase().includes(q)) {
        results.push(meta);
        continue;
      }
      if (meta.processedMetadata?.text?.toLowerCase().includes(q)) { results.push({...meta,matchedContent:true}); continue; }
      if (!meta.isDirectory && (meta.size || 0) < 500_000 && (/^text\//.test(meta.mimeType||'') || ['text','code','json','csv','markdown'].includes(kindFromFilename(meta.name)))) {
        try {
          const content = await this.readFile(meta.path, { encoding: 'utf-8', storage:meta.storage || 'offline' });
          if (content.toLowerCase().includes(q)) {
            results.push({ ...meta, matchedContent: true });
          }
        } catch {}
      }
    }
    return results;
  }

  /**
   * Compresses a folder into a ZIP archive saved in destination path
   * @param {string} sourceDirPath
   * @param {string} destZipPath
   * @returns {Promise<Object>} Metadata of created ZIP file
   */
  async compressDirectory(sourceDirPath, destZipPath) {
    const src = normalizePath(sourceDirPath);
    let dst = normalizePath(destZipPath);
    if (!dst.endsWith('.zip')) dst += '.zip';

    const all = await dbDriver.listAllMeta();
    const targets = all.filter(m => !m.isDirectory && m.path.startsWith(src + '/'));

    if (!targets.length) {
      throw new Error(`Directory is empty or contains no files to compress: ${src}`);
    }

    const zipEntries = [];
    for (const item of targets) {
      const relativePath = item.path.slice(src.length + 1);
      const data = await this.readFile(item.path, { encoding: 'binary' });
      zipEntries.push({ path: relativePath, data });
    }

    const zipBlob = await createZip(zipEntries);
    const savedMeta = await this.writeFile(dst, zipBlob, { mimeType: 'application/zip' });
    savedMeta.fileCount = targets.length;
    return savedMeta;
  }

  /**
   * Extracts a ZIP archive into a destination directory
   * @param {string} zipPath
   * @param {string} targetDirPath
   * @returns {Promise<Array<Object>>} List of extracted files
   */
  async extractArchive(zipPath, targetDirPath = '/') {
    const zipNorm = normalizePath(zipPath);
    const targetNorm = normalizePath(targetDirPath);

    const data = await this.readFile(zipNorm, { encoding: 'binary' });
    const entries = await extractZip(data);

    await this.mkdir(targetNorm);
    const createdFiles = [];

    for (const entry of entries) {
      const fullPath = normalizePath(`${targetNorm}/${entry.path}`);
      if (entry.isDirectory) {
        await this.mkdir(fullPath);
      } else {
        const fileMeta = await this.writeFile(fullPath, entry.data, {
          mimeType: getMimeType(entry.name)
        });
        createdFiles.push(fileMeta);
      }
    }

    return {
      extractedCount: createdFiles.length,
      files: createdFiles,
      targetDir: targetNorm
    };
  }

  /**
   * Moves files between this browser (Offline Files, under /Home and the other local folders)
   * and the account (Online Files, a flat /Online folder synced to Supabase). Folders move
   * their files. Names that already exist on the other side get " (2)", " (3)"…. The source is
   * removed only after its copy is written, so nothing is lost if a step fails.
   * @param {string[]} paths
   * @param {'online'|'offline'} to
   * @returns {Promise<{moved: number, failed: string[]}>}
   */
  async transfer(paths, to) {
    await this.init();
    if (to === 'online' && !getCurrentUser()) throw new Error('Sign in to keep files in your account.');
    const destRoot = to === 'online' ? '/Online' : '/Home';
    const files = [];
    const all = await dbDriver.listAllMeta();
    for (const raw of paths) {
      const p = normalizePath(raw);
      const rec = await dbDriver.get(p);
      if (!rec) continue;
      if (rec.isDirectory) files.push(...all.filter(m => !m.isDirectory && m.path.startsWith(p + '/')).map(m => m.path));
      else files.push(p);
    }
    const taken = new Set(all.filter(m => normalizePath(m.parentPath || getParentPath(m.path)) === destRoot).map(m => m.name.toLowerCase()));
    const freeName = (name) => {
      if (!taken.has(name.toLowerCase())) { taken.add(name.toLowerCase()); return name; }
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
      for (let i = 2; ; i++) { const n = `${stem} (${i})${ext}`; if (!taken.has(n.toLowerCase())) { taken.add(n.toLowerCase()); return n; } }
    };
    let moved = 0;
    const failed = [];
    for (const path of files) {
      let progress;
      try {
        const rec = await dbDriver.get(path);
        const destination = `${destRoot}/${freeName(rec.name)}`;
        const { beginTransfer } = await import('./file-transfer.js');
        progress = beginTransfer({ path: destination, sourcePath: path, pending: true, file: { ...rec, path: destination, parentPath: destRoot, storage: to }, tone: to === 'online' ? 'upload' : 'download', label: to === 'online' ? 'Uploading' : 'Downloading' });
        const data = await this.readFile(path, { encoding: 'blob', storage: rec.storage === 'online' ? 'online' : 'offline', onProgress: to === 'offline' ? progress.update : undefined });
        await this.writeFile(destination, data, { mimeType: rec.mimeType, storage: to, identity:rec.id, contentVersion:fileVersion(rec), onProgress: to === 'online' ? progress.update : undefined });
        await this.delete(path);
        moved++;
        progress.complete();
      } catch (err) {
        progress?.fail();
        failed.push(getBaseName(path));
        console.warn('[ToolboxFilesystem] Transfer failed:', path, err);
      }
    }
    // Folders that were emptied by a move to the account go too (not the built-in ones).
    for (const raw of paths) {
      const p = normalizePath(raw);
      const rec = await dbDriver.get(p);
      if (rec?.isDirectory && !DEFAULT_FOLDERS.some(f => f.path === p) && !failed.length) await this.delete(p).catch(() => {});
    }
    this._notify();
    return { moved, failed };
  }

  /** Removes a file's copy from the account (Online Files). */
  async _deleteOnline(id) {
    const user = getCurrentUser();
    const config = getSupabaseConfig();
    if (!user || !config.url || !config.anonKey || !id) throw new Error('Sign in to remove the online copy.');
    const res = await fetch(`${config.url}/rest/v1/saved_artifacts?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(user.id)}`, {
      method: 'DELETE',
      headers: { apikey: config.anonKey, Authorization: `Bearer ${user.token}` },
    });
    if (!res.ok && res.status !== 404) throw new Error(`Could not remove the online copy (${res.status}).`);
  }

  /** Removes many online copies in one request. */
  async _deleteOnlineMany(ids) {
    const user = getCurrentUser();
    const config = getSupabaseConfig();
    if (!user || !config.url || !config.anonKey) throw new Error('Sign in to remove the online copies.');
    const list = ids.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',');
    const res = await fetch(`${config.url}/rest/v1/saved_artifacts?id=in.(${encodeURIComponent(list)})&user_id=eq.${encodeURIComponent(user.id)}`, {
      method: 'DELETE',
      headers: { apikey: config.anonKey, Authorization: `Bearer ${user.token}` },
    });
    if (!res.ok && res.status !== 404) throw new Error(`Could not remove the online copies (${res.status}).`);
  }

  /* ---------------- Supabase Online Support ---------------- */

  async _listOnline(dirPath, { id } = {}) {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('Authentication required for Online Files.');
    }
    const config = getSupabaseConfig();
    if (!config.url || !config.anonKey) return [];

    try {
      const data = [];
      const seen = new Set();
      for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${config.url}/rest/v1/saved_artifacts?user_id=eq.${encodeURIComponent(user.id)}${id?`&id=eq.${encodeURIComponent(id)}`:''}&order=id&limit=1000&offset=${offset}`, {
        signal:AbortSignal.timeout(10000),
        headers: {
          'apikey': config.anonKey,
          'Authorization': `Bearer ${user.token}`
        }
      });
      if (!res.ok) throw new Error('Online files could not be loaded.');
      const page = await res.json();
      if (!Array.isArray(page)) throw new Error('Online files returned an invalid listing.');
      for(const item of page) { if(seen.has(item.id)) throw new Error('The online listing changed while loading. Refresh to try again.'); seen.add(item.id); }
      if(seen.size>100000) throw new Error('This account needs a filtered online listing. No cached files were removed.');
      data.push(...page);
      if (page.length < 1000) break;
      if (getCurrentUser()?.id !== user.id) throw new Error('The account changed while loading files.');
      }
      const records = data.filter(item=>!id||item.id===id).map(item => ({
        id: item.id,
        name: item.name,
        path: onlineFilePath(user.id, item.id, item.name),
        parentPath: '/Online',
        isDirectory: false,
        size: item.payload?.bytes || 0,
        kind: item.kind,
        createdAt: new Date(item.created_at).getTime(),
        updatedAt: new Date(item.updated_at).getTime(),
        storage: 'online',
        onlineOwner: user.id,
        fileOwner: user.id,
        remoteVersion: item.updated_at,
        contentVersion: item.payload?.contentVersion || item.updated_at,
        syncStatus: 'synced',
        storageUrl: item.storage_url || item.payload?.storageUrl,
        packed: item.payload?.packed === true,
        content: item.payload?.content ?? item.payload?.text ?? '',
        mimeType: item.payload?.mimeType || getMimeType(item.name)
      }));
      if (getCurrentUser()?.id !== user.id) throw new Error('The account changed while loading files.');
      // Reconcile the cached view, including renamed/deleted files and newer metadata.
      const cached = (await dbDriver.listAllMeta()).filter(record => record.storage === 'online' && record.onlineOwner === user.id && (!id||record.id===id));
      const priorById = new Map(cached.map(record => [record.id,record]));
      for (const record of records) {
        const prior = priorById.get(record.id);
        if (prior && fileVersion(prior) === fileVersion(record) && prior.processedMetadata) record.processedMetadata = prior.processedMetadata;
      }
      // Unacknowledged local writes must survive refreshes and remote deletions.
      for (const pending of cached.filter(record => ['pending','failed','conflict'].includes(record.syncStatus))) {
        const at = records.findIndex(record => record.id === pending.id);
        const full = await dbDriver.get(pending.path);
        if (at >= 0) records[at] = full; else records.push(full);
      }
      const paths = new Set(records.map(record => record.path));
      for (const record of cached) {
        if (getCurrentUser()?.id !== user.id) throw new Error('The account changed while loading files.');
        if (!paths.has(record.path)) await dbDriver.delete(record.path);
      }
      for (const record of records) {
        if (getCurrentUser()?.id !== user.id) throw new Error('The account changed while loading files.');
        const previous = await dbDriver.get(record.path);
        const unchanged = previous?.id === record.id && previous?.updatedAt === record.updatedAt && previous?.storageUrl === record.storageUrl && previous?.onlineOwner === user.id;
        await dbDriver.put(unchanged ? { ...previous, ...record, content: previous.content || record.content } : record);
      }
      this._notify();
      return records;
    } catch (error) { throw error; }
  }

  async _syncOnline(record, onProgress) {
    const user = getCurrentUser();
    if (!user) throw new Error('Sign in to save online files.');
    if(record.onlineOwner&&record.onlineOwner!==user.id) throw new Error('The account changed during save.');
    const config = getSupabaseConfig();
    if (!config.url || !config.anonKey) throw new Error('Online files are not configured.');

    let uploadedPath = null, committed = false, metadataAttempted = false, refused = false;
    try {
      // 1. Upload to Supabase Storage if binary
      let storageUrl = record.metadataOnly ? record.storageUrl : null;
      let packed = record.metadataOnly ? record.packed : false;
      if (!record.metadataOnly) {
        // Packed losslessly before upload when it shrinks (documents, PDFs, text); see transfer-pack.js.
        const { packForTransfer } = await import('./transfer-pack.js');
        const pack = await packForTransfer(new Blob([record.binaryData || record.content || ''], { type: record.mimeType }), { name: record.name, type: record.mimeType });
        packed = pack.packed;
        uploadedPath = `${record.id}/${crypto.randomUUID()}/${pack.packed ? `${record.name}.kpk` : record.name}`;
        const uploadRes = await uploadToSupabaseStorage('toolbox-files', uploadedPath, pack.blob, onProgress);
        storageUrl = uploadRes?.url || null;
        onProgress?.(0, 0); // Wait for metadata acknowledgement before showing completion.
      }
      // The bytes live in Storage: the record carries metadata (and text content only for
      // text files). Before, binaryData was also serialised into this JSON as {"0":..,"1":..},
      // about seven times the file's size, on every sync.
      const { binaryData, ...rest } = record;
      const { content, ...payloadRecord } = rest;

      // 2. Sync to saved_artifacts table
      if (getCurrentUser()?.id !== user.id) throw new Error('The account changed during upload.');
      metadataAttempted = true;
      const response = await fetch(`${config.url}/rest/v1/rpc/save_online_file`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.anonKey,
          'Authorization': `Bearer ${user.token}`,
        },
        body: JSON.stringify({
          p_id: record.id,
          p_expected_updated_at: record.remoteVersion || null,
          p_name: record.name,
          p_kind: record.kind || kindFromFilename(record.name) || 'file',
          p_storage_url: storageUrl,
          p_payload: {
            ...payloadRecord,
            bytes: record.size ?? record.binaryData?.byteLength ?? (typeof record.content === 'string' ? record.content.length : 0),
            storageUrl,
            ...(packed ? { packed: true } : {})
          }
        })
      });
      if (!response.ok) {
        refused = response.status>=400&&response.status<500&&response.status!==408;
        const error = new Error(response.status === 409 ? 'This file changed on another device. Your local copy is preserved; review both versions before retrying.' : response.status === 404 ? 'Online save needs the Files database update. Your local copy is preserved.' : 'Online save failed. Your local copy is preserved; retry syncing when connected.');
        error.conflict = response.status === 409; throw error;
      }
      committed = true;
      const saved = await response.json();
      if (!saved.updated_at) throw new Error('Online save returned no revision. Check the online copy before retrying.');
      if (getCurrentUser()?.id !== user.id) throw new Error('The account changed during save.');
      const oldPath = record.path;
      Object.assign(record, { remoteVersion: saved.updated_at, storageUrl: saved.storage_url || storageUrl, packed: saved.payload?.packed ?? packed, syncStatus: 'synced', syncError: null, path: onlineFilePath(user.id, record.id, record.name), parentPath: '/Online' });
      await dbDriver.put(record);
      if (oldPath !== record.path) await dbDriver.delete(oldPath);
      if(uploadedPath && saved.storage_url && saved.storage_url !== storageUrl) {
        try { await deleteFromSupabaseStorage('toolbox-files',uploadedPath); } catch { /* redundant retry upload */ }
      }
    } catch (err) {
      // A definitive refusal is safe to clean up; an uncertain network failure may
      // have committed, so leave its immutable upload for server reconciliation.
      if (!committed && uploadedPath && getCurrentUser()?.id === user.id && (!metadataAttempted || refused)) {
        try { await deleteFromSupabaseStorage('toolbox-files', uploadedPath); } catch { /* cleanup can be retried */ }
      }
      console.warn('[ToolboxFilesystem] Online sync warning:', err);
      throw err;
    }
  }

  async retryOnline(path) {
    const record = await dbDriver.get(normalizePath(path));
    if (!record || record.onlineOwner !== getCurrentUser()?.id || record.storage !== 'online') throw new Error('That online file was not found.');
    if (record.syncStatus === 'conflict') throw new Error('Review the remote version before retrying this conflict.');
    await this._syncOnline(record);
    this._notify();
    return this.statById(record.id, { storage: 'online' });
  }
}

export const fs = new ToolboxFilesystem();
ToolboxFilesystem.listAllMeta = async function() {
  return fs.listAllMeta();
};
