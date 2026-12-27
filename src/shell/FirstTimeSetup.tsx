import './setup.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import { resolveOnboardingRecommendations } from '@runtime/onboarding-profiles';
import type {
  DockPosition,
  EnvironmentMode,
  MobileNavStyle,
  StandardDensity,
  StandardStartPage,
  StandardSurfaceStyle,
  ThemePreference,
  TypographyPreset,
} from '@kernel/settings/settings-service';
import { resolveWallpaperStyle, WALLPAPER_PRESETS } from '@kernel/settings/wallpapers';
import { MobileFocusStep, MobileReviewToolsStep } from './mobile/MobileToolSetupSteps';
import { useStore } from './useStore';

export interface FirstTimeSetupProps {
  kernel: ToolboxKernel;
  runtime?: AppRuntime;
  onComplete?: () => void;
}

const STANDARD_WIDGET_OPTIONS = ['Clock', 'Files', 'Notes', 'Assistant', 'Calendar'];

const DOCK_APP_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'com.toolbox.assistant', label: 'Assistant' },
  { id: 'com.toolbox.files', label: 'Files' },
  { id: 'com.toolbox.text', label: 'Notes' },
  { id: 'com.toolbox.terminal', label: 'Terminal' },
  { id: 'com.toolbox.apps', label: 'Store' },
  { id: 'com.toolbox.studio', label: 'Studio' },
];

export function FirstTimeSetup({ kernel, runtime, onComplete }: FirstTimeSetupProps) {
  const settings = useStore(kernel.settings.store);
  const resolvedTheme = useStore(kernel.settings.resolvedThemeStore);
  const customWallpaperUrl = useStore(kernel.settings.customWallpaperStore);
  const auth = useStore(kernel.auth.store);

  const [step, setStep] = useState(0);
  const [prevStep, setPrevStep] = useState<number | null>(null);
  const [isExiting, setIsExiting] = useState(false);
  const [launchReady, setLaunchReady] = useState(false);
  const [skippedDefaults, setSkippedDefaults] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false,
  );

  // Mobile personalised tool installation state (uses canonical runtime.marketplace & runtime.installPackage)
  const [selectedProfiles, setSelectedProfiles] = useState<string[]>(
    () => settings.onboardingProfiles ?? [],
  );
  const [selectedToolIds, setSelectedToolIds] = useState<string[]>([]);
  const [installProgress, setInstallProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
    failed: Array<{ appId: string; name: string; error: string }>;
  } | null>(null);

  const [email, setEmail] = useState(auth.user?.email || '');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const useMobilePersonalisedFlow = isMobileViewport && Boolean(runtime);
  const signedIn = auth.status === 'authenticated';

  const mobileRecommendations = useMemo(() => {
    if (!runtime) return { grouped: [], uniqueListings: [] };
    return resolveOnboardingRecommendations(selectedProfiles, runtime.marketplace, {
      mobile: true,
      signedIn,
    });
  }, [runtime, selectedProfiles, signedIn]);

  const toggleProfile = (profileId: string) => {
    setSelectedProfiles((prev) => {
      const next = prev.includes(profileId)
        ? prev.filter((id) => id !== profileId)
        : [...prev, profileId];
      if (runtime) {
        const rec = resolveOnboardingRecommendations(next, runtime.marketplace, {
          mobile: true,
          signedIn,
        });
        const nextIds = rec.uniqueListings
          .map((l) => l.appId)
          .filter((id) => !runtime.registry.get(id));
        setSelectedToolIds(nextIds);
      }
      return next;
    });
  };

  const toggleSelectedTool = (appId: string) => {
    setSelectedToolIds((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId],
    );
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const swipeOriginRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const wallpaperStyle = useMemo(
    () => resolveWallpaperStyle(settings.wallpaper, resolvedTheme, customWallpaperUrl),
    [settings.wallpaper, resolvedTheme, customWallpaperUrl],
  );

  const currentWallpaperLabel = useMemo(() => {
    if (settings.wallpaper === 'custom' && customWallpaperUrl) return 'Custom Image';
    return WALLPAPER_PRESETS.find((w) => w.id === settings.wallpaper)?.label || 'Background';
  }, [settings.wallpaper, customWallpaperUrl]);

  const goTo = (next: number) => {
    const clamped = Math.max(0, Math.min(5, next));
    setPrevStep(step);
    setStep(clamped);
  };

  const runSelectedToolInstalls = async (toolIds: string[]) => {
    if (!runtime || toolIds.length === 0) return [];
    const failed: Array<{ appId: string; name: string; error: string }> = [];
    for (let i = 0; i < toolIds.length; i++) {
      const appId = toolIds[i]!;
      const listing = runtime.marketplace.get(appId);
      if (!listing || runtime.registry.get(appId)) continue;
      setInstallProgress({
        done: i,
        total: toolIds.length,
        currentName: listing.manifest.name,
        failed: [...failed],
      });
      try {
        await runtime.installPackage(listing.manifest, listing.source, {
          installSource: 'store-builtin',
        });
        runtime.marketplace.recordDownload(appId);
      } catch (err) {
        failed.push({
          appId,
          name: listing.manifest.name,
          error: err instanceof Error ? err.message : 'Unable to install.',
        });
      }
    }
    setInstallProgress({
      done: toolIds.length,
      total: toolIds.length,
      currentName: '',
      failed,
    });
    return failed;
  };

  const completeLaunchTransition = (wasSkipped: boolean) => {
    setLaunchReady(true);
    window.setTimeout(() => {
      setIsExiting(true);
    }, 360);
    window.setTimeout(() => {
      if (wasSkipped) {
        kernel.settings.completeSetupWithDefaults();
      } else {
        kernel.settings.setSetupCompleted(true);
      }
      onComplete?.();
    }, 680);
  };

  const finishAndEnter = (wasSkipped: boolean) => {
    setSkippedDefaults(wasSkipped);
    setLaunchReady(false);
    setInstallProgress(null);
    goTo(5);

    if (!wasSkipped && useMobilePersonalisedFlow && runtime) {
      kernel.settings.setOnboardingProfiles(selectedProfiles);
      const toInstall = selectedToolIds.filter((id) => !runtime.registry.get(id));
      if (toInstall.length > 0) {
        void runSelectedToolInstalls(toInstall).then((failed) => {
          if (failed.length === 0) {
            completeLaunchTransition(false);
          } else {
            setLaunchReady(true);
          }
        });
        return;
      }
    }

    window.setTimeout(() => {
      setLaunchReady(true);
    }, 520);

    window.setTimeout(() => {
      setIsExiting(true);
    }, 1050);

    window.setTimeout(() => {
      if (wasSkipped) {
        kernel.settings.completeSetupWithDefaults();
      } else {
        kernel.settings.setSetupCompleted(true);
      }
      onComplete?.();
    }, 1420);
  };

  const handleSkipWithoutSetup = () => {
    finishAndEnter(true);
  };

  const handleFinishWithAccountOrGuest = async () => {
    setAuthError(null);
    const trimmedEmail = email.trim();
    if (trimmedEmail && password) {
      setSigningIn(true);
      try {
        await kernel.auth.signInWithPassword(trimmedEmail, password);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
        setSigningIn(false);
        return;
      }
      setSigningIn(false);
    }
    finishAndEnter(false);
  };

  const handleWallpaperUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      await kernel.settings.uploadCustomWallpaper(file);
    } catch {
      /* ignore invalid file */
    }
  };

  const toggleStandardWidget = (name: string) => {
    const list = settings.standardWidgets;
    if (list.includes(name)) {
      if (list.length > 1) {
        kernel.settings.setStandardWidgets(list.filter((w) => w !== name));
      }
    } else {
      kernel.settings.setStandardWidgets([...list, name]);
    }
  };

  const toggleDockApp = (appId: string) => {
    const list = settings.pinnedApps;
    if (list.includes(appId)) {
      if (list.length > 1) {
        kernel.settings.unpinFromDock(appId);
      }
    } else {
      kernel.settings.pinToDock(appId);
    }
  };

  // Horizontal swipe gesture for mobile
  const onStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileViewport) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, button, .tb-setup-swatches')) return;
    swipeOriginRef.current = { x: e.clientX, y: e.clientY };
  };

  const onStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeOriginRef.current;
    swipeOriginRef.current = null;
    if (!start || !isMobileViewport) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && step >= 1 && step < 4) goTo(step + 1);
      else if (dx > 0 && step > 0 && step <= 4) goTo(step - 1);
    }
  };

  // 120Hz rAF pointer parallax for desktop live preview
  const bindParallax = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobileViewport) return;
    const frame = e.currentTarget.querySelector('.tb-setup-preview-frame') as HTMLElement | null;
    if (!frame) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    frame.style.transform = `rotateX(${(-ny * 7.5).toFixed(2)}deg) rotateY(${(nx * 8.5).toFixed(2)}deg)`;
  };

  const resetParallax = (e: React.PointerEvent<HTMLDivElement>) => {
    const frame = e.currentTarget.querySelector('.tb-setup-preview-frame') as HTMLElement | null;
    if (frame) frame.style.transform = 'rotateX(0deg) rotateY(0deg)';
  };

  const panelClass = (idx: number) => {
    if (idx === step) return 'tb-setup-panel is-active';
    if (idx === prevStep) {
      return step > prevStep ? 'tb-setup-panel is-exit-left' : 'tb-setup-panel is-exit-right';
    }
    return 'tb-setup-panel';
  };

  const isStandard = isMobileViewport || settings.environmentMode === 'standard';
  const isDark = resolvedTheme === 'dark';
  const timeText = settings.clock24h ? '14:30' : '2:30 PM';
  const showChromeProgress = step >= 1 && step <= 4;

  const renderStandardPreview = () => (
    <div
      className={`tb-mini-std ${settings.standardSurfaceStyle === 'flat' ? 'is-flat' : ''}`}
      data-preview-kind="standard"
    >
      <div className="tb-mini-std-hdr">
        <span style={{ fontWeight: 700 }}>Toolbox</span>
        <div className="tb-mini-std-nav">
          {(['home', 'tools', 'assistant'] as StandardStartPage[]).map((tab) => (
            <span key={tab} className={settings.standardStartPage === tab ? 'is-cur' : ''}>
              {tab[0]!.toUpperCase() + tab.slice(1)}
            </span>
          ))}
        </div>
      </div>
      <div
        className={`tb-mini-std-body ${settings.standardDensity === 'compact' ? 'is-compact' : ''}`}
      >
        <div className="tb-mini-std-tint" />
        {settings.standardShowCommandBar ? (
          <div className="tb-mini-std-cmd">
            <span>Search tools or ask Assistant…</span>
            <span>⌘K</span>
          </div>
        ) : null}
        {settings.standardShowWidgets ? (
          <div className="tb-mini-std-grid">
            {settings.standardWidgets.map((w) => {
              if (w === 'Clock') {
                return (
                  <div key={w} className="tb-mini-std-card span-2">
                    <span className="tb-mini-std-lbl">Clock</span>
                    <span className="tb-mini-std-val">{timeText}</span>
                  </div>
                );
              }
              if (w === 'Assistant') {
                return (
                  <div key={w} className="tb-mini-std-card span-2">
                    <span className="tb-mini-std-lbl">Assistant</span>
                    <div className="tb-mini-std-bars">
                      <span className="tb-mini-std-bar" style={{ width: '74%' }} />
                      <span className="tb-mini-std-bar" style={{ width: '52%' }} />
                    </div>
                  </div>
                );
              }
              if (w === 'Calendar') {
                return (
                  <div key={w} className="tb-mini-std-card">
                    <span className="tb-mini-std-lbl">Cal</span>
                    <span className="tb-mini-std-val">20</span>
                  </div>
                );
              }
              return (
                <div key={w} className="tb-mini-std-card">
                  <span className="tb-mini-std-lbl">{w}</span>
                  <div className="tb-mini-std-bars">
                    <span className="tb-mini-std-bar" style={{ width: '70%' }} />
                    <span className="tb-mini-std-bar" style={{ width: '48%' }} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );

  const renderImmersivePreview = () => {
    const dockDots = Math.min(6, Math.max(1, settings.pinnedApps.length));
    const isGestureMobile = isMobileViewport && settings.mobileNavStyle === 'gesture';
    return (
      <div
        className="tb-mini-imm"
        style={{ background: wallpaperStyle.background }}
        data-preview-kind="immersive"
      >
        <div className="tb-mini-topbar">
          <span>Toolbox</span>
          <span style={{ opacity: 0.85, fontVariantNumeric: 'tabular-nums' }}>{timeText}</span>
        </div>
        {!isMobileViewport ? (
          <div className={`tb-mini-icons ${settings.showDesktopIcons ? '' : 'is-hidden'}`}>
            <div className="tb-mini-icon-tile" />
            <div className="tb-mini-icon-tile" />
            <div className="tb-mini-icon-tile" />
          </div>
        ) : null}
        <div className="tb-mini-win">
          <div className="tb-mini-win-bar">
            <span>Assistant</span>
            <div className="tb-mini-win-ctrls">
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="tb-mini-win-body">
            <div className="tb-mini-std-bars">
              <span className="tb-mini-std-bar" style={{ width: '64%', height: 4 }} />
              <span className="tb-mini-std-bar" style={{ width: '84%', height: 4 }} />
              <span className="tb-mini-std-bar" style={{ width: '46%', height: 4 }} />
            </div>
            <div className="tb-mini-win-composer" />
          </div>
        </div>
        <div
          className={`tb-mini-dock ${isGestureMobile ? 'is-gesture' : ''}`}
          data-pos={isMobileViewport ? 'bottom' : settings.dockPosition}
        >
          {isGestureMobile ? (
            <span className="tb-mini-dock-dot" />
          ) : (
            Array.from({ length: dockDots }).map((_, i) => (
              <span key={i} className="tb-mini-dock-dot" />
            ))
          )}
        </div>
      </div>
    );
  };

  const renderLivePreview = () => (
    <div className="tb-setup-right">
      <div
        className="tb-setup-preview-stage"
        onPointerMove={bindParallax}
        onPointerLeave={resetParallax}
      >
        <div className={`tb-setup-preview-frame ${isDark ? 'is-p-dark' : ''}`}>
          {isStandard ? renderStandardPreview() : renderImmersivePreview()}
        </div>
      </div>
      <div className="tb-setup-preview-caption">
        {isStandard ? 'Live Standard Preview' : 'Live Desktop Mode Preview'}
      </div>
    </div>
  );

  return (
    <div
      className={`tb-setup-root ${isExiting ? 'is-exiting' : ''}`}
      role="region"
      aria-label="Toolbox First-Time Setup"
    >
      {/* Ambient 120Hz Backdrop */}
      <div className="tb-setup-ambient" aria-hidden="true">
        <div
          className="tb-setup-wash"
          style={
            !isStandard
              ? { background: wallpaperStyle.background, opacity: isDark ? 0.24 : 0.15 }
              : { opacity: 0 }
          }
        />
        <div className="tb-setup-orb o1" />
        <div className="tb-setup-orb o2" />
        <div className="tb-setup-orb o3" />
        <div className="tb-setup-grid" />
      </div>

      {/* Top Chrome */}
      <header className="tb-setup-chrome">
        <div className={`tb-setup-brand ${showChromeProgress ? 'is-visible' : ''}`}>
          <span className="tb-setup-brand-icon">
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="7" width="18" height="13" rx="3" />
              <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <path d="M3 13h18" />
            </svg>
          </span>
          <span>Toolbox Setup</span>
        </div>

        <button
          type="button"
          className={`tb-setup-mobile-back ${showChromeProgress ? '' : 'is-hidden'}`}
          aria-label="Back"
          onClick={() => goTo(step - 1)}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <div
          className={`tb-setup-progress ${showChromeProgress ? 'is-visible' : ''}`}
          aria-label="Setup progress"
        >
          {[1, 2, 3, 4].map((n) => (
            <span
              key={n}
              className={`tb-setup-pill ${step === n ? 'is-active' : step > n ? 'is-done' : ''}`}
            />
          ))}
        </div>

        <button
          type="button"
          className={`tb-setup-skip ${step === 5 || step === 0 ? 'is-hidden' : ''}`}
          onClick={handleSkipWithoutSetup}
        >
          {isMobileViewport ? 'Skip' : 'Continue without setup'}
        </button>
      </header>

      {/* Main Animated Stage */}
      <main
        className="tb-setup-stage"
        ref={stageRef}
        onPointerDown={onStagePointerDown}
        onPointerUp={onStagePointerUp}
      >
        {/* STEP 0: WELCOME */}
        <section className={panelClass(0)} data-step="0" aria-label="Welcome" aria-hidden={step !== 0}>
          <div className="tb-setup-welcome">
            <div className="tb-setup-logo-stage">
              <svg
                className="tb-setup-logo-svg"
                width="38"
                height="38"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="7" width="18" height="13" rx="3" />
                <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <path d="M3 13h18" />
              </svg>
            </div>

            <h1 className="tb-setup-hero-title">
              <span className="tb-setup-word w1">Welcome</span>
              <span className="tb-setup-word w2">to</span>
              <span className="tb-setup-word w3">Toolbox</span>
            </h1>

            <p className="tb-setup-hero-sub">
              Choose your environment and personalize your workspace in seconds, or jump straight in
              with defaults.
            </p>

            <div className="tb-setup-hero-actions">
              <button
                type="button"
                className="tb-sbtn tb-sbtn-primary"
                onClick={() => {
                  if (useMobilePersonalisedFlow) {
                    kernel.settings.setEnvironmentMode('standard');
                    goTo(1);
                  } else if (isMobileViewport) {
                    kernel.settings.setEnvironmentMode('standard');
                    goTo(2);
                  } else {
                    goTo(1);
                  }
                }}
              >
                Quick Setup
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </button>
              <button type="button" className="tb-sbtn" onClick={handleSkipWithoutSetup}>
                Continue without setup
              </button>
            </div>
          </div>
        </section>

        {/* STEP 1: MOBILE FOCUS PICKER OR DESKTOP ENVIRONMENT */}
        <section className={panelClass(1)} data-step="1" aria-label={useMobilePersonalisedFlow ? 'Choose Focus' : 'Choose Environment'} aria-hidden={step !== 1}>
          {useMobilePersonalisedFlow ? (
            <MobileFocusStep
              selectedProfiles={selectedProfiles}
              onToggleProfile={toggleProfile}
              recommendedCount={mobileRecommendations.uniqueListings.length}
              onBack={() => goTo(0)}
              onSkipTools={() => {
                setSelectedToolIds([]);
                goTo(3);
              }}
              onContinue={() => goTo(2)}
            />
          ) : (
          <div className="tb-setup-env-shell">
            <div>
              <div className="tb-setup-kicker">Step 1 of 4</div>
              <h2 className="tb-setup-heading">Choose your environment</h2>
              <p className="tb-setup-desc">
                Pick the layout that fits how you work. Both include every Toolbox tool and you can
                switch anytime in Settings.
              </p>
            </div>

            <div className="tb-setup-env-grid" role="radiogroup" aria-label="Toolbox environment">
              {(
                [
                  {
                    id: 'standard' as EnvironmentMode,
                    name: 'Standard',
                    tag: 'Focused',
                    desc: isMobileViewport
                      ? 'Clean mobile app with bottom tabs, frosted widgets, and instant full-screen tools.'
                      : 'Clean top navigation, frosted home widgets, and full-page tools with zero desktop chrome.',
                  },
                  ...(!isMobileViewport
                    ? [
                        {
                          id: 'immersive' as EnvironmentMode,
                          name: 'Desktop Mode',
                          tag: 'Desktop OS',
                          desc: 'Multi-window desktop workspace with custom wallpapers, Dock, floating apps, and workspaces.',
                        },
                      ]
                    : []),
                ] as const
              ).map((opt) => {
                const selected = settings.environmentMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`tb-setup-env-card ${selected ? 'is-selected' : ''}`}
                    onClick={() => kernel.settings.setEnvironmentMode(opt.id)}
                  >
                    <div className={`tb-setup-env-visual ${isDark ? 'is-p-dark' : ''}`}>
                      {opt.id === 'standard' ? renderStandardPreview() : renderImmersivePreview()}
                    </div>
                    <div className="tb-setup-env-meta">
                      <div className="tb-setup-env-title-row">
                        <span className="tb-setup-env-name">{opt.name}</span>
                        <span className="tb-setup-env-tag">{opt.tag}</span>
                        <span className="tb-setup-env-check" aria-hidden="true">
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        </span>
                      </div>
                      <p className="tb-setup-env-desc">{opt.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="tb-setup-footer" style={{ paddingTop: 2 }}>
              <button
                type="button"
                className="tb-sbtn tb-setup-desktop-back"
                onClick={() => goTo(0)}
              >
                Back
              </button>
              <button
                type="button"
                className="tb-sbtn tb-sbtn-primary"
                onClick={() => goTo(2)}
              >
                Continue
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>
          )}
        </section>

        {/* STEP 2: MOBILE REVIEW TOOLS OR DESKTOP APPEARANCE */}
        <section className={panelClass(2)} data-step="2" aria-label={useMobilePersonalisedFlow ? 'Review Tools' : 'Appearance'} aria-hidden={step !== 2}>
          {useMobilePersonalisedFlow && runtime ? (
            <MobileReviewToolsStep
              selectedProfiles={selectedProfiles}
              selectedToolIds={selectedToolIds}
              onToggleTool={toggleSelectedTool}
              onClearAll={() => setSelectedToolIds([])}
              onResetRecommended={() =>
                setSelectedToolIds(
                  mobileRecommendations.uniqueListings
                    .map((l) => l.appId)
                    .filter((id) => !runtime.registry.get(id)),
                )
              }
              marketplace={runtime.marketplace}
              installedApps={runtime.registry.store.getState()}
              signedIn={signedIn}
              onBack={() => goTo(1)}
              onSkipTools={() => {
                setSelectedToolIds([]);
                goTo(3);
              }}
              onContinue={() => goTo(3)}
            />
          ) : (
          <div className="tb-setup-card">
            <div className="tb-setup-left">
              <div>
                <div className="tb-setup-kicker">Step 2 of 4</div>
                <h2 className="tb-setup-heading">{isStandard ? 'Look & feel' : 'Make it yours'}</h2>
                <p className="tb-setup-desc">
                  {isStandard
                    ? 'Choose your theme, typography, and Standard surface style.'
                    : 'Pick your theme, typography, and background wallpaper.'}
                </p>
              </div>

              <div className="tb-setup-field">
                <span className="tb-setup-label">Appearance</span>
                <div className="tb-setup-seg" role="radiogroup" aria-label="Theme">
                  {(['system', 'light', 'dark'] as ThemePreference[]).map((pref) => (
                    <button
                      key={pref}
                      type="button"
                      className={`tb-setup-seg-btn ${settings.theme === pref ? 'is-active' : ''}`}
                      onClick={() => kernel.settings.setTheme(pref)}
                    >
                      {pref[0]!.toUpperCase() + pref.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="tb-setup-field">
                <span className="tb-setup-label">Typography</span>
                <div className="tb-setup-seg" role="radiogroup" aria-label="Font family">
                  {(['geist', 'manrope', 'system'] as TypographyPreset[]).map((font) => (
                    <button
                      key={font}
                      type="button"
                      className={`tb-setup-seg-btn ${settings.typography === font ? 'is-active' : ''}`}
                      onClick={() => kernel.settings.setTypography(font)}
                    >
                      {font[0]!.toUpperCase() + font.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {isStandard ? (
                <>
                  <div className="tb-setup-field">
                    <span className="tb-setup-label">Surface Style</span>
                    <div className="tb-setup-seg" role="radiogroup" aria-label="Surface style">
                      {(
                        [
                          { id: 'frosted' as StandardSurfaceStyle, label: 'Soft Frosted' },
                          { id: 'flat' as StandardSurfaceStyle, label: 'Crisp Flat' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`tb-setup-seg-btn ${settings.standardSurfaceStyle === opt.id ? 'is-active' : ''}`}
                          onClick={() => kernel.settings.setStandardSurfaceStyle(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tb-setup-field">
                    <span className="tb-setup-label">Layout Density</span>
                    <div className="tb-setup-seg" role="radiogroup" aria-label="Layout density">
                      {(
                        [
                          { id: 'comfortable' as StandardDensity, label: 'Comfortable' },
                          { id: 'compact' as StandardDensity, label: 'Compact' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`tb-setup-seg-btn ${settings.standardDensity === opt.id ? 'is-active' : ''}`}
                          onClick={() => kernel.settings.setStandardDensity(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="tb-setup-field">
                  <div className="tb-setup-label">
                    <span>Wallpaper</span>
                    <span style={{ color: 'var(--tb-text-muted)', fontWeight: 400 }}>
                      {currentWallpaperLabel}
                    </span>
                  </div>
                  <div className="tb-setup-swatches">
                    {WALLPAPER_PRESETS.map((wp) => (
                      <button
                        key={wp.id}
                        type="button"
                        className={`tb-setup-swatch ${settings.wallpaper === wp.id ? 'is-active' : ''}`}
                        style={{ background: isDark ? wp.darkCss : wp.lightCss }}
                        title={wp.label}
                        aria-label={wp.label}
                        onClick={() => kernel.settings.setWallpaper(wp.id)}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                    <button
                      type="button"
                      className="tb-sbtn tb-sbtn-sm"
                      onClick={() => kernel.settings.randomizeWallpaper()}
                    >
                      Randomize
                    </button>
                    <button
                      type="button"
                      className="tb-sbtn tb-sbtn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload Image
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        void handleWallpaperUpload(e.target.files?.[0]);
                        e.currentTarget.value = '';
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="tb-setup-footer">
                <button
                  type="button"
                  className="tb-sbtn tb-setup-desktop-back"
                  onClick={() => goTo(isMobileViewport ? 0 : 1)}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="tb-sbtn tb-sbtn-primary"
                  onClick={() => goTo(3)}
                >
                  Continue
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>

            {renderLivePreview()}
          </div>
          )}
        </section>

        {/* STEP 3: MOBILE APPEARANCE (NO WIDGETS) OR DESKTOP WORKSPACE */}
        <section className={panelClass(3)} data-step="3" aria-label={useMobilePersonalisedFlow ? 'Appearance' : 'Workspace'} aria-hidden={step !== 3}>
          {useMobilePersonalisedFlow ? (
            <div className="tb-setup-card is-centered" style={{ maxWidth: 520 }}>
              <div className="tb-setup-left">
                <div>
                  <div className="tb-setup-kicker">Step 3 of 4</div>
                  <h2 className="tb-setup-heading">Appearance</h2>
                  <p className="tb-setup-desc">
                    Choose your theme and typography. You can adjust this anytime in You → Settings.
                  </p>
                </div>

                <div className="tb-setup-field">
                  <span className="tb-setup-label">Appearance</span>
                  <div className="tb-setup-seg" role="radiogroup" aria-label="Theme">
                    {(['system', 'light', 'dark'] as ThemePreference[]).map((pref) => (
                      <button
                        key={pref}
                        type="button"
                        className={`tb-setup-seg-btn ${settings.theme === pref ? 'is-active' : ''}`}
                        onClick={() => kernel.settings.setTheme(pref)}
                      >
                        {pref[0]!.toUpperCase() + pref.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="tb-setup-field">
                  <span className="tb-setup-label">Typography</span>
                  <div className="tb-setup-seg" role="radiogroup" aria-label="Font family">
                    {(['geist', 'manrope', 'system'] as TypographyPreset[]).map((font) => (
                      <button
                        key={font}
                        type="button"
                        className={`tb-setup-seg-btn ${settings.typography === font ? 'is-active' : ''}`}
                        onClick={() => kernel.settings.setTypography(font)}
                      >
                        {font[0]!.toUpperCase() + font.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="tb-setup-footer">
                  <button
                    type="button"
                    className="tb-sbtn tb-setup-desktop-back"
                    onClick={() => goTo(2)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="tb-sbtn tb-sbtn-primary"
                    onClick={() => goTo(4)}
                  >
                    Continue
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <div className="tb-setup-card">
            <div className="tb-setup-left">
              <div>
                <div className="tb-setup-kicker">Step 3 of 4</div>
                <h2 className="tb-setup-heading">
                  {isStandard ? 'Standard workspace' : 'Desktop Mode'}
                </h2>
                <p className="tb-setup-desc">
                  {isStandard
                    ? 'Set your start view, command bar, and frosted home widgets.'
                    : 'Configure your Dock, shortcuts, and pinned apps.'}
                </p>
              </div>

              {isStandard ? (
                <>
                  <div className="tb-setup-field">
                    <span className="tb-setup-label">Start Page</span>
                    <div className="tb-setup-seg" role="radiogroup" aria-label="Start page">
                      {(
                        [
                          { id: 'home' as StandardStartPage, label: 'Home' },
                          { id: 'tools' as StandardStartPage, label: 'Tools' },
                          { id: 'assistant' as StandardStartPage, label: 'Assistant' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`tb-setup-seg-btn ${settings.standardStartPage === opt.id ? 'is-active' : ''}`}
                          onClick={() => kernel.settings.setStandardStartPage(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className="tb-setup-toggle"
                    role="switch"
                    tabIndex={0}
                    aria-checked={settings.standardShowWidgets}
                    onClick={() =>
                      kernel.settings.setStandardShowWidgets(!settings.standardShowWidgets)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        kernel.settings.setStandardShowWidgets(!settings.standardShowWidgets);
                      }
                    }}
                  >
                    <div>
                      <div className="tb-setup-toggle-title">Home Widgets</div>
                      <div className="tb-setup-toggle-sub">
                        Show frosted quick-glance cards on Home
                      </div>
                    </div>
                    <span className="tb-setup-switch" />
                  </div>

                  <div
                    className="tb-setup-toggle"
                    role="switch"
                    tabIndex={0}
                    aria-checked={settings.standardShowCommandBar}
                    onClick={() =>
                      kernel.settings.setStandardShowCommandBar(!settings.standardShowCommandBar)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        kernel.settings.setStandardShowCommandBar(!settings.standardShowCommandBar);
                      }
                    }}
                  >
                    <div>
                      <div className="tb-setup-toggle-title">Quick Command Bar</div>
                      <div className="tb-setup-toggle-sub">
                        Search tools or ask Assistant right from Home
                      </div>
                    </div>
                    <span className="tb-setup-switch" />
                  </div>

                  <div className="tb-setup-field">
                    <span className="tb-setup-label">Pinned Home Widgets</span>
                    <div className="tb-setup-chips">
                      {STANDARD_WIDGET_OPTIONS.map((w) => (
                        <button
                          key={w}
                          type="button"
                          className={`tb-setup-chip ${settings.standardWidgets.includes(w) ? 'is-active' : ''}`}
                          onClick={() => toggleStandardWidget(w)}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {isMobileViewport ? (
                    <div className="tb-setup-field">
                      <span className="tb-setup-label">Navigation Style</span>
                      <div className="tb-setup-seg" role="radiogroup" aria-label="Navigation style">
                        {(
                          [
                            { id: 'dock' as MobileNavStyle, label: 'Floating Dock' },
                            { id: 'gesture' as MobileNavStyle, label: 'Gesture Bar' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`tb-setup-seg-btn ${settings.mobileNavStyle === opt.id ? 'is-active' : ''}`}
                            onClick={() => kernel.settings.setMobileNavStyle(opt.id)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="tb-setup-field">
                      <span className="tb-setup-label">Dock Position</span>
                      <div className="tb-setup-seg" role="radiogroup" aria-label="Dock position">
                        {(['bottom', 'left', 'right'] as DockPosition[]).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            className={`tb-setup-seg-btn ${settings.dockPosition === pos ? 'is-active' : ''}`}
                            onClick={() => kernel.settings.setDockPosition(pos)}
                          >
                            {pos[0]!.toUpperCase() + pos.slice(1)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!isMobileViewport ? (
                    <div
                      className="tb-setup-toggle"
                      role="switch"
                      tabIndex={0}
                      aria-checked={settings.showDesktopIcons}
                      onClick={() =>
                        kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons);
                        }
                      }}
                    >
                      <div>
                        <div className="tb-setup-toggle-title">Show Desktop Icons</div>
                        <div className="tb-setup-toggle-sub">
                          Keep quick shortcuts visible on your canvas
                        </div>
                      </div>
                      <span className="tb-setup-switch" />
                    </div>
                  ) : null}

                  <div
                    className="tb-setup-toggle"
                    role="switch"
                    tabIndex={0}
                    aria-checked={settings.clock24h}
                    onClick={() => kernel.settings.setClock24h(!settings.clock24h)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        kernel.settings.setClock24h(!settings.clock24h);
                      }
                    }}
                  >
                    <div>
                      <div className="tb-setup-toggle-title">24-Hour Clock</div>
                      <div className="tb-setup-toggle-sub">Display 14:30 instead of 2:30 PM</div>
                    </div>
                    <span className="tb-setup-switch" />
                  </div>

                  <div className="tb-setup-field">
                    <span className="tb-setup-label">Pinned Dock Apps</span>
                    <div className="tb-setup-chips">
                      {DOCK_APP_OPTIONS.map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          className={`tb-setup-chip ${settings.pinnedApps.includes(app.id) ? 'is-active' : ''}`}
                          onClick={() => toggleDockApp(app.id)}
                        >
                          {app.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="tb-setup-footer">
                <button
                  type="button"
                  className="tb-sbtn tb-setup-desktop-back"
                  onClick={() => goTo(2)}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="tb-sbtn tb-sbtn-primary"
                  onClick={() => goTo(4)}
                >
                  Continue
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>

            {renderLivePreview()}
          </div>
          )}
        </section>

        {/* STEP 4: OPTIONAL ACCOUNT */}
        <section className={panelClass(4)} data-step="4" aria-label="Account" aria-hidden={step !== 4}>
          <div className="tb-setup-card is-centered">
            <div className="tb-setup-left">
              <div>
                <div className="tb-setup-kicker">Step 4 of 4 — Optional</div>
                <h2 className="tb-setup-heading">Sync your workspace</h2>
                <p className="tb-setup-desc">
                  Sign in to sync settings and files across devices, or continue locally without an
                  account.
                </p>
              </div>

              {auth.status === 'authenticated' && auth.user ? (
                <div className="tb-setup-guest-box">
                  <div>
                    <div className="tb-setup-toggle-title">Signed in as {auth.user.displayName}</div>
                    <div className="tb-setup-toggle-sub">{auth.user.email}</div>
                  </div>
                  <button
                    type="button"
                    className="tb-sbtn tb-sbtn-sm"
                    onClick={() => kernel.auth.signOut()}
                  >
                    Sign out
                  </button>
                </div>
              ) : (
                <>
                  <div className="tb-setup-field">
                    <label className="tb-setup-label" htmlFor="tb-setup-email">
                      Email address (optional)
                    </label>
                    <div className="tb-setup-glow-field">
                      <input
                        id="tb-setup-email"
                        className="tb-setup-input"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tb-setup-field">
                    <label className="tb-setup-label" htmlFor="tb-setup-password">
                      Password (optional)
                    </label>
                    <div className="tb-setup-glow-field">
                      <input
                        id="tb-setup-password"
                        className="tb-setup-input"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  {authError ? <div className="tb-setup-auth-error">{authError}</div> : null}

                  <div className="tb-setup-guest-box">
                    <div>
                      <div className="tb-setup-toggle-title">No account required</div>
                      <div className="tb-setup-toggle-sub">
                        Use Toolbox right away with local storage. Sign in anytime later.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="tb-sbtn tb-sbtn-sm"
                      onClick={() => finishAndEnter(false)}
                    >
                      Continue as Guest
                    </button>
                  </div>
                </>
              )}

              <div className="tb-setup-footer">
                <button
                  type="button"
                  className="tb-sbtn tb-setup-desktop-back"
                  onClick={() => goTo(3)}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="tb-sbtn tb-sbtn-primary"
                  disabled={signingIn}
                  onClick={() => void handleFinishWithAccountOrGuest()}
                >
                  {signingIn ? 'Signing in…' : 'Finish & Launch'}
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* STEP 5: PREPARING / LAUNCH OUTRO */}
        <section className={panelClass(5)} data-step="5" aria-label="Launching Toolbox" aria-hidden={step !== 5}>
          <div className={`tb-setup-launch ${launchReady ? 'is-ready' : ''}`}>
            <div className="tb-setup-orbital">
              <div className="tb-setup-ring" />
              <div className="tb-setup-ring r2" />
              <div className="tb-setup-check">
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </div>
            </div>
            <div>
              <h2 className="tb-setup-heading" style={{ marginBottom: 6 }}>
                {installProgress && installProgress.done < installProgress.total
                  ? `Installing ${installProgress.done + 1} of ${installProgress.total}…`
                  : launchReady
                    ? installProgress && installProgress.failed.length > 0
                      ? 'Setup finished with warnings'
                      : 'Ready'
                    : skippedDefaults
                      ? 'Applying default settings…'
                      : `Preparing ${isStandard ? 'Standard workspace' : 'Desktop Mode'}…`}
              </h2>
              <p className="tb-setup-desc">
                {installProgress && installProgress.currentName
                  ? `Installing ${installProgress.currentName}`
                  : installProgress && installProgress.failed.length > 0
                    ? `${installProgress.failed.length} tool(s) could not be installed. You can retry or continue into Toolbox.`
                    : skippedDefaults
                      ? 'Launching Toolbox with clean guest defaults.'
                      : 'Applying your preferences and opening Toolbox.'}
              </p>
              {installProgress && installProgress.failed.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 14 }}>
                  <button
                    type="button"
                    className="tb-sbtn"
                    onClick={() => {
                      const retryIds = installProgress.failed.map((f) => f.appId);
                      setLaunchReady(false);
                      void runSelectedToolInstalls(retryIds).then((failed) => {
                        if (failed.length === 0) completeLaunchTransition(false);
                        else setLaunchReady(true);
                      });
                    }}
                  >
                    Retry failed
                  </button>
                  <button
                    type="button"
                    className="tb-sbtn tb-sbtn-primary"
                    onClick={() => completeLaunchTransition(false)}
                  >
                    Open Toolbox
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
