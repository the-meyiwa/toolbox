import type { EventBus, KernelEvents } from '../event-bus';
import { createStore, type Store } from '../store';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SnapZone =
  | 'left'
  | 'right'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type WindowDisplayState =
  | 'normal'
  | 'minimized'
  | 'maximized'
  | 'snapped-left'
  | 'snapped-right'
  | 'snapped-top-left'
  | 'snapped-top-right'
  | 'snapped-bottom-left'
  | 'snapped-bottom-right';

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
  alwaysOnTop?: boolean;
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
  bounds?: WindowBounds;
  restoreBounds?: WindowBounds;
  state?: WindowDisplayState;
  alwaysOnTop?: boolean;
}

const TOPBAR_HEIGHT = 32;
const DOCK_RESERVE = 64;
const BASE_Z = 100;
const ALWAYS_ON_TOP_OFFSET = 1000;
const PREFS_STORAGE_KEY = 'toolbox.v2.window_prefs';

function computeSnapBounds(
  zone: SnapZone,
  area: { minX: number; minY: number; maxWidth: number; maxHeight: number },
): WindowBounds {
  const halfW = Math.floor(area.maxWidth / 2);
  const remW = area.maxWidth - halfW;
  const halfH = Math.floor(area.maxHeight / 2);
  const remH = area.maxHeight - halfH;

  switch (zone) {
    case 'left':
      return { x: area.minX, y: area.minY, width: halfW, height: area.maxHeight };
    case 'right':
      return { x: area.minX + halfW, y: area.minY, width: remW, height: area.maxHeight };
    case 'top-left':
      return { x: area.minX, y: area.minY, width: halfW, height: halfH };
    case 'top-right':
      return { x: area.minX + halfW, y: area.minY, width: remW, height: halfH };
    case 'bottom-left':
      return { x: area.minX, y: area.minY + halfH, width: halfW, height: remH };
    case 'bottom-right':
      return { x: area.minX + halfW, y: area.minY + halfH, width: remW, height: remH };
  }
}

function readWindowPrefs(): Record<string, { width: number; height: number }> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, { width: number; height: number }>) : {};
  } catch {
    return {};
  }
}

function saveWindowPref(appId: string, width: number, height: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const prefs = readWindowPrefs();
    prefs[appId] = { width: Math.round(width), height: Math.round(height) };
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore storage quota failures */
  }
}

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
    let normalIdx = 0;
    let pinnedIdx = 0;
    zOrder.forEach((id) => {
      const win = next[id];
      if (!win) return;
      if (win.alwaysOnTop) {
        next[id] = { ...win, zIndex: BASE_Z + ALWAYS_ON_TOP_OFFSET + pinnedIdx++ };
      } else {
        next[id] = { ...win, zIndex: BASE_Z + normalIdx++ };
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
        } else if (win.state.startsWith('snapped-')) {
          const zone = win.state.slice('snapped-'.length) as SnapZone;
          windows[id] = {
            ...win,
            bounds: computeSnapBounds(zone, area),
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
    const resizable = opts.resizable ?? true;
    const maximizable = opts.maximizable ?? true;
    const state = this.store.getState();
    const workspaceCount = Object.values(state.windows).filter(
      (w) => w.workspaceId === opts.workspaceId,
    ).length;

    const area = this.workArea();
    const prefs = readWindowPrefs();
    const pref = resizable && !opts.bounds ? prefs[opts.appId] : undefined;

    const offset = (workspaceCount % 8) * 26;
    const desiredW = Math.min(pref?.width ?? opts.width ?? 760, Math.max(minWidth, area.maxWidth - 48));
    const desiredH = Math.min(pref?.height ?? opts.height ?? 520, Math.max(minHeight, area.maxHeight - 40));
    const startX = Math.max(area.minX + 24, Math.floor((area.maxWidth - desiredW) / 2) - 40 + offset);
    const startY = Math.max(area.minY + 18, Math.floor((area.maxHeight - desiredH) / 2) + area.minY - 20 + offset);

    const defaultBounds = this.clampBounds(
      opts.bounds || { x: startX, y: startY, width: desiredW, height: desiredH },
      minWidth,
      minHeight,
    );
    const restoreBounds = opts.restoreBounds
      ? this.clampBounds(opts.restoreBounds, minWidth, minHeight)
      : defaultBounds;

    let initialState: WindowDisplayState = opts.state || 'normal';
    let bounds = defaultBounds;

    if (initialState === 'maximized' && maximizable) {
      bounds = { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight };
    } else if (initialState.startsWith('snapped-') && resizable) {
      const zone = initialState.slice('snapped-'.length) as SnapZone;
      bounds = computeSnapBounds(zone, area);
    } else if (initialState !== 'minimized') {
      initialState = 'normal';
    }

    const record: WindowRecord = {
      id,
      appId: opts.appId,
      instanceId,
      title: opts.title,
      workspaceId: opts.workspaceId,
      bounds,
      restoreBounds,
      minWidth,
      minHeight,
      resizable,
      maximizable,
      state: initialState,
      alwaysOnTop: Boolean(opts.alwaysOnTop),
      zIndex: BASE_Z + state.zOrder.length,
      createdAt: Date.now(),
    };

    this.store.setState((prev) => {
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, { ...prev.windows, [id]: record });
      const focusedWindowId = initialState === 'minimized' ? prev.focusedWindowId : id;
      return { ...prev, windows, zOrder, focusedWindowId };
    });

    this.bus.emit('window:opened', { windowId: id, appId: opts.appId, workspaceId: opts.workspaceId });
    if (initialState !== 'minimized') {
      this.bus.emit('window:focused', { windowId: id, appId: opts.appId });
    }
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

  snapWindow(id: string, zone: SnapZone): void {
    const existing = this.store.getState().windows[id];
    if (!existing || !existing.resizable) return;
    const targetState = `snapped-${zone}` as WindowDisplayState;
    if (existing.state === targetState) {
      this.restoreWindow(id);
      return;
    }

    const bounds = computeSnapBounds(zone, this.workArea());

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

  beginDragRestore(id: string, pointerX: number, pointerY: number, ratioX = 0.5): WindowBounds | null {
    const existing = this.store.getState().windows[id];
    if (!existing) return null;
    if (existing.state !== 'maximized' && !existing.state.startsWith('snapped-')) {
      return existing.bounds;
    }

    const area = this.workArea();
    const restored = this.clampBounds(existing.restoreBounds, existing.minWidth, existing.minHeight);
    const clampedRatio = Math.min(0.85, Math.max(0.15, ratioX));
    const rawX = Math.round(pointerX - restored.width * clampedRatio);
    const rawY = Math.round(pointerY - 18);
    const nextX = Math.min(Math.max(rawX, -restored.width + 80), area.maxWidth - 80);
    const nextY = Math.min(Math.max(rawY, area.minY), area.minY + area.maxHeight - 34);
    const bounds: WindowBounds = {
      x: nextX,
      y: nextY,
      width: restored.width,
      height: restored.height,
    };

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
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

    return bounds;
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
    let savedAppId: string | null = null;
    let savedWidth = 0;
    let savedHeight = 0;
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win || !win.resizable) return prev;
      const clamped = this.clampBounds(nextBounds, win.minWidth, win.minHeight);
      savedAppId = win.appId;
      savedWidth = clamped.width;
      savedHeight = clamped.height;
      return {
        ...prev,
        windows: {
          ...prev.windows,
          [id]: { ...win, state: 'normal', bounds: clamped, restoreBounds: clamped },
        },
      };
    });
    if (savedAppId) {
      saveWindowPref(savedAppId, savedWidth, savedHeight);
    }
  }

  toggleAlwaysOnTop(id: string): void {
    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const windows = this.recomputeZ(prev.zOrder, {
        ...prev.windows,
        [id]: { ...win, alwaysOnTop: !win.alwaysOnTop },
      });
      return { ...prev, windows };
    });
  }

  centerWindow(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing) return;
    const area = this.workArea();
    const base = existing.state === 'normal' ? existing.bounds : existing.restoreBounds;
    const clamped = this.clampBounds(base, existing.minWidth, existing.minHeight);
    const bounds: WindowBounds = {
      x: area.minX + Math.floor((area.maxWidth - clamped.width) / 2),
      y: area.minY + Math.floor((area.maxHeight - clamped.height) / 2),
      width: clamped.width,
      height: clamped.height,
    };

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, {
        ...prev.windows,
        [id]: { ...win, state: 'normal', bounds, restoreBounds: bounds },
      });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });
    this.bus.emit('window:focused', { windowId: id, appId: existing.appId });
  }

  expandEdge(id: string, edge: 'n' | 's' | 'e' | 'w'): void {
    const existing = this.store.getState().windows[id];
    if (!existing || !existing.resizable) return;
    const area = this.workArea();
    const b = existing.bounds;
    let next: WindowBounds;
    if (edge === 'w') {
      next = { x: area.minX, y: b.y, width: b.x + b.width - area.minX, height: b.height };
    } else if (edge === 'e') {
      next = { x: b.x, y: b.y, width: area.minX + area.maxWidth - b.x, height: b.height };
    } else if (edge === 'n') {
      next = { x: b.x, y: area.minY, width: b.width, height: b.y + b.height - area.minY };
    } else {
      next = { x: b.x, y: b.y, width: b.width, height: area.minY + area.maxHeight - b.y };
    }
    const clamped = this.clampBounds(next, existing.minWidth, existing.minHeight);
    this.resizeWindow(id, clamped);
  }

  tileWorkspaceWindows(workspaceId: string): void {
    const state = this.store.getState();
    const visible = state.zOrder
      .map((id) => state.windows[id])
      .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === workspaceId && w.state !== 'minimized'));
    if (visible.length === 0) return;

    const area = this.workArea();
    const cols = Math.ceil(Math.sqrt(visible.length));
    const rows = Math.ceil(visible.length / cols);
    const cellH = Math.floor(area.maxHeight / rows);

    this.store.setState((prev) => {
      const nextWindows = { ...prev.windows };
      visible.forEach((win, idx) => {
        const row = Math.floor(idx / cols);
        const col = idx % cols;
        const itemsInRow = row === rows - 1 ? visible.length - row * cols : cols;
        const cellW = Math.floor(area.maxWidth / itemsInRow);
        const x = area.minX + col * cellW;
        const y = area.minY + row * cellH;
        const w = col === itemsInRow - 1 ? area.minX + area.maxWidth - x : cellW;
        const h = row === rows - 1 ? area.minY + area.maxHeight - y : cellH;

        const targetBounds = win.resizable
          ? this.clampBounds({ x, y, width: w, height: h }, win.minWidth, win.minHeight)
          : this.clampBounds(
              {
                x: x + Math.max(0, Math.floor((w - win.bounds.width) / 2)),
                y: y + Math.max(0, Math.floor((h - win.bounds.height) / 2)),
                width: win.bounds.width,
                height: win.bounds.height,
              },
              win.minWidth,
              win.minHeight,
            );
        nextWindows[win.id] = {
          ...win,
          state: 'normal',
          bounds: targetBounds,
          restoreBounds: targetBounds,
        };
      });
      return { ...prev, windows: nextWindows };
    });
  }

  cascadeWorkspaceWindows(workspaceId: string): void {
    const state = this.store.getState();
    const visible = state.zOrder
      .map((id) => state.windows[id])
      .filter((w): w is WindowRecord => Boolean(w && w.workspaceId === workspaceId && w.state !== 'minimized'));
    if (visible.length === 0) return;

    const area = this.workArea();
    const step = 28;
    this.store.setState((prev) => {
      const nextWindows = { ...prev.windows };
      const cascadedIds: string[] = [];
      visible.forEach((win, idx) => {
        const slot = idx % 8;
        const x = area.minX + 24 + slot * step;
        const y = area.minY + 18 + slot * step;
        const base = win.state === 'normal' ? win.bounds : win.restoreBounds;
        const bounds = this.clampBounds(
          {
            x,
            y,
            width: Math.min(base.width, Math.max(win.minWidth, area.maxWidth - 160)),
            height: Math.min(base.height, Math.max(win.minHeight, area.maxHeight - 120)),
          },
          win.minWidth,
          win.minHeight,
        );
        nextWindows[win.id] = {
          ...win,
          state: 'normal',
          bounds,
          restoreBounds: bounds,
        };
        cascadedIds.push(win.id);
      });
      const zOrder = [
        ...prev.zOrder.filter((id) => !cascadedIds.includes(id)),
        ...cascadedIds,
      ];
      const windows = this.recomputeZ(zOrder, nextWindows);
      const topId = cascadedIds[cascadedIds.length - 1] || prev.focusedWindowId;
      return { ...prev, windows, zOrder, focusedWindowId: topId };
    });
  }

  minimizeWorkspaceWindows(workspaceId: string): void {
    const state = this.store.getState();
    const targets = Object.values(state.windows).filter(
      (w) => w.workspaceId === workspaceId && w.state !== 'minimized',
    );
    if (targets.length === 0) return;

    this.store.setState((prev) => {
      const windows = { ...prev.windows };
      for (const target of targets) {
        const win = windows[target.id];
        if (!win || win.state === 'minimized') continue;
        const restoreBounds = win.state === 'normal' ? win.bounds : win.restoreBounds;
        windows[target.id] = { ...win, state: 'minimized', restoreBounds };
      }
      const focusedWindowId = this.findTopVisibleInWorkspace(prev.zOrder, windows, workspaceId);
      return { ...prev, windows, focusedWindowId };
    });

    const nextFocused = this.getFocusedWindow();
    this.bus.emit('window:focused', {
      windowId: nextFocused?.id || null,
      appId: nextFocused?.appId || null,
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
    let best: WindowRecord | null = null;
    for (const id of zOrder) {
      const win = windows[id];
      if (!win || win.workspaceId !== workspaceId || win.state === 'minimized') continue;
      if (!best || win.zIndex >= best.zIndex) {
        best = win;
      }
    }
    return best ? best.id : null;
  }
}
