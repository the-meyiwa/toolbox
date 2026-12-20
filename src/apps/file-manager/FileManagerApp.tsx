import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Badge,
  Button,
  ContextMenu,
  Dialog,
  FileTypeIcon,
  Icon,
  Input,
  type ContextMenuItem,
} from '@design/index';
import type { LinuxCapabilities, RemoteLinuxEntry } from '@kernel/execution/execution-service';
import { basename, dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat, VfsUsage } from '@kernel/vfs/types';
import type { ToolboxSDK } from '@sdk/types';
import { formatBytes, formatTimestamp } from '../shared/format';

type ViewMode = 'list' | 'grid' | 'columns';
type SortField = 'name' | 'size' | 'updatedAt';

interface QuickLookContent {
  kind: 'text' | 'image' | 'csv' | 'pdf' | 'audio' | 'video' | 'binary';
  text?: string;
  imageUrl?: string;
  mediaUrl?: string;
  csvRows?: string[][];
  loading?: boolean;
}

function parseCsvPreview(raw: string, maxRows = 60): string[][] {
  const rows: string[][] = [];
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    rows.push(cells);
    if (rows.length >= maxRows) break;
  }
  return rows;
}

const isLinuxPath = (p: string): boolean => p.startsWith('linux:/');
const toLinuxRel = (p: string): string => p.replace(/^linux:\/?/, '');
const joinTargetPath = (dir: string, name: string): string =>
  isLinuxPath(dir) ? (toLinuxRel(dir) ? `${dir}/${name}` : `linux:/${name}`) : joinPath(dir, name);
const parentDirFor = (p: string): string => {
  if (!isLinuxPath(p)) return dirname(p);
  const rel = toLinuxRel(p);
  if (!rel) return 'linux:/';
  const idx = rel.lastIndexOf('/');
  return idx > 0 ? `linux:/${rel.slice(0, idx)}` : 'linux:/';
};

function mapRemoteEntryToStat(item: RemoteLinuxEntry): VfsStat {
  return {
    path: `linux:/${item.path}`,
    name: item.name,
    parent: parentDirFor(`linux:/${item.path}`),
    kind: item.kind,
    mimeType: item.kind === 'directory' ? 'inode/directory' : 'text/plain',
    size: item.size,
    createdAt: item.updatedAt,
    updatedAt: item.updatedAt,
    revision: 1,
  };
}

const QUICK_LOCATIONS = [
  { label: 'Home', path: '/home', icon: 'folder' as const },
  { label: 'Desktop', path: '/home/Desktop', icon: 'folder' as const },
  { label: 'Documents', path: '/home/Documents', icon: 'text' as const },
  { label: 'Downloads', path: '/home/Downloads', icon: 'download' as const },
  { label: 'Projects', path: '/home/Projects', icon: 'code' as const },
  { label: 'Temp', path: '/tmp', icon: 'folder' as const },
  { label: 'App Data', path: '/apps', icon: 'apps' as const },
  { label: 'Trash', path: '/home/.Trash', icon: 'trash' as const },
];

export default function FileManagerApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialDir =
    typeof sdk.app.launchArgs?.path === 'string' && sdk.app.launchArgs.path
      ? sdk.app.launchArgs.path
      : '/home';

  const vfs = sdk.system?.vfsRoot || sdk.fs;
  const linux = sdk.system?.execution?.linux;
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [cwd, setCwd] = useState(initialDir);
  const [history, setHistory] = useState<string[]>([initialDir]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [entries, setEntries] = useState<VfsStat[]>([]);
  const [columnEntries, setColumnEntries] = useState<Record<string, VfsStat[]>>({});
  const [selected, setSelected] = useState<VfsStat | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [usage, setUsage] = useState<VfsUsage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    items: ContextMenuItem[];
  }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  const [createDialog, setCreateDialog] = useState<'folder' | 'file' | null>(null);
  const [newName, setNewName] = useState('');
  const [renameTarget, setRenameTarget] = useState<VfsStat | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTargets, setDeleteTargets] = useState<VfsStat[]>([]);
  const [quickLookTarget, setQuickLookTarget] = useState<VfsStat | null>(null);
  const [quickLookContent, setQuickLookContent] = useState<QuickLookContent>({ kind: 'binary' });
  const [infoTarget, setInfoTarget] = useState<VfsStat | null>(null);
  const [showInspector, setShowInspector] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    switch (actionId) {
      case 'fm:new-folder':
        setNewName('');
        setCreateDialog('folder');
        break;
      case 'fm:new-file':
        setNewName('');
        setCreateDialog('file');
        break;
      case 'fm:refresh':
        void loadDir(cwd);
        break;
      case 'fm:view-grid':
        setViewMode('grid');
        break;
      case 'fm:view-list':
        setViewMode('list');
        break;
      case 'fm:view-columns':
        setViewMode('columns');
        break;
      case 'fm:toggle-inspector':
        setShowInspector((v) => !v);
        break;
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'file',
          label: 'File',
          items: [
            { id: 'fm:new-folder', label: 'New Folder' },
            { id: 'fm:new-file', label: 'New Text File' },
            { id: 'fm:refresh', label: 'Refresh' },
          ],
        },
        {
          id: 'view',
          label: 'View',
          items: [
            { id: 'fm:view-grid', label: 'Icon View', checked: viewMode === 'grid' },
            { id: 'fm:view-list', label: 'List View', checked: viewMode === 'list' },
            { id: 'fm:view-columns', label: 'Column View', checked: viewMode === 'columns' },
            {
              id: 'fm:toggle-inspector',
              label: showInspector ? 'Hide Inspector' : 'Show Inspector',
              separator: true,
            },
          ],
        },
      ])
      .catch(() => {});
  }, [sdk, viewMode, showInspector]);

  useEffect(() => {
    return sdk.menus.onAction((id) => menuActionRef.current(id));
  }, [sdk]);

  const loadDirRef = useRef<(path: string) => Promise<void>>(async () => {});
  useEffect(() => {
    if (!linux) return;
    let alive = true;
    const syncLinux = () => {
      void linux
        .getCapabilities()
        .then((caps) => {
          if (alive) setLinuxCaps(caps);
        })
        .catch(() => {});
    };
    syncLinux();
    const unsubs: Array<() => void> = [
      linux.environments.subscribeActiveEnvironment(() => {
        syncLinux();
        if (isLinuxPath(cwd)) void loadDirRef.current(cwd);
      }),
    ];
    if (sdk.system?.auth) {
      unsubs.push(sdk.system.auth.store.subscribe(syncLinux));
    }
    return () => {
      alive = false;
      for (const u of unsubs) u();
    };
  }, [cwd, linux, sdk.system?.auth]);

  const sortList = useCallback(
    (list: VfsStat[]) =>
      [...list].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        if (sortBy === 'size') return b.size - a.size || a.name.localeCompare(b.name);
        if (sortBy === 'updatedAt') return b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
        return a.name.localeCompare(b.name);
      }),
    [sortBy],
  );

  const columnPaths = useMemo(() => {
    if (isLinuxPath(cwd)) {
      const rel = toLinuxRel(cwd);
      const parts = rel.split('/').filter(Boolean);
      const chain = ['linux:/'];
      for (let i = 0; i < parts.length; i++) {
        chain.push(`linux:/${parts.slice(0, i + 1).join('/')}`);
      }
      return chain;
    }
    if (cwd === '/') return ['/'];
    const parts = cwd.split('/').filter(Boolean);
    const chain: string[] = [];
    if (parts[0] === 'home') {
      chain.push('/home');
      for (let i = 1; i < parts.length; i++) {
        chain.push(`/${parts.slice(0, i + 1).join('/')}`);
      }
    } else {
      chain.push('/');
      for (let i = 0; i < parts.length; i++) {
        chain.push(`/${parts.slice(0, i + 1).join('/')}`);
      }
    }
    return chain;
  }, [cwd]);

  const readAnyDir = useCallback(
    async (targetPath: string): Promise<VfsStat[]> => {
      if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Remote Linux filesystem is unavailable.');
        const remote = await linux.listRemoteFiles(toLinuxRel(targetPath));
        return remote.map(mapRemoteEntryToStat);
      }
      return vfs.readdir(targetPath);
    },
    [linux, vfs],
  );

  const loadDir = useCallback(
    async (targetPath: string) => {
      try {
        const list = await readAnyDir(targetPath);
        setEntries(list);
        setErrorMsg(null);
        setSelected((prev) => (prev ? list.find((e) => e.path === prev.path) || null : null));
        setSelectedPaths((prev) => {
          const valid = new Set(list.map((e) => e.path));
          const next = new Set([...prev].filter((p) => valid.has(p)));
          return next.size === prev.size ? prev : next;
        });
      } catch (err) {
        setEntries([]);
        setErrorMsg(err instanceof Error ? err.message : `Cannot read ${targetPath}`);
      }
      if (viewMode === 'columns') {
        const nextCols: Record<string, VfsStat[]> = {};
        for (const colPath of columnPaths) {
          try {
            nextCols[colPath] = await readAnyDir(colPath);
          } catch {
            nextCols[colPath] = [];
          }
        }
        setColumnEntries(nextCols);
      }
      if (sdk.system?.vfsRoot) {
        try {
          setUsage(await sdk.system.vfsRoot.getUsage());
        } catch {
          /* ignore */
        }
      }
    },
    [columnPaths, readAnyDir, sdk.system, viewMode],
  );
  loadDirRef.current = loadDir;

  const navigate = useCallback(
    (nextPath: string) => {
      setCwd(nextPath);
      setSelected(null);
      setSelectedPaths(new Set());
      setAnchorPath(null);
      setHistory((prev) => [...prev.slice(0, historyIdx + 1), nextPath]);
      setHistoryIdx((idx) => idx + 1);
      void sdk.window.setTitle(`File Manager — ${nextPath}`).catch(() => {});
    },
    [historyIdx, sdk.window],
  );

  useEffect(() => {
    void loadDir(cwd);
  }, [cwd, loadDir]);

  useEffect(() => {
    const offChange = sdk.system?.onVfsChange?.(() => {
      if (!isLinuxPath(cwd)) void loadDir(cwd);
    });
    const offIntent = sdk.intents.onHandle('open-directory', (payload) => {
      const target =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { path?: unknown }).path === 'string'
            ? (payload as { path: string }).path
            : '/home';
      navigate(target);
      return { path: target };
    });
    sdk.lifecycle.ready();
    return () => {
      offChange?.();
      offIntent();
    };
  }, [cwd, loadDir, navigate, sdk]);

  useEffect(() => {
    if (!quickLookTarget) {
      setQuickLookContent({ kind: 'binary' });
      return;
    }
    if (quickLookTarget.kind === 'directory') {
      setQuickLookContent({ kind: 'binary' });
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setQuickLookContent({ kind: 'binary', loading: true });

    const loadPreview = async () => {
      try {
        if (isLinuxPath(quickLookTarget.path)) {
          if (!linux) {
            if (active) setQuickLookContent({ kind: 'binary' });
            return;
          }
          const meta = await linux.readRemoteFileWithMeta(toLinuxRel(quickLookTarget.path));
          if (!active) return;
          if (meta.encoding === 'base64') {
            const isImg =
              quickLookTarget.mimeType.startsWith('image/') ||
              /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(quickLookTarget.name);
            const isPdf =
              quickLookTarget.mimeType === 'application/pdf' || /\.pdf$/i.test(quickLookTarget.name);
            if (isImg) {
              setQuickLookContent({
                kind: 'image',
                imageUrl: `data:${quickLookTarget.mimeType || 'image/png'};base64,${meta.content}`,
              });
            } else if (isPdf) {
              setQuickLookContent({
                kind: 'pdf',
                mediaUrl: `data:application/pdf;base64,${meta.content}`,
              });
            } else {
              setQuickLookContent({ kind: 'binary' });
            }
            return;
          }
          if (/\.csv$/i.test(quickLookTarget.name)) {
            setQuickLookContent({ kind: 'csv', csvRows: parseCsvPreview(meta.content) });
            return;
          }
          setQuickLookContent({ kind: 'text', text: meta.content.slice(0, 32768) });
          return;
        }
        if (
          (quickLookTarget.mimeType.startsWith('image/') ||
            quickLookTarget.mimeType === 'application/pdf' ||
            quickLookTarget.mimeType.startsWith('audio/') ||
            quickLookTarget.mimeType.startsWith('video/') ||
            /\.(pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i.test(quickLookTarget.name)) &&
          typeof URL.createObjectURL === 'function'
        ) {
          const bytes = await vfs.readFile(quickLookTarget.path);
          if (!active) return;
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          objectUrl = URL.createObjectURL(new Blob([copy.buffer], { type: quickLookTarget.mimeType }));
          if (quickLookTarget.mimeType.startsWith('image/')) {
            setQuickLookContent({ kind: 'image', imageUrl: objectUrl });
          } else if (
            quickLookTarget.mimeType === 'application/pdf' ||
            /\.pdf$/i.test(quickLookTarget.name)
          ) {
            setQuickLookContent({ kind: 'pdf', mediaUrl: objectUrl });
          } else if (
            quickLookTarget.mimeType.startsWith('audio/') ||
            /\.(mp3|wav|ogg|m4a)$/i.test(quickLookTarget.name)
          ) {
            setQuickLookContent({ kind: 'audio', mediaUrl: objectUrl });
          } else {
            setQuickLookContent({ kind: 'video', mediaUrl: objectUrl });
          }
          return;
        }
        const isTextLike =
          quickLookTarget.mimeType.startsWith('text/') ||
          quickLookTarget.mimeType.includes('json') ||
          quickLookTarget.mimeType.includes('javascript') ||
          quickLookTarget.mimeType.includes('typescript') ||
          quickLookTarget.mimeType.includes('xml') ||
          quickLookTarget.mimeType.includes('svg') ||
          /\.(md|txt|json|ts|tsx|js|jsx|css|html|svg|yaml|yml|csv|log|py|sh)$/i.test(
            quickLookTarget.name,
          );
        if (isTextLike && quickLookTarget.size <= 256 * 1024) {
          let raw = await vfs.readText(quickLookTarget.path);
          if (!active) return;
          if (/\.csv$/i.test(quickLookTarget.name)) {
            setQuickLookContent({ kind: 'csv', csvRows: parseCsvPreview(raw) });
            return;
          }
          if (quickLookTarget.name.endsWith('.json')) {
            try {
              raw = JSON.stringify(JSON.parse(raw), null, 2);
            } catch {
              /* show raw JSON if malformed */
            }
          }
          setQuickLookContent({ kind: 'text', text: raw.slice(0, 32768) });
          return;
        }
        if (active) setQuickLookContent({ kind: 'binary' });
      } catch {
        if (active) setQuickLookContent({ kind: 'binary' });
      }
    };

    void loadPreview();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [linux, quickLookTarget, vfs]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries;
    return sortList(visible);
  }, [entries, query, sortList]);

  const breadcrumbs = useMemo(() => {
    if (isLinuxPath(cwd)) {
      const rel = toLinuxRel(cwd);
      const parts = rel.split('/').filter(Boolean);
      return [
        { label: 'Linux', path: 'linux:/' },
        ...parts.map((part, i) => ({
          label: part,
          path: `linux:/${parts.slice(0, i + 1).join('/')}`,
        })),
      ];
    }
    if (cwd === '/') return [{ label: '/', path: '/' }];
    const parts = cwd.split('/').filter(Boolean);
    return [
      { label: '/', path: '/' },
      ...parts.map((part, i) => ({
        label: part,
        path: `/${parts.slice(0, i + 1).join('/')}`,
      })),
    ];
  }, [cwd]);

  const selectSingle = (item: VfsStat) => {
    setSelected(item);
    setSelectedPaths(new Set([item.path]));
    setAnchorPath(item.path);
  };

  const handleSelectItem = (item: VfsStat, event: MouseEvent, listScope = filteredEntries) => {
    if (event.shiftKey && anchorPath) {
      const idxA = listScope.findIndex((e) => e.path === anchorPath);
      const idxB = listScope.findIndex((e) => e.path === item.path);
      if (idxA >= 0 && idxB >= 0) {
        const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        setSelectedPaths(new Set(listScope.slice(lo, hi + 1).map((e) => e.path)));
        setSelected(item);
        return;
      }
    }
    if (event.ctrlKey || event.metaKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(item.path)) {
          next.delete(item.path);
        } else {
          next.add(item.path);
        }
        return next;
      });
      setSelected(item);
      setAnchorPath(item.path);
      return;
    }
    selectSingle(item);
  };

  const handleOpenEntry = async (item: VfsStat) => {
    if (item.kind === 'directory') {
      navigate(item.path);
      return;
    }
    if (isLinuxPath(item.path)) {
      if (sdk.system?.launchApp) {
        await sdk.system.launchApp('com.toolbox.code', {
          filePath: toLinuxRel(item.path),
          source: 'linux',
        });
      }
      return;
    }
    if (item.name.endsWith('.tbapp') && sdk.system?.launchApp) {
      await sdk.system.launchApp('com.toolbox.apps', { packagePath: item.path });
      return;
    }
    if (sdk.system?.openFile) {
      await sdk.system.openFile(item.path);
    }
  };

  const handleDuplicate = async (items: VfsStat[]) => {
    try {
      for (const item of items) {
        if (isLinuxPath(item.path)) {
          if (!linux || item.kind !== 'file') continue;
          const meta = await linux.readRemoteFileWithMeta(toLinuxRel(item.path));
          const dot = item.name.lastIndexOf('.');
          const base = dot > 0 ? item.name.slice(0, dot) : item.name;
          const ext = dot > 0 ? item.name.slice(dot) : '';
          const parent = parentDirFor(item.path);
          const candidate = joinTargetPath(parent, `${base} copy-${Date.now().toString(36).slice(-4)}${ext}`);
          if (meta.encoding === 'base64') {
            await linux.uploadRemoteFile(toLinuxRel(candidate), meta.content);
          } else {
            await linux.writeRemoteFile(toLinuxRel(candidate), meta.content, 'file');
          }
          continue;
        }
        const parentDir = dirname(item.path);
        const dot = item.name.lastIndexOf('.');
        const base = item.kind === 'file' && dot > 0 ? item.name.slice(0, dot) : item.name;
        const ext = item.kind === 'file' && dot > 0 ? item.name.slice(dot) : '';
        let candidate = joinPath(parentDir, `${base} copy${ext}`);
        let idx = 2;
        while (await vfs.exists(candidate)) {
          candidate = joinPath(parentDir, `${base} copy ${idx}${ext}`);
          idx++;
        }
        if (sdk.system?.vfsRoot) {
          await sdk.system.vfsRoot.copy(item.path, candidate);
        } else if (item.kind === 'file') {
          const bytes = await vfs.readFile(item.path);
          await vfs.writeFile(candidate, bytes, item.mimeType);
        } else {
          throw new Error('Folder duplication is unavailable.');
        }
      }
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed');
    }
  };

  const handleCreate = async () => {
    const clean = newName.trim();
    if (!clean || !createDialog) return;
    const targetPath = joinTargetPath(cwd, clean);
    try {
      if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Remote Linux filesystem is unavailable.');
        await linux.writeRemoteFile(
          toLinuxRel(targetPath),
          '',
          createDialog === 'folder' ? 'directory' : 'file',
        );
      } else if (createDialog === 'folder') {
        await vfs.mkdir(targetPath, { recursive: true });
      } else {
        await vfs.writeFile(targetPath, '', 'text/plain; charset=utf-8');
      }
      setCreateDialog(null);
      setNewName('');
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Creation failed');
    }
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const clean = renameValue.trim();
    if (!clean || clean === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    try {
      if (isLinuxPath(renameTarget.path)) {
        if (!linux) throw new Error('Remote Linux filesystem is unavailable.');
        const nextRemote = joinTargetPath(parentDirFor(renameTarget.path), clean);
        await linux.renameRemoteFile(toLinuxRel(renameTarget.path), toLinuxRel(nextRemote));
      } else {
        const nextPath = joinPath(dirname(renameTarget.path), clean);
        await vfs.rename(renameTarget.path, nextPath);
      }
      setRenameTarget(null);
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDelete = async () => {
    if (deleteTargets.length === 0) return;
    try {
      const vfsRoot = sdk.system?.vfsRoot;
      for (const target of deleteTargets) {
        if (isLinuxPath(target.path)) {
          await linux?.deleteRemoteFile(toLinuxRel(target.path));
        } else if (vfsRoot && !target.path.startsWith('/home/.Trash')) {
          await vfsRoot.moveToTrash(target.path);
        } else {
          await vfs.delete(target.path, { recursive: true });
        }
      }
      setDeleteTargets([]);
      setSelected(null);
      setSelectedPaths(new Set());
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleRestoreFromTrash = async (item: VfsStat) => {
    const vfsRoot = sdk.system?.vfsRoot;
    if (!vfsRoot) return;
    try {
      const restored = await vfsRoot.restoreFromTrash(item.path);
      await loadDir(cwd);
      void sdk.notifications.send({
        title: 'Restored from Trash',
        body: `Restored ${restored.name} to ${restored.parent}`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Restore failed');
    }
  };

  const handleEmptyTrash = async () => {
    const vfsRoot = sdk.system?.vfsRoot;
    if (!vfsRoot) return;
    try {
      const removed = await vfsRoot.emptyTrash();
      await loadDir(cwd);
      if (removed > 0) {
        void sdk.notifications.send({
          title: 'Trash Emptied',
          body: `Permanently removed ${removed} item${removed === 1 ? '' : 's'}.`,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to empty Trash');
    }
  };

  const handleExport = async (item: VfsStat) => {
    if (item.kind !== 'file') return;
    let blob: Blob;
    if (isLinuxPath(item.path)) {
      if (!linux) throw new Error('Remote Linux filesystem is unavailable.');
      blob = await linux.downloadRemoteFile(toLinuxRel(item.path));
    } else {
      const bytes = await vfs.readFile(item.path);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      blob = new Blob([copy.buffer], { type: item.mimeType || 'application/octet-stream' });
    }
    if (typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }
  };

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      for (const file of Array.from(files)) {
        if (isLinuxPath(cwd) && file.size > 8 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 8 MB remote upload limit.`);
        }
        const buf = new Uint8Array(await file.arrayBuffer());
        if (isLinuxPath(cwd)) {
          if (!linux) throw new Error('Remote Linux filesystem is unavailable.');
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            binary += String.fromCharCode(...buf.subarray(i, i + chunk));
          }
          await linux.uploadRemoteFile(toLinuxRel(joinTargetPath(cwd, file.name)), btoa(binary));
        } else {
          await vfs.writeFile(joinPath(cwd, file.name), buf, file.type || undefined);
        }
      }
      await sdk.notifications.send({
        title: `Imported ${files.length} file${files.length > 1 ? 's' : ''}`,
        body: cwd,
      });
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'File import failed.');
    }
  };

  const openItemContext = (e: MouseEvent, item: VfsStat) => {
    e.preventDefault();
    e.stopPropagation();

    const activeBatch =
      selectedPaths.size > 1 && selectedPaths.has(item.path)
        ? filteredEntries.filter((entry) => selectedPaths.has(entry.path))
        : [item];
    if (!selectedPaths.has(item.path)) {
      selectSingle(item);
    } else {
      setSelected(item);
    }

    const openLabel = item.name.endsWith('.tbapp')
      ? 'Install Package'
      : item.kind === 'directory'
        ? 'Open Folder'
        : 'Open';

    const openWithApps =
      item.kind === 'file' && !item.name.endsWith('.tbapp')
        ? sdk.system?.getAppsForFile?.(item.path) || []
        : [];

    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-item',
          label: openLabel,
          iconNode: (
            <FileTypeIcon
              name={item.name}
              kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
              size={14}
            />
          ),
          onSelect: () => void handleOpenEntry(item),
        },
        {
          id: 'quick-look',
          label: 'Quick Look',
          icon: 'eye',
          shortcut: 'Space',
          onSelect: () => setQuickLookTarget(item),
        },
        {
          id: 'get-info',
          label: 'Get Info',
          icon: 'info',
          shortcut: 'Ctrl+I',
          onSelect: () => setInfoTarget(item),
        },
        ...(openWithApps.length > 0
          ? [
              {
                id: 'open-with',
                label: 'Open With',
                icon: 'externalLink' as const,
                submenu: openWithApps.map((app) => ({
                  id: `open-with-${app.id}`,
                  label: app.name,
                  icon: app.icon.kind === 'builtin' ? app.icon.name : 'apps',
                  onSelect: () => {
                    void sdk.system?.openFile?.(item.path, app.id);
                  },
                })),
              },
            ]
          : []),
        {
          id: 'rename-item',
          label: 'Rename...',
          icon: 'edit',
          shortcut: 'F2',
          dividerBefore: true,
          onSelect: () => {
            setRenameTarget(item);
            setRenameValue(item.name);
          },
        },
        {
          id: 'duplicate-item',
          label: activeBatch.length > 1 ? `Duplicate (${activeBatch.length})` : 'Duplicate',
          icon: 'copy',
          onSelect: () => void handleDuplicate(activeBatch),
        },
        {
          id: 'copy-item-path',
          label: 'Copy Path',
          icon: 'copy',
          onSelect: () => void sdk.clipboard.writeText(item.path),
        },
        ...(item.kind === 'file'
          ? [
              {
                id: 'export-item',
                label: 'Export',
                icon: 'download' as const,
                onSelect: () => void handleExport(item),
              },
            ]
          : []),
        ...(cwd === '/home/.Trash'
          ? [
              {
                id: 'restore-item',
                label: 'Restore from Trash',
                icon: 'rotateCcw' as const,
                onSelect: () => void handleRestoreFromTrash(item),
              },
            ]
          : []),
        {
          id: 'delete-item',
          label:
            cwd === '/home/.Trash'
              ? activeBatch.length > 1
                ? `Delete Permanently (${activeBatch.length})`
                : 'Delete Permanently'
              : activeBatch.length > 1
                ? `Move to Trash (${activeBatch.length})`
                : 'Move to Trash',
          icon: 'trash',
          shortcut: 'Del',
          danger: true,
          dividerBefore: true,
          onSelect: () => setDeleteTargets(activeBatch),
        },
      ],
    });
  };

  const openBackgroundContext = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        { id: 'sec-dir', type: 'section', label: cwd === '/home/.Trash' ? 'Trash' : cwd },
        ...(cwd === '/home/.Trash'
          ? [
              {
                id: 'empty-trash',
                label: 'Empty Trash',
                icon: 'trash' as const,
                danger: true,
                onSelect: () => void handleEmptyTrash(),
              },
            ]
          : []),
        {
          id: 'new-folder',
          label: 'New Folder',
          icon: 'folder',
          onSelect: () => {
            setNewName('New Folder');
            setCreateDialog('folder');
          },
        },
        {
          id: 'new-file',
          label: 'New File',
          icon: 'file',
          onSelect: () => {
            setNewName('Untitled.txt');
            setCreateDialog('file');
          },
        },
        {
          id: 'import-files',
          label: 'Import Files...',
          icon: 'upload',
          onSelect: () => fileInputRef.current?.click(),
        },
        {
          id: 'view-submenu',
          label: 'View',
          icon: viewMode === 'columns' ? 'columns' : viewMode === 'grid' ? 'grid' : 'list',
          dividerBefore: true,
          submenu: [
            {
              id: 'view-list',
              label: 'List View',
              icon: 'list',
              checked: viewMode === 'list',
              onSelect: () => setViewMode('list'),
            },
            {
              id: 'view-grid',
              label: 'Grid View',
              icon: 'grid',
              checked: viewMode === 'grid',
              onSelect: () => setViewMode('grid'),
            },
            {
              id: 'view-columns',
              label: 'Column View',
              icon: 'columns',
              checked: viewMode === 'columns',
              onSelect: () => setViewMode('columns'),
            },
          ],
        },
        {
          id: 'sort-submenu',
          label: 'Sort By',
          icon: 'columns',
          submenu: [
            {
              id: 'sort-name',
              label: 'Name',
              checked: sortBy === 'name',
              onSelect: () => setSortBy('name'),
            },
            {
              id: 'sort-size',
              label: 'Size',
              checked: sortBy === 'size',
              onSelect: () => setSortBy('size'),
            },
            {
              id: 'sort-modified',
              label: 'Modified',
              checked: sortBy === 'updatedAt',
              onSelect: () => setSortBy('updatedAt'),
            },
          ],
        },
        {
          id: 'refresh-dir',
          label: 'Refresh',
          icon: 'refresh',
          dividerBefore: true,
          onSelect: () => void loadDir(cwd),
        },
        {
          id: 'copy-cwd',
          label: 'Copy Current Path',
          icon: 'copy',
          onSelect: () => void sdk.clipboard.writeText(cwd),
        },
        ...(sdk.system?.launchApp
          ? [
              {
                id: 'open-in-term',
                label: 'Open in Terminal',
                icon: 'terminal' as const,
                onSelect: () => void sdk.system?.launchApp?.('com.toolbox.terminal', { cwd }),
              },
            ]
          : []),
      ],
    });
  };

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx < history.length - 1;
  const canGoUp = cwd !== '/' && cwd !== 'linux:/';

  return (
    <div
      className="tb-app"
      onKeyDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          setSelectedPaths(new Set(filteredEntries.map((item) => item.path)));
          if (!selected && filteredEntries[0]) setSelected(filteredEntries[0]);
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && selected) {
          e.preventDefault();
          setInfoTarget((prev) => (prev?.path === selected.path ? null : selected));
          return;
        }
        if (e.key === ' ' && (selected || quickLookTarget) && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          if (quickLookTarget) {
            setQuickLookTarget(null);
          } else if (selected) {
            setQuickLookTarget(selected);
          }
        } else if (e.key === 'F2' && selected) {
          e.preventDefault();
          setRenameTarget(selected);
          setRenameValue(selected.name);
        } else if (e.key === 'Delete' && selected) {
          e.preventDefault();
          const targets =
            selectedPaths.size > 1
              ? filteredEntries.filter((entry) => selectedPaths.has(entry.path))
              : [selected];
          setDeleteTargets(targets);
        } else if (e.key === 'Enter' && selected && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          void handleOpenEntry(selected);
        } else if (e.key === 'Backspace' && canGoUp && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          navigate(parentDirFor(cwd));
        }
      }}
    >
      <div className="tb-app-toolbar">
        <Button
          size="sm"
          variant={showSidebar ? 'default' : 'ghost'}
          iconOnly
          aria-label="Toggle Locations Sidebar"
          title="Toggle Locations Sidebar"
          onClick={() => setShowSidebar((v) => !v)}
        >
          <Icon name="sidebar" size={14} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          disabled={!canGoBack}
          aria-label="Back"
          title="Back"
          onClick={() => {
            if (!canGoBack) return;
            const prevIdx = historyIdx - 1;
            const target = history[prevIdx];
            if (target) {
              setHistoryIdx(prevIdx);
              setCwd(target);
              setSelected(null);
              setSelectedPaths(new Set());
            }
          }}
        >
          <Icon name="arrowLeft" size={14} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          disabled={!canGoForward}
          aria-label="Forward"
          title="Forward"
          onClick={() => {
            if (!canGoForward) return;
            const nextIdx = historyIdx + 1;
            const target = history[nextIdx];
            if (target) {
              setHistoryIdx(nextIdx);
              setCwd(target);
              setSelected(null);
              setSelectedPaths(new Set());
            }
          }}
        >
          <Icon name="arrowRight" size={14} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          disabled={!canGoUp}
          aria-label="Up directory"
          title="Up directory"
          onClick={() => navigate(parentDirFor(cwd))}
        >
          <Icon name="arrowUp" size={14} />
        </Button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flex: 1,
            minWidth: 160,
            overflow: 'hidden',
          }}
          aria-label="Path breadcrumbs"
        >
          {breadcrumbs.map((bc, idx) => (
            <div key={bc.path} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              {idx > 0 ? <span style={{ color: 'var(--tb-text-muted)' }}>/</span> : null}
              <Button size="sm" variant="ghost" onClick={() => navigate(bc.path)}>
                {bc.label}
              </Button>
            </div>
          ))}
        </div>

        <Input
          placeholder="Filter files..."
          aria-label="Filter files"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 150, height: 26 }}
        />

        <Button
          size="sm"
          variant="ghost"
          iconOnly
          onClick={() =>
            setViewMode((v) => (v === 'list' ? 'grid' : v === 'grid' ? 'columns' : 'list'))
          }
          aria-label="Toggle view mode"
          title={
            viewMode === 'list'
              ? 'Switch to Grid View'
              : viewMode === 'grid'
                ? 'Switch to Column View'
                : 'Switch to List View'
          }
        >
          <Icon name={viewMode === 'columns' ? 'columns' : viewMode === 'grid' ? 'grid' : 'list'} size={14} />
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div className="tb-app-split">
        {showSidebar ? (
          <aside className="tb-app-sidebar" aria-label="Locations">
          <div className="tb-app-section-label">Locations</div>
          <div className="tb-app-list">
            {QUICK_LOCATIONS.map((loc) => (
              <button
                key={loc.path}
                type="button"
                className={`tb-app-list-item ${cwd === loc.path ? 'is-selected' : ''}`.trim()}
                onClick={() => navigate(loc.path)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  {loc.path === '/home/.Trash' ? (
                    <Icon name="trash" size={15} />
                  ) : (
                    <FileTypeIcon name={loc.label} kind="folder" size={16} />
                  )}
                  <span>{loc.label}</span>
                </span>
              </button>
            ))}
          </div>

          {linuxCaps?.available && linuxCaps?.authorized ? (
            <>
              <div className="tb-app-section-label" style={{ marginTop: 8 }}>
                Remote Linux
              </div>
              <div className="tb-app-list">
                <button
                  type="button"
                  className={`tb-app-list-item ${isLinuxPath(cwd) ? 'is-selected' : ''}`.trim()}
                  onClick={() => navigate('linux:/')}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Icon name="terminal" size={14} />
                    <span>Linux Workspace</span>
                  </span>
                </button>
              </div>
            </>
          ) : null}

          {usage ? (
            <div style={{ marginTop: 'auto', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                Storage: {formatBytes(usage.totalBytes)} / {formatBytes(usage.quotaBytes)}
              </div>
              <div className="tb-meter">
                <div
                  className="tb-meter-fill"
                  style={{
                    width: `${Math.min(100, Math.round((usage.totalBytes / Math.max(1, usage.quotaBytes)) * 100))}%`,
                  }}
                />
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--tb-text-muted)' }}>
                {usage.fileCount} files · {usage.directoryCount} folders
              </div>
            </div>
          ) : null}
          </aside>
        ) : null}

        <div
          className="tb-app-main"
          aria-label="Directory contents"
          onContextMenu={openBackgroundContext}
        >
          {errorMsg ? (
            <div className="tb-app-empty">
              <Icon name="alert" size={20} />
              <div>{errorMsg}</div>
              <Button size="sm" onClick={() => navigate('/home')}>
                Return to /home
              </Button>
            </div>
          ) : viewMode === 'columns' ? (
            <div className="tb-miller-wrap" aria-label="Miller columns">
              {columnPaths.map((colPath, colIdx) => {
                const rawList = columnEntries[colPath] || (colPath === cwd ? entries : []);
                const q = query.trim().toLowerCase();
                const colList = sortList(
                  colPath === cwd && q ? rawList.filter((e) => e.name.toLowerCase().includes(q)) : rawList,
                );
                const nextInChain = columnPaths[colIdx + 1];
                return (
                  <div key={colPath} className="tb-miller-col" aria-label={`Column ${colPath}`}>
                    <div className="tb-miller-col-head">
                      {colPath === '/' ? '/' : basename(colPath)}
                    </div>
                    {colList.length === 0 ? (
                      <div style={{ padding: 12, fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                        (empty)
                      </div>
                    ) : (
                      colList.map((item) => {
                        const isActiveDir = nextInChain === item.path;
                        const isSel = selectedPaths.has(item.path) || selected?.path === item.path;
                        return (
                          <button
                            key={item.path}
                            type="button"
                            className={`tb-miller-item ${isActiveDir || isSel ? 'is-selected' : ''}`.trim()}
                            onClick={(e) => {
                              if (item.kind === 'directory') {
                                navigate(item.path);
                              } else {
                                if (colPath !== cwd) {
                                  setCwd(colPath);
                                  setHistory((prev) => [...prev.slice(0, historyIdx + 1), colPath]);
                                  setHistoryIdx((idx) => idx + 1);
                                }
                                handleSelectItem(item, e, colList);
                              }
                            }}
                            onDoubleClick={() => void handleOpenEntry(item)}
                            onContextMenu={(e) => openItemContext(e, item)}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              <FileTypeIcon
                                name={item.name}
                                kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                                size={16}
                              />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.name}
                              </span>
                            </span>
                            {item.kind === 'directory' ? <Icon name="chevronRight" size={12} /> : null}
                          </button>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="tb-app-empty">
              <FileTypeIcon name={basename(cwd) || 'folder'} kind="folder" size={32} />
              <div>{query ? `No items match "${query}".` : 'This directory is empty.'}</div>
              <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                Right-click to create folders, create files, or import from disk.
              </div>
            </div>
          ) : viewMode === 'list' ? (
            <table className="tb-app-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>Modified</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((item) => {
                  const isSel = selectedPaths.has(item.path) || selected?.path === item.path;
                  return (
                    <tr
                      key={item.path}
                      className={isSel ? 'is-selected' : ''}
                      onClick={(e) => handleSelectItem(item, e)}
                      onDoubleClick={() => void handleOpenEntry(item)}
                      onContextMenu={(e) => openItemContext(e, item)}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <FileTypeIcon
                            name={item.name}
                            kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                            size={18}
                          />
                          <span>{item.name}</span>
                        </div>
                      </td>
                      <td style={{ color: 'var(--tb-text-secondary)' }}>
                        {item.kind === 'directory' ? 'Folder' : item.mimeType}
                      </td>
                      <td style={{ color: 'var(--tb-text-secondary)' }}>
                        {item.kind === 'directory' ? '--' : formatBytes(item.size)}
                      </td>
                      <td style={{ color: 'var(--tb-text-muted)' }}>
                        {formatTimestamp(item.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="tb-app-grid">
              {filteredEntries.map((item) => {
                const isSel = selectedPaths.has(item.path) || selected?.path === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    className={`tb-app-grid-card ${isSel ? 'is-selected' : ''}`.trim()}
                    onClick={(e) => handleSelectItem(item, e)}
                    onDoubleClick={() => void handleOpenEntry(item)}
                    onContextMenu={(e) => openItemContext(e, item)}
                  >
                    <FileTypeIcon
                      name={item.name}
                      kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                      size={32}
                    />
                    <span
                      style={{
                        fontSize: 11.5,
                        wordBreak: 'break-word',
                        maxWidth: '100%',
                      }}
                    >
                      {item.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {selected && showInspector ? (
          <aside className="tb-app-inspector" aria-label="Item inspector">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileTypeIcon
                name={selected.name}
                kind={selected.kind === 'directory' ? 'folder' : selected.mimeType || 'file'}
                size={24}
              />
              <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{selected.name}</div>
            </div>
            <Badge>{selected.kind}</Badge>

            <div>
              <div className="tb-app-kv-row">
                <span>Path</span>
                <span style={{ wordBreak: 'break-all', textAlign: 'right' }}>{selected.path}</span>
              </div>
              <div className="tb-app-kv-row">
                <span>MIME</span>
                <span>{selected.mimeType}</span>
              </div>
              <div className="tb-app-kv-row">
                <span>Size</span>
                <span>{selected.kind === 'directory' ? '--' : formatBytes(selected.size)}</span>
              </div>
              <div className="tb-app-kv-row">
                <span>Modified</span>
                <span>{formatTimestamp(selected.updatedAt)}</span>
              </div>
              <div className="tb-app-kv-row">
                <span>Revision</span>
                <span>r{selected.revision}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
              <Button size="sm" variant="primary" onClick={() => void handleOpenEntry(selected)}>
                {selected.name.endsWith('.tbapp')
                  ? 'Install Package'
                  : selected.kind === 'directory'
                    ? 'Open Folder'
                    : 'Open File'}
              </Button>
              <Button size="sm" onClick={() => setQuickLookTarget(selected)}>
                Quick Look
              </Button>
              <div style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                Right-click item for more actions
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      <div className="tb-app-statusbar">
        <span>{cwd}</span>
        <span>
          {selectedPaths.size > 1
            ? `${filteredEntries.length} items · ${selectedPaths.size} selected`
            : `${filteredEntries.length} items`}
        </span>
      </div>

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />

      <Dialog
        open={Boolean(quickLookTarget)}
        title={`Quick Look — ${quickLookTarget?.name || ''}`}
        onClose={() => setQuickLookTarget(null)}
        footer={
          <>
            <Button onClick={() => setQuickLookTarget(null)}>Close</Button>
            {quickLookTarget ? (
              <Button
                variant="primary"
                onClick={() => {
                  const target = quickLookTarget;
                  setQuickLookTarget(null);
                  void handleOpenEntry(target);
                }}
              >
                Open
              </Button>
            ) : null}
          </>
        }
      >
        {quickLookTarget ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
              <Badge>{quickLookTarget.kind}</Badge>
              <span>{quickLookTarget.mimeType}</span>
              {quickLookTarget.kind === 'file' ? <span>{formatBytes(quickLookTarget.size)}</span> : null}
            </div>
            {quickLookContent.loading ? (
              <div style={{ padding: 16, color: 'var(--tb-text-muted)' }}>Loading preview...</div>
            ) : quickLookContent.kind === 'image' && quickLookContent.imageUrl ? (
              <img
                src={quickLookContent.imageUrl}
                alt={quickLookTarget.name}
                className="tb-quicklook-img"
              />
            ) : quickLookContent.kind === 'csv' && quickLookContent.csvRows ? (
              <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--tb-border)', borderRadius: 4 }}>
                <table className="tb-app-table" aria-label="CSV preview table">
                  {quickLookContent.csvRows.length > 0 ? (
                    <thead>
                      <tr>
                        {quickLookContent.csvRows[0]!.map((cell, idx) => (
                          <th key={`h-${idx}`}>{cell}</th>
                        ))}
                      </tr>
                    </thead>
                  ) : null}
                  <tbody>
                    {quickLookContent.csvRows.slice(1).map((row, rIdx) => (
                      <tr key={`r-${rIdx}`}>
                        {row.map((cell, cIdx) => (
                          <td key={`c-${rIdx}-${cIdx}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : quickLookContent.kind === 'pdf' && quickLookContent.mediaUrl ? (
              <iframe
                src={quickLookContent.mediaUrl}
                title={`PDF Preview: ${quickLookTarget.name}`}
                style={{ width: '100%', height: 360, border: '1px solid var(--tb-border)', borderRadius: 4 }}
              />
            ) : quickLookContent.kind === 'audio' && quickLookContent.mediaUrl ? (
              <audio controls src={quickLookContent.mediaUrl} style={{ width: '100%' }} />
            ) : quickLookContent.kind === 'video' && quickLookContent.mediaUrl ? (
              <video
                controls
                src={quickLookContent.mediaUrl}
                style={{ width: '100%', maxHeight: 340, borderRadius: 4, background: '#000' }}
              />
            ) : quickLookContent.kind === 'text' ? (
              <pre className="tb-quicklook-pre">{quickLookContent.text}</pre>
            ) : (
              <div style={{ padding: 12, border: '1px solid var(--tb-border)', borderRadius: 6 }}>
                <div style={{ fontWeight: 600 }}>{quickLookTarget.path}</div>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginTop: 4 }}>
                  Modified {formatTimestamp(quickLookTarget.updatedAt)} · Revision r{quickLookTarget.revision}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(createDialog)}
        title={createDialog === 'folder' ? 'New Folder' : 'New File'}
        onClose={() => setCreateDialog(null)}
        footer={
          <>
            <Button onClick={() => setCreateDialog(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreate()}>
              Create
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tb-fm-new-name">Name inside {cwd}</label>
          <Input
            id="tb-fm-new-name"
            value={newName}
            autoFocus
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreate();
            }}
          />
        </div>
      </Dialog>

      <Dialog
        open={Boolean(renameTarget)}
        title="Rename Item"
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleRename()}>
              Rename
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tb-fm-rename">New name</label>
          <Input
            id="tb-fm-rename"
            value={renameValue}
            autoFocus
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRename();
            }}
          />
        </div>
      </Dialog>

      {(() => {
        const isPermanent =
          deleteTargets.length > 0 &&
          deleteTargets.every(
            (t) => isLinuxPath(t.path) || t.path.startsWith('/home/.Trash') || !sdk.system?.vfsRoot,
          );
        const title = isPermanent
          ? deleteTargets.length > 1
            ? `Delete ${deleteTargets.length} Items`
            : 'Delete Item'
          : deleteTargets.length > 1
            ? `Move ${deleteTargets.length} Items to Trash`
            : 'Move to Trash';
        return (
          <Dialog
            open={deleteTargets.length > 0}
            title={title}
            onClose={() => setDeleteTargets([])}
            footer={
              <>
                <Button onClick={() => setDeleteTargets([])}>Cancel</Button>
                <Button variant="danger" onClick={() => void handleDelete()}>
                  {isPermanent ? 'Delete Permanently' : 'Move to Trash'}
                </Button>
              </>
            }
          >
            {deleteTargets.length === 1 ? (
              <p>
                {isPermanent ? 'Permanently remove' : 'Move to Trash'}{' '}
                <strong>{deleteTargets[0]?.path}</strong>?
              </p>
            ) : (
              <p>
                {isPermanent ? 'Permanently remove' : 'Move to Trash'}{' '}
                <strong>{deleteTargets.length} selected items</strong>?
              </p>
            )}
          </Dialog>
        );
      })()}

      <Dialog
        open={Boolean(infoTarget)}
        title={`Info — ${infoTarget?.name || ''}`}
        onClose={() => setInfoTarget(null)}
        footer={
          <>
            <Button onClick={() => setInfoTarget(null)}>Close</Button>
            {infoTarget ? (
              <Button
                variant="primary"
                onClick={() => {
                  const target = infoTarget;
                  setInfoTarget(null);
                  setQuickLookTarget(target);
                }}
              >
                Quick Look
              </Button>
            ) : null}
          </>
        }
      >
        {infoTarget ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <FileTypeIcon
                name={infoTarget.name}
                kind={infoTarget.kind === 'directory' ? 'folder' : infoTarget.mimeType || 'file'}
                size={28}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, color: 'var(--tb-text)', wordBreak: 'break-word' }}>
                  {infoTarget.name}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', wordBreak: 'break-all' }}>
                  {infoTarget.path}
                </div>
              </div>
            </div>
            <div className="tb-divider" />
            <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: '6px 10px', fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-muted)' }}>Kind</span>
              <span>{infoTarget.kind === 'directory' ? 'Folder' : infoTarget.mimeType}</span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Size</span>
              <span className="tb-num">
                {infoTarget.kind === 'directory' ? '—' : formatBytes(infoTarget.size)}
              </span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Modified</span>
              <span className="tb-num">{formatTimestamp(infoTarget.updatedAt)}</span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Revision</span>
              <span className="tb-num">r{infoTarget.revision}</span>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
