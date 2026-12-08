import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Badge,
  Button,
  ContextMenu,
  Dialog,
  Icon,
  Input,
  type ContextMenuItem,
} from '@design/index';
import { dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat, VfsUsage } from '@kernel/vfs/types';
import type { ToolboxSDK } from '@sdk/types';
import { formatBytes, formatTimestamp, iconForVfsNode } from '../shared/format';

type ViewMode = 'list' | 'grid';
type SortField = 'name' | 'size' | 'updatedAt';

const QUICK_LOCATIONS = [
  { label: 'Home', path: '/home', icon: 'folder' as const },
  { label: 'Desktop', path: '/home/Desktop', icon: 'folder' as const },
  { label: 'Documents', path: '/home/Documents', icon: 'text' as const },
  { label: 'Projects', path: '/home/Projects', icon: 'code' as const },
  { label: 'Temp', path: '/tmp', icon: 'folder' as const },
  { label: 'App Data', path: '/apps', icon: 'apps' as const },
];

export default function FileManagerApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialDir =
    typeof sdk.app.launchArgs?.path === 'string' && sdk.app.launchArgs.path
      ? sdk.app.launchArgs.path
      : '/home';

  const vfs = sdk.system?.vfsRoot || sdk.fs;
  const [cwd, setCwd] = useState(initialDir);
  const [history, setHistory] = useState<string[]>([initialDir]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [entries, setEntries] = useState<VfsStat[]>([]);
  const [selected, setSelected] = useState<VfsStat | null>(null);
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
  const [deleteTarget, setDeleteTarget] = useState<VfsStat | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDir = useCallback(
    async (targetPath: string) => {
      try {
        const list = await vfs.readdir(targetPath);
        setEntries(list);
        setErrorMsg(null);
        setSelected((prev) => (prev ? list.find((e) => e.path === prev.path) || null : null));
      } catch (err) {
        setEntries([]);
        setErrorMsg(err instanceof Error ? err.message : `Cannot read ${targetPath}`);
      }
      if (sdk.system?.vfsRoot) {
        try {
          setUsage(await sdk.system.vfsRoot.getUsage());
        } catch {
          /* ignore */
        }
      }
    },
    [sdk.system, vfs],
  );

  const navigate = useCallback(
    (nextPath: string) => {
      setCwd(nextPath);
      setSelected(null);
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
      void loadDir(cwd);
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

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries;
    return [...visible].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      if (sortBy === 'size') return b.size - a.size || a.name.localeCompare(b.name);
      if (sortBy === 'updatedAt') return b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }, [entries, query, sortBy]);

  const breadcrumbs = useMemo(() => {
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

  const handleOpenEntry = async (item: VfsStat) => {
    if (item.kind === 'directory') {
      navigate(item.path);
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

  const handleDuplicate = async (item: VfsStat) => {
    try {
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
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed');
    }
  };

  const handleCreate = async () => {
    const clean = newName.trim();
    if (!clean || !createDialog) return;
    const targetPath = joinPath(cwd, clean);
    try {
      if (createDialog === 'folder') {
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
    const nextPath = joinPath(dirname(renameTarget.path), clean);
    try {
      await vfs.rename(renameTarget.path, nextPath);
      setRenameTarget(null);
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await vfs.delete(deleteTarget.path, { recursive: true });
      setDeleteTarget(null);
      setSelected(null);
      await loadDir(cwd);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleExport = async (item: VfsStat) => {
    if (item.kind !== 'file') return;
    const bytes = await vfs.readFile(item.path);
    if (typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: item.mimeType || 'application/octet-stream' });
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
    for (const file of Array.from(files)) {
      const buf = new Uint8Array(await file.arrayBuffer());
      await vfs.writeFile(joinPath(cwd, file.name), buf, file.type || undefined);
    }
    await sdk.notifications.send({
      title: `Imported ${files.length} file${files.length > 1 ? 's' : ''}`,
      body: cwd,
    });
    await loadDir(cwd);
  };

  const openItemContext = (e: MouseEvent, item: VfsStat) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(item);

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
          icon: iconForVfsNode(item.name, item.kind),
          onSelect: () => void handleOpenEntry(item),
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
          label: 'Duplicate',
          icon: 'copy',
          onSelect: () => void handleDuplicate(item),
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
        {
          id: 'delete-item',
          label: 'Delete',
          icon: 'trash',
          shortcut: 'Del',
          danger: true,
          dividerBefore: true,
          onSelect: () => setDeleteTarget(item),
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
        { id: 'sec-dir', type: 'section', label: cwd },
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
          icon: viewMode === 'list' ? 'list' : 'grid',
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
  const canGoUp = cwd !== '/';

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
        if (e.key === 'F2' && selected) {
          e.preventDefault();
          setRenameTarget(selected);
          setRenameValue(selected.name);
        } else if (e.key === 'Delete' && selected) {
          e.preventDefault();
          setDeleteTarget(selected);
        } else if (e.key === 'Enter' && selected && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          void handleOpenEntry(selected);
        }
      }}
    >
      <div className="tb-app-toolbar">
        <Button
          size="sm"
          variant="ghost"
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
            }
          }}
        >
          Back
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!canGoUp}
          aria-label="Up directory"
          title="Up directory"
          onClick={() => navigate(dirname(cwd))}
        >
          Up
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
          onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
          aria-label="Toggle view mode"
          title={viewMode === 'list' ? 'Switch to Grid View' : 'Switch to List View'}
        >
          <Icon name={viewMode === 'list' ? 'grid' : 'list'} size={14} />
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
                  <Icon name={loc.icon} size={14} />
                  <span>{loc.label}</span>
                </span>
              </button>
            ))}
          </div>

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
          ) : filteredEntries.length === 0 ? (
            <div className="tb-app-empty">
              <Icon name="folder" size={22} />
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
                  const isSel = selected?.path === item.path;
                  return (
                    <tr
                      key={item.path}
                      className={isSel ? 'is-selected' : ''}
                      onClick={() => setSelected(item)}
                      onDoubleClick={() => void handleOpenEntry(item)}
                      onContextMenu={(e) => openItemContext(e, item)}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Icon name={iconForVfsNode(item.name, item.kind)} size={15} />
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
                const isSel = selected?.path === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    className={`tb-app-grid-card ${isSel ? 'is-selected' : ''}`.trim()}
                    onClick={() => setSelected(item)}
                    onDoubleClick={() => void handleOpenEntry(item)}
                    onContextMenu={(e) => openItemContext(e, item)}
                  >
                    <Icon name={iconForVfsNode(item.name, item.kind)} size={22} />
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

        {selected ? (
          <aside className="tb-app-inspector" aria-label="Item inspector">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name={iconForVfsNode(selected.name, selected.kind)} size={18} />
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
              <div style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                Right-click item for more actions
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      <div className="tb-app-statusbar">
        <span>{cwd}</span>
        <span>{filteredEntries.length} items</span>
      </div>

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />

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

      <Dialog
        open={Boolean(deleteTarget)}
        title="Delete Item"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleDelete()}>
              Delete
            </Button>
          </>
        }
      >
        <p>
          Permanently remove <strong>{deleteTarget?.path}</strong>?
        </p>
      </Dialog>
    </div>
  );
}
