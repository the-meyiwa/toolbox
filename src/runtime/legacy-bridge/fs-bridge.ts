import type { ToolboxKernel } from '@kernel/kernel';
import { normalizePath } from '@kernel/vfs/path';
import { fs as legacyFs, type LegacyFsEntry } from '../../../legacy-toolbox/js/lib/filesystem.js';

const LEGACY_TOP_FOLDERS = new Set(['Documents', 'Projects', 'Downloads', 'Images']);

/**
 * Maps a legacy-toolbox offline path (e.g. `/Home/a.txt`, `/Documents/b.pdf`, `/Projects/c.js`)
 * into Rebirth's VFS path under `/home/...`.
 * Returns `null` for `/Online` or system-excluded paths.
 */
export function legacyPathToVfs(rawPath: string): string | null {
  const norm = normalizePath(rawPath);
  if (norm === '/' || norm === '/Online' || norm.startsWith('/Online/')) return null;
  if (norm === '/Home') return '/home';
  if (norm.startsWith('/Home/')) return `/home/${norm.slice('/Home/'.length)}`;
  const seg = norm.slice(1).split('/')[0] || '';
  if (LEGACY_TOP_FOLDERS.has(seg)) {
    return `/home${norm}`;
  }
  return `/home${norm}`;
}

/**
 * Maps a Rebirth VFS path under `/home/...` into legacy-toolbox's offline filesystem path.
 * Returns `null` for `/home/.Trash`, `/apps`, `/tmp`, or non-home paths.
 */
export function vfsPathToLegacy(rawPath: string): string | null {
  const norm = normalizePath(rawPath);
  if (norm === '/home') return '/Home';
  if (!norm.startsWith('/home/')) return null;
  if (norm === '/home/.Trash' || norm.startsWith('/home/.Trash/')) return null;
  const rel = norm.slice('/home/'.length);
  const firstSeg = rel.split('/')[0] || '';
  if (firstSeg.startsWith('.')) return null;
  if (LEGACY_TOP_FOLDERS.has(firstSeg)) {
    return `/${rel}`;
  }
  return `/Home/${rel}`;
}

/**
 * Bidirectionally bridges Rebirth's `kernel.vfs` (`/home/...`) and `legacy-toolbox/js/lib/filesystem.js`
 * (`fs` offline store) so files saved by ANY legacy tool (PDF Editor, Image tools, Scribe, Ledger,
 * Code Playground, Music Studio, Assistant) immediately appear in Rebirth Files & Home widgets, and
 * files uploaded or edited in Rebirth Files/Code Editor/Text Editor are immediately visible to all
 * legacy tools.
 */
export function installFilesystemBridge(kernel: ToolboxKernel): () => void {
  let disposed = false;
  let syncingFromLegacy = 0;
  let syncingFromVfs = 0;
  let legacySyncTimer: ReturnType<typeof setTimeout> | null = null;
  const knownLegacyFiles = new Map<string, string>(); // vfsPath -> `${updatedAt}:${size}`

  const entryStamp = (entry: LegacyFsEntry): string =>
    `${Number(entry.updatedAt ?? entry.modifiedAt ?? 0)}:${Number(entry.size ?? entry.bytes ?? 0)}`;

  const pullLegacyIntoVfs = async () => {
    if (disposed || syncingFromVfs > 0) return;
    syncingFromLegacy++;
    try {
      await legacyFs.init();
      const metas = await legacyFs.listAllMeta();
      const seenVfsPaths = new Set<string>();

      for (const meta of metas) {
        if (disposed) break;
        if (!meta?.path || meta.storage === 'online' || meta.path.startsWith('/Online')) continue;
        const vfsPath = legacyPathToVfs(meta.path);
        if (!vfsPath || vfsPath === '/home') continue;
        seenVfsPaths.add(vfsPath);

        if (meta.isDirectory) {
          if (!(await kernel.vfs.exists(vfsPath))) {
            await kernel.vfs.mkdir(vfsPath, { recursive: true }).catch(() => {});
          }
          continue;
        }

        const stamp = entryStamp(meta);
        const existingStat = await kernel.vfs.stat(vfsPath).catch(() => null);
        if (
          existingStat &&
          existingStat.kind === 'file' &&
          (knownLegacyFiles.get(vfsPath) === stamp ||
            (existingStat.size === Number(meta.size ?? meta.bytes ?? 0) &&
              existingStat.updatedAt >= Number(meta.updatedAt ?? meta.modifiedAt ?? 0)))
        ) {
          knownLegacyFiles.set(vfsPath, stamp);
          continue;
        }

        try {
          const data = await legacyFs.readFile(meta.path, {
            encoding: 'binary',
            storage: 'offline',
          });
          const bytes =
            data instanceof Uint8Array
              ? data
              : data instanceof Blob
                ? new Uint8Array(await data.arrayBuffer())
                : data instanceof ArrayBuffer
                  ? new Uint8Array(data)
                  : new TextEncoder().encode(String(data ?? ''));
          await kernel.vfs.writeFile(vfsPath, bytes, meta.mimeType || undefined);
          knownLegacyFiles.set(vfsPath, stamp);
        } catch {
          /* skip unreadable entry */
        }
      }

      // If a file previously mirrored from legacy was deleted in legacy, delete it from VFS too.
      for (const prevPath of Array.from(knownLegacyFiles.keys())) {
        if (!seenVfsPaths.has(prevPath)) {
          knownLegacyFiles.delete(prevPath);
          if (await kernel.vfs.exists(prevPath)) {
            await kernel.vfs.delete(prevPath, { recursive: true }).catch(() => {});
          }
        }
      }
    } catch {
      /* legacy IndexedDB unavailable in restricted environments */
    } finally {
      syncingFromLegacy--;
    }
  };

  const pushVfsFileToLegacy = async (vfsPath: string) => {
    const legacyPath = vfsPathToLegacy(vfsPath);
    if (!legacyPath || legacyPath === '/Home') return;
    syncingFromVfs++;
    try {
      await legacyFs.init();
      const stat = await kernel.vfs.stat(vfsPath).catch(() => null);
      if (!stat) return;
      if (stat.kind === 'directory') {
        await legacyFs.mkdir(legacyPath, { storage: 'offline' }).catch(() => {});
        return;
      }
      const bytes = await kernel.vfs.readFile(vfsPath);
      const written = await legacyFs.writeFile(legacyPath, bytes, {
        mimeType: stat.mimeType || undefined,
        storage: 'offline',
      });
      if (written) {
        knownLegacyFiles.set(vfsPath, entryStamp(written));
      }
    } catch {
      /* best effort mirror */
    } finally {
      syncingFromVfs--;
    }
  };

  const mirrorInitialVfsToLegacy = async () => {
    if (disposed) return;
    try {
      const nodes = await kernel.vfs.exportNodes();
      for (const node of nodes) {
        if (disposed || node.kind !== 'file') continue;
        const legacyPath = vfsPathToLegacy(node.path);
        if (!legacyPath) continue;
        const existing = await legacyFs.stat(legacyPath, { storage: 'offline' }).catch(() => null);
        if (!existing) {
          await pushVfsFileToLegacy(node.path);
        }
      }
    } catch {
      /* ignore */
    }
  };

  const offBus = kernel.bus.on('vfs:change', (ev) => {
    if (disposed || syncingFromLegacy > 0) return;
    if (ev.type === 'write' || ev.type === 'mkdir') {
      if (ev.path === '/') return;
      void pushVfsFileToLegacy(ev.path);
    } else if (ev.type === 'delete') {
      const legacyPath = vfsPathToLegacy(ev.path);
      if (!legacyPath) return;
      syncingFromVfs++;
      void legacyFs
        .init()
        .then(() => legacyFs.delete(legacyPath, { storage: 'offline' }))
        .catch(() => {})
        .finally(() => {
          knownLegacyFiles.delete(ev.path);
          syncingFromVfs--;
        });
    } else if (ev.type === 'rename' && ev.targetPath) {
      const fromLegacy = vfsPathToLegacy(ev.path);
      const toLegacy = vfsPathToLegacy(ev.targetPath);
      if (!fromLegacy || !toLegacy) {
        if (toLegacy) void pushVfsFileToLegacy(ev.targetPath);
        return;
      }
      syncingFromVfs++;
      void legacyFs
        .init()
        .then(() => legacyFs.rename(fromLegacy, toLegacy, { storage: 'offline' }))
        .catch(() => pushVfsFileToLegacy(ev.targetPath!))
        .finally(() => {
          knownLegacyFiles.delete(ev.path);
          syncingFromVfs--;
        });
    }
  });

  const offLegacy = legacyFs.onChange(() => {
    if (disposed || syncingFromVfs > 0) return;
    if (legacySyncTimer) clearTimeout(legacySyncTimer);
    legacySyncTimer = setTimeout(() => {
      legacySyncTimer = null;
      void pullLegacyIntoVfs();
    }, 120);
  });

  // Initial two-way hydration
  void pullLegacyIntoVfs().then(() => mirrorInitialVfsToLegacy());

  return () => {
    disposed = true;
    if (legacySyncTimer) clearTimeout(legacySyncTimer);
    offBus();
    offLegacy();
  };
}
