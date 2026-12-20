import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';

describe('DesktopShell Integration', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  afterEach(() => {
    cleanup();
  });

  beforeEach(async () => {
    localStorage.clear();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  it('opens launcher, launches multiple windows, manages focus/min/max/close, and switches workspaces', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Open Application Launcher via Dock button
    fireEvent.click(screen.getByRole('button', { name: 'Application Launcher' }));
    const searchInput = screen.getByLabelText('Search installed applications');
    expect(searchInput).toBeTruthy();

    // Launch File Manager
    fireEvent.change(searchInput, { target: { value: 'File Manager' } });
    fireEvent.click(screen.getByText('File Manager'));
    expect(await screen.findByRole('dialog', { name: 'File Manager' })).toBeTruthy();

    // Launch Calculator via Launcher
    fireEvent.click(screen.getByRole('button', { name: 'Application Launcher' }));
    fireEvent.change(screen.getByLabelText('Search installed applications'), {
      target: { value: 'Calculator' },
    });
    fireEvent.click(screen.getByText('Calculator'));

    const calcDialog = await screen.findByRole('dialog', { name: 'Calculator' });
    expect(calcDialog).toBeTruthy();

    // Maximize and Minimize Calculator
    fireEvent.click(screen.getByRole('button', { name: 'Maximize Calculator' }));
    expect(calcDialog.className).toContain('is-maximized');

    fireEvent.click(screen.getByRole('button', { name: 'Minimize Calculator' }));
    expect(screen.queryByRole('dialog', { name: 'Calculator' })).toBeNull();

    // Create a second workspace via TopBar Workspaces icon and switch back
    fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New workspace' }));
    expect(kernel.workspaces.getActiveWorkspace().name).toBe('Workspace 2');
    expect(screen.queryByRole('dialog', { name: 'File Manager' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Main' }));
    expect(screen.getByRole('dialog', { name: 'File Manager' })).toBeTruthy();

    // Close File Manager
    fireEvent.click(screen.getByRole('button', { name: 'Close File Manager' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole('dialog', { name: 'File Manager' })).toBeNull();
  });

  it('toggles Light / Dark theme cleanly from TopBar', () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const initial = kernel.settings.resolvedThemeStore.getState();
    const toggleBtn = screen.getByRole('button', {
      name:
        initial === 'dark'
          ? 'Switch to Light appearance'
          : 'Switch to Dark appearance',
    });
    fireEvent.click(toggleBtn);
    expect(kernel.settings.resolvedThemeStore.getState()).toBe(
      initial === 'dark' ? 'light' : 'dark',
    );
  });
});
