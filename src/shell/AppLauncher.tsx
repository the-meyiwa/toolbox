import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, getFileIconName, Icon } from '@design/index';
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
}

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

export function AppLauncher({
  open,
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((app) => {
      if (category !== 'all' && app.category !== category) return false;
      if (!q) return true;
      return `${app.name} ${app.shortName} ${app.description} ${app.category} ${app.id}`
        .toLowerCase()
        .includes(q);
    });
  }, [apps, category, query]);

  const matchingStoreListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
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
    if (!q) return [];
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

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, category]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightIndex((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (event.key === 'Enter') {
        const picked = filtered[highlightIndex];
        if (picked) {
          event.preventDefault();
          onLaunchApp(picked.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, filtered, highlightIndex, onLaunchApp, onClose]);

  if (!open) return null;

  return (
    <div
      className="tb-launcher-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tb-launcher" role="dialog" aria-modal="true" aria-label="Application Launcher">
        <div className="tb-launcher-search">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            type="text"
            className="tb-launcher-input"
            placeholder="Search apps, Store tools, and files..."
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
                    <AppIconView icon={app.icon} size={13} />
                    <span>{app.shortName}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="tb-launcher-section-title">
            {category === 'all' ? `Applications (${filtered.length})` : `${category} (${filtered.length})`}
          </div>

          {filtered.length === 0 ? (
            <div style={{ padding: '16px 12px', textAlign: 'center', color: 'var(--tb-text-muted)' }}>
              No installed applications match "{query}".
            </div>
          ) : (
            filtered.map((app, index) => {
              const pinned = settings.pinnedApps.includes(app.id);
              const highlighted = index === highlightIndex;
              return (
                <div
                  key={app.id}
                  role="option"
                  aria-selected={highlighted}
                  className={`tb-launcher-row ${highlighted ? 'is-highlighted' : ''}`.trim()}
                  onMouseMove={() => setHighlightIndex(index)}
                  onClick={() => {
                    onLaunchApp(app.id);
                    onClose();
                  }}
                >
                  <div className="tb-launcher-row-main">
                    <span className="tb-launcher-row-icon">
                      <AppIconView icon={app.icon} size={17} />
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

          {matchingStoreListings.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              <div className="tb-launcher-section-title">
                Available in Store ({matchingStoreListings.length})
              </div>
              {matchingStoreListings.map((listing) => (
                <div
                  key={`store:${listing.appId}`}
                  className="tb-launcher-row"
                  onClick={() => {
                    onOpenStore?.(listing.appId);
                    onClose();
                  }}
                >
                  <div className="tb-launcher-row-main">
                    <span className="tb-launcher-row-icon">
                      <AppIconView icon={listing.manifest.icon} size={17} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="tb-launcher-row-name">{listing.manifest.name}</span>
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
              ))}
            </div>
          ) : null}

          {matchingFiles.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              <div className="tb-launcher-section-title">Files ({matchingFiles.length})</div>
              {matchingFiles.map((file) => (
                <div
                  key={`file:${file.path}`}
                  className="tb-launcher-row"
                  onClick={() => {
                    onOpenFile?.(file.path);
                    onClose();
                  }}
                >
                  <div className="tb-launcher-row-main">
                    <span className="tb-launcher-row-icon">
                      <Icon
                        name={getFileIconName(
                          file.name,
                          file.kind === 'directory' ? 'directory' : 'file',
                        )}
                        size={16}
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
              ))}
            </div>
          ) : null}
        </div>

        <div className="tb-launcher-foot">
          <span>Arrows to navigate · Enter to launch</span>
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
            <span>Toolbox Environment</span>
          </div>
        </div>
      </div>
    </div>
  );
}
