import type { EventBus, KernelEvents } from '../event-bus';
import { createStore, type Store } from '../store';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowDisplayState = 'normal' | 'minimized' | 'maximized' | 'fullscreen';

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
const BASE_Z = 20;
const ALWAYS_ON_TOP_OFFSET = 500;
const FULLSCREEN_Z_OFFSET = 910;
const PREFS_STORAGE_KEY = 'toolbox.v2.window_prefs';

export interface DockLayoutMetrics {
  position: 'bottom' | 'left' | 'right';
  size: 'sm' | 'md' | 'lg';
  autoHide: boolean;
}

let windowPrefsCache: Record<string, { width: number; height: number }> | null = null;
let windowPrefsCacheRaw: string | null | undefined = undefined;

export function resetWindowPrefsCache(): void {
  windowPrefsCache = null;
  windowPrefsCacheRaw = undefined;
}

function readWindowPrefs(): Record<string, { width: number; height: number }> {
  if (typeof localStorage === 'undefined') {
    if (!windowPrefsCache) windowPrefsCache = {};
    return windowPrefsCache;
  }
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (windowPrefsCache && raw === windowPrefsCacheRaw) {
      return windowPrefsCache;
    }
    windowPrefsCacheRaw = raw;
    if (!raw) {
      windowPrefsCache = {};
      return windowPrefsCache;
    }
    const parsed = JSON.parse(raw);
    windowPrefsCache =
      parsed && typeof parsed === 'object'
        ? (parsed as Record<string, { width: number; height: number }>)
        : {};
    return windowPrefsCache;
  } catch {
    windowPrefsCache = {};
    windowPrefsCacheRaw = null;
    return windowPrefsCache;
  }
}

function saveWindowPref(appId: string, width: number, height: number): void {
  const w = Math.round(width);
  const h = Math.round(height);
  const prefs = readWindowPrefs();
  const prev = prefs[appId];
  if (prev && prev.width === w && prev.height === h) return;
  prefs[appId] = { width: w, height: h };
  if (typeof localStorage === 'undefined') return;
  try {
    const serialized = JSON.stringify(prefs);
    localStorage.setItem(PREFS_STORAGE_KEY, serialized);
    windowPrefsCacheRaw = serialized;
  } catch {
    /* ignore storage quota failures */
  }
}

export class WindowManager {
  readonly store: Store<WindowManagerState>;
  private readonly bus: EventBus<KernelEvents>;
  private nextId = 1;
  private dockMetrics: DockLayoutMetrics = {
    position: 'bottom',
    size: 'md',
    autoHide: false,
  };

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

  setDockLayout(metrics: DockLayoutMetrics): void {
    if (
      this.dockMetrics.position === metrics.position &&
      this.dockMetrics.size === metrics.size &&
      this.dockMetrics.autoHide === metrics.autoHide
    ) {
      return;
    }
    this.dockMetrics = { ...metrics };
    const area = this.workArea();
    this.store.setState((prev) => {
      let changed = false;
      const windows: Record<string, WindowRecord> = {};
      for (const [id, win] of Object.entries(prev.windows)) {
        if (win.state === 'maximized') {
          changed = true;
          windows[id] = {
            ...win,
            bounds: { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight },
          };
        } else {
          windows[id] = win;
        }
      }
      return changed ? { ...prev, windows } : prev;
    });
  }

  private dockReservePx(): number {
    if (this.dockMetrics.autoHide) return 0;
    if (this.dockMetrics.size === 'sm') return 64;
    if (this.dockMetrics.size === 'lg') return 84;
    return 76;
  }

  private workArea(): { minX: number; minY: number; maxWidth: number; maxHeight: number } {
    const { width, height } = this.store.getState().viewport;
    const reserve = this.dockReservePx();
    const sideReserve = this.dockMetrics.autoHide
      ? 0
      : this.dockMetrics.size === 'sm'
        ? 60
        : this.dockMetrics.size === 'lg'
          ? 76
          : 68;
    const minX = this.dockMetrics.position === 'left' ? sideReserve : 0;
    const rightReserve = this.dockMetrics.position === 'right' ? sideReserve : 0;
    const bottomReserve = this.dockMetrics.position === 'bottom' ? reserve : 0;
    return {
      minX,
      minY: TOPBAR_HEIGHT,
      maxWidth: Math.max(320, width - minX - rightReserve),
      maxHeight: Math.max(240, height - TOPBAR_HEIGHT - bottomReserve),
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
    let fullscreenIdx = 0;
    zOrder.forEach((id) => {
      const win = next[id];
      if (!win) return;
      if (win.state === 'fullscreen') {
        next[id] = { ...win, zIndex: BASE_Z + FULLSCREEN_Z_OFFSET + fullscreenIdx++ };
      } else if (win.alwaysOnTop) {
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
      const reserve = this.dockReservePx();
      const sideReserve = this.dockMetrics.autoHide
        ? 0
        : this.dockMetrics.size === 'sm'
          ? 60
          : this.dockMetrics.size === 'lg'
            ? 76
            : 68;
      const minX = this.dockMetrics.position === 'left' ? sideReserve : 0;
      const rightReserve = this.dockMetrics.position === 'right' ? sideReserve : 0;
      const bottomReserve = this.dockMetrics.position === 'bottom' ? reserve : 0;
      const area = {
        minX,
        minY: TOPBAR_HEIGHT,
        maxWidth: Math.max(320, safeW - minX - rightReserve),
        maxHeight: Math.max(240, safeH - TOPBAR_HEIGHT - bottomReserve),
      };
      const windows: Record<string, WindowRecord> = {};
      for (const [id, win] of Object.entries(prev.windows)) {
        if (win.state === 'fullscreen') {
          windows[id] = {
            ...win,
            bounds: { x: 0, y: 0, width: safeW, height: safeH },
          };
        } else if (win.state === 'maximized') {
          windows[id] = {
            ...win,
            bounds: { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight },
          };
        } else {
          const w = Math.min(Math.max(win.bounds.width, win.minWidth), area.maxWidth);
          const h = Math.min(Math.max(win.bounds.height, win.minHeight), area.maxHeight);
          const x = Math.min(
            Math.max(win.bounds.x, area.minX),
            Math.max(area.minX, area.minX + area.maxWidth - w),
          );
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

    if (initialState === 'fullscreen' && maximizable) {
      bounds = { x: 0, y: 0, width: state.viewport.width, height: state.viewport.height };
    } else if (initialState === 'maximized' && maximizable) {
      bounds = { x: area.minX, y: area.minY, width: area.maxWidth, height: area.maxHeight };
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

  clearFocus(): void {
    if (!this.store.getState().focusedWindowId) return;
    this.store.setState((prev) => ({ ...prev, focusedWindowId: null }));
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
    if (existing.state === 'maximized' || existing.state === 'fullscreen') {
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

  toggleFullscreen(id: string): void {
    const existing = this.store.getState().windows[id];
    if (!existing || !existing.maximizable) return;
    if (existing.state === 'fullscreen') {
      this.restoreWindow(id);
      return;
    }

    this.store.setState((prev) => {
      const win = prev.windows[id];
      if (!win) return prev;
      const restoreBounds = win.state === 'normal' ? win.bounds : win.restoreBounds;
      const zOrder = [...prev.zOrder.filter((w) => w !== id), id];
      const windows = this.recomputeZ(zOrder, {
        ...prev.windows,
        [id]: {
          ...win,
          state: 'fullscreen',
          restoreBounds,
          bounds: { x: 0, y: 0, width: prev.viewport.width, height: prev.viewport.height },
        },
      });
      return { ...prev, windows, zOrder, focusedWindowId: id };
    });
  }

  beginDragRestore(id: string, pointerX: number, pointerY: number, ratioX = 0.5): WindowBounds | null {
    const existing = this.store.getState().windows[id];
    if (!existing) return null;
    if (existing.state !== 'maximized' && existing.state !== 'fullscreen') {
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
      const windows = this.recomputeZ(prev.zOrder, {
        ...prev.windows,
        [id]: {
          ...win,
          state: 'normal',
          bounds,
          restoreBounds: bounds,
        },
      });
      return {
        ...prev,
        windows,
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

  /**
   * Explicitly invokes Pop!_OS-inspired master/stack manual tiling on visible
   * windows in a workspace. Never triggered automatically on window drag.
   */
  applyManualTiling(workspaceId: string): void {
    const state = this.store.getState();
    const visible = Object.values(state.windows)
      .filter(
        (w) =>
          w.workspaceId === workspaceId &&
          w.state !== 'minimized' &&
          w.state !== 'fullscreen',
      )
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

    if (visible.length === 0) return;

    const area = this.workArea();
    const GAP = 8;
    const usableW = Math.max(320, area.maxWidth - GAP * 2);
    const usableH = Math.max(240, area.maxHeight - GAP * 2);
    const originX = area.minX + GAP;
    const originY = area.minY + GAP;

    const targets = new Map<string, WindowBounds>();
    if (visible.length === 1) {
      targets.set(visible[0]!.id, {
        x: originX,
        y: originY,
        width: usableW,
        height: usableH,
      });
    } else if (visible.length === 2) {
      const colW = Math.floor((usableW - GAP) / 2);
      targets.set(visible[0]!.id, {
        x: originX,
        y: originY,
        width: colW,
        height: usableH,
      });
      targets.set(visible[1]!.id, {
        x: originX + colW + GAP,
        y: originY,
        width: usableW - colW - GAP,
        height: usableH,
      });
    } else {
      const masterW = Math.floor(usableW * 0.52);
      const stackW = usableW - masterW - GAP;
      const stackCount = visible.length - 1;
      const slotH = Math.floor((usableH - GAP * (stackCount - 1)) / stackCount);

      targets.set(visible[0]!.id, {
        x: originX,
        y: originY,
        width: masterW,
        height: usableH,
      });

      for (let i = 1; i < visible.length; i++) {
        const stackIdx = i - 1;
        const y = originY + stackIdx * (slotH + GAP);
        const isLast = i === visible.length - 1;
        const h = isLast ? originY + usableH - y : slotH;
        targets.set(visible[i]!.id, {
          x: originX + masterW + GAP,
          y,
          width: stackW,
          height: h,
        });
      }
    }

    this.store.setState((prev) => {
      const windows = { ...prev.windows };
      for (const win of visible) {
        const current = windows[win.id];
        const rawTarget = targets.get(win.id);
        if (!current || !rawTarget) continue;
        const clamped = this.clampBounds(rawTarget, current.minWidth, current.minHeight);
        const restoreBounds = current.state === 'normal' ? current.bounds : current.restoreBounds;
        windows[win.id] = {
          ...current,
          state: 'normal',
          bounds: clamped,
          restoreBounds,
        };
      }
      return { ...prev, windows };
    });
  }

  /**
   * Snaps a single window cleanly to a half or quadrant region of the desktop work area.
   */
  snapWindowToRegion(
    windowId: string,
    region: 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right',
  ): void {
    const win = this.store.getState().windows[windowId];
    if (!win || !win.resizable) return;
    const area = this.workArea();
    const GAP = 8;
    const usableW = Math.max(320, area.maxWidth - GAP * 2);
    const usableH = Math.max(240, area.maxHeight - GAP * 2);
    const originX = area.minX + GAP;
    const originY = area.minY + GAP;
    const halfW = Math.floor((usableW - GAP) / 2);
    const halfH = Math.floor((usableH - GAP) / 2);

    const boundsMap: Record<typeof region, WindowBounds> = {
      left: { x: originX, y: originY, width: halfW, height: usableH },
      right: { x: originX + halfW + GAP, y: originY, width: usableW - halfW - GAP, height: usableH },
      'top-left': { x: originX, y: originY, width: halfW, height: halfH },
      'top-right': { x: originX + halfW + GAP, y: originY, width: usableW - halfW - GAP, height: halfH },
      'bottom-left': { x: originX, y: originY + halfH + GAP, width: halfW, height: usableH - halfH - GAP },
      'bottom-right': {
        x: originX + halfW + GAP,
        y: originY + halfH + GAP,
        width: usableW - halfW - GAP,
        height: usableH - halfH - GAP,
      },
    };

    const clamped = this.clampBounds(boundsMap[region], win.minWidth, win.minHeight);
    this.store.setState((prev) => {
      const current = prev.windows[windowId];
      if (!current) return prev;
      const restoreBounds = current.state === 'normal' ? current.bounds : current.restoreBounds;
      return {
        ...prev,
        windows: {
          ...prev.windows,
          [windowId]: { ...current, state: 'normal', bounds: clamped, restoreBounds },
        },
      };
    });
  }

  /**
   * Tiles up to 4 visible windows in a workspace into an even 2x2 quadrant grid.
   */
  tileWorkspaceQuadrants(workspaceId: string): void {
    const state = this.store.getState();
    const visible = Object.values(state.windows)
      .filter(
        (w) =>
          w.workspaceId === workspaceId &&
          w.state !== 'minimized' &&
          w.state !== 'fullscreen',
      )
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

    if (visible.length <= 2) {
      this.applyManualTiling(workspaceId);
      return;
    }

    const area = this.workArea();
    const GAP = 8;
    const usableW = Math.max(320, area.maxWidth - GAP * 2);
    const usableH = Math.max(240, area.maxHeight - GAP * 2);
    const originX = area.minX + GAP;
    const originY = area.minY + GAP;
    const halfW = Math.floor((usableW - GAP) / 2);
    const halfH = Math.floor((usableH - GAP) / 2);
    const slots: WindowBounds[] = [
      { x: originX, y: originY, width: halfW, height: halfH },
      { x: originX + halfW + GAP, y: originY, width: usableW - halfW - GAP, height: halfH },
      { x: originX, y: originY + halfH + GAP, width: halfW, height: usableH - halfH - GAP },
      {
        x: originX + halfW + GAP,
        y: originY + halfH + GAP,
        width: usableW - halfW - GAP,
        height: usableH - halfH - GAP,
      },
    ];

    this.store.setState((prev) => {
      const windows = { ...prev.windows };
      visible.forEach((win, i) => {
        const current = windows[win.id];
        const rawTarget = slots[i % 4]!;
        if (!current) return;
        const clamped = this.clampBounds(rawTarget, current.minWidth, current.minHeight);
        const restoreBounds = current.state === 'normal' ? current.bounds : current.restoreBounds;
        windows[win.id] = { ...current, state: 'normal', bounds: clamped, restoreBounds };
      });
      return { ...prev, windows };
    });
  }

  /**
   * Swaps the tiled slot between the given window and its previous/next sibling
   * inside the same workspace.
   */
  swapTiledWindow(windowId: string, direction: 'prev' | 'next'): void {
    const state = this.store.getState();
    const target = state.windows[windowId];
    if (!target || target.state === 'minimized' || target.state === 'fullscreen') return;

    const visible = Object.values(state.windows)
      .filter(
        (w) =>
          w.workspaceId === target.workspaceId &&
          w.state !== 'minimized' &&
          w.state !== 'fullscreen',
      )
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

    if (visible.length < 2) return;
    const idx = visible.findIndex((w) => w.id === windowId);
    if (idx === -1) return;

    const delta = direction === 'prev' ? -1 : 1;
    const otherIdx = (idx + delta + visible.length) % visible.length;
    const other = visible[otherIdx];
    if (!other || other.id === target.id) return;

    this.store.setState((prev) => {
      const a = prev.windows[target.id];
      const b = prev.windows[other.id];
      if (!a || !b) return prev;
      const boundsA = this.clampBounds(b.bounds, a.minWidth, a.minHeight);
      const boundsB = this.clampBounds(a.bounds, b.minWidth, b.minHeight);
      const nextWindows = this.recomputeZ([...prev.zOrder.filter((id) => id !== a.id), a.id], {
        ...prev.windows,
        [a.id]: { ...a, state: 'normal', bounds: boundsA, createdAt: b.createdAt },
        [b.id]: { ...b, state: 'normal', bounds: boundsB, createdAt: a.createdAt },
      });
      const zOrder = [...prev.zOrder.filter((id) => id !== a.id), a.id];
      return {
        ...prev,
        windows: nextWindows,
        zOrder,
        focusedWindowId: a.id,
      };
    });

    this.bus.emit('window:focused', { windowId: target.id, appId: target.appId });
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
