import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from 'react';
import { FileTypeIcon, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import {
  PERMANENT_DOCK_APP_ID,
  type DockPosition,
  type DockSize,
} from '@kernel/settings/settings-service';
import { basename } from '@kernel/vfs/path';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import {
  getDockDragKind,
  hasDockDragPayload,
  parseDockDropPayload,
  setDockDragData,
  subscribeDockPointerHover,
} from './dock-dnd';
import { recordWindowThumbnailRect } from './window-motion';
import { useStoreSelector } from './useStore';

export interface DockProps {
  kernel: ToolboxKernel;
  appsById: Map<string, AppManifest>;
  position?: DockPosition;
  size?: DockSize;
  autoHide?: boolean;
  onLaunchApp: (appId: string) => void;
  onOpenFolder?: (folderPath: string) => void;
  onDockContextMenu: (event: MouseEvent, appId: string) => void;
  onDockFolderContextMenu?: (event: MouseEvent, folderPath: string) => void;
  onTrashContextMenu?: (event: MouseEvent) => void;
  onDropAppOnTrash?: (appId: string) => void;
  onReorderPinned?: (fromId: string, toId: string) => void;
  onOpenTrash?: () => void;
}

function folderLabel(path: string): string {
  if (path === '/home') return 'Home';
  if (path === '/') return 'Root';
  if (path === '/Online') return 'Online';
  if (path === 'linux:/') return 'Linux';
  return basename(path) || path;
}

const DRAG_OUT_REMOVE_THRESHOLD_PX = 58;

export const Dock = memo(function Dock({
  kernel,
  appsById,
  position,
  size,
  autoHide,
  onLaunchApp,
  onOpenFolder,
  onDockContextMenu,
  onDockFolderContextMenu,
  onTrashContextMenu,
  onDropAppOnTrash,
  onOpenTrash,
}: DockProps) {
  const pinnedApps = useStoreSelector(kernel.settings.store, (s) => s.pinnedApps);
  const pinnedFolders = useStoreSelector(kernel.settings.store, (s) => s.pinnedFolders);
  const settingsDockPos = useStoreSelector(kernel.settings.store, (s) => s.dockPosition);
  const settingsDockSize = useStoreSelector(kernel.settings.store, (s) => s.dockSize);
  const settingsDockAutoHide = useStoreSelector(kernel.settings.store, (s) => s.dockAutoHide);
  const dockMagnification = useStoreSelector(kernel.settings.store, (s) => s.dockMagnification);
  const activeWorkspaceId = useStoreSelector(kernel.workspaces.store, (s) => s.activeWorkspaceId);
  const focusedWindowId = useStoreSelector(kernel.windows.store, (s) => s.focusedWindowId);
  const windowsMap = useStoreSelector(kernel.windows.store, (s) => s.windows);

  const navRef = useRef<HTMLElement>(null);
  const hideSourceRafRef = useRef<number | null>(null);
  const prevPositionsRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const flipCleanupTimersRef = useRef<Map<HTMLElement, number>>(new Map());
  const [draggedItem, setDraggedItem] = useState<{
    kind: 'app' | 'folder';
    id: string;
    isPinned: boolean;
  } | null>(null);
  const [dragSourceHidden, setDragSourceHidden] = useState(false);
  const [dropSlot, setDropSlot] = useState<{
    kind: 'app' | 'folder';
    index: number;
    fromDock: boolean;
    entering: boolean;
  } | null>(null);
  const [dockDropReady, setDockDropReady] = useState(false);

  const resolvedPos = position ?? settingsDockPos;
  const resolvedSize = size ?? settingsDockSize;
  const resolvedAutoHide = autoHide ?? settingsDockAutoHide;
  const isVertical = resolvedPos === 'left' || resolvedPos === 'right';
  const reduceMotion = useStoreSelector(kernel.settings.store, (s) => s.reduceMotion);

  const { windowsByApp, runningUnpinned, minimizedWindows } = useMemo(() => {
    const byApp = new Map<string, Array<(typeof windowsMap)[string]>>();
    const pinnedSet = new Set(pinnedApps);
    const unpinned: string[] = [];
    const minimized: Array<(typeof windowsMap)[string]> = [];
    for (const w of Object.values(windowsMap)) {
      if (w.workspaceId !== activeWorkspaceId) continue;
      if (w.state === 'minimized') minimized.push(w);
      let list = byApp.get(w.appId);
      if (!list) {
        list = [];
        byApp.set(w.appId, list);
        if (!pinnedSet.has(w.appId)) unpinned.push(w.appId);
      }
      list.push(w);
    }
    return { windowsByApp: byApp, runningUnpinned: unpinned, minimizedWindows: minimized };
  }, [windowsMap, activeWorkspaceId, pinnedApps]);

  const clearDragState = useCallback(() => {
    if (hideSourceRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(hideSourceRafRef.current);
      hideSourceRafRef.current = null;
    }
    setDraggedItem(null);
    setDragSourceHidden(false);
    setDropSlot(null);
    setDockDropReady(false);
  }, []);

  useEffect(() => {
    const timers = flipCleanupTimersRef.current;
    return () => {
      if (hideSourceRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(hideSourceRafRef.current);
      }
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  /**
   * Computes the exact insertion slot index (0..N) within the pinned apps or pinned folders
   * region using layout offsets (immune to FLIP CSS transforms so hovering never jitters).
   */
  const computeSlotIndex = useCallback(
    (kind: 'app' | 'folder', clientX: number, clientY: number): number => {
      const nav = navRef.current;
      const fallbackLen = kind === 'app' ? pinnedApps.length : pinnedFolders.length;
      if (!nav || (clientX === 0 && clientY === 0)) return fallbackLen;
      const navRect = nav.getBoundingClientRect();
      const buttons = Array.from(
        nav.querySelectorAll<HTMLElement>(
          `[data-dock-slot-kind="${kind}"]:not(.is-drag-hidden)`,
        ),
      );
      if (buttons.length === 0) return 0;
      const pointer = isVertical ? clientY : clientX;
      let idx = 0;
      for (const el of buttons) {
        const useOffsets = el.offsetWidth > 0 || el.offsetHeight > 0;
        const mid = useOffsets
          ? isVertical
            ? navRect.top + el.offsetTop + el.offsetHeight / 2
            : navRect.left + el.offsetLeft + el.offsetWidth / 2
          : (() => {
              const rect = el.getBoundingClientRect();
              return isVertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
            })();
        if (pointer >= mid) idx++;
        else break;
      }
      return idx;
    },
    [isVertical, pinnedApps.length, pinnedFolders.length],
  );

  // Listen for DesktopSurface pointer-drag hovers & drops so Desktop icons/folders also open a live gap
  useEffect(() => {
    return subscribeDockPointerHover((detail) => {
      if (detail.dropPayload) {
        const kind = detail.dropPayload.kind;
        const idx =
          typeof detail.clientX === 'number' && typeof detail.clientY === 'number'
            ? computeSlotIndex(kind, detail.clientX, detail.clientY)
            : kind === 'app'
              ? pinnedApps.length
              : pinnedFolders.length;
        if (detail.dropPayload.kind === 'app' && appsById.has(detail.dropPayload.appId)) {
          kernel.settings.insertPinnedAppAtIndex(detail.dropPayload.appId, idx);
        } else if (detail.dropPayload.kind === 'folder') {
          kernel.settings.pinFolderToDockAtIndex(detail.dropPayload.path, idx);
        }
        setDropSlot(null);
        setDockDropReady(false);
        return;
      }
      if (!detail.active || !detail.kind) {
        setDropSlot(null);
        setDockDropReady(false);
        return;
      }
      const idx = computeSlotIndex(detail.kind, detail.clientX ?? 0, detail.clientY ?? 0);
      setDockDropReady(true);
      setDropSlot((prev) => {
        if (prev && prev.kind === detail.kind && prev.index === idx && !prev.fromDock) {
          return prev;
        }
        const entering = !prev || prev.kind !== detail.kind;
        return { kind: detail.kind!, index: idx, fromDock: false, entering };
      });
    });
  }, [appsById, computeSlotIndex, kernel.settings, pinnedApps.length, pinnedFolders.length]);

  const isPulledFarFromDock = (e: DragEvent<HTMLElement>): boolean => {
    const rect = navRef.current?.getBoundingClientRect();
    if (!rect || (e.clientX === 0 && e.clientY === 0)) return false;
    const dx = Math.max(rect.left - e.clientX, 0, e.clientX - rect.right);
    const dy = Math.max(rect.top - e.clientY, 0, e.clientY - rect.bottom);
    return Math.hypot(dx, dy) >= DRAG_OUT_REMOVE_THRESHOLD_PX;
  };

  const handleDockDragOver = (e: DragEvent<HTMLElement>) => {
    const incomingKind = draggedItem?.kind ?? getDockDragKind(e.dataTransfer);
    if (!incomingKind && !hasDockDragPayload(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = draggedItem ? 'move' : 'copy';
    if (!dockDropReady) setDockDropReady(true);
    const kind = incomingKind ?? 'app';
    const nextIdx = computeSlotIndex(kind, e.clientX, e.clientY);
    const fromDock = Boolean(draggedItem && draggedItem.isPinned);
    setDropSlot((prev) => {
      if (prev && prev.kind === kind && prev.index === nextIdx && prev.fromDock === fromDock) {
        return prev;
      }
      const entering = !fromDock && (!prev || prev.kind !== kind);
      return { kind, index: nextIdx, fromDock, entering };
    });
  };

  const handleDockDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const payload = parseDockDropPayload(e.dataTransfer);
    const currentSlot = dropSlot;
    clearDragState();
    if (!payload) return;

    if (payload.kind === 'app') {
      if (appsById.has(payload.appId)) {
        const idx =
          currentSlot?.kind === 'app'
            ? currentSlot.index
            : computeSlotIndex('app', e.clientX, e.clientY);
        kernel.settings.insertPinnedAppAtIndex(payload.appId, idx);
      }
    } else if (payload.kind === 'folder') {
      const idx =
        currentSlot?.kind === 'folder'
          ? currentSlot.index
          : computeSlotIndex('folder', e.clientX, e.clientY);
      kernel.settings.pinFolderToDockAtIndex(payload.path, idx);
    }
  };

  const scheduleHideDragSource = () => {
    if (typeof requestAnimationFrame === 'function') {
      hideSourceRafRef.current = requestAnimationFrame(() => {
        hideSourceRafRef.current = null;
        setDragSourceHidden(true);
      });
    } else {
      setDragSourceHidden(true);
    }
  };

  const iconSize = resolvedSize === 'sm' ? 16 : resolvedSize === 'lg' ? 21 : 18;
  const folderIconSize = resolvedSize === 'sm' ? 26 : resolvedSize === 'lg' ? 36 : 31;

  const renderGap = (kind: 'app' | 'folder', entering: boolean) => (
    <div
      key={`gap:${kind}`}
      className={`tb-dock-gap ${entering ? 'is-entering' : ''}`.trim()}
      data-dock-gap={kind}
      aria-hidden="true"
    />
  );

  const renderDockApp = (appId: string, isPinned: boolean) => {
    const app = appsById.get(appId);
    if (!app) return null;
    const windowsForApp = windowsByApp.get(appId) ?? [];
    const isFocused = windowsForApp.some((w) => w.id === focusedWindowId);
    const allMinimized =
      windowsForApp.length > 0 && windowsForApp.every((w) => w.state === 'minimized');
    const isBeingDragged =
      draggedItem?.kind === 'app' && draggedItem.id === appId && dragSourceHidden;

    const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
      if (windowsForApp.length === 0) {
        onLaunchApp(appId);
        return;
      }
      if (allMinimized) {
        const latest = windowsForApp[windowsForApp.length - 1];
        if (latest) {
          recordWindowThumbnailRect(latest.id, e.currentTarget.getBoundingClientRect());
          kernel.windows.focusWindow(latest.id);
        }
        return;
      }
      if (isFocused && focusedWindowId) {
        kernel.windows.minimizeWindow(focusedWindowId);
        return;
      }
      const visible = windowsForApp.filter((w) => w.state !== 'minimized');
      const top = visible[visible.length - 1] || windowsForApp[0];
      if (top) kernel.windows.focusWindow(top.id);
    };

    const handleDragStart = (e: DragEvent<HTMLButtonElement>) => {
      const startIndex = pinnedApps.indexOf(appId);
      setDraggedItem({ kind: 'app', id: appId, isPinned });
      if (isPinned && startIndex !== -1) {
        setDropSlot({ kind: 'app', index: startIndex, fromDock: true, entering: false });
      }
      setDockDragData(e, { kind: 'app', appId });
      scheduleHideDragSource();
    };

    const handleDragEnd = (e: DragEvent<HTMLButtonElement>) => {
      if (isPinned && appId !== PERMANENT_DOCK_APP_ID && isPulledFarFromDock(e)) {
        kernel.settings.unpinFromDock(appId);
      }
      clearDragState();
    };

    return (
      <button
        key={appId}
        type="button"
        draggable
        data-dock-item-key={`app:${appId}`}
        data-dock-slot-kind={isPinned ? 'app' : undefined}
        className={`tb-dock-item ${isFocused ? 'is-focused' : ''} ${allMinimized ? 'is-minimized' : ''} ${isBeingDragged ? 'is-drag-hidden' : ''}`.trim()}
        aria-label={app.name}
        data-tooltip={app.name}
        onClick={handleClick}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDockContextMenu(e, appId);
        }}
      >
        <AppIconView appId={app.id} icon={app.icon} size={iconSize} />
        {windowsForApp.length > 0 ? <span className="tb-dock-indicator" aria-hidden="true" /> : null}
      </button>
    );
  };

  const renderDockFolder = (folderPath: string) => {
    const label = folderLabel(folderPath);
    const itemKey = `folder:${folderPath}`;
    const isBeingDragged =
      draggedItem?.kind === 'folder' && draggedItem.id === folderPath && dragSourceHidden;

    return (
      <button
        key={itemKey}
        type="button"
        draggable
        data-dock-item-key={itemKey}
        data-dock-slot-kind="folder"
        className={`tb-dock-item tb-dock-folder ${isBeingDragged ? 'is-drag-hidden' : ''}`.trim()}
        aria-label={`${label} folder`}
        data-tooltip={label}
        onClick={() => onOpenFolder?.(folderPath)}
        onDragStart={(e) => {
          const startIndex = pinnedFolders.indexOf(folderPath);
          setDraggedItem({ kind: 'folder', id: folderPath, isPinned: true });
          if (startIndex !== -1) {
            setDropSlot({ kind: 'folder', index: startIndex, fromDock: true, entering: false });
          }
          setDockDragData(e, { kind: 'folder', path: folderPath, name: label });
          scheduleHideDragSource();
        }}
        onDragEnd={(e) => {
          if (isPulledFarFromDock(e)) {
            kernel.settings.unpinFolderFromDock(folderPath);
          }
          clearDragState();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDockFolderContextMenu?.(e, folderPath);
        }}
      >
        <FileTypeIcon name={label} path={folderPath} kind="directory" size={folderIconSize} />
      </button>
    );
  };

  // Build pinned apps/folders WITHOUT ever unmounting the dragged DOM node (keeps HTML5 drag alive!)
  const visiblePinnedApps = pinnedApps.filter((id) => appsById.has(id));
  const hiddenAppId =
    draggedItem?.kind === 'app' && draggedItem.isPinned && dragSourceHidden ? draggedItem.id : null;
  const visibleAppCount = hiddenAppId
    ? Math.max(0, visiblePinnedApps.length - 1)
    : visiblePinnedApps.length;

  const hiddenFolderPath =
    draggedItem?.kind === 'folder' && draggedItem.isPinned && dragSourceHidden
      ? draggedItem.id
      : null;
  const visibleFolderCount = hiddenFolderPath
    ? Math.max(0, pinnedFolders.length - 1)
    : pinnedFolders.length;

  const appGapIndex =
    dropSlot?.kind === 'app'
      ? Math.max(0, Math.min(visibleAppCount, dropSlot.index))
      : null;
  const folderGapIndex =
    dropSlot?.kind === 'folder'
      ? Math.max(0, Math.min(visibleFolderCount, dropSlot.index))
      : null;

  // Smooth macOS-style FLIP animation whenever Dock items part, shift across a gap, or close up
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const items = Array.from(
      nav.querySelectorAll<HTMLElement>('[data-dock-item-key]:not(.is-drag-hidden)'),
    );
    const nextPositions = new Map<string, { left: number; top: number }>();
    const moved: Array<{ el: HTMLElement; dx: number; dy: number }> = [];

    for (const el of items) {
      const key = el.dataset.dockItemKey;
      if (!key) continue;
      // Measure true resting layout position relative to viewport without active FLIP offset
      const prevTransform = el.style.transform;
      const prevTransition = el.style.transition;
      if (el.dataset.dockFlipping === 'true') {
        el.style.transition = 'none';
        el.style.transform = '';
      }
      const rect = el.getBoundingClientRect();
      nextPositions.set(key, { left: rect.left, top: rect.top });
      const prev = prevPositionsRef.current.get(key);
      if (el.dataset.dockFlipping === 'true') {
        el.style.transform = prevTransform;
        el.style.transition = prevTransition;
      }
      if (!reduceMotion && prev) {
        const dx = prev.left - rect.left;
        const dy = prev.top - rect.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          moved.push({ el, dx, dy });
        }
      }
    }

    prevPositionsRef.current = nextPositions;

    if (moved.length === 0) return;

    for (const { el, dx, dy } of moved) {
      const existingTimer = flipCleanupTimersRef.current.get(el);
      if (existingTimer) window.clearTimeout(existingTimer);
      el.dataset.dockFlipping = 'true';
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    }

    // Commit inverted positions in one single batched reflow before playing smooth spring glide
    void nav.offsetWidth;

    for (const { el } of moved) {
      el.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
      const timer = window.setTimeout(() => {
        el.style.transition = '';
        el.style.transform = '';
        delete el.dataset.dockFlipping;
        flipCleanupTimersRef.current.delete(el);
      }, 260);
      flipCleanupTimersRef.current.set(el, timer);
    }
  }, [
    appGapIndex,
    folderGapIndex,
    pinnedApps,
    pinnedFolders,
    hiddenAppId,
    hiddenFolderPath,
    reduceMotion,
    resolvedPos,
    resolvedSize,
  ]);

  return (
    <div
      className={`tb-dock-wrap tb-dock-wrap--pos-${resolvedPos} ${resolvedAutoHide ? 'is-autohide' : ''}`.trim()}
    >
      <nav
        ref={navRef}
        data-dock-dropzone="true"
        className={`tb-dock tb-dock--size-${resolvedSize} ${dockDropReady ? 'is-drop-ready' : ''}`.trim()}
        data-magnify={dockMagnification ? 'true' : 'false'}
        aria-label="Application Dock"
        onDragOver={handleDockDragOver}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDockDropReady(false);
            // Collapse gap when leaving the Dock (except permanent Files which cannot be removed)
            if (!(draggedItem?.kind === 'app' && draggedItem.id === PERMANENT_DOCK_APP_ID)) {
              setDropSlot(null);
            }
          }
        }}
        onDrop={handleDockDrop}
      >
        {(() => {
          let visibleIdx = 0;
          return visiblePinnedApps.map((id) => {
            const isHidden = id === hiddenAppId;
            const slotBefore = !isHidden && appGapIndex === visibleIdx;
            if (!isHidden) visibleIdx++;
            return (
              <Fragment key={id}>
                {slotBefore ? renderGap('app', Boolean(dropSlot?.entering)) : null}
                {renderDockApp(id, true)}
              </Fragment>
            );
          });
        })()}
        {appGapIndex === visibleAppCount
          ? renderGap('app', Boolean(dropSlot?.entering))
          : null}

        {runningUnpinned.length > 0 ? (
          <>
            <div className="tb-dock-sep" data-dock-item-key="sep:running" />
            {runningUnpinned.map((id) => renderDockApp(id, false))}
          </>
        ) : null}

        {minimizedWindows.length > 0 ? (() => {
          const minIconSize = resolvedSize === 'sm' ? 14 : resolvedSize === 'lg' ? 18 : 15;
          return (
            <>
              <div className="tb-dock-sep" data-dock-item-key="sep:min" />
              {minimizedWindows.map((win) => {
                const app = appsById.get(win.appId);
                return (
                  <button
                    key={`min:${win.id}`}
                    type="button"
                    data-dock-item-key={`min:${win.id}`}
                    data-minimized-window-id={win.id}
                    className="tb-dock-item tb-dock-minimized-win"
                    aria-label={`Restore ${win.title}`}
                    data-tooltip={win.title}
                    onClick={(e) => {
                      recordWindowThumbnailRect(win.id, e.currentTarget.getBoundingClientRect());
                      kernel.windows.focusWindow(win.id);
                    }}
                  >
                    {app ? (
                      <AppIconView appId={app.id} icon={app.icon} size={minIconSize} />
                    ) : (
                      <Icon name="restore" size={minIconSize} />
                    )}
                    <span className="tb-dock-min-badge" aria-hidden="true" />
                  </button>
                );
              })}
            </>
          );
        })() : null}

        <div className="tb-dock-sep" data-dock-item-key="sep:folders" />

        {(() => {
          let visibleIdx = 0;
          return pinnedFolders.map((folderPath) => {
            const isHidden = folderPath === hiddenFolderPath;
            const slotBefore = !isHidden && folderGapIndex === visibleIdx;
            if (!isHidden) visibleIdx++;
            return (
              <Fragment key={`folder-slot:${folderPath}`}>
                {slotBefore ? renderGap('folder', Boolean(dropSlot?.entering)) : null}
                {renderDockFolder(folderPath)}
              </Fragment>
            );
          });
        })()}
        {folderGapIndex === visibleFolderCount
          ? renderGap('folder', Boolean(dropSlot?.entering))
          : null}

        <button
          type="button"
          data-dock-item-key="system:trash"
          className="tb-dock-item"
          aria-label="Trash"
          data-tooltip="Trash"
          onClick={() => onOpenTrash?.()}
          onDragOver={(e) => {
            if (onDropAppOnTrash && getDockDragKind(e.dataTransfer) === 'app') {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onDrop={(e) => {
            if (!onDropAppOnTrash) return;
            const payload = parseDockDropPayload(e.dataTransfer);
            if (payload?.kind === 'app') {
              e.preventDefault();
              e.stopPropagation();
              clearDragState();
              onDropAppOnTrash(payload.appId);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTrashContextMenu?.(e);
          }}
        >
          <Icon name="trash" size={iconSize} />
        </button>
      </nav>
    </div>
  );
});
