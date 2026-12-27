import type { EventBus, KernelEvents } from '../event-bus';
import type { PerformanceMonitor } from '../perf/perf-monitor';
import { createStore, type Store } from '../store';
import { IndexedDbVfsDriver, type VfsDriver } from './idb-driver';
import { basename, dirname, guessMimeType, isSubpath, joinPath, normalizePath } from './path';
import {
  type ScopedVfs,
  type VfsAccessGrants,
  VfsError,
  type VfsNode,
  type VfsStat,
  type VfsUsage,
} from './types';

const DEFAULT_QUOTA_BYTES = 128 * 1024 * 1024; // 128 MiB local workspace quota
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SYSTEM_DIRS = [
  '/',
  '/home',
  '/home/Desktop',
  '/home/Documents',
  '/home/Downloads',
  '/home/Projects',
  '/home/.Trash',
  '/apps',
  '/tmp',
];

export const TRASH_DIR = '/home/.Trash';
const TRASH_META_PATH = '/home/.Trash/.metadata.json';

export interface TrashEntry {
  trashPath: string;
  name: string;
  originalPath: string;
  kind: 'file' | 'directory';
  size: number;
  trashedAt: number;
}

export class VfsService {
  private readonly driver: VfsDriver;
  private readonly bus: EventBus<KernelEvents>;
  private readonly quotaBytes: number;
  private readonly perf?: PerformanceMonitor;
  readonly usageStore: Store<VfsUsage>;
  private booted = false;
  private usageInitialized = false;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private channel: BroadcastChannel | null = null;

  constructor(
    bus: EventBus<KernelEvents>,
    driver: VfsDriver = new IndexedDbVfsDriver(),
    quotaBytes = DEFAULT_QUOTA_BYTES,
    perf?: PerformanceMonitor,
  ) {
    this.bus = bus;
    this.driver = driver;
    this.quotaBytes = quotaBytes;
    this.perf = perf;
    this.usageStore = createStore<VfsUsage>({
      totalBytes: 0,
      fileCount: 0,
      directoryCount: 0,
      quotaBytes,
    });
    if (typeof BroadcastChannel !== 'undefined' && this.driver.isDurable()) {
      try {
        this.channel = new BroadcastChannel('toolbox_vfs_v2');
        this.channel.onmessage = () => {
          void this.refreshUsage().then(() => {
            this.bus.emit('vfs:change', { type: 'write', path: '/' });
          });
        };
      } catch {
        this.channel = null;
      }
    }
  }

  dispose(): void {
    try {
      this.channel?.close();
    } catch {
      /* ignore */
    }
    this.channel = null;
  }

  isDurable(): boolean {
    return this.driver.isDurable();
  }

  private broadcastChange(): void {
    try {
      this.channel?.postMessage({ at: Date.now() });
    } catch {
      /* ignore */
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.catch(() => {});
    return run;
  }

  async boot(): Promise<void> {
    if (this.booted) return;
    await this.enqueue(async () => {
      if (this.booted) return;
      const now = Date.now();
      for (const dir of SYSTEM_DIRS) {
        const existing = await this.driver.get(dir);
        if (!existing) {
          await this.driver.put({
            path: dir,
            name: dir === '/' ? '/' : basename(dir),
            parent: dirname(dir),
            kind: 'directory',
            mimeType: 'inode/directory',
            size: 0,
            createdAt: now,
            updatedAt: now,
            revision: 1,
          });
        }
      }
      this.booted = true;
      await this.refreshUsage();
    });
  }

  async stat(rawPath: string): Promise<VfsStat> {
    const path = normalizePath(rawPath);
    const node = await this.driver.get(path);
    if (!node) throw new VfsError('NOT_FOUND', `Path not found: ${path}`);
    return toStat(node);
  }

  async exists(rawPath: string): Promise<boolean> {
    try {
      const path = normalizePath(rawPath);
      return Boolean(await this.driver.get(path));
    } catch {
      return false;
    }
  }

  async readdir(rawPath: string): Promise<VfsStat[]> {
    const path = normalizePath(rawPath);
    const dir = await this.driver.get(path);
    if (!dir) throw new VfsError('NOT_FOUND', `Directory not found: ${path}`);
    if (dir.kind !== 'directory') {
      throw new VfsError('NOT_A_DIRECTORY', `Not a directory: ${path}`);
    }
    const children = await this.driver.listByParent(path);
    return children
      .map(toStat)
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }

  async mkdir(rawPath: string, opts: { recursive?: boolean } = {}): Promise<VfsStat> {
    return this.enqueue(async () => {
      const path = normalizePath(rawPath);
      if (path === '/') return this.stat('/');
      const existing = await this.driver.get(path);
      if (existing) {
        if (existing.kind === 'directory' && opts.recursive) return toStat(existing);
        throw new VfsError('ALREADY_EXISTS', `Path already exists: ${path}`);
      }
      const parent = dirname(path);
      const parentNode = await this.driver.get(parent);
      let createdDirs = 0;
      if (!parentNode) {
        if (opts.recursive) {
          createdDirs = await this.mkdirInternal(parent);
        } else {
          throw new VfsError('NOT_FOUND', `Parent directory missing: ${parent}`);
        }
      } else if (parentNode.kind !== 'directory') {
        throw new VfsError('NOT_A_DIRECTORY', `Parent is not a directory: ${parent}`);
      }
      const now = Date.now();
      const node: VfsNode = {
        path,
        name: basename(path),
        parent,
        kind: 'directory',
        mimeType: 'inode/directory',
        size: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await this.driver.put(node);
      await this.applyUsageDelta(0, 0, createdDirs + 1);
      this.broadcastChange();
      this.bus.emit('vfs:change', { type: 'mkdir', path });
      return toStat(node);
    });
  }

  private async mkdirInternal(path: string): Promise<number> {
    if (path === '/' || (await this.driver.get(path))) return 0;
    const parentCount = await this.mkdirInternal(dirname(path));
    const now = Date.now();
    await this.driver.put({
      path,
      name: basename(path),
      parent: dirname(path),
      kind: 'directory',
      mimeType: 'inode/directory',
      size: 0,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    return parentCount + 1;
  }

  async readFile(rawPath: string): Promise<Uint8Array> {
    const t0 = performance.now();
    const path = normalizePath(rawPath);
    const node = await this.driver.get(path);
    if (!node) throw new VfsError('NOT_FOUND', `File not found: ${path}`);
    if (node.kind !== 'file') throw new VfsError('NOT_A_FILE', `Not a file: ${path}`);
    const out = new Uint8Array(node.content || new Uint8Array());
    this.perf?.recordStorage('read', performance.now() - t0);
    return out;
  }

  async readText(rawPath: string): Promise<string> {
    return decoder.decode(await this.readFile(rawPath));
  }

  async writeFile(
    rawPath: string,
    data: Uint8Array | string,
    mimeType?: string,
  ): Promise<VfsStat> {
    return this.enqueue(async () => {
      const t0 = performance.now();
      const path = normalizePath(rawPath);
      if (path === '/') throw new VfsError('INVALID_PATH', 'Cannot write to root directory.');
      const bytes = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
      const existing = await this.driver.get(path);
      if (existing && existing.kind !== 'file') {
        throw new VfsError('NOT_A_FILE', `Cannot overwrite directory with file: ${path}`);
      }
      const usage = this.usageInitialized ? this.usageStore.getState() : await this.refreshUsage();
      const delta = bytes.byteLength - (existing?.size || 0);
      if (usage.totalBytes + delta > this.quotaBytes) {
        throw new VfsError('QUOTA_EXCEEDED', 'Local workspace storage quota exceeded.');
      }

      const parent = dirname(path);
      const parentNode = await this.driver.get(parent);
      let createdDirs = 0;
      if (!parentNode) {
        createdDirs = await this.mkdirInternal(parent);
      } else if (parentNode.kind !== 'directory') {
        throw new VfsError('NOT_A_DIRECTORY', `Parent is not a directory: ${parent}`);
      }

      const now = Date.now();
      const node: VfsNode = {
        path,
        name: basename(path),
        parent,
        kind: 'file',
        mimeType: mimeType || existing?.mimeType || guessMimeType(path),
        size: bytes.byteLength,
        content: bytes,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        revision: (existing?.revision || 0) + 1,
      };
      await this.driver.put(node);
      await this.applyUsageDelta(delta, existing ? 0 : 1, createdDirs);
      this.broadcastChange();
      this.bus.emit('vfs:change', { type: 'write', path });
      this.perf?.recordStorage('write', performance.now() - t0);
      return toStat(node);
    });
  }

  async delete(rawPath: string, opts: { recursive?: boolean } = {}): Promise<void> {
    return this.enqueue(async () => {
      const t0 = performance.now();
      const path = normalizePath(rawPath);
      if (SYSTEM_DIRS.includes(path)) {
        throw new VfsError('PERMISSION_DENIED', `Protected system path cannot be deleted: ${path}`);
      }
      const node = await this.driver.get(path);
      if (!node) throw new VfsError('NOT_FOUND', `Path not found: ${path}`);
      if (node.kind === 'directory') {
        const children = await this.driver.listByParent(path);
        if (children.length > 0 && !opts.recursive) {
          throw new VfsError('NOT_EMPTY', `Directory is not empty: ${path}`);
        }
        await this.deleteSubtree(path);
        await this.refreshUsage();
      } else {
        await this.driver.delete(path);
        await this.applyUsageDelta(-node.size, -1, 0);
      }
      this.broadcastChange();
      this.bus.emit('vfs:change', { type: 'delete', path });
      this.perf?.recordStorage('delete', performance.now() - t0);
    });
  }

  private async deleteSubtree(dirPath: string): Promise<void> {
    const children = await this.driver.listByParent(dirPath);
    for (const child of children) {
      if (child.kind === 'directory') {
        await this.deleteSubtree(child.path);
      } else {
        await this.driver.delete(child.path);
      }
    }
    await this.driver.delete(dirPath);
  }

  async rename(fromRaw: string, toRaw: string): Promise<VfsStat> {
    return this.enqueue(async () => {
      const fromPath = normalizePath(fromRaw);
      const toPath = normalizePath(toRaw);
      if (SYSTEM_DIRS.includes(fromPath)) {
        throw new VfsError('PERMISSION_DENIED', `Protected system path cannot be moved: ${fromPath}`);
      }
      if (fromPath === toPath) return this.stat(fromPath);
      if (isSubpath(fromPath, toPath)) {
        throw new VfsError('INVALID_PATH', 'Cannot move a directory inside itself.');
      }
      const src = await this.driver.get(fromPath);
      if (!src) throw new VfsError('NOT_FOUND', `Source not found: ${fromPath}`);
      if (await this.driver.get(toPath)) {
        throw new VfsError('ALREADY_EXISTS', `Destination already exists: ${toPath}`);
      }
      const dstParent = dirname(toPath);
      const dstParentNode = await this.driver.get(dstParent);
      if (!dstParentNode) {
        await this.mkdirInternal(dstParent);
      } else if (dstParentNode.kind !== 'directory') {
        throw new VfsError('NOT_A_DIRECTORY', `Destination parent is not a directory: ${dstParent}`);
      }

      const allNodes = await this.driver.listAll();
      const now = Date.now();
      const targets =
        src.kind === 'directory'
          ? allNodes.filter((n) => n.path === fromPath || n.path.startsWith(`${fromPath}/`))
          : [src];

      for (const item of targets) {
        const suffix = item.path.slice(fromPath.length);
        const nextPath = `${toPath}${suffix}`;
        await this.driver.delete(item.path);
        await this.driver.put({
          ...item,
          path: nextPath,
          name: basename(nextPath),
          parent: dirname(nextPath),
          updatedAt: now,
          revision: item.revision + 1,
        });
      }
      await this.refreshUsage();
      this.broadcastChange();
      this.bus.emit('vfs:change', { type: 'rename', path: fromPath, targetPath: toPath });
      return this.stat(toPath);
    });
  }

  async copy(fromRaw: string, toRaw: string): Promise<VfsStat> {
    const fromPath = normalizePath(fromRaw);
    const toPath = normalizePath(toRaw);
    const src = await this.driver.get(fromPath);
    if (!src) throw new VfsError('NOT_FOUND', `Source not found: ${fromPath}`);
    if (src.kind === 'file') {
      return this.writeFile(toPath, src.content || new Uint8Array(), src.mimeType);
    }
    await this.mkdir(toPath, { recursive: true });
    const children = await this.driver.listByParent(fromPath);
    for (const child of children) {
      await this.copy(child.path, joinPath(toPath, child.name));
    }
    return this.stat(toPath);
  }

  async getUsage(): Promise<VfsUsage> {
    return this.refreshUsage();
  }

  async exportNodes(): Promise<VfsNode[]> {
    return this.driver.listAll();
  }

  async importNodes(nodes: VfsNode[]): Promise<void> {
    return this.enqueue(async () => {
      await this.driver.clear();
      const now = Date.now();
      for (const node of nodes) {
        await this.driver.put(node);
      }
      for (const dir of SYSTEM_DIRS) {
        if (!(await this.driver.get(dir))) {
          await this.driver.put({
            path: dir,
            name: dir === '/' ? '/' : basename(dir),
            parent: dirname(dir),
            kind: 'directory',
            mimeType: 'inode/directory',
            size: 0,
            createdAt: now,
            updatedAt: now,
            revision: 1,
          });
        }
      }
      await this.refreshUsage();
      this.broadcastChange();
      this.bus.emit('vfs:change', { type: 'write', path: '/' });
    });
  }

  private async computeUsage(): Promise<VfsUsage> {
    const nodes = await this.driver.listAll();
    let totalBytes = 0;
    let fileCount = 0;
    let directoryCount = 0;
    for (const node of nodes) {
      if (node.kind === 'file') {
        fileCount++;
        totalBytes += node.size;
      } else {
        directoryCount++;
      }
    }
    return {
      totalBytes,
      fileCount,
      directoryCount,
      quotaBytes: this.quotaBytes,
    };
  }

  private async refreshUsage(): Promise<VfsUsage> {
    const usage = await this.computeUsage();
    this.usageInitialized = true;
    this.usageStore.setState(usage);
    return usage;
  }

  private async applyUsageDelta(
    bytesDelta: number,
    fileDelta: number,
    dirDelta: number,
  ): Promise<void> {
    if (!this.usageInitialized) {
      await this.refreshUsage();
      return;
    }
    const prev = this.usageStore.getState();
    this.usageStore.setState({
      totalBytes: Math.max(0, prev.totalBytes + bytesDelta),
      fileCount: Math.max(0, prev.fileCount + fileDelta),
      directoryCount: Math.max(0, prev.directoryCount + dirDelta),
      quotaBytes: this.quotaBytes,
    });
  }

  /**
   * Produces a sandbox-enforced VFS facade for a specific application instance.
   * Cross-app partitions (/apps/<other>) are NEVER accessible.
   */
  createScopedVfs(appId: string, grants: VfsAccessGrants): ScopedVfs {
    const safeAppId = appId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const privateRoot = `/apps/${safeAppId}/data`;

    const assertReadable = (raw: string): string => {
      const path = normalizePath(raw);
      if (grants.storage && isSubpath(privateRoot, path)) return path;
      if (grants.allowedPaths?.some((allowed) => isSubpath(allowed, path))) return path;
      if (grants.fsRead && (isSubpath('/home', path) || isSubpath('/tmp', path))) return path;
      throw new VfsError('PERMISSION_DENIED', `App "${appId}" lacks read access to ${path}`);
    };

    const assertWritable = (raw: string): string => {
      const path = normalizePath(raw);
      if (grants.storage && isSubpath(privateRoot, path)) return path;
      if (grants.allowedPaths?.some((allowed) => isSubpath(allowed, path)) && grants.fsWrite) return path;
      if (grants.fsWrite && (isSubpath('/home', path) || isSubpath('/tmp', path))) return path;
      throw new VfsError('PERMISSION_DENIED', `App "${appId}" lacks write access to ${path}`);
    };

    return {
      stat: async (p) => this.stat(assertReadable(p)),
      exists: async (p) => {
        const checked = assertReadable(p);
        return this.exists(checked);
      },
      readdir: async (p) => {
        const checked = assertReadable(p);
        if (grants.storage && checked === privateRoot && !(await this.exists(privateRoot))) {
          await this.mkdir(privateRoot, { recursive: true });
        }
        return this.readdir(checked);
      },
      mkdir: async (p, opts) => this.mkdir(assertWritable(p), opts),
      readFile: async (p) => this.readFile(assertReadable(p)),
      readText: async (p) => this.readText(assertReadable(p)),
      writeFile: async (p, data, mime) => this.writeFile(assertWritable(p), data, mime),
      delete: async (p, opts) => {
        const checked = assertWritable(p);
        if (checked === privateRoot) {
          throw new VfsError('PERMISSION_DENIED', 'Cannot delete root app partition.');
        }
        return this.delete(checked, opts);
      },
      rename: async (fromP, toP) => this.rename(assertWritable(fromP), assertWritable(toP)),
      copy: async (fromP, toP) => this.copy(assertReadable(fromP), assertWritable(toP)),
    };
  }

  private async readTrashMeta(): Promise<Record<string, { originalPath: string; trashedAt: number }>> {
    try {
      if (!(await this.exists(TRASH_META_PATH))) return {};
      const raw = await this.readText(TRASH_META_PATH);
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private async writeTrashMeta(
    meta: Record<string, { originalPath: string; trashedAt: number }>,
  ): Promise<void> {
    if (!(await this.exists(TRASH_DIR))) {
      await this.mkdir(TRASH_DIR, { recursive: true });
    }
    await this.writeFile(TRASH_META_PATH, JSON.stringify(meta, null, 2), 'application/json');
  }

  async moveToTrash(rawPath: string): Promise<TrashEntry> {
    const target = normalizePath(rawPath);
    if (SYSTEM_DIRS.includes(target)) {
      throw new VfsError('PERMISSION_DENIED', `Cannot move system directory "${target}" to Trash.`);
    }
    if (isSubpath(TRASH_DIR, target)) {
      throw new VfsError('INVALID_PATH', 'Item is already in Trash.');
    }
    const stat = await this.stat(target);
    if (!(await this.exists(TRASH_DIR))) {
      await this.mkdir(TRASH_DIR, { recursive: true });
    }
    const name = basename(target);
    let trashPath = joinPath(TRASH_DIR, name);
    if (await this.exists(trashPath)) {
      trashPath = joinPath(TRASH_DIR, `${Date.now().toString(36)}-${name}`);
    }
    await this.rename(target, trashPath);
    const trashedAt = Date.now();
    const meta = await this.readTrashMeta();
    meta[trashPath] = { originalPath: target, trashedAt };
    await this.writeTrashMeta(meta);
    return {
      trashPath,
      name: basename(trashPath),
      originalPath: target,
      kind: stat.kind,
      size: stat.size,
      trashedAt,
    };
  }

  async listTrash(): Promise<TrashEntry[]> {
    if (!(await this.exists(TRASH_DIR))) return [];
    const entries = await this.readdir(TRASH_DIR);
    const meta = await this.readTrashMeta();
    return entries
      .filter((e) => e.path !== TRASH_META_PATH)
      .map((e) => ({
        trashPath: e.path,
        name: e.name,
        originalPath: meta[e.path]?.originalPath || joinPath('/home/Documents', e.name),
        kind: e.kind,
        size: e.size,
        trashedAt: meta[e.path]?.trashedAt || e.updatedAt,
      }))
      .sort((a, b) => b.trashedAt - a.trashedAt);
  }

  async restoreFromTrash(rawTrashPath: string): Promise<VfsStat> {
    const trashPath = normalizePath(rawTrashPath);
    if (!isSubpath(TRASH_DIR, trashPath) || trashPath === TRASH_DIR || trashPath === TRASH_META_PATH) {
      throw new VfsError('INVALID_PATH', 'Item is not in Trash.');
    }
    const meta = await this.readTrashMeta();
    let dest = meta[trashPath]?.originalPath || joinPath('/home/Documents', basename(trashPath));
    const parentDir = dirname(dest);
    if (!(await this.exists(parentDir))) {
      await this.mkdir(parentDir, { recursive: true });
    }
    if (await this.exists(dest)) {
      const base = basename(dest);
      dest = joinPath(parentDir, `restored-${Date.now().toString(36)}-${base}`);
    }
    const restored = await this.rename(trashPath, dest);
    delete meta[trashPath];
    await this.writeTrashMeta(meta);
    return restored;
  }

  async emptyTrash(): Promise<number> {
    if (!(await this.exists(TRASH_DIR))) return 0;
    const entries = await this.readdir(TRASH_DIR);
    let count = 0;
    for (const entry of entries) {
      if (entry.path === TRASH_META_PATH) continue;
      await this.delete(entry.path, { recursive: true });
      count++;
    }
    await this.writeTrashMeta({});
    return count;
  }
}

function toStat(node: VfsNode): VfsStat {
  return {
    path: node.path,
    name: node.name,
    parent: node.parent,
    kind: node.kind,
    mimeType: node.mimeType,
    size: node.size,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    revision: node.revision,
  };
}
