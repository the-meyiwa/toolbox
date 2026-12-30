import { useState, type DragEvent, type MouseEvent } from 'react';
import { FileTypeIcon, Icon } from '@design/index';
import type { VfsUsage } from '@kernel/vfs/types';
import {
  DOCK_DND_KIND_APP,
  parseDockDropPayload,
  setDockDragData,
} from '@shell/dock-dnd';
import { formatBytes } from '../shared/format';
import type { SidebarLocation, VirtualSectionId } from './types';

export interface FilesSidebarProps {
  homeItems: SidebarLocation[];
  locationItems: SidebarLocation[];
  cwd: string;
  virtualSection: VirtualSectionId | null;
  usage: VfsUsage | null;
  width: number;
  isMobileDrawer?: boolean;
  onSelectVirtual: (section: VirtualSectionId) => void;
  onSelectPath: (path: string) => void;
  onLocationContextMenu: (event: MouseEvent, item: SidebarLocation) => void;
  onDropMoveToFolder: (targetDir: string, paths: string[]) => void;
  onDropTrashTool?: (appId: string) => void;
  onResizeWidth?: (width: number) => void;
  onCloseMobileDrawer?: () => void;
}

export function FilesSidebar({
  homeItems,
  locationItems,
  cwd,
  virtualSection,
  usage,
  width,
  isMobileDrawer = false,
  onSelectVirtual,
  onSelectPath,
  onLocationContextMenu,
  onDropMoveToFolder,
  onDropTrashTool,
  onResizeWidth,
  onCloseMobileDrawer,
}: FilesSidebarProps) {
  const [homeCollapsed, setHomeCollapsed] = useState(false);
  const [locationsCollapsed, setLocationsCollapsed] = useState(false);
  const [dropPath, setDropPath] = useState<string | null>(null);

  const isActive = (item: SidebarLocation) => {
    if (item.kind === 'virtual') return virtualSection === item.virtualId;
    return !virtualSection && cwd === item.path;
  };

  const handleDragStart = (e: DragEvent<HTMLButtonElement>, item: SidebarLocation) => {
    if (!item.draggableToDock || item.kind !== 'folder') return;
    setDockDragData(e, { kind: 'folder', path: item.path, name: item.label });
  };

  const handleDragOver = (e: DragEvent<HTMLButtonElement>, item: SidebarLocation) => {
    if (item.kind !== 'folder' && item.virtualId !== 'trash') return;
    const types = Array.from(e.dataTransfer?.types || []);
    const acceptsFileMove = types.includes('application/x-toolbox-vfs-paths');
    const acceptsToolTrash =
      item.virtualId === 'trash' && Boolean(onDropTrashTool) && types.includes(DOCK_DND_KIND_APP);
    if (acceptsFileMove || acceptsToolTrash) {
      e.preventDefault();
      if (dropPath !== item.path) setDropPath(item.path);
    }
  };

  const handleDrop = (e: DragEvent<HTMLButtonElement>, item: SidebarLocation) => {
    setDropPath(null);
    if (item.virtualId === 'trash' && onDropTrashTool) {
      const dockPayload = parseDockDropPayload(e.dataTransfer);
      if (dockPayload?.kind === 'app') {
        e.preventDefault();
        onDropTrashTool(dockPayload.appId);
        return;
      }
    }
    const raw = e.dataTransfer?.getData('application/x-toolbox-vfs-paths');
    if (!raw) return;
    e.preventDefault();
    try {
      const paths = JSON.parse(raw) as string[];
      if (Array.isArray(paths) && paths.length > 0) {
        onDropMoveToFolder(item.path, paths);
      }
    } catch {
      /* ignore */
    }
  };

  const handleStartResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResizeWidth || isMobileDrawer) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (moveEv: PointerEvent) => {
      const next = Math.max(176, Math.min(300, Math.round(startW + (moveEv.clientX - startX))));
      onResizeWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderVirtualIcon = (virtualId?: VirtualSectionId) => {
    if (virtualId === 'tools') return <Icon name="apps" size={14} />;
    if (virtualId === 'recent') return <Icon name="activity" size={14} />;
    if (virtualId === 'starred') return <Icon name="pin" size={14} />;
    return <Icon name="trash" size={14} />;
  };

  return (
    <aside
      className={`tb-files-sidebar ${isMobileDrawer ? 'is-mobile-drawer' : ''}`.trim()}
      style={isMobileDrawer ? undefined : { width }}
      aria-label="Files navigation"
    >
      <div className="tb-files-sidebar-scroll">
        <div className="tb-files-sidebar-group">
          <button
            type="button"
            className="tb-files-sidebar-heading"
            aria-expanded={!homeCollapsed}
            onClick={() => setHomeCollapsed((v) => !v)}
          >
            <span>Home</span>
            <Icon name={homeCollapsed ? 'chevronRight' : 'chevronDown'} size={12} />
          </button>
          {!homeCollapsed ? (
            <div className="tb-files-sidebar-list">
              {homeItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tb-files-nav-item ${isActive(item) ? 'is-active' : ''} ${dropPath === item.path ? 'is-drop-target' : ''}`.trim()}
                  onClick={() => {
                    if (item.virtualId) onSelectVirtual(item.virtualId);
                    else onSelectPath(item.path);
                    onCloseMobileDrawer?.();
                  }}
                  onDragOver={(e) => handleDragOver(e, item)}
                  onDragLeave={() => {
                    if (dropPath === item.path) setDropPath(null);
                  }}
                  onDrop={(e) => handleDrop(e, item)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onLocationContextMenu(e, item);
                  }}
                >
                  <span className="tb-files-nav-icon">{renderVirtualIcon(item.virtualId)}</span>
                  <span className="tb-files-nav-label">{item.label}</span>
                  {typeof item.count === 'number' && item.count > 0 ? (
                    <span className="tb-files-nav-count">{item.count}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="tb-files-sidebar-group">
          <button
            type="button"
            className="tb-files-sidebar-heading"
            aria-expanded={!locationsCollapsed}
            onClick={() => setLocationsCollapsed((v) => !v)}
          >
            <span>Locations</span>
            <Icon name={locationsCollapsed ? 'chevronRight' : 'chevronDown'} size={12} />
          </button>
          {!locationsCollapsed ? (
            <div className="tb-files-sidebar-list">
              {locationItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  draggable={Boolean(item.draggableToDock)}
                  title={
                    item.draggableToDock
                      ? `${item.label} — drag to Dock to pin`
                      : item.label
                  }
                  className={`tb-files-nav-item ${isActive(item) ? 'is-active' : ''} ${dropPath === item.path ? 'is-drop-target' : ''}`.trim()}
                  onClick={() => {
                    onSelectPath(item.path);
                    onCloseMobileDrawer?.();
                  }}
                  onDragStart={(e) => handleDragStart(e, item)}
                  onDragOver={(e) => handleDragOver(e, item)}
                  onDragLeave={() => {
                    if (dropPath === item.path) setDropPath(null);
                  }}
                  onDrop={(e) => handleDrop(e, item)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onLocationContextMenu(e, item);
                  }}
                >
                  <span className="tb-files-nav-icon">
                    {item.path === '/Online' ? (
                      <Icon name="globe" size={14} />
                    ) : item.path === 'linux:/' ? (
                      <Icon name="terminal" size={14} />
                    ) : (
                      <FileTypeIcon name={item.label} path={item.path} kind="directory" size={15} />
                    )}
                  </span>
                  <span className="tb-files-nav-label">{item.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {usage ? (
        <div className="tb-files-sidebar-storage" aria-label="Storage usage">
          <div className="tb-files-storage-row">
            <span>Storage</span>
            <span>{formatBytes(usage.totalBytes)}</span>
          </div>
          <div className="tb-meter">
            <div
              className="tb-meter-fill"
              style={{
                width: `${Math.min(100, Math.round((usage.totalBytes / Math.max(1, usage.quotaBytes)) * 100))}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {!isMobileDrawer && onResizeWidth ? (
        <div
          className="tb-files-sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onPointerDown={handleStartResize}
        />
      ) : null}
    </aside>
  );
}
