import { memo, useMemo, useState, type DragEvent, type MouseEvent } from 'react';
import { Icon } from '@design/icons';
import type { ToolboxKernel } from '@kernel/kernel';
import type { DockPosition, DockSize } from '@kernel/settings/settings-service';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import { useStoreSelector } from './useStore';

export interface DockProps {
  kernel: ToolboxKernel;
  appsById: Map<string, AppManifest>;
  launcherOpen: boolean;
  position?: DockPosition;
  size?: DockSize;
  autoHide?: boolean;
  onToggleLauncher: () => void;
  onLaunchApp: (appId: string) => void;
  onDockContextMenu: (event: MouseEvent, appId: string) => void;
  onReorderPinned?: (fromId: string, toId: string) => void;
  onOpenTrash?: () => void;
}

export const Dock = memo(function Dock({
  kernel,
  appsById,
  launcherOpen,
  position,
  size,
  autoHide,
  onToggleLauncher,
  onLaunchApp,
  onDockContextMenu,
  onReorderPinned,
  onOpenTrash,
}: DockProps) {
  const pinnedApps = useStoreSelector(kernel.settings.store, (s) => s.pinnedApps);
  const settingsDockPos = useStoreSelector(kernel.settings.store, (s) => s.dockPosition);
  const settingsDockSize = useStoreSelector(kernel.settings.store, (s) => s.dockSize);
  const settingsDockAutoHide = useStoreSelector(kernel.settings.store, (s) => s.dockAutoHide);
  const dockMagnification = useStoreSelector(kernel.settings.store, (s) => s.dockMagnification);
  const activeWorkspaceId = useStoreSelector(kernel.workspaces.store, (s) => s.activeWorkspaceId);
  const focusedWindowId = useStoreSelector(kernel.windows.store, (s) => s.focusedWindowId);
  const windowsMap = useStoreSelector(kernel.windows.store, (s) => s.windows);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const resolvedPos = position ?? settingsDockPos;
  const resolvedSize = size ?? settingsDockSize;
  const resolvedAutoHide = autoHide ?? settingsDockAutoHide;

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

  const reorder = (fromId: string, toId: string) => {
    if (onReorderPinned) onReorderPinned(fromId, toId);
    else kernel.settings.reorderPinnedApps(fromId, toId);
  };

  const renderDockApp = (appId: string, isPinned: boolean) => {
    const app = appsById.get(appId);
    if (!app) return null;
    const windowsForApp = windowsByApp.get(appId) ?? [];
    const isFocused = windowsForApp.some((w) => w.id === focusedWindowId);
    const allMinimized =
      windowsForApp.length > 0 && windowsForApp.every((w) => w.state === 'minimized');
    const iconSize = resolvedSize === 'sm' ? 16 : resolvedSize === 'lg' ? 21 : 18;

    const handleClick = () => {
      if (windowsForApp.length === 0) {
        onLaunchApp(appId);
        return;
      }
      if (allMinimized) {
        const latest = windowsForApp[windowsForApp.length - 1];
        if (latest) kernel.windows.focusWindow(latest.id);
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
      if (!isPinned) return;
      setDraggedId(appId);
      e.dataTransfer?.setData('text/plain', appId);
    };

    const handleDragOver = (e: DragEvent<HTMLButtonElement>) => {
      if (!isPinned || !draggedId || draggedId === appId) return;
      e.preventDefault();
      if (dragOverId !== appId) setDragOverId(appId);
    };

    const handleDrop = (e: DragEvent<HTMLButtonElement>) => {
      if (!isPinned) return;
      e.preventDefault();
      const sourceId = draggedId || e.dataTransfer?.getData('text/plain');
      if (sourceId && sourceId !== appId) {
        reorder(sourceId, appId);
      }
      setDraggedId(null);
      setDragOverId(null);
    };

    return (
      <button
        key={appId}
        type="button"
        draggable={isPinned}
        className={`tb-dock-item ${isFocused ? 'is-focused' : ''} ${allMinimized ? 'is-minimized' : ''} ${dragOverId === appId ? 'is-drop-target' : ''}`.trim()}
        aria-label={app.name}
        data-tooltip={app.name}
        onClick={handleClick}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragLeave={() => {
          if (dragOverId === appId) setDragOverId(null);
        }}
        onDrop={handleDrop}
        onDragEnd={() => {
          setDraggedId(null);
          setDragOverId(null);
        }}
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

  return (
    <div
      className={`tb-dock-wrap tb-dock-wrap--pos-${resolvedPos} ${resolvedAutoHide ? 'is-autohide' : ''}`.trim()}
    >
      <nav
        className={`tb-dock tb-dock--size-${resolvedSize}`}
        data-magnify={dockMagnification ? 'true' : 'false'}
        aria-label="Application Dock"
      >
        <button
          type="button"
          className={`tb-dock-item ${launcherOpen ? 'is-focused' : ''}`.trim()}
          aria-label="Application Launcher"
          aria-expanded={launcherOpen}
          data-tooltip="Applications"
          onClick={onToggleLauncher}
        >
          <AppIconView customId="launcher" size={resolvedSize === 'sm' ? 32 : resolvedSize === 'lg' ? 44 : 38} />
        </button>

        <div className="tb-dock-sep" />

        {pinnedApps.map((id) => renderDockApp(id, true))}

        {runningUnpinned.length > 0 ? (
          <>
            <div className="tb-dock-sep" />
            {runningUnpinned.map((id) => renderDockApp(id, false))}
          </>
        ) : null}

        {minimizedWindows.length > 0 ? (() => {
          const iconSize = resolvedSize === 'sm' ? 14 : resolvedSize === 'lg' ? 18 : 15;
          return (
            <>
              <div className="tb-dock-sep" />
              {minimizedWindows.map((win) => {
                const app = appsById.get(win.appId);
                return (
                  <button
                    key={`min:${win.id}`}
                    type="button"
                    className="tb-dock-item tb-dock-minimized-win"
                    aria-label={`Restore ${win.title}`}
                    data-tooltip={win.title}
                    onClick={() => kernel.windows.focusWindow(win.id)}
                  >
                    {app ? (
                      <AppIconView appId={app.id} icon={app.icon} size={iconSize} />
                    ) : (
                      <Icon name="restore" size={iconSize} />
                    )}
                    <span className="tb-dock-min-badge" aria-hidden="true" />
                  </button>
                );
              })}
            </>
          );
        })() : null}

        <div className="tb-dock-sep" />

        <button
          type="button"
          className="tb-dock-item"
          aria-label="Trash"
          data-tooltip="Trash"
          onClick={() => onOpenTrash?.()}
        >
          <Icon name="trash" size={resolvedSize === 'sm' ? 16 : resolvedSize === 'lg' ? 21 : 18} />
        </button>
      </nav>
    </div>
  );
});
