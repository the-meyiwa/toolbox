import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { parseAppPackage } from '@runtime/packaging';
import { DesktopShell } from '@shell/DesktopShell';

beforeAll(() => {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  }
});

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

  it('File Manager blends main-branch Files UI (header actions, split preview, icon/list views) with VFS navigation, context menus, and Miller columns', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files');

    await waitFor(
      () => {
        expect(screen.getAllByText('Documents').length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 6000 },
    );

    // Main-branch Files header actions & view controls are present
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New file' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Preview view' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Icon view' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'List view' })).toBeTruthy();

    await kernel.vfs.writeFile('/home/Documents/Sample.md', '# Sample Document');
    const docMatches = screen.getAllByText('Documents');
    fireEvent.doubleClick(docMatches[0]!);
    expect(await screen.findByText('Sample.md')).toBeTruthy();

    // Test Back & Forward navigation
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => {
      expect(screen.queryByText('Sample.md')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(await screen.findByText('Sample.md')).toBeTruthy();

    fireEvent.contextMenu(screen.getByLabelText('Directory contents'), {
      clientX: 180,
      clientY: 180,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'New Folder' }));
    fireEvent.change(screen.getByLabelText(/Name inside/), { target: { value: 'Notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Notes')).toBeTruthy();
    expect(await kernel.vfs.exists('/home/Documents/Notes')).toBe(true);

    // Right-click a file row to open item context menu with Quick Look, Open With submenu, and Duplicate
    const sampleRow = () => screen.getAllByText('Sample.md').map((el) => el.closest('tr')).find(Boolean)!;
    fireEvent.contextMenu(sampleRow(), {
      clientX: 220,
      clientY: 220,
    });
    expect(screen.getByRole('menuitem', { name: 'Open With' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Quick Look/i }));
    expect(await screen.findByRole('dialog', { name: /Quick Look/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.contextMenu(sampleRow(), {
      clientX: 220,
      clientY: 220,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Documents/Sample copy.md')).toBe(true);
    });

    // Switch to Miller Column View via context menu
    fireEvent.contextMenu(screen.getByLabelText('Directory contents'), {
      clientX: 180,
      clientY: 180,
    });
    const viewItems = screen.getAllByRole('menuitem', { name: 'View' });
    fireEvent.mouseEnter(viewItems[viewItems.length - 1]!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Column View' }));
    expect(await screen.findByLabelText('Miller columns')).toBeTruthy();
    expect(screen.getByLabelText('Column /home/Documents')).toBeTruthy();
  });

  it('Terminal executes VFS commands, redirection, inline calculations, JS Worker, Wasm, and multi-tab sessions', async () => {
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

    fireEvent.change(cmdInput, { target: { value: 'runtimes' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    expect(await screen.findByText(/js-worker/i)).toBeTruthy();

    fireEvent.change(cmdInput, { target: { value: 'node -e "console.log(\'worker-ok\')"' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    expect(await screen.findByText('worker-ok')).toBeTruthy();

    fireEvent.change(cmdInput, { target: { value: 'wasm --demo 19 23' } });
    fireEvent.keyDown(cmdInput, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getAllByText('42').length).toBeGreaterThanOrEqual(2);
    });

    // Open second terminal tab
    fireEvent.click(screen.getByRole('button', { name: 'New terminal tab' }));
    expect(await screen.findByRole('tab', { name: 'Shell 2' })).toBeTruthy();
  });

  it('Code Editor loads blank default without workspace chooser and persists VFS file edits', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Direct launch skips the old workspace selection landing screen and opens the blank default
    await runtime.launchApp('com.toolbox.code');
    const blankEditor = (await screen.findByLabelText('Source code editor')) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(document.querySelector('#cpg-root')).toBeTruthy();
      expect(document.querySelector('#cpg-landing')).toBeNull();
      expect(document.querySelector('#cpg-close-ws-btn')).toBeNull();
      expect(blankEditor.value).toContain('# My project');
    });

    // Opening a VFS file by association loads its content directly and writes edits back on Save
    await kernel.vfs.mkdir('/home/Projects', { recursive: true });
    await kernel.vfs.writeFile('/home/Projects/demo.ts', 'export const x = 1;');
    await runtime.openFile('/home/Projects/demo.ts');

    await waitFor(() => {
      const editors = screen.getAllByLabelText('Source code editor') as HTMLTextAreaElement[];
      expect(editors.some((el) => el.value.includes('export const x = 1;'))).toBe(true);
    });
    const editors = screen.getAllByLabelText('Source code editor') as HTMLTextAreaElement[];
    const fileEditor = editors.find((el) => el.value.includes('export const x = 1;'))!;
    fireEvent.input(fileEditor, { target: { value: 'export const x = 42;' } });

    const saveButtons = screen.getAllByRole('button', { name: 'Save' });
    fireEvent.click(saveButtons[saveButtons.length - 1]!);

    await waitFor(async () => {
      expect(await kernel.vfs.readText('/home/Projects/demo.ts')).toBe('export const x = 42;');
    });
  });

  it('Text Editor renders Markdown safely and saves changes', async () => {
    await kernel.vfs.writeFile('/home/Documents/Draft.md', '# Initial Heading\n\nBody text.');
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.text', { filePath: '/home/Documents/Draft.md' });

    const editor = await screen.findByLabelText('Document editor');
    await waitFor(() => {
      expect((editor as HTMLTextAreaElement).value).toContain('# Initial Heading');
    });

    const preview = screen.getByLabelText('Markdown preview');
    expect(preview.querySelector('h1')?.textContent).toBe('Initial Heading');

    fireEvent.change(editor, { target: { value: '# Custom Heading\n\nSaved content.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      expect(await kernel.vfs.readText('/home/Documents/Draft.md')).toContain('Custom Heading');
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

  it('Tools Manager installs a Store app and enables permission toggling', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps');

    const storeTab = await screen.findByRole('tab', { name: /Store/i });
    fireEvent.click(storeTab);

    expect(screen.getByRole('button', { name: 'by madselkie' })).toBeTruthy();
    expect((await screen.findAllByText('Unit Converter')).length).toBeGreaterThan(0);

    const scratchListMatches = await screen.findAllByText('Isolated Scratchpad');
    fireEvent.click(scratchListMatches[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => {
      expect(runtime.registry.get('dev.toolbox.scratchpad')).toBeTruthy();
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Pin to Dock' }));
    expect(kernel.settings.store.getState().pinnedApps).toContain('dev.toolbox.scratchpad');

    // Switch back to Installed tab and confirm permission grant button works
    fireEvent.click(screen.getByRole('tab', { name: /Installed/i }));
    const installedMatches = screen.getAllByText('Isolated Scratchpad');
    fireEvent.click(installedMatches[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[0]!);
    expect(runtime.permissions.getDecision('dev.toolbox.scratchpad', 'storage')).toBe('granted');
  });

  it('Developer Studio supports Worker scripts, Manifest window/fileAssociation fields, sandbox preview, and .tbapp export', async () => {
    kernel.entitlements.setAuthenticatedUser('dev-user-1', {
      email: 'dev@example.com',
      role: 'developer',
    });
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.studio');

    expect(await screen.findByText('Live Sandbox Preview')).toBeTruthy();
    const sandboxIframe = document.querySelector('iframe[sandbox="allow-scripts"]');
    expect(sandboxIframe).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Worker' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert Starter Worker' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Worker source editor').textContent).toContain('doubled');
    });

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

  it('Assistant streams real AI gateway tool calls to list installed apps and avoids fake placeholder copy', async () => {
    const prevFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    let turn = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return new Response(JSON.stringify({ available: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        turn += 1;
        const frames =
          turn === 1
            ? [
                `data: ${JSON.stringify({
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: 'call_apps_1',
                            type: 'function',
                            function: { name: 'list_installed_apps', arguments: '{}' },
                          },
                        ],
                      },
                      finish_reason: 'tool_calls',
                    },
                  ],
                })}\n\n`,
                'data: [DONE]\n\n',
              ]
            : [
                `data: ${JSON.stringify({
                  choices: [
                    {
                      delta: { content: 'Installed system applications include File Manager, Terminal, and Code Editor.' },
                      finish_reason: 'stop',
                    },
                  ],
                })}\n\n`,
                'data: [DONE]\n\n',
              ];
        return new Response(
          new ReadableStream({
            start(c) {
              for (const f of frames) c.enqueue(encoder.encode(f));
              c.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({ available: false, authorized: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      render(<DesktopShell kernel={kernel} runtime={runtime} />);
      await runtime.launchApp('com.toolbox.assistant');

      const promptInput = await screen.findByLabelText('Assistant prompt input');
      fireEvent.change(promptInput, { target: { value: 'Which system apps are installed?' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));

      expect(
        await screen.findByText(/Installed system applications include File Manager, Terminal, and Code Editor\./),
      ).toBeTruthy();
      expect(screen.getByText('list_installed_apps')).toBeTruthy();
      expect(screen.queryByText(/scheduled next/i)).toBeNull();
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('Settings manages theme, workspaces, storage health, backup controls, and separated developer account status', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.settings');

    const darkBtn = await screen.findByRole('button', { name: 'Dark' }, { timeout: 5000 });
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
    fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Main' }));

    fireEvent.click(await screen.findByText('Account & Developer'));
    expect(await screen.findByText('Not Registered')).toBeTruthy();
    expect(screen.getByText('Install Store Applications')).toBeTruthy();
  });
});
