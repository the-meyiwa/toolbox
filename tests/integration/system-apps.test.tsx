import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { parseAppPackage } from '@runtime/packaging';
import { DesktopShell } from '@shell/DesktopShell';

describe('Built-in System Applications Integration', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  afterEach(() => {
    cleanup();
  });

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  it('File Manager browses VFS directories without desktop toolbar clutter and creates/duplicates via context menus', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files');

    await waitFor(() => {
      expect(screen.getAllByText('Documents').length).toBeGreaterThanOrEqual(2);
    });

    // Desktop toolbar pushes creation/import into right-click context menu instead of top buttons
    expect(screen.queryByRole('button', { name: 'New Folder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New File' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();

    const docMatches = screen.getAllByText('Documents');
    fireEvent.doubleClick(docMatches[docMatches.length - 1]!);
    expect(await screen.findByText('Welcome.md')).toBeTruthy();

    fireEvent.contextMenu(screen.getByLabelText('Directory contents'), {
      clientX: 180,
      clientY: 180,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'New Folder' }));
    fireEvent.change(screen.getByLabelText(/Name inside/), { target: { value: 'Notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Notes')).toBeTruthy();
    expect(await kernel.vfs.exists('/home/Documents/Notes')).toBe(true);

    // Right-click a file row to open item context menu with Open With submenu and Duplicate
    fireEvent.contextMenu(screen.getByText('Welcome.md').closest('tr')!, {
      clientX: 220,
      clientY: 220,
    });
    expect(screen.getByRole('menuitem', { name: 'Open With' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Documents/Welcome copy.md')).toBe(true);
    });
  });

  it('Terminal executes VFS commands, redirection, and inline calculations', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.terminal');

    const cmdInput = await screen.findByLabelText('Terminal command input');

    fireEvent.change(cmdInput, { target: { value: 'pwd' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    expect(await screen.findByText('/home')).toBeTruthy();

    fireEvent.change(cmdInput, { target: { value: 'echo hello-world > /home/Documents/term.txt' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Documents/term.txt')).toBe(true);
    });

    fireEvent.change(cmdInput, { target: { value: 'cat /home/Documents/term.txt' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    expect(await screen.findByText('hello-world')).toBeTruthy();

    fireEvent.change(cmdInput, { target: { value: 'calc 6 * 7' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    expect(await screen.findByText('42')).toBeTruthy();
  });

  it('Code Editor opens VFS files by association and persists edits', async () => {
    await kernel.vfs.mkdir('/home/Projects', { recursive: true });
    await kernel.vfs.writeFile('/home/Projects/demo.ts', 'export const x = 1;');

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.openFile('/home/Projects/demo.ts');

    const editor = await screen.findByLabelText('Source code editor');
    expect((editor as HTMLTextAreaElement).value).toBe('export const x = 1;');

    fireEvent.change(editor, { target: { value: 'export const x = 42;' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      expect(await kernel.vfs.readText('/home/Projects/demo.ts')).toBe('export const x = 42;');
    });
  });

  it('Text Editor renders Markdown safely and saves changes', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.text');

    const editor = await screen.findByLabelText('Document editor');
    await waitFor(() => {
      expect((editor as HTMLTextAreaElement).value).toContain('# Welcome to Toolbox 2.0');
    });

    const preview = screen.getByLabelText('Markdown preview');
    expect(preview.querySelector('h1')?.textContent).toBe('Welcome to Toolbox 2.0');

    fireEvent.change(editor, { target: { value: '# Custom Heading\n\nSaved content.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      expect(await kernel.vfs.readText('/home/Documents/Welcome.md')).toContain('Custom Heading');
    });
  });

  it('Calculator computes expressions and switches to Programmer base readouts', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.calculator');

    const exprInput = await screen.findByLabelText('Expression input');
    fireEvent.change(exprInput, { target: { value: '(12 + 8) * 3' } });
    fireEvent.click(screen.getByRole('button', { name: '=' }));

    expect(screen.getByTestId('calc-result').textContent).toBe('60');

    fireEvent.click(screen.getByRole('tab', { name: 'Programmer' }));
    expect(await screen.findByText('HEX: 0x3C')).toBeTruthy();
  });

  it('Application Manager installs a Marketplace app and enables permission toggling', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps');

    const marketTab = await screen.findByRole('tab', { name: /Marketplace/i });
    fireEvent.click(marketTab);

    const scratchListMatches = await screen.findAllByText('Isolated Scratchpad');
    fireEvent.click(scratchListMatches[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => {
      expect(runtime.registry.get('dev.toolbox.scratchpad')).toBeTruthy();
    });

    // Switch back to Installed tab and confirm permission grant button works
    fireEvent.click(screen.getByRole('tab', { name: /Installed/i }));
    const installedMatches = screen.getAllByText('Isolated Scratchpad');
    fireEvent.click(installedMatches[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[0]!);
    expect(runtime.permissions.getDecision('dev.toolbox.scratchpad', 'storage')).toBe('granted');
  });

  it('Developer Studio supports Worker scripts, Manifest window/fileAssociation fields, sandbox preview, and .tbapp export', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.studio');

    expect(await screen.findByText('Live Sandbox Preview')).toBeTruthy();
    const sandboxIframe = document.querySelector('iframe[sandbox="allow-scripts"]');
    expect(sandboxIframe).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Worker' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert Starter Worker' }));
    expect((screen.getByLabelText('Worker source editor') as HTMLTextAreaElement).value).toContain(
      'doubled',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Manifest' }));
    expect(screen.getByLabelText('Default Width')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Associated file extensions'), {
      target: { value: '.csv, .tsv' },
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Package & Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install Locally' }));

    await waitFor(() => {
      expect(runtime.registry.get('dev.local.starter')).toBeTruthy();
    });
    expect(runtime.registry.get('dev.local.starter')?.source?.workerJs).toContain('doubled');

    fireEvent.click(screen.getByRole('button', { name: 'Export .tbapp' }));
    const expectedPkgPath = '/home/Projects/starter-app/dev.local.starter-1.0.0.tbapp';
    await waitFor(async () => {
      expect(await kernel.vfs.exists(expectedPkgPath)).toBe(true);
    });

    const pkgText = await kernel.vfs.readText(expectedPkgPath);
    const parsed = await parseAppPackage(pkgText);
    expect(parsed.manifest.id).toBe('dev.local.starter');
    expect(parsed.manifest.fileAssociations?.[0]?.extensions).toEqual(['.csv', '.tsv']);
  });

  it('System Monitor displays live processes, terminates instances, and shows storage partitions', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const calcInst = await runtime.launchApp('com.toolbox.calculator');
    await runtime.launchApp('com.toolbox.monitor');

    expect(await screen.findByText(calcInst.instanceId)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Terminate' })[0]!);

    await waitFor(() => {
      expect(runtime.instancesStore.getState()[calcInst.instanceId]).toBeUndefined();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }));
    expect(await screen.findByText('Workspace Virtual Filesystem')).toBeTruthy();
  });

  it('Assistant responds to local commands, inspects VFS files, lists apps, and contains no placeholder copy', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');
    fireEvent.change(promptInput, { target: { value: 'calc 9 * 9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('9 * 9 = 81')).toBeTruthy();

    fireEvent.change(promptInput, { target: { value: 'files /home/Documents' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Welcome\.md/)).toBeTruthy();

    fireEvent.change(promptInput, { target: { value: 'apps' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Installed applications/i)).toBeTruthy();

    expect(screen.queryByText(/scheduled next/i)).toBeNull();
  });

  it('Settings manages theme, workspaces, storage health, backup controls, and separated developer account status', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.settings');

    const darkBtn = await screen.findByRole('button', { name: 'Dark' });
    fireEvent.click(darkBtn);
    expect(kernel.settings.resolvedThemeStore.getState()).toBe('dark');

    fireEvent.click(screen.getByText('Storage'));
    expect(await screen.findByText('Storage Durability & Health')).toBeTruthy();
    expect(screen.getByText('Workspace Backup & Restore')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export Backup' })).toBeTruthy();

    fireEvent.click(screen.getByText('Workspaces'));
    fireEvent.change(screen.getByLabelText('New workspace name'), { target: { value: 'Research' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(kernel.workspaces.getActiveWorkspace().name).toBe('Research');

    // Return to Main workspace where the Settings window resides and await remount
    fireEvent.click(screen.getByRole('button', { name: 'Main' }));

    fireEvent.click(await screen.findByText('Account & Developer'));
    expect(await screen.findByText('Not Registered')).toBeTruthy();
    expect(screen.getByText('Install Community Applications')).toBeTruthy();
  });
});
