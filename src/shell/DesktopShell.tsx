import './shell.css';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Button, Dialog, Input } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import { AppLauncher } from './AppLauncher';
import { ContextMenu } from './ContextMenu';
import { DesktopSurface } from './DesktopSurface';
import { Dock } from './Dock';
import { NotificationCenter } from './NotificationCenter';
import { PermissionDialog } from './PermissionDialog';
import { SystemMenu } from './SystemMenu';
import { TopBar } from './TopBar';
import { useStore } from './useStore';
import { WindowFrame, type SnapPreview } from './WindowFrame';
import type { ContextMenuItem } from './types';

export interface DesktopShellProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

export function DesktopShell({ kernel, runtime }: DesktopShellProps) {
  const installedApps = useStore(runtime.registry.store);
  const recentAppIds = useStore(runtime.recentAppIdsStore);
  const instances = useStore(runtime.instancesStore);
  const pendingPermission = useStore(runtime.permissions.pendingRequestStore);

  const apps = useMemo<AppManifest[]>(
    () =>
      Object.values(installedApps)
        .filter((rec) => rec.enabled)
        .map((rec) => rec.manifest),
    [installedApps],
  );

  const appsById = useMemo(
    () => new Map(Object.values(installedApps).map((rec) => [rec.manifest.id, rec.manifest])),
    [installedApps],
  );

  const winState = useStore(kernel.windows.store);
  const wsState = useStore(kernel.workspaces.store);
  const settings = useStore(kernel.settings.store);

  const [launcherOpen, setLauncherOpen] = useState(false);
  const [systemMenuOpen, setSystemMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [snapPreview, setSnapPreview] = useState<SnapPreview>(null);
  const [ctxMenu, setCtxMenu] = useState<{ open: boolean; x: number; y: number; items: ContextMenuItem[] }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  const [newEntryDialog, setNewEntryDialog] = useState<{ kind: 'folder' | 'file' } | null>(null);
  const [newEntryName, setNewEntryName] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      kernel.windows.setViewport(window.innerWidth, window.innerHeight);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, [kernel]);

  const launchApp = useCallback(
    (appId: string, openArgs?: Record<string, unknown>) => {
      void runtime.launchApp(appId, openArgs).catch((err) => {
        kernel.notifications.push({
          appId: 'com.toolbox.shell',
          appName: 'Toolbox Desktop',
          title: 'Could not open application',
          body: err instanceof Error ? err.message : 'Application failed to launch.',
          level: 'error',
          bypassRateLimit: true,
        });
      });
    },
    [kernel, runtime],
  );

  const openFile = useCallback(
    (filePath: string) => {
      void runtime.openFile(filePath).catch((err) => {
        kernel.notifications.push({
          appId: 'com.toolbox.shell',
          appName: 'Toolbox Desktop',
          title: 'Could not open file',
          body: err instanceof Error ? err.message : 'No compatible application found.',
          level: 'error',
          bypassRateLimit: true,
        });
      });
    },
    [kernel, runtime],
  );

  // Desktop environment keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setLauncherOpen((v) => !v);
        setSystemMenuOpen(false);
        setNotifOpen(false);
        return;
      }

      if (event.altKey && event.code === 'Space') {
        event.preventDefault();
        setLauncherOpen((v) => !v);
        return;
      }

      if (typing) return;

      const activeWsId = kernel.workspaces.store.getState().activeWorkspaceId;
      const focused = kernel.windows.getFocusedWindow();

      if (event.altKey && event.key === 'Tab') {
        event.preventDefault();
        kernel.windows.cycleFocus(activeWsId, event.shiftKey);
        return;
      }

      if (event.altKey && event.key.toLowerCase() === 'w' && focused) {
        event.preventDefault();
        void runtime.closeInstance(focused.instanceId);
        return;
      }

      if (event.altKey && event.key.toLowerCase() === 'm' && focused) {
        event.preventDefault();
        kernel.windows.minimizeWindow(focused.id);
        return;
      }

      if (event.altKey && (event.key === 'Enter' || event.key === 'ArrowUp') && focused) {
        event.preventDefault();
        kernel.windows.toggleMaximize(focused.id);
        return;
      }

      if (event.altKey && event.key === 'ArrowLeft' && focused) {
        event.preventDefault();
        kernel.windows.snapWindow(focused.id, 'left');
        return;
      }

      if (event.altKey && event.key === 'ArrowRight' && focused) {
        event.preventDefault();
        kernel.windows.snapWindow(focused.id, 'right');
        return;
      }

      if (event.ctrlKey && event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        const list = kernel.workspaces.store.getState().workspaces;
        const idx = list.findIndex((w) => w.id === activeWsId);
        if (idx >= 0 && list.length > 1) {
          const nextIdx =
            event.key === 'ArrowRight'
              ? (idx + 1) % list.length
              : (idx - 1 + list.length) % list.length;
          const next = list[nextIdx];
          if (next) {
            kernel.workspaces.switchWorkspace(next.id);
            kernel.windows.focusWorkspaceTop(next.id);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [kernel, runtime]);

  const workspaceWindows = Object.values(winState.windows).filter(
    (w) => w.workspaceId === wsState.activeWorkspaceId,
  );

  const openDesktopContext = (e: MouseEvent) => {
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'new-folder',
          label: 'New Folder on Desktop',
          icon: 'folder',
          onSelect: () => {
            setNewEntryName('New Folder');
            setNewEntryDialog({ kind: 'folder' });
          },
        },
        {
          id: 'new-file',
          label: 'New Text File',
          icon: 'file',
          onSelect: () => {
            setNewEntryName('Untitled.txt');
            setNewEntryDialog({ kind: 'file' });
          },
        },
        {
          id: 'open-launcher',
          label: 'Open Application Launcher',
          icon: 'grid',
          shortcut: 'Ctrl+K',
          dividerBefore: true,
          onSelect: () => setLauncherOpen(true),
        },
        {
          id: 'new-workspace',
          label: 'Create New Workspace',
          icon: 'layers',
          onSelect: () => {
            const ws = kernel.workspaces.createWorkspace();
            kernel.windows.focusWorkspaceTop(ws.id);
          },
        },
        {
          id: 'arrange-desktop',
          label: 'Reset Desktop Arrangement',
          icon: 'refresh',
          dividerBefore: true,
          onSelect: () => kernel.workspaces.resetDesktopLayout(wsState.activeWorkspaceId),
        },
        {
          id: 'toggle-theme',
          label: 'Toggle Light / Dark',
          icon: 'sun',
          onSelect: () => kernel.settings.toggleTheme(),
        },
      ],
    });
  };

  const openShortcutContext = (e: MouseEvent, appId: string) => {
    const app = appsById.get(appId);
    if (!app) return;
    const pinnedDock = settings.pinnedApps.includes(appId);
    const menuIcon = app.icon.kind === 'builtin' ? app.icon.name : 'apps';
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'launch',
          label: `Open ${app.shortName}`,
          icon: menuIcon,
          onSelect: () => launchApp(appId),
        },
        {
          id: 'pin-dock',
          label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
          icon: 'pin',
          onSelect: () => kernel.settings.toggleDockPin(appId),
        },
        {
          id: 'remove-desktop',
          label: 'Remove from Desktop',
          icon: 'trash',
          dividerBefore: true,
          onSelect: () => kernel.settings.setDesktopShortcut(appId, false),
        },
      ],
    });
  };

  const openDockContext = (e: MouseEvent, appId: string) => {
    const app = appsById.get(appId);
    if (!app) return;
    const pinnedDock = settings.pinnedApps.includes(appId);
    const openForApp = workspaceWindows.filter((w) => w.appId === appId);
    const menuIcon = app.icon.kind === 'builtin' ? app.icon.name : 'apps';
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'new-win',
          label: `Open New Window`,
          icon: menuIcon,
          onSelect: () => launchApp(appId),
        },
        {
          id: 'pin-toggle',
          label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
          icon: 'pin',
          onSelect: () => kernel.settings.toggleDockPin(appId),
        },
        ...(openForApp.length > 0
          ? [
              {
                id: 'close-all',
                label: `Close ${openForApp.length} Window${openForApp.length > 1 ? 's' : ''}`,
                icon: 'close' as const,
                danger: true,
                dividerBefore: true,
                onSelect: () => {
                  for (const w of openForApp) {
                    void runtime.closeInstance(w.instanceId);
                  }
                },
              },
            ]
          : []),
      ],
    });
  };

  const openWindowContext = (e: MouseEvent, windowId: string) => {
    const win = winState.windows[windowId];
    if (!win) return;
    const otherWorkspaces = wsState.workspaces.filter((w) => w.id !== win.workspaceId);
    const instance = instances[win.instanceId];
    const isSuspended = instance?.status === 'suspended';

    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'snap-left',
          label: 'Snap Left Half',
          icon: 'columns',
          shortcut: 'Alt+←',
          disabled: !win.resizable,
          onSelect: () => kernel.windows.snapWindow(win.id, 'left'),
        },
        {
          id: 'snap-right',
          label: 'Snap Right Half',
          icon: 'columns',
          shortcut: 'Alt+→',
          disabled: !win.resizable,
          onSelect: () => kernel.windows.snapWindow(win.id, 'right'),
        },
        {
          id: 'min',
          label: 'Minimize',
          icon: 'minimize',
          shortcut: 'Alt+M',
          onSelect: () => kernel.windows.minimizeWindow(win.id),
        },
        ...(instance
          ? [
              {
                id: 'suspend-resume',
                label: isSuspended ? 'Resume App' : 'Suspend App',
                icon: 'monitor' as const,
                dividerBefore: true,
                onSelect: () => {
                  if (isSuspended) runtime.resumeInstance(win.instanceId);
                  else runtime.suspendInstance(win.instanceId);
                },
              },
              {
                id: 'restart-app',
                label: 'Restart App',
                icon: 'refresh' as const,
                onSelect: () => {
                  void runtime.restartInstance(win.instanceId);
                },
              },
            ]
          : []),
        ...otherWorkspaces.map((ws, idx) => ({
          id: `move-${ws.id}`,
          label: `Move to ${ws.name}`,
          icon: 'move' as const,
          dividerBefore: idx === 0,
          onSelect: () => kernel.windows.moveWindowToWorkspace(win.id, ws.id),
        })),
        {
          id: 'close',
          label: 'Close Window',
          icon: 'close',
          shortcut: 'Alt+W',
          danger: true,
          dividerBefore: true,
          onSelect: () => {
            void runtime.closeInstance(win.instanceId);
          },
        },
      ],
    });
  };

  const openWorkspaceContext = (e: MouseEvent, workspaceId: string) => {
    const ws = wsState.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'switch-ws',
          label: `Switch to ${ws.name}`,
          icon: 'layers',
          onSelect: () => {
            kernel.workspaces.switchWorkspace(ws.id);
            kernel.windows.focusWorkspaceTop(ws.id);
          },
        },
        {
          id: 'new-ws',
          label: 'New Workspace',
          icon: 'plus',
          onSelect: () => {
            const next = kernel.workspaces.createWorkspace();
            kernel.windows.focusWorkspaceTop(next.id);
          },
        },
        {
          id: 'delete-ws',
          label: `Close ${ws.name}`,
          icon: 'trash',
          danger: true,
          disabled: wsState.workspaces.length <= 1,
          dividerBefore: true,
          onSelect: () => {
            kernel.workspaces.deleteWorkspace(ws.id, (fromId, toId) => {
              kernel.windows.migrateWorkspaceWindows(fromId, toId);
            });
          },
        },
      ],
    });
  };

  const snapStyle = (() => {
    if (!snapPreview) return null;
    const vw = winState.viewport.width;
    const vh = winState.viewport.height;
    const h = Math.max(240, vh - 32 - 64);
    if (snapPreview === 'max') return { left: 0, top: 32, width: vw, height: h };
    if (snapPreview === 'left') return { left: 0, top: 32, width: Math.floor(vw / 2), height: h };
    return {
      left: Math.floor(vw / 2),
      top: 32,
      width: vw - Math.floor(vw / 2),
      height: h,
    };
  })();

  const handleCreateDesktopEntry = async () => {
    const clean = newEntryName.trim();
    if (!clean || !newEntryDialog) return;
    const path = `/home/Desktop/${clean}`;
    try {
      if (newEntryDialog.kind === 'folder') {
        await kernel.vfs.mkdir(path, { recursive: true });
      } else {
        await kernel.vfs.writeFile(path, '', 'text/plain; charset=utf-8');
      }
      setNewEntryDialog(null);
      setNewEntryName('');
    } catch (err) {
      kernel.notifications.push({
        appId: 'com.toolbox.files',
        appName: 'Desktop',
        title: 'Could not create item',
        body: err instanceof Error ? err.message : 'Invalid name or path conflict.',
        level: 'error',
        bypassRateLimit: true,
      });
    }
  };

  return (
    <div className="tb-shell">
      <TopBar
        kernel={kernel}
        appsById={appsById}
        systemMenuOpen={systemMenuOpen}
        notifOpen={notifOpen}
        onToggleSystemMenu={() => {
          setSystemMenuOpen((v) => !v);
          setNotifOpen(false);
        }}
        onToggleNotif={() => {
          setNotifOpen((v) => !v);
          setSystemMenuOpen(false);
        }}
        onOpenLauncher={() => {
          setLauncherOpen(true);
          setSystemMenuOpen(false);
          setNotifOpen(false);
        }}
        onOpenWorkspaceContext={openWorkspaceContext}
      />

      <DesktopSurface
        kernel={kernel}
        apps={apps}
        appsById={appsById}
        onLaunchApp={launchApp}
        onOpenFile={openFile}
        onDesktopContextMenu={openDesktopContext}
        onShortcutContextMenu={openShortcutContext}
      />

      {dragActive ? <div className="tb-drag-shield" aria-hidden="true" /> : null}
      {snapStyle ? <div className="tb-snap-preview" style={snapStyle} aria-hidden="true" /> : null}

      {workspaceWindows.map((win) => (
        <WindowFrame
          key={win.id}
          kernel={kernel}
          runtime={runtime}
          win={win}
          app={appsById.get(win.appId)}
          focused={winState.focusedWindowId === win.id}
          onDragStateChange={(active, preview) => {
            setDragActive(active);
            setSnapPreview(preview);
          }}
          onWindowContextMenu={openWindowContext}
        />
      ))}

      <Dock
        kernel={kernel}
        appsById={appsById}
        launcherOpen={launcherOpen}
        onToggleLauncher={() => setLauncherOpen((v) => !v)}
        onLaunchApp={launchApp}
        onDockContextMenu={openDockContext}
      />

      <AppLauncher
        open={launcherOpen}
        kernel={kernel}
        apps={apps}
        recentAppIds={recentAppIds}
        onClose={() => setLauncherOpen(false)}
        onLaunchApp={launchApp}
      />

      <SystemMenu
        open={systemMenuOpen}
        kernel={kernel}
        onClose={() => setSystemMenuOpen(false)}
        onLaunchApp={launchApp}
      />

      <NotificationCenter
        open={notifOpen}
        kernel={kernel}
        onClose={() => setNotifOpen(false)}
      />

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />

      <PermissionDialog
        request={pendingPermission}
        onDecision={(granted, remember) => runtime.permissions.resolvePending(granted, remember)}
      />

      <Dialog
        open={Boolean(newEntryDialog)}
        title={newEntryDialog?.kind === 'folder' ? 'New Folder on Desktop' : 'New File on Desktop'}
        onClose={() => setNewEntryDialog(null)}
        footer={
          <>
            <Button onClick={() => setNewEntryDialog(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreateDesktopEntry()}>
              Create
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="tb-new-entry-name">Name in /home/Desktop</label>
          <Input
            id="tb-new-entry-name"
            value={newEntryName}
            autoFocus
            onChange={(e) => setNewEntryName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateDesktopEntry();
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}
