import type { EventBus, KernelEvents } from '../event-bus';
import { createPersistedStore, createStore, type Store } from '../store';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface EnvironmentSettings {
  theme: ThemePreference;
  pinnedApps: string[];
  desktopPinnedApps: string[];
  clock24h: boolean;
  reduceMotion: boolean;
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

const DEFAULT_SETTINGS: EnvironmentSettings = {
  theme: 'system',
  pinnedApps: DEFAULT_PINNED,
  desktopPinnedApps: DEFAULT_DESKTOP_PINNED,
  clock24h: false,
  reduceMotion: false,
};

function sanitizeSettings(raw: unknown): EnvironmentSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const theme =
    obj.theme === 'light' || obj.theme === 'dark' || obj.theme === 'system'
      ? obj.theme
      : DEFAULT_SETTINGS.theme;
  const pinnedApps = Array.isArray(obj.pinnedApps)
    ? obj.pinnedApps.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.pinnedApps;
  const desktopPinnedApps = Array.isArray(obj.desktopPinnedApps)
    ? obj.desktopPinnedApps.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.desktopPinnedApps;
  return {
    theme,
    pinnedApps,
    desktopPinnedApps,
    clock24h: Boolean(obj.clock24h),
    reduceMotion: Boolean(obj.reduceMotion),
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
  private readonly bus: EventBus<KernelEvents>;
  private mediaQuery: MediaQueryList | null = null;
  private readonly onMediaChange = () => this.applyTheme();

  constructor(bus: EventBus<KernelEvents>) {
    this.bus = bus;
    this.store = createPersistedStore<EnvironmentSettings>(
      STORAGE_KEY,
      structuredClone(DEFAULT_SETTINGS),
      sanitizeSettings,
    );
    this.resolvedThemeStore = createStore<'light' | 'dark'>(
      resolveThemeValue(this.store.getState().theme),
    );
  }

  boot(): void {
    this.applyTheme();
    this.applyMotion();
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
