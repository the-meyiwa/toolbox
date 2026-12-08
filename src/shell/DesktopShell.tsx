import './shell.css';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Button, Dialog, Input, getFileIconName } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import { dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat } from '@kernel/vfs/types';
import type { SnapZone, WindowRecord } from '@kernel/window-manager/window-manager';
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
import { WindowFrame, type SnapPreview } from './WindowFrame';
import { WindowSwitcher } from './WindowSwitcher';
import type { ContextMenuItem } from './types';
import { useStore } from './useStore';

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
  const [switcher, setSwitcher] = useState<{ open: boolean; selectedIndex: number }>({
    open: false,
    selectedIndex: 0,
  });
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    items: ContextMenuItem[];
  }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  const [newEntryDialog, setNewEntryDialog] = useState<{ kind: 'folder' | 'file' } | null>(null);
  const [newEntryName, setNewEntryName] = useState('');
  const [renameTarget, setRenameTarget] = useState<VfsStat | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<VfsStat | null>(null);
  const [renameWorkspaceId, setRenameWorkspaceId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      kernel.windows.setViewport(window.innerWidth, window.innerHeight);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, [kernel]);

  const switcherWindows = useMemo<WindowRecord[]>(
    () =>
      winState.zOrder
        .slice()
        .reverse()
        .map((id) => winState.windows[id])
        .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === wsState.activeWorkspaceId)),
    [winState, wsState.activeWorkspaceId],
  );

  useEffect(() => {
    if (!switcher.open) return;
    const commitSelection = () => {
      const target = switcherWindows[switcher.selectedIndex] || switcherWindows[0];
      setSwitcher({ open: false, selectedIndex: 0 });
      if (target) kernel.windows.focusWindow(target.id);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Alt' || !event.altKey) {
        commitSelection();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSwitcher({ open: false, selectedIndex: 0 });
      } else if (event.key === 'Enter') {
        event.preventDefault();
        commitSelection();
      }
    };

    const onBlur = () => {
      setSwitcher({ open: false, selectedIndex: 0 });
    };

    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [switcher.open, switcher.selectedIndex, switcherWindows, kernel]);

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
    (filePath: string, preferredAppId?: string) => {
      void runtime.openFile(filePath, preferredAppId).catch((err) => {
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
        const winSnapshot = kernel.windows.store.getState();
        const list = winSnapshot.zOrder
          .slice()
          .reverse()
          .map((id) => winSnapshot.windows[id])
          .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === activeWsId));
        if (list.length === 0) return;
        setSwitcher((prev) => {
          if (!prev.open) {
            return { open: true, selectedIndex: list.length > 1 ? 1 : 0 };
          }
          const delta = event.shiftKey ? -1 : 1;
          return {
            open: true,
            selectedIndex: (prev.selectedIndex + delta + list.length) % list.length,
          };
        });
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
  const hasVisibleWindows = workspaceWindows.some((w) => w.state !== 'minimized');

  const openDesktopContext = (e: MouseEvent) => {
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        { id: 'sec-desktop', type: 'section', label: 'Desktop' },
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
          id: 'refresh-desktop',
          label: 'Refresh Desktop',
          icon: 'refresh',
          onSelect: () => kernel.bus.emit('vfs:change', { type: 'write', path: '/home/Desktop' }),
        },
        {
          id: 'win-layout',
          label: 'Arrange Windows',
          icon: 'columns',
          dividerBefore: true,
          submenu: [
            {
              id: 'tile-wins',
              label: 'Tile Windows',
              icon: 'columns',
              disabled: !hasVisibleWindows,
              onSelect: () => kernel.windows.tileWorkspaceWindows(wsState.activeWorkspaceId),
            },
            {
              id: 'cascade-wins',
              label: 'Cascade Windows',
              icon: 'layers',
              disabled: !hasVisibleWindows,
              onSelect: () => kernel.windows.cascadeWorkspaceWindows(wsState.activeWorkspaceId),
            },
            {
              id: 'min-all-wins',
              label: 'Minimize All',
              icon: 'minimize',
              disabled: !hasVisibleWindows,
              dividerBefore: true,
              onSelect: () => kernel.windows.minimizeWorkspaceWindows(wsState.activeWorkspaceId),
            },
          ],
        },
        {
          id: 'open-launcher',
          label: 'Open Application Launcher',
          icon: 'grid',
          shortcut: 'Ctrl+K',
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
          id: 'open-settings',
          label: 'Environment Settings',
          icon: 'settings',
          onSelect: () => launchApp('com.toolbox.settings'),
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

  const openDesktopFileContext = (e: MouseEvent, stat: VfsStat) => {
    const fileIcon = getFileIconName(stat.name, stat.kind === 'directory' ? 'directory' : 'file');
    const associated =
      stat.kind === 'file' ? runtime.interop.getAppsForFile(stat.path) : [];
    const openWithApps = new Map<string, AppManifest>();
    for (const rec of associated) {
      openWithApps.set(rec.manifest.id, rec.manifest);
    }
    const textApp = appsById.get('com.toolbox.text');
    const codeApp = appsById.get('com.toolbox.code');
    if (textApp && !openWithApps.has(textApp.id)) openWithApps.set(textApp.id, textApp);
    if (codeApp && !openWithApps.has(codeApp.id)) openWithApps.set(codeApp.id, codeApp);

    const openWithItems: ContextMenuItem[] = [...openWithApps.values()].map((app) => ({
      id: `open-with-${app.id}`,
      label: app.name,
      icon: app.icon.kind === 'builtin' ? app.icon.name : 'apps',
      onSelect: () => openFile(stat.path, app.id),
    }));

    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-entry',
          label: stat.kind === 'directory' ? 'Open Folder' : 'Open',
          icon: fileIcon,
          onSelect: () => openFile(stat.path),
        },
        ...(stat.kind === 'file' && openWithItems.length > 0
          ? [
              {
                id: 'open-with',
                label: 'Open With',
                icon: 'externalLink' as const,
                submenu: openWithItems,
              },
            ]
          : []),
        {
          id: 'rename-entry',
          label: 'Rename...',
          icon: 'edit',
          dividerBefore: true,
          onSelect: () => {
            setRenameTarget(stat);
            setRenameDraft(stat.name);
          },
        },
        {
          id: 'duplicate-entry',
          label: 'Duplicate',
          icon: 'copy',
          onSelect: () => {
            void (async () => {
              const parentDir = dirname(stat.path);
              const dot = stat.name.lastIndexOf('.');
              const base =
                stat.kind === 'file' && dot > 0 ? stat.name.slice(0, dot) : stat.name;
              const ext = stat.kind === 'file' && dot > 0 ? stat.name.slice(dot) : '';
              let candidate = joinPath(parentDir, `${base} copy${ext}`);
              let idx = 2;
              while (await kernel.vfs.exists(candidate)) {
                candidate = joinPath(parentDir, `${base} copy ${idx}${ext}`);
                idx++;
              }
              await kernel.vfs.copy(stat.path, candidate);
            })().catch((err) => {
              kernel.notifications.push({
                appId: 'com.toolbox.files',
                appName: 'Desktop',
                title: 'Duplicate failed',
                body: err instanceof Error ? err.message : 'Unable to duplicate item.',
                level: 'error',
                bypassRateLimit: true,
              });
            });
          },
        },
        {
          id: 'copy-path',
          label: 'Copy Path',
          icon: 'copy',
          onSelect: () => {
            void kernel.clipboard.writeText(stat.path);
          },
        },
        {
          id: 'delete-entry',
          label: 'Delete',
          icon: 'trash',
          danger: true,
          dividerBefore: true,
          onSelect: () => setDeleteTarget(stat),
        },
      ],
    });
  };

  const openAppInfo = (appId: string) => {
    const existing = Object.values(instances).find((i) => i.appId === 'com.toolbox.apps');
    if (existing) {
      kernel.windows.focusWindow(existing.windowId);
      void runtime.interop.dispatch('inspect-app', { appId }, 'com.toolbox.apps');
    } else {
      launchApp('com.toolbox.apps', { selectedAppId: appId });
    }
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
          id: 'app-info',
          label: 'App Info',
          icon: 'info',
          onSelect: () => openAppInfo(appId),
        },
        {
          id: 'pin-dock',
          label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
          icon: 'pin',
          checked: pinnedDock,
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

    const openWindowItems: ContextMenuItem[] =
      openForApp.length > 0
        ? [
            { id: 'sec-open', type: 'section', label: 'Open Windows' },
            ...openForApp.map((w) => ({
              id: `focus-win-${w.id}`,
              label: w.badge ? `${w.title} (${w.badge})` : w.title,
              icon: menuIcon,
              checked: winState.focusedWindowId === w.id && w.state !== 'minimized',
              onSelect: () => kernel.windows.focusWindow(w.id),
            })),
          ]
        : [];

    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        ...openWindowItems,
        {
          id: 'new-win',
          label: 'Open New Window',
          icon: menuIcon,
          dividerBefore: openForApp.length > 0,
          onSelect: () => launchApp(appId),
        },
        {
          id: 'pin-toggle',
          label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
          icon: 'pin',
          checked: pinnedDock,
          onSelect: () => kernel.settings.toggleDockPin(appId),
        },
        {
          id: 'app-info',
          label: 'App Info',
          icon: 'info',
          onSelect: () => openAppInfo(appId),
        },
        ...(openForApp.length > 0
          ? [
              ...(openForApp.some((w) => w.state !== 'minimized')
                ? [
                    {
                      id: 'min-app',
                      label: 'Minimize Open Windows',
                      icon: 'minimize' as const,
                      onSelect: () => {
                        for (const w of openForApp) {
                          if (w.state !== 'minimized') kernel.windows.minimizeWindow(w.id);
                        }
                      },
                    },
                  ]
                : []),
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

    const snapZoneItems: Array<{ zone: SnapZone; label: string; shortcut?: string }> = [
      { zone: 'left', label: 'Left Half', shortcut: 'Alt+←' },
      { zone: 'right', label: 'Right Half', shortcut: 'Alt+→' },
      { zone: 'top-left', label: 'Top-Left Quarter' },
      { zone: 'top-right', label: 'Top-Right Quarter' },
      { zone: 'bottom-left', label: 'Bottom-Left Quarter' },
      { zone: 'bottom-right', label: 'Bottom-Right Quarter' },
    ];

    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'min',
          label: 'Minimize Window',
          icon: 'minimize',
          shortcut: 'Alt+M',
          onSelect: () => kernel.windows.minimizeWindow(win.id),
        },
        {
          id: 'max-restore',
          label: win.state === 'maximized' ? 'Restore Size' : 'Maximize Window',
          icon: win.state === 'maximized' ? 'restore' : 'maximize',
          shortcut: 'Alt+Enter',
          disabled: !win.maximizable,
          onSelect: () => kernel.windows.toggleMaximize(win.id),
        },
        {
          id: 'center-win',
          label: 'Center Window',
          icon: 'move',
          onSelect: () => kernel.windows.centerWindow(win.id),
        },
        {
          id: 'always-on-top',
          label: 'Always on Top',
          icon: 'pin',
          checked: Boolean(win.alwaysOnTop),
          onSelect: () => kernel.windows.toggleAlwaysOnTop(win.id),
        },
        {
          id: 'snap-submenu',
          label: 'Snap Window',
          icon: 'columns',
          disabled: !win.resizable,
          dividerBefore: true,
          submenu: snapZoneItems.map((entry) => ({
            id: `snap-${entry.zone}`,
            label: entry.label,
            shortcut: entry.shortcut,
            checked: win.state === `snapped-${entry.zone}`,
            onSelect: () => kernel.windows.snapWindow(win.id, entry.zone),
          })),
        },
        {
          id: 'move-ws-submenu',
          label: 'Move to Workspace',
          icon: 'layers',
          disabled: otherWorkspaces.length === 0,
          submenu: otherWorkspaces.map((ws) => ({
            id: `move-${ws.id}`,
            label: ws.name,
            icon: 'layers',
            onSelect: () => kernel.windows.moveWindowToWorkspace(win.id, ws.id),
          })),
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
          checked: ws.id === wsState.activeWorkspaceId,
          onSelect: () => {
            kernel.workspaces.switchWorkspace(ws.id);
            kernel.windows.focusWorkspaceTop(ws.id);
          },
        },
        {
          id: 'rename-ws',
          label: 'Rename Workspace',
          icon: 'edit',
          onSelect: () => setRenameWorkspaceId(ws.id),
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
          id: 'tile-ws-wins',
          label: 'Tile Windows in Workspace',
          icon: 'columns',
          dividerBefore: true,
          onSelect: () => kernel.windows.tileWorkspaceWindows(ws.id),
        },
        {
          id: 'cascade-ws-wins',
          label: 'Cascade Windows in Workspace',
          icon: 'layers',
          onSelect: () => kernel.windows.cascadeWorkspaceWindows(ws.id),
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
    const halfW = Math.floor(vw / 2);
    const remW = vw - halfW;
    const halfH = Math.floor(h / 2);
    const remH = h - halfH;

    switch (snapPreview) {
      case 'max':
        return { left: 0, top: 32, width: vw, height: h };
      case 'left':
        return { left: 0, top: 32, width: halfW, height: h };
      case 'right':
        return { left: halfW, top: 32, width: remW, height: h };
      case 'top-left':
        return { left: 0, top: 32, width: halfW, height: halfH };
      case 'top-right':
        return { left: halfW, top: 32, width: remW, height: halfH };
      case 'bottom-left':
        return { left: 0, top: 32 + halfH, width: halfW, height: remH };
      case 'bottom-right':
        return { left: halfW, top: 32 + halfH, width: remW, height: remH };
    }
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

  const handleRenameEntry = async () => {
    if (!renameTarget) return;
    const clean = renameDraft.trim();
    if (!clean || clean === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    try {
      await kernel.vfs.rename(renameTarget.path, joinPath(dirname(renameTarget.path), clean));
      setRenameTarget(null);
    } catch (err) {
      kernel.notifications.push({
        appId: 'com.toolbox.files',
        appName: 'Desktop',
        title: 'Rename failed',
        body: err instanceof Error ? err.message : 'Unable to rename item.',
        level: 'error',
        bypassRateLimit: true,
      });
    }
  };

  const handleDeleteEntry = async () => {
    if (!deleteTarget) return;
    try {
      await kernel.vfs.delete(deleteTarget.path, { recursive: true });
      setDeleteTarget(null);
    } catch (err) {
      kernel.notifications.push({
        appId: 'com.toolbox.files',
        appName: 'Desktop',
        title: 'Delete failed',
        body: err instanceof Error ? err.message : 'Unable to delete item.',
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
        renameRequestWorkspaceId={renameWorkspaceId}
        onRenameRequestHandled={() => setRenameWorkspaceId(null)}
      />

      <DesktopSurface
        kernel={kernel}
        apps={apps}
        appsById={appsById}
        onLaunchApp={launchApp}
        onOpenFile={openFile}
        onDesktopContextMenu={openDesktopContext}
        onShortcutContextMenu={openShortcutContext}
        onFileContextMenu={openDesktopFileContext}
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
        onTileWindows={() => kernel.windows.tileWorkspaceWindows(wsState.activeWorkspaceId)}
        onCloseAllWindows={() => void runtime.closeAllWindows()}
      />

      <NotificationCenter
        open={notifOpen}
        kernel={kernel}
        onClose={() => setNotifOpen(false)}
      />

      <WindowSwitcher
        open={switcher.open}
        windows={switcherWindows}
        selectedIndex={switcher.selectedIndex}
        appsById={appsById}
        onSelect={(winId) => {
          setSwitcher({ open: false, selectedIndex: 0 });
          kernel.windows.focusWindow(winId);
        }}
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

      <Dialog
        open={Boolean(renameTarget)}
        title={`Rename ${renameTarget?.name || ''}`}
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleRenameEntry()}>
              Rename
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="tb-rename-entry-name">New Name</label>
          <Input
            id="tb-rename-entry-name"
            value={renameDraft}
            autoFocus
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRenameEntry();
            }}
          />
        </div>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        title="Delete Item"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleDeleteEntry()}>
              Delete
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          Delete <strong>{deleteTarget?.name}</strong> from Desktop? This removes it permanently.
        </p>
      </Dialog>
    </div>
  );
}
