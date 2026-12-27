import '../../../legacy-toolbox/css/viewer.css';
import '../../../legacy-toolbox/css/menu-motion.css';
import './files.css';
import JSZip from 'jszip';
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
  detectFileCategory,
  detectSystemFolderPreset,
  getCustomFolderIcon,
  getFileTypeColor,
  resetCustomFolderIcon,
  setCustomFolderIcon,
  type FolderColorId,
  type FolderGlyphId,
} from '../../design-system/FileTypeIcon';
import type { LinuxCapabilities, RemoteLinuxEntry } from '@kernel/execution/execution-service';
import { basename, dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat, VfsUsage } from '@kernel/vfs/types';
import { AppIconView } from '@shell/AppIconView';
import type { ToolboxSDK } from '@sdk/types';
import { renderMarkdown } from '../../../legacy-toolbox/js/lib/assistant/markdown.js';
import { fs as legacyCloudFs } from '../../../legacy-toolbox/js/lib/filesystem.js';
import { openFileViewer } from '../../../legacy-toolbox/js/lib/file-viewer.js';
import { getCurrentUser, onAuthChange } from '../../../legacy-toolbox/js/lib/supabase.js';
import { formatBytes, formatTimestamp } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';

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

function isOnlineCloudPath(path: string): boolean {
  return path === '/Online' || path.startsWith('/Online/');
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

type ViewMode = 'split' | 'grid' | 'list' | 'columns';
type SortOption =
  | 'name:asc'
  | 'name:desc'
  | 'modified:desc'
  | 'modified:asc'
  | 'size:desc'
  | 'size:asc'
  | 'kind:asc';
type ContentViewMode = 'formatted' | 'raw';

export const TAG_COLORS = {
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#22c55e',
  blue: '#3b82f6',
  purple: '#a855f7',
} as const;
type TagColor = keyof typeof TAG_COLORS;
const TAG_KEYS = Object.keys(TAG_COLORS) as TagColor[];
const TAGS_STORAGE_KEY = 'toolbox.v2.file_tags';

interface PreviewContent {
  kind:
    | 'text'
    | 'markdown'
    | 'json'
    | 'html'
    | 'image'
    | 'csv'
    | 'pdf'
    | 'audio'
    | 'video'
    | 'archive'
    | 'binary';
  text?: string;
  formattedText?: string;
  htmlMarkup?: string;
  imageUrl?: string;
  mediaUrl?: string;
  csvRows?: string[][];
  archiveEntries?: Array<{ name: string; size: number; isDir: boolean }>;
  loading?: boolean;
}

interface ClipboardState {
  op: 'copy' | 'cut' | null;
  paths: string[];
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

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

function isImageName(name: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg|bmp|avif|ico)$/i.test(name);
}

const KIND_LABELS: Record<string, string> = {
  folder: 'Folder',
  pdf: 'PDF document',
  spreadsheet: 'Spreadsheet',
  document: 'Document',
  presentation: 'Presentation',
  image: 'Image',
  json: 'JSON',
  code: 'Source code',
  audio: 'Audio',
  video: 'Video',
  archive: 'Archive',
  markdown: 'Markdown',
  text: 'Plain text',
  generic: 'File',
};

function kindLabelOf(item: VfsStat): string {
  if (item.kind === 'directory') return 'Folder';
  const cat = detectFileCategory(item.name, item.mimeType || 'file');
  const ext = extOf(item.name);
  if (cat === 'code' && ext) return `${ext.toUpperCase()} source`;
  if (cat === 'image' && ext) return `${ext.toUpperCase()} image`;
  if (cat === 'archive' && ext) return `${ext.toUpperCase()} archive`;
  return KIND_LABELS[cat] || 'File';
}

function formatWhen(ts: number, long = false): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return `Today, ${time}`;
  if (ts >= startOfToday - 86_400_000) return `Yesterday, ${time}`;
  const date = d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
  return long ? `${date}, ${time}` : date;
}

function folderDisplayName(path: string): string {
  if (path === '/home') return 'Home';
  if (path === '/') return 'Root';
  if (path === '/Online') return 'Online';
  if (path === 'linux:/') return 'Linux';
  return basename(path) || 'Home';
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

function loadTagsMap(): Record<string, TagColor[]> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TagColor[]>) : {};
  } catch {
    return {};
  }
}

function saveTagsMap(map: Record<string, TagColor[]>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TAGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function renderSvgGlyph(d: string, size = 15) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: d }}
    />
  );
}

const GLYPHS = {
  folderPlus:
    '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>',
  filePlus:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="12" x2="12" y2="18"/><line x1="9" y1="15" x2="15" y2="15"/>',
  split: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  scissors:
    '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
  sort: '<path d="M3 6h18"/><path d="M6 12h12"/><path d="M10 18h4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  checkAll: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 2.8 2.8L16 9.5"/>',
  expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
};

const QUICK_JUMP_PATHS = [
  { label: 'Home', path: '/home' },
  { label: 'Desktop', path: '/home/Desktop' },
  { label: 'Documents', path: '/home/Documents' },
  { label: 'Downloads', path: '/home/Downloads' },
  { label: 'Projects', path: '/home/Projects' },
  { label: 'Temp', path: '/tmp' },
  { label: 'Trash', path: '/home/.Trash' },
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
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [sortOption, setSortOption] = useState<SortOption>('name:asc');
  const [showHidden, setShowHidden] = useState(false);
  const [contentView, setContentView] = useState<ContentViewMode>('formatted');
  const [usage, setUsage] = useState<VfsUsage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Main-branch Tags, Clipboard, Thumbnails, Inline Rename, Open-With Menu, Drag-Drop
  const [tagsMap, setTagsMap] = useState<Record<string, TagColor[]>>(() => loadTagsMap());
  const [activeTagFilter, setActiveTagFilter] = useState<TagColor | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState>({ op: null, paths: [] });
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [inlineRename, setInlineRename] = useState('');
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const [dropHoverPath, setDropHoverPath] = useState<string | null>(null);
  const [externalDragOver, setExternalDragOver] = useState(false);

  // Inline Preview + Quick Look Preview
  const [inlinePreview, setInlinePreview] = useState<PreviewContent>({ kind: 'binary' });
  const [quickLookTarget, setQuickLookTarget] = useState<VfsStat | null>(null);
  const [quickLookContent, setQuickLookContent] = useState<PreviewContent>({ kind: 'binary' });

  // Dialogs & Context Menu
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    items: ContextMenuItem[];
  }>({ open: false, x: 0, y: 0, items: [] });
  const [createDialog, setCreateDialog] = useState<'folder' | 'file' | null>(null);
  const [newName, setNewName] = useState('');
  const [renameTarget, setRenameTarget] = useState<VfsStat | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [customizeFolderTarget, setCustomizeFolderTarget] = useState<VfsStat | null>(null);
  const [customFolderGlyph, setCustomFolderGlyph] = useState<FolderGlyphId>('none');
  const [customFolderColor, setCustomFolderColor] = useState<FolderColorId>('slate');
  const [customFolderImage, setCustomFolderImage] = useState<string | undefined>(undefined);
  const customFolderIconInputRef = useRef<HTMLInputElement>(null);

  const openCustomizeFolderDialog = useCallback((folder: VfsStat) => {
    const existing = getCustomFolderIcon(folder.path);
    const preset = detectSystemFolderPreset(folder.name, folder.path);
    setCustomFolderGlyph(existing?.glyph ?? preset.glyph);
    setCustomFolderColor(existing?.color ?? preset.color);
    setCustomFolderImage(existing?.customImageDataUrl);
    setCustomizeFolderTarget(folder);
  }, []);
  const [deleteTargets, setDeleteTargets] = useState<VfsStat[]>([]);
  const [infoTarget, setInfoTarget] = useState<VfsStat | null>(null);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToInput, setGoToInput] = useState('/home');

  const authState = useOptionalStore(sdk.system?.auth?.store, {
    status: 'guest' as const,
    user: null,
    configured: false,
    error: null,
  });
  const [legacySignedIn, setLegacySignedIn] = useState(() => Boolean(getCurrentUser()));
  useEffect(() => onAuthChange((u) => setLegacySignedIn(Boolean(u))), []);
  const isSignedIn = Boolean(authState.user) || legacySignedIn;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const openMenuRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const isOnline = isOnlineCloudPath(cwd);

  const toggleTag = useCallback((filePath: string, color: TagColor) => {
    setTagsMap((prev) => {
      const existing = prev[filePath] ?? [];
      const nextList = existing.includes(color)
        ? existing.filter((c) => c !== color)
        : [...existing, color];
      const next = { ...prev };
      if (nextList.length === 0) delete next[filePath];
      else next[filePath] = nextList;
      saveTagsMap(next);
      return next;
    });
  }, []);

  // Close Open-with popover on outside click
  useEffect(() => {
    if (!openMenuOpen) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [openMenuOpen]);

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
    (list: VfsStat[]) => {
      const [key, dir] = sortOption.split(':') as [string, 'asc' | 'desc'];
      const mul = dir === 'desc' ? -1 : 1;
      return [...list].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        if (key === 'size') return (a.size - b.size) * mul || a.name.localeCompare(b.name);
        if (key === 'modified') return (a.updatedAt - b.updatedAt) * mul || a.name.localeCompare(b.name);
        if (key === 'kind') {
          return kindLabelOf(a).localeCompare(kindLabelOf(b)) * mul || a.name.localeCompare(b.name);
        }
        return a.name.localeCompare(b.name) * mul;
      });
    },
    [sortOption],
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
      if (isOnlineCloudPath(targetPath)) {
        if (!isSignedIn) {
          throw new Error('Sign in to keep files in your account.');
        }
        const cloudFs = await loadCloudFs();
        const remote = await cloudFs.list(targetPath, { storage: 'online' });
        return remote.map(mapCloudEntryToStat);
      }
      if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Linux workspace is unavailable.');
        const remote = await linux.listRemoteFiles(toLinuxRel(targetPath));
        return remote.map(mapRemoteEntryToStat);
      }
      return vfs.readdir(targetPath);
    },
    [isSignedIn, linux, vfs],
  );

  const loadDir = useCallback(
    async (targetPath: string) => {
      setRefreshing(true);
      try {
        const list = await readAnyDir(targetPath);
        setEntries(list);
        setErrorMsg(null);
        setSelected((prev) => {
          if (prev) {
            const kept = list.find((e) => e.path === prev.path);
            if (kept) return kept;
          }
          // Auto-select first visible item in Split View so the live preview pane opens immediately
          const visibleFirst = sortList(
            list.filter((e) => showHidden || targetPath === '/home/.Trash' || !e.name.startsWith('.')),
          )[0];
          return visibleFirst ?? null;
        });
      } catch (err) {
        setEntries([]);
        setSelected(null);
        setErrorMsg(err instanceof Error ? err.message : `Cannot read ${targetPath}`);
      } finally {
        setRefreshing(false);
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
    [columnPaths, readAnyDir, sdk.system, showHidden, sortList, viewMode],
  );
  loadDirRef.current = loadDir;

  // Keep selectedPaths synced when auto-selecting initial item
  useEffect(() => {
    if (selected && selectedPaths.size === 0) {
      setSelectedPaths(new Set([selected.path]));
      setAnchorPath(selected.path);
    }
    setInlineRename(selected?.name || '');
    setOpenMenuOpen(false);
  }, [selected, selectedPaths.size]);

  const navigate = useCallback(
    (nextPath: string) => {
      setCwd(nextPath);
      setSelected(null);
      setSelectedPaths(new Set());
      setAnchorPath(null);
      setActiveTagFilter(null);
      setHistory((prev) => [...prev.slice(0, historyIdx + 1), nextPath]);
      setHistoryIdx((idx) => idx + 1);
      void sdk.window.setTitle(`Files — ${folderDisplayName(nextPath)}`).catch(() => {});
    },
    [historyIdx, sdk.window],
  );

  useEffect(() => {
    void loadDir(cwd);
  }, [cwd, loadDir]);

  // Register top menu bar actions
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
      case 'fm:upload':
        fileInputRef.current?.click();
        break;
      case 'fm:refresh':
        void loadDir(cwd);
        break;
      case 'fm:view-split':
        setViewMode('split');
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
      case 'fm:toggle-hidden':
        setShowHidden((v) => !v);
        break;
      case 'fm:go-home':
        navigate('/home');
        break;
      case 'fm:go-trash':
        navigate('/home/.Trash');
        break;
      case 'fm:go-to':
        setGoToInput(cwd);
        setGoToOpen(true);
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
            { id: 'fm:new-file', label: 'New File' },
            { id: 'fm:upload', label: 'Upload Files…', separator: true },
            { id: 'fm:refresh', label: 'Refresh' },
          ],
        },
        {
          id: 'view',
          label: 'View',
          items: [
            { id: 'fm:view-split', label: 'Preview View', checked: viewMode === 'split' },
            { id: 'fm:view-grid', label: 'Icon View', checked: viewMode === 'grid' },
            { id: 'fm:view-list', label: 'List View', checked: viewMode === 'list' },
            { id: 'fm:view-columns', label: 'Column View', checked: viewMode === 'columns' },
            {
              id: 'fm:toggle-hidden',
              label: showHidden ? 'Hide Dotfiles' : 'Show Hidden Files',
              separator: true,
            },
          ],
        },
        {
          id: 'go',
          label: 'Go',
          items: [
            { id: 'fm:go-home', label: 'Home' },
            { id: 'fm:go-trash', label: 'Trash' },
            { id: 'fm:go-to', label: 'Go to Folder…', shortcut: 'Shift+Cmd+G', separator: true },
          ],
        },
      ])
      .catch(() => {});
  }, [sdk, viewMode, showHidden]);

  useEffect(() => {
    const offMenu = sdk.menus.onAction((id) => menuActionRef.current(id));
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
      offMenu();
      offChange?.();
      offIntent();
    };
  }, [cwd, loadDir, navigate, sdk]);

  // Shared preview loader used by both inline Split Preview pane and Quick Look modal
  const TEXT_PREVIEW_EXT_RE =
    /\.(md|markdown|txt|json|ts|tsx|js|mjs|cjs|jsx|css|scss|less|html|htm|yaml|yml|csv|tsv|log|py|sh|bash|zsh|sql|toml|xml|rs|go|java|c|cpp|h|hpp|rb|php|swift|kt|dart|ini|cfg|conf|env|graphql|vue|svelte|rtf)$/i;

  const parseBinaryPreview = async (
    target: VfsStat,
    bytes: Uint8Array,
  ): Promise<PreviewContent> => {
    const ext = extOf(target.name);
    if (ext === 'zip' && bytes.byteLength <= 32 * 1024 * 1024) {
      try {
        const zip = await JSZip.loadAsync(bytes);
        const archiveEntries = Object.values(zip.files)
          .slice(0, 120)
          .map((entry) => ({
            name: entry.name,
            size:
              (entry as unknown as { _data?: { uncompressedSize?: number } })._data
                ?.uncompressedSize ?? 0,
            isDir: Boolean(entry.dir),
          }));
        return { kind: 'archive', archiveEntries };
      } catch {
        return { kind: 'binary' };
      }
    }
    if (/\.(docx|xlsx|pptx)$/i.test(target.name) && bytes.byteLength <= 20 * 1024 * 1024) {
      try {
        const zip = await JSZip.loadAsync(bytes);
        if (ext === 'docx') {
          const xml = (await zip.file('word/document.xml')?.async('string')) || '';
          const text = xml
            .replace(/<w:tab\/>/g, '\t')
            .replace(/<w:br[^>]*\/>/g, '\n')
            .replace(/<\/w:p>/g, '\n')
            .replace(/<\/w:tc>/g, ' | ')
            .replace(/<\/w:tr>/g, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          if (text) return { kind: 'text', text: text.slice(0, 40_000) };
        } else if (ext === 'pptx') {
          const slideFiles = Object.keys(zip.files)
            .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          const chunks: string[] = [];
          for (let i = 0; i < Math.min(slideFiles.length, 30); i++) {
            const xml = (await zip.file(slideFiles[i]!)?.async('string')) || '';
            const text = xml.replace(/<a:p[^>]*>/g, '\n').replace(/<[^>]+>/g, '').trim();
            if (text) chunks.push(`Slide ${i + 1}\n${text}`);
          }
          if (chunks.length > 0) return { kind: 'text', text: chunks.join('\n\n').slice(0, 40_000) };
        } else if (ext === 'xlsx') {
          const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) || '';
          const strings = Array.from(sharedXml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) =>
            (m[1] || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
          );
          const sheetXml = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) || '';
          const rows: string[][] = [];
          for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
            const rowCells: string[] = [];
            for (const cellMatch of rowMatch[1]!.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
              const attrs = cellMatch[1] || '';
              const body = cellMatch[2] || '';
              const val = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
              const inline = body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
              if (inline) rowCells.push(inline);
              else if (/t="s"/.test(attrs)) rowCells.push(strings[Number(val)] ?? val);
              else rowCells.push(val);
            }
            if (rowCells.some((c) => c.trim())) rows.push(rowCells);
            if (rows.length >= 80) break;
          }
          if (rows.length > 0) {
            return {
              kind: 'csv',
              csvRows: rows,
              text: rows.map((r) => r.join(', ')).join('\n'),
            };
          }
          if (strings.length > 0) {
            return { kind: 'text', text: strings.slice(0, 400).join('\n').slice(0, 40_000) };
          }
        }
      } catch {
        /* fall through */
      }
    }
    return { kind: 'binary' };
  };

  const loadPreviewForStat = useCallback(
    async (target: VfsStat): Promise<{ content: PreviewContent; objectUrl: string | null }> => {
      if (target.kind === 'directory') {
        return { content: { kind: 'binary' }, objectUrl: null };
      }
      let objectUrl: string | null = null;
      const ext = extOf(target.name);
      try {
        if (isOnlineCloudPath(target.path)) {
          const cloudFs = await loadCloudFs();
          const isMedia =
            target.mimeType.startsWith('image/') ||
            isImageName(target.name) ||
            target.mimeType === 'application/pdf' ||
            ext === 'pdf' ||
            target.mimeType.startsWith('audio/') ||
            /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(target.name) ||
            target.mimeType.startsWith('video/') ||
            /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(target.name);
          if (isMedia && typeof URL.createObjectURL === 'function') {
            const data = await cloudFs.readFile(target.path, {
              encoding: 'blob',
              storage: 'online',
            });
            const mime =
              target.mimeType && target.mimeType !== 'application/octet-stream'
                ? target.mimeType
                : ext === 'svg'
                  ? 'image/svg+xml'
                  : ext === 'png'
                    ? 'image/png'
                    : ext === 'jpg' || ext === 'jpeg'
                      ? 'image/jpeg'
                      : ext === 'webp'
                        ? 'image/webp'
                        : ext === 'gif'
                          ? 'image/gif'
                          : ext === 'avif'
                            ? 'image/avif'
                            : ext === 'pdf'
                              ? 'application/pdf'
                              : 'application/octet-stream';
            const blob =
              data instanceof Blob
                ? data
                : new Blob([data instanceof Uint8Array ? new Uint8Array(data) : data], { type: mime });
            objectUrl = URL.createObjectURL(blob);
            if (mime.startsWith('image/') || isImageName(target.name)) {
              return { content: { kind: 'image', imageUrl: objectUrl }, objectUrl };
            }
            if (mime === 'application/pdf' || ext === 'pdf') {
              return { content: { kind: 'pdf', mediaUrl: objectUrl }, objectUrl };
            }
            if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(target.name)) {
              return { content: { kind: 'audio', mediaUrl: objectUrl }, objectUrl };
            }
            return { content: { kind: 'video', mediaUrl: objectUrl }, objectUrl };
          }
          const isCloudTextLike =
            target.mimeType.startsWith('text/') ||
            target.mimeType.includes('json') ||
            target.mimeType.includes('javascript') ||
            target.mimeType.includes('typescript') ||
            target.mimeType.includes('xml') ||
            TEXT_PREVIEW_EXT_RE.test(target.name);
          if (isCloudTextLike && target.size <= 512 * 1024) {
            const rawData = await cloudFs.readFile(target.path, {
              encoding: 'utf-8',
              storage: 'online',
            });
            const raw = (typeof rawData === 'string' ? rawData : '').slice(0, 60_000);
            if (ext === 'csv' || ext === 'tsv') {
              return {
                content: { kind: 'csv', text: raw, csvRows: parseCsvPreview(raw) },
                objectUrl: null,
              };
            }
            if (ext === 'md' || ext === 'markdown') {
              const { html } = renderMarkdown(raw, { streaming: false });
              return { content: { kind: 'markdown', text: raw, htmlMarkup: html }, objectUrl: null };
            }
            if (ext === 'html' || ext === 'htm') {
              return { content: { kind: 'html', text: raw }, objectUrl: null };
            }
            if (ext === 'json') {
              let pretty = raw;
              try {
                pretty = JSON.stringify(JSON.parse(raw), null, 2);
              } catch {
                /* keep raw */
              }
              return { content: { kind: 'json', text: raw, formattedText: pretty }, objectUrl: null };
            }
            return { content: { kind: 'text', text: raw }, objectUrl: null };
          }
          if (/\.(docx|xlsx|pptx|zip)$/i.test(target.name) && target.size <= 20 * 1024 * 1024) {
            const data = await cloudFs.readFile(target.path, {
              encoding: 'blob',
              storage: 'online',
            });
            const bytes =
              data instanceof Blob
                ? new Uint8Array(await data.arrayBuffer())
                : data instanceof Uint8Array
                  ? data
                  : new TextEncoder().encode(String(data));
            return { content: await parseBinaryPreview(target, bytes), objectUrl: null };
          }
          return { content: { kind: 'binary' }, objectUrl: null };
        }

        if (isLinuxPath(target.path)) {
          if (!linux) return { content: { kind: 'binary' }, objectUrl: null };
          const meta = await linux.readRemoteFileWithMeta(toLinuxRel(target.path));
          if (meta.encoding === 'base64') {
            if (target.mimeType.startsWith('image/') || isImageName(target.name)) {
              return {
                content: {
                  kind: 'image',
                  imageUrl: `data:${target.mimeType || 'image/png'};base64,${meta.content}`,
                },
                objectUrl: null,
              };
            }
            if (ext === 'pdf' || target.mimeType === 'application/pdf') {
              return {
                content: { kind: 'pdf', mediaUrl: `data:application/pdf;base64,${meta.content}` },
                objectUrl: null,
              };
            }
            return { content: { kind: 'binary' }, objectUrl: null };
          }
          if (ext === 'html' || ext === 'htm') {
            return { content: { kind: 'html', text: meta.content.slice(0, 60_000) }, objectUrl: null };
          }
          if (ext === 'csv' || ext === 'tsv') {
            return {
              content: { kind: 'csv', text: meta.content, csvRows: parseCsvPreview(meta.content) },
              objectUrl: null,
            };
          }
          if (ext === 'md' || ext === 'markdown') {
            const { html } = renderMarkdown(meta.content.slice(0, 32768), { streaming: false });
            return {
              content: { kind: 'markdown', text: meta.content.slice(0, 32768), htmlMarkup: html },
              objectUrl: null,
            };
          }
          return { content: { kind: 'text', text: meta.content.slice(0, 32768) }, objectUrl: null };
        }

        // Local VFS media / binary preview
        if (
          (target.mimeType.startsWith('image/') ||
            isImageName(target.name) ||
            target.mimeType === 'application/pdf' ||
            ext === 'pdf' ||
            target.mimeType.startsWith('audio/') ||
            /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(target.name) ||
            target.mimeType.startsWith('video/') ||
            /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(target.name)) &&
          typeof URL.createObjectURL === 'function'
        ) {
          const bytes = await vfs.readFile(target.path);
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const mime =
            target.mimeType && target.mimeType !== 'application/octet-stream'
              ? target.mimeType
              : ext === 'svg'
                ? 'image/svg+xml'
                : ext === 'png'
                  ? 'image/png'
                  : ext === 'jpg' || ext === 'jpeg'
                    ? 'image/jpeg'
                    : ext === 'webp'
                      ? 'image/webp'
                      : ext === 'gif'
                        ? 'image/gif'
                        : ext === 'avif'
                          ? 'image/avif'
                          : ext === 'pdf'
                            ? 'application/pdf'
                            : 'application/octet-stream';
          objectUrl = URL.createObjectURL(new Blob([copy.buffer], { type: mime }));
          if (mime.startsWith('image/') || isImageName(target.name)) {
            return { content: { kind: 'image', imageUrl: objectUrl }, objectUrl };
          }
          if (mime === 'application/pdf' || ext === 'pdf') {
            return { content: { kind: 'pdf', mediaUrl: objectUrl }, objectUrl };
          }
          if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(target.name)) {
            return { content: { kind: 'audio', mediaUrl: objectUrl }, objectUrl };
          }
          return { content: { kind: 'video', mediaUrl: objectUrl }, objectUrl };
        }

        const isTextLike =
          target.mimeType.startsWith('text/') ||
          target.mimeType.includes('json') ||
          target.mimeType.includes('javascript') ||
          target.mimeType.includes('typescript') ||
          target.mimeType.includes('xml') ||
          TEXT_PREVIEW_EXT_RE.test(target.name);
        if (isTextLike && target.size <= 512 * 1024) {
          const raw = (await vfs.readText(target.path)).slice(0, 60_000);
          if (ext === 'csv' || ext === 'tsv') {
            return {
              content: { kind: 'csv', text: raw, csvRows: parseCsvPreview(raw) },
              objectUrl: null,
            };
          }
          if (ext === 'md' || ext === 'markdown') {
            const { html } = renderMarkdown(raw, { streaming: false });
            return { content: { kind: 'markdown', text: raw, htmlMarkup: html }, objectUrl: null };
          }
          if (ext === 'html' || ext === 'htm') {
            return { content: { kind: 'html', text: raw }, objectUrl: null };
          }
          if (ext === 'json') {
            let pretty = raw;
            try {
              pretty = JSON.stringify(JSON.parse(raw), null, 2);
            } catch {
              /* keep raw */
            }
            return { content: { kind: 'json', text: raw, formattedText: pretty }, objectUrl: null };
          }
          return { content: { kind: 'text', text: raw }, objectUrl: null };
        }
        // Office document & ZIP archive preview (.docx / .xlsx / .pptx / .zip)
        if (/\.(docx|xlsx|pptx|zip)$/i.test(target.name) && target.size <= 24 * 1024 * 1024) {
          const bytes = await vfs.readFile(target.path);
          return { content: await parseBinaryPreview(target, bytes), objectUrl: null };
        }
        return { content: { kind: 'binary' }, objectUrl: null };
      } catch (err) {
        if (isOnlineCloudPath(target.path)) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load online file preview.');
        }
        return { content: { kind: 'binary' }, objectUrl: null };
      }
    },
    [linux, vfs],
  );

  // Load inline preview whenever single selected file changes in Split View
  const singleSelected = selectedPaths.size <= 1 ? selected : null;
  useEffect(() => {
    if (viewMode !== 'split' || !singleSelected || singleSelected.kind === 'directory') {
      setInlinePreview({ kind: 'binary' });
      return;
    }
    let alive = true;
    let urlToRevoke: string | null = null;
    setInlinePreview({ kind: 'binary', loading: true });
    void loadPreviewForStat(singleSelected).then(({ content, objectUrl }) => {
      if (!alive) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        return;
      }
      urlToRevoke = objectUrl;
      setInlinePreview(content);
    });
    return () => {
      alive = false;
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [loadPreviewForStat, singleSelected, viewMode]);

  // Load Quick Look modal preview
  useEffect(() => {
    if (!quickLookTarget) {
      setQuickLookContent({ kind: 'binary' });
      return;
    }
    let alive = true;
    let urlToRevoke: string | null = null;
    setQuickLookContent({ kind: 'binary', loading: true });
    void loadPreviewForStat(quickLookTarget).then(({ content, objectUrl }) => {
      if (!alive) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        return;
      }
      urlToRevoke = objectUrl;
      setQuickLookContent(content);
    });
    return () => {
      alive = false;
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [loadPreviewForStat, quickLookTarget]);

  // Load image thumbnails for Icon Grid view
  useEffect(() => {
    if (viewMode !== 'grid' || isOnline || typeof URL.createObjectURL !== 'function') return;
    const imgItems = entries.filter((e) => e.kind === 'file' && isImageName(e.name) && e.size <= 4 * 1024 * 1024);
    if (imgItems.length === 0) return;
    let alive = true;
    const created: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      for (const item of imgItems.slice(0, 24)) {
        try {
          const bytes = await vfs.readFile(item.path);
          if (!alive) break;
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const u = URL.createObjectURL(new Blob([copy.buffer], { type: item.mimeType || 'image/png' }));
          created.push(u);
          next[item.path] = u;
        } catch {
          /* ignore */
        }
      }
      if (alive) setThumbUrls(next);
    })();
    return () => {
      alive = false;
      for (const u of created) URL.revokeObjectURL(u);
    };
  }, [entries, isOnline, vfs, viewMode]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (!showHidden && cwd !== '/home/.Trash' && e.name.startsWith('.')) return false;
      if (activeTagFilter && !(tagsMap[e.path] ?? []).includes(activeTagFilter)) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortList(list);
  }, [activeTagFilter, cwd, entries, query, showHidden, sortList, tagsMap]);

  const hasAnyTagsInFolder = useMemo(
    () => entries.some((e) => (tagsMap[e.path]?.length ?? 0) > 0),
    [entries, tagsMap],
  );

  const selectedItems = useMemo(
    () => filteredEntries.filter((e) => selectedPaths.has(e.path)),
    [filteredEntries, selectedPaths],
  );

  const breadcrumbs = useMemo(() => {
    if (isOnlineCloudPath(cwd)) {
      const sub = cwd === '/Online' ? [] : cwd.slice('/Online/'.length).split('/').filter(Boolean);
      return [
        { label: 'Files', path: '/Online' },
        { label: 'Online', path: '/Online' },
        ...sub.map((part, i) => ({
          label: part,
          path: `/Online/${sub.slice(0, i + 1).join('/')}`,
        })),
      ];
    }
    if (isLinuxPath(cwd)) {
      const rel = toLinuxRel(cwd);
      const parts = rel.split('/').filter(Boolean);
      return [
        { label: 'Files', path: 'linux:/' },
        { label: 'Linux', path: 'linux:/' },
        ...parts.map((part, i) => ({
          label: part,
          path: `linux:/${parts.slice(0, i + 1).join('/')}`,
        })),
      ];
    }
    if (cwd === '/home') {
      return [
        { label: 'Files', path: '/home' },
        { label: 'Home', path: '/home' },
      ];
    }
    if (cwd.startsWith('/home/')) {
      const sub = cwd.slice('/home/'.length).split('/').filter(Boolean);
      return [
        { label: 'Files', path: '/home' },
        { label: 'Home', path: '/home' },
        ...sub.map((part, i) => ({
          label: part,
          path: `/home/${sub.slice(0, i + 1).join('/')}`,
        })),
      ];
    }
    const parts = cwd.split('/').filter(Boolean);
    return [
      { label: 'Files', path: '/home' },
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
        if (next.has(item.path)) next.delete(item.path);
        else next.add(item.path);
        return next;
      });
      setSelected(item);
      setAnchorPath(item.path);
      return;
    }
    selectSingle(item);
  };

  const handleOpenEntry = async (item: VfsStat, preferredAppId?: string) => {
    if (item.kind === 'directory') {
      navigate(item.path);
      return;
    }
    if (isOnlineCloudPath(item.path)) {
      await handleOpenFullViewer(item);
      return;
    }
    if (isLinuxPath(item.path)) {
      if (sdk.system?.launchApp) {
        await sdk.system.launchApp(preferredAppId || 'com.toolbox.code', {
          filePath: toLinuxRel(item.path),
          source: 'linux',
        });
      }
      return;
    }
    if (item.name.endsWith('.tbapp') && sdk.system?.launchApp && !preferredAppId) {
      await sdk.system.launchApp('com.toolbox.apps', { packagePath: item.path });
      return;
    }
    // Match main's Files behavior: images, PDFs, Office docs, audio & video open directly in the full viewer unless a specific tool was chosen.
    if (
      !preferredAppId &&
      (/\.(png|jpe?g|webp|gif|svg|bmp|avif|pdf|docx?|xlsx?|pptx?|mp3|wav|ogg|m4a|flac|mp4|webm|mov)$/i.test(
        item.name,
      ) ||
        item.mimeType.startsWith('image/') ||
        item.mimeType === 'application/pdf' ||
        item.mimeType.startsWith('audio/') ||
        item.mimeType.startsWith('video/'))
    ) {
      await handleOpenFullViewer(item);
      return;
    }
    if (sdk.system?.openFile) {
      await sdk.system.openFile(item.path, preferredAppId);
    }
  };

  const handleAskAssistant = (item: VfsStat) => {
    const prompt = `Inspect and help me work with the file "${item.path}" (${kindLabelOf(item)}, ${formatBytes(item.size)}).`;
    void sdk.system?.launchApp?.('com.toolbox.assistant', { prompt });
  };

  const handleDuplicate = async (items: VfsStat[]) => {
    try {
      for (const item of items) {
        if (isOnlineCloudPath(item.path)) {
          if (item.kind !== 'file') continue;
          const cloudFs = await loadCloudFs();
          const data = await cloudFs.readFile(item.path, {
            encoding: 'blob',
            storage: 'online',
          });
          const dot = item.name.lastIndexOf('.');
          const base = dot > 0 ? item.name.slice(0, dot) : item.name;
          const ext = dot > 0 ? item.name.slice(dot) : '';
          const candidate = joinPath(
            dirname(item.path),
            `${base} copy-${Date.now().toString(36).slice(-4)}${ext}`,
          );
          const bytes =
            data instanceof Blob
              ? new Uint8Array(await data.arrayBuffer())
              : data instanceof Uint8Array
                ? data
                : new Uint8Array(data as ArrayBuffer);
          await cloudFs.writeFile(candidate, bytes, {
            mimeType: item.mimeType || 'application/octet-stream',
            storage: 'online',
          });
          continue;
        }
        if (isLinuxPath(item.path)) {
          if (!linux || item.kind !== 'file') continue;
          const meta = await linux.readRemoteFileWithMeta(toLinuxRel(item.path));
          const dot = item.name.lastIndexOf('.');
          const base = dot > 0 ? item.name.slice(0, dot) : item.name;
          const ext = dot > 0 ? item.name.slice(dot) : '';
          const parent = parentDirFor(item.path);
          const candidate = joinTargetPath(
            parent,
            `${base} copy-${Date.now().toString(36).slice(-4)}${ext}`,
          );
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
        }
      }
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed');
    }
  };

  const handlePaste = async () => {
    if (!clipboard.op || clipboard.paths.length === 0) return;
    try {
      for (const srcPath of clipboard.paths) {
        if (isLinuxPath(srcPath) || isLinuxPath(cwd)) continue;
        const name = basename(srcPath);
        let dest = joinPath(cwd, name);
        if (dest === srcPath && clipboard.op === 'cut') continue;
        let idx = 2;
        while (await vfs.exists(dest)) {
          const dot = name.lastIndexOf('.');
          const base = dot > 0 ? name.slice(0, dot) : name;
          const ext = dot > 0 ? name.slice(dot) : '';
          dest = joinPath(cwd, `${base} (${idx})${ext}`);
          idx++;
        }
        if (clipboard.op === 'cut') {
          await vfs.rename(srcPath, dest);
        } else if (sdk.system?.vfsRoot) {
          await sdk.system.vfsRoot.copy(srcPath, dest);
        }
      }
      if (clipboard.op === 'cut') setClipboard({ op: null, paths: [] });
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Paste failed');
    }
  };

  const handleCreate = async () => {
    const clean = newName.trim();
    if (!clean || !createDialog) return;
    const targetPath = joinTargetPath(cwd, clean);
    try {
      if (isOnlineCloudPath(targetPath)) {
        const cloudFs = await loadCloudFs();
        if (createDialog === 'folder') {
          await cloudFs.mkdir(targetPath, { storage: 'online' });
        } else {
          await cloudFs.writeFile(targetPath, '', {
            mimeType: 'text/plain; charset=utf-8',
            storage: 'online',
          });
        }
      } else if (isLinuxPath(targetPath)) {
        if (!linux) throw new Error('Linux workspace is unavailable.');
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

  const commitRename = async (target: VfsStat, nextNameRaw: string) => {
    const clean = nextNameRaw.trim();
    if (!clean || clean === target.name) return;
    try {
      const oldPath = target.path;
      let nextPath: string;
      if (isOnlineCloudPath(oldPath)) {
        const cloudFs = await loadCloudFs();
        nextPath = joinPath(dirname(oldPath), clean);
        await cloudFs.rename(oldPath, nextPath);
      } else if (isLinuxPath(oldPath)) {
        if (!linux) throw new Error('Linux workspace is unavailable.');
        nextPath = joinTargetPath(parentDirFor(oldPath), clean);
        await linux.renameRemoteFile(toLinuxRel(oldPath), toLinuxRel(nextPath));
      } else {
        nextPath = joinPath(dirname(oldPath), clean);
        await vfs.rename(oldPath, nextPath);
      }
      // Preserve color tags across rename
      setTagsMap((prev) => {
        if (!prev[oldPath]) return prev;
        const next = { ...prev, [nextPath]: prev[oldPath]! };
        delete next[oldPath];
        saveTagsMap(next);
        return next;
      });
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
        if (isOnlineCloudPath(target.path)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.delete(target.path);
        } else if (isLinuxPath(target.path)) {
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

  const handleDownloadItems = async (items: VfsStat[]) => {
    const filesOnly = items.filter((i) => i.kind === 'file');
    if (filesOnly.length === 0) return;
    try {
      if (filesOnly.length === 1) {
        const item = filesOnly[0]!;
        let blob: Blob;
        if (isOnlineCloudPath(item.path)) {
          const cloudFs = await loadCloudFs();
          const data = await cloudFs.readFile(item.path, {
            encoding: 'blob',
            storage: 'online',
          });
          blob =
            data instanceof Blob
              ? data
              : new Blob([data instanceof Uint8Array ? new Uint8Array(data) : data], {
                  type: item.mimeType || 'application/octet-stream',
                });
        } else if (isLinuxPath(item.path)) {
          if (!linux) throw new Error('Linux workspace unavailable.');
          blob = await linux.downloadRemoteFile(toLinuxRel(item.path));
        } else {
          const bytes = await vfs.readFile(item.path);
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          blob = new Blob([copy.buffer], { type: item.mimeType || 'application/octet-stream' });
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = item.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }

      const zip = new JSZip();
      for (const item of filesOnly) {
        if (isOnlineCloudPath(item.path)) {
          const cloudFs = await loadCloudFs();
          const data = await cloudFs.readFile(item.path, {
            encoding: 'blob',
            storage: 'online',
          });
          const buf =
            data instanceof Blob
              ? await data.arrayBuffer()
              : data instanceof Uint8Array
                ? data
                : data;
          zip.file(item.name, buf);
        } else if (isLinuxPath(item.path)) {
          if (!linux) continue;
          const b = await linux.downloadRemoteFile(toLinuxRel(item.path));
          zip.file(item.name, await b.arrayBuffer());
        } else {
          const bytes = await vfs.readFile(item.path);
          zip.file(item.name, bytes);
        }
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${folderDisplayName(cwd).toLowerCase()}-files.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      let lastPath: string | null = null;
      for (const file of Array.from(files)) {
        if (isLinuxPath(cwd) && file.size > 8 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 8 MB remote upload limit.`);
        }
        const buf = new Uint8Array(await file.arrayBuffer());
        const dest = joinTargetPath(cwd, file.name);
        lastPath = dest;
        if (isOnlineCloudPath(cwd)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.writeFile(dest, buf, {
            mimeType: file.type || 'application/octet-stream',
            storage: 'online',
          });
        } else if (isLinuxPath(cwd)) {
          if (!linux) throw new Error('Linux workspace unavailable.');
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            binary += String.fromCharCode(...buf.subarray(i, i + chunk));
          }
          await linux.uploadRemoteFile(toLinuxRel(dest), btoa(binary));
        } else {
          await vfs.writeFile(dest, buf, file.type || 'application/octet-stream');
        }
      }
      await loadDir(cwd);
      if (lastPath) {
        setSelectedPaths(new Set([lastPath]));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleMoveToFolder = async (sourcePath: string, targetFolder: string) => {
    if (isLinuxPath(sourcePath) || isLinuxPath(targetFolder)) return;
    if (sourcePath === targetFolder || dirname(sourcePath) === targetFolder) return;
    try {
      const dest = joinPath(targetFolder, basename(sourcePath));
      if (await vfs.exists(dest)) return;
      await vfs.rename(sourcePath, dest);
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Move failed');
    }
  };

  const handleSwitchStorage = (mode: 'offline' | 'online') => {
    if (mode === 'offline') {
      if (isOnline || isLinuxPath(cwd)) navigate('/home');
      return;
    }
    if (!isSignedIn) {
      setErrorMsg('Sign in to keep files in your account.');
      return;
    }
    setErrorMsg(null);
    navigate('/Online');
  };

  const readBlobForStat = useCallback(
    async (entry: VfsStat): Promise<Blob> => {
      if (isOnlineCloudPath(entry.path)) {
        const cloudFs = await loadCloudFs();
        const data = await cloudFs.readFile(entry.path, { encoding: 'blob', storage: 'online' });
        return data instanceof Blob
          ? data
          : new Blob([data instanceof Uint8Array ? new Uint8Array(data) : String(data)], {
              type: entry.mimeType || 'application/octet-stream',
            });
      }
      if (isLinuxPath(entry.path) && linux) {
        return linux.downloadRemoteFile(toLinuxRel(entry.path));
      }
      const bytes = await vfs.readFile(entry.path);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy.buffer], { type: entry.mimeType || 'application/octet-stream' });
    },
    [linux, vfs],
  );

  const handleOpenFullViewer = async (item: VfsStat) => {
    if (item.kind === 'directory') return;
    try {
      const siblingFiles = filteredEntries.filter((e) => e.kind === 'file');
      const list = (siblingFiles.length > 0 ? siblingFiles : [item]).map((entry) => ({
        name: entry.name,
        path: entry.path,
        storage: (isOnlineCloudPath(entry.path) ? 'online' : 'offline') as 'online' | 'offline',
        type: entry.mimeType || 'application/octet-stream',
        size: entry.size,
        load: () => readBlobForStat(entry),
      }));
      const index = Math.max(
        0,
        list.findIndex((entry) => entry.path === item.path),
      );
      await openFileViewer(list[index]!, { list, index });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open viewer');
    }
  };

  const handleCompressItems = async (items: VfsStat[]) => {
    const filesOnly = items.filter((i) => i.kind === 'file');
    if (filesOnly.length === 0) return;
    try {
      const zip = new JSZip();
      for (const item of filesOnly) {
        if (isOnlineCloudPath(item.path)) {
          const cloudFs = await loadCloudFs();
          const data = await cloudFs.readFile(item.path, { encoding: 'blob', storage: 'online' });
          zip.file(item.name, data instanceof Blob ? await data.arrayBuffer() : String(data));
        } else {
          const bytes = await vfs.readFile(item.path);
          zip.file(item.name, bytes);
        }
      }
      const outBytes = await zip.generateAsync({ type: 'uint8array' });
      const baseName =
        filesOnly.length === 1
          ? filesOnly[0]!.name.replace(/\.[^.]+$/, '')
          : `${folderDisplayName(cwd).toLowerCase()}-archive`;
      const destPath = joinTargetPath(cwd, `${baseName}.zip`);
      if (isOnlineCloudPath(cwd)) {
        const cloudFs = await loadCloudFs();
        await cloudFs.writeFile(destPath, outBytes, { mimeType: 'application/zip', storage: 'online' });
      } else {
        await vfs.writeFile(destPath, outBytes, 'application/zip');
      }
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Compression failed');
    }
  };

  const handleExtractArchive = async (item: VfsStat) => {
    if (item.kind !== 'file' || !/\.zip$/i.test(item.name)) return;
    try {
      const rawBytes = isOnlineCloudPath(item.path)
        ? new Uint8Array(
            await (
              (await (await loadCloudFs()).readFile(item.path, {
                encoding: 'blob',
                storage: 'online',
              })) as Blob
            ).arrayBuffer(),
          )
        : await vfs.readFile(item.path);
      const zip = await JSZip.loadAsync(rawBytes);
      const folderName = item.name.replace(/\.zip$/i, '') || 'Extracted';
      const targetRoot = joinTargetPath(cwd, folderName);
      if (!isOnlineCloudPath(cwd) && !isLinuxPath(cwd)) {
        await vfs.mkdir(targetRoot, { recursive: true }).catch(() => {});
      }
      for (const [entryPath, entry] of Object.entries(zip.files)) {
        const clean = entryPath.replace(/^\/+/, '').replace(/\.\./g, '');
        if (!clean || entry.dir) continue;
        const bytes = await entry.async('uint8array');
        const dest = joinTargetPath(targetRoot, clean);
        if (isOnlineCloudPath(cwd)) {
          const cloudFs = await loadCloudFs();
          await cloudFs.writeFile(dest, bytes, { storage: 'online' });
        } else {
          await vfs.writeFile(dest, bytes);
        }
      }
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Extraction failed');
    }
  };

  const handleTransferStorage = async (item: VfsStat, destination: 'online' | 'offline') => {
    if (item.kind !== 'file') return;
    try {
      if (destination === 'online') {
        if (!isSignedIn) {
          setErrorMsg('Sign in to save files to Online storage.');
          return;
        }
        const bytes = await vfs.readFile(item.path);
        const cloudFs = await loadCloudFs();
        await cloudFs.writeFile(`/Online/${item.name}`, bytes, {
          mimeType: item.mimeType || 'application/octet-stream',
          storage: 'online',
        });
      } else {
        const cloudFs = await loadCloudFs();
        const data = await cloudFs.readFile(item.path, { encoding: 'blob', storage: 'online' });
        const bytes =
          data instanceof Blob
            ? new Uint8Array(await data.arrayBuffer())
            : new TextEncoder().encode(String(data));
        await vfs.writeFile(`/home/Downloads/${item.name}`, bytes, item.mimeType || undefined);
      }
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  // Context Menus (preserving all Rebirth & Main actions)
  const openItemContext = (e: MouseEvent, item: VfsStat) => {
    e.preventDefault();
    e.stopPropagation();
    const isMulti = selectedPaths.has(item.path) && selectedPaths.size > 1;
    const targets = isMulti ? selectedItems : [item];
    if (!isMulti) selectSingle(item);

    const openWithApps =
      !isMulti && item.kind === 'file' ? sdk.system?.getAppsForFile?.(item.path) || [] : [];

    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: item.kind === 'directory' ? 'Open Folder' : 'Open',
        onSelect: () => void handleOpenEntry(item),
      },
    ];

    if (!isMulti && item.kind === 'file' && openWithApps.length > 0) {
      items.push({
        id: 'open-with',
        label: 'Open With',
        submenu: openWithApps.map((app) => ({
          id: `open-with:${app.id}`,
          label: app.name,
          onSelect: () => void handleOpenEntry(item, app.id),
        })),
      });
    }

    if (!isMulti) {
      items.push({
        id: 'quick-look',
        label: 'Quick Look',
        shortcut: 'Space',
        onSelect: () => setQuickLookTarget(item),
      });
      if (item.kind === 'file') {
        items.push({
          id: 'open-viewer',
          label: 'Open in Full Viewer',
          onSelect: () => void handleOpenFullViewer(item),
        });
        items.push({
          id: 'ask-assistant',
          label: 'Ask Assistant',
          onSelect: () => handleAskAssistant(item),
        });
      }
    }

    items.push(
      {
        id: 'cut',
        label: 'Cut',
        shortcut: 'Ctrl+X',
        dividerBefore: true,
        onSelect: () => setClipboard({ op: 'cut', paths: targets.map((t) => t.path) }),
      },
      {
        id: 'copy',
        label: 'Copy',
        shortcut: 'Ctrl+C',
        onSelect: () => setClipboard({ op: 'copy', paths: targets.map((t) => t.path) }),
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        onSelect: () => void handleDuplicate(targets),
      },
    );

    if (!isMulti) {
      items.push({
        id: 'rename',
        label: 'Rename',
        shortcut: 'F2',
        onSelect: () => {
          setRenameTarget(item);
          setRenameValue(item.name);
        },
      });
      items.push({
        id: 'tags',
        label: 'Tag Color',
        submenu: TAG_KEYS.map((color) => {
          const active = (tagsMap[item.path] ?? []).includes(color);
          return {
            id: `tag:${color}`,
            label: `${active ? '✓ ' : ''}${color[0]!.toUpperCase() + color.slice(1)}`,
            onSelect: () => toggleTag(item.path, color),
          };
        }),
      });
    }

    if (targets.some((t) => t.kind === 'file')) {
      items.push({
        id: 'download',
        label: targets.length > 1 ? 'Download ZIP' : 'Download',
        onSelect: () => void handleDownloadItems(targets),
      });
      if (!isLinuxPath(cwd)) {
        items.push({
          id: 'compress',
          label: 'Compress to ZIP',
          onSelect: () => void handleCompressItems(targets),
        });
      }
      if (!isMulti && item.kind === 'file' && /\.zip$/i.test(item.name) && !isLinuxPath(cwd)) {
        items.push({
          id: 'extract',
          label: 'Extract Archive',
          onSelect: () => void handleExtractArchive(item),
        });
      }
      if (!isMulti && item.kind === 'file' && !isLinuxPath(cwd)) {
        if (isOnline) {
          items.push({
            id: 'copy-offline',
            label: 'Save Copy to Offline',
            onSelect: () => void handleTransferStorage(item, 'offline'),
          });
        } else if (isSignedIn) {
          items.push({
            id: 'copy-online',
            label: 'Upload Copy to Online',
            onSelect: () => void handleTransferStorage(item, 'online'),
          });
        }
      }
    }

    if (!isMulti && item.kind === 'directory') {
      items.push({
        id: 'customize-icon',
        label: 'Customize Folder Icon…',
        onSelect: () => openCustomizeFolderDialog(item),
      });
    }

    if (!isMulti) {
      items.push({
        id: 'info',
        label: 'Get Info',
        onSelect: () => setInfoTarget(item),
      });
    }

    if (!isMulti && cwd === '/home/.Trash' && sdk.system?.vfsRoot) {
      items.push({
        id: 'restore',
        label: 'Put Back',
        dividerBefore: true,
        onSelect: async () => {
          await sdk.system?.vfsRoot?.restoreFromTrash(item.path);
          await loadDir(cwd);
        },
      });
    }

    items.push({
      id: 'delete',
      label: cwd === '/home/.Trash' || isOnline ? 'Delete Permanently' : 'Move to Trash',
      danger: true,
      dividerBefore: true,
      onSelect: () => setDeleteTargets(targets),
    });

    setCtxMenu({ open: true, x: e.clientX, y: e.clientY, items });
  };

  const openCanvasContext = (e: MouseEvent) => {
    e.preventDefault();
    const items: ContextMenuItem[] = [
      {
        id: 'new-folder',
        label: 'New Folder',
        onSelect: () => {
          setNewName('');
          setCreateDialog('folder');
        },
      },
      {
        id: 'new-file',
        label: 'New File',
        onSelect: () => {
          setNewName('');
          setCreateDialog('file');
        },
      },
      {
        id: 'upload',
        label: 'Upload Files…',
        onSelect: () => fileInputRef.current?.click(),
      },
      ...(clipboard.paths.length > 0
        ? [
            {
              id: 'paste',
              label: `Paste ${clipboard.paths.length} item${clipboard.paths.length === 1 ? '' : 's'}`,
              dividerBefore: true,
              onSelect: () => void handlePaste(),
            },
          ]
        : []),
      {
        id: 'view',
        label: 'View',
        dividerBefore: true,
        submenu: [
          { id: 'v-split', label: 'Preview View', onSelect: () => setViewMode('split') },
          { id: 'v-grid', label: 'Icon View', onSelect: () => setViewMode('grid') },
          { id: 'v-list', label: 'List View', onSelect: () => setViewMode('list') },
          { id: 'v-cols', label: 'Column View', onSelect: () => setViewMode('columns') },
        ],
      },
      {
        id: 'refresh',
        label: 'Refresh',
        onSelect: () => void loadDir(cwd),
      },
    ];
    setCtxMenu({ open: true, x: e.clientX, y: e.clientY, items });
  };

  // Keyboard shortcuts
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      setGoToInput(cwd);
      setGoToOpen(true);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelectedPaths(new Set(filteredEntries.map((i) => i.path)));
      if (filteredEntries[0]) setSelected(filteredEntries[0]);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && selectedItems.length > 0) {
      e.preventDefault();
      setClipboard({ op: 'copy', paths: selectedItems.map((i) => i.path) });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'x' && selectedItems.length > 0) {
      e.preventDefault();
      setClipboard({ op: 'cut', paths: selectedItems.map((i) => i.path) });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && selected) {
      e.preventDefault();
      setInfoTarget(selected);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && clipboard.paths.length > 0) {
      e.preventDefault();
      void handlePaste();
      return;
    }
    if (e.key === ' ' && selected) {
      e.preventDefault();
      setQuickLookTarget((cur) => (cur ? null : selected));
      return;
    }
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCwd(history[nextIdx]!);
      }
      return;
    }
    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      if (historyIdx < history.length - 1) {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setCwd(history[nextIdx]!);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      navigate('/home');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      const order: ViewMode[] = ['split', 'grid', 'list', 'columns'];
      const next = order[(order.indexOf(viewMode) + 1) % order.length]!;
      setViewMode(next);
      return;
    }
    if (e.altKey && e.key === 'Enter' && selected) {
      e.preventDefault();
      setInfoTarget(selected);
      return;
    }
    if (e.key === 'Enter' && selected) {
      e.preventDefault();
      void handleOpenEntry(selected);
      return;
    }
    if (e.key === 'F2' && selected) {
      e.preventDefault();
      setRenameTarget(selected);
      setRenameValue(selected.name);
      return;
    }
    if ((e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) && selectedItems.length > 0) {
      e.preventDefault();
      setDeleteTargets(selectedItems);
      return;
    }
    if (e.key === 'Backspace' && cwd !== '/home' && cwd !== '/' && cwd !== 'linux:/') {
      e.preventDefault();
      navigate(parentDirFor(cwd));
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (filteredEntries.length === 0) return;
      e.preventDefault();
      const curIdx = selected ? filteredEntries.findIndex((i) => i.path === selected.path) : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(filteredEntries.length - 1, curIdx + 1)
          : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
      const next = filteredEntries[nextIdx];
      if (next) selectSingle(next);
    }
  };

  // External Drag & Drop upload
  const onDragEnterRoot = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setExternalDragOver(true);
  };
  const onDragOverRoot = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };
  const onDragLeaveRoot = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setExternalDragOver(false);
  };
  const onDropRoot = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setExternalDragOver(false);
    void handleImportFiles(e.dataTransfer.files);
  };

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx < history.length - 1;
  const atRoot = cwd === '/home' || cwd === '/' || cwd === 'linux:/';

  const totalSelectedBytes = selectedItems.reduce(
    (sum, item) => sum + (item.kind === 'file' ? item.size : 0),
    0,
  );
  const totalFolderBytes = filteredEntries.reduce(
    (sum, item) => sum + (item.kind === 'file' ? item.size : 0),
    0,
  );
  const fileCount = filteredEntries.filter((i) => i.kind === 'file').length;
  const folderCount = filteredEntries.filter((i) => i.kind === 'directory').length;

  const statusCountText = useMemo(() => {
    if (selectedItems.length > 0) {
      const f = selectedItems.filter((i) => i.kind === 'file').length;
      const d = selectedItems.filter((i) => i.kind === 'directory').length;
      const parts = [
        d ? `${d} ${d === 1 ? 'folder' : 'folders'}` : '',
        f ? `${f} ${f === 1 ? 'file' : 'files'}` : '',
      ].filter(Boolean);
      return parts.join(', ');
    }
    const parts = [
      folderCount ? `${folderCount} ${folderCount === 1 ? 'folder' : 'folders'}` : '',
      fileCount ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'}` : '',
    ].filter(Boolean);
    return parts.join(', ') || 'Empty folder';
  }, [fileCount, folderCount, selectedItems]);

  const compatibleAppsForSingle = useMemo(() => {
    if (!singleSelected || singleSelected.kind !== 'file') return [];
    return sdk.system?.getAppsForFile?.(singleSelected.path) || [];
  }, [sdk.system, singleSelected]);

  const hasContentToggle =
    inlinePreview.kind === 'markdown' ||
    inlinePreview.kind === 'html' ||
    inlinePreview.kind === 'json' ||
    inlinePreview.kind === 'csv';

  const renderPreviewBody = (content: PreviewContent, item: VfsStat) => {
    if (content.loading) {
      return <div className="sv-detail-empty"><p>Loading preview…</p></div>;
    }
    if (content.kind === 'image' && content.imageUrl) {
      return (
        <div
          className="sv-media sv-media-checkerboard"
          onClick={() => void handleOpenFullViewer(item)}
          title="Click to open in full viewer with edit tools"
          style={{ cursor: 'zoom-in' }}
        >
          <img src={content.imageUrl} alt={item.name} />
        </div>
      );
    }
    if (content.kind === 'audio' && content.mediaUrl) {
      return (
        <div className="sv-media">
          <audio controls src={content.mediaUrl} />
        </div>
      );
    }
    if (content.kind === 'video' && content.mediaUrl) {
      return (
        <div className="sv-media">
          <video controls src={content.mediaUrl} />
        </div>
      );
    }
    if (content.kind === 'pdf' && content.mediaUrl) {
      return <iframe className="sv-frame" src={content.mediaUrl} title={`Preview ${item.name}`} />;
    }
    if (content.kind === 'html' && content.text != null) {
      if (contentView === 'formatted') {
        return (
          <iframe
            className="sv-frame"
            sandbox="allow-scripts"
            srcDoc={content.text}
            title={`HTML Preview ${item.name}`}
          />
        );
      }
      return <pre className="sv-code">{content.text}</pre>;
    }
    if (content.kind === 'markdown' && content.text != null) {
      if (contentView === 'formatted' && content.htmlMarkup) {
        return <div className="sv-md" dangerouslySetInnerHTML={{ __html: content.htmlMarkup }} />;
      }
      return <pre className="sv-code">{content.text}</pre>;
    }
    if (content.kind === 'csv' && content.csvRows) {
      if (contentView === 'formatted') {
        return (
          <div className="sv-table-wrap">
            <table className="sv-table" aria-label="CSV preview table">
              {content.csvRows.length > 0 ? (
                <thead>
                  <tr>
                    {content.csvRows[0]!.map((cell, i) => (
                      <th key={`h-${i}`}>{cell}</th>
                    ))}
                  </tr>
                </thead>
              ) : null}
              <tbody>
                {content.csvRows.slice(1).map((row, ri) => (
                  <tr key={`r-${ri}`}>
                    {row.map((cell, ci) => (
                      <td key={`c-${ri}-${ci}`}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      return <pre className="sv-code">{content.text || ''}</pre>;
    }
    if (content.kind === 'json' && content.text != null) {
      return (
        <pre className="sv-code">
          {contentView === 'formatted' ? content.formattedText || content.text : content.text}
        </pre>
      );
    }
    if (content.kind === 'archive' && content.archiveEntries) {
      return (
        <div className="sv-archive-preview">
          <div className="sv-archive-head">
            <span>{content.archiveEntries.length} items inside archive</span>
            {!isLinuxPath(cwd) ? (
              <button
                type="button"
                className="sv-top-btn is-primary"
                onClick={() => void handleExtractArchive(item)}
              >
                Extract Archive
              </button>
            ) : null}
          </div>
          <div className="sv-table-wrap">
            <table className="sv-table" aria-label="Archive contents">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {content.archiveEntries.map((entry, idx) => (
                  <tr key={`${entry.name}-${idx}`}>
                    <td>{entry.name}</td>
                    <td>{entry.isDir ? 'Folder' : formatBytes(entry.size)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }
    if (content.kind === 'text' && content.text != null) {
      return <pre className="sv-code">{content.text || '(empty file)'}</pre>;
    }
    return (
      <div className="sv-detail-empty">
        <div className="sv-empty-icon is-large">
          <FileTypeIcon name={item.name} kind={item.mimeType || 'file'} size={42} />
        </div>
        <h3>{item.name}</h3>
        <p>
          {kindLabelOf(item)} · {formatBytes(item.size)} · Modified {formatWhen(item.updatedAt, true)}
        </p>
          <div className="sv-empty-actions">
            <button
              type="button"
              className="sv-top-btn is-primary"
              onClick={() => void handleOpenEntry(item)}
            >
              Open file
            </button>
            <button
              type="button"
              className="sv-top-btn"
              onClick={() => void handleDownloadItems([item])}
            >
              Download
            </button>
          </div>
      </div>
    );
  };

  const renderDetailPane = () => {
    if (selectedItems.length > 1) {
      return (
        <div className="sv-detail-empty">
          <div className="sv-stack" aria-hidden="true">
            {selectedItems.slice(0, 3).map((item) => (
              <span key={item.path} className="sv-stack-chip">
                <FileTypeIcon
                  name={item.name}
                  kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                  size={28}
                />
              </span>
            ))}
          </div>
          <h3>{selectedItems.length} items selected</h3>
          <p>{formatBytes(totalSelectedBytes)} in total</p>
          <div className="sv-empty-actions">
            <button
              type="button"
              className="sv-top-btn is-primary"
              onClick={() => void handleDownloadItems(selectedItems)}
            >
              <Icon name="download" size={13} />
              <span>Download ZIP</span>
            </button>
            <button
              type="button"
              className="sv-top-btn"
              onClick={() => {
                setSelected(null);
                setSelectedPaths(new Set());
              }}
            >
              Clear selection
            </button>
          </div>
        </div>
      );
    }

    if (!singleSelected) {
      return (
        <div className="sv-detail-empty">
          <div className="sv-empty-icon">
            <Icon name="eye" size={22} />
          </div>
          <h3>No selection</h3>
        </div>
      );
    }

    if (singleSelected.kind === 'directory') {
      return (
        <div className="sv-detail-empty">
          <div className="sv-empty-icon is-large">
            <FileTypeIcon name={singleSelected.name} path={singleSelected.path} kind="folder" size={42} />
          </div>
          <h3>{singleSelected.name}</h3>
          <p>
            Folder
            {singleSelected.updatedAt ? ` · Modified ${formatWhen(singleSelected.updatedAt, true)}` : ''}
          </p>
          <div className="sv-empty-actions">
            <button
              type="button"
              className="sv-top-btn is-primary"
              onClick={() => navigate(singleSelected.path)}
            >
              <Icon name="folder" size={13} />
              <span>Open folder</span>
            </button>
            <button
              type="button"
              className="sv-top-btn"
              onClick={() => openCustomizeFolderDialog(singleSelected)}
            >
              Customize icon
            </button>
            <button
              type="button"
              className="sv-top-btn"
              onClick={() => setInfoTarget(singleSelected)}
            >
              Get info
            </button>
          </div>
        </div>
      );
    }

    const itemTags = tagsMap[singleSelected.path] ?? [];
    return (
      <div className="sv-detail">
        <div className="sv-detail-head">
          <div className="sv-detail-icon">
            <FileTypeIcon
              name={singleSelected.name}
              kind={singleSelected.mimeType || 'file'}
              size={34}
            />
          </div>
          <div className="sv-detail-title">
            <input
              type="text"
              className="sv-rename"
              aria-label="File name"
              title="Click to rename"
              value={inlineRename}
              spellCheck={false}
              onChange={(e) => setInlineRename(e.target.value)}
              onBlur={() => void commitRename(singleSelected, inlineRename)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setInlineRename(singleSelected.name);
                  e.currentTarget.blur();
                }
              }}
            />
            <div className="sv-detail-meta">
              <span>{kindLabelOf(singleSelected)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(singleSelected.size)}</span>
              {singleSelected.updatedAt ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Modified {formatWhen(singleSelected.updatedAt, true)}</span>
                </>
              ) : null}
              {itemTags.length > 0 ? (
                <span className="sv-tags-dots" aria-label={`Tags: ${itemTags.join(', ')}`}>
                  {itemTags.map((t) => (
                    <span key={t} className="sv-tag-dot" style={{ background: TAG_COLORS[t] }} />
                  ))}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="sv-detail-bar">
          {hasContentToggle ? (
            <div
              className={`sv-seg sv-seg-slider ${contentView === 'raw' ? 'is-raw' : ''}`}
              role="group"
              aria-label={inlinePreview.kind === 'html' ? 'HTML preview mode' : 'Content view'}
            >
              <span className="sv-seg-thumb" aria-hidden="true" />
              <button
                type="button"
                aria-pressed={contentView === 'formatted'}
                className={`sv-seg-btn ${contentView === 'formatted' ? 'is-active' : ''}`}
                onClick={() => setContentView('formatted')}
              >
                <Icon name={inlinePreview.kind === 'html' ? 'globe' : 'eye'} size={13} />
                <span>
                  {inlinePreview.kind === 'html'
                    ? 'Webpage'
                    : inlinePreview.kind === 'csv'
                      ? 'Table'
                      : 'Preview'}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={contentView === 'raw'}
                className={`sv-seg-btn ${contentView === 'raw' ? 'is-active' : ''}`}
                onClick={() => setContentView('raw')}
              >
                <Icon name="code" size={13} />
                <span>{inlinePreview.kind === 'html' ? 'Code' : 'Source'}</span>
              </button>
            </div>
          ) : (
            <span />
          )}

          <div className="sv-detail-actions">
            <button
              type="button"
              className="sv-icon-btn"
              title="Quick Look (Space)"
              aria-label="Quick Look preview"
              onClick={() => setQuickLookTarget(singleSelected)}
            >
              <Icon name="eye" size={15} />
            </button>
            <button
              type="button"
              className="sv-icon-btn"
              title="Ask Assistant about this file"
              aria-label="Ask Assistant about this file"
              onClick={() => handleAskAssistant(singleSelected)}
            >
              <Icon name="assistant" size={15} />
            </button>

            <div className="sv-open-split" ref={openMenuRef}>
              <button
                type="button"
                className="sv-open-primary"
                title="Open file (Enter)"
                onClick={() => void handleOpenEntry(singleSelected)}
              >
                {renderSvgGlyph(GLYPHS.expand, 13)}
                <span>Open</span>
              </button>
              <button
                type="button"
                className="sv-open-caret"
                aria-haspopup="menu"
                aria-expanded={openMenuOpen}
                aria-label="Open with another app"
                title="Open with…"
                onClick={() => setOpenMenuOpen((v) => !v)}
              >
                <Icon name="chevronDown" size={13} />
              </button>

              {openMenuOpen ? (
                <div className="sv-open-menu" role="menu">
                  <div className="sv-open-menu-title">Open with</div>
                  {compatibleAppsForSingle.map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      role="menuitem"
                      className="sv-open-menu-item"
                      onClick={() => {
                        setOpenMenuOpen(false);
                        void handleOpenEntry(singleSelected, app.id);
                      }}
                    >
                      <AppIconView appId={app.id} icon={app.icon} size={17} />
                      <span>{app.name}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    className="sv-open-menu-item"
                    onClick={() => {
                      setOpenMenuOpen(false);
                      void handleDownloadItems([singleSelected]);
                    }}
                  >
                    <Icon name="download" size={15} />
                    <span>Download copy</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="sv-preview">{renderPreviewBody(inlinePreview, singleSelected)}</div>
      </div>
    );
  };

  return (
    <div
      className="sv-root"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragEnter={onDragEnterRoot}
      onDragOver={onDragOverRoot}
      onDragLeave={onDragLeaveRoot}
      onDrop={onDropRoot}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {externalDragOver ? (
        <div className="sv-drop-overlay" aria-live="polite">
          <Icon name="upload" size={28} />
          <strong>Drop files to upload into {folderDisplayName(cwd)}</strong>
        </div>
      ) : null}

      <div className="sv">
        {/* Page Header — Blended straight from main branch */}
        <header className="sv-top">
          <div className="sv-top-text">
            <h1 className="sv-title">Files</h1>
            <p className="sv-lede">
              {isOnline
                ? 'Synced to your account'
                : usage
                  ? `${formatBytes(usage.totalBytes)} stored in this browser`
                  : `${formatBytes(totalFolderBytes)} stored in this browser`}
            </p>
          </div>
          <div className="sv-top-actions">
            <button
              type="button"
              className="sv-top-btn"
              aria-label="New folder"
              onClick={() => {
                setNewName('');
                setCreateDialog('folder');
              }}
            >
              {renderSvgGlyph(GLYPHS.folderPlus, 15)}
              <span>New folder</span>
            </button>
            <button
              type="button"
              className="sv-top-btn"
              aria-label="New file"
              onClick={() => {
                setNewName('');
                setCreateDialog('file');
              }}
            >
              {renderSvgGlyph(GLYPHS.filePlus, 15)}
              <span>New file</span>
            </button>
            <button
              type="button"
              className="sv-top-btn is-primary"
              aria-label="Upload"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="upload" size={14} />
              <span>Upload</span>
            </button>
          </div>
        </header>

        {/* Main Explorer Frame */}
        <section className="sv-window" aria-label="Files explorer">
          {/* Toolbar */}
          <div className="sv-head">
            <div className="sv-nav">
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Back"
                title="Back"
                disabled={!canGoBack}
                onClick={() => {
                  if (!canGoBack) return;
                  const nextIdx = historyIdx - 1;
                  setHistoryIdx(nextIdx);
                  setCwd(history[nextIdx]!);
                }}
              >
                <Icon name="arrowLeft" size={15} />
              </button>
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Forward"
                title="Forward"
                disabled={!canGoForward}
                onClick={() => {
                  if (!canGoForward) return;
                  const nextIdx = historyIdx + 1;
                  setHistoryIdx(nextIdx);
                  setCwd(history[nextIdx]!);
                }}
              >
                <Icon name="arrowRight" size={15} />
              </button>
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Go to enclosing folder"
                title="Enclosing folder (Backspace)"
                disabled={atRoot}
                onClick={() => navigate(parentDirFor(cwd))}
              >
                <Icon name="arrowUp" size={15} />
              </button>
              <button
                type="button"
                className="sv-icon-btn"
                aria-label="Refresh files"
                title="Refresh files"
                disabled={refreshing}
                onClick={() => void loadDir(cwd)}
              >
                <Icon name="refresh" size={14} />
              </button>

              {/* Offline / Online Switcher */}
              <div className="sv-seg" role="group" aria-label="Storage location">
                <button
                  type="button"
                  className={`sv-seg-btn ${!isOnline ? 'is-active' : ''}`}
                  aria-pressed={!isOnline}
                  onClick={() => handleSwitchStorage('offline')}
                >
                  Offline
                </button>
                <button
                  type="button"
                  className={`sv-seg-btn ${isOnline ? 'is-active' : ''}`}
                  aria-pressed={isOnline}
                  title={isSignedIn ? 'Files synced to your account' : 'Sign in to use online storage'}
                  onClick={() => handleSwitchStorage('online')}
                >
                  {!isSignedIn ? (
                    <span className="sv-lock">{renderSvgGlyph(GLYPHS.lock, 12)}</span>
                  ) : null}
                  <span>Online</span>
                </button>
              </div>

              {/* Chevron Breadcrumbs */}
              <nav className="sv-breadcrumbs" aria-label="Folder path">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <span key={`${crumb.path}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center' }}>
                      {idx > 0 ? (
                        <span className="sv-crumb-sep" aria-hidden="true">
                          <Icon name="chevronRight" size={12} />
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className={`sv-crumb-btn ${isLast ? 'is-current' : ''}`}
                        aria-current={isLast ? 'page' : undefined}
                        title={isLast ? 'Go to Folder… (Shift+Cmd+G)' : crumb.path}
                        onClick={() => {
                          if (isLast) {
                            setGoToInput(cwd);
                            setGoToOpen(true);
                          } else {
                            navigate(crumb.path);
                          }
                        }}
                      >
                        {crumb.label}
                      </button>
                    </span>
                  );
                })}
              </nav>
            </div>

            <div className="sv-head-right">
              <div className="sv-search-wrap">
                <span className="sv-search-icon" aria-hidden="true">
                  <Icon name="search" size={13} />
                </span>
                <input
                  type="search"
                  className="sv-search-input"
                  aria-label="Filter files"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query ? (
                  <button
                    type="button"
                    className="sv-search-clear"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                  >
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
              </div>

              <SelectMenu
                ariaLabel="Sort files"
                variant="icon"
                align="right"
                className="sv-sort-menu"
                icon={renderSvgGlyph(GLYPHS.sort, 14)}
                value={sortOption}
                options={[
                  { value: 'name:asc', label: 'Name, A to Z' },
                  { value: 'name:desc', label: 'Name, Z to A' },
                  { value: 'modified:desc', label: 'Newest first' },
                  { value: 'modified:asc', label: 'Oldest first' },
                  { value: 'size:desc', label: 'Largest first' },
                  { value: 'size:asc', label: 'Smallest first' },
                  { value: 'kind:asc', label: 'Kind' },
                ]}
                onChange={(val) => setSortOption(val as SortOption)}
              />

              {/* 3-Mode View Switcher: Preview Split | Icon Grid | List */}
              <div className="sv-seg" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={`sv-seg-btn is-icon-only ${viewMode === 'split' ? 'is-active' : ''}`}
                  aria-pressed={viewMode === 'split'}
                  aria-label="Preview view"
                  title="Preview view"
                  onClick={() => setViewMode('split')}
                >
                  {renderSvgGlyph(GLYPHS.split, 15)}
                </button>
                <button
                  type="button"
                  className={`sv-seg-btn is-icon-only ${viewMode === 'grid' ? 'is-active' : ''}`}
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Icon view"
                  title="Icon view"
                  onClick={() => setViewMode('grid')}
                >
                  {renderSvgGlyph(GLYPHS.grid, 15)}
                </button>
                <button
                  type="button"
                  className={`sv-seg-btn is-icon-only ${viewMode === 'list' ? 'is-active' : ''}`}
                  aria-pressed={viewMode === 'list'}
                  aria-label="List view"
                  title="List view"
                  onClick={() => setViewMode('list')}
                >
                  {renderSvgGlyph(GLYPHS.list, 15)}
                </button>
              </div>
            </div>
          </div>

          {/* Selection & Tags Subbar */}
          <div className="sv-subbar">
            <div className="sv-selection">
              <span className="sv-sel-label" aria-live="polite">
                {selectedItems.length > 0
                  ? `${selectedItems.length} of ${filteredEntries.length} selected`
                  : `${filteredEntries.length} ${filteredEntries.length === 1 ? 'item' : 'items'}`}
              </span>
              <div className="sv-sel-actions" role="toolbar" aria-label="Selection actions">
                <button
                  type="button"
                  className="sv-icon-btn"
                  title="Cut"
                  aria-label="Cut"
                  disabled={selectedItems.length === 0}
                  onClick={() => setClipboard({ op: 'cut', paths: selectedItems.map((i) => i.path) })}
                >
                  {renderSvgGlyph(GLYPHS.scissors, 15)}
                </button>
                <button
                  type="button"
                  className="sv-icon-btn"
                  title="Copy"
                  aria-label="Copy"
                  disabled={selectedItems.length === 0}
                  onClick={() => setClipboard({ op: 'copy', paths: selectedItems.map((i) => i.path) })}
                >
                  <Icon name="copy" size={14} />
                </button>
                {clipboard.paths.length > 0 ? (
                  <button
                    type="button"
                    className="sv-icon-btn"
                    title={`Paste ${clipboard.paths.length} item${clipboard.paths.length === 1 ? '' : 's'}`}
                    aria-label="Paste"
                    onClick={() => void handlePaste()}
                  >
                    <Icon name="clipboard" size={14} />
                    <span className="sv-badge">{clipboard.paths.length}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="sv-icon-btn"
                  title="Download"
                  aria-label="Download"
                  disabled={!selectedItems.some((i) => i.kind === 'file')}
                  onClick={() => void handleDownloadItems(selectedItems)}
                >
                  <Icon name="download" size={14} />
                </button>
                <button
                  type="button"
                  className="sv-icon-btn is-danger"
                  title="Delete"
                  aria-label="Delete"
                  disabled={selectedItems.length === 0}
                  onClick={() => setDeleteTargets(selectedItems)}
                >
                  <Icon name="trash" size={14} />
                </button>
                <span className="sv-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="sv-icon-btn"
                  title="Select all"
                  aria-label="Select all"
                  disabled={filteredEntries.length === 0}
                  onClick={() => {
                    setSelectedPaths(new Set(filteredEntries.map((i) => i.path)));
                    if (filteredEntries[0]) setSelected(filteredEntries[0]);
                  }}
                >
                  {renderSvgGlyph(GLYPHS.checkAll, 15)}
                </button>
                <button
                  type="button"
                  className="sv-icon-btn"
                  title="Get info"
                  aria-label="Get info"
                  disabled={!selected}
                  onClick={() => selected && setInfoTarget(selected)}
                >
                  <Icon name="info" size={14} />
                </button>
              </div>
            </div>

            {hasAnyTagsInFolder || activeTagFilter ? (
              <div className="sv-tags-bar" role="group" aria-label="Filter by tag">
                <button
                  type="button"
                  className={`sv-tag-pill ${!activeTagFilter ? 'is-active' : ''}`}
                  onClick={() => setActiveTagFilter(null)}
                >
                  All
                </button>
                {TAG_KEYS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`sv-tag-chip ${activeTagFilter === color ? 'is-active' : ''}`}
                    aria-label={`Filter by ${color} tag`}
                    title={`Filter by ${color}`}
                    onClick={() => setActiveTagFilter((cur) => (cur === color ? null : color))}
                  >
                    <span className="sv-tag-chip-dot" style={{ background: TAG_COLORS[color] }} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {errorMsg ? (
            <div className="sv-error-banner" role="alert">
              <span>{errorMsg}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {!isSignedIn && /sign in/i.test(errorMsg) ? (
                  <button
                    type="button"
                    className="sv-link-btn"
                    onClick={() => {
                      setErrorMsg(null);
                      void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
                    }}
                  >
                    Sign in
                  </button>
                ) : null}
                <button type="button" className="sv-link-btn" onClick={() => setErrorMsg(null)}>
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}

          {/* Explorer Body */}
          <div
            className="sv-body"
            aria-label="Directory contents"
            onContextMenu={openCanvasContext}
          >
            {filteredEntries.length === 0 && viewMode !== 'columns' ? (
              <div className="sv-body-empty">
                <div className="sv-empty-icon">
                  <Icon name={query ? 'search' : 'folder'} size={24} />
                </div>
                <h3>{query ? 'No matching files' : 'This folder is empty'}</h3>
                {query ? (
                  <p>{`No items matched “${query}” in ${folderDisplayName(cwd)}.`}</p>
                ) : null}
                <div className="sv-empty-actions">
                  {query ? (
                    <Button size="sm" onClick={() => setQuery('')}>
                      Clear search
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="primary" onClick={() => fileInputRef.current?.click()}>
                        <Icon name="upload" size={13} /> Upload files
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          setNewName('');
                          setCreateDialog('folder');
                        }}
                      >
                        New folder
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ) : viewMode === 'columns' ? (
              <div className="tb-miller-columns" aria-label="Miller columns">
                {columnPaths.map((colPath) => {
                  const colList = sortList(columnEntries[colPath] || []);
                  return (
                    <div
                      key={colPath}
                      className="tb-miller-col"
                      aria-label={`Column ${colPath}`}
                    >
                      <div className="tb-miller-col-head">{folderDisplayName(colPath)}</div>
                      {colList.map((item) => {
                        const isActive =
                          cwd === item.path ||
                          cwd.startsWith(`${item.path}/`) ||
                          selected?.path === item.path;
                        return (
                          <button
                            key={item.path}
                            type="button"
                            className={`tb-miller-item ${isActive ? 'is-active' : ''}`}
                            onClick={(e) => {
                              handleSelectItem(item, e, colList);
                              if (item.kind === 'directory') navigate(item.path);
                            }}
                            onDoubleClick={() => void handleOpenEntry(item)}
                            onContextMenu={(e) => openItemContext(e, item)}
                          >
                            <FileTypeIcon
                              name={item.name}
                              path={item.path}
                              kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                              folderState={cwd.startsWith(item.path) ? 'open' : 'closed'}
                              size={18}
                            />
                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.name}
                            </span>
                            {item.kind === 'directory' ? <Icon name="chevronRight" size={12} /> : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ) : viewMode === 'grid' ? (
              <div className="sv-grid-scroll">
                <div className="sv-grid-view" role="listbox" aria-multiselectable="true">
                  {filteredEntries.map((item) => {
                    const isSel = selectedPaths.has(item.path);
                    const isCut = clipboard.op === 'cut' && clipboard.paths.includes(item.path);
                    const tint = getFileTypeColor(item.name, item.kind === 'directory' ? 'folder' : item.mimeType);
                    const thumb = thumbUrls[item.path];
                    const itemTags = tagsMap[item.path] ?? [];

                    return (
                      <button
                        key={item.path}
                        type="button"
                        role="option"
                        aria-selected={isSel}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/toolbox-path', item.path)}
                        onDragOver={(e) => {
                          if (item.kind === 'directory') {
                            e.preventDefault();
                            setDropHoverPath(item.path);
                          }
                        }}
                        onDragLeave={() => setDropHoverPath(null)}
                        onDrop={(e) => {
                          const src = e.dataTransfer.getData('text/toolbox-path');
                          setDropHoverPath(null);
                          if (src && item.kind === 'directory') {
                            e.preventDefault();
                            void handleMoveToFolder(src, item.path);
                          }
                        }}
                        className={`sv-grid-card ${isSel ? 'is-selected' : ''} ${isCut ? 'is-cut' : ''}`}
                        style={{ ['--tint' as string]: tint }}
                        onClick={(e) => handleSelectItem(item, e)}
                        onDoubleClick={() => void handleOpenEntry(item)}
                        onContextMenu={(e) => openItemContext(e, item)}
                      >
                        <div className="sv-grid-thumb">
                          {thumb ? (
                            <img className="sv-thumb-img" src={thumb} alt="" />
                          ) : (
                            <span className="sv-grid-glyph">
                              <FileTypeIcon
                                name={item.name}
                                path={item.path}
                                kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                                folderState={
                                  dropHoverPath === item.path
                                    ? 'drop-target'
                                    : isSel
                                      ? 'selected'
                                      : 'closed'
                                }
                                size={56}
                              />
                            </span>
                          )}
                        </div>
                        <div className="sv-grid-name">{item.name}</div>
                        <div className="sv-grid-meta">
                          {kindLabelOf(item)}
                          {item.kind === 'file' ? ` · ${formatBytes(item.size)}` : ''}
                        </div>
                        {itemTags.length > 0 ? (
                          <span className="sv-tags-dots" style={{ paddingLeft: 3 }}>
                            {itemTags.map((t) => (
                              <span key={t} className="sv-tag-dot" style={{ background: TAG_COLORS[t] }} />
                            ))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : viewMode === 'list' ? (
              <div className="sv-list-scroll">
                <table className="sv-list-table">
                  <thead>
                    <tr>
                      <th
                        onClick={() =>
                          setSortOption((s) => (s === 'name:asc' ? 'name:desc' : 'name:asc'))
                        }
                      >
                        Name
                      </th>
                      <th
                        onClick={() =>
                          setSortOption((s) =>
                            s === 'modified:desc' ? 'modified:asc' : 'modified:desc',
                          )
                        }
                      >
                        Modified
                      </th>
                      <th
                        onClick={() =>
                          setSortOption((s) => (s === 'size:desc' ? 'size:asc' : 'size:desc'))
                        }
                      >
                        Size
                      </th>
                      <th onClick={() => setSortOption('kind:asc')}>Kind</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.map((item) => {
                      const isSel = selectedPaths.has(item.path);
                      const isCut = clipboard.op === 'cut' && clipboard.paths.includes(item.path);
                      const itemTags = tagsMap[item.path] ?? [];
                      return (
                        <tr
                          key={item.path}
                          className={`${isSel ? 'is-selected' : ''} ${isCut ? 'is-cut' : ''}`.trim()}
                          onClick={(e) => handleSelectItem(item, e)}
                          onDoubleClick={() => void handleOpenEntry(item)}
                          onContextMenu={(e) => openItemContext(e, item)}
                        >
                          <td>
                            <div className="sv-list-name-cell">
                              <FileTypeIcon
                                name={item.name}
                                path={item.path}
                                kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                                folderState={isSel ? 'selected' : 'closed'}
                                size={24}
                              />
                              <span>{item.name}</span>
                              {itemTags.length > 0 ? (
                                <span className="sv-tags-dots">
                                  {itemTags.map((t) => (
                                    <span key={t} className="sv-tag-dot" style={{ background: TAG_COLORS[t] }} />
                                  ))}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>{formatWhen(item.updatedAt, true)}</td>
                          <td>{item.kind === 'directory' ? '—' : formatBytes(item.size)}</td>
                          <td>{kindLabelOf(item)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Split Preview View (Main Branch Default) */
              <div className="sv-split-view">
                <div className="sv-split-master">
                  <table className="sv-master-table">
                    <tbody>
                      {filteredEntries.map((item) => {
                        const isSel = selectedPaths.has(item.path);
                        const isCut = clipboard.op === 'cut' && clipboard.paths.includes(item.path);
                        const isDrop = dropHoverPath === item.path;
                        const itemTags = tagsMap[item.path] ?? [];
                        return (
                          <tr
                            key={item.path}
                            draggable
                            onDragStart={(e) => e.dataTransfer.setData('text/toolbox-path', item.path)}
                            onDragOver={(e) => {
                              if (item.kind === 'directory') {
                                e.preventDefault();
                                setDropHoverPath(item.path);
                              }
                            }}
                            onDragLeave={() => setDropHoverPath(null)}
                            onDrop={(e) => {
                              const src = e.dataTransfer.getData('text/toolbox-path');
                              setDropHoverPath(null);
                              if (src && item.kind === 'directory') {
                                e.preventDefault();
                                void handleMoveToFolder(src, item.path);
                              }
                            }}
                            className={`sv-master-row ${isSel ? 'is-selected' : ''} ${isCut ? 'is-cut' : ''} ${isDrop ? 'is-drop-target' : ''}`}
                            onClick={(e) => handleSelectItem(item, e)}
                            onDoubleClick={() => void handleOpenEntry(item)}
                            onContextMenu={(e) => openItemContext(e, item)}
                          >
                            <td>
                              <div className="sv-master-cell">
                                <FileTypeIcon
                                  name={item.name}
                                  path={item.path}
                                  kind={item.kind === 'directory' ? 'folder' : item.mimeType || 'file'}
                                  folderState={isDrop ? 'drop-target' : isSel ? 'selected' : 'closed'}
                                  size={28}
                                />
                                <div className="sv-item-text">
                                  <span className="sv-item-name">{item.name}</span>
                                  <span className="sv-item-meta">
                                    {item.kind === 'directory'
                                      ? `Folder · ${formatWhen(item.updatedAt)}`
                                      : `${formatBytes(item.size)} · ${formatWhen(item.updatedAt)}`}
                                  </span>
                                </div>
                                {itemTags.length > 0 ? (
                                  <span className="sv-tags-dots">
                                    {itemTags.map((t) => (
                                      <span key={t} className="sv-tag-dot" style={{ background: TAG_COLORS[t] }} />
                                    ))}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="sv-detail-pane">{renderDetailPane()}</div>
              </div>
            )}
          </div>

          {/* Status Footer */}
          <footer className="sv-status">
            <span>
              {statusCountText}
              {(selectedItems.length > 0 ? totalSelectedBytes : totalFolderBytes) > 0 ? (
                <span className="sv-status-dim">
                  {' '}
                  · {formatBytes(selectedItems.length > 0 ? totalSelectedBytes : totalFolderBytes)}
                  {selectedItems.length > 0 ? ' selected' : ''}
                </span>
              ) : null}
            </span>

            {clipboard.paths.length > 0 ? (
              <span className="sv-status-clip">
                <span>
                  {clipboard.paths.length} item{clipboard.paths.length === 1 ? '' : 's'} ready to{' '}
                  {clipboard.op === 'cut' ? 'move' : 'copy'}
                </span>
                <button type="button" className="sv-link-btn" onClick={() => void handlePaste()}>
                  Paste here
                </button>
                <button
                  type="button"
                  className="sv-link-btn is-quiet"
                  onClick={() => setClipboard({ op: null, paths: [] })}
                >
                  Cancel
                </button>
              </span>
            ) : null}
          </footer>
        </section>
      </div>

      {/* Context Menu */}
      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />

      {/* Quick Look Dialog */}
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
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 12, color: 'var(--tb-text-secondary)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Badge>{kindLabelOf(quickLookTarget)}</Badge>
                {quickLookTarget.kind === 'file' ? <span>{formatBytes(quickLookTarget.size)}</span> : null}
                <span>{formatWhen(quickLookTarget.updatedAt, true)}</span>
              </div>
              {quickLookContent && (quickLookContent.kind === 'html' || quickLookContent.kind === 'markdown' || quickLookContent.kind === 'json') ? (
                <div
                  className={`sv-seg-slider ${contentView === 'raw' ? 'is-raw' : ''}`}
                  role="tablist"
                  aria-label="Preview mode"
                >
                  <span className="sv-seg-thumb" aria-hidden="true" />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={contentView === 'formatted'}
                    className={`sv-seg-btn ${contentView === 'formatted' ? 'is-active' : ''}`}
                    onClick={() => setContentView('formatted')}
                  >
                    {quickLookContent.kind === 'html' ? 'Webpage' : 'Formatted'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={contentView === 'raw'}
                    className={`sv-seg-btn ${contentView === 'raw' ? 'is-active' : ''}`}
                    onClick={() => setContentView('raw')}
                  >
                    Code
                  </button>
                </div>
              ) : null}
            </div>
            {renderPreviewBody(quickLookContent, quickLookTarget)}
          </div>
        ) : null}
      </Dialog>

      {/* New Folder / New File Dialog */}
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

      {/* Rename Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        title="Rename Item"
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => renameTarget && void commitRename(renameTarget, renameValue)}
            >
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
              if (e.key === 'Enter' && renameTarget) void commitRename(renameTarget, renameValue);
            }}
          />
        </div>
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
                navigate(target);
              }}
            >
              Go
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Input
            aria-label="Folder path"
            value={goToInput}
            autoFocus
            onChange={(e) => setGoToInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setGoToOpen(false);
                navigate(goToInput.trim() || '/home');
              }
            }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {QUICK_JUMP_PATHS.map((loc) => (
              <Button
                key={loc.path}
                size="sm"
                onClick={() => {
                  setGoToOpen(false);
                  navigate(loc.path);
                }}
              >
                {loc.label}
              </Button>
            ))}
          </div>
        </div>
      </Dialog>

      {/* Delete / Move to Trash Dialog */}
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

      {/* Get Info Dialog with Color Tag Picker */}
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <FileTypeIcon
                name={infoTarget.name}
                path={infoTarget.path}
                kind={infoTarget.kind === 'directory' ? 'folder' : infoTarget.mimeType || 'file'}
                size={36}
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

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--tb-text-muted)', marginRight: 4 }}>Tags</span>
              {TAG_KEYS.map((color) => {
                const active = (tagsMap[infoTarget.path] ?? []).includes(color);
                return (
                  <button
                    key={color}
                    type="button"
                    className={`sv-tag-chip ${active ? 'is-active' : ''}`}
                    aria-label={`Toggle ${color} tag`}
                    onClick={() => toggleTag(infoTarget.path, color)}
                  >
                    <span className="sv-tag-chip-dot" style={{ background: TAG_COLORS[color] }} />
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: '6px 10px', fontSize: 12 }}>
              <span style={{ color: 'var(--tb-text-muted)' }}>Kind</span>
              <span>{kindLabelOf(infoTarget)}</span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Size</span>
              <span>{infoTarget.kind === 'directory' ? '—' : formatBytes(infoTarget.size)}</span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Modified</span>
              <span>{formatTimestamp(infoTarget.updatedAt)}</span>
              <span style={{ color: 'var(--tb-text-muted)' }}>Revision</span>
              <span>r{infoTarget.revision}</span>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Customize Folder Icon Dialog */}
      <Dialog
        open={Boolean(customizeFolderTarget)}
        title={customizeFolderTarget ? `Customize Icon · ${customizeFolderTarget.name}` : 'Customize Folder Icon'}
        onClose={() => setCustomizeFolderTarget(null)}
        footer={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (!customizeFolderTarget) return;
                resetCustomFolderIcon(customizeFolderTarget.path);
                setCustomizeFolderTarget(null);
              }}
            >
              Restore Default
            </Button>
            <Button size="sm" onClick={() => setCustomizeFolderTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                if (!customizeFolderTarget) return;
                setCustomFolderIcon(customizeFolderTarget.path, {
                  glyph: customFolderGlyph,
                  color: customFolderColor,
                  customImageDataUrl: customFolderImage,
                });
                setCustomizeFolderTarget(null);
              }}
            >
              Apply Icon
            </Button>
          </>
        }
      >
        {customizeFolderTarget ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <input
              ref={customFolderIconInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file || file.size > 128 * 1024) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    setCustomFolderImage(reader.result);
                  }
                };
                reader.readAsDataURL(file);
              }}
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid var(--tb-border)',
                background: 'var(--tb-surface-alt)',
              }}
            >
              <FileTypeIcon
                name={customizeFolderTarget.name}
                path={customizeFolderTarget.path}
                kind="folder"
                size={48}
                folderOverride={{
                  glyph: customFolderGlyph,
                  color: customFolderColor,
                  customImageDataUrl: customFolderImage,
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{customizeFolderTarget.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                  Changes only this folder&rsquo;s visual appearance without modifying its contents.
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6, color: 'var(--tb-text-secondary)' }}>
                Folder Colour
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {FOLDER_COLORS.map((col) => (
                  <button
                    key={col.id}
                    type="button"
                    aria-label={col.label}
                    aria-pressed={customFolderColor === col.id}
                    onClick={() => setCustomFolderColor(col.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 9px',
                      borderRadius: 6,
                      fontSize: 11.5,
                      border:
                        customFolderColor === col.id
                          ? '1.5px solid var(--tb-accent)'
                          : '1px solid var(--tb-border)',
                      background: 'var(--tb-surface)',
                      color: 'var(--tb-text)',
                      cursor: 'pointer',
                    }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: col.front,
                        flexShrink: 0,
                      }}
                    />
                    <span>{col.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6, color: 'var(--tb-text-secondary)' }}>
                Folder Symbol
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
                {FOLDER_GLYPH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={customFolderGlyph === opt.id}
                    onClick={() => {
                      setCustomFolderGlyph(opt.id);
                      setCustomFolderImage(undefined);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 7px',
                      borderRadius: 6,
                      fontSize: 11,
                      border:
                        customFolderGlyph === opt.id && !customFolderImage
                          ? '1.5px solid var(--tb-accent)'
                          : '1px solid var(--tb-border)',
                      background: 'var(--tb-surface)',
                      color: 'var(--tb-text)',
                      cursor: 'pointer',
                    }}
                  >
                    <FileTypeIcon
                      name={opt.label}
                      kind="folder"
                      size={18}
                      folderOverride={{ glyph: opt.id, color: customFolderColor }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {opt.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                Custom emblem image (PNG, SVG, WebP · max 128 KB)
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {customFolderImage ? (
                  <Button size="sm" variant="ghost" onClick={() => setCustomFolderImage(undefined)}>
                    Clear Image
                  </Button>
                ) : null}
                <Button size="sm" onClick={() => customFolderIconInputRef.current?.click()}>
                  Upload Image…
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
