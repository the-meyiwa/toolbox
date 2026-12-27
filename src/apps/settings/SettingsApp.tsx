import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { AuthState } from '@kernel/auth/auth-service';
import type { Capability, EntitlementSnapshot } from '@kernel/entitlements/entitlement-service';
import type { LinuxCapabilities } from '@kernel/execution/execution-service';
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  type AssistantOpenTo,
  type AssistantPersona,
  type AssistantVoiceId,
  type DockPosition,
  type DockSize,
  type EditorFontSize,
  type EnvironmentMode,
  type FontScale,
  type MotionLevel,
  type NotificationSoundName,
  type StandardDensity,
  type StandardStartPage,
  type StandardSurfaceStyle,
  type ThemePreference,
  type TypographyPreset,
  type UnitSystem,
} from '@kernel/settings/settings-service';
import { WALLPAPER_PRESETS } from '@kernel/settings/wallpapers';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { StorageHealthStatus } from '@kernel/storage/storage-manager';
import type { VfsUsage } from '@kernel/vfs/types';
import type { WorkspaceState } from '@kernel/workspace-manager/workspace-manager';
import type { AppPermission, InstalledAppRecord } from '@runtime/manifest';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';
import type { ToolboxSDK } from '@sdk/types';
import { isJournalOwner } from '@kernel/madselkie/journal-service';
import { downloadTextFile, formatBytes } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';
import { MadselkieJournalPanel } from './MadselkieJournalPanel';
import {
  claimUsername,
  getRegisteredPasskeys,
  isPasskeySupported,
  MADSELKIE_EMAILS,
  persistUserProfile,
  registerPasskey,
  removeRegisteredPasskey,
  type RegisteredPasskey,
} from '../../../legacy-toolbox/js/lib/supabase.js';
import {
  clearAssistantMemory,
  getAssistantMemory,
} from '../../../legacy-toolbox/js/lib/ai-provider.js';
import { forgetAssistantFact } from '@runtime/legacy-bridge/assistant-bridge';
import { getSupporterState } from '../../../legacy-toolbox/js/lib/supporter.js';
import { clearToolState } from '../../../legacy-toolbox/js/lib/tool-state.js';
import { createMailSetupUI } from '../../../legacy-toolbox/js/views/mail-setup.js';
import { createMusicSetupUI } from '../../../legacy-toolbox/js/views/music-setup.js';
import { renderToolPreferences } from '../../../legacy-toolbox/js/lib/tool-settings-ui.js';
import { renderContributionSettings } from '../../../legacy-toolbox/js/lib/flutterwave-contribution.js';
import { formatUpdateDate, UPDATES } from '../../../legacy-toolbox/js/lib/updates.js';
import { openInstallGuide } from '../../../legacy-toolbox/js/lib/install-app.js';
import {
  chime,
  NotificationEngine,
  registration as getSwRegistration,
} from '../../../legacy-toolbox/js/lib/notifications.js';
import {
  CUSTOM_MAX_BYTES,
  customSoundName,
  setCustomSound,
} from '../../../legacy-toolbox/js/lib/notification-sounds.js';
import {
  disableWebPush,
  enableWebPush,
  webPushEnabled,
} from '../../../legacy-toolbox/js/lib/web-push.js';
import '../../../legacy-toolbox/css/install-app.css';
import '../../../legacy-toolbox/css/upgrade-plans.css';
import './settings-legacy-bridge.css';

type SectionId =
  | 'appearance'
  | 'general'
  | 'notifications'
  | 'tools'
  | 'assistant'
  | 'mail'
  | 'music'
  | 'passkeys'
  | 'updates'
  | 'upgrade'
  | 'about'
  | 'typography'
  | 'windows'
  | 'workspaces'
  | 'linux'
  | 'permissions'
  | 'storage'
  | 'account'
  | 'madselkie-journal';

function LegacySettingsHost({
  mount,
  depsKey,
}: {
  mount: (el: HTMLDivElement) => void | (() => void);
  depsKey: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    el.innerHTML = '';
    const cleanup = mount(el);
    return () => {
      try {
        if (typeof cleanup === 'function') cleanup();
      } catch {
        /* ignore */
      }
      el.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey]);
  return (
    <div
      ref={hostRef}
      className="tb-legacy-settings-host"
    />
  );
}

const ASSISTANT_PERSONAS: Array<{ id: AssistantPersona; name: string; tagline: string }> = [
  { id: 'balanced', name: 'Balanced', tagline: 'Clear, calm, adapts to the task' },
  { id: 'executor', name: 'Executor', tagline: 'Direct action, minimal preamble' },
  { id: 'debugger', name: 'Debugger', tagline: 'Step-by-step root-cause analysis' },
  { id: 'deescalator', name: 'De-escalator', tagline: 'Measured, supportive, steady tone' },
  { id: 'advocate', name: 'Advocate', tagline: 'Challenges assumptions constructively' },
  { id: 'guardrail', name: 'Guardrail', tagline: 'Safety-first, explicit checks & caveats' },
];

const VOICE_OPTIONS: Array<{ id: AssistantVoiceId; label: string; lang: string; sample: string }> = [
  { id: 'gb-female', label: 'British · Female (Default)', lang: 'en-GB', sample: 'Hello, I am your Toolbox Assistant.' },
  { id: 'gb-male', label: 'British · Male', lang: 'en-GB', sample: 'Ready whenever you are.' },
  { id: 'us-female', label: 'American · Female', lang: 'en-US', sample: 'Hello, I am your Toolbox Assistant.' },
  { id: 'us-male', label: 'American · Male', lang: 'en-US', sample: 'Ready whenever you are.' },
];

const NOTIFICATION_SOUNDS: Array<{ id: NotificationSoundName; label: string; freqs: number[] }> = [
  { id: 'chime', label: 'Chime', freqs: [523.25, 659.25, 783.99] },
  { id: 'pulse', label: 'Pulse', freqs: [440, 554.37] },
  { id: 'soft', label: 'Soft', freqs: [392, 493.88] },
  { id: 'bell', label: 'Bell', freqs: [880, 1174.66] },
];

const PROFILE_AVATAR_PRESETS: Array<{ id: string; label: string; swatch: string }> = [
  { id: 'default', label: 'Minimal Silhouette', swatch: 'linear-gradient(135deg, #27272a, #52525b)' },
  { id: 'slate', label: 'Slate Mono', swatch: 'linear-gradient(135deg, #334155, #64748b)' },
  { id: 'cobalt', label: 'Cobalt', swatch: 'linear-gradient(135deg, #1d4ed8, #38bdf8)' },
  { id: 'emerald', label: 'Emerald', swatch: 'linear-gradient(135deg, #047857, #34d399)' },
  { id: 'amber', label: 'Amber', swatch: 'linear-gradient(135deg, #b45309, #fbbf24)' },
  { id: 'rose', label: 'Rose', swatch: 'linear-gradient(135deg, #be123c, #fb7185)' },
];

function playNotificationTone(sound: NotificationSoundName): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const spec = NOTIFICATION_SOUNDS.find((s) => s.id === sound) ?? NOTIFICATION_SOUNDS[0]!;
    spec.freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = sound === 'bell' ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.08;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  } catch {
    /* ignore audio errors in headless/restricted environments */
  }
}

const DEFAULT_WS: WorkspaceState = {
  workspaces: [],
  activeWorkspaceId: '',
};

const DEFAULT_AUTH: AuthState = {
  status: 'guest',
  configured: false,
  user: null,
  error: null,
};

const DEFAULT_ENTITLEMENTS: EntitlementSnapshot = {
  user: { accountId: null, authenticated: false, cloudSyncEnabled: false, cloudQuotaBytes: 0 },
  developer: {
    registered: false,
    developerId: null,
    publisherName: null,
    verified: false,
    subscriptionStatus: 'none',
    currentPeriodEnd: null,
  },
  syncedAt: null,
  source: 'local-default',
};

export default function SettingsApp({ sdk }: { sdk: ToolboxSDK }) {
  const VALID_SECTIONS: SectionId[] = [
    'appearance',
    'general',
    'notifications',
    'tools',
    'assistant',
    'mail',
    'music',
    'passkeys',
    'updates',
    'upgrade',
    'about',
    'typography',
    'windows',
    'workspaces',
    'linux',
    'permissions',
    'storage',
    'account',
    'madselkie-journal',
  ];

  const rawLaunchSection = sdk.app.launchArgs?.section;
  const normalizedLaunchSection = rawLaunchSection === 'keyboard' ? 'windows' : rawLaunchSection;
  const initialSection =
    typeof normalizedLaunchSection === 'string' &&
    VALID_SECTIONS.includes(normalizedLaunchSection as SectionId)
      ? (normalizedLaunchSection as SectionId)
      : 'appearance';

  const [section, setSection] = useState<SectionId>(initialSection);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const [focusToolId, setFocusToolId] = useState<string | null>(() =>
    typeof sdk.app.launchArgs?.toolId === 'string' ? sdk.app.launchArgs.toolId : null,
  );

  // Sync section & focused tool when Settings is re-launched with new launchArgs (e.g., Footer "About", Tool Preferences)
  useEffect(() => {
    const onRelaunch = (ev: Event) => {
      const detail = (ev as CustomEvent<{ appId?: string; launchArgs?: Record<string, unknown> }>).detail;
      if (detail?.appId !== 'com.toolbox.settings') return;
      const rawNext = detail.launchArgs?.section;
      const next = rawNext === 'keyboard' ? 'windows' : rawNext;
      if (typeof next === 'string' && VALID_SECTIONS.includes(next as SectionId)) {
        setSection(next as SectionId);
      }
      if (typeof detail.launchArgs?.toolId === 'string') {
        setFocusToolId(detail.launchArgs.toolId);
      }
    };
    window.addEventListener('toolbox:app-relaunch', onRelaunch);
    return () => window.removeEventListener('toolbox:app-relaunch', onRelaunch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [settingsSearch, setSettingsSearch] = useState('');
  const [searchHighlight, setSearchHighlight] = useState(0);
  const [shortcutFilter, setShortcutFilter] = useState('');
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        const target = e.target as HTMLElement | null;
        if (target?.closest('.tb-app')) {
          e.preventDefault();
          const input = searchWrapRef.current?.querySelector('input');
          input?.focus();
          input?.select();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [generalMsg, setGeneralMsg] = useState<string | null>(null);
  const [notifTestMsg, setNotifTestMsg] = useState<string | null>(null);
  const [customNotifSound, setCustomNotifSound] = useState<string>(() => {
    try {
      return customSoundName() || '';
    } catch {
      return '';
    }
  });
  const [webPushOn, setWebPushOn] = useState(false);
  const [webPushBusy, setWebPushBusy] = useState(false);
  const customSoundInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (section !== 'notifications') return;
    let alive = true;
    void webPushEnabled(getSwRegistration)
      .then((on) => {
        if (alive) setWebPushOn(Boolean(on));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [section]);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileUserDraft, setProfileUserDraft] = useState('');
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const settingsImportRef = useRef<HTMLInputElement>(null);

  const settings = useOptionalStore(sdk.system?.settings?.store, DEFAULT_SETTINGS);
  const resolvedTheme = useOptionalStore(sdk.system?.settings?.resolvedThemeStore, 'light' as 'light' | 'dark');
  const customWallpaperUrl = useOptionalStore(sdk.system?.settings?.customWallpaperStore, null as string | null);
  const workspaces = useOptionalStore(sdk.system?.workspaces?.store, DEFAULT_WS);
  const registry = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );
  const _permStore = useOptionalStore(sdk.system?.permissions?.store, {});
  void _permStore;
  const auth = useOptionalStore(sdk.system?.auth?.store, DEFAULT_AUTH);
  const entitlements = useOptionalStore(sdk.system?.entitlements?.store, DEFAULT_ENTITLEMENTS);
  const canManageJournal = auth.status === 'authenticated' && isJournalOwner(auth.user?.email);

  useEffect(() => {
    if (section === 'madselkie-journal' && !canManageJournal) {
      setSection('account');
    }
  }, [section, canManageJournal]);

  const [newWsName, setNewWsName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [vfsUsage, setVfsUsage] = useState<VfsUsage | null>(null);
  const [appUsages, setAppUsages] = useState<AppStorageUsage[]>([]);
  const [storageHealth, setStorageHealth] = useState<StorageHealthStatus | null>(null);
  const [snapshotMsg, setSnapshotMsg] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [linuxStatusError, setLinuxStatusError] = useState<string | null>(null);
  const [wallpaperMsg, setWallpaperMsg] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authInfoMsg, setAuthInfoMsg] = useState<string | null>(null);
  const [assistantMemories, setAssistantMemories] = useState<
    Array<{ id?: string; text: string; at?: number }>
  >(() => {
    try {
      return getAssistantMemory();
    } catch {
      return [];
    }
  });
  const [supporterInfo, setSupporterInfo] = useState<{ supporter: boolean; tier?: string }>(() => {
    try {
      return getSupporterState();
    } catch {
      return { supporter: false };
    }
  });
  const [passkeys, setPasskeys] = useState<RegisteredPasskey[]>(() => {
    try {
      return getRegisteredPasskeys();
    } catch {
      return [];
    }
  });
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const isVerifiedOwner = Boolean(
    auth.user?.email && MADSELKIE_EMAILS.includes(auth.user.email.toLowerCase().trim()),
  );

  useEffect(() => {
    const syncMem = () => {
      try {
        setAssistantMemories(getAssistantMemory());
      } catch {
        setAssistantMemories([]);
      }
    };
    const syncSupporter = () => {
      try {
        setSupporterInfo(getSupporterState());
      } catch {
        setSupporterInfo({ supporter: false });
      }
    };
    window.addEventListener('toolbox:assistant-memory', syncMem);
    window.addEventListener('toolbox:supporterchange', syncSupporter);
    window.addEventListener('toolbox:authchange', syncSupporter);
    return () => {
      window.removeEventListener('toolbox:assistant-memory', syncMem);
      window.removeEventListener('toolbox:supporterchange', syncSupporter);
      window.removeEventListener('toolbox:authchange', syncSupporter);
    };
  }, []);

  const refreshLinuxCaps = useCallback(async () => {
    const linux = sdk.system?.execution?.linux;
    if (!linux) return;
    try {
      setLinuxCaps(await linux.getCapabilities());
      setLinuxStatusError(null);
    } catch (err) {
      setLinuxStatusError(err instanceof Error ? err.message : 'Linux backend unreachable.');
    }
  }, [sdk.system]);

  const refreshStorage = useCallback(async () => {
    if (sdk.system?.vfsRoot) {
      try {
        setVfsUsage(await sdk.system.vfsRoot.getUsage());
      } catch {
        /* ignore */
      }
    }
    if (sdk.system?.isolatedStorage) {
      try {
        setAppUsages(await sdk.system.isolatedStorage.listAllUsage());
      } catch {
        /* ignore */
      }
    }
    if (sdk.system?.storageHealth) {
      try {
        setStorageHealth(await sdk.system.storageHealth.getStatus());
      } catch {
        /* ignore */
      }
    }
  }, [sdk.system]);

  useEffect(() => {
    void refreshStorage();
    const unsubVfs = sdk.system?.onVfsChange?.(() => void refreshStorage());
    const unsubReg = sdk.system?.registry?.store.subscribe(() => void refreshStorage());
    sdk.lifecycle.ready();
    return () => {
      unsubVfs?.();
      unsubReg?.();
    };
  }, [refreshStorage, sdk]);

  useEffect(() => {
    void refreshLinuxCaps();
  }, [auth.status, auth.user?.accessToken, refreshLinuxCaps]);

  const thirdPartyApps = Object.values(registry).filter((r) => r.manifest.class !== 'system');
  const capabilityMatrix: Array<{ cap: Capability; label: string }> = [
    { cap: 'app.install.community', label: 'Install Store Applications' },
    { cap: 'app.run', label: 'Run Applications' },
    { cap: 'dev.studio.local', label: 'Local Development in Developer Studio' },
    { cap: 'dev.publish', label: 'Upload & Publish to Store' },
    { cap: 'dev.analytics', label: 'Developer Analytics' },
    { cap: 'dev.monetize', label: 'Paid Application Distribution' },
  ];

  useEffect(() => {
    setProfileNameDraft(settings.displayName || auth.user?.displayName || '');
    setProfileUserDraft(settings.username || '');
  }, [settings.displayName, settings.username, auth.user?.displayName]);

  const navItems: Array<{
    id: SectionId;
    label: string;
    icon: Parameters<typeof Icon>[0]['name'];
    group: 'Account' | 'Personalise' | 'Apps' | 'Toolbox' | 'Desktop & System';
    keywords: string;
  }> = [
    {
      id: 'account',
      label: 'Account & Developer',
      icon: 'user',
      group: 'Account',
      keywords: 'profile display name username avatar sign in sign out developer capabilities verified owner',
    },
    {
      id: 'passkeys',
      label: 'Passkeys',
      icon: 'shield',
      group: 'Account',
      keywords: 'passkey biometric fingerprint face id pin webauthn security sign in',
    },
    {
      id: 'appearance',
      label: 'Appearance',
      icon: 'sun',
      group: 'Personalise',
      keywords: 'theme light dark wallpaper background environment standard desktop mode setup frosted flat density widgets',
    },
    {
      id: 'general',
      label: 'General',
      icon: 'settings',
      group: 'Personalise',
      keywords: 'units metric imperial auto save wrap code font size keep work suggestions haptics swipe gestures export import backup',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: 'bell',
      group: 'Personalise',
      keywords: 'alerts notifications sound chime pulse bell test',
    },
    {
      id: 'tools',
      label: 'Tools',
      icon: 'apps',
      group: 'Apps',
      keywords: 'per tool settings chess device comparisons notes quran preferences',
    },
    {
      id: 'assistant',
      label: 'Assistant',
      icon: 'assistant',
      group: 'Apps',
      keywords: 'ai personality persona balanced executor debugger voice speech auto speak learn memory popup conversations',
    },
    {
      id: 'mail',
      label: 'Mail',
      icon: 'send',
      group: 'Apps',
      keywords: 'email gmail microsoft outlook imap sync mail accounts',
    },
    {
      id: 'music',
      label: 'Music',
      icon: 'volume',
      group: 'Apps',
      keywords: 'youtube music spotify streaming audio library connect',
    },
    {
      id: 'updates',
      label: 'Update History',
      icon: 'refresh',
      group: 'Toolbox',
      keywords: 'changelog release notes whats new updates version history',
    },
    {
      id: 'upgrade',
      label: 'Upgrade your toolbox',
      icon: 'assistant',
      group: 'Toolbox',
      keywords: 'plans billing pro supporter upgrade subscription pricing',
    },
    {
      id: 'about',
      label: 'About Toolbox',
      icon: 'info',
      group: 'Toolbox',
      keywords: 'about madselkie install app pwa dock home screen version',
    },
    {
      id: 'typography',
      label: 'Typography',
      icon: 'text',
      group: 'Desktop & System',
      keywords: 'font geist manrope system',
    },
    {
      id: 'windows',
      label: 'Windows & Keyboard',
      icon: 'maximize',
      group: 'Desktop & System',
      keywords: 'dock position size auto hide tiling clock shortcuts',
    },
    {
      id: 'workspaces',
      label: 'Workspaces',
      icon: 'layers',
      group: 'Desktop & System',
      keywords: 'virtual spaces rename switch',
    },
    {
      id: 'linux',
      label: 'Linux Environment',
      icon: 'terminal',
      group: 'Desktop & System',
      keywords: 'linux container runtime backend',
    },
    {
      id: 'permissions',
      label: 'Permissions',
      icon: 'shield',
      group: 'Desktop & System',
      keywords: 'grants sandbox capabilities',
    },
    {
      id: 'storage',
      label: 'Storage',
      icon: 'hardDrive',
      group: 'Desktop & System',
      keywords: 'vfs snapshot backup partitions clear',
    },
  ];

  const settingIndex: Array<{
    id: string;
    label: string;
    desc: string;
    section: SectionId;
    category: string;
    keywords: string;
  }> = [
    { id: 's-theme', label: 'Theme Appearance', desc: 'Light, Dark, or System appearance', section: 'appearance', category: 'Appearance', keywords: 'theme light dark system' },
    { id: 's-accent', label: 'Accent Colour', desc: 'Choose a preset or custom accent colour', section: 'appearance', category: 'Appearance', keywords: 'accent color colour blue emerald violet custom' },
    { id: 's-density', label: 'Interface Density', desc: 'Compact, Comfortable, or Spacious spacing', section: 'appearance', category: 'Appearance', keywords: 'density compact comfortable spacious spacing' },
    { id: 's-motion', label: 'Motion Preference', desc: 'Full, Reduced, or Minimal interface transitions', section: 'appearance', category: 'Appearance', keywords: 'motion animation reduce minimal accessibility' },
    { id: 's-wallpaper', label: 'Desktop Background & Dimming', desc: 'Gradients, solids, custom image, fit & dim', section: 'appearance', category: 'Appearance', keywords: 'wallpaper background image fit fill dim' },
    { id: 's-dock', label: 'Dock Visibility, Position & Magnification', desc: 'Show/hide dock, position, size, auto-hide & hover scale', section: 'appearance', category: 'Appearance', keywords: 'dock position bottom left right hide magnify size' },
    { id: 's-menubar', label: 'Menu Bar Clock & Date', desc: '24-hour clock and date visibility in the top bar', section: 'appearance', category: 'Appearance', keywords: 'clock date menu bar topbar 24h time' },
    { id: 's-desktop-icons', label: 'Desktop Icons', desc: 'Show or hide shortcuts and files on the desktop', section: 'appearance', category: 'Appearance', keywords: 'desktop icons shortcuts visibility' },
    { id: 's-env', label: 'Toolbox Environment', desc: 'Switch between Standard and Desktop Mode', section: 'appearance', category: 'Appearance', keywords: 'environment standard desktop mode setup' },
    { id: 's-font', label: 'Typeface Preset', desc: 'Geist Sans, Manrope, or System UI', section: 'typography', category: 'Typography', keywords: 'font typeface geist manrope system sans' },
    { id: 's-scale', label: 'Text Scaling', desc: 'Scale UI typography (90%, 100%, 110%)', section: 'typography', category: 'Typography', keywords: 'text size scale zoom readability' },
    { id: 's-tiling', label: 'Window Organization & Tiling', desc: 'Overlapping windows or optional manual tiling', section: 'windows', category: 'Windows & Keyboard', keywords: 'windows tiling cascade snap' },
    { id: 's-shortcuts', label: 'Keyboard Shortcuts Reference', desc: 'Global desktop, window, and Files shortcuts', section: 'windows', category: 'Windows & Keyboard', keywords: 'keyboard shortcuts hotkeys keybindings' },
    { id: 's-workspaces', label: 'Virtual Workspaces', desc: 'Create, rename, and switch workspaces', section: 'workspaces', category: 'Workspaces', keywords: 'workspace virtual desktop spaces' },
    { id: 's-notif', label: 'Notifications & Sounds', desc: 'In-app alerts, sound presets, custom sound, and web push', section: 'notifications', category: 'Notifications', keywords: 'notifications alerts sound chime push dnd' },
    { id: 's-general', label: 'Units, Editor & Backup', desc: 'Metric/Imperial, auto-save, code font size, export/import', section: 'general', category: 'General', keywords: 'general units editor backup export import reset' },
    { id: 's-tools', label: 'Per-Tool Preferences', desc: 'Configure individual Toolbox utilities', section: 'tools', category: 'Apps', keywords: 'tools preferences apps' },
    { id: 's-assistant', label: 'Assistant Persona & Voice', desc: 'Response style, voice, speech rate, and memory', section: 'assistant', category: 'Apps', keywords: 'assistant ai voice memory persona' },
    { id: 's-mail', label: 'Mail Accounts', desc: 'Connect and manage email providers', section: 'mail', category: 'Apps', keywords: 'mail email gmail outlook imap' },
    { id: 's-music', label: 'Music Services', desc: 'Connect audio streaming accounts', section: 'music', category: 'Apps', keywords: 'music spotify youtube audio' },
    { id: 's-account', label: 'Account & Developer Profile', desc: 'Display name, username, sign-in, and developer tier', section: 'account', category: 'Account', keywords: 'account profile sign in developer' },
    { id: 's-passkeys', label: 'Passkeys & Security', desc: 'Manage biometric passkey sign-in methods', section: 'passkeys', category: 'Account', keywords: 'passkeys security biometric webauthn' },
    { id: 's-permissions', label: 'Application Permissions', desc: 'Review and revoke sandboxed app capabilities', section: 'permissions', category: 'Desktop & System', keywords: 'permissions sandbox privacy grants' },
    { id: 's-storage', label: 'Storage & Snapshots', desc: 'Inspect VFS usage, partitions, and clear caches', section: 'storage', category: 'Desktop & System', keywords: 'storage vfs cache snapshot backup trash' },
    { id: 's-linux', label: 'Linux Environment', desc: 'Configure terminal runtime backend', section: 'linux', category: 'Desktop & System', keywords: 'linux terminal container runtime' },
    { id: 's-updates', label: 'Update History', desc: 'View release notes and version history', section: 'updates', category: 'Toolbox', keywords: 'updates changelog release notes' },
    { id: 's-about', label: 'About Toolbox', desc: 'Version, story, and app installation', section: 'about', category: 'Toolbox', keywords: 'about version madselkie install' },
  ];

  const searchLower = settingsSearch.trim().toLowerCase();
  const matchedSettings = searchLower
    ? settingIndex.filter(
        (entry) =>
          entry.label.toLowerCase().includes(searchLower) ||
          entry.desc.toLowerCase().includes(searchLower) ||
          entry.category.toLowerCase().includes(searchLower) ||
          entry.keywords.includes(searchLower),
      )
    : [];
  const visibleNavItems = searchLower
    ? navItems.filter(
        (item) =>
          item.label.toLowerCase().includes(searchLower) ||
          item.keywords.includes(searchLower),
      )
    : navItems;

  return (
    <div className="tb-app">
      <div className="tb-app-split">
        <aside className="tb-app-sidebar" aria-label="Settings categories">
          <button
            type="button"
            className={`tb-app-list-item ${section === 'account' ? 'is-selected' : ''}`.trim()}
            onClick={() => setSection('account')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 10px',
              marginBottom: 8,
              borderRadius: 'var(--tb-radius-md)',
              border: '1px solid var(--tb-border)',
              background: 'var(--tb-surface-alt)',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--tb-surface-elevated)',
                border: '1px solid var(--tb-border-strong)',
                fontWeight: 600,
                fontSize: 12,
                flexShrink: 0,
              }}
            >
              {(auth.user?.displayName || settings.displayName || 'T').slice(0, 2).toUpperCase()}
            </span>
            <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
              <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {auth.user?.displayName || settings.displayName || 'Sign in'}
              </strong>
              <span style={{ fontSize: 11, color: 'var(--tb-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {auth.user?.username
                  ? `@${auth.user.username}`
                  : auth.user?.email || 'Sync profile & cloud files'}
              </span>
            </span>
          </button>
          <div ref={searchWrapRef} style={{ padding: '0 0 8px', position: 'relative' }}>
            <Input
              type="search"
              placeholder="Search settings…"
              aria-label="Search settings"
              value={settingsSearch}
              onChange={(e) => {
                setSettingsSearch(e.target.value);
                setSearchHighlight(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSettingsSearch('');
                  setSearchHighlight(0);
                } else if (e.key === 'ArrowDown' && matchedSettings.length > 0) {
                  e.preventDefault();
                  setSearchHighlight((i) => (i + 1) % matchedSettings.length);
                } else if (e.key === 'ArrowUp' && matchedSettings.length > 0) {
                  e.preventDefault();
                  setSearchHighlight((i) => (i - 1 + matchedSettings.length) % matchedSettings.length);
                } else if (e.key === 'Enter' && matchedSettings.length > 0) {
                  e.preventDefault();
                  const chosen = matchedSettings[Math.min(searchHighlight, matchedSettings.length - 1)];
                  if (chosen) {
                    setSection(chosen.section);
                    setSettingsSearch('');
                  }
                }
              }}
            />
            {searchLower ? (
              <div className="tb-settings-search-results" role="listbox" aria-label="Matching settings">
                {matchedSettings.length === 0 ? (
                  <div className="tb-settings-search-empty">No settings match “{settingsSearch}”.</div>
                ) : (
                  matchedSettings.slice(0, 8).map((entry, idx) => (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={idx === searchHighlight}
                      className={`tb-settings-search-hit ${idx === searchHighlight ? 'is-active' : ''}`.trim()}
                      onClick={() => {
                        setSection(entry.section);
                        setSettingsSearch('');
                      }}
                    >
                      <span className="tb-settings-search-hit-row">
                        <strong>{entry.label}</strong>
                        <span className="tb-settings-search-cat">{entry.category}</span>
                      </span>
                      <span className="tb-settings-search-desc">{entry.desc}</span>
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>
          {(['Account', 'Personalise', 'Apps', 'Toolbox', 'Desktop & System'] as const).map((group) => {
            const items = visibleNavItems.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} style={{ marginBottom: 8 }}>
                <div className="tb-app-section-label">{group}</div>
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`tb-app-list-item ${section === item.id ? 'is-selected' : ''}`.trim()}
                    onClick={() => setSection(item.id)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Icon name={item.icon} size={14} />
                      <span>{item.label}</span>
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
          {canManageJournal ? (
            <>
              <div className="tb-app-section-label" style={{ marginTop: 6 }}>
                Publishing
              </div>
              <button
                type="button"
                className={`tb-app-list-item ${section === 'madselkie-journal' ? 'is-selected' : ''}`.trim()}
                onClick={() => setSection('madselkie-journal')}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name="text" size={14} />
                  <span>Madselkie Journal</span>
                </span>
              </button>
            </>
          ) : null}
        </aside>

        <div className="tb-app-main">
          {section === 'general' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Units</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Used by calculators, converters, and engineering tools.
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(
                    [
                      { id: 'metric' as UnitSystem, label: 'Metric' },
                      { id: 'imperial' as UnitSystem, label: 'Imperial' },
                    ] as const
                  ).map((u) => (
                    <Button
                      key={u.id}
                      variant={settings.unitSystem === u.id ? 'primary' : 'default'}
                      onClick={() => sdk.system?.settings?.setUnitSystem(u.id)}
                    >
                      {u.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Editing</strong>
                <label className="tb-switch-row">
                  <span>Auto-save file edits and scratchpad changes as you type</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.autoSave}
                    onChange={(e) => sdk.system?.settings?.setAutoSave(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Wrap long lines in Code Editor &amp; Playground</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.editorWrap}
                    onChange={(e) => sdk.system?.settings?.setEditorWrap(e.target.checked)}
                  />
                </label>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Code &amp; terminal font size</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {([12, 13, 14, 16] as EditorFontSize[]).map((sz) => (
                      <Button
                        key={sz}
                        size="sm"
                        variant={settings.editorFontSize === sz ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setEditorFontSize(sz)}
                      >
                        {sz}px
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Tools &amp; Suggestions</strong>
                <label className="tb-switch-row">
                  <span>Keep work in tools (drafts, options, and position when you return)</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.keepToolWork}
                    onChange={(e) => sdk.system?.settings?.setKeepToolWork(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Learn from my usage to suggest useful tools</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.usageLearning}
                    onChange={(e) => sdk.system?.settings?.setUsageLearning(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Learn short text placeholders for empty fields</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.learnTextSuggestions}
                    onChange={(e) => sdk.system?.settings?.setLearnTextSuggestions(e.target.checked)}
                  />
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    onClick={() => {
                      try {
                        for (const key of Object.keys(localStorage)) {
                          if (key.startsWith('toolbox_tool_state_')) localStorage.removeItem(key);
                        }
                      } catch {
                        /* ignore */
                      }
                      setGeneralMsg('Cleared kept tool work. Tools will start fresh next time.');
                    }}
                  >
                    Clear Kept Work
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      try {
                        localStorage.removeItem('toolbox_usage_learning');
                      } catch {
                        /* ignore */
                      }
                      setGeneralMsg('Cleared local suggestion history.');
                    }}
                  >
                    Clear Suggestion History
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Feedback &amp; Gestures</strong>
                <label className="tb-switch-row">
                  <span>Haptics &amp; subtle tactile feedback on touch devices</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.hapticAudio}
                    onChange={(e) => sdk.system?.settings?.setHapticAudio(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Mobile swipe gestures between Home, Tools, and Files</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.swipeGestures}
                    onChange={(e) => sdk.system?.settings?.setSwipeGestures(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Settings Backup</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Export your preferences as JSON or restore them on another browser or device.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    onClick={() => {
                      const json = sdk.system?.settings?.exportSettingsJson();
                      if (!json) return;
                      downloadTextFile(
                        `toolbox-settings-${new Date().toISOString().slice(0, 10)}.json`,
                        json,
                      );
                      setGeneralMsg('Exported settings JSON.');
                    }}
                  >
                    <Icon name="download" size={12} />
                    <span>Export Settings</span>
                  </Button>
                  <Button size="sm" onClick={() => settingsImportRef.current?.click()}>
                    <Icon name="upload" size={12} />
                    <span>Import Settings</span>
                  </Button>
                  <input
                    ref={settingsImportRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const res = sdk.system?.settings?.importSettingsJson(await file.text());
                      if (res?.ok) setGeneralMsg('Imported settings successfully.');
                      else setGeneralMsg(res?.error || 'Could not import settings file.');
                    }}
                  />
                </div>
                {generalMsg ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>{generalMsg}</div>
                ) : null}
              </div>
            </div>
          ) : null}

          {section === 'notifications' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Alerts &amp; Sounds</strong>
                <label className="tb-switch-row">
                  <span>In-app notifications (badges and alerts for updates &amp; reminders)</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.notificationsEnabled}
                    onChange={(e) => sdk.system?.settings?.setNotificationsEnabled(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Play sound when an alert arrives</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.notificationSound}
                    onChange={(e) => sdk.system?.settings?.setNotificationSound(e.target.checked)}
                  />
                </label>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Notification sound</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {NOTIFICATION_SOUNDS.map((sound) => (
                      <Button
                        key={sound.id}
                        size="sm"
                        variant={settings.notificationSoundName === sound.id ? 'primary' : 'default'}
                        onClick={() => {
                          sdk.system?.settings?.setNotificationSoundName(sound.id);
                          void chime(sound.id).catch(() => playNotificationTone(sound.id));
                        }}
                      >
                        {sound.label}
                      </Button>
                    ))}
                    {customNotifSound ? (
                      <Button
                        size="sm"
                        variant={settings.notificationSoundName === 'custom' ? 'primary' : 'default'}
                        onClick={() => {
                          sdk.system?.settings?.setNotificationSoundName('custom');
                          void chime('custom').catch(() => {});
                        }}
                      >
                        Custom ({customNotifSound})
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    Custom audio file (up to {Math.round(CUSTOM_MAX_BYTES / 1024)} KB)
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      onClick={() => customSoundInputRef.current?.click()}
                    >
                      Upload Sound
                    </Button>
                    {customNotifSound ? (
                      <Button
                        size="sm"
                        onClick={async () => {
                          await setCustomSound(null);
                          setCustomNotifSound('');
                          if (settings.notificationSoundName === 'custom') {
                            sdk.system?.settings?.setNotificationSoundName('chime');
                          }
                          setNotifTestMsg('Custom sound removed.');
                        }}
                      >
                        Remove Custom
                      </Button>
                    ) : null}
                    <input
                      ref={customSoundInputRef}
                      type="file"
                      accept="audio/*"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (file.size > CUSTOM_MAX_BYTES) {
                          setNotifTestMsg(
                            `Audio file exceeds ${Math.round(CUSTOM_MAX_BYTES / 1024)} KB limit.`,
                          );
                          return;
                        }
                        try {
                          const res = await setCustomSound(file);
                          if (res?.error) {
                            setNotifTestMsg(res.error);
                          } else {
                            setCustomNotifSound(customSoundName() || file.name);
                            sdk.system?.settings?.setNotificationSoundName('custom');
                            void chime('custom').catch(() => {});
                            setNotifTestMsg(`Custom notification sound set (${file.name}).`);
                          }
                        } catch (err) {
                          setNotifTestMsg(
                            err instanceof Error ? err.message : 'Unable to save custom sound.',
                          );
                        }
                      }}
                    />
                  </div>
                </div>

                <label className="tb-switch-row">
                  <span>System Web Push alerts (deliver reminders &amp; messages in the background)</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    disabled={webPushBusy}
                    checked={webPushOn}
                    onChange={async (e) => {
                      const next = e.target.checked;
                      setWebPushBusy(true);
                      setNotifTestMsg(null);
                      try {
                        if (next) {
                          const res = await enableWebPush();
                          const ok = typeof res === 'boolean' ? res : Boolean(res?.ok);
                          setWebPushOn(ok);
                          setNotifTestMsg(
                            ok
                              ? 'System Web Push notifications enabled.'
                              : (typeof res === 'object' && res?.error) ||
                                  'Browser push permission was not granted.',
                          );
                        } else {
                          await disableWebPush(getSwRegistration);
                          setWebPushOn(false);
                          setNotifTestMsg('System Web Push notifications disabled.');
                        }
                      } catch (err) {
                        setNotifTestMsg(
                          err instanceof Error ? err.message : 'Could not update Web Push status.',
                        );
                      } finally {
                        setWebPushBusy(false);
                      }
                    }}
                  />
                </label>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (!settings.notificationsEnabled) {
                        setNotifTestMsg('In-app notifications are currently turned off.');
                        return;
                      }
                      if (settings.notificationSound) {
                        void chime(settings.notificationSoundName).catch(() =>
                          playNotificationTone(
                            settings.notificationSoundName === 'custom'
                              ? 'chime'
                              : settings.notificationSoundName,
                          ),
                        );
                      }
                      await NotificationEngine.addNotification(
                        'Toolbox Notification Test',
                        'Alerts are active and ready.',
                        'info',
                        null,
                        `test-${Date.now()}`,
                      ).catch(() => {});
                      await sdk.notifications.send({
                        title: 'Toolbox Notification Test',
                        body: 'Alerts are active and ready.',
                      });
                      setNotifTestMsg('Test notification sent.');
                    }}
                  >
                    <Icon name="bell" size={12} />
                    <span>Send Test Notification</span>
                  </Button>
                  {notifTestMsg ? (
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                      {notifTestMsg}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {section === 'assistant' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Personality</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Choose how Toolbox Assistant approaches your requests.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}>
                  {ASSISTANT_PERSONAS.map((persona) => {
                    const active = settings.assistantPersona === persona.id;
                    return (
                      <button
                        key={persona.id}
                        type="button"
                        className={`tb-choice-card ${active ? 'is-selected' : ''}`}
                        onClick={() => sdk.system?.settings?.setAssistantPersona(persona.id)}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{persona.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                          {persona.tagline}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Presentation &amp; Response Style</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Independent of personality: choose how responses balance prose, diagrams, and interactive explorers.
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Presentation mode</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'adaptive', label: 'Adaptive' },
                        { id: 'text-first', label: 'Text-first' },
                        { id: 'visual-first', label: 'Visual-first' },
                        { id: 'interactive-first', label: 'Interactive-first' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant={settings.assistantPresentationMode === opt.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantPresentationMode(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Response detail</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'concise', label: 'Concise' },
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'detailed', label: 'Detailed' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant={settings.assistantResponseDetail === opt.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantResponseDetail(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Learning &amp; Execution Behaviour</strong>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Learning behaviour</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'off', label: 'Standard' },
                        { id: 'examples', label: 'Examples First' },
                        { id: 'guided', label: 'Guided Practice' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant={settings.assistantLearningStyle === opt.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantLearningStyle(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Execution autonomy</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'ask-first', label: 'Ask First' },
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'autonomous-reversible', label: 'Auto Routine' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant={settings.assistantAutonomyLevel === opt.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantAutonomyLevel(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                  Autonomy preferences never bypass Toolbox application permissions or destructive action confirmations.
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Voice &amp; Speech</strong>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {VOICE_OPTIONS.map((voice) => (
                      <Button
                        key={voice.id}
                        size="sm"
                        variant={settings.assistantVoice === voice.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantVoice(voice.id)}
                      >
                        {voice.label}
                      </Button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      const chosen =
                        VOICE_OPTIONS.find((v) => v.id === settings.assistantVoice) ??
                        VOICE_OPTIONS[0]!;
                      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                        window.speechSynthesis.cancel();
                        const utter = new SpeechSynthesisUtterance(chosen.sample);
                        utter.lang = chosen.lang;
                        utter.rate = settings.assistantSpeechRate || 1;
                        window.speechSynthesis.speak(utter);
                      }
                    }}
                  >
                    <Icon name="volume" size={12} />
                    <span>Preview</span>
                  </Button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>
                    Speech rate ({(settings.assistantSpeechRate || 1).toFixed(2)}×)
                  </span>
                  <input
                    type="range"
                    aria-label="Assistant speech rate"
                    min={0.9}
                    max={1.25}
                    step={0.05}
                    value={settings.assistantSpeechRate || 1}
                    onChange={(e) =>
                      sdk.system?.settings?.setAssistantSpeechRate(Number(e.target.value))
                    }
                    style={{ width: 160, accentColor: 'var(--tb-text)' }}
                  />
                </div>
                <label className="tb-switch-row">
                  <span>Read new Assistant replies aloud automatically</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.assistantAutoSpeak}
                    onChange={(e) => sdk.system?.settings?.setAssistantAutoSpeak(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Animate incoming Assistant responses</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.assistantAnim}
                    onChange={(e) => sdk.system?.settings?.setAssistantAnim(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Memory, Pop-up &amp; Conversations</strong>
                <label className="tb-switch-row">
                  <span>Learn lasting facts and preferences as we talk</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.assistantLearns}
                    onChange={(e) => sdk.system?.settings?.setAssistantLearns(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Open Ask Assistant as a quick panel when available</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.assistantPopup}
                    onChange={(e) => sdk.system?.settings?.setAssistantPopup(e.target.checked)}
                  />
                </label>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>When Assistant opens</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(
                      [
                        { id: 'new' as AssistantOpenTo, label: 'New chat' },
                        { id: 'last' as AssistantOpenTo, label: 'Last chat' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant={settings.assistantOpenTo === opt.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setAssistantOpenTo(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>Remembered Facts (Mind)</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge tone="neutral">{assistantMemories.length} saved</Badge>
                    {assistantMemories.length > 0 ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          try {
                            clearAssistantMemory();
                            setAssistantMemories([]);
                          } catch {
                            /* ignore */
                          }
                        }}
                      >
                        Clear All
                      </Button>
                    ) : null}
                  </div>
                </div>
                {assistantMemories.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    No facts saved in Assistant memory yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                    {assistantMemories.slice(0, 30).map((m, idx) => (
                      <div
                        key={m.id || idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          fontSize: 12,
                          color: 'var(--tb-text-secondary)',
                          padding: '6px 8px',
                          borderRadius: 'var(--tb-radius-sm)',
                          background: 'var(--tb-bg-subtle)',
                        }}
                      >
                        <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{m.text}</span>
                        {m.id ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Forget memory: ${m.text.slice(0, 40)}`}
                            onClick={() => {
                              void forgetAssistantFact(m.id!).then((next) => setAssistantMemories(next));
                            }}
                          >
                            <Icon name="close" size={11} />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {section === 'appearance' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>Toolbox Environment</strong>
                    <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                      {isMobileViewport
                        ? 'Toolbox runs in Standard mode on mobile devices.'
                        : 'Switch between the focused Standard workspace and multi-window Desktop Mode.'}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => sdk.system?.settings?.setSetupCompleted(false)}
                  >
                    <Icon name="assistant" size={12} />
                    <span>Run Setup</span>
                  </Button>
                </div>
                {!isMobileViewport ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    {(
                      [
                        { id: 'standard' as EnvironmentMode, label: 'Standard' },
                        { id: 'immersive' as EnvironmentMode, label: 'Desktop Mode' },
                      ] as const
                    ).map((mode) => (
                      <Button
                        key={mode.id}
                        variant={settings.environmentMode === mode.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setEnvironmentMode(mode.id)}
                      >
                        {mode.label}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="tb-settings-card">
                <strong>Theme &amp; Accent</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['light', 'dark', 'system'] as ThemePreference[]).map((pref) => (
                    <Button
                      key={pref}
                      variant={settings.theme === pref ? 'primary' : 'default'}
                      onClick={() => sdk.system?.settings?.setTheme(pref)}
                    >
                      {pref[0]!.toUpperCase() + pref.slice(1)}
                    </Button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                  <span style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>Accent colour</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {ACCENT_PRESETS.map((preset) => {
                      const active = settings.accentColor === preset.id;
                      const swatchColor = resolvedTheme === 'dark' ? preset.dark : preset.light;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.label}
                          aria-label={`Accent ${preset.label}`}
                          aria-pressed={active}
                          className={`tb-accent-swatch ${active ? 'is-selected' : ''}`.trim()}
                          style={{ backgroundColor: swatchColor }}
                          onClick={() => sdk.system?.settings?.setAccentColor(preset.id)}
                        />
                      );
                    })}
                    <label
                      className="tb-accent-custom"
                      title="Custom accent colour"
                      aria-label="Custom accent colour"
                    >
                      <input
                        type="color"
                        value={
                          settings.accentColor.startsWith('#')
                            ? settings.accentColor
                            : resolvedTheme === 'dark'
                              ? '#91b4e5'
                              : '#466b9b'
                        }
                        onChange={(e) => sdk.system?.settings?.setAccentColor(e.target.value)}
                      />
                    </label>
                    {settings.accentColor !== 'default' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => sdk.system?.settings?.setAccentColor('default')}
                      >
                        Reset
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="tb-settings-preview" aria-label="Live appearance preview">
                  <div className="tb-settings-preview-bar">
                    <span className="tb-settings-preview-title">Live Preview</span>
                    <Badge>{settings.standardDensity}</Badge>
                  </div>
                  <div className="tb-settings-preview-body">
                    <span>Accent, density, and typography update immediately across Toolbox.</span>
                    <span className="tb-settings-preview-pill">Primary Action</span>
                  </div>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Standard Interface Layout</strong>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Surface style</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['frosted', 'flat'] as StandardSurfaceStyle[]).map((styleId) => (
                      <Button
                        key={styleId}
                        size="sm"
                        variant={settings.standardSurfaceStyle === styleId ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setStandardSurfaceStyle(styleId)}
                      >
                        {styleId[0]!.toUpperCase() + styleId.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Density</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['compact', 'comfortable', 'spacious'] as StandardDensity[]).map((dens) => (
                      <Button
                        key={dens}
                        size="sm"
                        variant={settings.standardDensity === dens ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setStandardDensity(dens)}
                      >
                        {dens[0]!.toUpperCase() + dens.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Motion</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['full', 'reduced', 'minimal'] as MotionLevel[]).map((lvl) => (
                      <Button
                        key={lvl}
                        size="sm"
                        variant={settings.motionLevel === lvl ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setMotionLevel(lvl)}
                      >
                        {lvl[0]!.toUpperCase() + lvl.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>Start page</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['home', 'tools', 'assistant'] as StandardStartPage[]).map((pg) => (
                      <Button
                        key={pg}
                        size="sm"
                        variant={settings.standardStartPage === pg ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setStandardStartPage(pg)}
                      >
                        {pg[0]!.toUpperCase() + pg.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                <label className="tb-switch-row">
                  <span>Show Home Widgets</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.standardShowWidgets}
                    onChange={(e) => sdk.system?.settings?.setStandardShowWidgets(e.target.checked)}
                  />
                </label>
                {settings.standardShowWidgets ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingLeft: 22 }}>
                    {(
                      [
                        { id: 'clock', label: 'Clock', defaultSize: '2x1' },
                        { id: 'files', label: 'Files', defaultSize: '1x1' },
                        { id: 'notes', label: 'Notes', defaultSize: '1x1' },
                        { id: 'calendar', label: 'Calendar', defaultSize: '1x1' },
                        { id: 'mind', label: 'Mind', defaultSize: '1x1' },
                        { id: 'assistant', label: 'Assistant', defaultSize: '2x1' },
                        { id: 'recent', label: 'Recent', defaultSize: '2x1' },
                      ] as const
                    ).map((w) => {
                      const active = settings.standardWidgetItems.some((item) => item.id === w.id);
                      return (
                        <Button
                          key={w.id}
                          size="sm"
                          variant={active ? 'primary' : 'default'}
                          onClick={() => {
                            if (active) {
                              sdk.system?.settings?.removeStandardWidget(w.id);
                            } else {
                              sdk.system?.settings?.addStandardWidget(w.id, w.defaultSize);
                            }
                          }}
                        >
                          {w.label}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
                <label className="tb-switch-row">
                  <span>Show Home search &amp; Assistant bar</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.standardShowCommandBar}
                    onChange={(e) => sdk.system?.settings?.setStandardShowCommandBar(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>Desktop Background</strong>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      onClick={() => {
                        sdk.system?.settings?.randomizeWallpaper();
                        setWallpaperMsg(null);
                      }}
                    >
                      <Icon name="refresh" size={12} />
                      <span>Randomize</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => wallpaperInputRef.current?.click()}
                    >
                      <Icon name="upload" size={12} />
                      <span>Upload Wallpaper</span>
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        sdk.system?.settings?.restoreDefaultWallpaper();
                        setWallpaperMsg('Default wallpaper restored.');
                      }}
                    >
                      Restore Default
                    </Button>
                    {customWallpaperUrl ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          void sdk.system?.settings?.clearCustomWallpaper();
                          setWallpaperMsg(null);
                        }}
                      >
                        Remove Custom
                      </Button>
                    ) : null}
                  </div>
                </div>
                {customWallpaperUrl && settings.wallpaper === 'custom' ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Image Positioning</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {(
                        [
                          { id: 'fill', label: 'Fill' },
                          { id: 'fit', label: 'Fit' },
                          { id: 'stretch', label: 'Stretch' },
                          { id: 'center', label: 'Center' },
                        ] as const
                      ).map((opt) => (
                        <Button
                          key={opt.id}
                          size="sm"
                          variant={settings.wallpaperFit === opt.id ? 'primary' : 'default'}
                          onClick={() => sdk.system?.settings?.setWallpaperFit(opt.id)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-label="Upload custom wallpaper"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void sdk.system?.settings
                      ?.uploadCustomWallpaper(file)
                      .then(() => setWallpaperMsg(`Applied custom wallpaper: ${file.name}`))
                      .catch((err) =>
                        setWallpaperMsg(
                          err instanceof Error ? err.message : 'Unable to upload wallpaper.',
                        ),
                      );
                  }}
                />
                {customWallpaperUrl ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      className={`tb-wp-tile ${settings.wallpaper === 'custom' ? 'is-active' : ''}`}
                      onClick={() => sdk.system?.settings?.setWallpaper('custom')}
                      style={{
                        width: 76,
                        height: 46,
                        padding: 0,
                        background: `url("${customWallpaperUrl}") center / cover no-repeat`,
                      }}
                      title="Use uploaded wallpaper"
                      aria-label="Use custom wallpaper"
                    />
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                      {settings.wallpaper === 'custom'
                        ? 'Custom uploaded wallpaper active'
                        : 'Click thumbnail to re-apply uploaded wallpaper'}
                    </span>
                  </div>
                ) : null}
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>Gradients</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {WALLPAPER_PRESETS.filter((p) => p.kind === 'gradient').map((preset) => {
                    const selected = settings.wallpaper === preset.id;
                    const bg = resolvedTheme === 'dark' ? preset.darkCss : preset.lightCss;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`tb-wp-tile ${selected ? 'is-active' : ''}`}
                        onClick={() => sdk.system?.settings?.setWallpaper(preset.id)}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected}
                        style={{ width: 96, alignItems: 'center' }}
                      >
                        <span
                          style={{
                            width: '100%',
                            height: 30,
                            borderRadius: 6,
                            background: bg,
                            border: '1px solid var(--tb-border-subtle)',
                          }}
                        />
                        <span style={{ fontSize: 10.5, color: 'var(--tb-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>Solid Colors</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {WALLPAPER_PRESETS.filter((p) => p.kind === 'solid').map((preset) => {
                    const selected = settings.wallpaper === preset.id;
                    const bg = resolvedTheme === 'dark' ? preset.darkCss : preset.lightCss;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`tb-wp-tile ${selected ? 'is-active' : ''}`}
                        onClick={() => sdk.system?.settings?.setWallpaper(preset.id)}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected}
                        style={{ width: 96, alignItems: 'center' }}
                      >
                        <span
                          style={{
                            width: '100%',
                            height: 30,
                            borderRadius: 6,
                            background: bg,
                            border: '1px solid var(--tb-border-subtle)',
                          }}
                        />
                        <span style={{ fontSize: 10.5, color: 'var(--tb-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {wallpaperMsg ? (
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{wallpaperMsg}</div>
                ) : null}
                <label className="tb-switch-row">
                  <span>Show desktop icons and /home/Desktop items</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.showDesktopIcons}
                    onChange={(e) => sdk.system?.settings?.setShowDesktopIcons(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Dock Preferences</strong>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Position:</span>
                    {(['bottom', 'left', 'right'] as DockPosition[]).map((pos) => (
                      <Button
                        key={pos}
                        size="sm"
                        variant={settings.dockPosition === pos ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setDockPosition(pos)}
                      >
                        {pos[0]!.toUpperCase() + pos.slice(1)}
                      </Button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Size:</span>
                    {(
                      [
                        { id: 'sm', label: 'Small' },
                        { id: 'md', label: 'Medium' },
                        { id: 'lg', label: 'Large' },
                      ] as const
                    ).map((sz) => (
                      <Button
                        key={sz.id}
                        size="sm"
                        variant={settings.dockSize === sz.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setDockSize(sz.id)}
                      >
                        {sz.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <label className="tb-switch-row">
                  <span>Show Dock</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.dockVisible}
                    onChange={(e) => sdk.system?.settings?.setDockVisible(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Auto-hide Dock</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.dockAutoHide}
                    onChange={(e) => sdk.system?.settings?.setDockAutoHide(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Subtle Dock hover magnification</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.dockMagnification}
                    onChange={(e) => sdk.system?.settings?.setDockMagnification(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Shell Preferences</strong>
                <label className="tb-switch-row">
                  <span>Dim desktop wallpaper for legibility</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.wallpaperDim}
                    onChange={(e) => sdk.system?.settings?.setWallpaperDim(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Show date alongside clock in Menu Bar</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.showMenuBarDate}
                    onChange={(e) => sdk.system?.settings?.setShowMenuBarDate(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Use 24-hour clock in Top Bar</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.clock24h}
                    onChange={(e) => sdk.system?.settings?.setClock24h(e.target.checked)}
                  />
                </label>
                <label className="tb-switch-row">
                  <span>Reduce UI motion and transitions</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.reduceMotion}
                    onChange={(e) => sdk.system?.settings?.setReduceMotion(e.target.checked)}
                  />
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Dock &amp; Desktop Pins</strong>
                {(Object.values(registry).length > 0
                  ? Object.values(registry)
                      .filter((rec) => rec.enabled)
                      .map((rec) => rec.manifest)
                      .sort((a, b) => a.name.localeCompare(b.name))
                  : SYSTEM_APP_MANIFESTS
                ).map((app) => {
                  const inDock = settings.pinnedApps.includes(app.id);
                  const onDesktop = settings.desktopPinnedApps.includes(app.id);
                  return (
                    <div
                      key={app.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingBlock: 3,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      <span>{app.name}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          size="sm"
                          variant={inDock ? 'primary' : 'default'}
                          onClick={() => sdk.system?.settings?.toggleDockPin(app.id)}
                        >
                          {inDock ? 'Pinned in Dock' : 'Pin Dock'}
                        </Button>
                        <Button
                          size="sm"
                          variant={onDesktop ? 'primary' : 'default'}
                          onClick={() =>
                            sdk.system?.settings?.setDesktopShortcut(app.id, !onDesktop)
                          }
                        >
                          {onDesktop ? 'On Desktop' : 'Add Desktop'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {section === 'typography' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Typeface Preset</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Choose the primary sans-serif typeface used across the desktop shell, system
                  menus, and applications. Monospace code interfaces use JetBrains Mono.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'geist', label: 'Geist Sans (Default)' },
                      { id: 'manrope', label: 'Manrope' },
                      { id: 'system', label: 'System UI' },
                    ] as Array<{ id: TypographyPreset; label: string }>
                  ).map((preset) => (
                    <Button
                      key={preset.id}
                      variant={settings.typography === preset.id ? 'primary' : 'default'}
                      onClick={() => sdk.system?.settings?.setTypography(preset.id)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  <span style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>Interface Text Scale</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(
                      [
                        { value: 0.9 as FontScale, label: '90% Compact' },
                        { value: 1 as FontScale, label: '100% Default' },
                        { value: 1.1 as FontScale, label: '110% Large' },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.value}
                        size="sm"
                        variant={settings.fontScale === opt.value ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setFontScale(opt.value)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Live Typography Specimen</strong>
                  <Badge>{settings.typography}</Badge>
                </div>

                <div className="tb-specimen-block">
                  <div className="tb-specimen-display">
                    A calm, coherent computing workspace.
                  </div>
                  <p className="tb-specimen-prose">
                    Clean vertical stems, open counters, and balanced tracking keep long-form reading
                    relaxed at 14px while preserving clarity across dense menus, file tables, and
                    inspector panels.
                  </p>
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                    Small UI Caption · “Editorial quotes” ‘single’ — em-dash … / \ {`{ }`} [ ] &amp; @ # %
                  </div>

                  <div className="tb-specimen-meta">
                    <div>
                      <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                        Glyphs &amp; Case
                      </div>
                      <div>ABCDEFGHIJKLMNOPQRSTUVWXYZ</div>
                      <div>abcdefghijklmnopqrstuvwxyz</div>
                    </div>
                    <div>
                      <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                        Tabular Numerals
                      </div>
                      <div className="tb-num">0123456789 · 14:32:08</div>
                      <div className="tb-num">$4,290.50 · 98.4% · 128 MB</div>
                    </div>
                  </div>

                  <pre className="tb-specimen-code">
                    <code>{`const session = await env.exec("python3 --version && uname -a"); // 0O1lI`}</code>
                  </pre>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                  Bundled locally under SIL Open Font License 1.1: Geist Variable, Manrope
                  Variable, and JetBrains Mono Variable (documented in <code>docs/TYPOGRAPHY.md</code>).
                </div>
              </div>
            </div>
          ) : null}

          {section === 'windows' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Window Organization &amp; Optional Tiling</strong>
                  <Badge tone={settings.manualTilingEnabled ? 'ok' : 'neutral'}>
                    {settings.manualTilingEnabled ? 'Manual Tiling On' : 'Overlapping Windows'}
                  </Badge>
                </div>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Toolbox defaults to natural overlapping windows with zero automatic edge or
                  quadrant snapping. You may optionally enable Pop!_OS-inspired manual master/stack
                  tiling via explicit toggle or <kbd>Alt+T</kbd>.
                </div>
                <label className="tb-switch-row">
                  <span>Enable optional Manual Tiling mode (Alt+T)</span>
                  <input
                    type="checkbox"
                    className="tb-toggle-input"
                    checked={settings.manualTilingEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      sdk.system?.settings?.setManualTilingEnabled(next);
                      if (next) {
                        const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                        if (wsId) sdk.system?.windows?.applyManualTiling(wsId);
                      }
                    }}
                  />
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    size="sm"
                    onClick={() => {
                      const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                      if (wsId) sdk.system?.windows?.applyManualTiling(wsId);
                    }}
                  >
                    Tile Active Workspace Now
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                      if (wsId) sdk.system?.windows?.cascadeWorkspaceWindows(wsId);
                    }}
                  >
                    Cascade Windows
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <strong>Cross-Platform Keyboard Shortcuts</strong>
                  <Input
                    type="search"
                    placeholder="Filter shortcuts…"
                    aria-label="Filter keyboard shortcuts"
                    value={shortcutFilter}
                    onChange={(e) => setShortcutFilter(e.target.value)}
                    style={{ maxWidth: 210 }}
                  />
                </div>
                <table className="tb-app-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Category</th>
                      <th>Shortcut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Application Launcher / Global Search', 'Desktop', 'Ctrl/Cmd + Space or Ctrl/Cmd + K'],
                      ['Open Files', 'Desktop', 'Ctrl/Cmd + Alt + F'],
                      ['Open Settings', 'Desktop', 'Ctrl/Cmd + Alt + S'],
                      ['Toggle Notifications', 'Desktop', 'Ctrl/Cmd + Shift + N'],
                      ['Toggle Quick Settings', 'Desktop', 'Ctrl/Cmd + Shift + Q'],
                      ['Show Desktop (Minimize / Restore All)', 'Desktop', 'Ctrl/Cmd + Alt + D'],
                      ['Mission Control', 'Workspaces', 'Alt + Up'],
                      ['Application Exposé', 'Windows', 'Alt + Down'],
                      ['Switch Window', 'Windows', 'Alt + Tab'],
                      ['Switch Workspace', 'Workspaces', 'Ctrl + Alt + Left / Right'],
                      ['Maximize / Restore Window', 'Windows', 'Ctrl/Cmd + Alt + M or Alt + Enter'],
                      ['Toggle Fullscreen', 'Windows', 'Alt + F'],
                      ['Minimize Window', 'Windows', 'Alt + M'],
                      ['Close Window', 'Windows', 'Alt + W'],
                      ['Toggle Manual Tiling', 'Windows', 'Alt + T'],
                      ['Files: Rename Selected', 'Files', 'F2'],
                      ['Files: Go Back / Forward', 'Files', 'Alt + Left / Right'],
                      ['Files: Go Home', 'Files', 'Ctrl/Cmd + Shift + H'],
                      ['Files: Cycle View Mode', 'Files', 'Ctrl/Cmd + Shift + V'],
                      ['Files: Get Info', 'Files', 'Alt + Enter'],
                      ['Keyboard Shortcuts Reference', 'Desktop', 'Ctrl/Cmd + Shift + /'],
                      ['Exit Desktop Mode', 'Desktop', 'Ctrl/Cmd + Shift + E'],
                    ]
                      .filter(([action, cat, key]) => {
                        const q = shortcutFilter.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          action!.toLowerCase().includes(q) ||
                          cat!.toLowerCase().includes(q) ||
                          key!.toLowerCase().includes(q)
                        );
                      })
                      .map(([action, cat, shortcut]) => (
                        <tr key={action}>
                          <td>{action}</td>
                          <td style={{ color: 'var(--tb-text-muted)', fontSize: 11.5 }}>{cat}</td>
                          <td>
                            <kbd>{shortcut}</kbd>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {section === 'workspaces' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Create Workspace</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Input
                    aria-label="New workspace name"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <Button
                    variant="primary"
                    onClick={() => {
                      sdk.system?.workspaces?.createWorkspace(newWsName || undefined);
                      setNewWsName('');
                    }}
                  >
                    Create
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Virtual Workspaces ({workspaces.workspaces.length})</strong>
                {workspaces.workspaces.map((ws) => {
                  const isActive = ws.id === workspaces.activeWorkspaceId;
                  return (
                    <div
                      key={ws.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingBlock: 6,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      {renamingId === ws.id ? (
                        <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                          <Input
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            style={{ flex: 1 }}
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              sdk.system?.workspaces?.renameWorkspace(ws.id, renameText);
                              setRenamingId(null);
                            }}
                          >
                            Save
                          </Button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: isActive ? 600 : 400 }}>{ws.name}</span>
                          {isActive ? <Badge tone="ok">Active</Badge> : null}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 6 }}>
                        {!isActive ? (
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.workspaces?.switchWorkspace(ws.id)}
                          >
                            Switch
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          onClick={() => {
                            setRenamingId(ws.id);
                            setRenameText(ws.name);
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => sdk.system?.workspaces?.resetDesktopLayout(ws.id)}
                        >
                          Reset Grid
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={workspaces.workspaces.length <= 1}
                          onClick={() =>
                            sdk.system?.workspaces?.deleteWorkspace(ws.id, (fromId, toId) => {
                              sdk.system?.windows?.migrateWorkspaceWindows(fromId, toId);
                            })
                          }
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {section === 'linux' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Development Environments</strong>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge
                      tone={
                        linuxStatusError
                          ? 'danger'
                          : !linuxCaps
                            ? 'neutral'
                            : linuxCaps.available
                              ? linuxCaps.authorized
                                ? 'ok'
                                : 'warn'
                              : 'warn'
                      }
                    >
                      {linuxStatusError
                        ? 'Unreachable'
                        : !linuxCaps
                          ? 'Checking…'
                          : linuxCaps.available
                            ? linuxCaps.authorized
                              ? 'Available'
                              : 'Sign In Required'
                            : 'Not Configured'}
                    </Badge>
                    <Button size="sm" onClick={() => void refreshLinuxCaps()}>
                      Refresh
                    </Button>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Isolated per-user Linux workspaces with persistent storage, interactive shells,
                  Python, Node.js, Git, and live development previews.
                </div>
                {linuxStatusError ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{linuxStatusError}</div>
                ) : linuxCaps ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div className="tb-app-kv-row">
                      <span>Operating System</span>
                      <span>
                        {linuxCaps.osType} ({linuxCaps.arch})
                      </span>
                    </div>
                    <div className="tb-app-kv-row">
                      <span>Isolation</span>
                      <span>Per-User Isolated Sandbox</span>
                    </div>
                    <div className="tb-app-kv-row">
                      <span>Running Environments</span>
                      <span className="tb-num">
                        {linuxCaps.activeSessions} / {linuxCaps.maxSessions}
                      </span>
                    </div>
                    {linuxCaps.available && !linuxCaps.authorized ? (
                      <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', paddingTop: 2 }}>
                        Sign in to create, start, and connect to your personal Linux workspaces.
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    Checking development environment availability…
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {linuxCaps?.available && !linuxCaps.authorized ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setSection('account')}
                    >
                      Sign In
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant={linuxCaps?.available && !linuxCaps.authorized ? 'default' : 'primary'}
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.environments')}
                  >
                    Open Environments
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.terminal')}
                  >
                    Open Terminal
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.monitor')}
                  >
                    Monitor Sessions
                  </Button>
                </div>
              </div>

              {linuxCaps?.tools ? (
                <div className="tb-settings-card">
                  <strong>Detected Linux Toolchain</strong>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {Object.entries(linuxCaps.tools).map(([toolName, info]) => (
                      <div key={toolName} className="tb-app-kv-row">
                        <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{toolName}</span>
                        <Badge tone={info.installed ? 'ok' : 'neutral'}>
                          {info.installed ? info.version || 'Installed' : 'Not installed'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {section === 'permissions' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Third-Party & Private Application Permissions</strong>
                {thirdPartyApps.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>
                    No Community or Private applications are currently installed.
                  </div>
                ) : (
                  thirdPartyApps.map((rec) => {
                    const perms = sdk.system?.permissions?.getAppPermissions(rec.manifest) || [];
                    return (
                      <div
                        key={rec.manifest.id}
                        style={{
                          borderTop: '1px solid var(--tb-border)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <strong>{rec.manifest.name}</strong>{' '}
                            <Badge>{rec.manifest.class}</Badge>
                          </div>
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.permissions?.revokeAll(rec.manifest.id)}
                          >
                            Reset All
                          </Button>
                        </div>
                        {perms.map((p) => (
                          <div
                            key={p.permission}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: 12,
                            }}
                          >
                            <span>
                              {p.meta.label} <Badge>{p.permission}</Badge>
                            </span>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <Button
                                size="sm"
                                variant={p.status === 'granted' ? 'primary' : 'default'}
                                onClick={() =>
                                  sdk.system?.setPermissionGrant?.(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                    'granted',
                                  )
                                }
                              >
                                Allow
                              </Button>
                              <Button
                                size="sm"
                                variant={p.status === 'denied' ? 'danger' : 'default'}
                                onClick={() =>
                                  sdk.system?.setPermissionGrant?.(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                    'denied',
                                  )
                                }
                              >
                                Deny
                              </Button>
                              <Button
                                size="sm"
                                variant={p.status === 'prompt' ? 'primary' : 'ghost'}
                                onClick={() =>
                                  sdk.system?.permissions?.revokePermission(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                  )
                                }
                              >
                                Ask
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}

          {section === 'storage' ? (
            <div className="tb-settings-section">
              {storageHealth ? (
                <div className="tb-settings-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Storage Durability & Health</strong>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Badge tone={storageHealth.durable ? 'ok' : 'warn'}>
                        {storageHealth.durable ? 'Durable Storage' : 'Session Memory'}
                      </Badge>
                      <Badge tone={storageHealth.persisted ? 'ok' : 'neutral'}>
                        {storageHealth.persisted === true
                          ? 'Protected'
                          : storageHealth.persisted === false
                            ? 'Standard Policy'
                            : 'Local Default'}
                      </Badge>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    Files: {formatBytes(storageHealth.vfsBytes)} · App Data:{' '}
                    {formatBytes(storageHealth.kvBytes)} · Installed Apps:{' '}
                    {formatBytes(storageHealth.packageBytes)} · Available Space:{' '}
                    {formatBytes(storageHealth.quotaBytes)}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Button
                      size="sm"
                      disabled={storageHealth.persisted === true}
                      onClick={async () => {
                        await sdk.system?.storageHealth?.requestPersistence();
                        await refreshStorage();
                      }}
                    >
                      {storageHealth.persisted === true ? 'Storage Protected' : 'Protect Storage'}
                    </Button>
                  </div>
                </div>
              ) : null}

              {vfsUsage ? (
                <div className="tb-settings-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>Workspace Filesystem Storage</strong>
                    <span>
                      {formatBytes(vfsUsage.totalBytes)} / {formatBytes(vfsUsage.quotaBytes)}
                    </span>
                  </div>
                  <div className="tb-meter">
                    <div
                      className="tb-meter-fill"
                      style={{
                        width: `${Math.min(100, Math.round((vfsUsage.totalBytes / Math.max(1, vfsUsage.quotaBytes)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="tb-settings-card">
                <strong>Workspace Backup & Restore</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Download a complete archive of your workspace files, settings, virtual workspaces,
                  and installed packages, or restore from a previous backup.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      try {
                        const json = await sdk.system?.exportWorkspaceSnapshot?.();
                        if (!json) throw new Error('Backup export is unavailable.');
                        const stamp = new Date().toISOString().slice(0, 10);
                        downloadTextFile(`toolbox-backup-${stamp}.tbbackup.json`, json);
                        setSnapshotError(null);
                        setSnapshotMsg(`Exported workspace backup (${formatBytes(json.length)}).`);
                      } catch (err) {
                        setSnapshotMsg(null);
                        setSnapshotError(
                          err instanceof Error ? err.message : 'Unable to export backup.',
                        );
                      }
                    }}
                  >
                    <Icon name="download" size={13} />
                    <span>Export Backup</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => restoreInputRef.current?.click()}
                  >
                    <Icon name="upload" size={13} />
                    <span>Restore Backup</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      sdk.system?.resetWindowSession?.();
                      setSnapshotError(null);
                      setSnapshotMsg('Cleared saved window layout for next startup.');
                    }}
                  >
                    Reset Saved Window Session
                  </Button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,.tbbackup.json"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const raw = await file.text();
                        const res = await sdk.system?.importWorkspaceSnapshot?.(raw);
                        if (!res) throw new Error('Backup restore is unavailable.');
                        await refreshStorage();
                        setSnapshotError(null);
                        setSnapshotMsg(
                          `Restored ${res.importedFiles} files and ${res.importedPackages} packages.`,
                        );
                      } catch (err) {
                        setSnapshotMsg(null);
                        setSnapshotError(
                          err instanceof Error ? err.message : 'Invalid backup archive.',
                        );
                      }
                    }}
                  />
                </div>
                {snapshotMsg ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-ok)' }}>{snapshotMsg}</div>
                ) : null}
                {snapshotError ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{snapshotError}</div>
                ) : null}
              </div>

              <div className="tb-settings-card">
                <strong>Application Storage Partitions</strong>
                {appUsages.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>
                    No application storage partitions currently in use.
                  </div>
                ) : (
                  appUsages.map((u) => (
                    <div
                      key={u.appId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingBlock: 5,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      <span>
                        <code style={{ fontFamily: 'var(--tb-font-mono)' }}>{u.appId}</code> ·{' '}
                        {u.keyCount} keys · {formatBytes(u.bytesUsed)}
                      </span>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          await sdk.system?.isolatedStorage?.clear(u.appId);
                          await refreshStorage();
                        }}
                      >
                        Clear
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {section === 'passkeys' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <strong>Passkeys</strong>
                    <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                      Sign in with your face, fingerprint, or device PIN.
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={passkeyBusy || auth.status !== 'authenticated' || !isPasskeySupported()}
                    onClick={async () => {
                      setPasskeyBusy(true);
                      setPasskeyMsg(null);
                      try {
                        const res = await registerPasskey();
                        if (res?.error) {
                          setPasskeyMsg(res.error);
                        } else {
                          setPasskeys(getRegisteredPasskeys());
                          setPasskeyMsg('Passkey added on this device.');
                        }
                      } catch (err) {
                        setPasskeyMsg(err instanceof Error ? err.message : 'Unable to register passkey.');
                      } finally {
                        setPasskeyBusy(false);
                      }
                    }}
                  >
                    {passkeyBusy ? 'Registering…' : 'Add Passkey'}
                  </Button>
                </div>
                {!isPasskeySupported() ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    Passkeys are not supported in this browser environment.
                  </div>
                ) : auth.status !== 'authenticated' ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    Sign in to your Toolbox account to register a passkey.
                  </div>
                ) : passkeys.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    No passkeys registered on this device yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {passkeys.map((pk) => (
                      <div
                        key={pk.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 10px',
                          borderRadius: 'var(--tb-radius-sm)',
                          background: 'var(--tb-bg-subtle)',
                          border: '1px solid var(--tb-border)',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>
                            {pk.deviceName || pk.name || 'Device Passkey'}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                            ID: {pk.id.slice(0, 14)}…
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await removeRegisteredPasskey(null, pk.id).catch(() => {});
                            setPasskeys(getRegisteredPasskeys());
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {passkeyMsg ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>{passkeyMsg}</div>
                ) : null}
              </div>
            </div>
          ) : null}

          {section === 'tools' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Per-Tool Preferences</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Each tool reads its preferences from here. Changes apply straight away.
                </div>
                <LegacySettingsHost
                  depsKey={`tools:${auth.status}:${focusToolId || ''}`}
                  mount={(el) => {
                    renderToolPreferences(el, focusToolId);
                  }}
                />
              </div>
            </div>
          ) : null}

          {section === 'mail' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Connected Mail Accounts</strong>
                <LegacySettingsHost
                  depsKey={`mail:${auth.status}`}
                  mount={(el) => {
                    el.appendChild(createMailSetupUI({ variant: 'panel' }));
                  }}
                />
              </div>
            </div>
          ) : null}

          {section === 'music' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Music Services</strong>
                <LegacySettingsHost
                  depsKey={`music:${auth.status}`}
                  mount={(el) => {
                    el.appendChild(createMusicSetupUI());
                  }}
                />
              </div>
            </div>
          ) : null}

          {section === 'updates' ? (
            <div className="tb-settings-section">
              {UPDATES.map((rel) => (
                <div key={rel.id} className="tb-settings-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong>{rel.title}</strong>
                    <Badge tone="neutral">
                      v{rel.version} · {formatUpdateDate(rel.date)}
                    </Badge>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
                    {rel.summary}
                  </div>
                  <ul style={{ margin: '4px 0 0 18px', padding: 0, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    {rel.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}

          {section === 'upgrade' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Upgrade your toolbox</strong>
                <LegacySettingsHost
                  depsKey={`upgrade:${auth.status}`}
                  mount={(el) => {
                    renderContributionSettings(el, () => setSection('account'));
                  }}
                />
              </div>
            </div>
          ) : null}

          {section === 'about' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Toolbox</strong>
                  <Badge tone="neutral">v2.0.0</Badge>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
                  © 2026 · developed by Madselkie. An extensible computing environment with Standard and Desktop workspaces.
                </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Button
                        size="sm"
                        onClick={() => window.dispatchEvent(new CustomEvent('tb:open-about'))}
                      >
                        The Toolbox story
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => openInstallGuide()}
                      >
                        Install Toolbox App
                      </Button>
                  <Button
                    size="sm"
                    onClick={() => setSection('upgrade')}
                  >
                    Become a supporter
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {section === 'account' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>Profile &amp; Identity</strong>
                  {isVerifiedOwner ? <Badge tone="ok">Verified owner</Badge> : null}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--tb-text-secondary)' }}>Display name</span>
                      <Input
                        type="text"
                        aria-label="Display name"
                        value={profileNameDraft}
                        onChange={(e) => setProfileNameDraft(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--tb-text-secondary)' }}>Username</span>
                      <Input
                        type="text"
                        aria-label="Username"
                        value={profileUserDraft}
                        onChange={(e) => setProfileUserDraft(e.target.value)}
                      />
                    </label>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        sdk.system?.settings?.setProfileIdentity({
                          displayName: profileNameDraft,
                          username: profileUserDraft,
                        });
                        if (auth.status === 'authenticated') {
                          try {
                            const trimmedUser = profileUserDraft.trim().replace(/^@+/, '');
                            if (trimmedUser) {
                              const claimed = claimUsername(trimmedUser);
                              if (!claimed.success && claimed.error) {
                                setProfileSavedMsg(claimed.error);
                                return;
                              }
                            }
                            await persistUserProfile({
                              displayName: profileNameDraft.trim() || undefined,
                              ...(trimmedUser ? { username: trimmedUser } : {}),
                            });
                            sdk.system?.auth?.syncFromLegacySession?.();
                            setProfileSavedMsg('Profile synced to your Toolbox account.');
                            return;
                          } catch (err) {
                            setProfileSavedMsg(
                              err instanceof Error ? err.message : 'Saved locally; cloud sync failed.',
                            );
                            return;
                          }
                        }
                        setProfileSavedMsg('Profile identity saved.');
                      }}
                    >
                      Save Identity
                    </Button>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {PROFILE_AVATAR_PRESETS.map((av) => {
                      const active = settings.profileAvatar === av.id;
                      return (
                        <button
                          key={av.id}
                          type="button"
                          className={`tb-avatar-tile ${active ? 'is-active' : ''}`}
                          title={av.label}
                          aria-label={av.label}
                          aria-pressed={active}
                          onClick={async () => {
                            sdk.system?.settings?.setProfileIdentity({ profileAvatar: av.id });
                            if (auth.status === 'authenticated') {
                              try {
                                await persistUserProfile({ profilePicture: av.id });
                                sdk.system?.auth?.syncFromLegacySession?.();
                              } catch {
                                /* local save still succeeded */
                              }
                            }
                            setProfileSavedMsg(`Avatar updated to ${av.label}.`);
                          }}
                          style={{
                            width: 30,
                            height: 30,
                            background: av.swatch,
                          }}
                        />
                      );
                    })}
                  </div>
                  {profileSavedMsg ? (
                    <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                      {profileSavedMsg}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Toolbox User Account</strong>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {supporterInfo.supporter ? <Badge tone="ok">Supporter</Badge> : null}
                    <Badge tone={auth.status === 'authenticated' ? 'ok' : 'neutral'}>
                      {auth.status === 'authenticated' ? 'Signed In' : 'Local Session'}
                    </Badge>
                  </div>
                </div>

                {auth.status === 'authenticated' && auth.user ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {auth.user.displayName}
                        {auth.user.username ? (
                          <span style={{ fontWeight: 400, color: 'var(--tb-text-muted)', marginLeft: 6 }}>
                            @{auth.user.username}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                        {auth.user.email}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        size="sm"
                        onClick={() => {
                          void clearToolState(false).catch(() => {});
                          setProfileSavedMsg('Cleared saved tool states for this account.');
                        }}
                      >
                        Clear Tool States
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          sdk.system?.auth?.signOut();
                          sdk.system?.entitlements?.setAuthenticatedUser(null);
                        }}
                      >
                        Sign Out
                      </Button>
                    </div>
                  </div>
                ) : auth.configured ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button
                        size="sm"
                        variant={authMode === 'signin' ? 'primary' : 'default'}
                        onClick={() => {
                          setAuthMode('signin');
                          setAuthMsg(null);
                          setAuthInfoMsg(null);
                        }}
                      >
                        Sign In
                      </Button>
                      <Button
                        size="sm"
                        variant={authMode === 'signup' ? 'primary' : 'default'}
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthMsg(null);
                          setAuthInfoMsg(null);
                        }}
                      >
                        Create Account
                      </Button>
                    </div>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--tb-text-secondary)' }}>Email</span>
                      <Input
                        type="email"
                        aria-label="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--tb-text-secondary)' }}>Password</span>
                      <Input
                        type="password"
                        aria-label="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          setAuthMsg(null);
                          setAuthInfoMsg(null);
                          try {
                            if (authMode === 'signup') {
                              const res = await sdk.system?.auth?.signUpWithPassword(email, password);
                              if (res?.session) {
                                sdk.system?.entitlements?.setAuthenticatedUser(res.session.userId, {
                                  email: res.session.email,
                                });
                              } else if (res?.requiresConfirmation) {
                                setAuthInfoMsg('Check your email to confirm your account, then sign in.');
                              }
                            } else {
                              const session = await sdk.system?.auth?.signInWithPassword(email, password);
                              if (session) {
                                sdk.system?.entitlements?.setAuthenticatedUser(session.userId, {
                                  email: session.email,
                                });
                              }
                            }
                          } catch (err) {
                            setAuthMsg(err instanceof Error ? err.message : 'Authentication failed.');
                          }
                        }}
                      >
                        {authMode === 'signup' ? 'Create Account' : 'Sign In'}
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          try {
                            sdk.system?.auth?.signInWithOAuth('google');
                          } catch (err) {
                            setAuthMsg(err instanceof Error ? err.message : 'Google sign-in unavailable.');
                          }
                        }}
                      >
                        Continue with Google
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          try {
                            sdk.system?.auth?.signInWithOAuth('github');
                          } catch (err) {
                            setAuthMsg(err instanceof Error ? err.message : 'GitHub sign-in unavailable.');
                          }
                        }}
                      >
                        Continue with GitHub
                      </Button>
                    </div>
                    {authInfoMsg ? (
                      <div style={{ color: 'var(--tb-ok)', fontSize: 11.5 }}>{authInfoMsg}</div>
                    ) : null}
                    {authMsg || auth.error ? (
                      <div style={{ color: 'var(--tb-danger)', fontSize: 11.5 }}>
                        {authMsg || auth.error}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    You are using a local workspace session. You can install Community applications,
                    customize workspaces, and build locally without signing in.
                  </div>
                )}
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Developer Account & Capabilities</strong>
                  <Badge
                    tone={
                      entitlements.developer.subscriptionStatus === 'active' ||
                      entitlements.developer.subscriptionStatus === 'trialing'
                        ? 'ok'
                        : 'neutral'
                    }
                  >
                    {entitlements.developer.registered
                      ? `${entitlements.developer.subscriptionStatus}`
                      : 'Not Registered'}
                  </Badge>
                </div>

                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Developer publishing entitlements are managed separately from ordinary Toolbox user
                  accounts. Installing and running approved Community applications requires no developer
                  subscription.
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {capabilityMatrix.map((item) => {
                    const allowed = sdk.system?.entitlements?.can(item.cap) || false;
                    return (
                      <div
                        key={item.cap}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingBlock: 4,
                          borderBottom: '1px solid var(--tb-border-subtle)',
                        }}
                      >
                        <span>{item.label}</span>
                        <Badge tone={allowed ? 'ok' : 'neutral'}>
                          {allowed ? 'Included' : 'Developer Plan Required'}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
          {section === 'madselkie-journal' && canManageJournal && sdk.system?.auth ? (
            <MadselkieJournalPanel auth={sdk.system.auth} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
