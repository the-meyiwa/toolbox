import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, FileTypeIcon, Icon, type IconName } from '@design/index';
import { evaluateExpression } from '@apps/calculator/evaluator';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppCategory, AppManifest } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';

export interface LauncherFileEntry {
  path: string;
  name: string;
  kind: 'file' | 'directory';
}

export interface AppLauncherProps {
  open: boolean;
  closing?: boolean;
  kernel: ToolboxKernel;
  apps: AppManifest[];
  recentAppIds: string[];
  storeListings?: MarketplaceListing[];
  vfsFiles?: LauncherFileEntry[];
  onClose: () => void;
  onLaunchApp: (appId: string) => void;
  onOpenStore?: (appId?: string) => void;
  onInstallAndLaunch?: (listing: MarketplaceListing) => void;
  onOpenFile?: (filePath: string) => void;
  onOpenMissionControl?: () => void;
}

interface SystemCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: IconName;
  shortcut?: string;
  run: () => void;
}

type NavigableEntry =
  | { key: string; kind: 'math'; expression: string; formatted: string }
  | { key: string; kind: 'command'; command: SystemCommandItem }
  | { key: string; kind: 'app'; app: AppManifest }
  | { key: string; kind: 'store'; listing: MarketplaceListing }
  | { key: string; kind: 'file'; file: LauncherFileEntry };

const CATEGORY_ORDER: Array<{ id: 'all' | AppCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'system', label: 'System' },
  { id: 'files', label: 'Files' },
  { id: 'development', label: 'Development' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'media', label: 'Media' },
  { id: 'communication', label: 'Communication' },
  { id: 'experiments', label: 'Experiments' },
];

function tryEvaluateQuickMath(raw: string): { expression: string; formatted: string } | null {
  const trimmed = raw.trim().replace(/^=\s*/, '');
  if (trimmed.length < 2) return null;
  // Require at least one operator, parenthesis, or math function so plain numbers/words don't trigger
  if (!/[+\-*/%^()]|\b(sqrt|sin|cos|tan|log|ln|abs|pi)\b/i.test(trimmed)) return null;
  if (!/^[0-9a-zA-Z+\-*/%^().,\s]+$/.test(trimmed)) return null;
  try {
    const res = evaluateExpression(trimmed);
    if (!Number.isFinite(res.value)) return null;
    if (res.formatted === trimmed) return null;
    return { expression: trimmed, formatted: res.formatted };
  } catch {
    return null;
  }
}

export function AppLauncher({
  open,
  closing = false,
  kernel,
  apps,
  recentAppIds,
  storeListings = [],
  vfsFiles = [],
  onClose,
  onLaunchApp,
  onOpenStore,
  onInstallAndLaunch,
  onOpenFile,
  onOpenMissionControl,
}: AppLauncherProps) {
  const settings = useStore(kernel.settings.store);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | AppCategory>('all');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const installedIds = useMemo(() => new Set(apps.map((a) => a.id)), [apps]);

  const visibleCategories = useMemo(() => {
    const present = new Set(apps.map((a) => a.category));
    return CATEGORY_ORDER.filter(
      (cat) =>
        cat.id === 'all' ||
        cat.id === 'system' ||
        cat.id === 'files' ||
        cat.id === 'development' ||
        cat.id === 'productivity' ||
        cat.id === 'utilities' ||
        cat.id === 'assistant' ||
        present.has(cat.id),
    );
  }, [apps]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setHighlightIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  const quickMath = useMemo(() => tryEvaluateQuickMath(query), [query]);

  const systemCommands = useMemo<SystemCommandItem[]>(() => {
    const cmds: SystemCommandItem[] = [
      {
        id: 'cmd:theme-dark',
        label: 'Switch to Dark Appearance',
        description: 'Set Toolbox desktop appearance to Dark mode',
        keywords: 'dark theme night appearance color',
        icon: 'moon',
        run: () => kernel.settings.setTheme('dark'),
      },
      {
        id: 'cmd:theme-light',
        label: 'Switch to Light Appearance',
        description: 'Set Toolbox desktop appearance to Light mode',
        keywords: 'light theme day appearance color',
        icon: 'sun',
        run: () => kernel.settings.setTheme('light'),
      },
      {
        id: 'cmd:toggle-tiling',
        label: settings.manualTilingEnabled ? 'Disable Manual Window Tiling' : 'Enable Manual Window Tiling',
        description: 'Toggle Pop!_OS-inspired manual tiling for the active workspace',
        keywords: 'tile tiling layout window popos manual',
        icon: 'columns',
        shortcut: 'Alt+T',
        run: () => {
          const next = !settings.manualTilingEnabled;
          kernel.settings.setManualTilingEnabled(next);
          if (next) {
            kernel.windows.applyManualTiling(kernel.workspaces.getActiveWorkspace().id);
          }
        },
      },
      {
        id: 'cmd:mission-control',
        label: 'Open Mission Control',
        description: 'Overview all workspaces and drag windows between them',
        keywords: 'mission control overview workspaces expose',
        icon: 'layers',
        shortcut: 'Alt+Up',
        run: () => onOpenMissionControl?.(),
      },
      {
        id: 'cmd:new-workspace',
        label: 'Create New Workspace',
        description: 'Add a fresh virtual workspace and switch to it',
        keywords: 'workspace desktop create new add',
        icon: 'plus',
        run: () => {
          kernel.workspaces.createWorkspace();
        },
      },
      {
        id: 'cmd:cascade-windows',
        label: 'Cascade Open Windows',
        description: 'Arrange open windows in the current workspace in a clean cascade',
        keywords: 'cascade arrange organize windows reset',
        icon: 'grid',
        run: () => {
          kernel.windows.cascadeWorkspaceWindows(kernel.workspaces.getActiveWorkspace().id);
        },
      },
      {
        id: 'cmd:typo-geist',
        label: 'Use Geist Editorial Typography',
        description: 'Switch system UI typeface to Geist Variable',
        keywords: 'font typography geist editorial sans',
        icon: 'text',
        run: () => kernel.settings.setTypography('geist'),
      },
      {
        id: 'cmd:typo-manrope',
        label: 'Use Manrope Typography',
        description: 'Switch system UI typeface to Manrope Variable',
        keywords: 'font typography manrope humanist sans',
        icon: 'text',
        run: () => kernel.settings.setTypography('manrope'),
      },
      {
        id: 'cmd:toggle-icons',
        label: settings.showDesktopIcons ? 'Hide Desktop Icons' : 'Show Desktop Icons',
        description: 'Toggle application and file icons on the desktop surface',
        keywords: 'desktop icons hide show clean clutter',
        icon: 'info',
        run: () => kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons),
      },
      {
        id: 'cmd:clear-notifs',
        label: 'Clear Notification History',
        description: 'Dismiss all notifications in Notification Center',
        keywords: 'notifications clear dismiss alerts',
        icon: 'bell',
        run: () => kernel.notifications.clearHistory(),
      },
    ];
    if (onOpenStore) {
      cmds.push({
        id: 'cmd:open-store',
        label: 'Browse Toolbox Store',
        description: 'Discover and install community applications',
        keywords: 'store install apps catalog madselkie',
        icon: 'apps',
        run: () => onOpenStore(),
      });
    }
    for (const app of apps) {
      for (const appCmd of app.commands || []) {
        cmds.push({
          id: `appcmd:${app.id}:${appCmd.id}`,
          label: `${app.shortName}: ${appCmd.label}`,
          description: appCmd.description || `Run ${appCmd.label} in ${app.name}`,
          keywords: `${app.name} ${app.shortName} ${appCmd.label} ${(app.aliases || []).join(' ')}`,
          icon: app.icon.kind === 'builtin' ? app.icon.name : 'apps',
          shortcut: appCmd.shortcut,
          run: () => onLaunchApp(app.id),
        });
      }
    }
    return cmds;
  }, [apps, kernel, onLaunchApp, onOpenMissionControl, onOpenStore, settings.manualTilingEnabled, settings.showDesktopIcons]);

  const matchingCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || category !== 'all') return [];
    const normalized = q.startsWith('>') ? q.slice(1).trim() : q;
    if (!normalized) return systemCommands.slice(0, 6);
    return systemCommands
      .filter((cmd) =>
        `${cmd.label} ${cmd.description} ${cmd.keywords}`.toLowerCase().includes(normalized),
      )
      .slice(0, 4);
  }, [category, query, systemCommands]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.startsWith('>')) return [];
    return apps.filter((app) => {
      if (category !== 'all' && app.category !== category) return false;
      if (!q) return true;
      const aliases = (app.aliases || []).join(' ');
      const capabilities = (app.capabilities || []).map((c) => `${c.name} ${c.description}`).join(' ');
      return `${app.name} ${app.shortName} ${app.description} ${app.category} ${app.id} ${aliases} ${capabilities}`
        .toLowerCase()
        .includes(q);
    });
  }, [apps, category, query]);

  const matchingStoreListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q.startsWith('>')) return [];
    return storeListings
      .filter((item) => {
        if (installedIds.has(item.appId)) return false;
        if (category !== 'all' && item.manifest.category !== category) return false;
        return `${item.manifest.name} ${item.manifest.description} ${item.manifest.developer.name} ${item.appId}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 5);
  }, [storeListings, installedIds, category, query]);

  const matchingFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q.startsWith('>')) return [];
    return vfsFiles
      .filter((entry) => entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q))
      .slice(0, 5);
  }, [vfsFiles, query]);

  const recentApps = useMemo(
    () =>
      recentAppIds
        .map((id) => apps.find((a) => a.id === id))
        .filter((a): a is AppManifest => Boolean(a)),
    [apps, recentAppIds],
  );

  // Unified navigable list across Instant Math -> Commands -> Apps -> Store -> Files
  const navigableEntries = useMemo<NavigableEntry[]>(() => {
    const list: NavigableEntry[] = [];
    if (quickMath) {
      list.push({
        key: 'math:result',
        kind: 'math',
        expression: quickMath.expression,
        formatted: quickMath.formatted,
      });
    }
    for (const command of matchingCommands) {
      list.push({ key: command.id, kind: 'command', command });
    }
    for (const app of filtered) {
      list.push({ key: `app:${app.id}`, kind: 'app', app });
    }
    for (const listing of matchingStoreListings) {
      list.push({ key: `store:${listing.appId}`, kind: 'store', listing });
    }
    for (const file of matchingFiles) {
      list.push({ key: `file:${file.path}`, kind: 'file', file });
    }
    return list;
  }, [filtered, matchingCommands, matchingFiles, matchingStoreListings, quickMath]);

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>();
    navigableEntries.forEach((item, idx) => map.set(item.key, idx));
    return map;
  }, [navigableEntries]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, category]);

  const activateEntry = (entry: NavigableEntry) => {
    if (entry.kind === 'math') {
      void kernel.clipboard.writeText(entry.formatted).catch(() => {});
      kernel.notifications.push({
        appId: 'com.toolbox.calculator',
        appName: 'Spotlight',
        title: `${entry.expression} = ${entry.formatted}`,
        body: 'Copied result to clipboard.',
      });
      onClose();
    } else if (entry.kind === 'command') {
      entry.command.run();
      onClose();
    } else if (entry.kind === 'app') {
      onLaunchApp(entry.app.id);
      onClose();
    } else if (entry.kind === 'store') {
      onOpenStore?.(entry.listing.appId);
      onClose();
    } else if (entry.kind === 'file') {
      onOpenFile?.(entry.file.path);
      onClose();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightIndex((i) =>
          navigableEntries.length ? (i + 1) % navigableEntries.length : 0,
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightIndex((i) =>
          navigableEntries.length
            ? (i - 1 + navigableEntries.length) % navigableEntries.length
            : 0,
        );
      } else if (event.key === 'Enter') {
        const picked = navigableEntries[highlightIndex];
        if (picked) {
          event.preventDefault();
          activateEntry(picked);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, navigableEntries, highlightIndex, onClose]);

  if (!open && !closing) return null;

  const hasAnyResults = navigableEntries.length > 0;

  return (
    <div
      className="tb-launcher-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`tb-launcher ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label="Application Launcher">
        <div className="tb-launcher-search">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            type="text"
            className="tb-launcher-input"
            aria-label="Search installed applications"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd>Esc</kbd>
        </div>

        <div className="tb-launcher-cats" role="tablist" aria-label="Application Categories">
          {visibleCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`tb-launcher-cat ${category === cat.id ? 'is-active' : ''}`.trim()}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="tb-launcher-list" role="listbox" aria-label="Applications">
          {!query && category === 'all' && recentApps.length > 0 ? (
            <div style={{ marginBottom: 10 }}>
              <div className="tb-launcher-section-title">Recently Used</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 6px' }}>
                {recentApps.map((app) => (
                  <Button
                    key={`recent:${app.id}`}
                    size="sm"
                    onClick={() => {
                      onLaunchApp(app.id);
                      onClose();
                    }}
                  >
                    <AppIconView appId={app.id} icon={app.icon} size={16} />
                    <span>{app.shortName}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {quickMath ? (
            <div style={{ marginBottom: 10 }}>
              <div className="tb-launcher-section-title">Instant Calculation</div>
              {(() => {
                const idx = indexByKey.get('math:result') ?? 0;
                const highlighted = idx === highlightIndex;
                return (
                  <div
                    role="option"
                    aria-selected={highlighted}
                    className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                    onMouseMove={() => setHighlightIndex(idx)}
                    onClick={() =>
                      activateEntry({
                        key: 'math:result',
                        kind: 'math',
                        expression: quickMath.expression,
                        formatted: quickMath.formatted,
                      })
                    }
                  >
                    <div className="tb-launcher-row-main">
                      <span className="tb-launcher-row-icon">
                        <Icon name="calculator" size={16} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="tb-launcher-row-name tb-num" style={{ fontSize: 15 }}>
                            = {quickMath.formatted}
                          </span>
                          <Badge>Copy on Enter</Badge>
                        </div>
                        <div className="tb-launcher-row-desc">{quickMath.expression}</div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : null}

          {matchingCommands.length > 0 ? (
            <div style={{ marginBottom: 10 }}>
              <div className="tb-launcher-section-title">
                System Commands ({matchingCommands.length})
              </div>
              {matchingCommands.map((cmd) => {
                const idx = indexByKey.get(cmd.id) ?? -1;
                const highlighted = idx === highlightIndex;
                return (
                  <div
                    key={cmd.id}
                    role="option"
                    aria-selected={highlighted}
                    className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                    onMouseMove={() => setHighlightIndex(idx)}
                    onClick={() => activateEntry({ key: cmd.id, kind: 'command', command: cmd })}
                  >
                    <div className="tb-launcher-row-main">
                      <span className="tb-launcher-row-icon">
                        <Icon name={cmd.icon} size={16} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="tb-launcher-row-name">{cmd.label}</span>
                          <Badge>Command</Badge>
                        </div>
                        <div className="tb-launcher-row-desc">{cmd.description}</div>
                      </div>
                    </div>
                    {cmd.shortcut ? <kbd>{cmd.shortcut}</kbd> : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {filtered.length > 0 || !hasAnyResults ? (
            <>
              <div className="tb-launcher-section-title">
                {category === 'all'
                  ? `Applications (${filtered.length})`
                  : `${category} (${filtered.length})`}
              </div>

              {filtered.length === 0 && !hasAnyResults ? (
                <div
                  style={{
                    padding: '16px 12px',
                    textAlign: 'center',
                    color: 'var(--tb-text-muted)',
                  }}
                >
                  No installed applications, files, or commands match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                filtered.map((app) => {
                  const pinned = settings.pinnedApps.includes(app.id);
                  const idx = indexByKey.get(`app:${app.id}`) ?? -1;
                  const highlighted = idx === highlightIndex;
                  return (
                    <div
                      key={app.id}
                      role="option"
                      aria-selected={highlighted}
                      className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                      onMouseMove={() => setHighlightIndex(idx)}
                      onClick={() => {
                        onLaunchApp(app.id);
                        onClose();
                      }}
                    >
                      <div className="tb-launcher-row-main">
                        <span className="tb-launcher-row-icon">
                          <AppIconView appId={app.id} icon={app.icon} size={17} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="tb-launcher-row-name">{app.name}</span>
                            <Badge>{app.class}</Badge>
                          </div>
                          <div className="tb-launcher-row-desc">{app.description}</div>
                        </div>
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant={pinned ? 'primary' : 'ghost'}
                          aria-label={pinned ? `Unpin ${app.name} from dock` : `Pin ${app.name} to dock`}
                          onClick={() => kernel.settings.toggleDockPin(app.id)}
                        >
                          <Icon name="pin" size={12} />
                          <span>{pinned ? 'Pinned' : 'Pin'}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          ) : null}

          {matchingStoreListings.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              <div className="tb-launcher-section-title">
                Available in Store ({matchingStoreListings.length})
              </div>
              {matchingStoreListings.map((listing) => {
                const idx = indexByKey.get(`store:${listing.appId}`) ?? -1;
                const highlighted = idx === highlightIndex;
                return (
                  <div
                    key={`store:${listing.appId}`}
                    role="option"
                    aria-selected={highlighted}
                    className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                    onMouseMove={() => setHighlightIndex(idx)}
                    onClick={() => {
                      onOpenStore?.(listing.appId);
                      onClose();
                    }}
                  >
                    <div className="tb-launcher-row-main">
                      <span className="tb-launcher-row-icon">
                        <AppIconView appId={listing.appId} icon={listing.manifest.icon} size={17} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="tb-launcher-row-name">{listing.manifest.name}</span>
                          <Badge>Available</Badge>
                          <Badge>by {listing.manifest.developer.name}</Badge>
                        </div>
                        <div className="tb-launcher-row-desc">{listing.manifest.description}</div>
                      </div>
                    </div>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onInstallAndLaunch ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            onInstallAndLaunch(listing);
                            onClose();
                          }}
                        >
                          Install
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {matchingFiles.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              <div className="tb-launcher-section-title">Files ({matchingFiles.length})</div>
              {matchingFiles.map((file) => {
                const idx = indexByKey.get(`file:${file.path}`) ?? -1;
                const highlighted = idx === highlightIndex;
                return (
                  <div
                    key={`file:${file.path}`}
                    role="option"
                    aria-selected={highlighted}
                    className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                    onMouseMove={() => setHighlightIndex(idx)}
                    onClick={() => {
                      onOpenFile?.(file.path);
                      onClose();
                    }}
                  >
                    <div className="tb-launcher-row-main">
                      <span className="tb-launcher-row-icon">
                        <FileTypeIcon
                          name={file.name}
                          path={file.path}
                          kind={file.kind === 'directory' ? 'folder' : 'file'}
                          size={20}
                        />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="tb-launcher-row-name">{file.name}</span>
                          <Badge>{file.kind === 'directory' ? 'Folder' : 'File'}</Badge>
                        </div>
                        <div className="tb-launcher-row-desc">{file.path}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="tb-launcher-foot">
          <span>Arrows to navigate · Enter to run · Type &gt; for commands</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {onOpenStore ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onOpenStore();
                  onClose();
                }}
              >
                Browse Store
              </Button>
            ) : null}
            <span>Toolbox Spotlight</span>
          </div>
        </div>
      </div>
    </div>
  );
}
