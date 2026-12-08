import type { MouseEvent } from 'react';
import { Icon } from '@design/icons';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';

export interface DockProps {
  kernel: ToolboxKernel;
  appsById: Map<string, AppManifest>;
  launcherOpen: boolean;
  onToggleLauncher: () => void;
  onLaunchApp: (appId: string) => void;
  onDockContextMenu: (event: MouseEvent, appId: string) => void;
}

export function Dock({
  kernel,
  appsById,
  launcherOpen,
  onToggleLauncher,
  onLaunchApp,
  onDockContextMenu,
}: DockProps) {
  const settings = useStore(kernel.settings.store);
  const winState = useStore(kernel.windows.store);
  const wsState = useStore(kernel.workspaces.store);

  const activeWindows = Object.values(winState.windows).filter(
    (w) => w.workspaceId === wsState.activeWorkspaceId,
  );
  const pinnedSet = new Set(settings.pinnedApps);
  const runningUnpinned = [...new Set(activeWindows.map((w) => w.appId))].filter(
    (id) => !pinnedSet.has(id),
  );

  const renderDockApp = (appId: string) => {
    const app = appsById.get(appId);
    if (!app) return null;
    const windowsForApp = activeWindows.filter((w) => w.appId === appId);
    const isFocused = windowsForApp.some((w) => w.id === winState.focusedWindowId);
    const allMinimized =
      windowsForApp.length > 0 && windowsForApp.every((w) => w.state === 'minimized');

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
      if (isFocused && winState.focusedWindowId) {
        kernel.windows.minimizeWindow(winState.focusedWindowId);
        return;
      }
      const visible = windowsForApp.filter((w) => w.state !== 'minimized');
      const top = visible[visible.length - 1] || windowsForApp[0];
      if (top) kernel.windows.focusWindow(top.id);
    };

    return (
      <button
        key={appId}
        type="button"
        className={`tb-dock-item ${isFocused ? 'is-focused' : ''} ${allMinimized ? 'is-minimized' : ''}`.trim()}
        aria-label={app.name}
        title={`${app.name}${windowsForApp.length ? ` (${windowsForApp.length} open)` : ''}`}
        onClick={handleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDockContextMenu(e, appId);
        }}
      >
        <AppIconView icon={app.icon} size={18} />
        {windowsForApp.length > 0 ? <span className="tb-dock-indicator" aria-hidden="true" /> : null}
      </button>
    );
  };

  return (
    <div className="tb-dock-wrap">
      <nav className="tb-dock" aria-label="Application Dock">
        <button
          type="button"
          className={`tb-dock-item ${launcherOpen ? 'is-focused' : ''}`.trim()}
          aria-label="Application Launcher"
          aria-expanded={launcherOpen}
          title="Applications (Ctrl+K)"
          onClick={onToggleLauncher}
        >
          <Icon name="grid" size={18} />
        </button>

        <div className="tb-dock-sep" />

        {settings.pinnedApps.map((id) => renderDockApp(id))}

        {runningUnpinned.length > 0 ? (
          <>
            <div className="tb-dock-sep" />
            {runningUnpinned.map((id) => renderDockApp(id))}
          </>
        ) : null}
      </nav>
    </div>
  );
}
