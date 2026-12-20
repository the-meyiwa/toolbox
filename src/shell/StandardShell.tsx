import './standard.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type {
  StandardWidgetEntry,
  StandardWidgetId,
  WidgetSize,
} from '@kernel/settings/settings-service';
import type { VfsStat } from '@kernel/vfs/types';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';

export interface StandardShellProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

type StandardTab = 'home' | 'tools' | 'files' | 'assistant' | 'settings' | 'app';
type ToolsSubTab = 'my-tools' | 'store';

interface WidgetMeta {
  id: StandardWidgetId;
  title: string;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
}

const ALL_WIDGETS: WidgetMeta[] = [
  { id: 'clock', title: 'Clock', sizes: ['1x1', '2x1'], defaultSize: '2x1' },
  { id: 'files', title: 'Files', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
  { id: 'notes', title: 'Notes', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
  { id: 'assistant', title: 'Assistant', sizes: ['1x1', '2x1'], defaultSize: '2x1' },
  { id: 'recent', title: 'Recent work', sizes: ['1x1', '2x1', '2x2'], defaultSize: '2x1' },
  { id: 'calendar', title: 'Calendar', sizes: ['1x1', '2x1', '2x2'], defaultSize: '1x1' },
];

const WIDGET_META_MAP = new Map<StandardWidgetId, WidgetMeta>(
  ALL_WIDGETS.map((w) => [w.id, w]),
);

const PRIMARY_TABS: Array<{ id: 'home' | 'tools' | 'files'; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'tools', label: 'Tools' },
  { id: 'files', label: 'Files' },
];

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

function nextWidgetSize(id: StandardWidgetId, current: WidgetSize): WidgetSize {
  const allowed = WIDGET_META_MAP.get(id)?.sizes ?? ['1x1'];
  const idx = allowed.indexOf(current);
  return allowed[(idx + 1) % allowed.length] ?? '1x1';
}

function sizeToColsRows(size: WidgetSize): { cols: number; rows: number } {
  if (size === '2x2') return { cols: 2, rows: 2 };
  if (size === '2x1') return { cols: 2, rows: 1 };
  return { cols: 1, rows: 1 };
}

function rowsForSize(size: WidgetSize): number {
  if (size === '2x2') return 5;
  if (size === '2x1') return 3;
  return 1;
}

export function StandardShell({ kernel, runtime }: StandardShellProps) {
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
  const [toolsCategory, setToolsCategory] = useState<string>('all');
  const [storeCategory, setStoreCategory] = useState<string>('all');
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [toolsFilter, setToolsFilter] = useState('');
  const [storeBusyId, setStoreBusyId] = useState<string | null>(null);
  const [storeFeedback, setStoreFeedback] = useState<string | null>(null);

  // Profile dropdown + inline sign-in form
  const [profileOpen, setProfileOpen] = useState(false);
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [signInBusy, setSignInBusy] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const profileWrapRef = useRef<HTMLDivElement>(null);

  // Editable Home Widgets state + FLIP morphing
  const [editingWidgets, setEditingWidgets] = useState(false);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const [resizingWidgetId, setResizingWidgetId] = useState<StandardWidgetId | null>(null);
  const widgetGridRef = useRef<HTMLElement>(null);
  const beforeRectsRef = useRef<Map<string, DOMRect> | null>(null);

  // Live data for widgets
  const [now, setNow] = useState(() => new Date());
  const [homeEntries, setHomeEntries] = useState<VfsStat[]>([]);

  // Mobile swipe gesture tracking
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const apps = useMemo<AppManifest[]>(
    () =>
      Object.values(installedApps)
        .filter((rec) => rec.enabled)
        .map((rec) => rec.manifest)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [installedApps],
  );

  const myToolsCategories = useMemo(() => {
    const cats = new Set<string>(['all']);
    for (const app of apps) {
      if (app.category) cats.add(app.category.toLowerCase());
    }
    return Array.from(cats);
  }, [apps]);

  const storeListings = useMemo<MarketplaceListing[]>(
    () =>
      Object.values(marketplaceState.listings).sort((a, b) =>
        a.manifest.name.localeCompare(b.manifest.name),
      ),
    [marketplaceState.listings],
  );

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
    const off = kernel.bus.on('vfs:change', () => void loadHomeEntries());
    return () => {
      mounted = false;
      off();
    };
  }, [kernel]);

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
      setTab(targetTab);
      setActiveAppId(appId);
      const existing = Object.values(runtime.instancesStore.getState()).find(
        (inst) => inst.appId === appId && inst.status !== 'crashed',
      );
      if (existing && !launchArgs) {
        setActiveInstanceId(existing.instanceId);
        return;
      }
      try {
        const inst = await runtime.launchApp(appId, launchArgs);
        setActiveInstanceId(inst.instanceId);
      } catch {
        setActiveInstanceId(null);
      }
    },
    [runtime, tab],
  );

  // If user configured Assistant as start page, open it cleanly on mount
  useEffect(() => {
    if (settings.standardStartPage === 'assistant' && !activeInstanceId && tab === 'assistant') {
      void openEmbeddedApp('com.toolbox.assistant', 'assistant', undefined, 'home');
    }
  }, [settings.standardStartPage, activeInstanceId, tab, openEmbeddedApp]);

  // Capture widget bounding rects before mutating layout for 120fps FLIP morph
  const captureWidgetRects = useCallback(() => {
    const grid = widgetGridRef.current;
    if (!grid || settings.reduceMotion) return;
    const map = new Map<string, DOMRect>();
    grid.querySelectorAll<HTMLElement>('[data-widget-id]').forEach((el) => {
      const id = el.dataset.widgetId;
      if (id) map.set(id, el.getBoundingClientRect());
    });
    beforeRectsRef.current = map;
  }, [settings.reduceMotion]);

  const widgetItems = settings.standardWidgetItems;

  useLayoutEffect(() => {
    const before = beforeRectsRef.current;
    beforeRectsRef.current = null;
    const grid = widgetGridRef.current;
    if (!before || before.size === 0 || !grid || settings.reduceMotion) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    grid.querySelectorAll<HTMLElement>('[data-widget-id]').forEach((card) => {
      const id = card.dataset.widgetId;
      if (!id) return;
      const was = before.get(id);
      if (!was) {
        if (typeof card.animate === 'function') {
          card.animate(
            [
              { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.96)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          );
        }
        return;
      }
      const nowRect = card.getBoundingClientRect();
      const dx = was.left - nowRect.left;
      const dy = was.top - nowRect.top;
      const sx = nowRect.width ? was.width / nowRect.width : 1;
      const sy = nowRect.height ? was.height / nowRect.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) {
        return;
      }
      if (typeof card.animate === 'function') {
        card.animate(
          [
            {
              transformOrigin: 'top left',
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
            },
            {
              transformOrigin: 'top left',
              transform: 'translate3d(0, 0, 0) scale(1, 1)',
            },
          ],
          { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    });
  }, [widgetItems, editingWidgets, settings.reduceMotion]);

  const handleWidgetCornerPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, entry: StandardWidgetEntry) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const grid = widgetGridRef.current;
      const card = e.currentTarget.closest<HTMLElement>('[data-widget-id]');
      if (!grid || !card) return;
      const style = window.getComputedStyle(grid);
      const colWidths = style.gridTemplateColumns.split(' ').filter(Boolean).map(parseFloat);
      const rowHeights = style.gridAutoRows.split(' ').filter(Boolean).map(parseFloat);
      const colStep = (colWidths[0] || 180) + (parseFloat(style.columnGap) || 12);
      const rowStep = (rowHeights[0] || 108) + (parseFloat(style.rowGap) || 12);
      const startX = e.clientX;
      const startY = e.clientY;
      const from = sizeToColsRows(entry.size);
      const allowed = WIDGET_META_MAP.get(entry.id)?.sizes ?? ['1x1'];
      let liveSize: WidgetSize = entry.size;
      let moved = false;
      setResizingWidgetId(entry.id);

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (Math.hypot(dx, dy) > 8) moved = true;
        const cols = Math.min(2, Math.max(1, Math.round(from.cols + dx / colStep)));
        const rows = Math.min(2, Math.max(1, Math.round(from.rows + dy / rowStep)));
        const candidate = `${cols}x${rows}` as WidgetSize;
        if (allowed.includes(candidate) && candidate !== liveSize) {
          liveSize = candidate;
          captureWidgetRects();
          kernel.settings.resizeStandardWidget(entry.id, candidate);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setResizingWidgetId(null);
        if (!moved) {
          // Simple tap/click on corner grip cycles size smoothly
          const cycled = nextWidgetSize(entry.id, entry.size);
          captureWidgetRects();
          kernel.settings.resizeStandardWidget(entry.id, cycled);
          setWidgetNotice(`${WIDGET_META_MAP.get(entry.id)?.title ?? 'Widget'} resized to ${cycled}`);
        } else {
          setWidgetNotice(`${WIDGET_META_MAP.get(entry.id)?.title ?? 'Widget'} ${liveSize}`);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp, { once: true });
      window.addEventListener('pointercancel', onUp, { once: true });
    },
    [captureWidgetRects, kernel.settings],
  );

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
      const rec = installedApps[id];
      if (rec?.enabled) out.push(rec.manifest);
    }
    return out;
  }, [recentAppIds, installedApps]);

  const commandMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return apps
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.shortName.toLowerCase().includes(q) ||
          (a.description || '').toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [apps, searchQuery]);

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
    return storeListings.filter((item) => {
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
  }, [storeListings, toolsFilter, storeCategory]);

  const availableWidgetsToAdd = useMemo(
    () => ALL_WIDGETS.filter((w) => !widgetItems.some((item) => item.id === w.id)),
    [widgetItems],
  );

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
      if (target === 'files') {
        void openEmbeddedApp('com.toolbox.files', 'files', undefined, 'files');
      } else {
        setTab(target);
      }
    },
    [openEmbeddedApp],
  );

  const handleCommandSubmit = useCallback(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      void openEmbeddedApp('com.toolbox.assistant', 'assistant', undefined, 'home');
      return;
    }
    if (commandMatches[0] && commandMatches[0].name.toLowerCase() === trimmed.toLowerCase()) {
      void openEmbeddedApp(commandMatches[0].id, 'app', undefined, 'home');
      setSearchQuery('');
      return;
    }
    void openEmbeddedApp('com.toolbox.assistant', 'assistant', { prompt: trimmed }, 'home');
    setSearchQuery('');
  }, [searchQuery, commandMatches, openEmbeddedApp]);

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
          kernel.entitlements.setAuthenticatedUser(session.userId);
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
        await runtime.installPackage(listing.manifest, listing.source);
        runtime.marketplace.recordDownload(listing.appId);
        setStoreFeedback(`Installed ${listing.manifest.name}`);
      } catch (err) {
        setStoreFeedback(err instanceof Error ? err.message : 'Installation failed.');
      } finally {
        setStoreBusyId(null);
      }
    },
    [runtime],
  );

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
      if (!settings.swipeGestures || isInFullApp || editingWidgets) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [data-no-swipe]')) return;
      const touch = e.touches[0];
      if (!touch) return;
      touchStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
    },
    [settings.swipeGestures, isInFullApp, editingWidgets],
  );

  const handleTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || !settings.swipeGestures || isInFullApp || editingWidgets) return;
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
    [settings.swipeGestures, isInFullApp, editingWidgets, tab, handlePrimaryNav],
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

            {profileOpen ? (
              <div
                className="tb-std-profile-menu"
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
                    <input
                      type="email"
                      className="tb-std-dropdown-input"
                      placeholder="Email"
                      aria-label="Email"
                      autoComplete="email"
                      value={signInEmail}
                      onChange={(e) => setSignInEmail(e.target.value)}
                    />
                    <input
                      type="password"
                      className="tb-std-dropdown-input"
                      placeholder="Password"
                      aria-label="Password"
                      autoComplete="current-password"
                      value={signInPassword}
                      onChange={(e) => setSignInPassword(e.target.value)}
                    />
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
            <div className="tb-std-hero-copy">
              <p className="tb-std-hero-kicker">Your tools, connected</p>
              <h1 className="tb-std-hero-title">What do you need to do?</h1>
              <p className="tb-std-hero-sub">Describe the job, or open a tool.</p>
            </div>

            {settings.standardShowCommandBar ? (
              <div className="tb-std-cmd-wrap">
                <div className="tb-std-cmd-bar">
                  <Icon name="search" size={15} />
                  <input
                    className="tb-std-cmd-input"
                    type="search"
                    placeholder="Ask Assistant, or search tools…"
                    aria-label="Search tools or ask Assistant"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCommandSubmit();
                      }
                    }}
                  />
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
                {commandMatches.length > 0 ? (
                  <div className="tb-std-cmd-results" role="listbox" aria-label="Matching tools">
                    {commandMatches.map((app) => (
                      <button
                        key={app.id}
                        type="button"
                        role="option"
                        className="tb-std-cmd-item"
                        onClick={() => {
                          void openEmbeddedApp(app.id, 'app', undefined, 'home');
                          setSearchQuery('');
                        }}
                      >
                        <span className="tb-std-cmd-item-left">
                          <AppIconView icon={app.icon} size={18} />
                          <span>{app.name}</span>
                        </span>
                        <span className="tb-std-cmd-item-meta">Open</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {settings.standardShowWidgets ? (
              <div className="tb-hw-wrap">
                <section
                  ref={widgetGridRef}
                  className={`tb-std-widgets ${editingWidgets ? 'is-editing' : ''}`}
                  aria-label="Home Widgets"
                >
                  {widgetItems.map((entry, idx) => {
                    const meta = WIDGET_META_MAP.get(entry.id);
                    if (!meta) return null;
                    const maxRows = rowsForSize(entry.size);
                    const isResizing = resizingWidgetId === entry.id;

                    return (
                      <section
                        key={entry.id}
                        data-widget-id={entry.id}
                        data-size={entry.size}
                        className={`tb-std-widget ${isResizing ? 'is-resizing' : ''}`}
                        aria-label={meta.title}
                        onClick={() => {
                          if (editingWidgets) return;
                          if (entry.id === 'clock') {
                            kernel.settings.setClock24h(!settings.clock24h);
                          } else if (entry.id === 'files') {
                            void openEmbeddedApp('com.toolbox.files', 'files', undefined, 'home');
                          } else if (entry.id === 'notes') {
                            void openEmbeddedApp('com.toolbox.text', 'app', undefined, 'home');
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
                          }
                        }}
                      >
                        <header className="tb-hw-head">
                          <span className="tb-std-widget-kicker">{meta.title}</span>
                          {editingWidgets ? (
                            <span
                              className="tb-hw-acts"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="tb-hw-btn"
                                disabled={idx === 0}
                                aria-label={`Move ${meta.title} earlier`}
                                title="Move earlier"
                                onClick={() => {
                                  captureWidgetRects();
                                  kernel.settings.moveStandardWidget(entry.id, -1);
                                }}
                              >
                                <Icon name="arrowLeft" size={12} />
                              </button>
                              <button
                                type="button"
                                className="tb-hw-btn"
                                disabled={idx === widgetItems.length - 1}
                                aria-label={`Move ${meta.title} later`}
                                title="Move later"
                                onClick={() => {
                                  captureWidgetRects();
                                  kernel.settings.moveStandardWidget(entry.id, 1);
                                }}
                              >
                                <Icon name="arrowRight" size={12} />
                              </button>
                              <button
                                type="button"
                                className="tb-hw-btn tb-hw-size-btn"
                                aria-label={`Resize ${meta.title} (${entry.size})`}
                                title={`Resize (${entry.size})`}
                                onClick={() => {
                                  const next = nextWidgetSize(entry.id, entry.size);
                                  captureWidgetRects();
                                  kernel.settings.resizeStandardWidget(entry.id, next);
                                }}
                              >
                                {entry.size}
                              </button>
                              <button
                                type="button"
                                className="tb-hw-btn is-remove"
                                aria-label={`Remove ${meta.title}`}
                                title={`Remove ${meta.title}`}
                                onClick={() => {
                                  captureWidgetRects();
                                  kernel.settings.removeStandardWidget(entry.id);
                                }}
                              >
                                <Icon name="close" size={12} />
                              </button>
                            </span>
                          ) : null}
                        </header>

                        <div className="tb-hw-body">
                          {entry.id === 'clock' ? (
                            <div className="tb-hw-metric">
                              <div className="tb-std-widget-val">{timeString}</div>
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
                                <div className="tb-std-widget-sub">Items in Home</div>
                              </div>
                            )
                          ) : entry.id === 'notes' ? (
                            noteEntries.length > 0 ? (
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
                                <div className="tb-std-widget-sub">Quick scratchpad &amp; notes</div>
                              </div>
                            )
                          ) : entry.id === 'assistant' ? (
                            <div className="tb-hw-metric">
                              <div className="tb-std-widget-val tb-hw-val-sm">
                                Ask Toolbox Assistant
                              </div>
                              <div className="tb-std-widget-sub">
                                Chat, draw diagrams, run tools
                              </div>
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
                                <div className="tb-std-widget-sub">
                                  Tools you open appear here.
                                </div>
                              </div>
                            )
                          ) : (
                            <div className="tb-hw-metric">
                              <div className="tb-std-widget-val">{now.getDate()}</div>
                              <div className="tb-std-widget-sub">
                                {now.toLocaleDateString([], { weekday: 'long', month: 'long' })}
                              </div>
                            </div>
                          )}
                        </div>

                        {editingWidgets ? (
                          <button
                            type="button"
                            className="tb-hw-grip"
                            aria-label={`Drag to resize ${meta.title}`}
                            onPointerDown={(e) => handleWidgetCornerPointerDown(e, entry)}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <svg viewBox="0 0 22 22" aria-hidden="true" focusable="false">
                              <path d="M0.5 21A20.5 20.5 0 0 1 21 0.5" />
                            </svg>
                          </button>
                        ) : null}
                      </section>
                    );
                  })}
                </section>

                <div className="tb-hw-bar">
                  {editingWidgets ? (
                    <>
                      {availableWidgetsToAdd.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          className="tb-hw-add-chip"
                          onClick={() => {
                            captureWidgetRects();
                            kernel.settings.addStandardWidget(w.id, w.defaultSize);
                            setWidgetNotice(`Added ${w.title}`);
                          }}
                        >
                          <Icon name="plus" size={12} />
                          <span>{w.title}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className="tb-hw-link is-primary"
                        onClick={() => {
                          setEditingWidgets(false);
                          setWidgetNotice(null);
                        }}
                      >
                        Done
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="tb-hw-link"
                      onClick={() => {
                        setEditingWidgets(true);
                        setWidgetNotice(null);
                      }}
                    >
                      Edit widgets
                    </button>
                  )}
                </div>
                {widgetNotice ? (
                  <p className="tb-hw-say" role="status" aria-live="polite">
                    {widgetNotice}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : tab === 'tools' ? (
          <div className="tb-std-tools tb-std-view-enter" key="view-tools">
            <div className="tb-std-tools-head">
              <div>
                <h1 className="tb-std-tools-title">Tools</h1>
                <p className="tb-std-tools-sub">
                  {toolsSubTab === 'my-tools'
                    ? `${filteredMyTools.length} installed tools ready to launch.`
                    : `${filteredStoreListings.length} tools available in the Toolbox Store.`}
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
                    type="search"
                    className="tb-std-filter-input"
                    placeholder={toolsSubTab === 'my-tools' ? 'Search my tools…' : 'Search Store…'}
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
                      onClick={() => void openEmbeddedApp(app.id, 'app', undefined, 'tools')}
                    >
                      <span className="tb-std-tool-icon">
                        <AppIconView icon={app.icon} size={24} />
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

                <div className="tb-std-store-grid">
                  {filteredStoreListings.map((listing) => {
                    const installed = Boolean(installedApps[listing.appId]);
                    const isSystem = installedApps[listing.appId]?.manifest.class === 'system';
                    const isBusy = storeBusyId === listing.appId;
                    return (
                      <article key={listing.appId} className="tb-std-store-card">
                        <div className="tb-std-store-card-top">
                          <span className="tb-std-tool-icon">
                            <AppIconView icon={listing.manifest.icon} size={26} />
                          </span>
                          <div className="tb-std-tool-copy">
                            <div className="tb-std-tool-name">{listing.manifest.name}</div>
                            <div className="tb-std-store-dev">
                              {listing.manifest.developer.name} · v{listing.manifest.version}
                            </div>
                          </div>
                        </div>
                        <p className="tb-std-store-desc">
                          {listing.manifest.description || listing.manifest.shortName}
                        </p>
                        <div className="tb-std-store-foot">
                          <span className="tb-std-store-cat">
                            {listing.manifest.category || 'Utilities'}
                          </span>
                          <div className="tb-std-store-actions">
                            {installed ? (
                              <>
                                <button
                                  type="button"
                                  className="tb-std-store-btn is-primary"
                                  onClick={() =>
                                    void openEmbeddedApp(listing.appId, 'app', undefined, 'tools')
                                  }
                                >
                                  Open
                                </button>
                                {!isSystem ? (
                                  <button
                                    type="button"
                                    className="tb-std-store-btn"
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
                                className="tb-std-store-btn is-primary"
                                disabled={isBusy}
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
    </div>
  );
}
