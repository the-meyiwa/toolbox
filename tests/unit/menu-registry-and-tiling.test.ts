import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { MenuRegistry } from '@kernel/menu-registry/menu-registry';
import { SettingsService } from '@kernel/settings/settings-service';
import { WindowManager } from '@kernel/window-manager/window-manager';

describe('MenuRegistry, Settings & Manual Tiling', () => {
  beforeEach(() => {
    localStorage.clear();
    if (typeof document !== 'undefined') {
      delete document.documentElement.dataset.typography;
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('MenuRegistry stores sanitized menus, isolates exceptions, invokes callbacks, and clears on unregister', () => {
    const registry = new MenuRegistry();
    const calls: string[] = [];

    const off = registry.onAction('inst-1', (actionId) => {
      calls.push(actionId);
    });
    registry.onAction('inst-1', () => {
      throw new Error('broken listener');
    });

    registry.setMenus('inst-1', [
      {
        id: 'file\x07',
        label: '  File Menu  ',
        items: [
          { id: 'open\n', label: 'Open\t Item', shortcut: 'Ctrl+O\u0000' },
          { id: '', label: 'Invalid empty id' },
        ],
      },
      ...Array.from({ length: 10 }, (_, idx) => ({
        id: `sec-${idx}`,
        label: `Section ${idx}`,
        items: [{ id: `act-${idx}`, label: `Act ${idx}` }],
      })),
    ]);

    const stored = registry.getMenus('inst-1');
    expect(stored.length).toBe(6);
    expect(stored[0]?.id).toBe('file');
    expect(stored[0]?.label).toBe('File Menu');
    expect(stored[0]?.items).toEqual([
      {
        id: 'open',
        label: 'Open Item',
        shortcut: 'Ctrl+O',
        disabled: false,
        separator: false,
        checked: undefined,
      },
    ]);

    expect(() => registry.invokeAction('inst-1', 'open')).not.toThrow();
    expect(calls).toEqual(['open']);

    off();
    registry.clearMenus('inst-1');
    expect(registry.getMenus('inst-1')).toEqual([]);
  });

  it('WindowManager never auto-snaps on moveWindow and applies deterministic non-overlapping manual tiling when invoked', () => {
    const bus = new EventBus<KernelEvents>();
    const wm = new WindowManager(bus, { width: 1280, height: 800 });

    const w1 = wm.openWindow({ appId: 'a', title: 'A', workspaceId: 'ws-1', width: 500, height: 400 });
    wm.moveWindow(w1.id, 0, 32);
    expect(wm.store.getState().windows[w1.id]?.bounds).toEqual({
      x: 0,
      y: 32,
      width: 500,
      height: 400,
    });

    wm.moveWindow(w1.id, 1270, 32);
    expect(wm.store.getState().windows[w1.id]?.bounds.width).toBe(500);
    expect(wm.store.getState().windows[w1.id]?.bounds.height).toBe(400);

    // 1 window manual tiling
    wm.applyManualTiling('ws-1');
    const b1 = wm.store.getState().windows[w1.id]!.bounds;
    expect(b1.width).toBe(1280 - 16);
    expect(b1.height).toBe(800 - 32 - 64 - 16);

    // 2 windows side-by-side
    const w2 = wm.openWindow({ appId: 'b', title: 'B', workspaceId: 'ws-1', width: 420, height: 340 });
    // ensure strict createdAt ordering
    wm.store.setState((prev) => ({
      ...prev,
      windows: {
        ...prev.windows,
        [w1.id]: { ...prev.windows[w1.id]!, createdAt: 100 },
        [w2.id]: { ...prev.windows[w2.id]!, createdAt: 200 },
      },
    }));
    wm.applyManualTiling('ws-1');
    const twoA = wm.store.getState().windows[w1.id]!.bounds;
    const twoB = wm.store.getState().windows[w2.id]!.bounds;
    expect(twoA.x + twoA.width).toBeLessThan(twoB.x);

    // 3 windows master-stack (with minimized 4th ignored)
    const w3 = wm.openWindow({ appId: 'c', title: 'C', workspaceId: 'ws-1', width: 400, height: 300 });
    const w4 = wm.openWindow({
      appId: 'd',
      title: 'D',
      workspaceId: 'ws-1',
      width: 400,
      height: 300,
      state: 'minimized',
    });
    wm.store.setState((prev) => ({
      ...prev,
      windows: {
        ...prev.windows,
        [w3.id]: { ...prev.windows[w3.id]!, createdAt: 300 },
        [w4.id]: { ...prev.windows[w4.id]!, createdAt: 400 },
      },
    }));
    wm.applyManualTiling('ws-1');

    const master = wm.store.getState().windows[w1.id]!.bounds;
    const stackTop = wm.store.getState().windows[w2.id]!.bounds;
    const stackBottom = wm.store.getState().windows[w3.id]!.bounds;
    expect(master.x + master.width).toBeLessThan(stackTop.x);
    expect(stackTop.y + stackTop.height).toBeLessThan(stackBottom.y);
    expect(wm.store.getState().windows[w4.id]!.state).toBe('minimized');

    // Swap tiled position of w2 with master w1
    wm.swapTiledWindow(w2.id, 'prev');
    const swappedMaster = wm.store.getState().windows[w2.id]!.bounds;
    expect(swappedMaster.x).toBe(master.x);
    expect(swappedMaster.width).toBe(master.width);
  });

  it('SettingsService defaults typography to geist, manualTilingEnabled to false, and persists changes', () => {
    const bus = new EventBus<KernelEvents>();
    const settings = new SettingsService(bus);
    settings.boot();

    expect(settings.store.getState().typography).toBe('geist');
    expect(settings.store.getState().manualTilingEnabled).toBe(false);
    expect(document.documentElement.dataset.typography).toBe('geist');

    settings.setTypography('manrope');
    settings.setManualTilingEnabled(true);
    expect(document.documentElement.dataset.typography).toBe('manrope');

    const reloaded = new SettingsService(new EventBus<KernelEvents>());
    expect(reloaded.store.getState().typography).toBe('manrope');
    expect(reloaded.store.getState().manualTilingEnabled).toBe(true);
    settings.dispose();
  });
});
