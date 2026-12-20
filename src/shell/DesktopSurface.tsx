import { memo, useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { FileTypeIcon } from '@design/index';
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
  usesLightLabels?: boolean;
  showDesktopIcons?: boolean;
  onLaunchApp: (appId: string, openArgs?: { filePath?: string }) => void;
  onOpenFile?: (filePath: string) => void;
  onDesktopContextMenu: (event: MouseEvent) => void;
  onShortcutContextMenu: (event: MouseEvent, appId: string) => void;
  onFileContextMenu?: (event: MouseEvent, stat: VfsStat) => void;
}

interface DesktopItem {
  key: string;
  label: string;
  appIcon?: AppIcon;
  appId?: string;
  filePath?: string;
  stat?: VfsStat;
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

export const DesktopSurface = memo(function DesktopSurface({
  kernel,
  appsById,
  usesLightLabels = false,
  showDesktopIcons,
  onLaunchApp,
  onOpenFile,
  onDesktopContextMenu,
  onShortcutContextMenu,
  onFileContextMenu,
}: DesktopSurfaceProps) {
  const settings = useStore(kernel.settings.store);
  const iconsVisible = showDesktopIcons ?? settings.showDesktopIcons;
  const wsState = useStore(kernel.workspaces.store);
  const viewport = kernel.windows.store.getState().viewport;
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
      appIcon: app.icon,
      appId: app.id,
      kind: 'app',
    });
  }
  for (const node of desktopFiles) {
    items.push({
      key: `vfs:${node.path}`,
      label: node.name,
      filePath: node.path,
      stat: node,
      kind: node.kind === 'directory' ? 'folder' : 'file',
    });
  }

  const clampDesktopPos = (rawX: number, rawY: number): DesktopPosition => {
    const vp = kernel.windows.store.getState().viewport;
    const maxX = Math.max(MARGIN, vp.width - CELL_W);
    const maxY = Math.max(MARGIN, vp.height - 104 - CELL_H);
    return {
      x: Math.min(Math.max(8, Math.round(rawX)), maxX),
      y: Math.min(Math.max(8, Math.round(rawY)), maxY),
    };
  };

  const handleDragPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: DesktopItem,
    pos: DesktopPosition,
  ) => {
    if (event.button !== 0) return;
    setSelectedKey(item.key);
    const btn = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;
    let lastPos: DesktopPosition = pos;
    let rafId = 0;

    const applyTransform = () => {
      rafId = 0;
      btn.style.transform = `translate3d(${lastPos.x}px, ${lastPos.y}px, 0)`;
    };

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        btn.classList.add('is-dragging');
      }
      lastPos = clampDesktopPos(pos.x + dx, pos.y + dy);
      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) rafId = requestAnimationFrame(applyTransform);
      } else {
        applyTransform();
      }
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      btn.classList.remove('is-dragging');
      if (moved) {
        const snapped = clampDesktopPos(
          MARGIN + Math.round((lastPos.x - MARGIN) / CELL_W) * CELL_W,
          MARGIN + Math.round((lastPos.y - MARGIN) / CELL_H) * CELL_H,
        );
        btn.style.transform = `translate3d(${snapped.x}px, ${snapped.y}px, 0)`;
        kernel.workspaces.setDesktopItemPosition(activeWs.id, item.key, snapped);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const handleOsFileDrop = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropActive(false);
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length === 0) return;
    const taskId = kernel.activity.startTask({
      appId: 'com.toolbox.files',
      appName: 'Desktop',
      title: `Importing ${files.length} ${files.length === 1 ? 'file' : 'files'} to Desktop`,
    });
    let written = 0;
    try {
      for (const file of files) {
        const buf = new Uint8Array(await file.arrayBuffer());
        await kernel.vfs.writeFile(`/home/Desktop/${file.name}`, buf, file.type || undefined);
        written++;
      }
      kernel.activity.completeTask(taskId, `/home/Desktop (${written} saved)`);
      kernel.notifications.push({
        appId: 'com.toolbox.files',
        appName: 'Desktop',
        title: `Saved ${written} ${written === 1 ? 'file' : 'files'} to Desktop`,
        body: '/home/Desktop',
        bypassRateLimit: true,
      });
    } catch (err) {
      kernel.activity.failTask(taskId, err instanceof Error ? err.message : 'Import failed');
    }
  };

  return (
    <main
      className={`tb-desktop-surface ${dropActive ? 'is-drop-target' : ''} ${usesLightLabels ? 'is-light-labels' : ''}`.trim()}
      aria-label="Desktop Workspace"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setSelectedKey(null);
          kernel.windows.clearFocus();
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
      {iconsVisible
        ? items.map((item, idx) => {
            const pos =
              activeWs.desktopPositions[item.key] ||
              defaultGridPosition(idx, viewport.height);
            return (
              <button
                key={item.key}
                type="button"
                className={`tb-desktop-item ${selectedKey === item.key ? 'is-selected' : ''}`.trim()}
                style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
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
                  else if (item.stat && onFileContextMenu) onFileContextMenu(e, item.stat);
                }}
              >
                <span className="tb-desktop-item-icon">
                  {item.appIcon ? (
                    <AppIconView icon={item.appIcon} size={20} />
                  ) : (
                    <FileTypeIcon
                      name={item.label}
                      kind={item.kind === 'folder' ? 'folder' : item.stat?.mimeType || 'file'}
                      size={28}
                    />
                  )}
                </span>
                <span className="tb-desktop-item-label">{item.label}</span>
              </button>
            );
          })
        : null}
    </main>
  );
});
