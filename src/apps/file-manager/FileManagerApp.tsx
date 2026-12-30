import './files.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  Badge,
  Button,
  ContextMenu,
  Dialog,
  FileTypeIcon,
  Icon,
  Input,
  SelectMenu,
  type ContextMenuItem,
} from '@design/index';
import {
  FOLDER_COLORS,
  FOLDER_GLYPH_OPTIONS,
  detectSystemFolderPreset,
  getCustomFolderIcon,
  resetCustomFolderIcon,
  setCustomFolderIcon,
  type FolderColorId,
  type FolderGlyphId,
} from '../../design-system/FileTypeIcon';
import type { LinuxCapabilities } from '@kernel/execution/execution-service';
import { DEFAULT_SETTINGS, PERMANENT_DOCK_APP_ID } from '@kernel/settings/settings-service';
import { basename, dirname } from '@kernel/vfs/path';
import type { VfsStat, VfsUsage } from '@kernel/vfs/types';
import { getEffectiveCategory } from '@runtime/app-policy';
import type { InstalledAppRecord } from '@runtime/manifest';
import { AppIconView } from '@shell/AppIconView';
import { setDockDragData } from '@shell/dock-dnd';
import type { ToolboxSDK } from '@sdk/types';
import { fs as legacyCloudFs } from '../../../legacy-toolbox/js/lib/filesystem.js';
import { getCurrentUser, onAuthChange } from '../../../legacy-toolbox/js/lib/supabase.js';
import { formatBytes } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';
import { FilesBreadcrumbs } from './FilesBreadcrumbs';
import { FilesPreviewPanel } from './FilesPreviewPanel';
import { FilesSidebar } from './FilesSidebar';
import {
  buildPreviewFromBytes,
  extOf,
  folderDisplayName,
  formatRelativeDate,
  isImageName,
  isLinuxPath,
  isOnlineCloudPath,
  joinTargetPath,
  kindLabelOf,
  loadFilesPreferences,
  loadRecentAccessMap,
  loadStarredPaths,
  mapRemoteEntryToStat,
  matchesTypeFilter,
  parentDirFor,
  recordRecentAccess,
  saveFilesPreferences,
  saveStarredPaths,
  sortEntries,
  toLinuxRel,
  validateEntryName,
} from './file-helpers';
import type {
  FileClipboard,
  FileTypeFilter,
  FilesPreferences,
  FilesViewMode,
  PreviewData,
  PreviewPanelTab,
  SidebarLocation,
  SortDir,
  SortKey,
  UploadProgressItem,
  VirtualSectionId,
} from './types';

type CloudFsEntry = {
  path: string;
  name?: string;
  isDirectory?: boolean;
  size?: number;
  bytes?: number;
  mimeType?: string;
  createdAt?: number;
  updatedAt?: number;
  modifiedAt?: number;
};

async function loadCloudFs() {
  await legacyCloudFs.init();
  return legacyCloudFs;
}

function mapCloudEntryToStat(item: CloudFsEntry): VfsStat {
  const cleanPath = item.path.startsWith('/') ? item.path : `/Online/${item.path}`;
  const isDir = Boolean(item.isDirectory);
  const ts = Number(item.updatedAt ?? item.modifiedAt ?? Date.now()) || Date.now();
  return {
    path: cleanPath,
    name: item.name || basename(cleanPath) || 'Untitled',
    parent: dirname(cleanPath),
    kind: isDir ? 'directory' : 'file',
    mimeType: isDir ? 'inode/directory' : item.mimeType || 'application/octet-stream',
    size: Number(item.size ?? item.bytes ?? 0) || 0,
    createdAt: Number(item.createdAt ?? ts) || ts,
    updatedAt: ts,
    revision: 1,
  };
}

const VFS_DRAG_MIME = 'application/x-toolbox-vfs-paths';
const EMPTY_REGISTRY: Record<string, InstalledAppRecord> = {};

function formatToolCategory(category: string): string {
  if (!category) return 'Tool';
  return category.charAt(0).toUpperCase() + category.slice(1);
}

function formatToolSource(rec: InstalledAppRecord): string {
  const cat = getEffectiveCategory(rec);
  if (cat === 'system') return 'System';
  if (cat === 'store') return 'Store';
  if (cat === 'developer') return 'Developer';
  return 'Private';
}

const TYPE_FILTER_OPTIONS: ReadonlyArray<{ value: FileTypeFilter; label: string }> = [
  { value: 'all', label: 'All types' },
  { value: 'folders', label: 'Folders' },
  { value: 'documents', label: 'Documents' },
  { value: 'images', label: 'Images' },
  { value: 'media', label: 'Audio & Video' },
  { value: 'code', label: 'Code & Data' },
  { value: 'archives', label: 'Archives' },
];

export default function FileManagerApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialLaunchPath =
    typeof sdk.app.launchArgs?.path === 'string' && sdk.app.launchArgs.path
      ? sdk.app.launchArgs.path
      : '/home';
  const initialVirtual: VirtualSectionId | null =
    initialLaunchPath === '/home/.Trash'
      ? 'trash'
      : initialLaunchPath === '/Tools'
        ? 'tools'
        : null;

  const vfs = sdk.system?.vfsRoot || sdk.fs;
  const linux = sdk.system?.execution?.linux;

  const authState = useOptionalStore(sdk.system?.auth?.store, {
    status: 'guest' as const,
    user: null,
    configured: false,
    error: null,
  });
  const settingsState = useOptionalStore(sdk.system?.settings?.store, DEFAULT_SETTINGS);
  const registryRecords = useOptionalStore(sdk.system?.registry?.store, EMPTY_REGISTRY);
  const [legacySignedIn, setLegacySignedIn] = useState(() => Boolean(getCurrentUser()));
  useEffect(() => onAuthChange((u) => setLegacySignedIn(Boolean(u))), []);
  const isSignedIn = Boolean(authState.user) || legacySignedIn;
  const pinnedFolders = settingsState?.pinnedFolders ?? [];
  const pinnedApps = settingsState?.pinnedApps ?? [];

  const [prefs, setPrefs] = useState<FilesPreferences>(() => loadFilesPreferences());
  const updatePrefs = useCallback((patch: Partial<FilesPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveFilesPreferences(next);
      return next;
    });
  }, []);

  const [cwd, setCwd] = useState(initialLaunchPath);
  const [virtualSection, setVirtualSection] = useState<VirtualSectionId | null>(initialVirtual);
  const [history, setHistory] = useState<Array<{ cwd: string; virtual: VirtualSectionId | null }>>([
    { cwd: initialLaunchPath, virtual: initialVirtual },
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const [entries, setEntries] = useState<VfsStat[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [onlineUsage, setOnlineUsage] = useState<VfsUsage | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [storageSwitchDialog, setStorageSwitchDialog] = useState<{
    target: 'local' | 'online';
    title: string;
    message: string;
    fallbackPath?: string;
    fallbackLabel?: string;
    requiresSignIn?: boolean;
  } | null>(null);

  // Selection
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null);

  // Search, sort & filter
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<VfsStat[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [typeFilter, setTypeFilter] = useState<FileTypeFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Starred, Clipboard, Thumbnails & Uploads
  const [starredPaths, setStarredPaths] = useState<Set<string>>(() => loadStarredPaths());
  const [clipboard, setClipboard] = useState<FileClipboard>({ op: null, paths: [] });
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [uploads, setUploads] = useState<UploadProgressItem[]>([]);
  const [dropHoverPath, setDropHoverPath] = useState<string | null>(null);
  const [externalDragOver, setExternalDragOver] = useState(false);

  // Optional contextual Preview / Info panel (hidden by default!)
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PreviewPanelTab>('preview');
  const [previewData, setPreviewData] = useState<PreviewData>({ kind: 'unsupported' });
  const [folderChildCount, setFolderChildCount] = useState<number | null>(null);

  // Responsive layout
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const loadSeqRef = useRef(0);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 720 : false,
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Dialogs & Context Menu
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    items: ContextMenuItem[];
  }>({ open: false, x: 0, y: 0, items: [] });
  const [createDialog, setCreateDialog] = useState<'folder' | 'file' | null>(null);
  const [createBaseDir, setCreateBaseDir] = useState<string | null>(null);
  const [uploadTargetDir, setUploadTargetDir] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<VfsStat | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTargets, setDeleteTargets] = useState<VfsStat[]>([]);
  const [deleteToolTarget, setDeleteToolTarget] = useState<InstalledAppRecord | null>(null);
  const [forceDeleteTool, setForceDeleteTool] = useState(false);
  const [deletingTool, setDeletingTool] = useState(false);
  const [emptyTrashConfirm, setEmptyTrashConfirm] = useState(false);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToInput, setGoToInput] = useState('/home');
  const [customizeFolderTarget, setCustomizeFolderTarget] = useState<VfsStat | null>(null);
  const [customFolderGlyph, setCustomFolderGlyph] = useState<FolderGlyphId>('none');
  const [customFolderColor, setCustomFolderColor] = useState<FolderColorId>('slate');
  const [customFolderImage, setCustomFolderImage] = useState<string | undefined>(undefined);
  const customFolderIconInputRef = useRef<HTMLInputElement>(null);

  // Observe container width for crisp desktop/tablet/mobile adaptation
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((list) => {
      const w = list[0]?.contentRect.width ?? window.innerWidth;
      setIsMobile(w < 720);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Debounce search query
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 160);
    return () => window.clearTimeout(id);
  }, [query]);

  // Linux capability sync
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
    const unsubs = [
      linux.environments.subscribeActiveEnvironment(syncLinux),
      ...(sdk.system?.auth ? [sdk.system.auth.store.subscribe(syncLinux)] : []),
    ];
    return () => {
      alive = false;
      for (const u of unsubs) u();
    };
  }, [linux, sdk.system?.auth]);

  const toggleStar = useCallback((path: string) => {
    setStarredPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      saveStarredPaths(next);
      return next;
    });
  }, []);

  const readAnyDir = useCallback(
    async (targetPath: string): Promise<VfsStat[]> => {
      if (isOnlineCloudPath(targetPath)) {
        if (!isSignedIn) throw new Error('Sign in to access your online files.');
        const cloudFs = await loadCloudFs();
        const remote = await cloudFs.list(targetPath, { storage: 'online' });
        return remote.map(mapCloudEntryToStat);
      }
      if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Linux workspace is not connected.');
        const remote = await linux.listRemoteFiles(toLinuxRel(targetPath));
        return remote.map(mapRemoteEntryToStat);
      }
      return vfs.readdir(targetPath);
    },
    [isSignedIn, linux, vfs],
  );

  const readAnyBytes = useCallback(
    async (targetPath: string): Promise<Uint8Array> => {
      if (isOnlineCloudPath(targetPath)) {
        const cloudFs = await loadCloudFs();
        const data = await cloudFs.readFile(targetPath, { storage: 'online' });
        if (data instanceof Uint8Array) return data;
        if (data instanceof ArrayBuffer) return new Uint8Array(data);
        if (typeof data === 'string') return new TextEncoder().encode(data);
        if (data && typeof (data as Blob).arrayBuffer === 'function') {
          return new Uint8Array(await (data as Blob).arrayBuffer());
        }
        return new Uint8Array();
      }
      if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Linux workspace is unavailable.');
        const text = await linux.readRemoteFile(toLinuxRel(targetPath));
        return new TextEncoder().encode(text);
      }
      return vfs.readFile(targetPath);
    },
    [linux, vfs],
  );

  // Recursive VFS walker for Recent & Search
  const walkVfsFiles = useCallback(
    async (rootDir: string, maxFiles = 250): Promise<VfsStat[]> => {
      const results: VfsStat[] = [];
      const queue: string[] = [rootDir];
      const visited = new Set<string>();
      while (queue.length > 0 && results.length < maxFiles) {
        const dir = queue.shift()!;
        if (visited.has(dir)) continue;
        visited.add(dir);
        let children: VfsStat[];
        try {
          children = await readAnyDir(dir);
        } catch {
          continue;
        }
        for (const item of children) {
          if (item.path === '/home/.Trash' || item.name.startsWith('.')) {
            if (!prefs.showHidden) continue;
          }
          results.push(item);
          if (item.kind === 'directory' && results.length < maxFiles) {
            queue.push(item.path);
          }
        }
      }
      return results;
    },
    [prefs.showHidden, readAnyDir],
  );

  const refreshView = useCallback(
    async (targetCwd: string, targetVirtual: VirtualSectionId | null) => {
      const seq = ++loadSeqRef.current;
      if (targetVirtual === 'tools') {
        setEntries([]);
        setErrorMsg(null);
        setLoading(false);
        setOnlineUsage(null);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        if (targetVirtual === 'trash') {
          if (sdk.system?.vfsRoot) {
            const trashList = await sdk.system.vfsRoot.listTrash();
            if (seq !== loadSeqRef.current) return;
            const mapped: VfsStat[] = trashList.map((t) => ({
              path: t.trashPath,
              name: t.name,
              parent: '/home/.Trash',
              kind: t.kind,
              mimeType: t.kind === 'directory' ? 'inode/directory' : 'application/octet-stream',
              size: t.size,
              createdAt: t.trashedAt,
              updatedAt: t.trashedAt,
              revision: 1,
            }));
            setEntries(mapped);
            setTrashCount(mapped.length);
          } else {
            const trashItems = await readAnyDir('/home/.Trash').catch(() => []);
            if (seq !== loadSeqRef.current) return;
            const visible = trashItems.filter((item) => item.name !== '.trash-meta.json');
            setEntries(visible);
            setTrashCount(visible.length);
          }
        } else if (targetVirtual === 'starred') {
          const resolved: VfsStat[] = [];
          for (const p of starredPaths) {
            try {
              const st = await vfs.stat(p);
              resolved.push(st);
            } catch {
              /* item may have been deleted or moved */
            }
          }
          if (seq !== loadSeqRef.current) return;
          setEntries(resolved);
        } else if (targetVirtual === 'recent') {
          const all = await walkVfsFiles('/home', 220);
          if (seq !== loadSeqRef.current) return;
          const accessMap = loadRecentAccessMap();
          const onlyFiles = all.filter((item) => item.kind === 'file');
          onlyFiles.sort((a, b) => {
            const ta = Math.max(a.updatedAt || 0, accessMap[a.path] || 0);
            const tb = Math.max(b.updatedAt || 0, accessMap[b.path] || 0);
            return tb - ta;
          });
          setEntries(onlyFiles.slice(0, 60));
        } else {
          const list = await readAnyDir(targetCwd);
          if (seq !== loadSeqRef.current) return;
          setEntries(list);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setEntries([]);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load this folder.');
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }

      if (isOnlineCloudPath(targetCwd) && isSignedIn) {
        void loadCloudFs()
          .then(async (cloudFs) => {
            const allOnline = (await cloudFs.refresh({ storage: 'online' })) as CloudFsEntry[];
            const list = Array.isArray(allOnline) ? allOnline : [];
            const totalBytes = list.reduce(
              (sum, item) => sum + (item.isDirectory ? 0 : Number(item.size ?? item.bytes ?? 0) || 0),
              0,
            );
            const quotaBytes =
              sdk.system?.entitlements?.store.getState().user.cloudQuotaBytes || 500 * 1024 * 1024;
            setOnlineUsage({
              totalBytes,
              fileCount: list.filter((i) => !i.isDirectory).length,
              directoryCount: list.filter((i) => i.isDirectory).length,
              quotaBytes,
            });
          })
          .catch(() => setOnlineUsage(null));
      } else {
        setOnlineUsage(null);
      }

      if (sdk.system?.vfsRoot) {
        void sdk.system.vfsRoot
          .readdir('/home/.Trash')
          .then((list) => setTrashCount(list.filter((i) => i.name !== '.trash-meta.json').length))
          .catch(() => setTrashCount(0));
      }
    },
    [isSignedIn, readAnyDir, sdk.system?.entitlements, sdk.system?.vfsRoot, starredPaths, vfs, walkVfsFiles],
  );

  useEffect(() => {
    void refreshView(cwd, virtualSection);
  }, [cwd, refreshView, virtualSection]);

  // Live VFS updates
  useEffect(() => {
    const offChange = sdk.system?.onVfsChange?.(() => {
      if (!isLinuxPath(cwd) && !isOnlineCloudPath(cwd)) {
        void refreshView(cwd, virtualSection);
      }
    });
    return () => offChange?.();
  }, [cwd, refreshView, sdk.system, virtualSection]);

  // Search execution across current location
  useEffect(() => {
    if (!debouncedQuery) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const qLower = debouncedQuery.toLowerCase();
    const run = async () => {
      try {
        if (virtualSection) {
          const matches = entries.filter((item) => item.name.toLowerCase().includes(qLower));
          if (alive) setSearchResults(matches);
        } else {
          const walked = await walkVfsFiles(cwd, 300);
          const matches = walked.filter(
            (item) =>
              item.name.toLowerCase().includes(qLower) ||
              extOf(item.name).toLowerCase() === qLower.replace(/^\./, ''),
          );
          if (alive) setSearchResults(matches);
        }
      } catch {
        if (alive) setSearchResults([]);
      } finally {
        if (alive) setSearching(false);
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [cwd, debouncedQuery, entries, virtualSection, walkVfsFiles]);

  // Displayed list (filtered + sorted)
  const displayedEntries = useMemo(() => {
    const base = searchResults !== null ? searchResults : entries;
    const filtered = base.filter((item) => {
      if (
        !prefs.showHidden &&
        virtualSection !== 'trash' &&
        item.name.startsWith('.')
      ) {
        return false;
      }
      if (!matchesTypeFilter(item, typeFilter)) return false;
      return true;
    });
    return virtualSection === 'recent' && searchResults === null && sortKey === 'name'
      ? filtered
      : sortEntries(filtered, sortKey, sortDir);
  }, [entries, prefs.showHidden, searchResults, sortDir, sortKey, typeFilter, virtualSection]);

  const primarySelected = useMemo(() => {
    if (selectedPaths.size === 0) return null;
    for (const item of displayedEntries) {
      if (selectedPaths.has(item.path)) return item;
    }
    return null;
  }, [displayedEntries, selectedPaths]);

  const selectedItems = useMemo(
    () => displayedEntries.filter((item) => selectedPaths.has(item.path)),
    [displayedEntries, selectedPaths],
  );

  const installedToolCount = useMemo(
    () => Object.values(registryRecords).filter((rec) => rec.enabled !== false).length,
    [registryRecords],
  );

  const displayedTools = useMemo(() => {
    const enabled = Object.values(registryRecords).filter((rec) => rec.enabled !== false);
    const q = debouncedQuery.toLowerCase();
    const filtered = q
      ? enabled.filter(
          (rec) =>
            rec.manifest.name.toLowerCase().includes(q) ||
            rec.manifest.shortName.toLowerCase().includes(q) ||
            rec.manifest.category.toLowerCase().includes(q) ||
            rec.manifest.description.toLowerCase().includes(q) ||
            rec.manifest.id.toLowerCase().includes(q),
        )
      : enabled;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === 'modified') {
        return ((a.installedAt || 0) - (b.installedAt || 0)) * dir;
      }
      if (sortKey === 'type') {
        const cmp = a.manifest.category.localeCompare(b.manifest.category);
        if (cmp !== 0) return cmp * dir;
      }
      return a.manifest.name.localeCompare(b.manifest.name) * dir;
    });
  }, [debouncedQuery, registryRecords, sortDir, sortKey]);

  const selectedTool = useMemo(
    () => (selectedToolId ? displayedTools.find((r) => r.manifest.id === selectedToolId) ?? null : null),
    [displayedTools, selectedToolId],
  );

  const deleteToolImpact = useMemo(() => {
    if (!deleteToolTarget) return null;
    return (
      sdk.system?.getUninstallImpact?.(deleteToolTarget.manifest.id) ?? {
        canUninstallWithoutForce: true,
        dependents: [],
      }
    );
  }, [deleteToolTarget, registryRecords, sdk.system]);

  const requestDeleteTool = useCallback(
    (rec: InstalledAppRecord) => {
      if (rec.manifest.class === 'system') {
        setStatusNotice(`"${rec.manifest.name}" is a built-in system tool and cannot be deleted.`);
        return;
      }
      if (!sdk.system?.uninstallApp) {
        setErrorMsg('Deleting tools is not available in this session.');
        return;
      }
      setForceDeleteTool(false);
      setDeleteToolTarget(rec);
    },
    [sdk.system],
  );

  // Honor launchArgs.deleteToolId (e.g. dragging a tool onto Dock Trash)
  const handledDeleteArgRef = useRef<string | null>(null);
  useEffect(() => {
    const reqId =
      typeof sdk.app.launchArgs?.deleteToolId === 'string' ? sdk.app.launchArgs.deleteToolId : null;
    if (!reqId || handledDeleteArgRef.current === reqId) return;
    const rec = registryRecords[reqId];
    if (rec) {
      handledDeleteArgRef.current = reqId;
      requestDeleteTool(rec);
    }
  }, [registryRecords, requestDeleteTool, sdk.app.launchArgs?.deleteToolId]);

  const handleConfirmDeleteTool = useCallback(async () => {
    if (!deleteToolTarget || deletingTool || !sdk.system?.uninstallApp) return;
    const target = deleteToolTarget;
    const needsForce = Boolean(deleteToolImpact && !deleteToolImpact.canUninstallWithoutForce);
    if (needsForce && !forceDeleteTool) return;
    setDeletingTool(true);
    setErrorMsg(null);
    try {
      await sdk.system.uninstallApp(target.manifest.id, needsForce ? { force: true } : undefined);
      setDeleteToolTarget(null);
      setForceDeleteTool(false);
      if (selectedToolId === target.manifest.id) {
        setSelectedToolId(null);
        setPanelOpen(false);
      }
      setStatusNotice(
        needsForce
          ? `Deleted "${target.manifest.name}". Dependent tools remain installed and may not work until it is reinstalled.`
          : `Deleted "${target.manifest.name}" from Tools.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Unable to delete "${target.manifest.name}".`);
      setDeleteToolTarget(null);
    } finally {
      setDeletingTool(false);
    }
  }, [deleteToolImpact, deleteToolTarget, deletingTool, forceDeleteTool, sdk.system, selectedToolId]);

  // Lazy image thumbnails for visible grid/list images
  useEffect(() => {
    const imageItems = displayedEntries.filter((e) => e.kind === 'file' && isImageName(e.name)).slice(0, 24);
    if (imageItems.length === 0) return;
    let alive = true;
    const created: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      for (const item of imageItems) {
        if (!alive || thumbUrls[item.path]) continue;
        try {
          const bytes = await readAnyBytes(item.path);
          if (!alive) break;
          const ext = extOf(item.name);
          const mime =
            item.mimeType?.startsWith('image/')
              ? item.mimeType
              : ext === 'svg'
                ? 'image/svg+xml'
                : ext === 'png'
                  ? 'image/png'
                  : 'image/jpeg';
          const url = URL.createObjectURL(
            new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
              type: mime,
            }),
          );
          created.push(url);
          next[item.path] = url;
        } catch {
          /* ignore broken thumbnail */
        }
      }
      if (alive && Object.keys(next).length > 0) {
        setThumbUrls((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => {
      alive = false;
      for (const url of created) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedEntries]);

  // Load preview / folder count ONLY when panelOpen is true
  useEffect(() => {
    if (!panelOpen || !primarySelected) {
      setFolderChildCount(null);
      return;
    }
    let alive = true;
    let createdObjectUrl: string | null = null;

    if (primarySelected.kind === 'directory') {
      setPreviewData({ kind: 'unsupported' });
      void readAnyDir(primarySelected.path)
        .then((list) => {
          if (alive) setFolderChildCount(list.length);
        })
        .catch(() => {
          if (alive) setFolderChildCount(null);
        });
      return () => {
        alive = false;
      };
    }

    setFolderChildCount(null);
    setPreviewData({ kind: 'unsupported', loading: true });
    void readAnyBytes(primarySelected.path)
      .then((bytes) => buildPreviewFromBytes(primarySelected, bytes))
      .then((data) => {
        if (!alive) {
          if (data.mediaUrl) URL.revokeObjectURL(data.mediaUrl);
          return;
        }
        createdObjectUrl = data.mediaUrl ?? null;
        setPreviewData(data);
      })
      .catch((err) => {
        if (alive) {
          setPreviewData({
            kind: 'unsupported',
            error: err instanceof Error ? err.message : 'Unable to load preview.',
          });
        }
      });

    return () => {
      alive = false;
      if (createdObjectUrl) {
        try {
          URL.revokeObjectURL(createdObjectUrl);
        } catch {
          /* ignore */
        }
      }
    };
  }, [panelOpen, primarySelected, readAnyBytes, readAnyDir]);

  // Navigation helpers
  const navigateTo = useCallback(
    (nextPath: string, nextVirtual: VirtualSectionId | null = null) => {
      setEntries([]);
      setCwd(nextPath);
      setVirtualSection(nextVirtual);
      setSelectedPaths(new Set());
      setAnchorPath(null);
      setSelectedToolId(null);
      setQuery('');
      setDebouncedQuery('');
      setSearchResults(null);
      setHistory((prev) => [...prev.slice(0, historyIdx + 1), { cwd: nextPath, virtual: nextVirtual }]);
      setHistoryIdx((idx) => idx + 1);
      const label = nextVirtual
        ? nextVirtual[0]!.toUpperCase() + nextVirtual.slice(1)
        : folderDisplayName(nextPath);
      void sdk.window.setTitle(`Files — ${label}`).catch(() => {});
    },
    [historyIdx, sdk.window],
  );

  const goBack = useCallback(() => {
    if (historyIdx <= 0) return;
    const prevEntry = history[historyIdx - 1]!;
    setHistoryIdx(historyIdx - 1);
    setCwd(prevEntry.cwd);
    setVirtualSection(prevEntry.virtual);
    setSelectedPaths(new Set());
    setAnchorPath(null);
    setSelectedToolId(null);
  }, [history, historyIdx]);

  const goForward = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextEntry = history[historyIdx + 1]!;
    setHistoryIdx(historyIdx + 1);
    setCwd(nextEntry.cwd);
    setVirtualSection(nextEntry.virtual);
    setSelectedPaths(new Set());
    setAnchorPath(null);
    setSelectedToolId(null);
  }, [history, historyIdx]);

  // Menus & Intents
  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'file',
          label: 'File',
          items: [
            { id: 'files:new-folder', label: 'New Folder' },
            { id: 'files:new-file', label: 'New File' },
            { id: 'files:upload', label: 'Upload Files…', separator: true },
            { id: 'files:refresh', label: 'Refresh' },
          ],
        },
        {
          id: 'view',
          label: 'View',
          items: [
            { id: 'files:view-list', label: 'List View', checked: prefs.viewMode === 'list' },
            { id: 'files:view-grid', label: 'Grid View', checked: prefs.viewMode === 'grid' },
            { id: 'files:view-compact', label: 'Compact View', checked: prefs.viewMode === 'compact' },
            {
              id: 'files:toggle-hidden',
              label: prefs.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files',
              separator: true,
            },
          ],
        },
        {
          id: 'go',
          label: 'Go',
          items: [
            { id: 'files:go-home', label: 'Home' },
            { id: 'files:go-tools', label: 'Tools' },
            { id: 'files:go-recent', label: 'Recent' },
            { id: 'files:go-starred', label: 'Starred' },
            { id: 'files:go-trash', label: 'Trash' },
            { id: 'files:go-to', label: 'Go to Folder…', shortcut: 'Shift+Cmd+G', separator: true },
          ],
        },
      ])
      .catch(() => {});
  }, [prefs.showHidden, prefs.viewMode, sdk]);

  useEffect(() => {
    const offMenu = sdk.menus.onAction((id) => menuActionRef.current(id));
    const offIntent = sdk.intents.onHandle('open-directory', (payload) => {
      const target =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { path?: unknown }).path === 'string'
            ? (payload as { path: string }).path
            : '/home';
      navigateTo(
        target,
        target === '/home/.Trash' ? 'trash' : target === '/Tools' ? 'tools' : null,
      );
      return { path: target };
    });
    sdk.lifecycle.ready();
    return () => {
      offMenu();
      offIntent();
    };
  }, [navigateTo, sdk]);

  // Core File Operations
  const openItem = useCallback(
    async (item: VfsStat, preferredAppId?: string) => {
      if (item.kind === 'directory') {
        navigateTo(item.path, null);
        return;
      }
      recordRecentAccess(item.path);
      if (extOf(item.name) === 'tbapp' && !preferredAppId && sdk.system?.launchApp) {
        await sdk.system.launchApp('com.toolbox.apps', { packagePath: item.path });
        return;
      }
      if (sdk.system?.openFile && !isOnlineCloudPath(item.path)) {
        try {
          await sdk.system.openFile(item.path, preferredAppId);
          return;
        } catch {
          /* fall through to contextual preview */
        }
      }
      setSelectedPaths(new Set([item.path]));
      setPanelTab('preview');
      setPanelOpen(true);
    },
    [navigateTo, sdk.system],
  );

  const downloadItem = useCallback(
    async (item: VfsStat) => {
      if (item.kind !== 'file') return;
      try {
        const bytes = await readAnyBytes(item.path);
        const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
          type: item.mimeType || 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = item.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
      }
    },
    [readAnyBytes],
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[], explicitDir?: string) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const targetDir = explicitDir || uploadTargetDir || (virtualSection ? '/home/Downloads' : cwd);
      setUploadTargetDir(null);
      const batch: UploadProgressItem[] = list.map((f, idx) => ({
        id: `${Date.now()}-${idx}-${f.name}`,
        name: f.name,
        status: 'uploading',
      }));
      setUploads(batch);

      let succeeded = 0;
      for (let i = 0; i < list.length; i++) {
        const file = list[i]!;
        const entryId = batch[i]!.id;
        try {
          const buf = new Uint8Array(await file.arrayBuffer());
          const dest = joinTargetPath(targetDir, file.name);
          if (isOnlineCloudPath(targetDir)) {
            const cloudFs = await loadCloudFs();
            await cloudFs.writeFile(dest, buf, { storage: 'online', mimeType: file.type || undefined });
          } else if (isLinuxPath(targetDir)) {
            if (!linux) throw new Error('Linux workspace is unavailable.');
            await linux.writeRemoteFile(toLinuxRel(dest), new TextDecoder().decode(buf));
          } else {
            await vfs.writeFile(dest, buf, file.type || undefined);
          }
          succeeded++;
          setUploads((prev) =>
            prev.map((u) => (u.id === entryId ? { ...u, status: 'done' } : u)),
          );
        } catch (err) {
          setUploads((prev) =>
            prev.map((u) =>
              u.id === entryId
                ? { ...u, status: 'error', error: err instanceof Error ? err.message : 'Upload failed' }
                : u,
            ),
          );
        }
      }

      if (succeeded > 0) {
        setStatusNotice(
          `Uploaded ${succeeded} ${succeeded === 1 ? 'file' : 'files'} to ${folderDisplayName(targetDir)}.`,
        );
        await refreshView(cwd, virtualSection);
      }
      window.setTimeout(() => {
        setUploads((prev) => prev.filter((u) => u.status === 'error'));
      }, 2600);
    },
    [cwd, linux, refreshView, vfs, virtualSection],
  );

  const handleCreateEntry = useCallback(async () => {
    if (!createDialog) return;
    const validationErr = validateEntryName(newName);
    if (validationErr) {
      setDialogError(validationErr);
      return;
    }
    const clean = newName.trim();
    const targetDir = createBaseDir || (virtualSection ? '/home' : cwd);
    const targetPath = joinTargetPath(targetDir, clean);
    try {
      if (!isOnlineCloudPath(targetDir) && !isLinuxPath(targetDir)) {
        if (await vfs.exists(targetPath)) {
          setDialogError(`"${clean}" already exists in this folder.`);
          return;
        }
      }
      if (createDialog === 'folder') {
        if (isOnlineCloudPath(targetDir)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.mkdir(targetPath, { storage: 'online' });
        } else if (isLinuxPath(targetDir)) {
          if (!linux) throw new Error('Linux workspace is unavailable.');
          await linux.writeRemoteFile(toLinuxRel(`${targetPath}/.keep`), '');
        } else {
          await vfs.mkdir(targetPath);
        }
      } else {
        if (isOnlineCloudPath(targetDir)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.writeFile(targetPath, '', { storage: 'online' });
        } else if (isLinuxPath(targetDir)) {
          if (!linux) throw new Error('Linux workspace is unavailable.');
          await linux.writeRemoteFile(toLinuxRel(targetPath), '');
        } else {
          await vfs.writeFile(targetPath, '');
        }
      }
      setCreateDialog(null);
      setCreateBaseDir(null);
      setNewName('');
      setDialogError(null);
      await refreshView(cwd, virtualSection);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Unable to create item.');
    }
  }, [createBaseDir, createDialog, cwd, linux, newName, refreshView, vfs, virtualSection]);

  const openRenameDialog = useCallback((item: VfsStat) => {
    setRenameTarget(item);
    setRenameValue(item.name);
    setDialogError(null);
    // Preserve extension by selecting only the filename stem
    window.setTimeout(() => {
      const el = document.getElementById('tb-files-rename-input') as HTMLInputElement | null;
      if (!el) return;
      el.focus();
      const dot = item.kind === 'file' ? item.name.lastIndexOf('.') : -1;
      el.setSelectionRange(0, dot > 0 ? dot : item.name.length);
    }, 30);
  }, []);

  const handleConfirmRename = useCallback(async () => {
    if (!renameTarget) return;
    const validationErr = validateEntryName(renameValue);
    if (validationErr) {
      setDialogError(validationErr);
      return;
    }
    const clean = renameValue.trim();
    if (clean === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    const nextPath = joinTargetPath(parentDirFor(renameTarget.path), clean);
    try {
      if (isOnlineCloudPath(renameTarget.path)) {
        const cloudFs = await loadCloudFs();
        await cloudFs.rename(renameTarget.path, nextPath, { storage: 'online' });
      } else if (isLinuxPath(renameTarget.path)) {
        throw new Error('Renaming inside Linux workspace is not supported directly here.');
      } else {
        await vfs.rename(renameTarget.path, nextPath);
      }
      if (starredPaths.has(renameTarget.path)) {
        setStarredPaths((prev) => {
          const next = new Set(prev);
          next.delete(renameTarget.path);
          next.add(nextPath);
          saveStarredPaths(next);
          return next;
        });
      }
      setRenameTarget(null);
      setDialogError(null);
      setSelectedPaths(new Set([nextPath]));
      await refreshView(cwd, virtualSection);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Rename failed.');
    }
  }, [cwd, refreshView, renameTarget, renameValue, starredPaths, vfs, virtualSection]);

  const handleDuplicate = useCallback(
    async (item: VfsStat) => {
      if (isOnlineCloudPath(item.path) || isLinuxPath(item.path)) {
        setErrorMsg('Duplicate is only supported for local workspace files.');
        return;
      }
      try {
        const parent = parentDirFor(item.path);
        const dot = item.kind === 'file' ? item.name.lastIndexOf('.') : -1;
        const base = dot > 0 ? item.name.slice(0, dot) : item.name;
        const ext = dot > 0 ? item.name.slice(dot) : '';
        let candidate = joinTargetPath(parent, `${base} copy${ext}`);
        let idx = 2;
        while (await vfs.exists(candidate)) {
          candidate = joinTargetPath(parent, `${base} copy ${idx}${ext}`);
          idx++;
        }
        await vfs.copy(item.path, candidate);
        setSelectedPaths(new Set([candidate]));
        await refreshView(cwd, virtualSection);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed.');
      }
    },
    [cwd, refreshView, vfs, virtualSection],
  );

  const handleMoveItemsToFolder = useCallback(
    async (targetDir: string, paths: string[]) => {
      if (paths.length === 0) return;
      try {
        let moved = 0;
        for (const src of paths) {
          if (src === targetDir || targetDir.startsWith(`${src}/`)) continue;
          if (targetDir === '/home/.Trash' && sdk.system?.vfsRoot) {
            await sdk.system.vfsRoot.moveToTrash(src);
            moved++;
            continue;
          }
          const dest = joinTargetPath(targetDir, basename(src));
          if (dest === src) continue;
          await vfs.rename(src, dest);
          moved++;
        }
        if (moved > 0) {
          setStatusNotice(`Moved ${moved} ${moved === 1 ? 'item' : 'items'} to ${folderDisplayName(targetDir)}.`);
          setSelectedPaths(new Set());
          await refreshView(cwd, virtualSection);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Move failed.');
      }
    },
    [cwd, refreshView, sdk.system?.vfsRoot, vfs, virtualSection],
  );

  const handlePaste = useCallback(async () => {
    if (!clipboard.op || clipboard.paths.length === 0 || virtualSection) return;
    try {
      let count = 0;
      for (const src of clipboard.paths) {
        const name = basename(src);
        let dest = joinTargetPath(cwd, name);
        if (clipboard.op === 'copy') {
          let idx = 1;
          const dot = name.lastIndexOf('.');
          const stem = dot > 0 ? name.slice(0, dot) : name;
          const ext = dot > 0 ? name.slice(dot) : '';
          while (await vfs.exists(dest)) {
            dest = joinTargetPath(cwd, `${stem} copy${idx > 1 ? ` ${idx}` : ''}${ext}`);
            idx++;
          }
          await vfs.copy(src, dest);
          count++;
        } else if (clipboard.op === 'cut') {
          if (dest === src) continue;
          await vfs.rename(src, dest);
          count++;
        }
      }
      if (clipboard.op === 'cut') setClipboard({ op: null, paths: [] });
      if (count > 0) {
        setStatusNotice(
          `${clipboard.op === 'cut' ? 'Moved' : 'Copied'} ${count} ${count === 1 ? 'item' : 'items'}.`,
        );
        await refreshView(cwd, virtualSection);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Paste failed.');
    }
  }, [clipboard, cwd, refreshView, vfs, virtualSection]);

  const handleConfirmDelete = useCallback(async () => {
    if (deleteTargets.length === 0) return;
    const isTrash = virtualSection === 'trash' || cwd === '/home/.Trash';
    try {
      for (const item of deleteTargets) {
        if (isOnlineCloudPath(item.path)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.delete(item.path, { storage: 'online' });
        } else if (!isTrash && sdk.system?.vfsRoot) {
          await sdk.system.vfsRoot.moveToTrash(item.path);
        } else {
          await vfs.delete(item.path, { recursive: true });
        }
      }
      const n = deleteTargets.length;
      setDeleteTargets([]);
      setSelectedPaths(new Set());
      setStatusNotice(
        isTrash
          ? `Permanently deleted ${n} ${n === 1 ? 'item' : 'items'}.`
          : `Moved ${n} ${n === 1 ? 'item' : 'items'} to Trash.`,
      );
      await refreshView(cwd, virtualSection);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
      setDeleteTargets([]);
    }
  }, [cwd, deleteTargets, refreshView, sdk.system?.vfsRoot, vfs, virtualSection]);

  const handleRestoreFromTrash = useCallback(
    async (items: VfsStat[]) => {
      if (!sdk.system?.vfsRoot || items.length === 0) return;
      try {
        for (const item of items) {
          await sdk.system.vfsRoot.restoreFromTrash(item.path);
        }
        setSelectedPaths(new Set());
        setStatusNotice(`Restored ${items.length} ${items.length === 1 ? 'item' : 'items'}.`);
        await refreshView(cwd, virtualSection);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Restore failed.');
      }
    },
    [cwd, refreshView, sdk.system?.vfsRoot, virtualSection],
  );

  const handleEmptyTrash = useCallback(async () => {
    if (!sdk.system?.vfsRoot) return;
    try {
      const count = await sdk.system.vfsRoot.emptyTrash();
      setEmptyTrashConfirm(false);
      setSelectedPaths(new Set());
      setStatusNotice(
        count > 0 ? `Emptied Trash (${count} ${count === 1 ? 'item' : 'items'} removed).` : 'Trash is empty.',
      );
      await refreshView(cwd, virtualSection);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to empty Trash.');
      setEmptyTrashConfirm(false);
    }
  }, [cwd, refreshView, sdk.system?.vfsRoot, virtualSection]);

  menuActionRef.current = (actionId: string) => {
    switch (actionId) {
      case 'files:new-folder':
        setNewName('');
        setDialogError(null);
        setCreateDialog('folder');
        break;
      case 'files:new-file':
        setNewName('');
        setDialogError(null);
        setCreateDialog('file');
        break;
      case 'files:upload':
        fileInputRef.current?.click();
        break;
      case 'files:refresh':
        void refreshView(cwd, virtualSection);
        break;
      case 'files:view-list':
        updatePrefs({ viewMode: 'list' });
        break;
      case 'files:view-grid':
        updatePrefs({ viewMode: 'grid' });
        break;
      case 'files:view-compact':
        updatePrefs({ viewMode: 'compact' });
        break;
      case 'files:toggle-hidden':
        updatePrefs({ showHidden: !prefs.showHidden });
        break;
      case 'files:go-home':
        navigateTo('/home', null);
        break;
      case 'files:go-tools':
        navigateTo('/Tools', 'tools');
        break;
      case 'files:go-recent':
        navigateTo('/home', 'recent');
        break;
      case 'files:go-starred':
        navigateTo('/home', 'starred');
        break;
      case 'files:go-trash':
        navigateTo('/home/.Trash', 'trash');
        break;
      case 'files:go-to':
        setGoToInput(cwd);
        setGoToOpen(true);
        break;
    }
  };

  // Selection logic (single, Ctrl/Cmd toggle, Shift range)
  const handleSelectItem = (e: MouseEvent, item: VfsStat) => {
    if (e.shiftKey && anchorPath) {
      const paths = displayedEntries.map((x) => x.path);
      const a = paths.indexOf(anchorPath);
      const b = paths.indexOf(item.path);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        setSelectedPaths(new Set(paths.slice(start, end + 1)));
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(item.path)) next.delete(item.path);
        else next.add(item.path);
        return next;
      });
      setAnchorPath(item.path);
      return;
    }
    setSelectedPaths(new Set([item.path]));
    setAnchorPath(item.path);
  };

  // Context Menus
  const openItemContextMenu = (e: MouseEvent, item: VfsStat) => {
    e.preventDefault();
    e.stopPropagation();
    const activeSelection = selectedPaths.has(item.path) ? selectedItems : [item];
    if (!selectedPaths.has(item.path)) {
      setSelectedPaths(new Set([item.path]));
      setAnchorPath(item.path);
    }

    const isTrash = virtualSection === 'trash' || cwd === '/home/.Trash';
    if (isTrash) {
      setCtxMenu({
        open: true,
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            id: 'restore',
            label: activeSelection.length > 1 ? `Restore (${activeSelection.length})` : 'Restore',
            icon: 'rotateCcw',
            onSelect: () => void handleRestoreFromTrash(activeSelection),
          },
          {
            id: 'delete-perm',
            label: 'Delete Permanently…',
            icon: 'trash',
            danger: true,
            dividerBefore: true,
            onSelect: () => setDeleteTargets(activeSelection),
          },
        ],
      });
      return;
    }

    const isFolder = item.kind === 'directory';
    const isStarred = starredPaths.has(item.path);
    const isPinnedDock = isFolder && pinnedFolders.includes(item.path);
    const openWithApps = !isFolder && sdk.system?.getAppsForFile ? sdk.system.getAppsForFile(item.path) : [];

    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: isFolder ? 'Open Folder' : 'Open',
        icon: isFolder ? 'folder' : 'externalLink',
        onSelect: () => void openItem(item),
      },
      ...(!isFolder && openWithApps.length > 0
        ? [
            {
              id: 'open-with',
              label: 'Open With',
              icon: 'apps' as const,
              submenu: openWithApps.map((app) => ({
                id: `open-with-${app.id}`,
                label: app.name,
                onSelect: () => void openItem(item, app.id),
              })),
            },
          ]
        : []),
      ...(!isFolder
        ? [
            {
              id: 'preview',
              label: 'Preview',
              icon: 'eye' as const,
              shortcut: 'Space',
              onSelect: () => {
                setPanelTab('preview');
                setPanelOpen(true);
              },
            },
            {
              id: 'download',
              label: 'Download',
              icon: 'download' as const,
              onSelect: () => void downloadItem(item),
            },
          ]
        : []),
      {
        id: 'rename',
        label: 'Rename',
        icon: 'edit',
        shortcut: 'F2',
        dividerBefore: true,
        onSelect: () => openRenameDialog(item),
      },
      {
        id: 'copy',
        label: 'Copy',
        icon: 'copy',
        shortcut: 'Cmd+C',
        onSelect: () => setClipboard({ op: 'copy', paths: activeSelection.map((i) => i.path) }),
      },
      {
        id: 'cut',
        label: 'Cut',
        icon: 'move',
        shortcut: 'Cmd+X',
        onSelect: () => setClipboard({ op: 'cut', paths: activeSelection.map((i) => i.path) }),
      },
      ...(!isOnlineCloudPath(item.path) && !isLinuxPath(item.path)
        ? [
            {
              id: 'duplicate',
              label: 'Duplicate',
              icon: 'copy' as const,
              onSelect: () => void handleDuplicate(item),
            },
          ]
        : []),
      {
        id: 'star',
        label: isStarred ? 'Remove from Starred' : 'Star',
        icon: 'pin',
        checked: isStarred,
        dividerBefore: true,
        onSelect: () => toggleStar(item.path),
      },
      ...(isFolder && sdk.system?.settings
        ? [
            {
              id: 'dock-pin-folder',
              label: isPinnedDock ? 'Remove from Dock' : 'Pin Folder to Dock',
              icon: 'pin' as const,
              checked: isPinnedDock,
              onSelect: () => sdk.system?.settings?.toggleDockFolderPin(item.path),
            },
            {
              id: 'custom-folder-icon',
              label: 'Customize Folder Icon…',
              icon: 'palette' as const,
              onSelect: () => {
                const existing = getCustomFolderIcon(item.path);
                const preset = detectSystemFolderPreset(item.name, item.path);
                setCustomFolderGlyph(existing?.glyph ?? preset.glyph);
                setCustomFolderColor(existing?.color ?? preset.color);
                setCustomFolderImage(existing?.customImageDataUrl);
                setCustomizeFolderTarget(item);
              },
            },
          ]
        : []),
      {
        id: 'info',
        label: 'Get Information',
        icon: 'info',
        shortcut: 'Cmd+I',
        onSelect: () => {
          setPanelTab('info');
          setPanelOpen(true);
        },
      },
      {
        id: 'delete',
        label: activeSelection.length > 1 ? `Move ${activeSelection.length} to Trash` : 'Delete',
        icon: 'trash',
        danger: true,
        dividerBefore: true,
        onSelect: () => setDeleteTargets(activeSelection),
      },
    ];

    setCtxMenu({ open: true, x: e.clientX, y: e.clientY, items });
  };

  const openBackgroundContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'bg-new-folder',
          label: 'New Folder',
          icon: 'folder',
          disabled: Boolean(virtualSection),
          onSelect: () => {
            setNewName('');
            setDialogError(null);
            setCreateDialog('folder');
          },
        },
        {
          id: 'bg-new-file',
          label: 'New File',
          icon: 'file',
          disabled: Boolean(virtualSection),
          onSelect: () => {
            setNewName('');
            setDialogError(null);
            setCreateDialog('file');
          },
        },
        {
          id: 'bg-upload',
          label: 'Upload Files…',
          icon: 'upload',
          onSelect: () => fileInputRef.current?.click(),
        },
        ...(clipboard.op && clipboard.paths.length > 0 && !virtualSection
          ? [
              {
                id: 'bg-paste',
                label: `Paste (${clipboard.paths.length})`,
                icon: 'clipboard' as const,
                dividerBefore: true,
                onSelect: () => void handlePaste(),
              },
            ]
          : []),
        {
          id: 'bg-view',
          label: 'View',
          icon: 'list',
          dividerBefore: true,
          submenu: [
            {
              id: 'bg-list',
              label: 'List View',
              checked: prefs.viewMode === 'list',
              onSelect: () => updatePrefs({ viewMode: 'list' }),
            },
            {
              id: 'bg-grid',
              label: 'Grid View',
              checked: prefs.viewMode === 'grid',
              onSelect: () => updatePrefs({ viewMode: 'grid' }),
            },
            {
              id: 'bg-compact',
              label: 'Compact View',
              checked: prefs.viewMode === 'compact',
              onSelect: () => updatePrefs({ viewMode: 'compact' }),
            },
          ],
        },
        {
          id: 'bg-refresh',
          label: 'Refresh',
          icon: 'refresh',
          onSelect: () => void refreshView(cwd, virtualSection),
        },
      ],
    });
  };

  const openSidebarLocationContext = (e: MouseEvent, loc: SidebarLocation) => {
    const items: ContextMenuItem[] = [
      {
        id: 'loc-open',
        label: 'Open',
        icon: 'folder',
        onSelect: () => {
          if (loc.virtualId) navigateTo(loc.path, loc.virtualId);
          else navigateTo(loc.path, null);
        },
      },
    ];
    if (loc.virtualId === 'trash') {
      items.push({
        id: 'loc-empty-trash',
        label: 'Empty Trash…',
        icon: 'trash',
        danger: true,
        dividerBefore: true,
        onSelect: () => setEmptyTrashConfirm(true),
      });
    } else if (loc.draggableToDock && sdk.system?.settings) {
      const pinned = pinnedFolders.includes(loc.path);
      items.push({
        id: 'loc-pin-dock',
        label: pinned ? 'Remove from Dock' : 'Pin to Dock',
        icon: 'pin',
        checked: pinned,
        dividerBefore: true,
        onSelect: () => sdk.system?.settings?.toggleDockFolderPin(loc.path),
      });
    }
    setCtxMenu({ open: true, x: e.clientX, y: e.clientY, items });
  };

  // Keyboard Accessibility
  const handleRootKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const isEditable =
      Boolean(target) &&
      (target!.tagName === 'INPUT' ||
        target!.tagName === 'TEXTAREA' ||
        target!.isContentEditable);

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }

    if (e.key === 'Escape') {
      if (ctxMenu.open) setCtxMenu((prev) => ({ ...prev, open: false }));
      else if (panelOpen) setPanelOpen(false);
      else if (selectedToolId) setSelectedToolId(null);
      else if (selectedPaths.size > 0) setSelectedPaths(new Set());
      else if (query) setQuery('');
      return;
    }

    if (isEditable) return;

    if (virtualSection === 'tools') {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && selectedTool) {
        e.preventDefault();
        setPanelTab('info');
        setPanelOpen(true);
        return;
      }
      if (e.key === ' ' && selectedTool) {
        e.preventDefault();
        setPanelTab('info');
        setPanelOpen((v) => !v);
        return;
      }
      if (e.key === 'Enter' && selectedTool) {
        e.preventDefault();
        void sdk.system?.launchApp?.(selectedTool.manifest.id);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedTool) {
        e.preventDefault();
        requestDeleteTool(selectedTool);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (displayedTools.length === 0) return;
        e.preventDefault();
        const idx = selectedTool
          ? displayedTools.findIndex((r) => r.manifest.id === selectedTool.manifest.id)
          : -1;
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(displayedTools.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        const nextTool = displayedTools[nextIdx];
        if (nextTool) setSelectedToolId(nextTool.manifest.id);
      }
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelectedPaths(new Set(displayedEntries.map((item) => item.path)));
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && selectedItems.length > 0) {
      e.preventDefault();
      setClipboard({ op: 'copy', paths: selectedItems.map((i) => i.path) });
      setStatusNotice(`Copied ${selectedItems.length} ${selectedItems.length === 1 ? 'item' : 'items'}.`);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'x' && selectedItems.length > 0) {
      e.preventDefault();
      setClipboard({ op: 'cut', paths: selectedItems.map((i) => i.path) });
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && clipboard.op) {
      e.preventDefault();
      void handlePaste();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && primarySelected) {
      e.preventDefault();
      setPanelTab('info');
      setPanelOpen(true);
      return;
    }

    if (e.key === ' ' && primarySelected) {
      e.preventDefault();
      if (panelOpen && panelTab === 'preview') setPanelOpen(false);
      else {
        setPanelTab('preview');
        setPanelOpen(true);
      }
      return;
    }

    if (e.key === 'Enter' && primarySelected) {
      e.preventDefault();
      void openItem(primarySelected);
      return;
    }

    if (e.key === 'F2' && primarySelected && virtualSection !== 'trash') {
      e.preventDefault();
      openRenameDialog(primarySelected);
      return;
    }

    if (e.key === 'Delete' && selectedItems.length > 0) {
      e.preventDefault();
      setDeleteTargets(selectedItems);
      return;
    }

    if (e.key === 'Backspace' && !virtualSection) {
      const parent = parentDirFor(cwd);
      if (parent && parent !== cwd) {
        e.preventDefault();
        navigateTo(parent, null);
      }
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (displayedEntries.length === 0) return;
      e.preventDefault();
      const idx = primarySelected
        ? displayedEntries.findIndex((i) => i.path === primarySelected.path)
        : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(displayedEntries.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextItem = displayedEntries[nextIdx];
      if (nextItem) {
        setSelectedPaths(new Set([nextItem.path]));
        setAnchorPath(nextItem.path);
      }
    }
  };

  // Sidebar items (zero fabricated providers!)
  const homeSidebarItems = useMemo<SidebarLocation[]>(
    () => [
      {
        id: 'v-tools',
        label: 'Tools',
        path: '/Tools',
        kind: 'virtual',
        virtualId: 'tools',
        count: installedToolCount,
      },
      { id: 'v-recent', label: 'Recent', path: '/home', kind: 'virtual', virtualId: 'recent' },
      {
        id: 'v-starred',
        label: 'Starred',
        path: '/home',
        kind: 'virtual',
        virtualId: 'starred',
        count: starredPaths.size,
      },
      {
        id: 'v-trash',
        label: 'Trash',
        path: '/home/.Trash',
        kind: 'virtual',
        virtualId: 'trash',
        count: trashCount,
      },
    ],
    [installedToolCount, starredPaths.size, trashCount],
  );

  const locationSidebarItems = useMemo<SidebarLocation[]>(() => {
    const base: SidebarLocation[] = [
      { id: 'loc-home', label: 'Home', path: '/home', kind: 'folder', draggableToDock: true },
      { id: 'loc-desktop', label: 'Desktop', path: '/home/Desktop', kind: 'folder', draggableToDock: true },
      { id: 'loc-docs', label: 'Documents', path: '/home/Documents', kind: 'folder', draggableToDock: true },
      { id: 'loc-downloads', label: 'Downloads', path: '/home/Downloads', kind: 'folder', draggableToDock: true },
      { id: 'loc-projects', label: 'Projects', path: '/home/Projects', kind: 'folder', draggableToDock: true },
      { id: 'loc-tmp', label: 'Temp', path: '/tmp', kind: 'folder', draggableToDock: true },
    ];
    if (isSignedIn) {
      base.push({ id: 'loc-online', label: 'Online', path: '/Online', kind: 'folder', draggableToDock: true });
    }
    if (linuxCaps?.available) {
      base.push({ id: 'loc-linux', label: 'Linux', path: 'linux:/', kind: 'folder', draggableToDock: true });
    }
    return base;
  }, [isSignedIn, linuxCaps?.available]);

  const handleSortHeader = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'modified' || key === 'size' ? 'desc' : 'asc');
    }
  };

  // Drag handlers for individual workspace items
  const handleItemDragStart = (e: DragEvent<HTMLElement>, item: VfsStat) => {
    const paths = selectedPaths.has(item.path) ? selectedItems.map((i) => i.path) : [item.path];
    e.dataTransfer?.setData(VFS_DRAG_MIME, JSON.stringify(paths));
    if (item.kind === 'directory' && paths.length === 1) {
      // Allow dragging a folder directly into the macOS Dock (folders & apps ONLY!)
      setDockDragData(e, { kind: 'folder', path: item.path, name: item.name });
    }
  };

  const handleFolderDragOver = (e: DragEvent<HTMLElement>, folder: VfsStat) => {
    if (folder.kind !== 'directory') return;
    if (e.dataTransfer?.types.includes(VFS_DRAG_MIME)) {
      e.preventDefault();
      if (dropHoverPath !== folder.path) setDropHoverPath(folder.path);
    }
  };

  const handleFolderDrop = (e: DragEvent<HTMLElement>, folder: VfsStat) => {
    if (folder.kind !== 'directory') return;
    setDropHoverPath(null);
    const raw = e.dataTransfer?.getData(VFS_DRAG_MIME);
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const paths = JSON.parse(raw) as string[];
      if (Array.isArray(paths) && paths.length > 0) {
        void handleMoveItemsToFolder(folder.path, paths);
      }
    } catch {
      /* ignore */
    }
  };

  const primaryIndex = primarySelected
    ? displayedEntries.findIndex((i) => i.path === primarySelected.path)
    : -1;

  const currentHeading = virtualSection
    ? virtualSection[0]!.toUpperCase() + virtualSection.slice(1)
    : debouncedQuery
      ? `Search "${debouncedQuery}"`
      : folderDisplayName(cwd);

  const currentStorageMode: 'local' | 'online' | 'linux' = isOnlineCloudPath(cwd)
    ? 'online'
    : isLinuxPath(cwd)
      ? 'linux'
      : 'local';

  const handleStorageModeSwitch = useCallback(
    async (nextMode: 'local' | 'online' | 'linux') => {
      if (nextMode === currentStorageMode) return;

      if (nextMode === 'linux') {
        if (!linuxCaps?.available) {
          setStorageSwitchDialog({
            target: 'local',
            title: 'Linux Workspace Unavailable',
            message: 'Start a Linux environment in Environments before browsing Linux files.',
          });
          return;
        }
        navigateTo('linux:/', null);
        return;
      }

      if (nextMode === 'online') {
        if (!isSignedIn) {
          setStorageSwitchDialog({
            target: 'online',
            title: 'Online Storage Unavailable',
            message: 'Sign in to your Toolbox account to switch to Online storage.',
            requiresSignIn: true,
          });
          return;
        }
        // Map current working directory (/home/foo -> /Online/foo, /home -> /Online)
        const rel =
          !virtualSection && cwd.startsWith('/home/')
            ? cwd.slice('/home/'.length)
            : '';
        const mappedOnline = rel ? `/Online/${rel}` : '/Online';
        if (!rel) {
          navigateTo('/Online', null);
          return;
        }
        try {
          const cloudFs = await loadCloudFs();
          const existing = await cloudFs.stat(mappedOnline, { storage: 'online' });
          if (existing && existing.isDirectory) {
            navigateTo(mappedOnline, null);
          } else {
            setStorageSwitchDialog({
              target: 'online',
              title: 'Folder Not Available Online',
              message: `"${folderDisplayName(cwd)}" (${mappedOnline}) does not exist in Online storage.`,
              fallbackPath: '/Online',
              fallbackLabel: 'Open Online Home',
            });
          }
        } catch {
          setStorageSwitchDialog({
            target: 'online',
            title: 'Folder Not Available Online',
            message: `"${folderDisplayName(cwd)}" is not available in Online storage right now.`,
            fallbackPath: '/Online',
            fallbackLabel: 'Open Online Home',
          });
        }
        return;
      }

      // Switching to Local
      const rel =
        isOnlineCloudPath(cwd) && cwd.startsWith('/Online/')
          ? cwd.slice('/Online/'.length)
          : isLinuxPath(cwd)
            ? toLinuxRel(cwd)
            : '';
      const mappedLocal = rel ? `/home/${rel}` : '/home';
      if (!rel) {
        navigateTo('/home', null);
        return;
      }
      try {
        const exists = await vfs.exists(mappedLocal);
        if (exists) {
          const st = await vfs.stat(mappedLocal);
          if (st.kind === 'directory') {
            navigateTo(mappedLocal, null);
            return;
          }
        }
      } catch {
        /* fall through to unavailable dialog */
      }
      setStorageSwitchDialog({
        target: 'local',
        title: 'Folder Not Available Locally',
        message: `"${folderDisplayName(cwd)}" (${mappedLocal}) does not exist in Local storage.`,
        fallbackPath: '/home',
        fallbackLabel: 'Open Local Home',
      });
    },
    [currentStorageMode, cwd, isSignedIn, linuxCaps?.available, navigateTo, vfs, virtualSection],
  );

  const isToolsView = virtualSection === 'tools';
  const isTrashView = virtualSection === 'trash' || cwd === '/home/.Trash';

  const openToolContextMenu = (e: MouseEvent, rec: InstalledAppRecord) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedToolId(rec.manifest.id);
    const isPinnedDock = pinnedApps.includes(rec.manifest.id);
    const isPermanent = rec.manifest.id === PERMANENT_DOCK_APP_ID;
    const isSystemTool = rec.manifest.class === 'system';
    const items: ContextMenuItem[] = [
      {
        id: 'tool-open',
        label: 'Open',
        icon: 'externalLink',
        onSelect: () => void sdk.system?.launchApp?.(rec.manifest.id),
      },
      ...(!isPermanent && sdk.system?.settings
        ? [
            {
              id: 'tool-pin-dock',
              label: isPinnedDock ? 'Remove from Dock' : 'Pin to Dock',
              icon: 'pin' as const,
              checked: isPinnedDock,
              onSelect: () => sdk.system?.settings?.toggleDockPin(rec.manifest.id),
            },
          ]
        : []),
      {
        id: 'tool-info',
        label: 'Get Information',
        icon: 'info',
        shortcut: 'Cmd+I',
        dividerBefore: true,
        onSelect: () => {
          setPanelTab('info');
          setPanelOpen(true);
        },
      },
      {
        id: 'tool-manage',
        label: 'Show in Tools Manager',
        icon: 'apps',
        onSelect: () => void sdk.system?.launchApp?.('com.toolbox.apps', { appId: rec.manifest.id }),
      },
      ...(!isSystemTool && sdk.system?.uninstallApp
        ? [
            {
              id: 'tool-delete',
              label: 'Delete Tool…',
              icon: 'trash' as const,
              shortcut: 'Del',
              danger: true,
              dividerBefore: true,
              onSelect: () => requestDeleteTool(rec),
            },
          ]
        : []),
    ];
    setCtxMenu({ open: true, x: e.clientX, y: e.clientY, items });
  };

  const openMoreMenu = (e: MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setCtxMenu({
      open: true,
      x: Math.max(8, rect.right - 180),
      y: rect.bottom + 4,
      items: [
        {
          id: 'more-new-folder',
          label: 'New Folder',
          icon: 'folder',
          disabled: Boolean(virtualSection),
          onSelect: () => {
            setCreateBaseDir(null);
            setNewName('');
            setDialogError(null);
            setCreateDialog('folder');
          },
        },
        {
          id: 'more-new-file',
          label: 'New File',
          icon: 'file',
          disabled: Boolean(virtualSection),
          onSelect: () => {
            setCreateBaseDir(null);
            setNewName('');
            setDialogError(null);
            setCreateDialog('file');
          },
        },
        {
          id: 'more-upload',
          label: 'Upload Files…',
          icon: 'upload',
          onSelect: () => {
            setUploadTargetDir(null);
            fileInputRef.current?.click();
          },
        },
        {
          id: 'more-hidden',
          label: prefs.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files',
          icon: 'eye',
          checked: prefs.showHidden,
          dividerBefore: true,
          onSelect: () => updatePrefs({ showHidden: !prefs.showHidden }),
        },
        {
          id: 'more-goto',
          label: 'Go to Folder…',
          icon: 'folder',
          onSelect: () => {
            setGoToInput(cwd);
            setGoToOpen(true);
          },
        },
        {
          id: 'more-refresh',
          label: 'Refresh',
          icon: 'refresh',
          dividerBefore: true,
          onSelect: () => void refreshView(cwd, virtualSection),
        },
      ],
    });
  };

  return (
    <div
      ref={rootRef}
      className="tb-files-root"
      tabIndex={0}
      onKeyDown={handleRootKeyDown}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Compact Application Header (restrained — no duplicate Files title or permanent New/Upload clutter) */}
      <header className="tb-files-header">
        <div className="tb-files-header-left">
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label={isMobile ? 'Open locations' : prefs.sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
            title={isMobile ? 'Locations' : 'Toggle sidebar'}
            onClick={() => {
              if (isMobile) setMobileDrawerOpen((v) => !v);
              else updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed });
            }}
          >
            <Icon name="sidebar" size={14} />
          </Button>
          <div className="tb-files-nav-arrows">
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              disabled={historyIdx <= 0}
              aria-label="Back"
              title="Back"
              onClick={goBack}
            >
              <Icon name="arrowLeft" size={13} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              disabled={historyIdx >= history.length - 1}
              aria-label="Forward"
              title="Forward"
              onClick={goForward}
            >
              <Icon name="arrowRight" size={13} />
            </Button>
          </div>
          <SelectMenu
            ariaLabel="Storage location"
            variant="sm"
            value={currentStorageMode}
            options={[
              { value: 'local', label: 'Local' },
              { value: 'online', label: 'Online' },
              ...(linuxCaps?.available ? [{ value: 'linux' as const, label: 'Linux' }] : []),
            ]}
            onChange={(val) => void handleStorageModeSwitch(val)}
          />
        </div>

        <div className="tb-files-header-center">
          <div className="tb-files-search-wrap">
            <span className="tb-files-search-icon" aria-hidden="true">
              <Icon name="search" size={13} />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              className="tb-files-search-input"
              placeholder={isToolsView ? 'Search tools…' : 'Search files…'}
              aria-label={isToolsView ? 'Search tools' : 'Search files'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="tb-files-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <Icon name="close" size={12} />
              </button>
            ) : (
              <span className="tb-files-search-kbd" aria-hidden="true">
                ⌘F
              </span>
            )}
          </div>
        </div>

        <div className="tb-files-header-right">
          {!isMobile ? (
            <>
              <div className="tb-files-segmented" role="group" aria-label="View mode">
                {(
                  [
                    { id: 'list', label: 'List', aria: 'List view' },
                    { id: 'grid', label: 'Grid', aria: 'Grid view' },
                    { id: 'compact', label: 'Compact', aria: 'Compact view' },
                  ] as Array<{ id: FilesViewMode; label: string; aria: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    aria-label={mode.aria}
                    aria-pressed={prefs.viewMode === mode.id}
                    className={prefs.viewMode === mode.id ? 'is-active' : ''}
                    onClick={() => updatePrefs({ viewMode: mode.id })}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant={panelOpen ? 'default' : 'ghost'}
                iconOnly
                disabled={isToolsView ? !selectedTool : !primarySelected}
                aria-label="Toggle preview and details panel"
                title="Preview & Info (Space / ⌘I)"
                onClick={() => setPanelOpen((v) => !v)}
              >
                <Icon name="info" size={14} />
              </Button>
            </>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label="More options"
            title="New Folder, New File, Upload & more"
            onClick={openMoreMenu}
          >
            <Icon name="moreHorizontal" size={15} />
          </Button>
        </div>
      </header>

      {/* Main Three-Region Desktop Shell */}
      <div className="tb-files-body">
        {!isMobile && !prefs.sidebarCollapsed ? (
          <FilesSidebar
            homeItems={homeSidebarItems}
            locationItems={locationSidebarItems}
            cwd={cwd}
            virtualSection={virtualSection}
            usage={currentStorageMode === 'online' ? onlineUsage : null}
            width={prefs.sidebarWidth}
            onSelectVirtual={(sec) =>
              navigateTo(sec === 'trash' ? '/home/.Trash' : sec === 'tools' ? '/Tools' : '/home', sec)
            }
            onSelectPath={(path) => navigateTo(path, null)}
            onLocationContextMenu={openSidebarLocationContext}
            onDropMoveToFolder={(target, paths) => void handleMoveItemsToFolder(target, paths)}
            onDropTrashTool={(appId) => {
              const rec = registryRecords[appId];
              if (rec) requestDeleteTool(rec);
            }}
            onResizeWidth={(w) => updatePrefs({ sidebarWidth: w })}
          />
        ) : null}

        {isMobile && mobileDrawerOpen ? (
          <div
            className="tb-files-drawer-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileDrawerOpen(false);
            }}
          >
            <FilesSidebar
              homeItems={homeSidebarItems}
              locationItems={locationSidebarItems}
              cwd={cwd}
              virtualSection={virtualSection}
              usage={currentStorageMode === 'online' ? onlineUsage : null}
              width={260}
              isMobileDrawer
              onSelectVirtual={(sec) =>
              navigateTo(sec === 'trash' ? '/home/.Trash' : sec === 'tools' ? '/Tools' : '/home', sec)
            }
              onSelectPath={(path) => navigateTo(path, null)}
              onLocationContextMenu={openSidebarLocationContext}
              onDropMoveToFolder={(target, paths) => void handleMoveItemsToFolder(target, paths)}
              onDropTrashTool={(appId) => {
                const rec = registryRecords[appId];
                if (rec) requestDeleteTool(rec);
              }}
              onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
            />
          </div>
        ) : null}

        <section
          className={`tb-files-workspace ${externalDragOver ? 'is-external-drop' : ''}`.trim()}
          aria-label="Directory contents"
          onContextMenu={(e) => {
            if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.tb-files-content')) {
              openBackgroundContextMenu(e);
            }
          }}
          onDragEnter={(e) => {
            if (e.dataTransfer?.types.includes('Files')) {
              dragDepthRef.current++;
              setExternalDragOver(true);
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer?.types.includes('Files')) {
              e.preventDefault();
            }
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setExternalDragOver(false);
          }}
          onDrop={(e) => {
            dragDepthRef.current = 0;
            setExternalDragOver(false);
            if (e.dataTransfer?.files?.length) {
              e.preventDefault();
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
        >
          {/* Breadcrumbs + Directory Sub-bar */}
          <div className="tb-files-subbar">
            <div className="tb-files-subbar-top">
              <FilesBreadcrumbs
                cwd={cwd}
                virtualSection={virtualSection}
                onNavigate={(p) => navigateTo(p, null)}
                onDropMove={(target, paths) => void handleMoveItemsToFolder(target, paths)}
              />
            </div>

            <div className="tb-files-subbar-row">
              <div className="tb-files-dir-heading">
                <h1 className="tb-files-dir-title">{currentHeading}</h1>
                <span className="tb-files-dir-count">
                  {isToolsView
                    ? `${displayedTools.length} ${displayedTools.length === 1 ? 'tool' : 'tools'}`
                    : searching
                      ? 'Searching…'
                      : `${displayedEntries.length} ${displayedEntries.length === 1 ? 'item' : 'items'}`}
                </span>
              </div>

              <div className="tb-files-controls-row">
                {isTrashView && displayedEntries.length > 0 ? (
                  <Button size="sm" variant="danger" onClick={() => setEmptyTrashConfirm(true)}>
                    Empty Trash
                  </Button>
                ) : null}
                {!isToolsView ? (
                  <>
                    <Button
                      size="sm"
                      variant={filtersOpen || typeFilter !== 'all' ? 'default' : 'ghost'}
                      aria-expanded={filtersOpen}
                      onClick={() => setFiltersOpen((v) => !v)}
                    >
                      <Icon name="sliders" size={12} />
                      <span>{typeFilter !== 'all' ? 'Filters (1)' : 'Filters'}</span>
                    </Button>
                    {filtersOpen ? (
                      <SelectMenu
                        ariaLabel="Filter by file type"
                        variant="sm"
                        value={typeFilter}
                        options={TYPE_FILTER_OPTIONS}
                        onChange={(val) => setTypeFilter(val)}
                      />
                    ) : null}
                  </>
                ) : null}
                <SelectMenu
                  ariaLabel="Sort items"
                  variant="sm"
                  align="right"
                  prefix="Sort:"
                  value={`${sortKey}:${sortDir}`}
                  options={[
                    { value: 'name:asc', label: 'Name (A–Z)' },
                    { value: 'name:desc', label: 'Name (Z–A)' },
                    { value: 'modified:desc', label: 'Newest' },
                    { value: 'modified:asc', label: 'Oldest' },
                    { value: 'size:desc', label: 'Largest' },
                    { value: 'type:asc', label: 'Type' },
                  ]}
                  onChange={(val) => {
                    const [k, d] = val.split(':') as [SortKey, SortDir];
                    setSortKey(k);
                    setSortDir(d);
                  }}
                />
                {isMobile ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    aria-label={prefs.viewMode === 'grid' ? 'Switch to List view' : 'Switch to Grid view'}
                    onClick={() =>
                      updatePrefs({ viewMode: prefs.viewMode === 'grid' ? 'list' : 'grid' })
                    }
                  >
                    <Icon name={prefs.viewMode === 'grid' ? 'list' : 'grid'} size={14} />
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {/* Upload Progress, Error & Status Banners */}
          {uploads.length > 0 ? (
            <div className="tb-files-banner" role="status">
              <span>
                {uploads.some((u) => u.status === 'uploading')
                  ? `Uploading ${uploads.length} ${uploads.length === 1 ? 'file' : 'files'}…`
                  : uploads.some((u) => u.status === 'error')
                    ? `Upload finished with errors (${uploads.filter((u) => u.status === 'error').map((u) => u.name).join(', ')})`
                    : `Uploaded ${uploads.length} ${uploads.length === 1 ? 'file' : 'files'}.`}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setUploads([])}>
                Dismiss
              </Button>
            </div>
          ) : null}

          {errorMsg ? (
            <div className="tb-files-banner is-error" role="alert">
              <span>{errorMsg}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <Button size="sm" variant="ghost" onClick={() => void refreshView(cwd, virtualSection)}>
                  Retry
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setErrorMsg(null)}>
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}

          {statusNotice ? (
            <div className="tb-files-banner" role="status">
              <span>{statusNotice}</span>
              <Button size="sm" variant="ghost" onClick={() => setStatusNotice(null)}>
                Dismiss
              </Button>
            </div>
          ) : null}

          {/* Main File Listing Surface */}
          <div
            className="tb-files-content"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedPaths(new Set());
                setSelectedToolId(null);
              }
            }}
          >
            {isToolsView ? (
              displayedTools.length === 0 ? (
                <div className="tb-files-empty">
                  <Icon name={debouncedQuery ? 'search' : 'apps'} size={24} />
                  <div className="tb-files-empty-title">
                    {debouncedQuery ? 'No matching tools found.' : 'No tools installed.'}
                  </div>
                  {debouncedQuery ? (
                    <Button size="sm" onClick={() => setQuery('')}>
                      Clear search
                    </Button>
                  ) : null}
                </div>
              ) : prefs.viewMode === 'grid' ? (
                <div className="tb-files-grid" role="grid" aria-label="Installed tools grid">
                  {displayedTools.map((rec) => {
                    const isSelected = selectedToolId === rec.manifest.id;
                    return (
                      <div
                        key={rec.manifest.id}
                        role="gridcell"
                        tabIndex={0}
                        draggable
                        title={`${rec.manifest.name} — double-click to open, or drag to Dock`}
                        className={`tb-files-card ${isSelected ? 'is-selected' : ''}`.trim()}
                        onClick={() => setSelectedToolId(rec.manifest.id)}
                        onDoubleClick={() => void sdk.system?.launchApp?.(rec.manifest.id)}
                        onContextMenu={(e) => openToolContextMenu(e, rec)}
                        onDragStart={(e) =>
                          setDockDragData(e, { kind: 'app', appId: rec.manifest.id })
                        }
                      >
                        <div className="tb-files-card-visual">
                          <AppIconView
                            appId={rec.manifest.id}
                            icon={rec.manifest.icon}
                            size={38}
                          />
                        </div>
                        <div className="tb-files-card-name" title={rec.manifest.name}>
                          {rec.manifest.name}
                        </div>
                        <div className="tb-files-card-meta">
                          <span>{formatToolCategory(rec.manifest.category)}</span>
                          <span>v{rec.manifest.version}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <table
                  className={`tb-files-table ${prefs.viewMode === 'compact' ? 'is-compact' : ''}`.trim()}
                  aria-label="Installed tools list"
                >
                  <thead>
                    <tr>
                      <th className="tb-files-col-name">
                        <button
                          type="button"
                          className="tb-files-th-btn"
                          onClick={() => handleSortHeader('name')}
                        >
                          <span>Name</span>
                          {sortKey === 'name' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                        </button>
                      </th>
                      <th className="tb-files-col-modified">
                        <button
                          type="button"
                          className="tb-files-th-btn"
                          onClick={() => handleSortHeader('modified')}
                        >
                          <span>Version</span>
                          {sortKey === 'modified' ? (
                            <span>{sortDir === 'asc' ? '↑' : '↓'}</span>
                          ) : null}
                        </button>
                      </th>
                      <th className="tb-files-col-type">
                        <button
                          type="button"
                          className="tb-files-th-btn"
                          onClick={() => handleSortHeader('type')}
                        >
                          <span>Category</span>
                          {sortKey === 'type' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                        </button>
                      </th>
                      <th className="tb-files-col-size">Source</th>
                      <th className="tb-files-col-actions" aria-label="Row actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {displayedTools.map((rec) => {
                      const isSelected = selectedToolId === rec.manifest.id;
                      return (
                        <tr
                          key={rec.manifest.id}
                          draggable
                          title={`${rec.manifest.name} — double-click to open, or drag to Dock`}
                          className={`tb-files-row ${isSelected ? 'is-selected' : ''}`.trim()}
                          onClick={() => setSelectedToolId(rec.manifest.id)}
                          onDoubleClick={() => void sdk.system?.launchApp?.(rec.manifest.id)}
                          onContextMenu={(e) => openToolContextMenu(e, rec)}
                          onDragStart={(e) =>
                            setDockDragData(e, { kind: 'app', appId: rec.manifest.id })
                          }
                        >
                          <td className="tb-files-col-name">
                            <div className="tb-files-name-cell">
                              <AppIconView
                                appId={rec.manifest.id}
                                icon={rec.manifest.icon}
                                size={prefs.viewMode === 'compact' ? 18 : 22}
                              />
                              <span className="tb-files-name-text" title={rec.manifest.name}>
                                {rec.manifest.name}
                              </span>
                            </div>
                          </td>
                          <td className="tb-files-col-modified tb-files-muted">
                            v{rec.manifest.version}
                          </td>
                          <td className="tb-files-col-type tb-files-muted">
                            {formatToolCategory(rec.manifest.category)}
                          </td>
                          <td className="tb-files-col-size tb-files-muted">
                            {formatToolSource(rec)}
                          </td>
                          <td
                            className="tb-files-col-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="tb-files-row-action">
                              <Button
                                size="sm"
                                variant="ghost"
                                iconOnly
                                aria-label={`Actions for ${rec.manifest.name}`}
                                onClick={(e) => openToolContextMenu(e, rec)}
                              >
                                <Icon name="moreHorizontal" size={13} />
                              </Button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : loading && displayedEntries.length === 0 ? (
              <div className="tb-files-skeleton-list" aria-busy="true" aria-label="Loading files">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="tb-files-skel-line" style={{ width: `${65 + (i % 3) * 12}%` }} />
                ))}
              </div>
            ) : displayedEntries.length === 0 ? (
              <div className="tb-files-empty">
                <Icon name={debouncedQuery ? 'search' : isTrashView ? 'trash' : 'folder'} size={24} />
                <div className="tb-files-empty-title">
                  {debouncedQuery
                    ? 'No matching files found.'
                    : virtualSection === 'starred'
                      ? 'No starred items yet.'
                      : virtualSection === 'recent'
                        ? 'No recent files yet.'
                        : isTrashView
                          ? 'Trash is empty.'
                          : 'This folder is empty.'}
                </div>
                {debouncedQuery || typeFilter !== 'all' ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setTypeFilter('all');
                    }}
                  >
                    Clear search &amp; filters
                  </Button>
                ) : !virtualSection ? (
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setNewName('');
                        setDialogError(null);
                        setCreateDialog('folder');
                      }}
                    >
                      New Folder
                    </Button>
                    <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                      Upload Files
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : prefs.viewMode === 'grid' ? (
              <div className="tb-files-grid" role="grid" aria-label="Files grid">
                {displayedEntries.map((item) => {
                  const isSelected = selectedPaths.has(item.path);
                  const isFolder = item.kind === 'directory';
                  const thumb = thumbUrls[item.path];
                  return (
                    <div
                      key={item.path}
                      role="gridcell"
                      tabIndex={0}
                      draggable
                      className={`tb-files-card ${isSelected ? 'is-selected' : ''} ${dropHoverPath === item.path ? 'is-drop-target' : ''}`.trim()}
                      onClick={(e) => handleSelectItem(e, item)}
                      onDoubleClick={() => void openItem(item)}
                      onContextMenu={(e) => openItemContextMenu(e, item)}
                      onDragStart={(e) => handleItemDragStart(e, item)}
                      onDragOver={(e) => handleFolderDragOver(e, item)}
                      onDragLeave={() => {
                        if (dropHoverPath === item.path) setDropHoverPath(null);
                      }}
                      onDrop={(e) => handleFolderDrop(e, item)}
                    >
                      <div className="tb-files-card-visual">
                        {thumb ? (
                          <img src={thumb} alt={item.name} loading="lazy" />
                        ) : (
                          <FileTypeIcon
                            name={item.name}
                            path={item.path}
                            kind={isFolder ? 'directory' : item.mimeType || 'file'}
                            size={34}
                          />
                        )}
                      </div>
                      <div className="tb-files-card-name" title={item.name}>
                        {item.name}
                      </div>
                      <div className="tb-files-card-meta">
                        <span>{isFolder ? 'Folder' : formatBytes(item.size)}</span>
                        <span>{formatRelativeDate(item.updatedAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <table
                className={`tb-files-table ${prefs.viewMode === 'compact' ? 'is-compact' : ''}`.trim()}
                aria-label="Files list"
              >
                <thead>
                  <tr>
                    <th className="tb-files-col-check">
                      <input
                        type="checkbox"
                        aria-label="Select all items"
                        checked={
                          displayedEntries.length > 0 &&
                          selectedPaths.size === displayedEntries.length
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedPaths(new Set(displayedEntries.map((i) => i.path)));
                          } else {
                            setSelectedPaths(new Set());
                          }
                        }}
                      />
                    </th>
                    <th className="tb-files-col-name">
                      <button
                        type="button"
                        className="tb-files-th-btn"
                        onClick={() => handleSortHeader('name')}
                      >
                        <span>Name</span>
                        {sortKey === 'name' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                      </button>
                    </th>
                    <th className="tb-files-col-modified">
                      <button
                        type="button"
                        className="tb-files-th-btn"
                        onClick={() => handleSortHeader('modified')}
                      >
                        <span>Modified</span>
                        {sortKey === 'modified' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                      </button>
                    </th>
                    <th className="tb-files-col-type">
                      <button
                        type="button"
                        className="tb-files-th-btn"
                        onClick={() => handleSortHeader('type')}
                      >
                        <span>Type</span>
                        {sortKey === 'type' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                      </button>
                    </th>
                    <th className="tb-files-col-size">
                      <button
                        type="button"
                        className="tb-files-th-btn"
                        onClick={() => handleSortHeader('size')}
                      >
                        <span>Size</span>
                        {sortKey === 'size' ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                      </button>
                    </th>
                    <th className="tb-files-col-actions" aria-label="Row actions" />
                  </tr>
                </thead>
                <tbody>
                  {displayedEntries.map((item) => {
                    const isSelected = selectedPaths.has(item.path);
                    const isFolder = item.kind === 'directory';
                    const isStarred = starredPaths.has(item.path);
                    const thumb = thumbUrls[item.path];
                    return (
                      <tr
                        key={item.path}
                        draggable
                        className={`tb-files-row ${isFolder ? 'is-folder' : ''} ${isSelected ? 'is-selected' : ''} ${dropHoverPath === item.path ? 'is-drop-target' : ''}`.trim()}
                        onClick={(e) => handleSelectItem(e, item)}
                        onDoubleClick={() => void openItem(item)}
                        onContextMenu={(e) => openItemContextMenu(e, item)}
                        onDragStart={(e) => handleItemDragStart(e, item)}
                        onDragOver={(e) => handleFolderDragOver(e, item)}
                        onDragLeave={() => {
                          if (dropHoverPath === item.path) setDropHoverPath(null);
                        }}
                        onDrop={(e) => handleFolderDrop(e, item)}
                      >
                        <td
                          className="tb-files-col-check"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.name}`}
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedPaths((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(item.path);
                                else next.delete(item.path);
                                return next;
                              });
                              setAnchorPath(item.path);
                            }}
                          />
                        </td>
                        <td className="tb-files-col-name">
                          <div className="tb-files-name-cell">
                            {thumb ? (
                              <img src={thumb} alt="" className="tb-files-thumb-sm" loading="lazy" />
                            ) : (
                              <FileTypeIcon
                                name={item.name}
                                path={item.path}
                                kind={isFolder ? 'directory' : item.mimeType || 'file'}
                                size={prefs.viewMode === 'compact' ? 15 : 17}
                              />
                            )}
                            <span className="tb-files-name-text" title={item.name}>
                              {item.name}
                            </span>
                            {isStarred ? (
                              <span className="tb-files-star-dot" title="Starred" aria-label="Starred">
                                <Icon name="pin" size={11} />
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="tb-files-col-modified tb-files-muted">
                          {formatRelativeDate(item.updatedAt)}
                        </td>
                        <td className="tb-files-col-type tb-files-muted">{kindLabelOf(item)}</td>
                        <td className="tb-files-col-size tb-files-muted">
                          {isFolder ? '—' : formatBytes(item.size)}
                        </td>
                        <td
                          className="tb-files-col-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="tb-files-row-action">
                            <Button
                              size="sm"
                              variant="ghost"
                              iconOnly
                              aria-label={`Actions for ${item.name}`}
                              onClick={(e) => openItemContextMenu(e, item)}
                            >
                              <Icon name="moreHorizontal" size={13} />
                            </Button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Floating Multi-Selection Bubble (ONLY when selecting 2+ items; theme-adaptive) */}
          {selectedItems.length > 1 ? (
            <div className="tb-files-selection-bubble" role="region" aria-label="Selected item actions">
              <span className="tb-files-bubble-count">{selectedItems.length} items selected</span>
              <span className="tb-files-bubble-divider" aria-hidden="true" />
              <div className="tb-files-bulk-actions">
                {isTrashView ? (
                  <Button size="sm" variant="primary" onClick={() => void handleRestoreFromTrash(selectedItems)}>
                    Restore
                  </Button>
                ) : (
                  <>
                    {selectedItems.some((i) => i.kind === 'file') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          for (const item of selectedItems) {
                            if (item.kind === 'file') void downloadItem(item);
                          }
                        }}
                      >
                        Download
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setClipboard({ op: 'copy', paths: selectedItems.map((i) => i.path) });
                        setStatusNotice(`Copied ${selectedItems.length} items.`);
                      }}
                    >
                      Copy
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setClipboard({ op: 'cut', paths: selectedItems.map((i) => i.path) });
                        setStatusNotice(`Ready to move ${selectedItems.length} items.`);
                      }}
                    >
                      Move
                    </Button>
                  </>
                )}
                <Button size="sm" variant="danger" onClick={() => setDeleteTargets(selectedItems)}>
                  {isTrashView ? 'Delete Permanently' : 'Delete'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  aria-label="Clear selection"
                  title="Clear selection"
                  onClick={() => setSelectedPaths(new Set())}
                >
                  <Icon name="close" size={12} />
                </Button>
              </div>
            </div>
          ) : null}
        </section>

        {/* Optional Contextual Preview & Info Panel */}
        {panelOpen && isToolsView && selectedTool ? (
          <aside
            className={`tb-files-preview ${isMobile ? 'is-mobile-fullscreen' : ''}`.trim()}
            role="dialog"
            aria-label={`Info — ${selectedTool.manifest.name}`}
          >
            <div className="tb-files-preview-head">
              {isMobile ? (
                <Button size="sm" variant="ghost" onClick={() => setPanelOpen(false)}>
                  <Icon name="arrowLeft" size={14} />
                  <span>Back</span>
                </Button>
              ) : (
                <span style={{ fontSize: 12, fontWeight: 600 }}>Tool Info</span>
              )}
              <div className="tb-files-preview-nav">
                {!isMobile ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    aria-label="Close panel"
                    title="Close (Esc)"
                    onClick={() => setPanelOpen(false)}
                  >
                    <Icon name="close" size={13} />
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="tb-files-preview-body">
              <div className="tb-files-preview-placeholder" style={{ paddingBottom: 12 }}>
                <AppIconView
                  appId={selectedTool.manifest.id}
                  icon={selectedTool.manifest.icon}
                  size={48}
                />
                <div className="tb-files-preview-placeholder-title">
                  {selectedTool.manifest.name}
                </div>
                <div className="tb-files-preview-placeholder-sub">
                  {selectedTool.manifest.description}
                </div>
              </div>
              <div className="tb-files-info-list">
                <div className="tb-files-info-row">
                  <span>Version</span>
                  <span>v{selectedTool.manifest.version}</span>
                </div>
                <div className="tb-files-info-row">
                  <span>Category</span>
                  <span>{formatToolCategory(selectedTool.manifest.category)}</span>
                </div>
                <div className="tb-files-info-row">
                  <span>Source</span>
                  <span>{formatToolSource(selectedTool)}</span>
                </div>
                <div className="tb-files-info-row">
                  <span>Publisher</span>
                  <span>{selectedTool.manifest.developer.name}</span>
                </div>
                <div className="tb-files-info-row">
                  <span>Identifier</span>
                  <span className="tb-files-mono">{selectedTool.manifest.id}</span>
                </div>
              </div>
            </div>
            <div className="tb-files-preview-foot">
              <Button
                size="sm"
                variant="primary"
                onClick={() => void sdk.system?.launchApp?.(selectedTool.manifest.id)}
              >
                Open
              </Button>
              {selectedTool.manifest.id !== PERMANENT_DOCK_APP_ID && sdk.system?.settings ? (
                <Button
                  size="sm"
                  onClick={() => sdk.system?.settings?.toggleDockPin(selectedTool.manifest.id)}
                >
                  {pinnedApps.includes(selectedTool.manifest.id)
                    ? 'Remove from Dock'
                    : 'Pin to Dock'}
                </Button>
              ) : null}
              {selectedTool.manifest.class !== 'system' && sdk.system?.uninstallApp ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => requestDeleteTool(selectedTool)}
                >
                  Delete
                </Button>
              ) : null}
            </div>
          </aside>
        ) : panelOpen && !isToolsView && primarySelected ? (
          <FilesPreviewPanel
            item={primarySelected}
            tab={panelTab}
            preview={previewData}
            starred={starredPaths.has(primarySelected.path)}
            folderChildCount={folderChildCount}
            canPrev={primaryIndex > 0}
            canNext={primaryIndex >= 0 && primaryIndex < displayedEntries.length - 1}
            isMobile={isMobile}
            onTabChange={setPanelTab}
            onPrev={() => {
              if (primaryIndex > 0) {
                const prev = displayedEntries[primaryIndex - 1]!;
                setSelectedPaths(new Set([prev.path]));
                setAnchorPath(prev.path);
              }
            }}
            onNext={() => {
              if (primaryIndex >= 0 && primaryIndex < displayedEntries.length - 1) {
                const next = displayedEntries[primaryIndex + 1]!;
                setSelectedPaths(new Set([next.path]));
                setAnchorPath(next.path);
              }
            }}
            onOpen={(item) => void openItem(item)}
            onDownload={(item) => void downloadItem(item)}
            onToggleStar={toggleStar}
            onNewFolderIn={(folder) => {
              setCreateBaseDir(folder.path);
              setNewName('');
              setDialogError(null);
              setCreateDialog('folder');
            }}
            onNewFileIn={(folder) => {
              setCreateBaseDir(folder.path);
              setNewName('');
              setDialogError(null);
              setCreateDialog('file');
            }}
            onUploadTo={(folder) => {
              setUploadTargetDir(folder.path);
              fileInputRef.current?.click();
            }}
            onCustomizeFolder={(folder) => {
              const existing = getCustomFolderIcon(folder.path);
              const preset = detectSystemFolderPreset(folder.name, folder.path);
              setCustomFolderGlyph(existing?.glyph ?? preset.glyph);
              setCustomFolderColor(existing?.color ?? preset.color);
              setCustomFolderImage(existing?.customImageDataUrl);
              setCustomizeFolderTarget(folder);
            }}
            onClose={() => setPanelOpen(false)}
          />
        ) : null}
      </div>

      {/* Context Menu */}
      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />

      {/* New Folder / New File Dialog */}
      <Dialog
        open={Boolean(createDialog)}
        title={createDialog === 'folder' ? 'New Folder' : 'New File'}
        onClose={() => {
          setCreateDialog(null);
          setDialogError(null);
        }}
        footer={
          <>
            <Button onClick={() => setCreateDialog(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreateEntry()}>
              Create
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="tb-files-create-name" style={{ fontSize: 12 }}>
            Name inside {folderDisplayName(createBaseDir || (virtualSection ? '/home' : cwd))}
          </label>
          <Input
            id="tb-files-create-name"
            autoFocus
            placeholder={createDialog === 'folder' ? 'Untitled Folder' : 'notes.txt'}
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setDialogError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateEntry();
            }}
          />
          {dialogError ? <Badge tone="danger">{dialogError}</Badge> : null}
        </div>
      </Dialog>

      {/* Rename Dialog (preserves extension via stem selection) */}
      <Dialog
        open={Boolean(renameTarget)}
        title="Rename"
        onClose={() => {
          setRenameTarget(null);
          setDialogError(null);
        }}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleConfirmRename()}>
              Rename
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="tb-files-rename-input" style={{ fontSize: 12 }}>
            New name
          </label>
          <Input
            id="tb-files-rename-input"
            autoFocus
            value={renameValue}
            onChange={(e) => {
              setRenameValue(e.target.value);
              setDialogError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleConfirmRename();
            }}
          />
          {dialogError ? <Badge tone="danger">{dialogError}</Badge> : null}
        </div>
      </Dialog>

      {/* Delete Tool Confirmation (from Files -> Tools, respecting dependent-app protection) */}
      <Dialog
        open={Boolean(deleteToolTarget)}
        title={deleteToolTarget ? `Delete "${deleteToolTarget.manifest.name}"` : 'Delete Tool'}
        onClose={() => {
          if (!deletingTool) {
            setDeleteToolTarget(null);
            setForceDeleteTool(false);
          }
        }}
        footer={
          deleteToolTarget ? (
            <>
              <Button
                disabled={deletingTool}
                onClick={() => {
                  setDeleteToolTarget(null);
                  setForceDeleteTool(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={
                  deletingTool ||
                  Boolean(
                    deleteToolImpact &&
                      !deleteToolImpact.canUninstallWithoutForce &&
                      !forceDeleteTool,
                  )
                }
                onClick={() => void handleConfirmDeleteTool()}
              >
                {deletingTool
                  ? 'Deleting…'
                  : deleteToolImpact && !deleteToolImpact.canUninstallWithoutForce
                    ? 'Force Delete Tool'
                    : 'Delete Tool'}
              </Button>
            </>
          ) : null
        }
      >
        {deleteToolTarget ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, lineHeight: 1.5 }}>
            <p style={{ margin: 0 }}>
              Remove <strong>{deleteToolTarget.manifest.name}</strong> (v
              {deleteToolTarget.manifest.version}) from your workspace? Its isolated app data will
              be cleared, while files saved in your personal folders remain untouched.
            </p>
            {deleteToolImpact && !deleteToolImpact.canUninstallWithoutForce ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-danger)',
                  background: 'color-mix(in srgb, var(--tb-danger) 8%, transparent)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontWeight: 600 }}>Other installed tools depend on this tool</div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {deleteToolImpact.dependents.map((dep) => (
                    <li key={dep.appId}>
                      <strong>{dep.appName}</strong> (requires {dep.requiredVersion})
                    </li>
                  ))}
                </ul>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={forceDeleteTool}
                    onChange={(e) => setForceDeleteTool(e.target.checked)}
                  />
                  <span>Force delete anyway (dependent tools may become unusable)</span>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Delete / Move to Trash Confirmation */}
      <Dialog
        open={deleteTargets.length > 0}
        title={isTrashView ? 'Delete Permanently' : 'Move to Trash'}
        onClose={() => setDeleteTargets([])}
        footer={
          <>
            <Button onClick={() => setDeleteTargets([])}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleConfirmDelete()}>
              {isTrashView ? 'Delete Permanently' : 'Move to Trash'}
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, lineHeight: 1.55, fontSize: 13 }}>
          {isTrashView
            ? `Permanently delete ${deleteTargets.length === 1 ? `"${deleteTargets[0]!.name}"` : `${deleteTargets.length} items`}? This action cannot be undone.`
            : `Move ${deleteTargets.length === 1 ? `"${deleteTargets[0]!.name}"` : `${deleteTargets.length} items`} to Trash? You can restore items from Trash later.`}
        </p>
      </Dialog>

      {/* Empty Trash Confirmation */}
      <Dialog
        open={emptyTrashConfirm}
        title="Empty Trash"
        onClose={() => setEmptyTrashConfirm(false)}
        footer={
          <>
            <Button onClick={() => setEmptyTrashConfirm(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleEmptyTrash()}>
              Empty Trash
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, lineHeight: 1.55, fontSize: 13 }}>
          Permanently remove all items in Trash? This action cannot be undone.
        </p>
      </Dialog>

      {/* Storage Location Availability Dialog */}
      <Dialog
        open={Boolean(storageSwitchDialog)}
        title={storageSwitchDialog?.title || 'Location Unavailable'}
        onClose={() => setStorageSwitchDialog(null)}
        footer={
          storageSwitchDialog ? (
            <>
              <Button onClick={() => setStorageSwitchDialog(null)}>Cancel</Button>
              {storageSwitchDialog.requiresSignIn ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    setStorageSwitchDialog(null);
                    void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
                  }}
                >
                  Open Account Settings
                </Button>
              ) : storageSwitchDialog.fallbackPath ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    const dest = storageSwitchDialog.fallbackPath!;
                    setStorageSwitchDialog(null);
                    navigateTo(dest, null);
                  }}
                >
                  {storageSwitchDialog.fallbackLabel || 'Open Root'}
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
          {storageSwitchDialog?.message}
        </p>
      </Dialog>

      {/* Go to Folder Dialog */}
      <Dialog
        open={goToOpen}
        title="Go to Folder"
        onClose={() => setGoToOpen(false)}
        footer={
          <>
            <Button onClick={() => setGoToOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                const target = goToInput.trim() || '/home';
                setGoToOpen(false);
                navigateTo(
        target,
        target === '/home/.Trash' ? 'trash' : target === '/Tools' ? 'tools' : null,
      );
              }}
            >
              Open
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="tb-files-goto-input" style={{ fontSize: 12 }}>
            Folder path
          </label>
          <Input
            id="tb-files-goto-input"
            autoFocus
            value={goToInput}
            onChange={(e) => setGoToInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const target = goToInput.trim() || '/home';
                setGoToOpen(false);
                navigateTo(
        target,
        target === '/home/.Trash' ? 'trash' : target === '/Tools' ? 'tools' : null,
      );
              }
            }}
          />
        </div>
      </Dialog>

      {/* Customize Folder Icon Dialog */}
      <Dialog
        open={Boolean(customizeFolderTarget)}
        title={customizeFolderTarget ? `Folder Icon — ${customizeFolderTarget.name}` : 'Folder Icon'}
        onClose={() => setCustomizeFolderTarget(null)}
        footer={
          customizeFolderTarget ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  resetCustomFolderIcon(customizeFolderTarget.path);
                  setCustomizeFolderTarget(null);
                }}
              >
                Reset Default
              </Button>
              <Button onClick={() => setCustomizeFolderTarget(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setCustomFolderIcon(customizeFolderTarget.path, {
                    glyph: customFolderGlyph,
                    color: customFolderColor,
                    customImageDataUrl: customFolderImage,
                  });
                  setCustomizeFolderTarget(null);
                }}
              >
                Save Icon
              </Button>
            </>
          ) : null
        }
      >
        {customizeFolderTarget ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {FOLDER_COLORS.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  aria-label={`Color ${col.label}`}
                  onClick={() => setCustomFolderColor(col.id)}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    border: customFolderColor === col.id ? '2px solid var(--tb-text)' : '1px solid var(--tb-border)',
                    background: col.front,
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {FOLDER_GLYPH_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  size="sm"
                  variant={customFolderGlyph === opt.id ? 'primary' : 'ghost'}
                  onClick={() => {
                    setCustomFolderGlyph(opt.id);
                    setCustomFolderImage(undefined);
                  }}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            <div>
              <input
                ref={customFolderIconInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setCustomFolderImage(reader.result);
                  };
                  reader.readAsDataURL(f);
                  e.target.value = '';
                }}
              />
              <Button size="sm" onClick={() => customFolderIconInputRef.current?.click()}>
                Upload Custom Image…
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
