import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';

describe('Wave R6 Desktop Polish, Spotlight Commands, Dock Tray & Rich Previews', () => {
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

  it('evaluates instant math and executes system commands directly from Spotlight Launcher', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open Application Launcher' }));
    const searchInput = await screen.findByLabelText('Search installed applications');

    // Instant math
    fireEvent.change(searchInput, { target: { value: '24 * 7' } });
    expect(await screen.findByText('= 168')).toBeTruthy();

    // System command: Switch to Dark Appearance
    fireEvent.change(searchInput, { target: { value: '>dark' } });
    const darkCmd = await screen.findByText('Switch to Dark Appearance');
    fireEvent.click(darkCmd);

    await waitFor(() => {
      expect(kernel.settings.resolvedThemeStore.getState()).toBe('dark');
    });
  });

  it('shows minimized windows in a dedicated Dock tray and restores them on click', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const calc = await runtime.launchApp('com.toolbox.calculator');

    kernel.windows.minimizeWindow(calc.windowId);

    const restoreBtn = await screen.findByRole('button', { name: /Restore Calculator/i });
    fireEvent.click(restoreBtn);

    await waitFor(() => {
      const win = kernel.windows.store.getState().windows[calc.windowId];
      expect(win?.state).toBe('normal');
    });
  });

  it('renders CSV files as tables inside File Manager Quick Look via Spacebar', async () => {
    await kernel.vfs.writeFile('/home/Documents/metrics.csv', 'Name,Score\nAlpha,95\nBeta,88\n');

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.files', { path: '/home/Documents' });

    const csvRow = await screen.findByText('metrics.csv');
    fireEvent.click(csvRow);
    fireEvent.keyDown(csvRow, { key: ' ' });

    const table = await screen.findByRole('table', { name: 'CSV preview table' });
    expect(table.textContent).toContain('Alpha');
    expect(table.textContent).toContain('95');
  });

  it('renders Markdown tables and task lists and supports Ctrl+F Find in Text Editor', async () => {
    await kernel.vfs.writeFile(
      '/home/Documents/spec.md',
      '# Plan\n\n- [x] Ship kernel\n- [ ] Add themes\n\n| Layer | Status |\n| --- | --- |\n| Shell | Ready |\n',
    );

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.openFile('/home/Documents/spec.md', 'com.toolbox.text');

    const preview = await screen.findByLabelText('Markdown preview');
    await waitFor(() => {
      expect(preview.querySelectorAll('input[type="checkbox"]').length).toBe(2);
      expect(preview.querySelector('table')?.textContent).toContain('Shell');
    });

    const editor = screen.getByLabelText('Document editor');
    fireEvent.keyDown(editor, { key: 'f', ctrlKey: true });
    const findInput = await screen.findByLabelText('Find in document');
    fireEvent.change(findInput, { target: { value: 'Shell' } });
    expect(await screen.findByText('1 match')).toBeTruthy();
  });

  it('uses stationary speech-bubble Dock labels without magnification and keeps File Manager inspector floating on demand', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Dock must not use magnification class and must expose speech-bubble tooltips
    expect(document.querySelector('.has-mag')).toBeNull();
    const dockItems = document.querySelectorAll('.tb-dock-item[data-tooltip]');
    expect(dockItems.length).toBeGreaterThan(0);

    // File Manager single-click selection must not show persistent inspector sidebar by default
    await kernel.vfs.writeFile('/home/Documents/Notes.md', '# Notes');
    await runtime.launchApp('com.toolbox.files', { path: '/home/Documents' });
    const notesRow = await screen.findByText('Notes.md');
    fireEvent.click(notesRow);
    expect(document.querySelector('.tb-app-inspector')).toBeNull();

    // Ctrl+I opens optional contextual Info panel cleanly
    fireEvent.keyDown(notesRow, { key: 'i', ctrlKey: true });
    expect(await screen.findByRole('dialog', { name: 'Info — Notes.md' })).toBeTruthy();
  });
});
