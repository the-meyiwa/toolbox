import { memo, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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

type OpenMenuState = { key: string; left: number } | null;

function getUserInitials(displayName?: string | null, email?: string | null): string {
  const source = (displayName || '').trim() || (email || '').split('@')[0]?.trim() || '';
  if (!source) return 'GU';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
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
  const resolvedTheme = useStore(kernel.settings.resolvedThemeStore);
  const settings = useStore(kernel.settings.store);
  const auth = useStore(kernel.auth.store);
  const menuRegistryMap = useStore(kernel.menus.store);

  const [now, setNow] = useState(() => new Date());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [openMenu, setOpenMenu] = useState<OpenMenuState>(null);
  const [wsMenuPos, setWsMenuPos] = useState<{ right: number } | null>(null);

  useEffect(() => {
    let timer: number | null = null;
    const start = () => {
      if (timer !== null) return;
      timer = window.setInterval(() => setNow(new Date()), 30_000);
    };
    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const onVis = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        stop();
      } else {
        setNow(new Date());
        start();
      }
    };
    if (typeof document === 'undefined' || !document.hidden) start();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const toggleMenu = (key: string, el: HTMLElement) => {
    setWsMenuPos(null);
    setOpenMenu((prev) => {
      if (prev?.key === key) return null;
      const rect = el.getBoundingClientRect();
      const maxLeft = typeof window !== 'undefined' ? Math.max(8, window.innerWidth - 216) : rect.left;
      return { key, left: Math.max(8, Math.min(rect.left, maxLeft)) };
    });
  };

  const toggleWorkspacesMenu = (el: HTMLElement) => {
    setOpenMenu(null);
    setWsMenuPos((prev) => {
      if (prev) return null;
      const rect = el.getBoundingClientRect();
      const right =
        typeof window !== 'undefined'
          ? Math.max(8, window.innerWidth - rect.right)
          : 8;
      return { right };
    });
  };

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
      if (!target?.closest('.tb-menubar') && !target?.closest('.tb-menu-dropdown')) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const idx = activeMenuKeys.indexOf(openMenu.key);
        if (idx >= 0 && activeMenuKeys.length > 1) {
          e.preventDefault();
          const nextIdx =
            e.key === 'ArrowRight'
              ? (idx + 1) % activeMenuKeys.length
              : (idx - 1 + activeMenuKeys.length) % activeMenuKeys.length;
          const nextKey = activeMenuKeys[nextIdx]!;
          const trigger = document.querySelector<HTMLElement>(`.tb-menu-trigger[data-menu-key="${nextKey}"]`);
          const rect = trigger?.getBoundingClientRect();
          const maxLeft = typeof window !== 'undefined' ? Math.max(8, window.innerWidth - 216) : 8;
          setOpenMenu({
            key: nextKey,
            left: rect ? Math.max(8, Math.min(rect.left, maxLeft)) : openMenu.left,
          });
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
    if (!wsMenuPos) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-ws-menu-trigger]') && !target?.closest('.tb-ws-popover')) {
        setWsMenuPos(null);
        setRenamingId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWsMenuPos(null);
        setRenamingId(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [wsMenuPos]);

  useEffect(() => {
    if (!renameRequestWorkspaceId) return;
    const target = wsState.workspaces.find((w) => w.id === renameRequestWorkspaceId);
    if (target) {
      setRenamingId(target.id);
      setRenameDraft(target.name);
      setWsMenuPos((prev) => prev ?? { right: 84 });
    }
    onRenameRequestHandled?.();
  }, [renameRequestWorkspaceId, wsState.workspaces, onRenameRequestHandled]);

  const unreadCount = notifState.history.filter((n) => !n.read).length;

  const formattedDate = now.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const formattedTime = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !settings.clock24h,
  });
  const formattedClock = settings.showMenuBarDate
    ? `${formattedDate} · ${formattedTime}`
    : formattedTime;

  const switchWs = (wsId: string) => {
    kernel.workspaces.switchWorkspace(wsId);
    kernel.windows.focusWorkspaceTop(wsId);
  };

  const activeBrandLabel = focusedWindow && focusedApp ? focusedApp.name : 'Toolbox';
  const userInitials = getUserInitials(auth.user?.displayName, auth.user?.email);
  const renderDropdown = (node: ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  return (
    <header className="tb-topbar" aria-label="System Bar">
      <div className="tb-topbar-left">
        <button
          type="button"
          className="tb-topbar-brand"
          data-system-menu-trigger
          aria-expanded={systemMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setOpenMenu(null);
            onToggleSystemMenu();
          }}
          title={activeBrandLabel}
        >
          <Icon name="toolbox" size={14} />
          <span className="tb-topbar-brand-name">{activeBrandLabel}</span>
        </button>

        <div className="tb-menubar" role="menubar" aria-label="Application Menu">
          {focusedWindow && focusedApp ? (
            <>
              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="file"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'file'}
                  onClick={(e) => toggleMenu('file', e.currentTarget)}
                >
                  File
                </button>
                {openMenu?.key === 'file'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                  </div>,
                    )
                  : null}
              </div>

              {extraAppSections.map((section) => {
                const menuKey = `app:${section.id}`;
                return (
                  <div key={section.id} className="tb-menu-wrap">
                    <button
                      type="button"
                      role="menuitem"
                      data-menu-key={menuKey}
                      className="tb-menu-trigger"
                      aria-expanded={openMenu?.key === menuKey}
                      onClick={(e) => toggleMenu(menuKey, e.currentTarget)}
                    >
                      {section.label}
                    </button>
                    {openMenu?.key === menuKey
                      ? renderDropdown(
                          <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                      </div>,
                        )
                      : null}
                  </div>
                );
              })}

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="view"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'view'}
                  onClick={(e) => toggleMenu('view', e.currentTarget)}
                >
                  View
                </button>
                {openMenu?.key === 'view'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                  </div>,
                    )
                  : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="window"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'window'}
                  onClick={(e) => toggleMenu('window', e.currentTarget)}
                >
                  Window
                </button>
                {openMenu?.key === 'window'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      disabled={!focusedWindow.resizable}
                      onClick={() => {
                        kernel.windows.snapWindowToRegion(focusedWindow.id, 'left');
                        setOpenMenu(null);
                      }}
                    >
                      <span>Tile Left Half</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      disabled={!focusedWindow.resizable}
                      onClick={() => {
                        kernel.windows.snapWindowToRegion(focusedWindow.id, 'right');
                        setOpenMenu(null);
                      }}
                    >
                      <span>Tile Right Half</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      onClick={() => {
                        kernel.windows.tileWorkspaceQuadrants(wsState.activeWorkspaceId);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Quadrant Tile Workspace</span>
                    </button>
                    {wsState.workspaces.length > 1 ? (
                      <>
                        <div className="tb-menu-sep" />
                        {wsState.workspaces
                          .filter((ws) => ws.id !== focusedWindow.workspaceId)
                          .map((ws) => (
                            <button
                              key={ws.id}
                              type="button"
                              role="menuitem"
                              className="tb-menu-item"
                              onClick={() => {
                                kernel.windows.moveWindowToWorkspace(focusedWindow.id, ws.id);
                                setOpenMenu(null);
                              }}
                            >
                              <span>Move to {ws.name}</span>
                            </button>
                          ))}
                      </>
                    ) : null}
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
                  </div>,
                    )
                  : null}
              </div>
            </>
          ) : (
            <>
              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="desktop"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'desktop'}
                  onClick={(e) => toggleMenu('desktop', e.currentTarget)}
                >
                  Desktop
                </button>
                {openMenu?.key === 'desktop'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                  </div>,
                    )
                  : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="workspaces"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'workspaces'}
                  onClick={(e) => toggleMenu('workspaces', e.currentTarget)}
                >
                  Workspaces
                </button>
                {openMenu?.key === 'workspaces'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                  </div>,
                    )
                  : null}
              </div>

              <div className="tb-menu-wrap">
                <button
                  type="button"
                  role="menuitem"
                  data-menu-key="store"
                  className="tb-menu-trigger"
                  aria-expanded={openMenu?.key === 'store'}
                  onClick={(e) => toggleMenu('store', e.currentTarget)}
                >
                  Store
                </button>
                {openMenu?.key === 'store'
                  ? renderDropdown(
                      <div className="tb-menu-dropdown" role="menu" style={{ left: openMenu.left }}>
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
                  </div>,
                    )
                  : null}
              </div>
            </>
          )}
        </div>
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
          </button>
        ) : null}

        <button
          type="button"
          className="tb-topbar-chip"
          onClick={onOpenLauncher}
          title="Search (Ctrl+Space)"
          aria-label="Open Application Launcher"
        >
          <Icon name="search" size={13} />
        </button>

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
          data-ws-menu-trigger
          aria-expanded={Boolean(wsMenuPos)}
          aria-haspopup="menu"
          aria-label="Workspaces"
          title={`Workspace: ${wsState.workspaces.find((w) => w.id === wsState.activeWorkspaceId)?.name || 'Main'}`}
          onClick={(e) => toggleWorkspacesMenu(e.currentTarget)}
        >
          <Icon name="layers" size={13} />
        </button>

        {wsMenuPos
          ? renderDropdown(
              <div
                className="tb-menu-dropdown tb-ws-popover"
                role="menu"
                aria-label="Workspaces"
                style={{ left: 'auto', right: wsMenuPos.right }}
              >
                {wsState.workspaces.map((ws) => {
                  const active = ws.id === wsState.activeWorkspaceId;
                  if (renamingId === ws.id) {
                    return (
                      <div key={ws.id} style={{ padding: '3px 6px' }}>
                        <input
                          type="text"
                          className="tb-ws-pill"
                          style={{ width: '100%' }}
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
                      </div>
                    );
                  }
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      role="menuitem"
                      className="tb-menu-item"
                      aria-pressed={active}
                      onClick={() => {
                        switchWs(ws.id);
                        setWsMenuPos(null);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenamingId(ws.id);
                        setRenameDraft(ws.name);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setWsMenuPos(null);
                        onOpenWorkspaceContext(e, ws.id);
                      }}
                    >
                      <span>{active ? `✓ ${ws.name}` : ws.name}</span>
                    </button>
                  );
                })}
                <div className="tb-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="tb-menu-item"
                  aria-label="New workspace"
                  onClick={() => {
                    const ws = kernel.workspaces.createWorkspace();
                    kernel.windows.focusWorkspaceTop(ws.id);
                    setWsMenuPos(null);
                  }}
                >
                  <span>New Workspace</span>
                  <Icon name="plus" size={12} />
                </button>
                {onOpenMissionControl ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="tb-menu-item"
                    onClick={() => {
                      onOpenMissionControl();
                      setWsMenuPos(null);
                    }}
                  >
                    <span>Mission Control</span>
                    <span className="muted">Alt+Up</span>
                  </button>
                ) : null}
              </div>,
            )
          : null}

        <button
          type="button"
          className="tb-topbar-chip tb-topbar-profile"
          data-system-menu-trigger
          onClick={onToggleSystemMenu}
          title={auth.user ? `${auth.user.displayName} (${auth.user.email})` : 'Guest Session'}
          aria-label="Account and System Info"
        >
              <Icon name="user" size={13} />
              <span>{auth.user ? userInitials : 'Guest'}</span>
        </button>

        <time className="tb-topbar-clock" dateTime={now.toISOString()}>
          {formattedClock}
        </time>
      </div>
    </header>
  );
});
