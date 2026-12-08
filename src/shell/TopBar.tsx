import { useEffect, useState, type MouseEvent } from 'react';
import { Icon } from '@design/icons';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppManifest } from '@runtime/manifest';
import { useStore } from './useStore';

export interface TopBarProps {
  kernel: ToolboxKernel;
  appsById: Map<string, AppManifest>;
  systemMenuOpen: boolean;
  notifOpen: boolean;
  onToggleSystemMenu: () => void;
  onToggleNotif: () => void;
  onOpenLauncher: () => void;
  onOpenWorkspaceContext: (event: MouseEvent, workspaceId: string) => void;
  renameRequestWorkspaceId?: string | null;
  onRenameRequestHandled?: () => void;
}

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function TopBar({
  kernel,
  appsById,
  systemMenuOpen,
  notifOpen,
  onToggleSystemMenu,
  onToggleNotif,
  onOpenLauncher,
  onOpenWorkspaceContext,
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

  const [now, setNow] = useState(() => new Date());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!renameRequestWorkspaceId) return;
    const target = wsState.workspaces.find((w) => w.id === renameRequestWorkspaceId);
    if (target) {
      setRenamingId(target.id);
      setRenameDraft(target.name);
    }
    onRenameRequestHandled?.();
  }, [renameRequestWorkspaceId, wsState.workspaces, onRenameRequestHandled]);

  const focusedWindow = winState.focusedWindowId
    ? winState.windows[winState.focusedWindowId]
    : null;
  const focusedApp = focusedWindow ? appsById.get(focusedWindow.appId) : null;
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
          onClick={onToggleSystemMenu}
          title="Toolbox System Menu"
        >
          <Icon name="toolbox" size={14} />
          <span>Toolbox</span>
        </button>

        <div className="tb-topbar-sep" />

        <span className="tb-topbar-active-app" title={focusedApp?.name || 'Desktop'}>
          {focusedApp ? focusedApp.shortName : 'Desktop'}
        </span>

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

        <span
          className="tb-topbar-chip tb-topbar-chip-static"
          title={`${usage.fileCount} files in local VFS`}
        >
          <Icon name="hardDrive" size={13} />
          <span>{formatBytesShort(usage.totalBytes)}</span>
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

        <button
          type="button"
          className="tb-topbar-chip"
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
}
