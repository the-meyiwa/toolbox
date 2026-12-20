import type { EventBus, KernelEvents } from '../event-bus';
import { createPersistedStore, createStore, type Store } from '../store';
import {
  isValidWallpaperPreset,
  loadCustomWallpaperDataUrl,
  pickRandomWallpaper,
  readImageFileAsDataUrl,
  saveCustomWallpaperDataUrl,
  type WallpaperPreset,
} from './wallpapers';

export type { WallpaperPreset } from './wallpapers';
export type ThemePreference = 'light' | 'dark' | 'system';
export type TypographyPreset = 'geist' | 'manrope' | 'system';
export type DockPosition = 'bottom' | 'left' | 'right';
export type DockSize = 'sm' | 'md' | 'lg';

export interface EnvironmentSettings {
  theme: ThemePreference;
  typography: TypographyPreset;
  pinnedApps: string[];
  desktopPinnedApps: string[];
  clock24h: boolean;
  reduceMotion: boolean;
  showDesktopIcons: boolean;
  wallpaper: WallpaperPreset;
  dockPosition: DockPosition;
  dockSize: DockSize;
  dockAutoHide: boolean;
  manualTilingEnabled: boolean;
}

const STORAGE_KEY = 'toolbox.v2.settings';
const THEME_STORAGE_KEY = 'toolbox.v2.theme';

const DEFAULT_PINNED = [
  'com.toolbox.files',
  'com.toolbox.terminal',
  'com.toolbox.code',
  'com.toolbox.text',
  'com.toolbox.calculator',
  'com.toolbox.apps',
  'com.toolbox.studio',
  'com.toolbox.environments',
  'com.toolbox.assistant',
  'com.toolbox.settings',
];

const DEFAULT_DESKTOP_PINNED = [
  'com.toolbox.files',
  'com.toolbox.terminal',
  'com.toolbox.code',
  'com.toolbox.studio',
  'com.toolbox.apps',
  'com.toolbox.monitor',
];

export const DEFAULT_SETTINGS: EnvironmentSettings = {
  theme: 'system',
  typography: 'geist',
  pinnedApps: DEFAULT_PINNED,
  desktopPinnedApps: DEFAULT_DESKTOP_PINNED,
  clock24h: false,
  reduceMotion: false,
  showDesktopIcons: true,
  wallpaper: 'gradient-mist',
  dockPosition: 'bottom',
  dockSize: 'md',
  dockAutoHide: false,
  manualTilingEnabled: false,
};

const VALID_TYPOGRAPHY = new Set<TypographyPreset>(['geist', 'manrope', 'system']);
const VALID_DOCK_POS = new Set<DockPosition>(['bottom', 'left', 'right']);
const VALID_DOCK_SIZE = new Set<DockSize>(['sm', 'md', 'lg']);

function sanitizeSettings(raw: unknown): EnvironmentSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const theme =
    obj.theme === 'light' || obj.theme === 'dark' || obj.theme === 'system'
      ? obj.theme
      : DEFAULT_SETTINGS.theme;
  const typography = VALID_TYPOGRAPHY.has(obj.typography as TypographyPreset)
    ? (obj.typography as TypographyPreset)
    : DEFAULT_SETTINGS.typography;
  const pinnedApps = Array.isArray(obj.pinnedApps)
    ? obj.pinnedApps.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.pinnedApps;
  const desktopPinnedApps = Array.isArray(obj.desktopPinnedApps)
    ? obj.desktopPinnedApps.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.desktopPinnedApps;
  const wallpaper: WallpaperPreset = isValidWallpaperPreset(obj.wallpaper)
    ? obj.wallpaper
    : pickRandomWallpaper();
  const dockPosition = VALID_DOCK_POS.has(obj.dockPosition as DockPosition)
    ? (obj.dockPosition as DockPosition)
    : DEFAULT_SETTINGS.dockPosition;
  const dockSize = VALID_DOCK_SIZE.has(obj.dockSize as DockSize)
    ? (obj.dockSize as DockSize)
    : DEFAULT_SETTINGS.dockSize;
  return {
    theme,
    typography,
    pinnedApps,
    desktopPinnedApps,
    clock24h: Boolean(obj.clock24h),
    reduceMotion: Boolean(obj.reduceMotion),
    showDesktopIcons:
      typeof obj.showDesktopIcons === 'boolean'
        ? obj.showDesktopIcons
        : DEFAULT_SETTINGS.showDesktopIcons,
    wallpaper,
    dockPosition,
    dockSize,
    dockAutoHide:
      typeof obj.dockAutoHide === 'boolean' ? obj.dockAutoHide : DEFAULT_SETTINGS.dockAutoHide,
    manualTilingEnabled:
      typeof obj.manualTilingEnabled === 'boolean'
        ? obj.manualTilingEnabled
        : DEFAULT_SETTINGS.manualTilingEnabled,
  };
}

function resolveThemeValue(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export class SettingsService {
  readonly store: Store<EnvironmentSettings>;
  readonly resolvedThemeStore: Store<'light' | 'dark'>;
  readonly customWallpaperStore: Store<string | null>;
  private readonly bus: EventBus<KernelEvents>;
  private mediaQuery: MediaQueryList | null = null;
  private readonly onMediaChange = () => this.applyTheme();

  constructor(bus: EventBus<KernelEvents>) {
    this.bus = bus;
    const hasSaved = (() => {
      try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) !== null;
      } catch {
        return false;
      }
    })();
    const initialFallback: EnvironmentSettings = {
      ...structuredClone(DEFAULT_SETTINGS),
      wallpaper: pickRandomWallpaper(),
    };
    this.store = createPersistedStore<EnvironmentSettings>(
      STORAGE_KEY,
      initialFallback,
      sanitizeSettings,
    );
    if (!hasSaved) {
      // Persist the initial randomized solid/gradient so it stays stable until user changes/randomizes it.
      this.store.setState(this.store.getState());
    }
    this.resolvedThemeStore = createStore<'light' | 'dark'>(
      resolveThemeValue(this.store.getState().theme),
    );
    this.customWallpaperStore = createStore<string | null>(null);
  }

  boot(): void {
    this.applyTheme();
    this.applyTypography();
    this.applyMotion();
    void loadCustomWallpaperDataUrl().then((dataUrl) => {
      this.customWallpaperStore.setState(dataUrl);
      if (this.store.getState().wallpaper === 'custom' && !dataUrl) {
        this.setWallpaper(pickRandomWallpaper());
      }
    });
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQuery.addEventListener?.('change', this.onMediaChange);
    }
  }

  dispose(): void {
    this.mediaQuery?.removeEventListener?.('change', this.onMediaChange);
  }

  setTheme(theme: ThemePreference): void {
    this.store.setState((prev) => ({ ...prev, theme }));
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
    this.applyTheme();
  }

  toggleTheme(): void {
    const next = this.resolvedThemeStore.getState() === 'dark' ? 'light' : 'dark';
    this.setTheme(next);
  }

  setTypography(typography: TypographyPreset): void {
    const clean = VALID_TYPOGRAPHY.has(typography) ? typography : 'geist';
    this.store.setState((prev) => ({ ...prev, typography: clean }));
    this.applyTypography();
  }

  pinToDock(appId: string): void {
    this.store.setState((prev) =>
      prev.pinnedApps.includes(appId)
        ? prev
        : { ...prev, pinnedApps: [...prev.pinnedApps, appId] },
    );
  }

  unpinFromDock(appId: string): void {
    this.store.setState((prev) => ({
      ...prev,
      pinnedApps: prev.pinnedApps.filter((id) => id !== appId),
    }));
  }

  toggleDockPin(appId: string): void {
    if (this.store.getState().pinnedApps.includes(appId)) {
      this.unpinFromDock(appId);
    } else {
      this.pinToDock(appId);
    }
  }

  setDesktopShortcut(appId: string, pinned: boolean): void {
    this.store.setState((prev) => {
      const exists = prev.desktopPinnedApps.includes(appId);
      if (pinned && !exists) {
        return { ...prev, desktopPinnedApps: [...prev.desktopPinnedApps, appId] };
      }
      if (!pinned && exists) {
        return { ...prev, desktopPinnedApps: prev.desktopPinnedApps.filter((id) => id !== appId) };
      }
      return prev;
    });
  }

  setClock24h(clock24h: boolean): void {
    this.store.setState((prev) => ({ ...prev, clock24h }));
  }

  setReduceMotion(reduceMotion: boolean): void {
    this.store.setState((prev) => ({ ...prev, reduceMotion }));
    this.applyMotion();
  }

  setShowDesktopIcons(showDesktopIcons: boolean): void {
    this.store.setState((prev) => ({ ...prev, showDesktopIcons }));
  }

  setWallpaper(wallpaper: WallpaperPreset): void {
    const valid: WallpaperPreset = isValidWallpaperPreset(wallpaper)
      ? wallpaper
      : pickRandomWallpaper();
    this.store.setState((prev) => ({ ...prev, wallpaper: valid }));
  }

  randomizeWallpaper(): WallpaperPreset {
    const current = this.store.getState().wallpaper;
    const next = pickRandomWallpaper(current);
    this.store.setState((prev) => ({ ...prev, wallpaper: next }));
    return next;
  }

  async uploadCustomWallpaper(file: File): Promise<void> {
    const dataUrl = await readImageFileAsDataUrl(file);
    await saveCustomWallpaperDataUrl(dataUrl);
    this.customWallpaperStore.setState(dataUrl);
    this.store.setState((prev) => ({ ...prev, wallpaper: 'custom' }));
  }

  async setCustomWallpaperDataUrl(dataUrl: string | null): Promise<void> {
    await saveCustomWallpaperDataUrl(dataUrl);
    this.customWallpaperStore.setState(dataUrl);
    if (dataUrl) {
      this.store.setState((prev) => ({ ...prev, wallpaper: 'custom' }));
    } else if (this.store.getState().wallpaper === 'custom') {
      this.randomizeWallpaper();
    }
  }

  async clearCustomWallpaper(): Promise<void> {
    await this.setCustomWallpaperDataUrl(null);
  }

  setDockPosition(dockPosition: DockPosition): void {
    this.store.setState((prev) => ({ ...prev, dockPosition }));
  }

  setDockSize(dockSize: DockSize): void {
    this.store.setState((prev) => ({ ...prev, dockSize }));
  }

  setDockAutoHide(dockAutoHide: boolean): void {
    this.store.setState((prev) => ({ ...prev, dockAutoHide }));
  }

  setManualTilingEnabled(manualTilingEnabled: boolean): void {
    this.store.setState((prev) => ({ ...prev, manualTilingEnabled: Boolean(manualTilingEnabled) }));
  }

  reorderPinnedApps(fromId: string, toId: string): void {
    if (!fromId || !toId || fromId === toId) return;
    this.store.setState((prev) => {
      const fromIdx = prev.pinnedApps.indexOf(fromId);
      const toIdx = prev.pinnedApps.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev.pinnedApps];
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, fromId);
      return { ...prev, pinnedApps: next };
    });
  }

  private applyTypography(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.typography = this.store.getState().typography;
    }
  }

  private applyMotion(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.reduceMotion = this.store.getState().reduceMotion
        ? 'true'
        : 'false';
    }
  }

  private applyTheme(): void {
    const resolved = resolveThemeValue(this.store.getState().theme);
    this.resolvedThemeStore.setState(resolved);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.theme = resolved;
    }
    this.bus.emit('theme:changed', { resolved });
  }
}
