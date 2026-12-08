import type { EventBus, KernelEvents } from '../event-bus';
import { createStore, type Store } from '../store';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowDisplayState = 'normal' | 'minimized' | 'maximized' | 'snapped-left' | 'snapped-right';

export interface WindowRecord {
  id: string;
  appId: string;
  instanceId: string;
  title: string;
  workspaceId: string;
  bounds: WindowBounds;
  restoreBounds: WindowBounds;
  minWidth: number;
  minHeight: number;
  resizable: boolean;
  maximizable: boolean;
  state: WindowDisplayState;
  zIndex: number;
  badge?: string;
  attention?: boolean;
  createdAt: number;
}

export interface WindowManagerState {
  windows: Record<string, WindowRecord>;
  zOrder: string[];
  focusedWindowId: string | null;
  viewport: { width: number; height: number };
}

export interface OpenWindowOptions {
  id?: string;
  appId: string;
  instanceId?: string;
  title: string;
  workspaceId: string;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  maximizable?: boolean;
}

const TOPBAR_HEIGHT = 32;
const DOCK_RESERVE = 64;
const BASE_Z = 100;

export class WindowManager {
  readonly store: Store<WindowManagerState>;
  private readonly bus: EventBus<KernelEvents>;
  private nextId = 1;

  constructor(
    bus: EventBus<KernelEvents>,
    initialViewport = { width: 1280, height: 800 },
  ) {
    this.bus = bus;
    this.store = createStore<WindowManagerState>({
      windows: {},
      zOrder: [],
      focusedWindowId: null,
      viewport: initialViewport,
    });
  }

  private workArea(): { minX: number; minY: number; maxWidth: number; maxHeight: number } {
    const { width, height } = this.store.getState().viewport;
    return {
      minX: 0,
      minY: TOPBAR_HEIGHT,
      maxWidth: Math.max(320, width),
      maxHeight: Math.max(240, height - TOPBAR_HEIGHT - DOCK_RESERVE),
    };
  }

  private clampBounds(bounds: WindowBounds, minWidth: number, minHeight: number): WindowBounds {
    const area = this.workArea();
    const width = Math.min(Math.max(bounds.width, minWidth), area.maxWidth);
    const height = Math.min(Math.max(bounds.height, minHeight), area.maxHeight);
    const maxX = Math.max(area.minX, area.minX + area.maxWidth - width);
    const maxY = Math.max(area.minY, area.minY + area.maxHeight - height);
    return {
      x: Math.round(Math.min(Math.max(bounds.x, area.minX), maxX)),
      y: Math.round(Math.min(Math.max(bounds.y, area.minY), maxY)),
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  private recomputeZ(zOrder: string[], windows: Record<string, WindowRecord>): Record<string, WindowRecord> {
    const next = { ...windows };
    zOrder.forEach((id, idx) => {
      const win = next[id];
      if (win) {
        next[id] = { ...win, zIndex: BASE_Z + idx };
      }
    });
    return next;
  }

  setViewport(width: number, height: number): void {
    const safeW = Math.max(320, Math.round(width));
    const safeH = Math.max(320, Math.round(height));
    this.store.setState((prev) => {
      if (prev.viewport.width === safeW && prev.viewport.height === safeH) return prev;
      const area = {
        minX: 0,
        minY: TOPBAR_HEIGHT,
        maxWidth: safeW,
        maxHeight: Math.max(240, safeH - TOPBAR_HEIGHT - DOCK_RESERVE),
      };
      const windows: Record<string, WindowRecord> = {};
      for (const [id, win] of Object.entries(prev.windows)) {
        if (win.state === 'maximized') {
          windows[id] = {
            ...win,
            bounds: { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight },
          };
        } else if (win.state === 'snapped-left') {
          windows[id] = {
            ...win,
            bounds: { x: area.minX, y: area.minY, width: Math.floor(area.maxWidth / 2), height: area.maxHeight },
          };
        } else if (win.state === 'snapped-right') {
          const half = Math.floor(area.maxWidth / 2);
          windows[id] = {
            ...win,
            bounds: { x: area.minX + half, y: area.minY, width: area.maxWidth - half, height: area.maxHeight },
          };
        } else {
          const w = Math.min(Math.max(win.bounds.width, win.minWidth), area.maxWidth);
          const h = Math.min(Math.max(win.bounds.height, win.minHeight), area.maxHeight);
          const x = Math.min(Math.max(win.bounds.x, area.minX), Math.max(area.minX, area.maxWidth - w));
          const y = Math.min(Math.max(win.bounds.y, area.minY), Math.max(area.minY, area.minY + area.maxHeight - h));
          windows[id] = { ...win, bounds: { x, y, width: w, height: h } };
        }
      }
      return { ...prev, viewport: { width: safeW, height: safeH }, windows };
    });
  }

  openWindow(opts: OpenWindowOptions): WindowRecord {
    const id = opts.id || `win-${this.nextId++}`;
    const instanceId = opts.instanceId || id;
    const minWidth = opts.minWidth ?? 320;
    const minHeight = opts.minHeight ?? 220;
    const state = this.store.getState();
    const workspaceCount = Object.values(state.windows).filter(
      (w) => w.workspaceId === opts.workspaceId,
    ).length;

    const area = this.workArea();
    const offset = (workspaceCount % 8) * 26;
    const desiredW = Math.min(opts.width ?? 760, Math.max(minWidth, area.maxWidth - 48));
    const desiredH = Math.min(opts.height ?? 520, Math.max(minHeight, area.maxHeight - 40));
    const startX = Math.max(area.minX + 24, Math.floor((area.maxWidth - desiredW) / 2) - 40 + offset);
    const startY = Math.max(area.minY + 18, Math.floor((area.maxHeight - desiredH) / 2) + area.minY - 20 + offset);

    const bounds = this.clampBounds(
      { x: startX, y: startY, width: desiredW, height: desiredH },
      minWidth,
      minHeight,
    );

    const record: WindowRecord = {
      id,
      appId: opts.appId,
      instanceId,
      title: opts.title,
      workspaceId: opts.workspaceId,
      bounds,
      restoreBounds: bounds,
      minWidth,
      minHeight,
      resizable: opts.resizable ?? true,
      maximizable: opts.maximizable ?? true,
      state: 'normal',
      zIndex: BASE_Z + state.zOrder.length,
      createdAt: Date.now(),
    };

    this.store.setState((prev) => {
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, { ...prev.windows, [id]: record });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });

    this.bus.emit('window:opened', { windowId: id, appId: opts.appId, workspaceId: opts.workspaceId });
    this.bus.emit('window:focused', { windowId: id, appId: opts.appId });
    return this.store.getState().windows[id]!;
  }

  closeWindow(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing) return;

    this.store.setState((prev) => {
      const { [id]: _removed, ...rest } = prev.windows;
      const zOrder = prev.zOrder.filter((w) => w !== id);
      const windows = this.recomputeZ(zOrder, rest);
      const focusedWindowId =
        prev.focusedWindowId === id
          ? this.findTopVisibleInWorkspace(zOrder, windows, existing.workspaceId)
          : prev.focusedWindowId;
      return { ...prev, windows, zOrder, focusedWindowId };
    });

    this.bus.emit('window:closed', {
      windowId: id,
      appId: existing.appId,
      workspaceId: existing.workspaceId,
    });
    const nextFocused = this.getFocusedWindow();
    this.bus.emit('window:focused', {
      windowId: nextFocused?.id || null,
      appId: nextFocused?.appId || null,
    });
  }

  focusWindow(id: string): void {
    const target = this.store.getState().windows[id];
    if (!target) return;

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const nextWin: WindowRecord =
        win.state === 'minimized'
          ? { ...win, state: 'normal', attention: false }
          : { ...win, attention: false };
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, { ...prev.windows, [id]: nextWin });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });

    this.bus.emit('window:focused', { windowId: id, appId: target.appId });
  }

  minimizeWindow(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing || existing.state === 'minimized') return;

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const restoreBounds = win.state === 'normal' ? win.bounds : win.restoreBounds;
      const windows = {
        ...prev.windows,
        [id]: { ...win, state: 'minimized' as const, restoreBounds },
      };
      const focusedWindowId =
        prev.focusedWindowId === id
          ? this.findTopVisibleInWorkspace(prev.zOrder, windows, win.workspaceId)
          : prev.focusedWindowId;
      return { ...prev, windows, focusedWindowId };
    });

    const nextFocused = this.getFocusedWindow();
    this.bus.emit('window:focused', {
      windowId: nextFocused?.id || null,
      appId: nextFocused?.appId || null,
    });
  }

  restoreWindow(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing) return;

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const bounds = this.clampBounds(win.restoreBounds, win.minWidth, win.minHeight);
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, {
        ...prev.windows,
        [id]: { ...win, state: 'normal', bounds },
      });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });

    this.bus.emit('window:focused', { windowId: id, appId: existing.appId });
  }

  toggleMaximize(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing || !existing.maximizable) return;
    if (existing.state === 'maximized') {
      this.restoreWindow(id);
      return;
    }

    const area = this.workArea();
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const restoreBounds = win.state === 'normal' ? win.bounds : win.restoreBounds;
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, {
        ...prev.windows,
        [id]: {
          ...win,
          state: 'maximized',
          restoreBounds,
          bounds: { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight },
        },
      });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });
  }

  snapWindow(id: string, side: 'left' | 'right'): void {
    const existing = this.store.getState().windows[id];
    if (!existing || !existing.resizable) return;
    const targetState = side === 'left' ? 'snapped-left' : 'snapped-right';
    if (existing.state === targetState) {
      this.restoreWindow(id);
      return;
    }

    const area = this.workArea();
    const half = Math.floor(area.maxWidth / 2);
    const bounds: WindowBounds =
      side === 'left'
        ? { x: area.minX, y: area.minY, width: half, height: area.maxHeight }
        : { x: area.minX + half, y: area.minY, width: area.maxWidth - half, height: area.maxHeight };

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const restoreBounds = win.state === 'normal' ? win.bounds : win.restoreBounds;
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, {
        ...prev.windows,
        [id]: { ...win, state: targetState, restoreBounds, bounds },
      });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });
  }

  moveWindow(id: string, x: number, y: number): void {
    const area = this.workArea();
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const nextX = Math.min(Math.max(Math.round(x), -win.bounds.width + 80), area.maxWidth - 80);
      const nextY = Math.min(Math.max(Math.round(y), area.minY), area.minY + area.maxHeight - 34);
      const bounds: WindowBounds = { ...win.bounds, x: nextX, y: nextY };
      return {
        ...prev,
        windows: {
          ...prev.windows,
          [id]: {
            ...win,
            state: 'normal',
            bounds,
            restoreBounds: bounds,
          },
        },
      };
    });
  }

  resizeWindow(id: string, nextBounds: WindowBounds): void {
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win || !win.resizable) return prev;
      const clamped = this.clampBounds(nextBounds, win.minWidth, win.minHeight);
      return {
        ...prev,
        windows: {
          ...prev.windows,
          [id]: { ...win, state: 'normal', bounds: clamped, restoreBounds: clamped },
        },
      };
    });
  }

  updateWindowMeta(id: string, patch: { title?: string; badge?: string; attention?: boolean }): void {
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      return {
        ...prev,
        windows: {
          ...prev.windows,
          [id]: { ...win, ...patch },
        },
      };
    });
  }

  moveWindowToWorkspace(id: string, workspaceId: string): void {
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win || win.workspaceId === workspaceId) return prev;
      const windows = { ...prev.windows, [id]: { ...win, workspaceId } };
      const focusedWindowId =
        prev.focusedWindowId === id
          ? this.findTopVisibleInWorkspace(prev.zOrder, windows, win.workspaceId)
          : prev.focusedWindowId;
      return { ...prev, windows, focusedWindowId };
    });
  }

  migrateWorkspaceWindows(fromWorkspaceId: string, toWorkspaceId: string): void {
    this.store.setState((prev) => {
      let changed = false;
      const windows: Record<string, WindowRecord> = {};
      for (const [id, win] of Object.entries(prev.windows)) {
        if (win.workspaceId === fromWorkspaceId) {
          windows[id] = { ...win, workspaceId: toWorkspaceId };
          changed = true;
        } else {
          windows[id] = win;
        }
      }
      return changed ? { ...prev, windows } : prev;
    });
  }

  focusWorkspaceTop(workspaceId: string): void {
    const state = this.store.getState();
    const topId = this.findTopVisibleInWorkspace(state.zOrder, state.windows, workspaceId);
    this.store.setState((prev) => ({ ...prev, focusedWindowId: topId }));
    const win = topId ? state.windows[topId] : null;
    this.bus.emit('window:focused', { windowId: topId, appId: win?.appId || null });
  }

  cycleFocus(workspaceId: string, reverse = false): void {
    const state = this.store.getState();
    const candidates = state.zOrder
      .map((id) => state.windows[id])
      .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === workspaceId && w.state !== 'minimized'));
    if (candidates.length === 0) return;
    const currentIdx = candidates.findIndex((w) => w.id === state.focusedWindowId);
    const nextIdx = reverse
      ? currentIdx <= 0
        ? candidates.length - 1
        : currentIdx - 1
      : currentIdx === -1 || currentIdx === candidates.length - 1
        ? 0
        : currentIdx + 1;
    const next = candidates[nextIdx];
    if (next) this.focusWindow(next.id);
  }

  getWorkspaceWindows(workspaceId: string): WindowRecord[] {
    const state = this.store.getState();
    return state.zOrder
      .map((id) => state.windows[id])
      .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === workspaceId));
  }

  getFocusedWindow(): WindowRecord | null {
    const state = this.store.getState();
    return state.focusedWindowId ? state.windows[state.focusedWindowId] || null : null;
  }

  private findTopVisibleInWorkspace(
    zOrder: string[],
    windows: Record<string, WindowRecord>,
    workspaceId: string,
  ): string | null {
    for (let i = zOrder.length - 1; i >= 0; i--) {
      const id = zOrder[i];
      if (!id) continue;
      const win = windows[id];
      if (win && win.workspaceId === workspaceId && win.state !== 'minimized') {
        return id;
      }
    }
    return null;
  }
}
