import { useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { Icon, type IconName } from '@design/icons';
import type { ToolboxKernel } from '@kernel/kernel';
import type { DesktopPosition } from '@kernel/workspace-manager/workspace-manager';
import type { VfsStat } from '@kernel/vfs/types';
import type { AppIcon, AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';

export interface DesktopSurfaceProps {
  kernel: ToolboxKernel;
  apps: AppManifest[];
  appsById: Map<string, AppManifest>;
  onLaunchApp: (appId: string, openArgs?: { filePath?: string }) => void;
  onOpenFile?: (filePath: string) => void;
  onDesktopContextMenu: (event: MouseEvent) => void;
  onShortcutContextMenu: (event: MouseEvent, appId: string) => void;
}

interface DesktopItem {
  key: string;
  label: string;
  icon: IconName;
  appIcon?: AppIcon;
  appId?: string;
  filePath?: string;
  kind: 'app' | 'folder' | 'file';
}

const CELL_W = 96;
const CELL_H = 92;
const MARGIN = 16;

function defaultGridPosition(index: number, viewportHeight: number): DesktopPosition {
  const usableH = Math.max(240, viewportHeight - 104);
  const rowsPerCol = Math.max(2, Math.floor(usableH / CELL_H));
  const col = Math.floor(index / rowsPerCol);
  const row = index % rowsPerCol;
  return { x: MARGIN + col * CELL_W, y: MARGIN + row * CELL_H };
}

export function DesktopSurface({
  kernel,
  appsById,
  onLaunchApp,
  onOpenFile,
  onDesktopContextMenu,
  onShortcutContextMenu,
}: DesktopSurfaceProps) {
  const settings = useStore(kernel.settings.store);
  const wsState = useStore(kernel.workspaces.store);
  const winState = useStore(kernel.windows.store);
  const activeWs =
    wsState.workspaces.find((w) => w.id === wsState.activeWorkspaceId) || wsState.workspaces[0]!;

  const [desktopFiles, setDesktopFiles] = useState<VfsStat[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  useEffect(() => {
    let alive = true;
    const loadDesktopDir = async () => {
      try {
        const list = await kernel.vfs.readdir('/home/Desktop');
        if (alive) setDesktopFiles(list);
      } catch {
        if (alive) setDesktopFiles([]);
      }
    };
    void loadDesktopDir();
    const unsub = kernel.bus.on('vfs:change', (ev) => {
      if (ev.path.startsWith('/home/Desktop') || ev.targetPath?.startsWith('/home/Desktop')) {
        void loadDesktopDir();
      }
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [kernel]);

  const items: DesktopItem[] = [];
  for (const appId of settings.desktopPinnedApps) {
    const app = appsById.get(appId);
    if (!app) continue;
    items.push({
      key: `app:${app.id}`,
      label: app.shortName,
      icon: app.icon.kind === 'builtin' ? app.icon.name : 'apps',
      appIcon: app.icon,
      appId: app.id,
      kind: 'app',
    });
  }
  for (const node of desktopFiles) {
    items.push({
      key: `vfs:${node.path}`,
      label: node.name,
      icon: node.kind === 'directory' ? 'folder' : 'file',
      filePath: node.path,
      kind: node.kind === 'directory' ? 'folder' : 'file',
    });
  }

  const handleDragPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: DesktopItem,
    pos: DesktopPosition,
  ) => {
    if (event.button !== 0) return;
    setSelectedKey(item.key);
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      kernel.workspaces.setDesktopItemPosition(activeWs.id, item.key, {
        x: Math.max(8, pos.x + dx),
        y: Math.max(8, pos.y + dy),
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleOsFileDrop = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropActive(false);
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length === 0) return;
    let written = 0;
    for (const file of files) {
      const buf = new Uint8Array(await file.arrayBuffer());
      await kernel.vfs.writeFile(`/home/Desktop/${file.name}`, buf, file.type || undefined);
      written++;
    }
    kernel.notifications.push({
      appId: 'com.toolbox.files',
      appName: 'Desktop',
      title: `Saved ${written} ${written === 1 ? 'file' : 'files'} to Desktop`,
      body: '/home/Desktop',
      bypassRateLimit: true,
    });
  };

  return (
    <main
      className={`tb-desktop-surface ${dropActive ? 'is-drop-target' : ''}`.trim()}
      aria-label="Desktop Workspace"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setSelectedKey(null);
        }
      }}
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          onDesktopContextMenu(e);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget) setDropActive(false);
      }}
      onDrop={(e) => {
        void handleOsFileDrop(e);
      }}
    >
      {dropActive ? <div className="tb-drop-hint">Drop files to save into /home/Desktop</div> : null}
      {items.map((item, idx) => {
        const pos =
          activeWs.desktopPositions[item.key] ||
          defaultGridPosition(idx, winState.viewport.height);
        return (
          <button
            key={item.key}
            type="button"
            className={`tb-desktop-item ${selectedKey === item.key ? 'is-selected' : ''}`.trim()}
            style={{ left: pos.x, top: pos.y }}
            onPointerDown={(e) => handleDragPointerDown(e, item, pos)}
            onDoubleClick={() => {
              if (item.appId) {
                onLaunchApp(item.appId);
              } else if (item.filePath) {
                if (onOpenFile) onOpenFile(item.filePath);
                else {
                  onLaunchApp(
                    item.kind === 'folder' ? 'com.toolbox.files' : 'com.toolbox.text',
                    { filePath: item.filePath },
                  );
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (item.appId) onLaunchApp(item.appId);
                else if (item.filePath) {
                  if (onOpenFile) onOpenFile(item.filePath);
                  else {
                    onLaunchApp(
                      item.kind === 'folder' ? 'com.toolbox.files' : 'com.toolbox.text',
                      { filePath: item.filePath },
                    );
                  }
                }
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelectedKey(item.key);
              if (item.appId) onShortcutContextMenu(e, item.appId);
            }}
          >
            <span className="tb-desktop-item-icon">
              {item.appIcon ? (
                <AppIconView icon={item.appIcon} size={20} />
              ) : (
                <Icon name={item.icon} size={20} />
              )}
            </span>
            <span className="tb-desktop-item-label">{item.label}</span>
          </button>
        );
      })}
    </main>
  );
}
