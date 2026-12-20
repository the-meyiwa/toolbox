import { memo, useEffect, useState, type MouseEvent } from 'react';
import { Icon } from '@design/icons';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppManifest } from '@runtime/manifest';
import { useStore } from './useStore';

export interface TopBarProps {
  kernel: ToolboxKernel;
  appsById: Map<string, AppManifest>;
  systemMenuOpen: boolean;
  notifOpen: boolean;
  activityOpen?: boolean;
  onToggleSystemMenu: () => void;
  onToggleNotif: () => void;
  onToggleActivity?: () => void;
  onOpenLauncher: () => void;
  onOpenWorkspaceContext: (event: MouseEvent, workspaceId: string) => void;
  onLaunchApp?: (appId: string) => void;
  onCloseInstance?: (instanceId: string) => void;
  onOpenMissionControl?: () => void;
  onOpenExpose?: (appId: string) => void;
  onOpenStore?: () => void;
  onNewDesktopFolder?: () => void;
  onNewDesktopNote?: () => void;
  renameRequestWorkspaceId?: string | null;
  onRenameRequestHandled?: () => void;
}

type ActiveTopMenu = string | null;

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const TopBar = memo(function TopBar({
  kernel,
  appsById,
  systemMenuOpen,
  notifOpen,
  activityOpen = false,
  onToggleSystemMenu,
  onToggleNotif,
  onToggleActivity,
  onOpenLauncher,
  onOpenWorkspaceContext,
  onLaunchApp,
  onCloseInstance,
  onOpenMissionControl,
  onOpenExpose,
  onOpenStore,
  onNewDesktopFolder,
  onNewDesktopNote,
  renameRequestWorkspaceId,
  onRenameRequestHandled,
}: TopBarProps) {
  const wsState = useStore(kernel.workspaces.store);
  const winState = useStore(kernel.windows.store);
  const notifState = useStore(kernel.notifications.store);
  const usage = useStore(kernel.vfs.usageStore);
  const resolvedTheme = useStore(kernel.settings.resolvedThemeStore);
  const settings = useStore(kernel.settings.store);
  const auth = useStore(kernel.auth.store);
  const menuRegistryMap = useStore(kernel.menus.store);

  const [now, setNow] = useState(() => new Date());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [openMenu, setOpenMenu] = useState<ActiveTopMenu>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const focusedWindow = winState.focusedWindowId
    ? winState.windows[winState.focusedWindowId]
    : null;
  const focusedApp = focusedWindow ? appsById.get(focusedWindow.appId) : null;
  const appRegisteredMenus = focusedWindow ? menuRegistryMap[focusedWindow.instanceId] || [] : [];
  const appFileSection = appRegisteredMenus.find((s) => s.id === 'file');
  const appViewSection = appRegisteredMenus.find((s) => s.id === 'view');
  const extraAppSections = appRegisteredMenus.filter(
    (s) => s.id !== 'file' && s.id !== 'view' && s.id !== 'window',
  );

  const activeMenuKeys = focusedWindow && focusedApp
    ? ['file', ...extraAppSections.map((s) => `app:${s.id}`), 'view', 'window']
    : ['desktop', 'workspaces', 'store'];

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.tb-menubar')) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const idx = activeMenuKeys.indexOf(openMenu);
        if (idx >= 0 && activeMenuKeys.length > 1) {
          e.preventDefault();
          const nextIdx =
            e.key === 'ArrowRight'
              ? (idx + 1) % activeMenuKeys.length
              : (idx - 1 + activeMenuKeys.length) % activeMenuKeys.length;
          setOpenMenu(activeMenuKeys[nextIdx]!);
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenu, activeMenuKeys]);

  useEffect(() => {
    if (!renameRequestWorkspaceId) return;
    const target = wsState.workspaces.find((w) => w.id === renameRequestWorkspaceId);
    if (target) {
      setRenamingId(target.id);
      setRenameDraft(target.name);
    }
    onRenameRequestHandled?.();
  }, [renameRequestWorkspaceId, wsState.workspaces, onRenameRequestHandled]);

  const unreadCount = notifState.history.filter((n) => !n.read).length;

  const formattedClock = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !settings.clock24h,
  });

  const switchWs = (wsId: string) => {
    kernel.workspaces.switchWorkspace(wsId);
    kernel.windows.focusWorkspaceTop(wsId);
  };

  return (
    <header className="tb-topbar" aria-label="System Bar">
      <div className="tb-topbar-left">
        <button
          type="button"
          className="tb-topbar-brand"
          aria-expanded={systemMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setOpenMenu(null);
            onToggleSystemMenu();
          }}
          title="Toolbox System Menu"
        >
          <Icon name="toolbox" size={14} />
          <span>Toolbox</span>
        </button>

        <div className="tb-topbar-sep" />

        <span className="tb-topbar-active-app" title={focusedApp?.name || 'Desktop'}>
          {focusedApp ? focusedApp.shortName : 'Desktop'}
        </span>

        <div className="tb-menubar" role="menubar" aria-label="Application Menu">
          {focusedWindow && focusedApp ? (
            <>
              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'file'}
                  onClick={() => setOpenMenu((m) => (m === 'file' ? null : 'file'))}
                >
                  File
                </button>
                {openMenu === 'file' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    {appFileSection?.items.map((item) => (
                      <div key={item.id}>
                        {item.separator ? <div className="tb-menu-sep" /> : null}
                        <button
                          type="button"
                          role="menuitem"
                          className="tb-menu-item"
                          disabled={item.disabled}
                          onClick={() => {
                            kernel.menus.invokeAction(focusedWindow.instanceId, item.id);
                            setOpenMenu(null);
                          }}
                        >
                          <span>{item.checked ? `✓ ${item.label}` : item.label}</span>
                          {item.shortcut ? <span className="muted">{item.shortcut}</span> : null}
                        </button>
                      </div>
                    ))}
                    {appFileSection && appFileSection.items.length > 0 ? (
                      <div className="tb-menu-sep" />
                    ) : null}
                    {onLaunchApp ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="tb-menu-item"
                        onClick={() => {
                          onLaunchApp(focusedApp.id);
                          setOpenMenu(null);
                        }}
                      >
                        <span>New {focusedApp.shortName} Window</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        onCloseInstance?.(focusedWindow.instanceId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Close Window</span>
                      <span className="muted">Alt+W</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {extraAppSections.map((section) => {
                const menuKey = `app:${section.id}`;
                return (
                  <div key={section.id} className="tb-menu-wrap">
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-trigger"
                      aria-expanded={openMenu === menuKey}
                      onClick={() => setOpenMenu((m) => (m === menuKey ? null : menuKey))}
                    >
                      {section.label}
                    </button>
                    {openMenu === menuKey ? (
                      <div className="tb-menu-dropdown" role="menu">
                        {section.items.map((item) => (
                          <div key={item.id}>
                            {item.separator ? <div className="tb-menu-sep" /> : null}
                            <button
                              type="button"
                              role="menuitem"
                              className="tb-menu-item"
                              disabled={item.disabled}
                              onClick={() => {
                                kernel.menus.invokeAction(focusedWindow.instanceId, item.id);
                                setOpenMenu(null);
                              }}
                            >
                              <span>{item.checked ? `✓ ${item.label}` : item.label}</span>
                              {item.shortcut ? <span className="muted">{item.shortcut}</span> : null}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'view'}
                  onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
                >
                  View
                </button>
                {openMenu === 'view' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    {appViewSection?.items.map((item) => (
                      <div key={item.id}>
                        {item.separator ? <div className="tb-menu-sep" /> : null}
                        <button
                          type="button"
                          role="menuitem"
                          className="tb-menu-item"
                          disabled={item.disabled}
                          onClick={() => {
                            kernel.menus.invokeAction(focusedWindow.instanceId, item.id);
                            setOpenMenu(null);
                          }}
                        >
                          <span>{item.checked ? `✓ ${item.label}` : item.label}</span>
                          {item.shortcut ? <span className="muted">{item.shortcut}</span> : null}
                        </button>
                      </div>
                    ))}
                    {appViewSection && appViewSection.items.length > 0 ? (
                      <div className="tb-menu-sep" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      disabled={!focusedWindow.maximizable}
                      onClick={() => {
                        kernel.windows.toggleMaximize(focusedWindow.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>
                        {focusedWindow.state === 'maximized' ? 'Restore Size' : 'Toggle Maximize'}
                      </span>
                      <span className="muted">Alt+Enter</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      disabled={!focusedWindow.maximizable}
                      onClick={() => {
                        kernel.windows.toggleFullscreen(focusedWindow.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>
                        {focusedWindow.state === 'fullscreen' ? 'Exit Fullscreen' : 'Toggle Fullscreen'}
                      </span>
                      <span className="muted">Alt+F</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.centerWindow(focusedWindow.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Center Window</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.toggleAlwaysOnTop(focusedWindow.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>{focusedWindow.alwaysOnTop ? 'Unpin from Top' : 'Always on Top'}</span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'window'}
                  onClick={() => setOpenMenu((m) => (m === 'window' ? null : 'window'))}
                >
                  Window
                </button>
                {openMenu === 'window' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.minimizeWindow(focusedWindow.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Minimize</span>
                      <span className="muted">Alt+M</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.cascadeWorkspaceWindows(wsState.activeWorkspaceId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Cascade Windows</span>
                    </button>
                    <div className="tb-menu-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        const next = !settings.manualTilingEnabled;
                        kernel.settings.setManualTilingEnabled(next);
                        if (next) kernel.windows.applyManualTiling(wsState.activeWorkspaceId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>{settings.manualTilingEnabled ? '✓ Manual Tiling' : 'Manual Tiling'}</span>
                      <span className="muted">Alt+T</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.applyManualTiling(wsState.activeWorkspaceId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Tile Workspace Now</span>
                    </button>
                    <div className="tb-menu-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        onOpenExpose?.(focusedWindow.appId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Show All Windows</span>
                      <span className="muted">Alt+Down</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        onOpenMissionControl?.();
                        setOpenMenu(null);
                      }}
                    >
                      <span>Mission Control</span>
                      <span className="muted">Alt+Up</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'desktop'}
                  onClick={() => setOpenMenu((m) => (m === 'desktop' ? null : 'desktop'))}
                >
                  Desktop
                </button>
                {openMenu === 'desktop' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    {onNewDesktopFolder ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="tb-menu-item"
                        onClick={() => {
                          onNewDesktopFolder();
                          setOpenMenu(null);
                        }}
                      >
                        <span>New Folder</span>
                      </button>
                    ) : null}
                    {onNewDesktopNote ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="tb-menu-item"
                        onClick={() => {
                          onNewDesktopNote();
                          setOpenMenu(null);
                        }}
                      >
                        <span>New Text File</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons);
                        setOpenMenu(null);
                      }}
                    >
                      <span>
                        {settings.showDesktopIcons ? 'Hide Desktop Icons' : 'Show Desktop Icons'}
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'workspaces'}
                  onClick={() => setOpenMenu((m) => (m === 'workspaces' ? null : 'workspaces'))}
                >
                  Workspaces
                </button>
                {openMenu === 'workspaces' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        const ws = kernel.workspaces.createWorkspace();
                        kernel.windows.focusWorkspaceTop(ws.id);
                        setOpenMenu(null);
                      }}
                    >
                      <span>New Workspace</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        onOpenMissionControl?.();
                        setOpenMenu(null);
                      }}
                    >
                      <span>Mission Control</span>
                      <span className="muted">Alt+Up</span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu === 'store'}
                  onClick={() => setOpenMenu((m) => (m === 'store' ? null : 'store'))}
                >
                  Store
                </button>
                {openMenu === 'store' ? (
                  <div className="tb-menu-dropdown" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        onOpenStore?.();
                        setOpenMenu(null);
                      }}
                    >
                      <span>Browse Toolbox Store</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>

        <div className="tb-topbar-sep" />

        <nav className="tb-ws-strip" aria-label="Workspaces">
          {wsState.workspaces.map((ws) => {
            const active = ws.id === wsState.activeWorkspaceId;
            if (renamingId === ws.id) {
              return (
                <input
                  key={ws.id}
                  type="text"
                  className="tb-ws-pill"
                  style={{ width: 92 }}
                  value={renameDraft}
                  autoFocus
                  aria-label="Workspace name"
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    kernel.workspaces.renameWorkspace(ws.id, renameDraft);
                    setRenamingId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      kernel.workspaces.renameWorkspace(ws.id, renameDraft);
                      setRenamingId(null);
                    } else if (e.key === 'Escape') {
                      setRenamingId(null);
                    }
                  }}
                />
              );
            }
            return (
              <button
                key={ws.id}
                type="button"
                className={`tb-ws-pill ${active ? 'is-active' : ''}`.trim()}
                aria-pressed={active}
                onClick={() => switchWs(ws.id)}
                onDoubleClick={() => {
                  setRenamingId(ws.id);
                  setRenameDraft(ws.name);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onOpenWorkspaceContext(e, ws.id);
                }}
                title={`${ws.name} (double-click to rename, right-click for options)`}
              >
                {ws.name}
              </button>
            );
          })}
          <button
            type="button"
            className="tb-ws-add"
            aria-label="New workspace"
            title="Create Workspace"
            onClick={() => {
              const ws = kernel.workspaces.createWorkspace();
              kernel.windows.focusWorkspaceTop(ws.id);
            }}
          >
            <Icon name="plus" size={13} />
          </button>
        </nav>
      </div>

      <div className="tb-topbar-right">
        {settings.manualTilingEnabled ? (
          <button
            type="button"
            className="tb-topbar-chip is-active"
            aria-pressed="true"
            title="Manual Tiling active (Alt+T to toggle)"
            onClick={() => kernel.settings.setManualTilingEnabled(false)}
          >
            <Icon name="layers" size={12} />
            <span>Tiled</span>
          </button>
        ) : null}

        <button
          type="button"
          className="tb-topbar-chip"
          onClick={onOpenLauncher}
          title="Open Application Launcher (Ctrl+K)"
          aria-label="Open Application Launcher"
        >
          <Icon name="search" size={13} />
          <span>Search</span>
        </button>

        {onOpenMissionControl ? (
          <button
            type="button"
            className="tb-topbar-chip"
            onClick={onOpenMissionControl}
            title="Mission Control (Alt+Up)"
            aria-label="Mission Control"
          >
            <Icon name="layers" size={13} />
          </button>
        ) : null}

        <span
          className="tb-topbar-chip tb-topbar-chip-static"
          title={`${usage.fileCount} files in local VFS`}
        >
          <Icon name="hardDrive" size={13} />
          <span>{formatBytesShort(usage.totalBytes)}</span>
        </span>

        <span
          className="tb-topbar-chip tb-topbar-chip-static tb-net-chip"
          title={isOnline ? 'Network connected' : 'Offline mode'}
        >
          <span
            className={`tb-net-dot ${isOnline ? 'is-online' : 'is-offline'}`.trim()}
            aria-hidden="true"
          />
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </span>

        <button
          type="button"
          className="tb-topbar-chip"
          onClick={() => kernel.settings.toggleTheme()}
          aria-label={resolvedTheme === 'dark' ? 'Switch to Light appearance' : 'Switch to Dark appearance'}
          title="Toggle appearance"
        >
          <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={13} />
        </button>

        {onToggleActivity ? (
          <button
            type="button"
            className="tb-topbar-chip"
            data-activity-trigger
            aria-expanded={activityOpen}
            aria-label="Tasks and Clipboard History"
            title="Tasks & Clipboard History"
            onClick={onToggleActivity}
          >
            <Icon name="activity" size={13} />
          </button>
        ) : null}

        <button
          type="button"
          className="tb-topbar-chip"
          data-notif-trigger
          aria-expanded={notifOpen}
          aria-label={`Notifications (${unreadCount} unread)`}
          title="Notifications"
          onClick={onToggleNotif}
        >
          <Icon name="bell" size={13} />
          {unreadCount > 0 ? <span className="tb-notif-dot" aria-hidden="true" /> : null}
        </button>

        <button
          type="button"
          className="tb-topbar-chip"
          data-system-menu-trigger
          onClick={onToggleSystemMenu}
          title={auth.user ? auth.user.email : 'Local Session'}
          aria-label="Account and System Info"
        >
          <Icon name="user" size={13} />
          <span>{auth.user ? auth.user.displayName : 'Local'}</span>
        </button>

        <time className="tb-topbar-clock" dateTime={now.toISOString()}>
          {formattedClock}
        </time>
      </div>
    </header>
  );
});
