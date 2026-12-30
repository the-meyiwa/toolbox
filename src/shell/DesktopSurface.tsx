import { memo, useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { FileTypeIcon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { DesktopPosition } from '@kernel/workspace-manager/workspace-manager';
import type { VfsStat } from '@kernel/vfs/types';
import type { AppIcon, AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import { dispatchDockPointerHover } from './dock-dnd';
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
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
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
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(item.key)) next.delete(item.key);
        else next.add(item.key);
        return next;
      });
    } else if (!selectedKeys.has(item.key)) {
      setSelectedKeys(new Set([item.key]));
    }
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

    const canPinToDock = item.kind === 'app' || item.kind === 'folder';
    let overDock = false;

    const getDockElement = () =>
      document.querySelector<HTMLElement>('[data-dock-dropzone="true"]');

    const isPointOverDock = (x: number, y: number): boolean => {
      const dockEl = getDockElement();
      if (!dockEl) return false;
      const rect = dockEl.getBoundingClientRect();
      return x >= rect.left - 10 && x <= rect.right + 10 && y >= rect.top - 10 && y <= rect.bottom + 10;
    };

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        btn.classList.add('is-dragging');
      }
      if (canPinToDock) {
        const nextOverDock = isPointOverDock(moveEv.clientX, moveEv.clientY);
        const dockKind: 'app' | 'folder' = item.kind === 'app' ? 'app' : 'folder';
        if (nextOverDock) {
          dispatchDockPointerHover({
            active: true,
            kind: dockKind,
            clientX: moveEv.clientX,
            clientY: moveEv.clientY,
          });
        } else if (overDock) {
          dispatchDockPointerHover({ active: false });
        }
        if (nextOverDock !== overDock) {
          overDock = nextOverDock;
          const dockEl = getDockElement();
          if (dockEl) {
            if (overDock) dockEl.setAttribute('data-desktop-drag-over', 'true');
            else dockEl.removeAttribute('data-desktop-drag-over');
          }
        }
      }
      lastPos = clampDesktopPos(pos.x + dx, pos.y + dy);
      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) rafId = requestAnimationFrame(applyTransform);
      } else {
        applyTransform();
      }
    };

    const finishDrag = (upEv: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      const dockEl = getDockElement();
      dockEl?.removeAttribute('data-desktop-drag-over');
      btn.classList.remove('is-dragging');
      if (moved) {
        if (canPinToDock && isPointOverDock(upEv.clientX, upEv.clientY)) {
          // Pin Apps and Folders ONLY into the Dock at the open gap slot, keeping the Desktop icon in place like macOS
          if (item.kind === 'app' && item.appId) {
            dispatchDockPointerHover({
              active: false,
              clientX: upEv.clientX,
              clientY: upEv.clientY,
              dropPayload: { kind: 'app', appId: item.appId },
            });
          } else if (item.kind === 'folder' && item.filePath) {
            dispatchDockPointerHover({
              active: false,
              clientX: upEv.clientX,
              clientY: upEv.clientY,
              dropPayload: { kind: 'folder', path: item.filePath, name: item.label },
            });
          }
          btn.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
          return;
        }
        if (overDock) {
          dispatchDockPointerHover({ active: false });
        }
        // Keep the user's exact drop position (no forced auto-rearrange).
        const finalPos = clampDesktopPos(lastPos.x, lastPos.y);
        btn.style.transform = `translate3d(${finalPos.x}px, ${finalPos.y}px, 0)`;
        kernel.workspaces.setDesktopItemPosition(activeWs.id, item.key, finalPos);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const handleSurfacePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    setSelectedKeys(new Set());
    kernel.windows.clearFocus();

    const surfaceRect = event.currentTarget.getBoundingClientRect();
    const startX = event.clientX - surfaceRect.left;
    const startY = event.clientY - surfaceRect.top;
    let dragging = false;

    const onMove = (moveEv: PointerEvent) => {
      const curX = moveEv.clientX - surfaceRect.left;
      const curY = moveEv.clientY - surfaceRect.top;
      if (!dragging && Math.hypot(curX - startX, curY - startY) < 6) return;
      dragging = true;
      const rx = Math.min(startX, curX);
      const ry = Math.min(startY, curY);
      const rw = Math.abs(curX - startX);
      const rh = Math.abs(curY - startY);
      setMarquee({ x: rx, y: ry, w: rw, h: rh });

      const hits = new Set<string>();
      items.forEach((item, idx) => {
        const p =
          activeWs.desktopPositions[item.key] ||
          defaultGridPosition(idx, viewport.height);
        const intersects =
          p.x < rx + rw &&
          p.x + CELL_W > rx &&
          p.y < ry + rh &&
          p.y + CELL_H > ry;
        if (intersects) hits.add(item.key);
      });
      setSelectedKeys(hits);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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
      onPointerDown={handleSurfacePointerDown}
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
      {marquee ? (
        <div
          className="tb-desktop-marquee"
          aria-hidden="true"
          style={{
            transform: `translate3d(${marquee.x}px, ${marquee.y}px, 0)`,
            width: marquee.w,
            height: marquee.h,
          }}
        />
      ) : null}
      {iconsVisible
        ? items.map((item, idx) => {
            const pos =
              activeWs.desktopPositions[item.key] ||
              defaultGridPosition(idx, viewport.height);
            return (
              <button
                key={item.key}
                type="button"
                className={`tb-desktop-item ${selectedKeys.has(item.key) ? 'is-selected' : ''}`.trim()}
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
                  if (!selectedKeys.has(item.key)) setSelectedKeys(new Set([item.key]));
                  if (item.appId) onShortcutContextMenu(e, item.appId);
                  else if (item.stat && onFileContextMenu) onFileContextMenu(e, item.stat);
                }}
              >
                <span className="tb-desktop-item-icon">
                  {item.appIcon ? (
                    <AppIconView appId={item.appId} icon={item.appIcon} size={20} />
                  ) : (
                    <FileTypeIcon
                      name={item.label}
                      path={item.filePath}
                      kind={item.kind === 'folder' ? 'folder' : item.stat?.mimeType || 'file'}
                      folderState={selectedKeys.has(item.key) ? 'selected' : 'closed'}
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
