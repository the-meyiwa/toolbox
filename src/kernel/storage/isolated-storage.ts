export interface AppStorageUsage {
  appId: string;
  keyCount: number;
  bytesUsed: number;
  maxKeys: number;
  maxBytes: number;
}

export class StorageQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

interface KvEntry {
  compositeKey: string;
  appId: string;
  key: string;
  valueJson: string;
  bytes: number;
  updatedAt: number;
}

const DB_NAME = 'toolbox_app_kv_v2';
const STORE_NAME = 'kv';
const DB_VERSION = 1;
const DEFAULT_MAX_KEYS = 500;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB per app partition

export class IsolatedStorageService {
  private readonly memory = new Map<string, KvEntry>();
  private dbPromise: Promise<IDBDatabase> | null = null;
  private useMemory = false;

  constructor(
    private readonly maxKeysPerApp = DEFAULT_MAX_KEYS,
    private readonly maxBytesPerApp = DEFAULT_MAX_BYTES,
  ) {}

  private compositeKey(appId: string, key: string): string {
    const cleanApp = appId.trim();
    if (!cleanApp || cleanApp.includes('::')) {
      throw new Error(`Invalid app namespace: "${appId}"`);
    }
    if (typeof key !== 'string' || !key || key.length > 256) {
      throw new Error('Storage key must be a non-empty string within 256 characters.');
    }
    return `${cleanApp}::${key}`;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.useMemory || typeof indexedDB === 'undefined') {
      this.useMemory = true;
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              const store = db.createObjectStore(STORE_NAME, { keyPath: 'compositeKey' });
              store.createIndex('by_app', 'appId', { unique: false });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('KV IndexedDB open failed'));
        } catch (err) {
          reject(err);
        }
      }).catch(() => {
        this.useMemory = true;
        this.dbPromise = null;
        throw new Error('fallback');
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  private async listAppEntries(appId: string): Promise<KvEntry[]> {
    const db = await this.openDb();
    if (!db) {
      const out: KvEntry[] = [];
      for (const entry of this.memory.values()) {
        if (entry.appId === appId) out.push(entry);
      }
      return out;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_app');
      const req = idx.getAll(appId);
      req.onsuccess = () => resolve((req.result as KvEntry[] | undefined) || []);
      req.onerror = () => reject(req.error);
    });
  }

  async get<T = unknown>(appId: string, key: string): Promise<T | null> {
    const ck = this.compositeKey(appId, key);
    const db = await this.openDb();
    let entry: KvEntry | undefined;
    if (!db) {
      entry = this.memory.get(ck);
    } else {
      entry = await new Promise<KvEntry | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(ck);
        req.onsuccess = () => resolve(req.result as KvEntry | undefined);
        req.onerror = () => reject(req.error);
      });
    }
    if (!entry) return null;
    return JSON.parse(entry.valueJson) as T;
  }

  async set(appId: string, key: string, value: unknown): Promise<void> {
    const ck = this.compositeKey(appId, key);
    const valueJson = JSON.stringify(value);
    if (valueJson === undefined) {
      throw new Error('Value cannot be serialized as JSON.');
    }
    const bytes = new TextEncoder().encode(valueJson).byteLength;
    const entries = await this.listAppEntries(appId);
    const existing = entries.find((e) => e.key === key);
    const nextKeyCount = existing ? entries.length : entries.length + 1;
    if (nextKeyCount > this.maxKeysPerApp) {
      throw new StorageQuotaError(`App "${appId}" exceeded maximum key limit (${this.maxKeysPerApp}).`);
    }
    const usedBytes = entries.reduce((sum, e) => sum + e.bytes, 0) - (existing?.bytes || 0);
    if (usedBytes + bytes > this.maxBytesPerApp) {
      throw new StorageQuotaError(`App "${appId}" exceeded storage quota (${this.maxBytesPerApp} bytes).`);
    }

    const record: KvEntry = {
      compositeKey: ck,
      appId,
      key,
      valueJson,
      bytes,
      updatedAt: Date.now(),
    };

    const db = await this.openDb();
    if (!db) {
      this.memory.set(ck, record);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('KV put transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('KV put transaction aborted'));
      tx.objectStore(STORE_NAME).put(record);
    });
  }

  async remove(appId: string, key: string): Promise<void> {
    const ck = this.compositeKey(appId, key);
    const db = await this.openDb();
    if (!db) {
      this.memory.delete(ck);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('KV remove transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('KV remove transaction aborted'));
      tx.objectStore(STORE_NAME).delete(ck);
    });
  }

  async keys(appId: string): Promise<string[]> {
    const entries = await this.listAppEntries(appId);
    return entries.map((e) => e.key).sort();
  }

  async clear(appId: string): Promise<void> {
    const entries = await this.listAppEntries(appId);
    const db = await this.openDb();
    if (!db) {
      for (const e of entries) this.memory.delete(e.compositeKey);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const e of entries) store.delete(e.compositeKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('KV clear transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('KV clear transaction aborted'));
    });
  }

  isDurable(): boolean {
    return !this.useMemory && typeof indexedDB !== 'undefined';
  }

  async usage(appId: string): Promise<AppStorageUsage> {
    const entries = await this.listAppEntries(appId);
    return {
      appId,
      keyCount: entries.length,
      bytesUsed: entries.reduce((sum, e) => sum + e.bytes, 0),
      maxKeys: this.maxKeysPerApp,
      maxBytes: this.maxBytesPerApp,
    };
  }

  async exportAll(): Promise<Array<{ appId: string; key: string; value: unknown }>> {
    const db = await this.openDb();
    let entries: KvEntry[];
    if (!db) {
      entries = [...this.memory.values()];
    } else {
      entries = await new Promise<KvEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as KvEntry[] | undefined) || []);
        req.onerror = () => reject(req.error);
      });
    }
    return entries
      .sort((a, b) => a.compositeKey.localeCompare(b.compositeKey))
      .map((entry) => ({
        appId: entry.appId,
        key: entry.key,
        value: JSON.parse(entry.valueJson) as unknown,
      }));
  }

  async importEntries(
    items: Array<{ appId: string; key: string; value: unknown }>,
  ): Promise<void> {
    for (const item of items) {
      await this.set(item.appId, item.key, item.value);
    }
  }

  async listAllUsage(): Promise<AppStorageUsage[]> {
    const db = await this.openDb();
    let entries: KvEntry[];
    if (!db) {
      entries = [...this.memory.values()];
    } else {
      entries = await new Promise<KvEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as KvEntry[] | undefined) || []);
        req.onerror = () => reject(req.error);
      });
    }

    const grouped = new Map<string, { keyCount: number; bytesUsed: number }>();
    for (const entry of entries) {
      const prev = grouped.get(entry.appId) || { keyCount: 0, bytesUsed: 0 };
      grouped.set(entry.appId, {
        keyCount: prev.keyCount + 1,
        bytesUsed: prev.bytesUsed + entry.bytes,
      });
    }

    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([appId, stats]) => ({
        appId,
        keyCount: stats.keyCount,
        bytesUsed: stats.bytesUsed,
        maxKeys: this.maxKeysPerApp,
        maxBytes: this.maxBytesPerApp,
      }));
  }
}
