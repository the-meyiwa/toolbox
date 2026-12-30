import type { EventBus, KernelEvents } from '../event-bus';
import { createPersistedStore, createStore, type Store } from '../store';
import {
  isValidWallpaperPreset,
  loadCustomWallpaperDataUrl,
  pickRandomWallpaper,
  readImageFileAsDataUrl,
  saveCustomWallpaperDataUrl,
  type WallpaperFit,
  type WallpaperPreset,
} from './wallpapers';

export type { WallpaperFit, WallpaperPreset } from './wallpapers';
export type ThemePreference = 'light' | 'dark' | 'system';
export type TypographyPreset = 'geist' | 'manrope' | 'system';
export type DockPosition = 'bottom' | 'left' | 'right';
export type DockSize = 'sm' | 'md' | 'lg';
export type EnvironmentMode = 'standard' | 'immersive';
export type StandardSurfaceStyle = 'frosted' | 'flat';
export type StandardDensity = 'comfortable' | 'compact' | 'spacious';
export type MotionLevel = 'full' | 'reduced' | 'minimal';
export type FontScale = 0.9 | 1 | 1.1;

export interface AccentPresetDef {
  id: string;
  label: string;
  light: string;
  dark: string;
}

export const PERMANENT_DOCK_APP_ID = 'com.toolbox.files';

export const ACCENT_PRESETS: readonly AccentPresetDef[] = [
  { id: 'default', label: 'Slate Blue', light: '#466b9b', dark: '#91b4e5' },
  { id: 'graphite', label: 'Graphite', light: '#3f434a', dark: '#b4bac4' },
  { id: 'emerald', label: 'Emerald', light: '#247454', dark: '#6bc79e' },
  { id: 'teal', label: 'Teal', light: '#236e7a', dark: '#6bc1cf' },
  { id: 'amber', label: 'Amber', light: '#9a651e', dark: '#e3b060' },
  { id: 'violet', label: 'Violet', light: '#5c4b99', dark: '#b2a2eb' },
  { id: 'burgundy', label: 'Burgundy', light: '#7b1e36', dark: '#d97b93' },
] as const;

function ensurePermanentDockApp(apps: string[]): string[] {
  const unique: string[] = [];
  for (const id of apps) {
    const clean = id.trim();
    if (clean && !unique.includes(clean)) unique.push(clean);
  }
  if (!unique.includes(PERMANENT_DOCK_APP_ID)) {
    unique.unshift(PERMANENT_DOCK_APP_ID);
  }
  return unique;
}

function normalizeAccentColor(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SETTINGS.accentColor;
  if (raw === 'crimson') return 'burgundy';
  return ACCENT_PRESETS.some((p) => p.id === raw) ? raw : DEFAULT_SETTINGS.accentColor;
}
export type StandardStartPage = 'home' | 'tools' | 'assistant';
export type MobileNavStyle = 'dock' | 'gesture';
export type WidgetSize = '1x1' | '2x1' | '2x2';
export type StandardWidgetId =
  | 'clock'
  | 'files'
  | 'notes'
  | 'recent'
  | 'assistant'
  | 'calendar'
  | 'mind';
export interface StandardWidgetEntry {
  id: StandardWidgetId;
  size: WidgetSize;
}
export type UnitSystem = 'metric' | 'imperial';
export type EditorFontSize = 12 | 13 | 14 | 16;
export type NotificationSoundName = 'chime' | 'pulse' | 'soft' | 'bell' | 'custom';
export type AssistantPersona =
  | 'balanced'
  | 'executor'
  | 'debugger'
  | 'deescalator'
  | 'advocate'
  | 'guardrail';
export type AssistantVoiceId = 'gb-female' | 'gb-male' | 'us-female' | 'us-male';
export type AssistantOpenTo = 'new' | 'last';
export type AssistantPresentationModeSetting =
  | 'adaptive'
  | 'text-first'
  | 'visual-first'
  | 'interactive-first';
export type AssistantResponseDetailSetting = 'concise' | 'balanced' | 'detailed';
export type AssistantLearningStyleSetting = 'off' | 'examples' | 'guided';
export type AssistantAutonomyLevelSetting = 'ask-first' | 'balanced' | 'autonomous-reversible';

export interface EnvironmentSettings {
  setupCompleted: boolean;
  environmentMode: EnvironmentMode;
  theme: ThemePreference;
  accentColor: string;
  typography: TypographyPreset;
  fontScale: FontScale;
  motionLevel: MotionLevel;
  pinnedApps: string[];
  pinnedFolders: string[];
  desktopPinnedApps: string[];
  clock24h: boolean;
  showMenuBarDate: boolean;
  reduceMotion: boolean;
  showDesktopIcons: boolean;
  wallpaper: WallpaperPreset;
  wallpaperFit: WallpaperFit;
  wallpaperDim: boolean;
  dockVisible: boolean;
  dockPosition: DockPosition;
  dockSize: DockSize;
  dockAutoHide: boolean;
  dockMagnification: boolean;
  manualTilingEnabled: boolean;
  standardSurfaceStyle: StandardSurfaceStyle;
  standardDensity: StandardDensity;
  standardStartPage: StandardStartPage;
  standardShowWidgets: boolean;
  standardShowCommandBar: boolean;
  standardWidgets: string[];
  standardWidgetItems: StandardWidgetEntry[];
  mobileNavStyle: MobileNavStyle;
  // Main-branch Toolbox settings parity
  unitSystem: UnitSystem;
  autoSave: boolean;
  editorWrap: boolean;
  editorFontSize: EditorFontSize;
  keepToolWork: boolean;
  usageLearning: boolean;
  learnTextSuggestions: boolean;
  hapticAudio: boolean;
  swipeGestures: boolean;
  notificationsEnabled: boolean;
  notificationSound: boolean;
  notificationSoundName: NotificationSoundName;
  assistantPersona: AssistantPersona;
  assistantPresentationMode: AssistantPresentationModeSetting;
  assistantResponseDetail: AssistantResponseDetailSetting;
  assistantLearningStyle: AssistantLearningStyleSetting;
  assistantAutonomyLevel: AssistantAutonomyLevelSetting;
  assistantVoice: AssistantVoiceId;
  assistantAutoSpeak: boolean;
  assistantSpeechRate: number;
  assistantAnim: boolean;
  assistantLearns: boolean;
  assistantPopup: boolean;
  assistantOpenTo: AssistantOpenTo;
  displayName: string;
  username: string;
  profileAvatar: string;
  predictivePreloading: boolean;
  onboardingProfiles: string[];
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

const DEFAULT_STANDARD_WIDGETS = ['Clock', 'Files', 'Notes', 'Assistant'];
const DEFAULT_STANDARD_WIDGET_ITEMS: StandardWidgetEntry[] = [
  { id: 'clock', size: '2x1' },
  { id: 'files', size: '1x1' },
  { id: 'notes', size: '1x1' },
  { id: 'assistant', size: '2x1' },
  { id: 'recent', size: '2x1' },
];

const VALID_WIDGET_IDS = new Set<StandardWidgetId>([
  'clock',
  'files',
  'notes',
  'recent',
  'assistant',
  'calendar',
  'mind',
]);
const VALID_WIDGET_SIZES = new Set<WidgetSize>(['1x1', '2x1', '2x2']);
const VALID_UNIT_SYSTEM = new Set<UnitSystem>(['metric', 'imperial']);
const VALID_EDITOR_FONT_SIZES = new Set<EditorFontSize>([12, 13, 14, 16]);
const VALID_NOTIF_SOUNDS = new Set<NotificationSoundName>(['chime', 'pulse', 'soft', 'bell', 'custom']);
const VALID_PERSONAS = new Set<AssistantPersona>([
  'balanced',
  'executor',
  'debugger',
  'deescalator',
  'advocate',
  'guardrail',
]);
const VALID_VOICES = new Set<AssistantVoiceId>(['gb-female', 'gb-male', 'us-female', 'us-male']);
const VALID_OPEN_TO = new Set<AssistantOpenTo>(['new', 'last']);
const VALID_PRESENTATION_MODES = new Set<AssistantPresentationModeSetting>([
  'adaptive',
  'text-first',
  'visual-first',
  'interactive-first',
]);
const VALID_RESPONSE_DETAILS = new Set<AssistantResponseDetailSetting>([
  'concise',
  'balanced',
  'detailed',
]);
const VALID_LEARNING_STYLES = new Set<AssistantLearningStyleSetting>(['off', 'examples', 'guided']);
const VALID_AUTONOMY_LEVELS = new Set<AssistantAutonomyLevelSetting>([
  'ask-first',
  'balanced',
  'autonomous-reversible',
]);

function widgetNameToId(name: string): StandardWidgetId | null {
  const lower = name.trim().toLowerCase();
  if (lower === 'clock') return 'clock';
  if (lower === 'files') return 'files';
  if (lower === 'notes') return 'notes';
  if (lower === 'recent' || lower === 'recent work') return 'recent';
  if (lower === 'assistant') return 'assistant';
  if (lower === 'calendar') return 'calendar';
  if (lower === 'mind') return 'mind';
  return null;
}

function widgetIdToLabel(id: StandardWidgetId): string {
  switch (id) {
    case 'clock':
      return 'Clock';
    case 'files':
      return 'Files';
    case 'notes':
      return 'Notes';
    case 'recent':
      return 'Recent';
    case 'assistant':
      return 'Assistant';
    case 'calendar':
      return 'Calendar';
    case 'mind':
      return 'Mind';
  }
}

export const DEFAULT_SETTINGS: EnvironmentSettings = {
  setupCompleted: false,
  environmentMode: 'standard',
  theme: 'system',
  accentColor: 'default',
  typography: 'geist',
  fontScale: 1,
  motionLevel: 'full',
  pinnedApps: DEFAULT_PINNED,
  pinnedFolders: [],
  desktopPinnedApps: DEFAULT_DESKTOP_PINNED,
  clock24h: false,
  showMenuBarDate: true,
  reduceMotion: false,
  showDesktopIcons: true,
  wallpaper: 'gradient-mist',
  wallpaperFit: 'fill',
  wallpaperDim: false,
  dockVisible: true,
  dockPosition: 'bottom',
  dockSize: 'md',
  dockAutoHide: false,
  dockMagnification: true,
  manualTilingEnabled: false,
  standardSurfaceStyle: 'frosted',
  standardDensity: 'comfortable',
  standardStartPage: 'home',
  standardShowWidgets: true,
  standardShowCommandBar: true,
  standardWidgets: DEFAULT_STANDARD_WIDGETS,
  standardWidgetItems: DEFAULT_STANDARD_WIDGET_ITEMS,
  mobileNavStyle: 'dock',
  unitSystem: 'metric',
  autoSave: true,
  editorWrap: false,
  editorFontSize: 13,
  keepToolWork: true,
  usageLearning: true,
  learnTextSuggestions: false,
  hapticAudio: true,
  swipeGestures: true,
  notificationsEnabled: true,
  notificationSound: false,
  notificationSoundName: 'chime',
  assistantPersona: 'balanced',
  assistantPresentationMode: 'adaptive',
  assistantResponseDetail: 'balanced',
  assistantLearningStyle: 'off',
  assistantAutonomyLevel: 'balanced',
  assistantVoice: 'gb-female',
  assistantAutoSpeak: false,
  assistantSpeechRate: 1,
  assistantAnim: true,
  assistantLearns: true,
  assistantPopup: true,
  assistantOpenTo: 'new',
  displayName: '',
  username: '',
  profileAvatar: 'default',
  predictivePreloading: true,
  onboardingProfiles: [],
};

const VALID_TYPOGRAPHY = new Set<TypographyPreset>(['geist', 'manrope', 'system']);
const VALID_DOCK_POS = new Set<DockPosition>(['bottom', 'left', 'right']);
const VALID_DOCK_SIZE = new Set<DockSize>(['sm', 'md', 'lg']);
const VALID_ENV_MODE = new Set<EnvironmentMode>(['standard', 'immersive']);
const VALID_SURFACE_STYLE = new Set<StandardSurfaceStyle>(['frosted', 'flat']);
const VALID_DENSITY = new Set<StandardDensity>(['comfortable', 'compact', 'spacious']);
const VALID_START_PAGE = new Set<StandardStartPage>(['home', 'tools', 'assistant']);
const VALID_MOBILE_NAV = new Set<MobileNavStyle>(['dock', 'gesture']);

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
  const pinnedApps = ensurePermanentDockApp(
    Array.isArray(obj.pinnedApps)
      ? obj.pinnedApps.filter((x): x is string => typeof x === 'string')
      : DEFAULT_SETTINGS.pinnedApps,
  );
  const pinnedFolders = Array.isArray(obj.pinnedFolders)
    ? [
        ...new Set(
          obj.pinnedFolders
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((p) => p.trim()),
        ),
      ].slice(0, 24)
    : DEFAULT_SETTINGS.pinnedFolders;
  const desktopPinnedApps = Array.isArray(obj.desktopPinnedApps)
    ? obj.desktopPinnedApps.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.desktopPinnedApps;
  const accentColor = normalizeAccentColor(obj.accentColor);
  const fontScale: FontScale =
    obj.fontScale === 0.9 || obj.fontScale === 1 || obj.fontScale === 1.1
      ? obj.fontScale
      : DEFAULT_SETTINGS.fontScale;
  const motionLevel: MotionLevel =
    obj.motionLevel === 'full' || obj.motionLevel === 'reduced' || obj.motionLevel === 'minimal'
      ? obj.motionLevel
      : obj.reduceMotion
        ? 'reduced'
        : DEFAULT_SETTINGS.motionLevel;
  const wallpaper: WallpaperPreset = isValidWallpaperPreset(obj.wallpaper)
    ? obj.wallpaper
    : pickRandomWallpaper();
  const wallpaperFit: WallpaperFit =
    obj.wallpaperFit === 'fill' ||
    obj.wallpaperFit === 'fit' ||
    obj.wallpaperFit === 'stretch' ||
    obj.wallpaperFit === 'center'
      ? obj.wallpaperFit
      : DEFAULT_SETTINGS.wallpaperFit;
  const dockPosition = VALID_DOCK_POS.has(obj.dockPosition as DockPosition)
    ? (obj.dockPosition as DockPosition)
    : DEFAULT_SETTINGS.dockPosition;
  const dockSize = VALID_DOCK_SIZE.has(obj.dockSize as DockSize)
    ? (obj.dockSize as DockSize)
    : DEFAULT_SETTINGS.dockSize;
  const environmentMode = VALID_ENV_MODE.has(obj.environmentMode as EnvironmentMode)
    ? (obj.environmentMode as EnvironmentMode)
    : DEFAULT_SETTINGS.environmentMode;
  const standardSurfaceStyle = VALID_SURFACE_STYLE.has(
    obj.standardSurfaceStyle as StandardSurfaceStyle,
  )
    ? (obj.standardSurfaceStyle as StandardSurfaceStyle)
    : DEFAULT_SETTINGS.standardSurfaceStyle;
  const standardDensity = VALID_DENSITY.has(obj.standardDensity as StandardDensity)
    ? (obj.standardDensity as StandardDensity)
    : DEFAULT_SETTINGS.standardDensity;
  const standardStartPage = VALID_START_PAGE.has(obj.standardStartPage as StandardStartPage)
    ? (obj.standardStartPage as StandardStartPage)
    : DEFAULT_SETTINGS.standardStartPage;
  const standardWidgets = Array.isArray(obj.standardWidgets)
    ? obj.standardWidgets.filter((x): x is string => typeof x === 'string')
    : DEFAULT_SETTINGS.standardWidgets;
  const standardWidgetItems: StandardWidgetEntry[] = (() => {
    if (Array.isArray(obj.standardWidgetItems)) {
      const seen = new Set<StandardWidgetId>();
      const out: StandardWidgetEntry[] = [];
      for (const rawItem of obj.standardWidgetItems) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as { id?: unknown; size?: unknown };
        if (typeof item.id !== 'string' || !VALID_WIDGET_IDS.has(item.id as StandardWidgetId)) {
          continue;
        }
        const id = item.id as StandardWidgetId;
        if (seen.has(id)) continue;
        seen.add(id);
        const size: WidgetSize = VALID_WIDGET_SIZES.has(item.size as WidgetSize)
          ? (item.size as WidgetSize)
          : '1x1';
        out.push({ id, size });
      }
      return out;
    }
    // Migrate legacy standardWidgets labels if standardWidgetItems not saved yet
    const migrated: StandardWidgetEntry[] = [];
    const seen = new Set<StandardWidgetId>();
    for (const label of standardWidgets) {
      const id = widgetNameToId(label);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      migrated.push({ id, size: id === 'clock' || id === 'assistant' ? '2x1' : '1x1' });
    }
    return migrated.length > 0 ? migrated : DEFAULT_STANDARD_WIDGET_ITEMS;
  })();
  const mobileNavStyle = VALID_MOBILE_NAV.has(obj.mobileNavStyle as MobileNavStyle)
    ? (obj.mobileNavStyle as MobileNavStyle)
    : DEFAULT_SETTINGS.mobileNavStyle;
  const unitSystem = VALID_UNIT_SYSTEM.has(obj.unitSystem as UnitSystem)
    ? (obj.unitSystem as UnitSystem)
    : DEFAULT_SETTINGS.unitSystem;
  const editorFontSize = VALID_EDITOR_FONT_SIZES.has(obj.editorFontSize as EditorFontSize)
    ? (obj.editorFontSize as EditorFontSize)
    : DEFAULT_SETTINGS.editorFontSize;
  const notificationSoundName = VALID_NOTIF_SOUNDS.has(
    obj.notificationSoundName as NotificationSoundName,
  )
    ? (obj.notificationSoundName as NotificationSoundName)
    : DEFAULT_SETTINGS.notificationSoundName;
  const assistantPersona = VALID_PERSONAS.has(obj.assistantPersona as AssistantPersona)
    ? (obj.assistantPersona as AssistantPersona)
    : DEFAULT_SETTINGS.assistantPersona;
  const assistantVoice = VALID_VOICES.has(obj.assistantVoice as AssistantVoiceId)
    ? (obj.assistantVoice as AssistantVoiceId)
    : DEFAULT_SETTINGS.assistantVoice;
  const assistantOpenTo = VALID_OPEN_TO.has(obj.assistantOpenTo as AssistantOpenTo)
    ? (obj.assistantOpenTo as AssistantOpenTo)
    : DEFAULT_SETTINGS.assistantOpenTo;
  const assistantPresentationMode = VALID_PRESENTATION_MODES.has(
    obj.assistantPresentationMode as AssistantPresentationModeSetting,
  )
    ? (obj.assistantPresentationMode as AssistantPresentationModeSetting)
    : DEFAULT_SETTINGS.assistantPresentationMode;
  const assistantResponseDetail = VALID_RESPONSE_DETAILS.has(
    obj.assistantResponseDetail as AssistantResponseDetailSetting,
  )
    ? (obj.assistantResponseDetail as AssistantResponseDetailSetting)
    : DEFAULT_SETTINGS.assistantResponseDetail;
  const assistantLearningStyle = VALID_LEARNING_STYLES.has(
    obj.assistantLearningStyle as AssistantLearningStyleSetting,
  )
    ? (obj.assistantLearningStyle as AssistantLearningStyleSetting)
    : DEFAULT_SETTINGS.assistantLearningStyle;
  const assistantAutonomyLevel = VALID_AUTONOMY_LEVELS.has(
    obj.assistantAutonomyLevel as AssistantAutonomyLevelSetting,
  )
    ? (obj.assistantAutonomyLevel as AssistantAutonomyLevelSetting)
    : DEFAULT_SETTINGS.assistantAutonomyLevel;
  return {
    setupCompleted:
      typeof obj.setupCompleted === 'boolean'
        ? obj.setupCompleted
        : DEFAULT_SETTINGS.setupCompleted,
    environmentMode,
    theme,
    accentColor,
    typography,
    fontScale,
    motionLevel,
    pinnedApps,
    pinnedFolders,
    desktopPinnedApps,
    clock24h: Boolean(obj.clock24h),
    showMenuBarDate:
      typeof obj.showMenuBarDate === 'boolean'
        ? obj.showMenuBarDate
        : DEFAULT_SETTINGS.showMenuBarDate,
    reduceMotion: motionLevel !== 'full' || Boolean(obj.reduceMotion),
    showDesktopIcons:
      typeof obj.showDesktopIcons === 'boolean'
        ? obj.showDesktopIcons
        : DEFAULT_SETTINGS.showDesktopIcons,
    wallpaper,
    wallpaperFit,
    wallpaperDim: Boolean(obj.wallpaperDim),
    dockVisible:
      typeof obj.dockVisible === 'boolean' ? obj.dockVisible : DEFAULT_SETTINGS.dockVisible,
    dockPosition,
    dockSize,
    dockAutoHide:
      typeof obj.dockAutoHide === 'boolean' ? obj.dockAutoHide : DEFAULT_SETTINGS.dockAutoHide,
    dockMagnification:
      typeof obj.dockMagnification === 'boolean'
        ? obj.dockMagnification
        : DEFAULT_SETTINGS.dockMagnification,
    manualTilingEnabled:
      typeof obj.manualTilingEnabled === 'boolean'
        ? obj.manualTilingEnabled
        : DEFAULT_SETTINGS.manualTilingEnabled,
    standardSurfaceStyle,
    standardDensity,
    standardStartPage,
    standardShowWidgets:
      typeof obj.standardShowWidgets === 'boolean'
        ? obj.standardShowWidgets
        : DEFAULT_SETTINGS.standardShowWidgets,
    standardShowCommandBar:
      typeof obj.standardShowCommandBar === 'boolean'
        ? obj.standardShowCommandBar
        : DEFAULT_SETTINGS.standardShowCommandBar,
    standardWidgets: standardWidgets.length > 0 ? standardWidgets : DEFAULT_STANDARD_WIDGETS,
    standardWidgetItems,
    mobileNavStyle,
    unitSystem,
    autoSave: typeof obj.autoSave === 'boolean' ? obj.autoSave : DEFAULT_SETTINGS.autoSave,
    editorWrap: typeof obj.editorWrap === 'boolean' ? obj.editorWrap : DEFAULT_SETTINGS.editorWrap,
    editorFontSize,
    keepToolWork:
      typeof obj.keepToolWork === 'boolean' ? obj.keepToolWork : DEFAULT_SETTINGS.keepToolWork,
    usageLearning:
      typeof obj.usageLearning === 'boolean' ? obj.usageLearning : DEFAULT_SETTINGS.usageLearning,
    learnTextSuggestions:
      typeof obj.learnTextSuggestions === 'boolean'
        ? obj.learnTextSuggestions
        : DEFAULT_SETTINGS.learnTextSuggestions,
    hapticAudio:
      typeof obj.hapticAudio === 'boolean' ? obj.hapticAudio : DEFAULT_SETTINGS.hapticAudio,
    swipeGestures:
      typeof obj.swipeGestures === 'boolean' ? obj.swipeGestures : DEFAULT_SETTINGS.swipeGestures,
    notificationsEnabled:
      typeof obj.notificationsEnabled === 'boolean'
        ? obj.notificationsEnabled
        : DEFAULT_SETTINGS.notificationsEnabled,
    notificationSound:
      typeof obj.notificationSound === 'boolean'
        ? obj.notificationSound
        : DEFAULT_SETTINGS.notificationSound,
    notificationSoundName,
    assistantPersona,
    assistantPresentationMode,
    assistantResponseDetail,
    assistantLearningStyle,
    assistantAutonomyLevel,
    assistantVoice,
    assistantAutoSpeak:
      typeof obj.assistantAutoSpeak === 'boolean'
        ? obj.assistantAutoSpeak
        : DEFAULT_SETTINGS.assistantAutoSpeak,
    assistantSpeechRate:
      typeof obj.assistantSpeechRate === 'number' &&
      Number.isFinite(obj.assistantSpeechRate) &&
      obj.assistantSpeechRate >= 0.9 &&
      obj.assistantSpeechRate <= 1.25
        ? Math.round(obj.assistantSpeechRate * 100) / 100
        : DEFAULT_SETTINGS.assistantSpeechRate,
    assistantAnim:
      typeof obj.assistantAnim === 'boolean' ? obj.assistantAnim : DEFAULT_SETTINGS.assistantAnim,
    assistantLearns:
      typeof obj.assistantLearns === 'boolean'
        ? obj.assistantLearns
        : DEFAULT_SETTINGS.assistantLearns,
    assistantPopup:
      typeof obj.assistantPopup === 'boolean'
        ? obj.assistantPopup
        : DEFAULT_SETTINGS.assistantPopup,
    assistantOpenTo,
    displayName: typeof obj.displayName === 'string' ? obj.displayName.slice(0, 60) : '',
    username: typeof obj.username === 'string' ? obj.username.slice(0, 30) : '',
    profileAvatar:
      typeof obj.profileAvatar === 'string' && obj.profileAvatar.trim()
        ? obj.profileAvatar
        : 'default',
    predictivePreloading:
      typeof obj.predictivePreloading === 'boolean'
        ? obj.predictivePreloading
        : DEFAULT_SETTINGS.predictivePreloading,
    onboardingProfiles: Array.isArray(obj.onboardingProfiles)
      ? obj.onboardingProfiles
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 16)
      : DEFAULT_SETTINGS.onboardingProfiles,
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
    this.applyAccent();
    this.applyTypography();
    this.applyFontScale();
    this.applyDensity();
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
    if (appId === PERMANENT_DOCK_APP_ID) return;
    this.store.setState((prev) => ({
      ...prev,
      pinnedApps: ensurePermanentDockApp(prev.pinnedApps.filter((id) => id !== appId)),
    }));
  }

  toggleDockPin(appId: string): void {
    if (appId === PERMANENT_DOCK_APP_ID) {
      this.pinToDock(appId);
      return;
    }
    if (this.store.getState().pinnedApps.includes(appId)) {
      this.unpinFromDock(appId);
    } else {
      this.pinToDock(appId);
    }
  }

  insertPinnedAppAt(appId: string, beforeAppId?: string): void {
    if (!appId || !appId.trim()) return;
    this.store.setState((prev) => {
      const filtered = prev.pinnedApps.filter((id) => id !== appId);
      if (beforeAppId) {
        const idx = filtered.indexOf(beforeAppId);
        if (idx !== -1) {
          filtered.splice(idx, 0, appId);
          return { ...prev, pinnedApps: ensurePermanentDockApp(filtered) };
        }
      }
      filtered.push(appId);
      return { ...prev, pinnedApps: ensurePermanentDockApp(filtered) };
    });
  }

  insertPinnedAppAtIndex(appId: string, index: number): void {
    const clean = appId.trim();
    if (!clean) return;
    this.store.setState((prev) => {
      const filtered = prev.pinnedApps.filter((id) => id !== clean);
      const clamped = Math.max(0, Math.min(filtered.length, Math.round(index)));
      filtered.splice(clamped, 0, clean);
      return { ...prev, pinnedApps: ensurePermanentDockApp(filtered) };
    });
  }

  pinFolderToDock(folderPath: string, beforePath?: string): void {
    const clean = folderPath.trim();
    if (!clean) return;
    this.store.setState((prev) => {
      const filtered = prev.pinnedFolders.filter((p) => p !== clean);
      if (beforePath) {
        const idx = filtered.indexOf(beforePath);
        if (idx !== -1) {
          filtered.splice(idx, 0, clean);
          return { ...prev, pinnedFolders: filtered.slice(0, 24) };
        }
      }
      filtered.push(clean);
      return { ...prev, pinnedFolders: filtered.slice(0, 24) };
    });
  }

  pinFolderToDockAtIndex(folderPath: string, index: number): void {
    const clean = folderPath.trim();
    if (!clean) return;
    this.store.setState((prev) => {
      const filtered = prev.pinnedFolders.filter((p) => p !== clean);
      const clamped = Math.max(0, Math.min(filtered.length, Math.round(index)));
      filtered.splice(clamped, 0, clean);
      return { ...prev, pinnedFolders: filtered.slice(0, 24) };
    });
  }

  unpinFolderFromDock(folderPath: string): void {
    const clean = folderPath.trim();
    this.store.setState((prev) => ({
      ...prev,
      pinnedFolders: prev.pinnedFolders.filter((p) => p !== clean),
    }));
  }

  toggleDockFolderPin(folderPath: string): void {
    const clean = folderPath.trim();
    if (this.store.getState().pinnedFolders.includes(clean)) {
      this.unpinFolderFromDock(clean);
    } else {
      this.pinFolderToDock(clean);
    }
  }

  reorderPinnedFolders(fromPath: string, toPath: string): void {
    if (!fromPath || !toPath || fromPath === toPath) return;
    this.store.setState((prev) => {
      const fromIdx = prev.pinnedFolders.indexOf(fromPath);
      const toIdx = prev.pinnedFolders.indexOf(toPath);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev.pinnedFolders];
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, fromPath);
      return { ...prev, pinnedFolders: next };
    });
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
    this.store.setState((prev) => ({
      ...prev,
      reduceMotion,
      motionLevel: reduceMotion ? (prev.motionLevel === 'minimal' ? 'minimal' : 'reduced') : 'full',
    }));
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

  setWallpaperFit(wallpaperFit: WallpaperFit): void {
    this.store.setState((prev) => ({ ...prev, wallpaperFit }));
  }

  setWallpaperDim(wallpaperDim: boolean): void {
    this.store.setState((prev) => ({ ...prev, wallpaperDim: Boolean(wallpaperDim) }));
  }

  setDockVisible(dockVisible: boolean): void {
    this.store.setState((prev) => ({ ...prev, dockVisible: Boolean(dockVisible) }));
  }

  setShowMenuBarDate(showMenuBarDate: boolean): void {
    this.store.setState((prev) => ({ ...prev, showMenuBarDate: Boolean(showMenuBarDate) }));
  }

  setAccentColor(accentColor: string): void {
    const valid = normalizeAccentColor(accentColor);
    this.store.setState((prev) => ({ ...prev, accentColor: valid }));
    this.applyAccent();
  }

  setFontScale(fontScale: FontScale): void {
    const valid: FontScale =
      fontScale === 0.9 || fontScale === 1 || fontScale === 1.1 ? fontScale : 1;
    this.store.setState((prev) => ({ ...prev, fontScale: valid }));
    this.applyFontScale();
  }

  setMotionLevel(motionLevel: MotionLevel): void {
    const valid: MotionLevel =
      motionLevel === 'full' || motionLevel === 'reduced' || motionLevel === 'minimal'
        ? motionLevel
        : 'full';
    this.store.setState((prev) => ({
      ...prev,
      motionLevel: valid,
      reduceMotion: valid !== 'full',
    }));
    this.applyMotion();
  }

  restoreDefaultWallpaper(): void {
    this.store.setState((prev) => ({
      ...prev,
      wallpaper: DEFAULT_SETTINGS.wallpaper,
      wallpaperFit: DEFAULT_SETTINGS.wallpaperFit,
    }));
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

  setDockMagnification(dockMagnification: boolean): void {
    this.store.setState((prev) => ({ ...prev, dockMagnification: Boolean(dockMagnification) }));
  }

  setManualTilingEnabled(manualTilingEnabled: boolean): void {
    this.store.setState((prev) => ({ ...prev, manualTilingEnabled: Boolean(manualTilingEnabled) }));
  }

  setSetupCompleted(setupCompleted: boolean): void {
    this.store.setState((prev) => ({ ...prev, setupCompleted: Boolean(setupCompleted) }));
  }

  setEnvironmentMode(environmentMode: EnvironmentMode): void {
    const valid = VALID_ENV_MODE.has(environmentMode) ? environmentMode : 'standard';
    this.store.setState((prev) => ({ ...prev, environmentMode: valid }));
  }

  setStandardSurfaceStyle(standardSurfaceStyle: StandardSurfaceStyle): void {
    const valid = VALID_SURFACE_STYLE.has(standardSurfaceStyle) ? standardSurfaceStyle : 'frosted';
    this.store.setState((prev) => ({ ...prev, standardSurfaceStyle: valid }));
  }

  setStandardDensity(standardDensity: StandardDensity): void {
    const valid = VALID_DENSITY.has(standardDensity) ? standardDensity : 'comfortable';
    this.store.setState((prev) => ({ ...prev, standardDensity: valid }));
    this.applyDensity();
  }

  setStandardStartPage(standardStartPage: StandardStartPage): void {
    const valid = VALID_START_PAGE.has(standardStartPage) ? standardStartPage : 'home';
    this.store.setState((prev) => ({ ...prev, standardStartPage: valid }));
  }

  setStandardShowWidgets(standardShowWidgets: boolean): void {
    this.store.setState((prev) => ({ ...prev, standardShowWidgets: Boolean(standardShowWidgets) }));
  }

  setStandardShowCommandBar(standardShowCommandBar: boolean): void {
    this.store.setState((prev) => ({
      ...prev,
      standardShowCommandBar: Boolean(standardShowCommandBar),
    }));
  }

  setStandardWidgets(standardWidgets: string[]): void {
    const clean = standardWidgets.filter((x) => typeof x === 'string' && x.trim().length > 0);
    if (clean.length === 0) return;
    const seen = new Set<StandardWidgetId>();
    const items: StandardWidgetEntry[] = [];
    for (const label of clean) {
      const id = widgetNameToId(label);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const existing = this.store.getState().standardWidgetItems.find((w) => w.id === id);
      items.push({
        id,
        size: existing?.size ?? (id === 'clock' || id === 'assistant' ? '2x1' : '1x1'),
      });
    }
    this.store.setState((prev) => ({
      ...prev,
      standardWidgets: clean,
      standardWidgetItems: items.length > 0 ? items : prev.standardWidgetItems,
    }));
  }

  setStandardWidgetItems(items: StandardWidgetEntry[]): void {
    const seen = new Set<StandardWidgetId>();
    const clean: StandardWidgetEntry[] = [];
    for (const item of items) {
      if (!VALID_WIDGET_IDS.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const size: WidgetSize = VALID_WIDGET_SIZES.has(item.size) ? item.size : '1x1';
      clean.push({ id: item.id, size });
    }
    this.store.setState((prev) => ({
      ...prev,
      standardWidgetItems: clean,
      standardWidgets: clean.map((w) => widgetIdToLabel(w.id)),
    }));
  }

  addStandardWidget(id: StandardWidgetId, size: WidgetSize = '1x1'): void {
    if (!VALID_WIDGET_IDS.has(id)) return;
    const current = this.store.getState().standardWidgetItems;
    if (current.some((w) => w.id === id)) return;
    const validSize: WidgetSize = VALID_WIDGET_SIZES.has(size) ? size : '1x1';
    this.setStandardWidgetItems([...current, { id, size: validSize }]);
  }

  removeStandardWidget(id: StandardWidgetId): void {
    const current = this.store.getState().standardWidgetItems;
    this.setStandardWidgetItems(current.filter((w) => w.id !== id));
  }

  resizeStandardWidget(id: StandardWidgetId, size: WidgetSize): void {
    if (!VALID_WIDGET_SIZES.has(size)) return;
    const current = this.store.getState().standardWidgetItems;
    this.setStandardWidgetItems(current.map((w) => (w.id === id ? { ...w, size } : w)));
  }

  moveStandardWidget(id: StandardWidgetId, delta: -1 | 1): void {
    const current = [...this.store.getState().standardWidgetItems];
    const idx = current.findIndex((w) => w.id === id);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= current.length) return;
    const [moved] = current.splice(idx, 1);
    current.splice(nextIdx, 0, moved!);
    this.setStandardWidgetItems(current);
  }

  setUnitSystem(unitSystem: UnitSystem): void {
    const valid = VALID_UNIT_SYSTEM.has(unitSystem) ? unitSystem : 'metric';
    this.store.setState((prev) => ({ ...prev, unitSystem: valid }));
  }

  setAutoSave(autoSave: boolean): void {
    this.store.setState((prev) => ({ ...prev, autoSave: Boolean(autoSave) }));
  }

  setEditorWrap(editorWrap: boolean): void {
    this.store.setState((prev) => ({ ...prev, editorWrap: Boolean(editorWrap) }));
  }

  setEditorFontSize(editorFontSize: EditorFontSize): void {
    const valid = VALID_EDITOR_FONT_SIZES.has(editorFontSize) ? editorFontSize : 13;
    this.store.setState((prev) => ({ ...prev, editorFontSize: valid }));
  }

  setKeepToolWork(keepToolWork: boolean): void {
    this.store.setState((prev) => ({ ...prev, keepToolWork: Boolean(keepToolWork) }));
  }

  setUsageLearning(usageLearning: boolean): void {
    this.store.setState((prev) => ({ ...prev, usageLearning: Boolean(usageLearning) }));
  }

  setLearnTextSuggestions(learnTextSuggestions: boolean): void {
    this.store.setState((prev) => ({ ...prev, learnTextSuggestions: Boolean(learnTextSuggestions) }));
  }

  setHapticAudio(hapticAudio: boolean): void {
    this.store.setState((prev) => ({ ...prev, hapticAudio: Boolean(hapticAudio) }));
  }

  setSwipeGestures(swipeGestures: boolean): void {
    this.store.setState((prev) => ({ ...prev, swipeGestures: Boolean(swipeGestures) }));
  }

  setNotificationsEnabled(notificationsEnabled: boolean): void {
    this.store.setState((prev) => ({ ...prev, notificationsEnabled: Boolean(notificationsEnabled) }));
  }

  setNotificationSound(notificationSound: boolean): void {
    this.store.setState((prev) => ({ ...prev, notificationSound: Boolean(notificationSound) }));
  }

  setNotificationSoundName(notificationSoundName: NotificationSoundName): void {
    const valid = VALID_NOTIF_SOUNDS.has(notificationSoundName) ? notificationSoundName : 'chime';
    this.store.setState((prev) => ({ ...prev, notificationSoundName: valid }));
  }

  setAssistantPersona(assistantPersona: AssistantPersona): void {
    const valid = VALID_PERSONAS.has(assistantPersona) ? assistantPersona : 'balanced';
    this.store.setState((prev) => ({ ...prev, assistantPersona: valid }));
  }

  setAssistantPresentationMode(mode: AssistantPresentationModeSetting): void {
    const valid = VALID_PRESENTATION_MODES.has(mode) ? mode : 'adaptive';
    this.store.setState((prev) => ({ ...prev, assistantPresentationMode: valid }));
  }

  setAssistantResponseDetail(detail: AssistantResponseDetailSetting): void {
    const valid = VALID_RESPONSE_DETAILS.has(detail) ? detail : 'balanced';
    this.store.setState((prev) => ({ ...prev, assistantResponseDetail: valid }));
  }

  setAssistantLearningStyle(style: AssistantLearningStyleSetting): void {
    const valid = VALID_LEARNING_STYLES.has(style) ? style : 'off';
    this.store.setState((prev) => ({ ...prev, assistantLearningStyle: valid }));
  }

  setAssistantAutonomyLevel(level: AssistantAutonomyLevelSetting): void {
    const valid = VALID_AUTONOMY_LEVELS.has(level) ? level : 'balanced';
    this.store.setState((prev) => ({ ...prev, assistantAutonomyLevel: valid }));
  }

  setAssistantVoice(assistantVoice: AssistantVoiceId): void {
    const valid = VALID_VOICES.has(assistantVoice) ? assistantVoice : 'gb-female';
    this.store.setState((prev) => ({ ...prev, assistantVoice: valid }));
  }

  setAssistantAutoSpeak(assistantAutoSpeak: boolean): void {
    this.store.setState((prev) => ({ ...prev, assistantAutoSpeak: Boolean(assistantAutoSpeak) }));
  }

  setAssistantSpeechRate(rate: number): void {
    const clamped = Math.round(Math.min(1.25, Math.max(0.9, Number(rate) || 1)) * 100) / 100;
    this.store.setState((prev) => ({ ...prev, assistantSpeechRate: clamped }));
  }

  setAssistantAnim(assistantAnim: boolean): void {
    this.store.setState((prev) => ({ ...prev, assistantAnim: Boolean(assistantAnim) }));
  }

  setAssistantLearns(assistantLearns: boolean): void {
    this.store.setState((prev) => ({ ...prev, assistantLearns: Boolean(assistantLearns) }));
  }

  setAssistantPopup(assistantPopup: boolean): void {
    this.store.setState((prev) => ({ ...prev, assistantPopup: Boolean(assistantPopup) }));
  }

  setAssistantOpenTo(assistantOpenTo: AssistantOpenTo): void {
    const valid = VALID_OPEN_TO.has(assistantOpenTo) ? assistantOpenTo : 'new';
    this.store.setState((prev) => ({ ...prev, assistantOpenTo: valid }));
  }

  setProfileIdentity(patch: {
    displayName?: string;
    username?: string;
    profileAvatar?: string;
  }): void {
    this.store.setState((prev) => ({
      ...prev,
      ...(typeof patch.displayName === 'string'
        ? { displayName: patch.displayName.trim().slice(0, 60) }
        : {}),
      ...(typeof patch.username === 'string'
        ? { username: patch.username.trim().replace(/^@+/, '').slice(0, 30) }
        : {}),
      ...(typeof patch.profileAvatar === 'string' && patch.profileAvatar.trim()
        ? { profileAvatar: patch.profileAvatar.trim() }
        : {}),
    }));
  }

  exportSettingsJson(): string {
    return JSON.stringify(this.store.getState(), null, 2);
  }

  importSettingsJson(raw: string): { ok: boolean; error?: string } {
    try {
      const parsed = JSON.parse(raw);
      const clean = sanitizeSettings(parsed);
      if (!clean) return { ok: false, error: 'Invalid settings file.' };
      this.store.setState(clean);
      this.applyTheme();
      this.applyTypography();
      this.applyMotion();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to parse JSON.' };
    }
  }

  setMobileNavStyle(mobileNavStyle: MobileNavStyle): void {
    const valid = VALID_MOBILE_NAV.has(mobileNavStyle) ? mobileNavStyle : 'dock';
    this.store.setState((prev) => ({ ...prev, mobileNavStyle: valid }));
  }

  setPinnedApps(pinnedApps: string[]): void {
    const clean = ensurePermanentDockApp(
      pinnedApps.filter((x) => typeof x === 'string' && x.trim().length > 0),
    );
    this.store.setState((prev) => ({ ...prev, pinnedApps: clean }));
  }

  completeSetupWithDefaults(): void {
    const randomized = pickRandomWallpaper();
    this.store.setState((prev) => ({
      ...structuredClone(DEFAULT_SETTINGS),
      wallpaper: prev.wallpaper || randomized,
      setupCompleted: true,
    }));
    this.applyTheme();
    this.applyTypography();
    this.applyMotion();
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

  setPredictivePreloading(enabled: boolean): void {
    this.store.setState((s) => ({ ...s, predictivePreloading: Boolean(enabled) }));
  }

  setOnboardingProfiles(profileIds: string[]): void {
    const clean = [...new Set(profileIds.map((p) => p.trim()).filter(Boolean))].slice(0, 16);
    this.store.setState((s) => ({ ...s, onboardingProfiles: clean }));
  }

  private applyTypography(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.typography = this.store.getState().typography;
    }
  }

  private applyFontScale(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.fontScale = String(this.store.getState().fontScale);
    }
  }

  private applyDensity(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.density = this.store.getState().standardDensity;
    }
  }

  private applyAccent(): void {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const root = document.documentElement;
    const accent = this.store.getState().accentColor;
    const resolved = this.resolvedThemeStore.getState();
    if (!accent || accent === 'default') {
      root.style.removeProperty('--tb-accent');
      root.style.removeProperty('--tb-accent-hover');
      root.style.removeProperty('--tb-border-focus');
      return;
    }
    const preset = ACCENT_PRESETS.find((p) => p.id === accent);
    const hex = preset ? (resolved === 'dark' ? preset.dark : preset.light) : accent;
    root.style.setProperty('--tb-accent', hex);
    root.style.setProperty('--tb-border-focus', hex);
    root.style.setProperty(
      '--tb-accent-hover',
      resolved === 'dark'
        ? `color-mix(in srgb, ${hex} 88%, #ffffff)`
        : `color-mix(in srgb, ${hex} 86%, #000000)`,
    );
  }

  private applyMotion(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      const state = this.store.getState();
      const reduced = state.reduceMotion || state.motionLevel !== 'full';
      document.documentElement.dataset.reduceMotion = reduced ? 'true' : 'false';
      document.documentElement.dataset.motionLevel = state.motionLevel;
    }
  }

  private applyTheme(): void {
    const resolved = resolveThemeValue(this.store.getState().theme);
    this.resolvedThemeStore.setState(resolved);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.theme = resolved;
    }
    this.applyAccent();
    this.bus.emit('theme:changed', { resolved });
  }
}
