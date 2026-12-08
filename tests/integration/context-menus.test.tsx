import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { ContextMenu } from '@design/index';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';

describe('Wave 5 Context Menus, Window State Preservation & Interactions', () => {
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

  it('supports shared ContextMenu keyboard navigation, submenus, and Escape dismissal', () => {
    const onSelectLeaf = vi.fn();
    const onSelectSub = vi.fn();
    const onClose = vi.fn();

    render(
      <ContextMenu
        open
        x={120}
        y={120}
        onClose={onClose}
        items={[
          { id: 'first', label: 'Primary Action', onSelect: onSelectLeaf },
          {
            id: 'parent',
            label: 'More Options',
            submenu: [{ id: 'child', label: 'Nested Action', onSelect: onSelectSub }],
          },
        ]}
      />,
    );

    const rootMenu = screen.getByRole('menu');
    fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    fireEvent.keyDown(rootMenu, { key: 'ArrowDown' });
    fireEvent.keyDown(rootMenu, { key: 'ArrowRight' });

    const subItem = screen.getByRole('menuitem', { name: 'Nested Action' });
    expect(subItem).toBeTruthy();

    fireEvent.keyDown(subItem.closest('[role="menu"]')!, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menuitem', { name: 'Nested Action' })).toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens Desktop background Arrange Windows submenu and Desktop file context actions (Duplicate & Rename)', async () => {
    await kernel.vfs.writeFile('/home/Desktop/note.txt', 'hello desktop');
    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    expect(await screen.findByText('note.txt')).toBeTruthy();

    // Right-click desktop background -> Arrange Windows submenu
    fireEvent.contextMenu(screen.getByLabelText('Desktop Workspace'), {
      clientX: 200,
      clientY: 200,
    });
    const arrangeItem = screen.getByRole('menuitem', { name: 'Arrange Windows' });
    fireEvent.mouseEnter(arrangeItem);
    expect(screen.queryByRole('menuitem', { name: 'Tile Windows' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Cascade Windows' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Mission Control/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Wallpaper/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Browse Toolbox Store' })).toBeTruthy();

    // Close menu and right-click Desktop file
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.contextMenu(screen.getByText('note.txt').closest('button')!, {
      clientX: 80,
      clientY: 80,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));

    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Desktop/note copy.txt')).toBe(true);
    });

    // Rename original file via context menu dialog
    fireEvent.contextMenu(screen.getByText('note.txt').closest('button')!, {
      clientX: 80,
      clientY: 80,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename...' }));
    const renameInput = screen.getByLabelText('New Name');
    fireEvent.change(renameInput, { target: { value: 'renamed.txt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Desktop/renamed.txt')).toBe(true);
    });
  });

  it('toggles Always on Top & Fullscreen via Window titlebar context menu and preserves Calculator state across minimize/restore', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const calcInst = await runtime.launchApp('com.toolbox.calculator');

    const exprInput = await screen.findByLabelText('Expression input');
    fireEvent.change(exprInput, { target: { value: '7 * 8' } });
    fireEvent.click(screen.getByRole('button', { name: '=' }));
    expect(screen.getByTestId('calc-result').textContent).toBe('56');

    const dialog = screen.getByRole('dialog', { name: 'Calculator' });
    const titlebar = dialog.querySelector('.tb-window-titlebar')!;

    fireEvent.contextMenu(titlebar, { clientX: 220, clientY: 90 });
    expect(screen.queryByRole('menuitem', { name: 'Snap Window' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: /Always on Top/i }));
    expect(kernel.windows.store.getState().windows[calcInst.windowId]?.alwaysOnTop).toBe(true);

    fireEvent.contextMenu(titlebar, { clientX: 220, clientY: 90 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Toggle Fullscreen/i }));
    expect(kernel.windows.store.getState().windows[calcInst.windowId]?.state).toBe('fullscreen');

    // Minimize and restore from Dock: state must survive because WindowFrame stays mounted
    fireEvent.click(screen.getByRole('button', { name: 'Minimize Calculator' }));
    expect(screen.queryByRole('dialog', { name: 'Calculator' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Calculator' }));
    expect(screen.getByRole('dialog', { name: 'Calculator' })).toBeTruthy();
    expect(screen.getByTestId('calc-result').textContent).toBe('56');
  });
});
