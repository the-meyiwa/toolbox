import '../../legacy-toolbox/css/install-app.css';
import './standard.css';
import '@apps/shared/stores.css';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Icon, SelectMenu, type IconName } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type {
  StandardWidgetId,
  WidgetSize,
} from '@kernel/settings/settings-service';
import type { VfsStat } from '@kernel/vfs/types';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import { BirthdayBanner } from './BirthdayBanner';
import { installLegacyShellParity } from './legacy-shell-parity';
import { handleAssistantShortcut, preloadMiniAssistant } from './assistant-shortcut';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';
import { usePresence } from './use-presence';
import { DeveloperPluginsStoreView } from '@apps/shared/DeveloperPluginsStoreView';
import { preloadLegacyTool } from '@apps/store-tools/legacy-tool-registry';
import {
  canAccessLegacyTool,
  isLegacyToolListedInDirectory,
  resolveLegacyToolAppId,
} from '@apps/store-tools/legacy-tool-catalog';
import { subscribeLegacyNavigation } from '@runtime/legacy-bridge/shell-bridge';
import { readNotes, type LegacyNote } from '../../legacy-toolbox/js/lib/notes-store.js';
import { loadEvents, type LegacyCalendarEvent } from '../../legacy-toolbox/js/lib/calendar-store.js';
import { readMind } from '../../legacy-toolbox/js/lib/mind-store.js';
import { openInstallGuide } from '../../legacy-toolbox/js/lib/install-app.js';
import { canPromptInstall, isWebApp, promptInstall } from '../../legacy-toolbox/js/lib/web-app.js';
import { isToolboxBirthday } from '../../legacy-toolbox/js/lib/calendar-dates.js';
import {
  openQuickResult,
  quickDeviceLookup,
  quickResultHint,
  quickResultTitle,
  type QuickDeviceHit,
} from '../../legacy-toolbox/js/lib/devices/quick-search.js';
import {
  NotificationEngine,
  type LegacyNotificationItem,
} from '../../legacy-toolbox/js/lib/notifications.js';
import { popBack } from '../../legacy-toolbox/js/lib/back-stack.js';
import { toolsAccepting } from '../../legacy-toolbox/js/registry/index.js';

export interface StandardShellProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

const AboutPage = lazy(() => import('../about/AboutPage'));

type StandardTab = 'home' | 'tools' | 'files' | 'assistant' | 'settings' | 'app';
type ToolsSubTab = 'my-tools' | 'store';
type StoreCatalogKind = 'tools' | 'plugins';

interface WidgetMeta {
  id: StandardWidgetId;
  title: string;
  icon: IconName;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
}

const ALL_WIDGETS: WidgetMeta[] = [
  { id: 'clock', title: 'Clock', icon: 'sun', sizes: ['1x1', '2x1'], defaultSize: '2x1' },
  { id: 'files', title: 'Files', icon: 'folder', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
  { id: 'notes', title: 'Notes', icon: 'edit', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
  { id: 'assistant', title: 'Assistant', icon: 'assistant', sizes: ['1x1', '2x1'], defaultSize: '2x1' },
  { id: 'recent', title: 'Recent', icon: 'apps', sizes: ['1x1', '2x1', '2x2'], defaultSize: '2x1' },
  { id: 'calendar', title: 'Calendar', icon: 'clipboard', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
  { id: 'mind', title: 'Mind', icon: 'layers', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
];

const WIDGET_META_MAP = new Map<StandardWidgetId, WidgetMeta>(
  ALL_WIDGETS.map((w) => [w.id, w]),
);

const PRIMARY_TABS: Array<{ id: 'home' | 'tools' | 'files'; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tools', label: 'Tools' },
  { id: 'files', label: 'Files' },
];

const NON_TOOL_APP_IDS = new Set<string>([
  'com.toolbox.settings',
  'com.toolbox.monitor',
  'com.toolbox.apps',
  'com.toolbox.studio',
  'com.toolbox.environments',
  'com.toolbox.files',
  'com.toolbox.terminal',
]);

const STORE_CATEGORIES = [
  'all',
  'productivity',
  'development',
  'files',
  'media',
  'communication',
  'utilities',
  'experiments',
] as const;

function rowsForSize(size: WidgetSize): number {
  if (size === '2x2') return 4;
  if (size === '2x1') return 3;
  return 2;
}

function scoreCommandMatch(app: AppManifest, q: string): number {
  const name = app.name.toLowerCase();
  const short = (app.shortName || '').toLowerCase();
  const desc = (app.description || '').toLowerCase();

  if (name === q || short === q) return 1000;
  if (name.startsWith(q)) return 750;
  if (short.startsWith(q)) return 680;

  const nameWords = name.split(/[\s\-_/&]+/);
  if (nameWords.some((w) => w.startsWith(q))) return 460;

  const shortWords = short.split(/[\s\-_/&]+/);
  if (shortWords.some((w) => w.startsWith(q))) return 400;

  if (q.length >= 2 && name.includes(q)) return 240;
  if (q.length >= 2 && short.includes(q)) return 200;

  if (q.length >= 3) {
    const descWords = desc.split(/[\s\-_/&,.;:]+/);
    if (descWords.some((w) => w.startsWith(q))) return 110;
    if (desc.includes(q)) return 60;
  }
  return 0;
}

interface SmartPasteSuggestion {
  kindLabel: string;
  preview: string;
  tools: Array<{ legacyId: string; appId: string; name: string }>;
}

function detectSmartPaste(raw: string): SmartPasteSuggestion | null {
  const text = raw.trim();
  if (text.length < 8 || text.length > 200_000) return null;

  const build = (kindLabel: string, ids: string[]): SmartPasteSuggestion | null => {
    const seen = new Set<string>();
    const tools: Array<{ legacyId: string; appId: string; name: string }> = [];
    for (const id of ids) {
      if (seen.has(id) || !canAccessLegacyTool(id)) continue;
      const appId = resolveLegacyToolAppId(id);
      if (!appId) continue;
      seen.add(id);
      const accepting = toolsAccepting(kindLabel.toLowerCase()).find((t) => t.id === id);
      const label = accepting?.name || id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      tools.push({ legacyId: id, appId, name: label });
    }
    return tools.length > 0
      ? { kindLabel, preview: text.slice(0, 72).replace(/\s+/g, ' '), tools: tools.slice(0, 4) }
      : null;
  };

  if (/^eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/.test(text)) {
    return build('JWT Token', ['jwt-decoder', 'json-tools']);
  }
  if (/^-----BEGIN [A-Z0-9 ]+-----/.test(text)) {
    return build('Certificate / Key', ['cert-decoder', 'hash-generator']);
  }
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try {
      JSON.parse(text);
      return build('JSON', ['json-tools', 'text-diff', 'string-escaper']);
    } catch {
      /* not valid json */
    }
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2 && lines.every((l) => l.includes(','))) {
    const firstCols = lines[0]!.split(',').length;
    if (firstCols >= 2 && lines.slice(1, 5).every((l) => l.split(',').length === firstCols)) {
      return build('CSV', ['json-tools', 'ledger', 'data-bot']);
    }
  }
  if (/^(?:SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|CREATE\s+TABLE)\b/i.test(text)) {
    return build('SQL', ['json-tools', 'code-playground']);
  }
  return null;
}

export function StandardShell({ kernel, runtime }: StandardShellProps) {
  useEffect(() => {
    installLegacyShellParity();
  }, []);
  const settings = useStore(kernel.settings.store);
  const resolvedTheme = useStore(kernel.settings.resolvedThemeStore);
  const installedApps = useStore(runtime.registry.store);
  const marketplaceState = useStore(runtime.marketplace.store);
  const recentAppIds = useStore(runtime.recentAppIdsStore);
  const instances = useStore(runtime.instancesStore);
  const auth = useStore(kernel.auth.store);

  const [tab, setTab] = useState<StandardTab>(settings.standardStartPage);
  const [returnTab, setReturnTab] = useState<'home' | 'tools' | 'files'>('tools');
  const [toolsSubTab, setToolsSubTab] = useState<ToolsSubTab>('my-tools');
  const [storeCatalogKind, setStoreCatalogKind] = useState<StoreCatalogKind>('tools');
  const [toolsCategory, setToolsCategory] = useState<string>('all');
  const [storeCategory, setStoreCategory] = useState<string>('all');
  const [storeSort, setStoreSort] = useState<'name' | 'installed' | 'category'>('name');
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [toolsFilter, setToolsFilter] = useState('');
  const [storeBusyId, setStoreBusyId] = useState<string | null>(null);
  const [storeFeedback, setStoreFeedback] = useState<string | null>(null);
  const [storeToast, setStoreToast] = useState<{ appId: string; name: string } | null>(null);
  const storeToastTimerRef = useRef<number | null>(null);

  // Profile dropdown + inline sign-in form
  const [profileOpen, setProfileOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const aboutPresence = usePresence(aboutOpen, 340);
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [signInBusy, setSignInBusy] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const profileWrapRef = useRef<HTMLDivElement>(null);

  // Notifications popover (synced with legacy NotificationEngine, broadcasts, reminders, messages)
  const [notifOpen, setNotifOpen] = useState(false);
  const [legacyNotifs, setLegacyNotifs] = useState<LegacyNotificationItem[]>([]);
  const notifWrapRef = useRef<HTMLDivElement>(null);
  const notifPresence = usePresence(notifOpen, 220);
  const profilePresence = usePresence(profileOpen, 220);

  // Catalog visibility reactivity (admin tool grants + responsive phone gating)
  const [adminAccessRev, setAdminAccessRev] = useState(0);
  const [isPhoneViewport, setIsPhoneViewport] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth <= 768,
  );

  // Command bar popover state + Device Quick-Search + Smart Paste
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [deviceHit, setDeviceHit] = useState<QuickDeviceHit | null>(null);
  const [smartPaste, setSmartPaste] = useState<SmartPasteSuggestion | null>(null);
  const cmdWrapRef = useRef<HTMLDivElement>(null);
  const cmdInputRef = useRef<HTMLInputElement>(null);
  const toolsFilterRef = useRef<HTMLInputElement>(null);

  // Live data for widgets
  const [now, setNow] = useState(() => new Date());
  const [homeEntries, setHomeEntries] = useState<VfsStat[]>([]);
  const [realNotes, setRealNotes] = useState<LegacyNote[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<LegacyCalendarEvent[]>([]);
  const [mindFacts, setMindFacts] = useState<Array<{ id: string; label: string; kind: string }>>([]);
  const [birthdayDismissed, setBirthdayDismissed] = useState(false);
  const [installBannerHidden, setInstallBannerHidden] = useState<boolean>(() => {
    try {
      if (isWebApp()) return true;
      const until = Number(localStorage.getItem('toolbox_install_banner_until') || 0);
      return Date.now() < until;
    } catch {
      return false;
    }
  });

  // Mobile swipe gesture tracking
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const isSignedIn = auth.status === 'authenticated';

  useEffect(() => {
    const onAdminChange = () => setAdminAccessRev((v) => v + 1);
    const onResize = () => setIsPhoneViewport(window.innerWidth <= 768);
    window.addEventListener('toolbox:admin-access', onAdminChange);
    window.addEventListener('toolbox:authchange', onAdminChange);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('toolbox:admin-access', onAdminChange);
      window.removeEventListener('toolbox:authchange', onAdminChange);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const apps = useMemo<AppManifest[]>(() => {
    void adminAccessRev;
    return Object.values(installedApps)
      .filter(
        (rec) =>
          rec.enabled &&
          !NON_TOOL_APP_IDS.has(rec.manifest.id) &&
          isLegacyToolListedInDirectory(rec.manifest.id, {
            mobile: isPhoneViewport,
            signedIn: isSignedIn,
          }),
      )
      .map((rec) => rec.manifest)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [installedApps, adminAccessRev, isPhoneViewport, isSignedIn]);

  const searchableApps = useMemo<AppManifest[]>(() => {
    void adminAccessRev;
    return Object.values(installedApps)
      .filter(
        (rec) =>
          rec.enabled &&
          !NON_TOOL_APP_IDS.has(rec.manifest.id) &&
          isLegacyToolListedInDirectory(rec.manifest.id, {
            mobile: isPhoneViewport,
            signedIn: isSignedIn,
            includeContextual: true,
          }),
      )
      .map((rec) => rec.manifest)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [installedApps, adminAccessRev, isPhoneViewport, isSignedIn]);

  const myToolsCategories = useMemo(() => {
    const cats = new Set<string>(['all']);
    for (const app of apps) {
      if (app.category) cats.add(app.category.toLowerCase());
    }
    return Array.from(cats);
  }, [apps]);

  const storeListings = useMemo<MarketplaceListing[]>(() => {
    void adminAccessRev;
    return Object.values(marketplaceState.listings)
      .filter((listing) =>
        isLegacyToolListedInDirectory(listing.appId, {
          mobile: isPhoneViewport,
          signedIn: isSignedIn,
        }),
      )
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }, [marketplaceState.listings, adminAccessRev, isPhoneViewport, isSignedIn]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadHomeEntries = async () => {
      try {
        const entries = await kernel.vfs.readdir('/home');
        if (mounted) {
          setHomeEntries(
            entries
              .filter((e) => !e.name.startsWith('.'))
              .sort((a, b) => b.updatedAt - a.updatedAt),
          );
        }
      } catch {
        /* ignore */
      }
    };
    void loadHomeEntries();
    const loadLifeWidgets = () => {
      try {
        const notes = readNotes()
          .filter((n) => !n.trashed)
          .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
        if (mounted) setRealNotes(notes);
      } catch {
        /* ignore */
      }
      try {
        const today = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
        const events = loadEvents()
          .filter((e) => e.date >= todayKey)
          .sort((a, b) => `${a.date}${a.startTime || ''}`.localeCompare(`${b.date}${b.startTime || ''}`));
        if (mounted) setUpcomingEvents(events);
      } catch {
        /* ignore */
      }
      try {
        const graph = readMind();
        const explicit = (graph?.entities || [])
          .filter((e) => {
            const source = typeof e.source === 'string' ? e.source.toLowerCase() : '';
            if (e.inferred === true || source === 'inferred') return false;
            const label = String(e.name || e.label || e.title || '').trim();
            return label.length > 0;
          })
          .slice(0, 8)
          .map((e, idx) => ({
            id: String(e.id || idx),
            label: String(e.name || e.label || e.title || '').trim(),
            kind: String(e.type || e.kind || 'Memory'),
          }));
        if (mounted) setMindFacts(explicit);
      } catch {
        /* ignore */
      }
    };
    loadLifeWidgets();
    const off = kernel.bus.on('vfs:change', () => void loadHomeEntries());
    window.addEventListener('storage', loadLifeWidgets);
    window.addEventListener('toolbox:notes-changed', loadLifeWidgets);
    window.addEventListener('toolbox:calendarchange', loadLifeWidgets);
    window.addEventListener('toolbox:mindchange', loadLifeWidgets);
    return () => {
      mounted = false;
      off();
      window.removeEventListener('storage', loadLifeWidgets);
      window.removeEventListener('toolbox:notes-changed', loadLifeWidgets);
      window.removeEventListener('toolbox:calendarchange', loadLifeWidgets);
      window.removeEventListener('toolbox:mindchange', loadLifeWidgets);
    };
  }, [kernel]);

  // Live Notifications sync (legacy NotificationEngine + broadcasts + reminders + messages)
  useEffect(() => {
    let alive = true;
    const refreshNotifs = () => {
      void NotificationEngine.getNotifications()
        .then((items) => {
          if (alive) setLegacyNotifs(Array.isArray(items) ? items : []);
        })
        .catch(() => {});
    };
    refreshNotifs();
    window.addEventListener('toolbox:notifications-updated', refreshNotifs);
    window.addEventListener('toolbox:authchange', refreshNotifs);
    window.addEventListener('storage', refreshNotifs);
    return () => {
      alive = false;
      window.removeEventListener('toolbox:notifications-updated', refreshNotifs);
      window.removeEventListener('toolbox:authchange', refreshNotifs);
      window.removeEventListener('storage', refreshNotifs);
    };
  }, []);

  // Close notifications dropdown on outside pointer or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifWrapRef.current && !notifWrapRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  // Close profile dropdown on outside pointer or Escape
  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profileWrapRef.current && !profileWrapRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [profileOpen]);

  const openEmbeddedApp = useCallback(
    async (
      appId: string,
      targetTab: StandardTab = 'app',
      launchArgs?: Record<string, unknown>,
      fromTab?: 'home' | 'tools' | 'files',
    ) => {
      if (fromTab) setReturnTab(fromTab);
      else if (tab === 'home' || tab === 'tools' || tab === 'files') setReturnTab(tab);
      setProfileOpen(false);
      setNotifOpen(false);
      setStoreToast(null);
      if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }
      // Phone gating: Code Playground uses an Assistant-first experience on phones
      let resolvedAppId = appId;
      let resolvedTab = targetTab;
      if (isPhoneViewport && appId === 'dev.madselkie.code-playground') {
        resolvedAppId = 'com.toolbox.assistant';
        resolvedTab = 'assistant';
      }
      setTab(resolvedTab);
      setActiveAppId(resolvedAppId);
      void preloadLegacyTool(resolvedAppId);
      const existing = Object.values(runtime.instancesStore.getState()).find(
        (inst) => inst.appId === resolvedAppId && inst.status !== 'crashed',
      );
      if (existing && !launchArgs) {
        setActiveInstanceId(existing.instanceId);
        return;
      }
      try {
        const inst = await runtime.launchApp(resolvedAppId, launchArgs);
        setActiveInstanceId(inst.instanceId);
      } catch {
        setActiveInstanceId(null);
      }
    },
    [runtime, tab, isPhoneViewport],
  );

  // If user configured Assistant as start page, open it cleanly on mount
  useEffect(() => {
    if (settings.standardStartPage === 'assistant' && !activeInstanceId && tab === 'assistant') {
      void openEmbeddedApp('com.toolbox.assistant', 'assistant', undefined, 'home');
    }
  }, [settings.standardStartPage, activeInstanceId, tab, openEmbeddedApp]);

  // Route newly launched apps (e.g., Files -> Open / Open With -> Text Editor or Code Editor) into StandardShell viewport
  const knownInstanceIdsRef = useRef<Set<string>>(new Set(Object.keys(runtime.instancesStore.getState())));
  useEffect(() => {
    const known = knownInstanceIdsRef.current;
    const allIds = Object.keys(instances);
    const newlyCreated = allIds.filter((id) => !known.has(id));
    for (const id of allIds) known.add(id);
    // Prune closed instance IDs
    for (const id of [...known]) {
      if (!instances[id]) known.delete(id);
    }
    if (newlyCreated.length === 0) return;
    const latest = instances[newlyCreated[newlyCreated.length - 1]!];
    if (!latest || latest.status === 'crashed' || latest.instanceId === activeInstanceId) return;
    if (latest.appId === 'com.toolbox.files') {
      setTab('files');
      setActiveAppId(latest.appId);
      setActiveInstanceId(latest.instanceId);
    } else if (latest.appId === 'com.toolbox.assistant') {
      setTab('assistant');
      setActiveAppId(latest.appId);
      setActiveInstanceId(latest.instanceId);
    } else if (latest.appId === 'com.toolbox.settings') {
      setTab('settings');
      setActiveAppId(latest.appId);
      setActiveInstanceId(latest.instanceId);
    } else {
      if (tab === 'home' || tab === 'tools' || tab === 'files') setReturnTab(tab);
      setTab('app');
      setActiveAppId(latest.appId);
      setActiveInstanceId(latest.instanceId);
    }
  }, [instances, activeInstanceId, tab]);

  // Route legacy hash navigation (#pdf-editor, #json-formatter, #files, #assistant, #settings, #account, #home, #tools) & cross-tool events into StandardShell
  useEffect(() => {
    return subscribeLegacyNavigation((req) => {
      if (req.kind === 'home') {
        setTab('home');
      } else if (req.kind === 'tools') {
        setTab('tools');
      } else if (req.kind === 'files') {
        void openEmbeddedApp('com.toolbox.files', 'files', req.args);
      } else if (req.kind === 'assistant') {
        void openEmbeddedApp('com.toolbox.assistant', 'assistant', req.args);
      } else if (req.kind === 'settings' || req.kind === 'account') {
        void openEmbeddedApp('com.toolbox.settings', 'settings', req.args);
      } else if (req.kind === 'tool' && req.appId) {
        const appId = req.appId;
        void (async () => {
          if (!runtime.registry.store.getState()[appId]) {
            const listing = runtime.marketplace.store.getState().listings[appId];
            if (listing) {
              await runtime.installPackage(listing.manifest, listing.source).catch(() => {});
            }
          }
          await openEmbeddedApp(appId, 'app', req.args);
        })();
      }
    });
  }, [openEmbeddedApp, runtime]);

      // Warm the mini Assistant chunk so the first Ctrl/Cmd+K is instant
      useEffect(() => {
        const id = window.setTimeout(preloadMiniAssistant, 1200);
        return () => window.clearTimeout(id);
      }, []);

      // Global Keyboard Shortcuts & Smart Paste (matching main's shell blueprint)
      useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
          if (aboutOpen) {
            if (e.key === 'Escape') {
              e.preventDefault();
              setAboutOpen(false);
            }
            return;
          }
          const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target?.closest?.(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor',
        ),
      );

      // Ctrl/Cmd + K (context-aware Assistant shortcut, shared with Desktop shell)
      if (handleAssistantShortcut(e, target, { assistantTabActive: tab === 'assistant' })) return;

          // Ctrl/Cmd + / -> Settings
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '/') {
        e.preventDefault();
        void openEmbeddedApp('com.toolbox.settings', 'settings');
        return;
      }

      // `/` focuses Home search or Tools filter when not typing
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/' && !inEditable) {
        if (tab === 'home' && cmdInputRef.current) {
          e.preventDefault();
          cmdInputRef.current.focus();
          setSearchOpen(true);
          return;
        }
        if (tab === 'tools' && toolsFilterRef.current) {
          e.preventDefault();
          toolsFilterRef.current.focus();
          return;
        }
      }

      // Escape: close popovers -> popBack() -> leave active tool
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (profileOpen) {
          setProfileOpen(false);
          return;
        }
        if (notifOpen) {
          setNotifOpen(false);
          return;
        }
        if (smartPaste) {
          setSmartPaste(null);
          return;
        }
        if (popBack()) {
          e.preventDefault();
          return;
        }
        if (
          !inEditable &&
          (tab === 'app' || tab === 'assistant' || tab === 'settings') &&
          !document.querySelector(
            '.custom-dialog-backdrop, .fv, .mu-pop, .ia-modal-backdrop, .finder-context-menu, [role="dialog"]',
          )
        ) {
          e.preventDefault();
          setTab(returnTab);
        }
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target?.closest?.(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor',
        ),
      );
      const isHomeCmd = target === cmdInputRef.current;
      if (inEditable && !isHomeCmd) return;
      if (tab === 'app' || tab === 'assistant' || tab === 'files' || tab === 'settings') return;
      const text = e.clipboardData?.getData('text/plain') || '';
      const suggestion = detectSmartPaste(text);
      if (suggestion) {
        setSmartPaste(suggestion);
        setSearchOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('paste', onPaste);
    };
      }, [tab, returnTab, profileOpen, notifOpen, smartPaste, openEmbeddedApp, aboutOpen]);

      // Other surfaces (e.g. Settings > About) can ask for the About page.
      useEffect(() => {
        const onOpenAbout = () => setAboutOpen(true);
        window.addEventListener('tb:open-about', onOpenAbout);
        return () => window.removeEventListener('tb:open-about', onOpenAbout);
      }, []);

  // Close command popover on outside pointer
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (cmdWrapRef.current && !cmdWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [searchOpen]);

  const widgetItems = settings.standardWidgetItems;

  const timeString = useMemo(
    () =>
      now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: !settings.clock24h,
      }),
    [now, settings.clock24h],
  );

  const dateString = useMemo(
    () => now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    [now],
  );

  const noteEntries = useMemo(
    () =>
      homeEntries.filter(
        (e) =>
          e.kind === 'file' &&
          /\.(md|txt|note)$/i.test(e.name),
      ),
    [homeEntries],
  );

  const recentApps = useMemo(() => {
    const out: AppManifest[] = [];
    for (const id of recentAppIds) {
      if (NON_TOOL_APP_IDS.has(id)) continue;
      const rec = installedApps[id];
      if (rec?.enabled) out.push(rec.manifest);
    }
    return out;
  }, [recentAppIds, installedApps]);

  const commandMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchableApps
      .map((app) => ({ app, score: scoreCommandMatch(app, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.app.name.localeCompare(b.app.name))
      .slice(0, 6)
      .map((entry) => entry.app);
  }, [searchableApps, searchQuery]);

  // Live Device Quick-Search ("18 pro vs s23 plus", "rtx 5090 vs 4090")
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setDeviceHit(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void quickDeviceLookup(q)
        .then((hit) => {
          if (alive) setDeviceHit(hit);
        })
        .catch(() => {
          if (alive) setDeviceHit(null);
        });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery, deviceHit]);

  const unreadNotifCount = useMemo(
    () => legacyNotifs.filter((n) => !n.read).length,
    [legacyNotifs],
  );

  const isBirthdayToday = useMemo(() => isToolboxBirthday(now), [now]);

  const filteredMyTools = useMemo(() => {
    const q = toolsFilter.trim().toLowerCase();
    return apps.filter((a) => {
      if (toolsCategory !== 'all' && (a.category || '').toLowerCase() !== toolsCategory) {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.shortName.toLowerCase().includes(q) ||
        (a.description || '').toLowerCase().includes(q)
      );
    });
  }, [apps, toolsFilter, toolsCategory]);

  const filteredStoreListings = useMemo(() => {
    const q = toolsFilter.trim().toLowerCase();
    const filtered = storeListings.filter((item) => {
      if (
        storeCategory !== 'all' &&
        (item.manifest.category || '').toLowerCase() !== storeCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.manifest.name.toLowerCase().includes(q) ||
        item.manifest.shortName.toLowerCase().includes(q) ||
        (item.manifest.description || '').toLowerCase().includes(q) ||
        item.manifest.developer.name.toLowerCase().includes(q)
      );
    });
    if (q) {
      return [...filtered].sort((a, b) => {
        const diff = scoreCommandMatch(b.manifest, q) - scoreCommandMatch(a.manifest, q);
        if (diff !== 0) return diff;
        return a.manifest.name.localeCompare(b.manifest.name);
      });
    }
    return [...filtered].sort((a, b) => {
      if (storeSort === 'installed') {
        const ai = installedApps[a.appId] ? 0 : 1;
        const bi = installedApps[b.appId] ? 0 : 1;
        if (ai !== bi) return ai - bi;
      } else if (storeSort === 'category') {
        const ac = (a.manifest.category || 'utilities').localeCompare(
          b.manifest.category || 'utilities',
        );
        if (ac !== 0) return ac;
      }
      return a.manifest.name.localeCompare(b.manifest.name);
    });
  }, [storeListings, toolsFilter, storeCategory, storeSort, installedApps]);

  const storeInstalledCount = useMemo(
    () => storeListings.filter((item) => Boolean(installedApps[item.appId])).length,
    [storeListings, installedApps],
  );

  const featuredStoreListings = useMemo(() => {
    const preferredNames = [
      'code playground',
      'music studio',
      'vector editor',
      'maps',
      'notes',
      'video editor',
    ];
    const picked: MarketplaceListing[] = [];
    for (const target of preferredNames) {
      const match = storeListings.find(
        (l) =>
          l.manifest.name.toLowerCase() === target ||
          l.manifest.shortName.toLowerCase() === target,
      );
      if (match && !picked.some((p) => p.appId === match.appId)) picked.push(match);
      if (picked.length === 3) break;
    }
    if (picked.length < 3) {
      for (const l of storeListings) {
        if (!picked.some((p) => p.appId === l.appId)) picked.push(l);
        if (picked.length === 3) break;
      }
    }
    return picked;
  }, [storeListings]);

  const pluginCatalogCount = runtime.plugins.listCatalog().length;

  const activeManifest = activeAppId ? installedApps[activeAppId]?.manifest : null;
  const activeInstance = activeInstanceId ? instances[activeInstanceId] : null;
  const displayName =
    settings.displayName || auth.user?.displayName || auth.user?.email?.split('@')[0] || 'Guest';

  const userInitials = useMemo(() => {
    const raw = settings.displayName || auth.user?.displayName || auth.user?.email || 'Guest';
    const parts = raw.trim().split(/[\s@._-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
    return raw.slice(0, 2).toUpperCase();
  }, [settings.displayName, auth.user]);

  const primaryIndex = useMemo(() => {
    if (tab === 'home') return 0;
    if (tab === 'files') return 2;
    return 1; // tools or open app
  }, [tab]);

  const isInFullApp = tab === 'app' || tab === 'assistant' || tab === 'settings';

  const handlePrimaryNav = useCallback(
    (target: 'home' | 'tools' | 'files') => {
      setProfileOpen(false);
      if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }
      if (target === 'files') {
        void openEmbeddedApp('com.toolbox.files', 'files', undefined, 'files');
      } else {
        setTab(target);
      }
    },
    [openEmbeddedApp],
  );

  const openDeviceHit = useCallback(
    (hit: QuickDeviceHit) => {
      setSearchOpen(false);
      setSearchQuery('');
      setDeviceHit(null);
      setSmartPaste(null);
      try {
        openQuickResult(hit);
      } catch {
        const devAppId = resolveLegacyToolAppId('tech-device-comparisons');
        if (devAppId) void openEmbeddedApp(devAppId, 'app', undefined, 'home');
      }
    },
    [openEmbeddedApp],
  );

  const handleCommandSubmit = useCallback(() => {
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setSmartPaste(null);
    if (!trimmed) {
      void openEmbeddedApp('com.toolbox.assistant', 'assistant', undefined, 'home');
      return;
    }
    // Blueprint 2B: Enter opens confident Device / "A vs B" lookup directly in Device Comparisons
    if (deviceHit) {
      openDeviceHit(deviceHit);
      return;
    }
    const chosen = commandMatches[activeMatchIdx];
    if (
      chosen &&
      activeMatchIdx < commandMatches.length &&
      (chosen.name.toLowerCase() === trimmed.toLowerCase() ||
        chosen.shortName.toLowerCase() === trimmed.toLowerCase())
    ) {
      void openEmbeddedApp(chosen.id, 'app', undefined, 'home');
      setSearchQuery('');
      return;
    }
    void openEmbeddedApp('com.toolbox.assistant', 'assistant', { prompt: trimmed }, 'home');
    setSearchQuery('');
  }, [searchQuery, deviceHit, openDeviceHit, commandMatches, activeMatchIdx, openEmbeddedApp]);

  const handleCommandKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      const trimmed = searchQuery.trim();
      const deviceOffset = deviceHit ? 1 : 0;
      const totalOptions = trimmed ? deviceOffset + commandMatches.length + 1 : 0; // +1 for "Ask Assistant" row
      if (e.key === 'Escape') {
        if (searchOpen || smartPaste) {
          e.preventDefault();
          setSearchOpen(false);
          setSmartPaste(null);
        } else if (searchQuery) {
          e.preventDefault();
          setSearchQuery('');
        }
        return;
      }
      if (e.key === 'ArrowDown' && totalOptions > 0) {
        e.preventDefault();
        setSearchOpen(true);
        setActiveMatchIdx((idx) => (idx + 1) % totalOptions);
        return;
      }
      if (e.key === 'ArrowUp' && totalOptions > 0) {
        e.preventDefault();
        setSearchOpen(true);
        setActiveMatchIdx((idx) => (idx - 1 + totalOptions) % totalOptions);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        // Blueprint 2B: Ctrl/Cmd+Enter opens the first suggested tool (or device match)
        if (e.ctrlKey || e.metaKey) {
          if (deviceHit) {
            openDeviceHit(deviceHit);
            return;
          }
          if (commandMatches[0]) {
            setSearchOpen(false);
            setSearchQuery('');
            void openEmbeddedApp(commandMatches[0].id, 'app', undefined, 'home');
            return;
          }
        }
        if (searchOpen && trimmed) {
          if (deviceHit && activeMatchIdx === 0) {
            openDeviceHit(deviceHit);
            return;
          }
          const toolIdx = activeMatchIdx - deviceOffset;
          if (toolIdx >= 0 && toolIdx < commandMatches.length) {
            const picked = commandMatches[toolIdx];
            if (picked) {
              setSearchOpen(false);
              setSearchQuery('');
              void openEmbeddedApp(picked.id, 'app', undefined, 'home');
              return;
            }
          }
        }
        handleCommandSubmit();
      }
    },
    [
      searchQuery,
      deviceHit,
      openDeviceHit,
      smartPaste,
      commandMatches,
      searchOpen,
      activeMatchIdx,
      openEmbeddedApp,
      handleCommandSubmit,
    ],
  );

  const handleProfileSignIn = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!signInEmail.trim() || !signInPassword) {
        setSignInError('Enter your email and password.');
        return;
      }
      setSignInBusy(true);
      setSignInError(null);
      try {
        const session = await kernel.auth.signInWithPassword(signInEmail.trim(), signInPassword);
        if (session) {
          kernel.entitlements.setAuthenticatedUser(session.userId, { email: session.email });
          setSignInPassword('');
          setProfileOpen(false);
        }
      } catch (err) {
        setSignInError(err instanceof Error ? err.message : 'Unable to sign in.');
      } finally {
        setSignInBusy(false);
      }
    },
    [kernel.auth, kernel.entitlements, signInEmail, signInPassword],
  );

  const handleInstallListing = useCallback(
    async (listing: MarketplaceListing) => {
      setStoreBusyId(listing.appId);
      setStoreFeedback(null);
      try {
        await Promise.all([
          runtime.installPackage(listing.manifest, listing.source),
          preloadLegacyTool(listing.appId),
        ]);
        runtime.marketplace.recordDownload(listing.appId);
        setStoreToast({ appId: listing.appId, name: listing.manifest.name });
        if (storeToastTimerRef.current) window.clearTimeout(storeToastTimerRef.current);
        storeToastTimerRef.current = window.setTimeout(() => {
          setStoreToast(null);
        }, 7000);
      } catch (err) {
        setStoreFeedback(err instanceof Error ? err.message : 'Installation failed.');
      } finally {
        setStoreBusyId(null);
      }
    },
    [runtime],
  );

  useEffect(() => {
    return () => {
      if (storeToastTimerRef.current) window.clearTimeout(storeToastTimerRef.current);
    };
  }, []);

  const handleUninstallApp = useCallback(
    async (appId: string, name: string) => {
      setStoreBusyId(appId);
      setStoreFeedback(null);
      try {
        await runtime.uninstallApp(appId);
        setStoreFeedback(`Uninstalled ${name}`);
      } catch (err) {
        setStoreFeedback(err instanceof Error ? err.message : 'Uninstall failed.');
      } finally {
        setStoreBusyId(null);
      }
    },
    [runtime],
  );

  // Mobile swipe navigation between Home <-> Tools <-> Files
  const handleTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (!settings.swipeGestures || isInFullApp) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [data-no-swipe]')) return;
      const touch = e.touches[0];
      if (!touch) return;
      touchStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
    },
    [settings.swipeGestures, isInFullApp],
  );

  const handleTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || !settings.swipeGestures || isInFullApp) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const dt = Date.now() - start.t;
      if (dt > 550 || Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
      const order: Array<'home' | 'tools' | 'files'> = ['home', 'tools', 'files'];
      const curIdx = order.indexOf(tab === 'home' || tab === 'tools' || tab === 'files' ? tab : 'tools');
      const nextIdx = dx < 0 ? curIdx + 1 : curIdx - 1;
      if (nextIdx >= 0 && nextIdx < order.length) {
        handlePrimaryNav(order[nextIdx]!);
      }
    },
    [settings.swipeGestures, isInFullApp, tab, handlePrimaryNav],
  );

  const shellClasses = [
    'tb-std-shell',
    settings.standardSurfaceStyle === 'flat' ? 'is-flat' : '',
    settings.standardDensity === 'compact' ? 'is-compact' : '',
    isInFullApp ? 'is-in-tool' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const currentAppTitle =
    tab === 'assistant'
      ? 'Assistant'
      : tab === 'settings'
        ? 'Settings'
        : activeManifest?.name || 'Application';

  return (
    <div
      className={shellClasses}
      data-environment="standard"
      onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <BirthdayBanner />
          <header className="tb-std-header">
        <div className="tb-std-header-left">
          {isInFullApp ? (
            <button
              type="button"
              className="tb-std-back-btn"
              onClick={() => handlePrimaryNav(returnTab)}
              aria-label={`Back to ${returnTab}`}
            >
              <Icon name="arrowLeft" size={15} />
              <span>{returnTab === 'home' ? 'Home' : returnTab === 'files' ? 'Files' : 'Tools'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="tb-std-brand"
              onClick={() => handlePrimaryNav('home')}
            >
              <Icon name="toolbox" size={17} />
              <span>Toolbox</span>
            </button>
          )}
        </div>

        <nav className="tb-std-nav" aria-label="Primary navigation">
          {PRIMARY_TABS.map((item) => {
            const active =
              (item.id === 'home' && tab === 'home') ||
              (item.id === 'tools' && (tab === 'tools' || tab === 'app')) ||
              (item.id === 'files' && tab === 'files');
            return (
              <button
                key={item.id}
                type="button"
                className={`tb-std-nav-btn ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => handlePrimaryNav(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="tb-std-actions">
          <button
            type="button"
            className="tb-std-icon-btn tb-std-theme-btn"
            aria-label={
              resolvedTheme === 'dark' ? 'Switch to Light appearance' : 'Switch to Dark appearance'
            }
            title="Switch theme"
            onClick={() => kernel.settings.toggleTheme()}
          >
            <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={14} />
          </button>

          <div className="tb-std-notif-wrap" ref={notifWrapRef}>
            <button
              id="header-notif-btn"
              type="button"
              className={`tb-std-icon-btn tb-std-notif-btn ${notifOpen ? 'is-open' : ''}`}
              aria-label="Notifications"
              aria-haspopup="dialog"
              aria-expanded={notifOpen}
              title="Notifications"
              onClick={() => {
                setProfileOpen(false);
                setNotifOpen((v) => !v);
              }}
            >
              <Icon name="bell" size={14} />
              {unreadNotifCount > 0 ? (
                <span className="tb-std-notif-badge" aria-label={`${unreadNotifCount} unread`}>
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              ) : null}
            </button>

                {notifPresence.mounted ? (
                  <div
                    className={`tb-std-notif-menu ${notifPresence.closing ? 'is-closing' : ''}`}
                    role="dialog"
                    aria-label="Notifications"
              >
                <div className="tb-std-notif-head">
                  <strong>Notifications</strong>
                  <div className="tb-std-notif-head-actions">
                    {unreadNotifCount > 0 ? (
                      <button
                        type="button"
                        className="tb-std-notif-link"
                        onClick={() => {
                          void NotificationEngine.markAllAsRead().then(() =>
                            NotificationEngine.getNotifications().then(setLegacyNotifs),
                          );
                        }}
                      >
                        Mark all read
                      </button>
                    ) : null}
                    {legacyNotifs.length > 0 ? (
                      <button
                        type="button"
                        className="tb-std-notif-link"
                        onClick={() => {
                          void NotificationEngine.clearAll().then(() => setLegacyNotifs([]));
                        }}
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
                {legacyNotifs.length === 0 ? (
                  <div className="tb-std-notif-empty">No notifications yet.</div>
                ) : (
                  <div className="tb-std-notif-list">
                    {legacyNotifs.slice(0, 25).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`tb-std-notif-item ${item.read ? '' : 'is-unread'}`}
                        onClick={() => {
                          void NotificationEngine.markAsRead(item.id).then(() =>
                            NotificationEngine.getNotifications().then(setLegacyNotifs),
                          );
                          setNotifOpen(false);
                          if (item.link?.startsWith('#')) {
                            window.location.hash = item.link;
                          } else if (item.link) {
                            window.open(item.link, '_blank', 'noopener,noreferrer');
                          }
                        }}
                      >
                        <div className="tb-std-notif-item-title">
                          {!item.read ? <span className="tb-std-notif-dot" aria-hidden="true" /> : null}
                          <span>{item.title}</span>
                        </div>
                        {item.message ? (
                          <div className="tb-std-notif-item-body">{item.message}</div>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="tb-std-profile-wrap" ref={profileWrapRef}>
            <button
              type="button"
              className={`tb-std-profile-trigger ${profileOpen ? 'is-open' : ''}`}
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              onClick={() => {
                setSignInError(null);
                setProfileOpen((v) => !v);
              }}
            >
              <span className="tb-std-avatar-badge">
                {auth.status === 'authenticated' ? (
                  userInitials
                ) : (
                  <Icon name="user" size={13} />
                )}
              </span>
            </button>

                {profilePresence.mounted ? (
                  <div
                    className={`tb-std-profile-menu ${profilePresence.closing ? 'is-closing' : ''}`}
                role="dialog"
                aria-label={auth.status === 'authenticated' ? 'Profile menu' : 'Sign in menu'}
              >
                {auth.status === 'authenticated' && auth.user ? (
                  <div className="tb-std-profile-card">
                    <div className="tb-std-profile-head">
                      <span className="tb-std-profile-avatar-lg">{userInitials}</span>
                      <div className="tb-std-profile-meta">
                        <strong>{displayName}</strong>
                        {settings.username ? (
                          <span className="tb-std-profile-handle">@{settings.username}</span>
                        ) : null}
                        <span className="tb-std-profile-email">{auth.user.email}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form className="tb-std-signin-form" onSubmit={(e) => void handleProfileSignIn(e)}>
                    <div className="tb-std-signin-head">
                      <strong>Sign in to Toolbox</strong>
                      <span>
                        {auth.configured
                          ? 'Sync your profile, chats, and workspace.'
                          : 'Local guest session active. Sign in when cloud auth is configured.'}
                      </span>
                    </div>
                    <label className="tb-std-dropdown-field">
                      <span className="tb-std-dropdown-label">Email</span>
                      <input
                        type="email"
                        className="tb-std-dropdown-input"
                        aria-label="Email"
                        autoComplete="email"
                        value={signInEmail}
                        onChange={(e) => setSignInEmail(e.target.value)}
                      />
                    </label>
                    <label className="tb-std-dropdown-field">
                      <span className="tb-std-dropdown-label">Password</span>
                      <input
                        type="password"
                        className="tb-std-dropdown-input"
                        aria-label="Password"
                        autoComplete="current-password"
                        value={signInPassword}
                        onChange={(e) => setSignInPassword(e.target.value)}
                      />
                    </label>
                    {signInError ? (
                      <div className="tb-std-signin-error" role="alert">
                        {signInError}
                      </div>
                    ) : null}
                    <button
                      type="submit"
                      className="tb-std-dropdown-submit"
                      disabled={signInBusy}
                    >
                      {signInBusy ? 'Signing in…' : 'Sign in'}
                    </button>
                    {auth.configured ? (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
                        <button
                          type="button"
                          className="tb-std-menu-item"
                          style={{ justifyContent: 'center', border: '1px solid var(--tb-border)' }}
                          onClick={() => {
                            try {
                              kernel.auth.signInWithOAuth('google');
                            } catch (err) {
                              setSignInError(err instanceof Error ? err.message : 'Google sign-in failed.');
                            }
                          }}
                        >
                          Google
                        </button>
                        <button
                          type="button"
                          className="tb-std-menu-item"
                          style={{ justifyContent: 'center', border: '1px solid var(--tb-border)' }}
                          onClick={() => {
                            try {
                              kernel.auth.signInWithOAuth('github');
                            } catch (err) {
                              setSignInError(err instanceof Error ? err.message : 'GitHub sign-in failed.');
                            }
                          }}
                        >
                          GitHub
                        </button>
                      </div>
                    ) : null}
                  </form>
                )}

                <div className="tb-std-menu-divider" />

                <div className="tb-std-menu-list">
                  <button
                    type="button"
                    className="tb-std-menu-item"
                    onClick={() => void openEmbeddedApp('com.toolbox.settings', 'settings')}
                  >
                    <Icon name="settings" size={14} />
                    <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    className="tb-std-menu-item"
                    onClick={() => kernel.settings.toggleTheme()}
                  >
                    <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={14} />
                    <span>{resolvedTheme === 'dark' ? 'Light appearance' : 'Dark appearance'}</span>
                  </button>
                  {auth.status === 'authenticated' ? (
                    <button
                      type="button"
                      className="tb-std-menu-item is-danger"
                      onClick={() => {
                        kernel.auth.signOut();
                        kernel.entitlements.setAuthenticatedUser(null);
                        setProfileOpen(false);
                      }}
                    >
                      <Icon name="power" size={14} />
                      <span>Sign out</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="tb-std-main">
        {tab === 'home' ? (
          <div className="tb-std-home tb-std-view-enter" key="view-home">
            {isBirthdayToday && !birthdayDismissed ? (
              <div className="tb-std-birthday-banner" role="status">
                <span>Happy birthday from Toolbox.</span>
                <button
                  type="button"
                  className="tb-std-install-close"
                  aria-label="Dismiss birthday message"
                  onClick={() => setBirthdayDismissed(true)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            ) : null}

                <div className="tb-std-hero-copy">
                  <h1 className="tb-std-hero-title">What do you need to do?</h1>
                </div>


            {settings.standardShowCommandBar ? (
              <div className="tb-std-cmd-wrap" ref={cmdWrapRef}>
                <div
                  className={`tb-std-cmd-bar ${searchOpen && (searchQuery.trim() || smartPaste) ? 'is-open' : ''}`}
                >
                  <span className="tb-std-cmd-icon" aria-hidden="true">
                    <Icon name="search" size={16} />
                  </span>
                  <input
                    ref={cmdInputRef}
                    className="tb-std-cmd-input"
                    type="text"
                    role="combobox"
                    aria-expanded={Boolean(searchOpen && (searchQuery.trim() || smartPaste))}
                    aria-controls="tb-std-cmd-listbox"
                    aria-autocomplete="list"
                        aria-label="Search tools or ask Assistant"
                        placeholder="Search tools or ask Assistant…"
                        value={searchQuery}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSmartPaste(null);
                      setSearchOpen(true);
                    }}
                    onKeyDown={handleCommandKeyDown}
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      className="tb-std-cmd-clear"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearchQuery('');
                        setDeviceHit(null);
                        setSmartPaste(null);
                        setSearchOpen(false);
                        cmdInputRef.current?.focus();
                      }}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="tb-std-cmd-submit"
                    aria-label="Ask Assistant"
                    title="Ask Assistant"
                    onClick={handleCommandSubmit}
                  >
                    <Icon name="arrowRight" size={14} />
                  </button>
                </div>
                {searchOpen && (searchQuery.trim().length > 0 || smartPaste) ? (
                  <div
                    id="tb-std-cmd-listbox"
                    className="tb-std-cmd-results"
                    role="listbox"
                    aria-label="Matching tools"
                  >
                    {smartPaste ? (
                      <>
                        <div className="tb-std-cmd-section-label">
                          Pasted {smartPaste.kindLabel}
                        </div>
                        {smartPaste.tools.map((tool) => (
                          <button
                            key={`paste-${tool.legacyId}`}
                            type="button"
                            role="option"
                            className="tb-std-cmd-item"
                            onClick={() => {
                              setSmartPaste(null);
                              setSearchOpen(false);
                              setSearchQuery('');
                              void openEmbeddedApp(tool.appId, 'app', undefined, 'home');
                            }}
                          >
                            <span className="tb-std-cmd-item-left">
                              <span className="tb-std-cmd-item-icon">
                                <Icon name="clipboard" size={15} />
                              </span>
                              <span className="tb-std-cmd-item-text">
                                <span className="tb-std-cmd-item-name">Open in {tool.name}</span>
                                <span className="tb-std-cmd-item-desc">{smartPaste.preview}</span>
                              </span>
                            </span>
                            <span className="tb-std-cmd-item-meta">Open</span>
                          </button>
                        ))}
                        {searchQuery.trim().length > 0 ? <div className="tb-std-cmd-divider" /> : null}
                      </>
                    ) : null}
                    {deviceHit ? (
                      <>
                        <div className="tb-std-cmd-section-label">Device Lookup</div>
                        <button
                          type="button"
                          role="option"
                          aria-selected={activeMatchIdx === 0}
                          className={`tb-std-cmd-item ${activeMatchIdx === 0 ? 'is-selected' : ''}`}
                          onMouseEnter={() => setActiveMatchIdx(0)}
                          onClick={() => openDeviceHit(deviceHit)}
                        >
                          <span className="tb-std-cmd-item-left">
                            <span className="tb-std-cmd-item-icon">
                              <Icon name="apps" size={16} />
                            </span>
                            <span className="tb-std-cmd-item-text">
                              <span className="tb-std-cmd-item-name">{quickResultTitle(deviceHit)}</span>
                              <span className="tb-std-cmd-item-desc">{quickResultHint(deviceHit)}</span>
                            </span>
                          </span>
                          <span className="tb-std-cmd-item-meta">Compare</span>
                        </button>
                        <div className="tb-std-cmd-divider" />
                      </>
                    ) : null}
                    {commandMatches.length > 0 ? (
                      <div className="tb-std-cmd-section-label">Tools</div>
                    ) : null}
                    {commandMatches.map((app, idx) => {
                      const optionIndex = idx + (deviceHit ? 1 : 0);
                      return (
                        <button
                          key={app.id}
                          type="button"
                          role="option"
                          aria-selected={activeMatchIdx === optionIndex}
                          className={`tb-std-cmd-item ${activeMatchIdx === optionIndex ? 'is-selected' : ''}`}
                          onMouseEnter={() => setActiveMatchIdx(optionIndex)}
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                            void openEmbeddedApp(app.id, 'app', undefined, 'home');
                          }}
                        >
                          <span className="tb-std-cmd-item-left">
                            <span className="tb-std-cmd-item-icon">
                              <AppIconView appId={app.id} icon={app.icon} size={18} />
                            </span>
                            <span className="tb-std-cmd-item-text">
                              <span className="tb-std-cmd-item-name">{app.name}</span>
                              {app.description ? (
                                <span className="tb-std-cmd-item-desc">{app.description}</span>
                              ) : null}
                            </span>
                          </span>
                          <span className="tb-std-cmd-item-meta">Open</span>
                        </button>
                      );
                    })}
                    {searchQuery.trim().length > 0 ? (
                      <>
                        <div className="tb-std-cmd-divider" />
                        <button
                          type="button"
                          role="option"
                          aria-selected={activeMatchIdx === commandMatches.length + (deviceHit ? 1 : 0)}
                          className={`tb-std-cmd-item is-ask ${activeMatchIdx === commandMatches.length + (deviceHit ? 1 : 0) ? 'is-selected' : ''}`}
                          onMouseEnter={() =>
                            setActiveMatchIdx(commandMatches.length + (deviceHit ? 1 : 0))
                          }
                          onClick={() => {
                            const q = searchQuery.trim();
                            setSearchOpen(false);
                            setSearchQuery('');
                            void openEmbeddedApp('com.toolbox.assistant', 'assistant', { prompt: q }, 'home');
                          }}
                        >
                          <span className="tb-std-cmd-item-left">
                            <span className="tb-std-cmd-item-icon">
                              <Icon name="assistant" size={16} />
                            </span>
                            <span className="tb-std-cmd-item-text">
                              <span className="tb-std-cmd-item-name">Ask Assistant</span>
                              <span className="tb-std-cmd-item-desc">“{searchQuery.trim()}”</span>
                            </span>
                          </span>
                          <span className="tb-std-cmd-item-meta">↵</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {settings.standardShowWidgets && widgetItems.length > 0 ? (
              <div className="tb-hw-wrap">
                <section className="tb-std-widgets" aria-label="Home Widgets">
                  {widgetItems.map((entry) => {
                    const meta = WIDGET_META_MAP.get(entry.id);
                    if (!meta) return null;
                    const maxRows = rowsForSize(entry.size);

                    return (
                      <section
                        key={entry.id}
                        data-widget-id={entry.id}
                        data-size={entry.size}
                        className="tb-std-widget"
                        aria-label={meta.title}
                        onClick={() => {
                          if (entry.id === 'clock') {
                            kernel.settings.setClock24h(!settings.clock24h);
                          } else if (entry.id === 'files') {
                            void openEmbeddedApp('com.toolbox.files', 'files', undefined, 'home');
                          } else if (entry.id === 'notes') {
                            const notesToolId = installedApps['dev.madselkie.notes']
                              ? 'dev.madselkie.notes'
                              : 'com.toolbox.text';
                            void openEmbeddedApp(notesToolId, 'app', undefined, 'home');
                          } else if (entry.id === 'assistant') {
                            void openEmbeddedApp('com.toolbox.assistant', 'assistant', undefined, 'home');
                          } else if (entry.id === 'recent') {
                            if (recentApps[0]) {
                              void openEmbeddedApp(recentApps[0].id, 'app', undefined, 'home');
                            } else {
                              setTab('tools');
                            }
                          } else if (entry.id === 'calendar') {
                            const calApp = apps.find((a) => a.id.includes('calendar'));
                            if (calApp) void openEmbeddedApp(calApp.id, 'app', undefined, 'home');
                            else setTab('tools');
                          } else if (entry.id === 'mind') {
                            const mindAppId = resolveLegacyToolAppId('mind');
                            if (mindAppId) void openEmbeddedApp(mindAppId, 'app', undefined, 'home');
                            else setTab('tools');
                          }
                        }}
                      >
                        <header className="tb-hw-head">
                          <span className="tb-std-widget-kicker">
                            <Icon name={meta.icon} size={12} />
                            <span>{meta.title}</span>
                          </span>
                        </header>

                        <div className="tb-hw-body">
                          {entry.id === 'clock' ? (
                            <div className="tb-hw-metric">
                              <div className="tb-std-widget-val tb-hw-clock-val">{timeString}</div>
                              <div className="tb-std-widget-sub">{dateString}</div>
                            </div>
                          ) : entry.id === 'files' ? (
                            homeEntries.length > 0 && entry.size !== '1x1' ? (
                              <div className="tb-hw-rows">
                                {homeEntries.slice(0, maxRows).map((f) => (
                                  <div key={f.path} className="tb-hw-row">
                                    <span className="tb-hw-row-label">{f.name}</span>
                                    <span className="tb-hw-row-meta">
                                      {f.kind === 'directory' ? 'Folder' : 'File'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="tb-hw-metric">
                                <div className="tb-std-widget-val">{homeEntries.length}</div>
                                <div className="tb-std-widget-sub">
                                  {homeEntries.length === 1 ? 'Item in Home' : 'Items in Home'}
                                </div>
                              </div>
                            )
                          ) : entry.id === 'notes' ? (
                            realNotes.length > 0 ? (
                              <div className="tb-hw-rows">
                                {realNotes.slice(0, maxRows).map((n) => (
                                  <div key={n.id} className="tb-hw-row">
                                    <span className="tb-hw-row-label">
                                      {(n.title || '').trim() || 'Untitled note'}
                                    </span>
                                    <span className="tb-hw-row-meta">
                                      {n.folder || 'Note'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : noteEntries.length > 0 ? (
                              <div className="tb-hw-rows">
                                {noteEntries.slice(0, maxRows).map((n) => (
                                  <div key={n.path} className="tb-hw-row">
                                    <span className="tb-hw-row-label">{n.name}</span>
                                    <span className="tb-hw-row-meta">Note</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="tb-hw-metric">
                                <div className="tb-std-widget-val">0</div>
                                <div className="tb-std-widget-sub">Notes</div>
                              </div>
                            )
                              ) : entry.id === 'assistant' ? (
                                <div className="tb-hw-metric">
                                  <div className="tb-std-widget-val tb-hw-val-sm">
                                    Ask anything
                                  </div>
                                  <div className="tb-std-widget-sub">Cmd/Ctrl + K</div>
                                </div>
                              ) : entry.id === 'recent' ? (
                            recentApps.length > 0 ? (
                              <div className="tb-hw-rows">
                                {recentApps.slice(0, maxRows).map((a) => (
                                  <div key={a.id} className="tb-hw-row">
                                    <span className="tb-hw-row-label">{a.name}</span>
                                    <span className="tb-hw-row-meta">Recent</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="tb-hw-metric">
                                <div className="tb-std-widget-val">0</div>
                                <div className="tb-std-widget-sub">Recent tools</div>
                              </div>
                            )
                          ) : entry.id === 'mind' ? (
                            mindFacts.length > 0 ? (
                              <div className="tb-hw-rows">
                                {mindFacts.slice(0, maxRows).map((fact) => (
                                  <div key={fact.id} className="tb-hw-row">
                                    <span className="tb-hw-row-label">{fact.label}</span>
                                    <span className="tb-hw-row-meta">{fact.kind}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="tb-hw-metric">
                                <div className="tb-std-widget-val">0</div>
                                <div className="tb-std-widget-sub">Saved memories</div>
                              </div>
                            )
                          ) : upcomingEvents.length > 0 && entry.size !== '1x1' ? (
                            <div className="tb-hw-rows">
                              {upcomingEvents.slice(0, maxRows).map((ev) => (
                                <div key={ev.id} className="tb-hw-row">
                                  <span className="tb-hw-row-label">{ev.title}</span>
                                  <span className="tb-hw-row-meta">
                                    {ev.isAllDay ? ev.date : `${ev.date} ${ev.startTime || ''}`.trim()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="tb-hw-metric">
                              <div className="tb-std-widget-val">{now.getDate()}</div>
                              <div className="tb-std-widget-sub">
                                {upcomingEvents.length > 0
                                  ? `${upcomingEvents.length} upcoming · ${now.toLocaleDateString([], { month: 'short' })}`
                                  : now.toLocaleDateString([], { weekday: 'long', month: 'long' })}
                              </div>
                            </div>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </section>
              </div>
            ) : null}

            {!installBannerHidden ? (
              <div className="tb-std-install-banner" role="region" aria-label="Install Toolbox">
                <div className="tb-std-install-left">
                  <span className="tb-std-install-mark" aria-hidden="true">
                    <Icon name="toolbox" size={18} />
                  </span>
                  <div className="tb-std-install-copy">
                    <strong>Install Toolbox</strong>
                    <span>Open it from your home screen or Dock, full screen, like any other app.</span>
                  </div>
                </div>
                <div className="tb-std-install-actions">
                  <button
                    type="button"
                    className="tb-std-install-btn"
                    onClick={() => {
                      if (canPromptInstall()) {
                        void promptInstall().then((res) => {
                          if (res === 'accepted') setInstallBannerHidden(true);
                        });
                      } else {
                        openInstallGuide();
                      }
                    }}
                  >
                    {canPromptInstall() ? 'Install' : 'Show me how'}
                  </button>
                  <button
                    type="button"
                    className="tb-std-install-close"
                    aria-label="Dismiss install banner"
                    onClick={() => {
                      try {
                        localStorage.setItem(
                          'toolbox_install_banner_until',
                          String(Date.now() + 7 * 86_400_000),
                        );
                      } catch {
                        /* ignore */
                      }
                      setInstallBannerHidden(true);
                    }}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
              </div>
            ) : null}

            <footer className="tb-std-footer" aria-label="Toolbox footer">
              <div className="tb-std-footer-left">
                <strong className="tb-std-footer-brand">Toolbox</strong>
                <span>© 2026 · built by madselkie</span>
              </div>
              <div className="tb-std-footer-right">
                    <button
                      type="button"
                      className="tb-std-footer-link"
                      onClick={() => setAboutOpen(true)}
                    >
                      About
                    </button>
                <button
                  type="button"
                  className="tb-std-footer-link"
                  onClick={() => void openEmbeddedApp('com.toolbox.settings', 'settings', { section: 'upgrade' }, 'home')}
                >
                  Become a supporter
                </button>
              </div>
            </footer>
          </div>
        ) : tab === 'tools' ? (
          <div className="tb-std-tools tb-std-view-enter" key="view-tools">
            <div className="tb-std-tools-head">
              <div>
                <h1 className="tb-std-tools-title">Tools</h1>
                <p className="tb-std-tools-sub">
                  {toolsSubTab === 'my-tools'
                    ? `${filteredMyTools.length} installed tools ready to launch · ${storeListings.length} more in the Store.`
                    : storeCatalogKind === 'plugins'
                      ? 'Modular engines and capabilities for Toolbox and Toolbox Assistant.'
                          : `${storeListings.length} user-facing tools available in the Tools Store.`}
                </p>
              </div>

              <div className="tb-std-tools-controls">
                <div className="tb-std-segmented" role="tablist" aria-label="Tools sections">
                  <span
                    className="tb-std-segmented-pill"
                    style={{
                      transform:
                        toolsSubTab === 'my-tools'
                          ? 'translate3d(0, 0, 0)'
                          : 'translate3d(100%, 0, 0)',
                    }}
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={toolsSubTab === 'my-tools'}
                    className={`tb-std-seg-btn ${toolsSubTab === 'my-tools' ? 'is-active' : ''}`}
                    onClick={() => setToolsSubTab('my-tools')}
                  >
                    My Tools
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={toolsSubTab === 'store'}
                    className={`tb-std-seg-btn ${toolsSubTab === 'store' ? 'is-active' : ''}`}
                    onClick={() => setToolsSubTab('store')}
                  >
                    Store
                  </button>
                </div>

                <label className="tb-std-filter-wrap">
                  <Icon name="search" size={14} />
                  <input
                    ref={toolsFilterRef}
                    type="search"
                    className="tb-std-filter-input"
                    aria-label={toolsSubTab === 'my-tools' ? 'Search my tools' : 'Search Store'}
                    value={toolsFilter}
                    onChange={(e) => setToolsFilter(e.target.value)}
                  />
                </label>
              </div>
            </div>

            {storeFeedback ? (
              <div className="tb-std-store-toast" role="status">
                {storeFeedback}
              </div>
            ) : null}

            {toolsSubTab === 'my-tools' ? (
              <>
                <div className="tb-std-chip-bar" role="tablist" aria-label="Tool categories">
                  {myToolsCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={toolsCategory === cat}
                      className={`tb-std-chip ${toolsCategory === cat ? 'is-active' : ''}`}
                      onClick={() => setToolsCategory(cat)}
                    >
                      {cat === 'all' ? 'All' : cat[0]!.toUpperCase() + cat.slice(1)}
                    </button>
                  ))}
                </div>

                <div className="tb-std-tools-grid">
                  {filteredMyTools.map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      className="tb-std-tool-card"
                      onMouseEnter={() => void preloadLegacyTool(app.id)}
                      onFocus={() => void preloadLegacyTool(app.id)}
                      onClick={() => void openEmbeddedApp(app.id, 'app', undefined, 'tools')}
                    >
                      <span className="tb-std-tool-icon">
                        <AppIconView appId={app.id} icon={app.icon} size={24} />
                      </span>
                      <div className="tb-std-tool-copy">
                        <div className="tb-std-tool-name">{app.name}</div>
                        <div className="tb-std-tool-desc">
                          {app.description || app.shortName}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="tb-store-switch-row">
                  <div className="tb-std-store-kind-bar" role="tablist" aria-label="Store catalog">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={storeCatalogKind === 'tools'}
                      className={`tb-std-store-kind-btn ${storeCatalogKind === 'tools' ? 'is-active' : ''}`}
                      onClick={() => setStoreCatalogKind('tools')}
                    >
                      <Icon name="apps" size={14} />
                      <span>Tools Store</span>
                      <span className="tb-store-count-pill" aria-hidden="true">{storeListings.length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={storeCatalogKind === 'plugins'}
                      className={`tb-std-store-kind-btn ${storeCatalogKind === 'plugins' ? 'is-active' : ''}`}
                      onClick={() => setStoreCatalogKind('plugins')}
                    >
                      <Icon name="code" size={14} />
                      <span>Developer Plugins Store</span>
                      <span className="tb-store-count-pill" aria-hidden="true">{pluginCatalogCount}</span>
                    </button>
                  </div>
                </div>

                {storeCatalogKind === 'plugins' ? (
                  <DeveloperPluginsStoreView
                    plugins={runtime.plugins}
                    query={toolsFilter}
                    onTryInAssistant={(entry) => {
                      const starter =
                        entry.manifest.id === 'plugin.toolbox.chess-engine'
                          ? 'Play a game of chess'
                          : entry.manifest.id === 'plugin.toolbox.sketch-engine'
                            ? 'Open a sketch canvas'
                            : undefined;
                      void openEmbeddedApp(
                        'com.toolbox.assistant',
                        'assistant',
                        starter ? { prompt: starter } : undefined,
                        'tools',
                      );
                    }}
                  />
                ) : (
                  <>
                    <div className="tb-store-banner">
                      <div className="tb-store-banner-copy">
                        <span className="tb-store-banner-eyebrow">
                          <Icon name="apps" size={12} />
                          <span>Toolbox Catalog</span>
                        </span>
                        <span className="tb-store-banner-title">Tools Store</span>
                        <span className="tb-store-banner-sub">
                          User-facing utilities and creative workspaces—sandboxed, offline-ready, and instant to install.
                        </span>
                      </div>
                      <div className="tb-store-banner-stats">
                        <span className="tb-store-stat-chip">
                          <span className="tb-store-stat-dot" aria-hidden="true" />
                          {storeInstalledCount} Installed from Store
                        </span>
                        <span className="tb-store-stat-chip">
                          {storeListings.length} Tools
                        </span>
                      </div>
                    </div>

                    {storeCategory === 'all' && !toolsFilter.trim() && featuredStoreListings.length > 0 ? (
                      <>
                        <div className="tb-store-section-head">
                          <span className="tb-store-section-title">Featured Tools</span>
                          <span className="tb-store-section-meta">Curated highlights</span>
                        </div>
                        <div className="tb-store-featured-grid">
                          {featuredStoreListings.map((listing) => {
                            const installed = Boolean(installedApps[listing.appId]);
                            const isBusy = storeBusyId === listing.appId;
                            return (
                              <article key={`feat-${listing.appId}`} className="tb-store-featured-card">
                                <div className="tb-store-featured-top">
                                  <span className="tb-store-featured-icon">
                                    <AppIconView appId={listing.appId} icon={listing.manifest.icon} size={26} />
                                  </span>
                                  <div className="tb-store-item-meta">
                                    <span className="tb-store-featured-eyebrow">
                                      {listing.manifest.category || 'Utilities'}
                                    </span>
                                    <span className="tb-store-featured-name">
                                      {listing.manifest.name}
                                    </span>
                                  </div>
                                </div>
                                <p className="tb-store-item-desc">
                                  {listing.manifest.description || listing.manifest.shortName}
                                </p>
                                <div className="tb-store-item-foot">
                                  <span className="tb-store-item-sub">
                                    {listing.manifest.developer.name}
                                    <span>·</span>
                                    <span className="tb-store-version">v{listing.manifest.version}</span>
                                  </span>
                                  <div className="tb-store-actions">
                                    {installed ? (
                                      <button
                                        type="button"
                                        className="tb-store-pill-btn is-primary"
                                        onMouseEnter={() => void preloadLegacyTool(listing.appId)}
                                        onClick={() =>
                                          void openEmbeddedApp(listing.appId, 'app', undefined, 'tools')
                                        }
                                      >
                                        Open
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="tb-store-pill-btn is-primary"
                                        disabled={isBusy}
                                        onMouseEnter={() => void preloadLegacyTool(listing.appId)}
                                        onClick={() => void handleInstallListing(listing)}
                                      >
                                        {isBusy ? 'Installing…' : 'Install'}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </>
                    ) : null}

                    <div className="tb-store-filter-bar">
                      <div className="tb-std-chip-bar" role="tablist" aria-label="Store categories">
                        {STORE_CATEGORIES.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            role="tab"
                            aria-selected={storeCategory === cat}
                            className={`tb-std-chip ${storeCategory === cat ? 'is-active' : ''}`}
                            onClick={() => setStoreCategory(cat)}
                          >
                            {cat === 'all' ? 'All' : cat[0]!.toUpperCase() + cat.slice(1)}
                          </button>
                        ))}
                      </div>

                      <SelectMenu
                        ariaLabel="Sort Tools Store"
                        variant="sm"
                        align="right"
                        prefix="Sort:"
                        value={storeSort}
                        options={[
                          { value: 'name', label: 'A to Z' },
                          { value: 'installed', label: 'Installed first' },
                          { value: 'category', label: 'Category' },
                        ]}
                        onChange={(val) => setStoreSort(val)}
                      />
                    </div>

                    <div className="tb-store-section-head">
                      <span className="tb-store-section-title">
                        {storeCategory === 'all' ? 'All Tools' : `${storeCategory} Tools`}
                      </span>
                      <span className="tb-store-section-meta">
                        {filteredStoreListings.length} {filteredStoreListings.length === 1 ? 'tool' : 'tools'}
                      </span>
                    </div>

                    {filteredStoreListings.length === 0 ? (
                      <div className="tb-store-empty">
                        No tools match your current filter.
                      </div>
                    ) : (
                      <div className="tb-store-catalog-grid">
                        {filteredStoreListings.map((listing) => {
                          const installed = Boolean(installedApps[listing.appId]);
                          const isSystem = installedApps[listing.appId]?.manifest.class === 'system';
                          const isBusy = storeBusyId === listing.appId;
                          const isOfficial =
                            listing.manifest.developer.name.toLowerCase().includes('toolbox') ||
                            listing.manifest.developer.name.toLowerCase().includes('madselkie');
                          return (
                            <article key={listing.appId} className="tb-store-item-card">
                              <div className="tb-store-item-head">
                                <span className="tb-store-icon-tile">
                                  <AppIconView appId={listing.appId} icon={listing.manifest.icon} size={23} />
                                  {installed ? (
                                    <span
                                      className="tb-store-installed-dot"
                                      title="Installed"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                </span>
                                <div className="tb-store-item-meta">
                                  <div className="tb-store-item-title-row">
                                    <span className="tb-store-item-name">{listing.manifest.name}</span>
                                    <span className="tb-store-version">v{listing.manifest.version}</span>
                                  </div>
                                  <div className="tb-store-item-sub">
                                    {isOfficial ? (
                                      <span
                                        className="tb-store-verified-dot"
                                        title="Verified Toolbox publisher"
                                        aria-hidden="true"
                                      />
                                    ) : null}
                                    <span>{listing.manifest.developer.name}</span>
                                  </div>
                                </div>
                              </div>
                              <p className="tb-store-item-desc">
                                {listing.manifest.description || listing.manifest.shortName}
                              </p>
                              <div className="tb-store-item-foot">
                                <div className="tb-store-item-tags">
                                  <span className="tb-store-cat-pill">
                                    {listing.manifest.category || 'Utilities'}
                                  </span>
                                </div>
                                <div className="tb-store-actions">
                                  {installed ? (
                                    <>
                                      <button
                                        type="button"
                                        className="tb-store-pill-btn is-primary"
                                        onMouseEnter={() => void preloadLegacyTool(listing.appId)}
                                        onClick={() =>
                                          void openEmbeddedApp(listing.appId, 'app', undefined, 'tools')
                                        }
                                      >
                                        Open
                                      </button>
                                      {!isSystem ? (
                                        <button
                                          type="button"
                                          className="tb-store-pill-btn is-ghost"
                                          disabled={isBusy}
                                          onClick={() =>
                                            void handleUninstallApp(listing.appId, listing.manifest.name)
                                          }
                                        >
                                          Remove
                                        </button>
                                      ) : null}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="tb-store-pill-btn is-primary"
                                      disabled={isBusy}
                                      onMouseEnter={() => void preloadLegacyTool(listing.appId)}
                                      onClick={() => void handleInstallListing(listing)}
                                    >
                                      {isBusy ? 'Installing…' : 'Install'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="tb-std-app-host tb-std-view-enter" key={`view-${tab}-${activeAppId || ''}`}>
            {isInFullApp ? (
              <div className="tb-std-mobile-tool-bar">
                <button
                  type="button"
                  className="tb-std-mobile-back"
                  onClick={() => handlePrimaryNav(returnTab)}
                  aria-label="Back"
                >
                  <Icon name="arrowLeft" size={16} />
                  <span>Back</span>
                </button>
                <span className="tb-std-mobile-tool-title">{currentAppTitle}</span>
                <span className="tb-std-mobile-tool-spacer" />
              </div>
            ) : null}

            <div className="tb-std-app-canvas">
              {activeInstance ? (
                <AppWindowHost runtime={runtime} instanceId={activeInstance.instanceId} />
              ) : (
                <div className="tb-std-loading">Loading…</div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Floating Pill Navigation (3 tabs: Home, Tools, Files — matching main branch) */}
      <nav className="tb-std-mobile-nav" aria-label="Mobile navigation">
        <div
          className="tb-std-mob-indicator"
          style={{
            transform: `translate3d(${primaryIndex * 100}%, 0, 0)`,
          }}
          aria-hidden="true"
        />
        <button
          type="button"
          className={`tb-std-mob-item ${primaryIndex === 0 ? 'is-active' : ''}`}
          aria-current={primaryIndex === 0 ? 'page' : undefined}
          onClick={() => handlePrimaryNav('home')}
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
          </svg>
          <span>Home</span>
        </button>
        <button
          type="button"
          className={`tb-std-mob-item ${primaryIndex === 1 ? 'is-active' : ''}`}
          aria-current={primaryIndex === 1 ? 'page' : undefined}
          onClick={() => handlePrimaryNav('tools')}
        >
          <Icon name="apps" size={19} />
          <span>Tools</span>
        </button>
        <button
          type="button"
          className={`tb-std-mob-item ${primaryIndex === 2 ? 'is-active' : ''}`}
          aria-current={primaryIndex === 2 ? 'page' : undefined}
          onClick={() => handlePrimaryNav('files')}
        >
          <Icon name="folder" size={19} />
          <span>Files</span>
        </button>
      </nav>
      {storeToast ? (
        <div className="tb-store-floating-toast" role="status" aria-live="polite">
          <span className="tb-store-floating-check" aria-hidden="true">
            <Icon name="check" size={13} />
          </span>
          <span className="tb-store-floating-copy">
            <strong>{storeToast.name}</strong> is ready
          </span>
          <button
            type="button"
            className="tb-store-pill-btn is-primary"
            onClick={() => {
              const target = storeToast.appId;
              setStoreToast(null);
              void openEmbeddedApp(target, 'app', undefined, 'tools');
            }}
          >
            Open
          </button>
          <button
            type="button"
            className="tb-chip-close-btn"
            aria-label="Dismiss notification"
            onClick={() => setStoreToast(null)}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      ) : null}
      {aboutPresence.mounted ? (
        <Suspense fallback={null}>
          <AboutPage
            closing={aboutPresence.closing}
            onClose={() => setAboutOpen(false)}
            onInstall={() => {
              setAboutOpen(false);
              openInstallGuide();
            }}
            onOpenStore={() => {
              setAboutOpen(false);
              setTab('tools');
              setToolsSubTab('store');
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
