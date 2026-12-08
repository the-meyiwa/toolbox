import type { VfsNode } from './types';

export interface VfsDriver {
  get(path: string): Promise<VfsNode | undefined>;
  put(node: VfsNode): Promise<void>;
  delete(path: string): Promise<void>;
  listByParent(parent: string): Promise<VfsNode[]>;
  listAll(): Promise<VfsNode[]>;
  clear(): Promise<void>;
  isDurable(): boolean;
}

const DB_NAME = 'toolbox_vfs_v2';
const STORE_NAME = 'nodes';
const DB_VERSION = 1;

export class MemoryVfsDriver implements VfsDriver {
  private readonly nodes = new Map<string, VfsNode>();

  isDurable(): boolean {
    return false;
  }

  async get(path: string): Promise<VfsNode | undefined> {
    const node = this.nodes.get(path);
    return node ? cloneNode(node) : undefined;
  }

  async put(node: VfsNode): Promise<void> {
    this.nodes.set(node.path, cloneNode(node));
  }

  async delete(path: string): Promise<void> {
    this.nodes.delete(path);
  }

  async listByParent(parent: string): Promise<VfsNode[]> {
    const out: VfsNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.parent === parent && node.path !== parent) {
        out.push(cloneNode(node));
      }
    }
    return out;
  }

  async listAll(): Promise<VfsNode[]> {
    return [...this.nodes.values()].map(cloneNode);
  }

  async clear(): Promise<void> {
    this.nodes.clear();
  }
}

export class IndexedDbVfsDriver implements VfsDriver {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly fallback = new MemoryVfsDriver();
  private useFallback = false;

  isDurable(): boolean {
    return !this.useFallback && typeof indexedDB !== 'undefined';
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.useFallback || typeof indexedDB === 'undefined') {
      this.useFallback = true;
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              const store = db.createObjectStore(STORE_NAME, { keyPath: 'path' });
              store.createIndex('by_parent', 'parent', { unique: false });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        } catch (err) {
          reject(err);
        }
      }).catch((err) => {
        console.warn('[VFS] IndexedDB unavailable, falling back to memory store:', err);
        this.useFallback = true;
        this.dbPromise = null;
        throw err;
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  async get(path: string): Promise<VfsNode | undefined> {
    const db = await this.openDb();
    if (!db) return this.fallback.get(path);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(path);
      req.onsuccess = () => {
        const res = req.result as VfsNode | undefined;
        resolve(res ? cloneNode(res) : undefined);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async put(node: VfsNode): Promise<void> {
    const db = await this.openDb();
    if (!db) return this.fallback.put(node);
    const cloned = cloneNode(node);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('VFS write transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('VFS write transaction aborted'));
      tx.objectStore(STORE_NAME).put(cloned);
    });
  }

  async delete(path: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return this.fallback.delete(path);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('VFS delete transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('VFS delete transaction aborted'));
      tx.objectStore(STORE_NAME).delete(path);
    });
  }

  async listByParent(parent: string): Promise<VfsNode[]> {
    const db = await this.openDb();
    if (!db) return this.fallback.listByParent(parent);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_parent');
      const req = idx.getAll(parent);
      req.onsuccess = () => {
        const rows = (req.result as VfsNode[] | undefined) || [];
        resolve(rows.filter((n) => n.path !== parent).map(cloneNode));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async listAll(): Promise<VfsNode[]> {
    const db = await this.openDb();
    if (!db) return this.fallback.listAll();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as VfsNode[] | undefined) || [];
        resolve(rows.map(cloneNode));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    if (!db) return this.fallback.clear();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('VFS clear transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('VFS clear transaction aborted'));
      tx.objectStore(STORE_NAME).clear();
    });
  }
}

function cloneNode(node: VfsNode): VfsNode {
  return {
    ...node,
    content: node.content ? new Uint8Array(node.content) : undefined,
  };
}
