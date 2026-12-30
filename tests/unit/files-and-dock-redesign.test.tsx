import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';
import {
  DOCK_DND_KIND_APP,
  DOCK_DND_KIND_FOLDER,
  DOCK_DND_MIME,
  parseDockDropPayload,
} from '@shell/dock-dnd';
import { FilesBreadcrumbs } from '@apps/file-manager/FilesBreadcrumbs';

describe('macOS Dock (Draggable, Right-Clickable, Apps & Folders Only) & Files Redesign', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
  });

  it('strictly accepts Apps and Folders in Dock drop payloads and rejects arbitrary files', () => {
    const makeDt = (raw: string): DataTransfer =>
      ({
        types: [DOCK_DND_MIME],
        getData: (type: string) => (type === DOCK_DND_MIME ? raw : ''),
      }) as unknown as DataTransfer;

    expect(parseDockDropPayload(makeDt(JSON.stringify({ kind: 'app', appId: 'com.toolbox.files' })))).toEqual({
      kind: 'app',
      appId: 'com.toolbox.files',
    });
    expect(parseDockDropPayload(makeDt(JSON.stringify({ kind: 'folder', path: '/home/Projects' })))).toEqual({
      kind: 'folder',
      path: '/home/Projects',
      name: undefined,
    });
    // Regular files must be rejected
    expect(parseDockDropPayload(makeDt(JSON.stringify({ kind: 'file', path: '/home/readme.txt' })))).toBeNull();
  });

  it('allows dragging folders from Files sidebar into Dock and right-clicking Dock folders & Trash', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files');

    // Drag a folder from Files sidebar onto the Dock dropzone
    const dockNav = screen.getByRole('navigation', { name: 'Application Dock' });
    const projectsSidebarBtn = (await screen.findAllByRole('button', { name: 'Projects' }))[0]!;
    expect(projectsSidebarBtn.getAttribute('draggable')).toBe('true');

    const transferStore: Record<string, string> = {};
    const dt = {
      types: [DOCK_DND_MIME, 'text/plain'],
      setData: (k: string, v: string) => {
        transferStore[k] = v;
      },
      getData: (k: string) => transferStore[k] || '',
      effectAllowed: 'copyMove',
      dropEffect: 'copy',
    };

    fireEvent.dragStart(projectsSidebarBtn, { dataTransfer: dt });
    fireEvent.dragOver(dockNav, { dataTransfer: dt });
    fireEvent.drop(dockNav, { dataTransfer: dt });

    expect(kernel.settings.store.getState().pinnedFolders).toContain('/home/Projects');
    const dockFolderBtn = await screen.findByRole('button', { name: 'Projects folder' });
    expect(dockFolderBtn.getAttribute('draggable')).toBe('true');

    // Right-clicking the pinned folder in the Dock opens macOS-style folder menu
    fireEvent.contextMenu(dockFolderBtn, { clientX: 300, clientY: 600 });
    expect(screen.getByRole('menuitem', { name: 'Open in Files' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Show Enclosing Folder' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from Dock' }));
    expect(kernel.settings.store.getState().pinnedFolders).not.toContain('/home/Projects');

    // Right-clicking Trash in Dock opens Trash context menu
    const trashBtn = within(dockNav).getByRole('button', { name: 'Trash' });
    fireEvent.contextMenu(trashBtn, { clientX: 400, clientY: 600 });
    expect(screen.getByRole('menuitem', { name: 'Open Trash' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Empty Trash' })).toBeTruthy();
  });

  it('supports Files default List View, Starred, Recent, Trash restore, and bulk action bar', async () => {
    await kernel.vfs.writeFile('/home/Documents/alpha.txt', 'Alpha content');
    await kernel.vfs.writeFile('/home/Documents/beta.txt', 'Beta content');

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files', { path: '/home/Documents' });

    // Application is named Files (never File Manager), hides Storage meter in Local mode, and opens in List View
    expect(await screen.findByRole('dialog', { name: 'Files' })).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Files list' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /Preview —/ })).toBeNull();
    expect(screen.queryByLabelText('Storage usage')).toBeNull();

    // Local/Online storage dropdown opens availability dialog immediately when switching to Online while signed out
    fireEvent.click(screen.getByLabelText('Storage location'));
    fireEvent.click(await screen.findByRole('option', { name: 'Online' }));
    expect(await screen.findByText('Online Storage Unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Multi-select opens contextual Bulk Action Bar
    const alphaCheck = await screen.findByLabelText('Select alpha.txt');
    const betaCheck = screen.getByLabelText('Select beta.txt');
    fireEvent.click(alphaCheck);
    fireEvent.click(betaCheck);
    expect(screen.getByText('2 items selected')).toBeTruthy();

    // Star alpha.txt via context menu and verify Starred sidebar view
    const alphaRow = screen.getByText('alpha.txt').closest('tr')!;
    fireEvent.contextMenu(alphaRow, { clientX: 200, clientY: 200 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Star' }));
    fireEvent.click(screen.getByRole('button', { name: /Starred/ }));
    expect(await screen.findByText('alpha.txt')).toBeTruthy();

    // Recent view lists real files from VFS
    fireEvent.click(screen.getByRole('button', { name: 'Recent' }));
    expect(await screen.findByText('alpha.txt')).toBeTruthy();

    // Move beta.txt to Trash, then restore from Trash
    await kernel.vfs.moveToTrash('/home/Documents/beta.txt');
    const sidebarNav = screen.getByLabelText('Files navigation');
    fireEvent.click(within(sidebarNav).getByRole('button', { name: /Trash/ }));
    expect(await screen.findByRole('heading', { name: 'Trash' })).toBeTruthy();
    const trashedBeta = await screen.findByText('beta.txt');
    fireEvent.contextMenu(trashedBeta.closest('tr')!, { clientX: 220, clientY: 220 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Restore' }));
    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Documents/beta.txt')).toBe(true);
    });
  });

  it('truncates deep breadcrumb paths cleanly with a clickable overflow menu', () => {
    const onNavigate = vi.fn();
    render(
      <FilesBreadcrumbs
        cwd="/home/Projects/Toolbox/Docs/Architecture"
        virtualSection={null}
        onNavigate={onNavigate}
      />,
    );

    const overflowBtn = screen.getByRole('button', { name: 'Show hidden parent folders' });
    fireEvent.click(overflowBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Projects' }));
    expect(onNavigate).toHaveBeenCalledWith('/home/Projects');
  });

  it('removes Applications from Dock, makes Files the sole permanent Dock item, and restricts Spotlight to menubar & shortcut', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Applications / Launcher button is removed from the Dock
    const dockNav = screen.getByRole('navigation', { name: 'Application Dock' });
    expect(within(dockNav).queryByRole('button', { name: 'Application Launcher' })).toBeNull();

    // Spotlight opens via menubar button and keyboard shortcut
    fireEvent.click(screen.getByRole('button', { name: 'Open Application Launcher' }));
    expect(await screen.findByLabelText('Search installed applications')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('Search installed applications')).toBeNull();
    });
    fireEvent.keyDown(window, { key: ' ', code: 'Space', ctrlKey: true });
    expect(await screen.findByLabelText('Search installed applications')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });

    // Desktop right-click context menu does NOT expose Open Application Launcher
    const desktop = document.querySelector('.tb-desktop-surface')!;
    fireEvent.contextMenu(desktop, { clientX: 200, clientY: 200 });
    expect(screen.queryByRole('menuitem', { name: 'Open Application Launcher' })).toBeNull();

    // Files is permanent in Dock; other pinned apps can be unpinned
    kernel.settings.unpinFromDock('com.toolbox.files');
    expect(kernel.settings.store.getState().pinnedApps).toContain('com.toolbox.files');

    kernel.settings.unpinFromDock('com.toolbox.calculator');
    expect(kernel.settings.store.getState().pinnedApps).not.toContain('com.toolbox.calculator');

    // Right-clicking Files in Dock omits Unpin from Dock; right-clicking Terminal shows Unpin from Dock
    const filesDockBtn = within(dockNav).getByRole('button', { name: 'Files' });
    fireEvent.contextMenu(filesDockBtn, { clientX: 120, clientY: 700 });
    expect(screen.queryByRole('menuitem', { name: /Unpin from Dock/i })).toBeNull();

    const terminalDockBtn = within(dockNav).getByRole('button', { name: 'Terminal' });
    fireEvent.contextMenu(terminalDockBtn, { clientX: 180, clientY: 700 });
    expect(screen.getByRole('menuitem', { name: 'Unpin from Dock' })).toBeTruthy();
  });

  it('lists installed workspace tools in Files -> Tools, launches on double-click, and supports dragging tools to Dock', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files');

    const sidebarNav = await screen.findByLabelText('Files navigation');
    fireEvent.click(within(sidebarNav).getByRole('button', { name: /^Tools/ }));

    expect(await screen.findByRole('heading', { name: 'Tools' })).toBeTruthy();
    const toolsTable = await screen.findByRole('table', { name: 'Installed tools list' });
    const calcCell = within(toolsTable).getByText('Calculator');
    const calcRow = calcCell.closest('tr')!;
    expect(calcRow.getAttribute('draggable')).toBe('true');

    // Dragging a tool row onto Dock sets a valid Dock app payload
    const transferStore: Record<string, string> = {};
    const dt = {
      types: [DOCK_DND_MIME, 'text/plain'],
      setData: (k: string, v: string) => {
        transferStore[k] = v;
      },
      getData: (k: string) => transferStore[k] || '',
      effectAllowed: 'copyMove',
      dropEffect: 'copy',
    };
    kernel.settings.unpinFromDock('com.toolbox.calculator');
    expect(kernel.settings.store.getState().pinnedApps).not.toContain('com.toolbox.calculator');

    const dockNav = screen.getByRole('navigation', { name: 'Application Dock' });
    fireEvent.dragStart(calcRow, { dataTransfer: dt });
    fireEvent.dragOver(dockNav, { dataTransfer: dt });
    fireEvent.drop(dockNav, { dataTransfer: dt });
    expect(kernel.settings.store.getState().pinnedApps).toContain('com.toolbox.calculator');

    // Double-clicking a tool row launches it
    fireEvent.doubleClick(calcRow);
    expect(await screen.findByRole('dialog', { name: 'Calculator' })).toBeTruthy();
  });

  it('uses Burgundy instead of Crimson, removes Custom accent colour, and sends native test notifications', async () => {
    // Legacy crimson migrates to burgundy; arbitrary custom hex falls back to default
    kernel.settings.setAccentColor('crimson');
    expect(kernel.settings.store.getState().accentColor).toBe('burgundy');
    kernel.settings.setAccentColor('#123456');
    expect(kernel.settings.store.getState().accentColor).toBe('default');

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.settings');

    // Appearance tab is active by default in Settings
    expect(await screen.findByRole('button', { name: 'Accent Burgundy' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accent Crimson' })).toBeNull();
    expect(screen.queryByLabelText('Custom accent colour')).toBeNull();

    // Open Notifications tab and send test notification -> renders native toast without legacy #toolbox-toast-container
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send Test Notification' }));
    expect(await screen.findByText('Toolbox Notification Test')).toBeTruthy();
    expect(document.getElementById('toolbox-toast-container')).toBeNull();

    // TopBar omits Guest / Account and System Info chip
    expect(screen.queryByRole('button', { name: 'Account and System Info' })).toBeNull();

    // Typography sits under Personalise and omits Live Typography Specimen
    fireEvent.click(screen.getByRole('button', { name: 'Typography' }));
    expect(screen.queryByText('Live Typography Specimen')).toBeNull();

    // About Toolbox omits "The Toolbox story" and "Become a supporter"
    fireEvent.click(screen.getByRole('button', { name: 'About Toolbox' }));
    expect(screen.queryByRole('button', { name: 'The Toolbox story' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Become a supporter' })).toBeNull();
  }, 15000);

  it('keeps Spotlight and Quick Settings uncluttered (no pin buttons, no Spotlight/v2.0 footers, no Typography/Quick Controls, online-only storage)', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Spotlight omits "Toolbox Spotlight" label and all Pin/Pinned buttons
    fireEvent.click(screen.getByRole('button', { name: 'Open Application Launcher' }));
    const launcher = await screen.findByRole('dialog', { name: 'Application Launcher' });
    expect(within(launcher).queryByText('Toolbox Spotlight')).toBeNull();
    expect(within(launcher).queryByRole('button', { name: /dock/i })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });

    // Quick Settings omits Typography, Quick Controls, Virtual Filesystem (for guest/local), and Toolbox Environment v2.0
    fireEvent.click(screen.getByRole('button', { name: 'Toolbox' }));
    const quickMenu = await screen.findByRole('menu', { name: 'Quick Settings' });
    expect(within(quickMenu).queryByText('Typography')).toBeNull();
    expect(within(quickMenu).queryByText('Quick Controls')).toBeNull();
    expect(within(quickMenu).queryByText('Virtual Filesystem')).toBeNull();
    expect(within(quickMenu).queryByText('Online Storage')).toBeNull();
    expect(within(quickMenu).queryByText('Toolbox Environment v2.0')).toBeNull();
    expect(within(quickMenu).getByText('Appearance')).toBeTruthy();
    expect(within(quickMenu).getByText('Dock Position')).toBeTruthy();
  });

  it('leaves an empty gap with zero after-image when dragging from Dock, and opens a live gap when dragging into Dock', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const dockNav = screen.getByRole('navigation', { name: 'Application Dock' });
    const terminalBtn = within(dockNav).getByRole('button', { name: 'Terminal' });

    const transferStore: Record<string, string> = {};
    const dt = {
      types: [DOCK_DND_MIME, DOCK_DND_KIND_APP, 'text/plain'],
      setData: (k: string, v: string) => {
        transferStore[k] = v;
      },
      getData: (k: string) => transferStore[k] || '',
      effectAllowed: 'copyMove',
      dropEffect: 'move',
    };

    // Start dragging Terminal from Dock -> source hides off-flow and leaves an empty gap (no after-image)
    fireEvent.dragStart(terminalBtn, { dataTransfer: dt });
    await waitFor(() => {
      expect(terminalBtn.className).toContain('is-drag-hidden');
      expect(dockNav.querySelector('.tb-dock-gap[data-dock-gap="app"]')).toBeTruthy();
    });
    fireEvent.dragEnd(terminalBtn, { dataTransfer: dt, clientX: 0, clientY: 0 });
    await waitFor(() => {
      expect(dockNav.querySelector('.tb-dock-gap')).toBeNull();
    });

    // Dragging an external folder over the Dock opens an empty folder gap before dropping
    const folderDt = {
      types: [DOCK_DND_MIME, DOCK_DND_KIND_FOLDER, 'text/plain'],
      setData: () => {},
      getData: (k: string) =>
        k === DOCK_DND_MIME ? JSON.stringify({ kind: 'folder', path: '/home/Documents', name: 'Documents' }) : '',
      effectAllowed: 'copyMove',
      dropEffect: 'copy',
    };
    fireEvent.dragOver(dockNav, { dataTransfer: folderDt, clientX: 400, clientY: 750 });
    expect(dockNav.querySelector('.tb-dock-gap[data-dock-gap="folder"]')).toBeTruthy();
    fireEvent.drop(dockNav, { dataTransfer: folderDt, clientX: 400, clientY: 750 });
    expect(kernel.settings.store.getState().pinnedFolders).toContain('/home/Documents');
    expect(dockNav.querySelector('.tb-dock-gap')).toBeNull();
  });

  it('allows deleting installed non-system tools from Files -> Tools (with dependent-app protection and system-tool protection)', async () => {
    const makeTool = (id: string, name: string, deps?: Record<string, string>) => ({
      manifest: {
        schemaVersion: 1 as const,
        id,
        name,
        shortName: name,
        version: '1.0.0',
        description: `${name} description`,
        class: 'developer' as const,
        category: 'utilities' as const,
        developer: { id: 'dev.local', name: 'Local Dev' },
        icon: { kind: 'builtin' as const, name: 'apps' as const },
        runtime: { mode: 'sandbox-iframe' as const, entry: 'index.html', minSdkVersion: '1.0.0' },
        window: {
          defaultWidth: 520,
          defaultHeight: 400,
          minWidth: 320,
          minHeight: 240,
          resizable: true,
          maximizable: true,
          singleton: false,
        },
        permissions: [] as [],
        dependencies: deps,
      },
      source: { html: `<!doctype html><html><body>${name}</body></html>`, css: '', js: '' },
    });

    const baseTool = makeTool('dev.local.base', 'Base Utility');
    const depTool = makeTool('dev.local.consumer', 'Consumer App', { 'dev.local.base': '^1.0.0' });
    await runtime.installPackage(baseTool.manifest, baseTool.source);
    await runtime.installPackage(depTool.manifest, depTool.source);
    kernel.settings.pinToDock('dev.local.consumer');

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files', { path: '/Tools' });

    const toolsTable = await screen.findByRole('table', { name: 'Installed tools list' });

    // Built-in system tools have NO Delete Tool menu item
    const calcRow = within(toolsTable).getByText('Calculator').closest('tr')!;
    fireEvent.contextMenu(calcRow, { clientX: 200, clientY: 200 });
    expect(screen.queryByRole('menuitem', { name: /Delete Tool/i })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });

    // Deleting a depended-on tool blocks until explicit Force Delete confirmation
    const baseRow = within(toolsTable).getByText('Base Utility').closest('tr')!;
    fireEvent.contextMenu(baseRow, { clientX: 200, clientY: 240 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete Tool/i }));

    expect(await screen.findByText('Other installed tools depend on this tool')).toBeTruthy();
    const forceBtn = screen.getByRole('button', { name: 'Force Delete Tool' }) as HTMLButtonElement;
    expect(forceBtn.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(runtime.registry.get('dev.local.base')).toBeTruthy();

    // Dragging an independent tool onto Trash in the Files sidebar opens Delete Tool confirmation and removes it + unpins from Dock
    const consumerRow = within(toolsTable).getByText('Consumer App').closest('tr')!;
    const sidebarNav = screen.getByLabelText('Files navigation');
    const trashSidebarBtn = within(sidebarNav).getByRole('button', { name: /Trash/ });
    const appTransferStore: Record<string, string> = {};
    const appDt = {
      types: [DOCK_DND_MIME, DOCK_DND_KIND_APP, 'text/plain'],
      setData: (k: string, v: string) => {
        appTransferStore[k] = v;
      },
      getData: (k: string) => appTransferStore[k] || '',
    };
    fireEvent.dragStart(consumerRow, { dataTransfer: appDt });
    fireEvent.dragOver(trashSidebarBtn, { dataTransfer: appDt });
    fireEvent.drop(trashSidebarBtn, { dataTransfer: appDt });

    expect(await screen.findByRole('button', { name: 'Delete Tool' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Tool' }));

    await waitFor(() => {
      expect(runtime.registry.get('dev.local.consumer')).toBeUndefined();
      expect(kernel.settings.store.getState().pinnedApps).not.toContain('dev.local.consumer');
    });
  });
});
