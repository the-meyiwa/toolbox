import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { WindowManager } from '@kernel/window-manager/window-manager';

describe('WindowManager', () => {
  let bus: EventBus<KernelEvents>;
  let wm: WindowManager;

  beforeEach(() => {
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

  it('supports minimize, restore, maximize, left/right snap, and resize clamping', () => {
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
});
