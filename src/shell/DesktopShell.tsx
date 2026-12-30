import './shell.css';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Button, Dialog, FileTypeIcon, Input } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import { PERMANENT_DOCK_APP_ID } from '@kernel/settings/settings-service';
import { preloadWallpaperImage, resolveWallpaperStyle, WALLPAPER_PRESETS } from '@kernel/settings/wallpapers';
import { dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat } from '@kernel/vfs/types';
import type { WindowRecord } from '@kernel/window-manager/window-manager';
import type { AppRuntime } from '@runtime/lifecycle';
import { getEffectiveCategory, getEffectiveTrustLevel } from '@runtime/app-policy';
import type { AppManifest } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { ActivityPopover } from './ActivityPopover';
import { BirthdayBanner } from './BirthdayBanner';
import { installLegacyShellParity } from './legacy-shell-parity';
import { handleAssistantShortcut, preloadMiniAssistant } from './assistant-shortcut';
import { AppLauncher, type LauncherFileEntry } from './AppLauncher';
import { ContextMenu } from './ContextMenu';
import { DesktopSurface } from './DesktopSurface';
import { Dock } from './Dock';
import { MissionControl, type MissionControlMode } from './MissionControl';
import { NotificationCenter } from './NotificationCenter';
import { PermissionDialog } from './PermissionDialog';
import { SystemMenu } from './SystemMenu';
import { TopBar } from './TopBar';
import { WindowFrame } from './WindowFrame';
import { WindowSwitcher } from './WindowSwitcher';
import { subscribeLegacyNavigation } from '@runtime/legacy-bridge/shell-bridge';
import type { ContextMenuItem } from './types';
import { useStore } from './useStore';
import { usePresence } from './use-presence';

export interface DesktopShellProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

export function DesktopShell({ kernel, runtime }: DesktopShellProps) {
  const installedApps = useStore(runtime.registry.store);
  const recentAppIds = useStore(runtime.recentAppIdsStore);
  const instances = useStore(runtime.instancesStore);
  const storeState = useStore(runtime.marketplace.store);
  const pendingPermission = useStore(runtime.permissions.pendingRequestStore);
  const entitlementsState = useStore(kernel.entitlements.store);
  const hasDevStudioAccess = useMemo(() => {
    void entitlementsState;
    return kernel.entitlements.can('dev.studio.local');
  }, [entitlementsState, kernel.entitlements]);

  useEffect(() => {
    installLegacyShellParity();
  }, []);

  const apps = useMemo<AppManifest[]>(
    () =>
      Object.values(installedApps)
        .filter((rec) => rec.enabled && (rec.manifest.id !== 'com.toolbox.studio' || hasDevStudioAccess))
        .map((rec) => rec.manifest),
    [installedApps, hasDevStudioAccess],
  );

  const appsById = useMemo(
    () =>
      new Map(
        Object.values(installedApps)
          .filter((rec) => rec.manifest.id !== 'com.toolbox.studio' || hasDevStudioAccess)
          .map((rec) => [rec.manifest.id, rec.manifest]),
      ),
    [installedApps, hasDevStudioAccess],
  );

  const storeListings = useMemo(
    () => Object.values(storeState.listings).sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)),
    [storeState.listings],
  );

  const winState = useStore(kernel.windows.store);
  const wsState = useStore(kernel.workspaces.store);
  const settings = useStore(kernel.settings.store);
  const resolvedTheme = useStore(kernel.settings.resolvedThemeStore);
  const customWallpaperUrl = useStore(kernel.settings.customWallpaperStore);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);

  const wallpaperStyle = useMemo(
    () =>
      resolveWallpaperStyle(
        settings.wallpaper,
        resolvedTheme,
        customWallpaperUrl,
        settings.wallpaperFit,
      ),
    [settings.wallpaper, resolvedTheme, customWallpaperUrl, settings.wallpaperFit],
  );

  // Smooth 450ms crossfade + preloading for wallpaper changes (retains previous if image fails to load)
  const [displayedBg, setDisplayedBg] = useState(wallpaperStyle.background);
  const [prevBg, setPrevBg] = useState<string | null>(null);
  const [wallpaperFadeKey, setWallpaperFadeKey] = useState(0);

  useEffect(() => {
    const nextBg = wallpaperStyle.background;
    if (nextBg === displayedBg) return;
    let cancelled = false;
    const commit = () => {
      if (cancelled) return;
      setPrevBg(displayedBg);
      setDisplayedBg(nextBg);
      setWallpaperFadeKey((k) => k + 1);
    };
    if (settings.wallpaper === 'custom' && customWallpaperUrl) {
      void preloadWallpaperImage(customWallpaperUrl).then((ok) => {
        if (ok) commit();
      });
    } else {
      commit();
    }
    return () => {
      cancelled = true;
    };
  }, [wallpaperStyle.background, displayedBg, settings.wallpaper, customWallpaperUrl]);

  useEffect(() => {
    if (!prevBg) return;
    const t = window.setTimeout(() => setPrevBg(null), 480);
    return () => window.clearTimeout(t);
  }, [prevBg, wallpaperFadeKey]);

  useEffect(() => {
    kernel.windows.setDockLayout({
      position: settings.dockPosition,
      size: settings.dockSize,
      autoHide: settings.dockAutoHide,
    });
  }, [kernel, settings.dockPosition, settings.dockSize, settings.dockAutoHide]);

  const [launcherOpen, setLauncherOpen] = useState(false);
  const [launcherFiles, setLauncherFiles] = useState<LauncherFileEntry[]>([]);
  const [systemMenuOpen, setSystemMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [missionMode, setMissionMode] = useState<MissionControlMode>(null);
  const [exposeAppId, setExposeAppId] = useState<string | null>(null);
  const [switcher, setSwitcher] = useState<{ open: boolean; selectedIndex: number }>({
    open: false,
    selectedIndex: 0,
  });
  const launcherPresence = usePresence(launcherOpen, 200);
  const systemMenuPresence = usePresence(systemMenuOpen, 200);
  const notifPresence = usePresence(notifOpen, 200);
  const activityPresence = usePresence(activityOpen, 200);
  const switcherPresence = usePresence(switcher.open, 180);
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

  useEffect(() => {
    if (!launcherOpen) return;
    let active = true;
    const scanHome = async () => {
      const results: LauncherFileEntry[] = [];
      const queue = ['/home'];
      while (queue.length > 0 && results.length < 150) {
        const dir = queue.shift()!;
        try {
          const entries = await kernel.vfs.readdir(dir);
          for (const entry of entries) {
            if (results.length >= 150) break;
            results.push({ path: entry.path, name: entry.name, kind: entry.kind });
            if (entry.kind === 'directory' && entry.path !== '/home/.Trash') {
              queue.push(entry.path);
            }
          }
        } catch {
          /* ignore inaccessible directories */
        }
      }
      if (active) setLauncherFiles(results);
    };
    void scanHome();
    return () => {
      active = false;
    };
  }, [launcherOpen, kernel]);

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

  // Route legacy hash navigation (#pdf-editor, #files, #assistant, #settings, #account, #about) & cross-tool events into DesktopShell
  useEffect(() => {
    const onOpenAbout = () => launchApp('com.toolbox.about');
    window.addEventListener('tb:open-about', onOpenAbout);
    const unsub = subscribeLegacyNavigation((req) => {
      if (req.kind === 'settings' && req.args?.section === 'about') {
        launchApp('com.toolbox.about');
        return;
      }
      const targetId = req.appId;
      if (!targetId) return;
      void (async () => {
        if (!runtime.registry.store.getState()[targetId]) {
          const listing = runtime.marketplace.store.getState().listings[targetId];
          if (listing) {
            await runtime.installPackage(listing.manifest, listing.source).catch(() => {});
          }
        }
        launchApp(targetId, req.args);
      })();
    });
    return () => {
      window.removeEventListener('tb:open-about', onOpenAbout);
      unsub();
    };
  }, [launchApp, runtime]);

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

  const openStore = useCallback(
    (storeAppId?: string) => {
      const existing = Object.values(instances).find((i) => i.appId === 'com.toolbox.apps');
      if (existing) {
        kernel.windows.focusWindow(existing.windowId);
        void runtime.interop.dispatch('open-store', { appId: storeAppId }, 'com.toolbox.apps');
      } else {
        launchApp('com.toolbox.apps', { tab: 'store', storeAppId });
      }
    },
    [instances, kernel, runtime, launchApp],
  );

  const handleInstallAndLaunch = useCallback(
    (listing: MarketplaceListing) => {
      const taskId = kernel.activity.startTask({
        appId: 'com.toolbox.apps',
        appName: 'Toolbox Store',
        title: `Installing ${listing.manifest.name}`,
      });
      void (async () => {
        await runtime.installPackage(listing.manifest, listing.source);
        await runtime.launchApp(listing.appId);
        kernel.activity.completeTask(taskId, 'Installed and launched');
        kernel.notifications.push({
          appId: 'com.toolbox.apps',
          appName: 'Toolbox Store',
          title: `Installed ${listing.manifest.name}`,
          body: 'Launched from Store.',
          bypassRateLimit: true,
        });
      })().catch((err) => {
        const message = err instanceof Error ? err.message : 'Unable to install package.';
        kernel.activity.failTask(taskId, message);
        kernel.notifications.push({
          appId: 'com.toolbox.apps',
          appName: 'Toolbox Store',
          title: 'Install failed',
          body: message,
          level: 'error',
          bypassRateLimit: true,
        });
      });
    },
    [kernel, runtime],
  );

      // Warm the mini Assistant chunk so the first Ctrl/Cmd+K is instant
      useEffect(() => {
        const id = window.setTimeout(preloadMiniAssistant, 1200);
        return () => window.clearTimeout(id);
      }, []);

      // Desktop environment keyboard shortcuts
      useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (handleAssistantShortcut(event, target)) return;

      if ((event.metaKey || event.ctrlKey) && event.key === '/') {
        event.preventDefault();
        launchApp('com.toolbox.settings');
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

      if (event.key === 'Escape' && focused?.state === 'fullscreen') {
        event.preventDefault();
        kernel.windows.restoreWindow(focused.id);
        return;
      }

      if ((event.altKey || event.ctrlKey) && !event.shiftKey && event.key === 'ArrowUp') {
        event.preventDefault();
        setExposeAppId(null);
        setMissionMode((m) => (m === 'mission-control' ? null : 'mission-control'));
        return;
      }

      if (event.altKey && event.key === 'ArrowDown' && focused) {
        event.preventDefault();
        setExposeAppId(focused.appId);
        setMissionMode((m) => (m === 'expose' ? null : 'expose'));
        return;
      }

      if (event.altKey && event.key.toLowerCase() === 'f' && focused) {
        event.preventDefault();
        kernel.windows.toggleFullscreen(focused.id);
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

      if (event.altKey && event.key.toLowerCase() === 't' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        const nextEnabled = !kernel.settings.store.getState().manualTilingEnabled;
        kernel.settings.setManualTilingEnabled(nextEnabled);
        if (nextEnabled) {
          kernel.windows.applyManualTiling(activeWsId);
        }
        return;
      }

      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        focused &&
        kernel.settings.store.getState().manualTilingEnabled
      ) {
        event.preventDefault();
        kernel.windows.swapTiledWindow(
          focused.id,
          event.key === 'ArrowLeft' ? 'prev' : 'next',
        );
        return;
      }

      const eventTarget = event.target as HTMLElement | null;
      const inEditable = Boolean(
        typeof eventTarget?.closest === 'function' &&
          eventTarget.closest('input, textarea, select, [contenteditable="true"], .cm-editor, .xterm'),
      );
      const mod = event.ctrlKey || event.metaKey;

      if (!inEditable && mod && !event.shiftKey && !event.altKey && event.code === 'Space') {
        event.preventDefault();
        setLauncherOpen((v) => !v);
        setSystemMenuOpen(false);
        setNotifOpen(false);
        return;
      }

      if (!inEditable && mod && event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        launchApp('com.toolbox.files');
        return;
      }

      if (!inEditable && mod && event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        launchApp('com.toolbox.settings');
        return;
      }

      if (!inEditable && mod && event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setNotifOpen((v) => !v);
        setSystemMenuOpen(false);
        return;
      }

      if (!inEditable && mod && event.shiftKey && event.key.toLowerCase() === 'q') {
        event.preventDefault();
        setSystemMenuOpen((v) => !v);
        setNotifOpen(false);
        return;
      }

      if (!inEditable && mod && event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        const wsWins = Object.values(kernel.windows.store.getState().windows).filter(
          (w) => w.workspaceId === activeWsId,
        );
        const anyVisible = wsWins.some((w) => w.state !== 'minimized');
        for (const w of wsWins) {
          if (anyVisible) kernel.windows.minimizeWindow(w.id);
          else kernel.windows.focusWindow(w.id);
        }
        return;
      }

      if (!inEditable && mod && event.altKey && event.key.toLowerCase() === 'm' && focused) {
        event.preventDefault();
        if (focused.maximizable) kernel.windows.toggleMaximize(focused.id);
        return;
      }

      if (!inEditable && mod && event.shiftKey && (event.key === '?' || event.key === '/')) {
        event.preventDefault();
        launchApp('com.toolbox.settings', { section: 'keyboard' });
        return;
      }

      if (!inEditable && mod && event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        kernel.settings.setEnvironmentMode('standard');
        return;
      }

      if (event.altKey && event.key === 'Enter' && focused) {
        event.preventDefault();
        kernel.windows.toggleMaximize(focused.id);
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

  // Reflow windows only when user explicitly enabled optional Pop!_OS-style manual tiling
  useEffect(() => {
    const scheduleTile = (workspaceId: string) => {
      if (!kernel.settings.store.getState().manualTilingEnabled) return;
      queueMicrotask(() => {
        if (kernel.settings.store.getState().manualTilingEnabled) {
          kernel.windows.applyManualTiling(workspaceId);
        }
      });
    };
    const offOpened = kernel.bus.on('window:opened', ({ workspaceId }) => scheduleTile(workspaceId));
    const offClosed = kernel.bus.on('window:closed', ({ workspaceId }) => scheduleTile(workspaceId));
    return () => {
      offOpened();
      offClosed();
    };
  }, [kernel]);

  const workspaceWindows = Object.values(winState.windows).filter(
    (w) => w.workspaceId === wsState.activeWorkspaceId,
  );
  const hasVisibleWindows = workspaceWindows.some((w) => w.state !== 'minimized');

  const openDesktopContext = (e: MouseEvent) => {
    const gradientPresets = WALLPAPER_PRESETS.filter((p) => p.kind === 'gradient');
    const solidPresets = WALLPAPER_PRESETS.filter((p) => p.kind === 'solid');

    const wallpaperSubmenu: ContextMenuItem[] = [
      {
        id: 'wp-random',
        label: 'Randomize Background',
        icon: 'refresh',
        onSelect: () => kernel.settings.randomizeWallpaper(),
      },
      {
        id: 'wp-restore-default',
        label: 'Restore Default Wallpaper',
        icon: 'restore',
        onSelect: () => kernel.settings.restoreDefaultWallpaper(),
      },
      {
        id: 'wp-upload',
        label: 'Upload Custom Wallpaper...',
        icon: 'upload',
        onSelect: () => wallpaperInputRef.current?.click(),
      },
      ...(customWallpaperUrl
        ? [
            {
              id: 'wp-custom',
              label: 'Custom Wallpaper',
              icon: 'image' as const,
              checked: settings.wallpaper === 'custom',
              onSelect: () => kernel.settings.setWallpaper('custom'),
            },
            {
              id: 'wp-clear-custom',
              label: 'Remove Custom Wallpaper',
              icon: 'trash' as const,
              danger: true,
              onSelect: () => void kernel.settings.clearCustomWallpaper(),
            },
          ]
        : []),
      { id: 'wp-sec-grad', type: 'section', label: 'Gradients' },
      ...gradientPresets.map((wp) => ({
        id: `wp-${wp.id}`,
        label: wp.label,
        checked: settings.wallpaper === wp.id,
        onSelect: () => kernel.settings.setWallpaper(wp.id),
      })),
      { id: 'wp-sec-solid', type: 'section', label: 'Solid Colors' },
      ...solidPresets.map((wp) => ({
        id: `wp-${wp.id}`,
        label: wp.label,
        checked: settings.wallpaper === wp.id,
        onSelect: () => kernel.settings.setWallpaper(wp.id),
      })),
    ];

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
          icon: 'layers',
          dividerBefore: true,
          submenu: [
            {
              id: 'mission-ctrl',
              label: 'Mission Control',
              icon: 'layers',
              shortcut: 'Alt+Up',
              onSelect: () => {
                setExposeAppId(null);
                setMissionMode('mission-control');
              },
            },
            {
              id: 'cascade-wins',
              label: 'Cascade Windows',
              icon: 'columns',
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
          id: 'browse-store',
          label: 'Browse Toolbox Store',
          icon: 'apps',
          onSelect: () => openStore(),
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
          id: 'wallpaper-submenu',
          label: 'Wallpaper',
          icon: 'image',
          dividerBefore: true,
          submenu: wallpaperSubmenu,
        },
        {
          id: 'show-desktop-icons',
          label: 'Show Desktop Icons',
          icon: 'grid',
          checked: settings.showDesktopIcons,
          onSelect: () => kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons),
        },
        {
          id: 'arrange-desktop',
          label: 'Reset Desktop Arrangement',
          icon: 'refresh',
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
          iconNode: (
            <FileTypeIcon
              name={stat.name}
              kind={stat.kind === 'directory' ? 'folder' : stat.mimeType || 'file'}
              size={14}
            />
          ),
          onSelect: () => openFile(stat.path),
        },
        ...(stat.kind === 'directory'
          ? [
              {
                id: 'pin-folder-dock',
                label: settings.pinnedFolders.includes(stat.path)
                  ? 'Remove from Dock'
                  : 'Pin to Dock',
                icon: 'pin' as const,
                checked: settings.pinnedFolders.includes(stat.path),
                onSelect: () => kernel.settings.toggleDockFolderPin(stat.path),
              },
            ]
          : []),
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
          label: 'Move to Trash',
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
        ...(appId !== PERMANENT_DOCK_APP_ID
          ? [
              {
                id: 'pin-dock',
                label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
                icon: 'pin' as const,
                checked: pinnedDock,
                onSelect: () => kernel.settings.toggleDockPin(appId),
              },
            ]
          : []),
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
        ...(appId !== PERMANENT_DOCK_APP_ID
          ? [
              {
                id: 'pin-toggle',
                label: pinnedDock ? 'Unpin from Dock' : 'Pin to Dock',
                icon: 'pin' as const,
                checked: pinnedDock,
                onSelect: () => kernel.settings.toggleDockPin(appId),
              },
            ]
          : []),
        {
          id: 'app-info',
          label: 'App Info',
          icon: 'info',
          onSelect: () => openAppInfo(appId),
        },
        ...(openForApp.length > 0
          ? [
              {
                id: 'expose-app',
                label: 'Show All Windows',
                icon: 'layers' as const,
                shortcut: 'Alt+↓',
                dividerBefore: true,
                onSelect: () => {
                  setExposeAppId(appId);
                  setMissionMode('expose');
                },
              },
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

  const openDockFolderContext = (e: MouseEvent, folderPath: string) => {
    const parent = dirname(folderPath);
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-folder',
          label: 'Open in Files',
          icon: 'folder',
          onSelect: () => void runtime.launchApp('com.toolbox.files', { path: folderPath }),
        },
        ...(parent && parent !== folderPath
          ? [
              {
                id: 'show-parent',
                label: 'Show Enclosing Folder',
                icon: 'externalLink' as const,
                onSelect: () => void runtime.launchApp('com.toolbox.files', { path: parent }),
              },
            ]
          : []),
        {
          id: 'remove-folder-dock',
          label: 'Remove from Dock',
          icon: 'trash',
          danger: true,
          dividerBefore: true,
          onSelect: () => kernel.settings.unpinFolderFromDock(folderPath),
        },
      ],
    });
  };

  const openTrashContext = (e: MouseEvent) => {
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open-trash',
          label: 'Open Trash',
          icon: 'trash',
          onSelect: () => void runtime.launchApp('com.toolbox.files', { path: '/home/.Trash' }),
        },
        {
          id: 'empty-trash',
          label: 'Empty Trash',
          icon: 'trash',
          danger: true,
          dividerBefore: true,
          onSelect: () => {
            void kernel.vfs.emptyTrash().then((count) => {
              kernel.notifications.push({
                appId: 'com.toolbox.files',
                appName: 'Files',
                title: count > 0 ? `Emptied Trash (${count} ${count === 1 ? 'item' : 'items'})` : 'Trash is already empty',
                bypassRateLimit: true,
              });
            });
          },
        },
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
          id: 'fullscreen-toggle',
          label: win.state === 'fullscreen' ? 'Exit Fullscreen' : 'Toggle Fullscreen',
          icon: win.state === 'fullscreen' ? 'restore' : 'externalLink',
          shortcut: 'Alt+F',
          disabled: !win.maximizable,
          onSelect: () => kernel.windows.toggleFullscreen(win.id),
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
          id: 'expose-win',
          label: 'Show All App Windows',
          icon: 'layers',
          shortcut: 'Alt+↓',
          dividerBefore: true,
          onSelect: () => {
            setExposeAppId(win.appId);
            setMissionMode('expose');
          },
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
          id: 'cascade-ws-wins',
          label: 'Cascade Windows in Workspace',
          icon: 'layers',
          dividerBefore: true,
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
    const taskId = kernel.activity.startTask({
      appId: 'com.toolbox.files',
      appName: 'Desktop',
      title: `Moving ${deleteTarget.name} to Trash`,
    });
    try {
      await kernel.vfs.moveToTrash(deleteTarget.path);
      kernel.activity.completeTask(taskId, 'Moved to /home/.Trash');
      setDeleteTarget(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to move item to Trash.';
      kernel.activity.failTask(taskId, message);
      kernel.notifications.push({
        appId: 'com.toolbox.files',
        appName: 'Desktop',
        title: 'Move to Trash failed',
        body: message,
        level: 'error',
        bypassRateLimit: true,
      });
    }
  };

      return (
        <div className="tb-shell">
          <BirthdayBanner />
          {prevBg ? (
            <div
              className="tb-wallpaper-layer"
              style={{ background: prevBg }}
              aria-hidden="true"
            />
          ) : null}
          <div
            key={wallpaperFadeKey}
            className={`tb-wallpaper-layer ${prevBg ? 'tb-wallpaper-layer--next' : ''}`.trim()}
            data-wallpaper={settings.wallpaper}
            style={{ background: displayedBg }}
            aria-hidden="true"
          />
          {settings.wallpaperDim ? (
            <div
              className="tb-wallpaper-layer"
              style={{ background: 'rgba(0, 0, 0, 0.24)' }}
              aria-hidden="true"
            />
          ) : null}
      <input
        ref={wallpaperInputRef}
        type="file"
        accept="image/*"
        hidden
        aria-label="Upload custom desktop wallpaper"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const taskId = kernel.activity.startTask({
            appId: 'com.toolbox.settings',
            appName: 'Desktop',
            title: `Setting wallpaper: ${file.name}`,
          });
          void kernel.settings
            .uploadCustomWallpaper(file)
            .then(() => {
              kernel.activity.completeTask(taskId, 'Custom wallpaper applied');
            })
            .catch((err) => {
              const message = err instanceof Error ? err.message : 'Could not apply wallpaper.';
              kernel.activity.failTask(taskId, message);
              kernel.notifications.push({
                appId: 'com.toolbox.settings',
                appName: 'Desktop',
                title: 'Wallpaper upload failed',
                body: message,
                level: 'error',
                bypassRateLimit: true,
              });
            });
        }}
      />
      <TopBar
        kernel={kernel}
        appsById={appsById}
        systemMenuOpen={systemMenuOpen}
        notifOpen={notifOpen}
        activityOpen={activityOpen}
        onToggleSystemMenu={() => {
          setSystemMenuOpen((v) => !v);
          setNotifOpen(false);
          setActivityOpen(false);
        }}
        onToggleNotif={() => {
          setNotifOpen((v) => !v);
          setSystemMenuOpen(false);
          setActivityOpen(false);
        }}
        onToggleActivity={() => {
          setActivityOpen((v) => !v);
          setSystemMenuOpen(false);
          setNotifOpen(false);
        }}
        onOpenLauncher={() => {
          setLauncherOpen(true);
          setSystemMenuOpen(false);
          setNotifOpen(false);
          setActivityOpen(false);
        }}
        onOpenWorkspaceContext={openWorkspaceContext}
        onLaunchApp={launchApp}
        onCloseInstance={(instId) => void runtime.closeInstance(instId)}
        onOpenMissionControl={() => {
          setExposeAppId(null);
          setMissionMode((m) => (m === 'mission-control' ? null : 'mission-control'));
        }}
        onOpenExpose={(appId) => {
          setExposeAppId(appId);
          setMissionMode('expose');
        }}
        onOpenStore={() => openStore()}
        onNewDesktopFolder={() => {
          setNewEntryName('New Folder');
          setNewEntryDialog({ kind: 'folder' });
        }}
        onNewDesktopNote={() => {
          setNewEntryName('Untitled.txt');
          setNewEntryDialog({ kind: 'file' });
        }}
        renameRequestWorkspaceId={renameWorkspaceId}
        onRenameRequestHandled={() => setRenameWorkspaceId(null)}
      />

      <DesktopSurface
        kernel={kernel}
        apps={apps}
        appsById={appsById}
        usesLightLabels={wallpaperStyle.usesLightDesktopLabels}
        showDesktopIcons={settings.showDesktopIcons}
        onLaunchApp={launchApp}
        onOpenFile={openFile}
        onDesktopContextMenu={openDesktopContext}
        onShortcutContextMenu={openShortcutContext}
        onFileContextMenu={openDesktopFileContext}
      />

      {dragActive ? <div className="tb-drag-shield" aria-hidden="true" /> : null}

      <div key={wsState.activeWorkspaceId} className="tb-workspace-layer">
        {workspaceWindows.map((win) => (
          <WindowFrame
            key={win.id}
            kernel={kernel}
            runtime={runtime}
            win={win}
            focused={winState.focusedWindowId === win.id}
            onDragStateChange={setDragActive}
            onWindowContextMenu={openWindowContext}
          />
        ))}
      </div>

      {settings.dockVisible ? (
        <Dock
          kernel={kernel}
          appsById={appsById}
          position={settings.dockPosition}
          size={settings.dockSize}
          autoHide={settings.dockAutoHide}
          onLaunchApp={launchApp}
          onOpenFolder={(folderPath) =>
            void runtime.launchApp('com.toolbox.files', { path: folderPath })
          }
          onDockContextMenu={openDockContext}
          onDockFolderContextMenu={openDockFolderContext}
          onTrashContextMenu={openTrashContext}
          onDropAppOnTrash={(appId) => {
            const rec = runtime.registry.get(appId);
            if (!rec) return;
            if (rec.manifest.class === 'system') {
              kernel.notifications.push({
                appId: 'com.toolbox.files',
                appName: 'Files',
                title: `"${rec.manifest.name}" cannot be deleted`,
                body: 'Built-in system tools cannot be uninstalled.',
                bypassRateLimit: true,
              });
              return;
            }
            void runtime.launchApp('com.toolbox.files', { path: '/Tools', deleteToolId: appId });
          }}
          onReorderPinned={(fromId, toId) => kernel.settings.reorderPinnedApps(fromId, toId)}
          onOpenTrash={() => void runtime.launchApp('com.toolbox.files', { path: '/home/.Trash' })}
        />
      ) : null}

          <AppLauncher
            open={launcherOpen}
            closing={launcherPresence.closing}
        kernel={kernel}
        apps={apps}
        recentAppIds={recentAppIds}
        storeListings={storeListings}
        vfsFiles={launcherFiles}
        onClose={() => setLauncherOpen(false)}
        onLaunchApp={launchApp}
        onOpenStore={openStore}
        onInstallAndLaunch={handleInstallAndLaunch}
        onOpenFile={openFile}
        onOpenMissionControl={() => {
          setExposeAppId(null);
          setMissionMode('mission-control');
        }}
      />

          <SystemMenu
            open={systemMenuOpen}
            closing={systemMenuPresence.closing}
        kernel={kernel}
        onClose={() => setSystemMenuOpen(false)}
        onLaunchApp={launchApp}
        onOpenStore={() => openStore()}
        onCloseAllWindows={() => void runtime.closeAllWindows()}
        onRestartDesktop={() => {
          setLauncherOpen(false);
          setNotifOpen(false);
          setActivityOpen(false);
          setMissionMode(null);
          setCtxMenu((prev) => ({ ...prev, open: false }));
          void runtime.closeAllWindows().then(() => {
            kernel.windows.clearFocus();
            kernel.notifications.push({
              appId: 'com.toolbox.shell',
              appName: 'Toolbox Desktop',
              title: 'Desktop Environment restarted',
              body: 'Workspace layout reset. Your files and settings were preserved.',
              bypassRateLimit: true,
            });
          });
        }}
      />

          <NotificationCenter
            open={notifOpen}
            closing={notifPresence.closing}
        kernel={kernel}
        runtime={runtime}
        onClose={() => setNotifOpen(false)}
      />

          <ActivityPopover
            open={activityOpen}
            closing={activityPresence.closing}
        kernel={kernel}
        onClose={() => setActivityOpen(false)}
      />

          <WindowSwitcher
            open={switcher.open}
            closing={switcherPresence.closing}
        windows={switcherWindows}
        selectedIndex={switcher.selectedIndex}
        appsById={appsById}
        onSelect={(winId) => {
          setSwitcher({ open: false, selectedIndex: 0 });
          kernel.windows.focusWindow(winId);
        }}
      />

      <MissionControl
        mode={missionMode}
        exposeAppId={exposeAppId}
        kernel={kernel}
        windows={Object.values(winState.windows)}
        workspaces={wsState.workspaces}
        activeWorkspaceId={wsState.activeWorkspaceId}
        appsById={appsById}
        onSelectWindow={(win) => {
          if (win.workspaceId !== wsState.activeWorkspaceId) {
            kernel.workspaces.switchWorkspace(win.workspaceId);
          }
          kernel.windows.focusWindow(win.id);
        }}
        onCloseWindow={(instanceId) => void runtime.closeInstance(instanceId)}
        onMoveWindowToWorkspace={(windowId, wsId) => kernel.windows.moveWindowToWorkspace(windowId, wsId)}
        onSwitchWorkspace={(wsId) => {
          kernel.workspaces.switchWorkspace(wsId);
          kernel.windows.focusWorkspaceTop(wsId);
        }}
        onCreateWorkspace={() => {
          const ws = kernel.workspaces.createWorkspace();
          kernel.windows.focusWorkspaceTop(ws.id);
        }}
        onClose={() => {
          setMissionMode(null);
          setExposeAppId(null);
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
        request={
          pendingPermission
            ? (() => {
                const rec = runtime.registry.get(pendingPermission.appId);
                return rec
                  ? {
                      ...pendingPermission,
                      appIcon: rec.manifest.icon,
                      category: getEffectiveCategory(rec),
                      trustLevel: getEffectiveTrustLevel(rec),
                      publisherName: rec.manifest.developer.name,
                    }
                  : pendingPermission;
              })()
            : null
        }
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
        title="Move to Trash"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void handleDeleteEntry()}>
              Move to Trash
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          Move <strong>{deleteTarget?.name}</strong> to Trash? You can restore it anytime from Trash.
        </p>
      </Dialog>
    </div>
  );
}
