import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { WindowManager } from '@kernel/window-manager/window-manager';

describe('WindowManager', () => {
  let bus: EventBus<KernelEvents>;
  let wm: WindowManager;

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
    bus = new EventBus<KernelEvents>();
    wm = new WindowManager(bus, { width: 1280, height: 800 });
  });

  it('opens windows with deterministic z-order and focus updates', () => {
    const w1 = wm.openWindow({ appId: 'app.one', title: 'One', workspaceId: 'ws-1' });
    const w2 = wm.openWindow({ appId: 'app.two', title: 'Two', workspaceId: 'ws-1' });

    expect(wm.getFocusedWindow()?.id).toBe(w2.id);
    expect(wm.store.getState().windows[w2.id]!.zIndex).toBeGreaterThan(
      wm.store.getState().windows[w1.id]!.zIndex,
    );

    wm.focusWindow(w1.id);
    expect(wm.getFocusedWindow()?.id).toBe(w1.id);
    expect(wm.store.getState().windows[w1.id]!.zIndex).toBeGreaterThan(
      wm.store.getState().windows[w2.id]!.zIndex,
    );
  });

  it('supports minimize, restore, maximize, 6-zone snapping, and viewport adjustment', () => {
    const w = wm.openWindow({
      appId: 'app.one',
      title: 'One',
      workspaceId: 'ws-1',
      width: 600,
      height: 400,
    });
    const initialBounds = { ...w.bounds };

    wm.toggleMaximize(w.id);
    const maxWin = wm.store.getState().windows[w.id]!;
    expect(maxWin.state).toBe('maximized');
    expect(maxWin.bounds.width).toBe(1280);

    wm.restoreWindow(w.id);
    const restored = wm.store.getState().windows[w.id]!;
    expect(restored.state).toBe('normal');
    expect(restored.bounds).toEqual(initialBounds);

    wm.snapWindow(w.id, 'left');
    expect(wm.store.getState().windows[w.id]!.bounds.width).toBe(640);
    wm.snapWindow(w.id, 'right');
    expect(wm.store.getState().windows[w.id]!.bounds.x).toBe(640);

    // Work area for 1280x800: top=32, maxHeight=704
    wm.snapWindow(w.id, 'top-left');
    expect(wm.store.getState().windows[w.id]!.bounds).toEqual({
      x: 0,
      y: 32,
      width: 640,
      height: 352,
    });

    wm.snapWindow(w.id, 'bottom-right');
    expect(wm.store.getState().windows[w.id]!.bounds).toEqual({
      x: 640,
      y: 384,
      width: 640,
      height: 352,
    });

    wm.setViewport(1600, 1000);
    expect(wm.store.getState().windows[w.id]!.bounds.x).toBe(800);

    wm.minimizeWindow(w.id);
    expect(wm.store.getState().windows[w.id]!.state).toBe('minimized');
    expect(wm.getFocusedWindow()).toBeNull();

    wm.focusWindow(w.id);
    expect(wm.store.getState().windows[w.id]!.state).toBe('normal');
  });

  it('cycles focus within a workspace and moves windows across workspaces', () => {
    const w1 = wm.openWindow({ appId: 'a', title: 'A', workspaceId: 'ws-1' });
    const w2 = wm.openWindow({ appId: 'b', title: 'B', workspaceId: 'ws-1' });

    wm.cycleFocus('ws-1');
    expect(wm.getFocusedWindow()?.id).toBe(w1.id);
    wm.cycleFocus('ws-1');
    expect(wm.getFocusedWindow()?.id).toBe(w2.id);

    wm.moveWindowToWorkspace(w2.id, 'ws-2');
    expect(wm.getWorkspaceWindows('ws-1').map((w) => w.id)).toEqual([w1.id]);
    expect(wm.getWorkspaceWindows('ws-2').map((w) => w.id)).toEqual([w2.id]);
  });

  it('keeps alwaysOnTop windows above focused normal windows', () => {
    const pinned = wm.openWindow({ appId: 'app.pin', title: 'Pinned', workspaceId: 'ws-1' });
    const normal = wm.openWindow({ appId: 'app.norm', title: 'Normal', workspaceId: 'ws-1' });

    wm.toggleAlwaysOnTop(pinned.id);
    wm.focusWindow(normal.id);

    const state = wm.store.getState().windows;
    expect(state[pinned.id]!.zIndex).toBeGreaterThan(state[normal.id]!.zIndex);
  });

  it('supports drag-restore, centerWindow, expandEdge, tiling, cascading, minimize all, and persisted resize bounds', () => {
    const w1 = wm.openWindow({
      appId: 'app.size.pref',
      title: 'Pref',
      workspaceId: 'ws-1',
      width: 500,
      height: 340,
    });

    wm.toggleMaximize(w1.id);
    const dragRestored = wm.beginDragRestore(w1.id, 640, 48, 0.5);
    expect(dragRestored?.width).toBe(500);
    expect(wm.store.getState().windows[w1.id]!.state).toBe('normal');

    wm.centerWindow(w1.id);
    expect(wm.store.getState().windows[w1.id]!.bounds.x).toBe(390);

    wm.expandEdge(w1.id, 'w');
    expect(wm.store.getState().windows[w1.id]!.bounds.x).toBe(0);

    wm.resizeWindow(w1.id, { x: 40, y: 40, width: 720, height: 480 });
    const w2 = wm.openWindow({
      appId: 'app.size.pref',
      title: 'Pref 2',
      workspaceId: 'ws-1',
      width: 500,
      height: 340,
    });
    expect(w2.bounds.width).toBe(720);
    expect(w2.bounds.height).toBe(480);

    wm.tileWorkspaceWindows('ws-1');
    const tiled1 = wm.store.getState().windows[w1.id]!.bounds;
    const tiled2 = wm.store.getState().windows[w2.id]!.bounds;
    expect(tiled1.width).toBe(640);
    expect(tiled2.x).toBe(640);

    wm.cascadeWorkspaceWindows('ws-1');
    const c1 = wm.store.getState().windows[w1.id]!.bounds;
    const c2 = wm.store.getState().windows[w2.id]!.bounds;
    expect(c2.x).toBe(c1.x + 28);
    expect(c2.y).toBe(c1.y + 28);

    wm.minimizeWorkspaceWindows('ws-1');
    expect(wm.store.getState().windows[w1.id]!.state).toBe('minimized');
    expect(wm.store.getState().windows[w2.id]!.state).toBe('minimized');
    expect(wm.getFocusedWindow()).toBeNull();
  });
});
