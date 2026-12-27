import './mobile.css';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import type { MarketplaceListing } from '@runtime/marketplace';
import { PreloadScheduler } from '@runtime/preload-scheduler';
import {
  buildMobileSuggestionPills,
  classifyFileKind,
  MOBILE_MAX_ATTACHMENTS,
  routeMobileTask,
  validateLocalAttachment,
  type MobileSuggestionPill,
  type StagedAttachmentMeta,
} from '@runtime/task-router';
import { openInstallGuide } from '../../../legacy-toolbox/js/lib/install-app.js';
import { installLegacyShellParity } from '../legacy-shell-parity';
import { usePresence } from '../use-presence';
import { useStore } from '../useStore';
import { ExternalConsentSheet } from './ExternalConsentSheet';
import { MobileBottomNav, type MobileTabId } from './MobileBottomNav';
import { MobileExploreView } from './MobileExploreView';
import { MobileHomeView } from './MobileHomeView';
import { MobileMyToolsView } from './MobileMyToolsView';
import { MobileToolHost } from './MobileToolHost';
import { MobileYouView } from './MobileYouView';

const AboutPage = lazy(() => import('../../about/AboutPage'));

export interface MobileShellProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

interface PendingExternalTask {
  prompt: string;
  attachments: StagedAttachmentMeta[];
  oversized?: Array<{ name: string; limitBytes: number }>;
}

function safeAttachFilename(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'file';
}

export function MobileShell({ kernel, runtime }: MobileShellProps) {
  useEffect(() => {
    installLegacyShellParity();
  }, []);

  const settings = useStore(kernel.settings.store);
  const installedApps = useStore(runtime.registry.store);
  const marketplaceState = useStore(runtime.marketplace.store);
  const recentAppIds = useStore(runtime.recentAppIdsStore);
  const instances = useStore(runtime.instancesStore);
  const auth = useStore(kernel.auth.store);

  const [activeTab, setActiveTab] = useState<MobileTabId>('home');
  const [returnTab, setReturnTab] = useState<MobileTabId>('home');
  const [activeTool, setActiveTool] = useState<{
    appId: string;
    instanceId: string;
    title: string;
  } | null>(null);

  // Mobile Home state
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [attachments, setAttachments] = useState<StagedAttachmentMeta[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [pendingConsent, setPendingConsent] = useState<PendingExternalTask | null>(null);
  const [sessionExternalConsent, setSessionExternalConsent] = useState(false);

  // Store & feedback state
  const [busyInstallId, setBusyInstallId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; appId?: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // About sheet
  const [aboutOpen, setAboutOpen] = useState(false);
  const aboutPresence = usePresence(aboutOpen, 320);

  // Cancellable 5-tier preloader (respects user toggle, saveData, slow network, low RAM)
  const preloaderRef = useRef<PreloadScheduler | null>(null);
  if (!preloaderRef.current) {
    preloaderRef.current = new PreloadScheduler();
  }

  const signedIn = auth.status === 'authenticated';
  const storeListings = useMemo(
    () => Object.values(marketplaceState.listings),
    [marketplaceState.listings],
  );

  // Tier 1 intelligent idle warmup (only tools opened >= 2 times, never heavy libraries)
  useEffect(() => {
    if (activeTab !== 'home' || activeTool) {
      preloaderRef.current?.cancelPending();
      return;
    }
    const ids = Object.keys(installedApps);
    preloaderRef.current?.scheduleIdleWarmup(ids, {
      userEnabled: settings.predictivePreloading,
    });
    return () => {
      preloaderRef.current?.cancelPending();
    };
  }, [activeTab, activeTool, installedApps, settings.predictivePreloading]);

  // Cancel speculative preloads when query changes
  useEffect(() => {
    preloaderRef.current?.cancelPending();
  }, [query]);

  // Keep activeTool synced if instance closes externally (e.g. account switch revoking private app)
  useEffect(() => {
    if (activeTool && !instances[activeTool.instanceId]) {
      setActiveTool(null);
    }
  }, [activeTool, instances]);

  const showToast = useCallback((text: string, appId?: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ text, appId });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const closeActiveTool = useCallback(async () => {
    if (!activeTool) return;
    const prev = activeTool;
    setActiveTool(null);
    const rec = runtime.registry.get(prev.appId);
    // Keep mobile RAM bounded: close non-keepAlive instance cleanly on Back
    if (!rec?.manifest.lifecycle?.backgroundKeepAlive) {
      await runtime.closeInstance(prev.instanceId).catch(() => {});
    }
    setActiveTab(returnTab);
  }, [activeTool, returnTab, runtime]);

  const openTool = useCallback(
    async (
      appId: string,
      launchArgs?: Record<string, unknown>,
      originTab: MobileTabId = activeTab,
    ) => {
      preloaderRef.current?.cancelPending();
      try {
        // Enforce single active full-screen tool on mobile to keep memory bounded
        if (activeTool && activeTool.appId !== appId) {
          const prevRec = runtime.registry.get(activeTool.appId);
          if (!prevRec?.manifest.lifecycle?.backgroundKeepAlive) {
            await runtime.closeInstance(activeTool.instanceId).catch(() => {});
          }
        }
        const inst = await runtime.launchApp(appId, launchArgs);
        preloaderRef.current?.recordToolOpen(appId);
        setReturnTab(originTab);
        setActiveTool({
          appId: inst.appId,
          instanceId: inst.instanceId,
          title: inst.manifest.name,
        });
        setSearchFocused(false);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to open tool.');
      }
    },
    [activeTab, activeTool, runtime, showToast],
  );

  const installListing = useCallback(
    async (listing: MarketplaceListing, openAfter = false) => {
      if (busyInstallId) return;
      setBusyInstallId(listing.appId);
      try {
        await runtime.installPackage(listing.manifest, listing.source, {
          installSource: 'store-builtin',
        });
        runtime.marketplace.recordDownload(listing.appId);
        if (openAfter) {
          await openTool(listing.appId);
        } else {
          showToast(`${listing.manifest.name} is ready`, listing.appId);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Installation failed.');
      } finally {
        setBusyInstallId(null);
      }
    },
    [busyInstallId, openTool, runtime, showToast],
  );

  // Stage attached files locally in VFS `/tmp/mobile-attach/...` validated against live VFS quota
  const handleAttachFiles = useCallback(
    async (fileList: FileList | File[]) => {
      setAttachError(null);
      const incoming = Array.from(fileList);
      const slotsLeft = MOBILE_MAX_ATTACHMENTS - attachments.length;
      if (slotsLeft <= 0) {
        setAttachError(`You can attach up to ${MOBILE_MAX_ATTACHMENTS} files at once.`);
        return;
      }
      const batch = incoming.slice(0, slotsLeft);
      if (incoming.length > slotsLeft) {
        setAttachError(`Only the first ${slotsLeft} file(s) were added (maximum ${MOBILE_MAX_ATTACHMENTS}).`);
      }

      const usage = await kernel.vfs.getUsage().catch(() => ({
        totalBytes: 0,
        quotaBytes: 128 * 1024 * 1024,
      }));
      let remaining = Math.max(0, usage.quotaBytes - usage.totalBytes);

      for (const file of batch) {
        const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const kind = classifyFileKind(file.name, file.type);
        const check = validateLocalAttachment({ name: file.name, size: file.size }, remaining);
        if (!check.ok) {
          setAttachError(check.error);
          continue;
        }
        remaining -= file.size;

        const placeholder: StagedAttachmentMeta = {
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          kind,
          status: 'reading',
        };
        setAttachments((prev) => [...prev, placeholder]);

        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const vfsPath = `/tmp/mobile-attach/${id}-${safeAttachFilename(file.name)}`;
          await kernel.vfs.mkdir('/tmp/mobile-attach', { recursive: true }).catch(() => {});
          await kernel.vfs.writeFile(vfsPath, bytes, file.type || undefined);
          setAttachments((prev) =>
            prev.map((a) => (a.id === id ? { ...a, vfsPath, status: 'ready' } : a)),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : `Could not read "${file.name}".`;
          setAttachError(msg);
          setAttachments((prev) =>
            prev.map((a) => (a.id === id ? { ...a, status: 'error', error: msg } : a)),
          );
        }
      }
    },
    [attachments.length, kernel.vfs],
  );

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      setAttachments((prev) => {
        const target = prev.find((a) => a.id === id);
        if (target?.vfsPath) {
          void kernel.vfs.delete(target.vfsPath).catch(() => {});
        }
        return prev.filter((a) => a.id !== id);
      });
      setAttachError(null);
    },
    [kernel.vfs],
  );

  const dispatchAssistantWithFiles = useCallback(
    async (prompt: string, readyAtts: StagedAttachmentMeta[]) => {
      const attachmentPaths = readyAtts
        .map((a) => a.vfsPath)
        .filter((p): p is string => Boolean(p));
      setQuery('');
      setAttachments([]);
      await openTool(
        'com.toolbox.assistant',
        {
          prompt,
          ...(attachmentPaths.length > 0 ? { attachmentPaths, externalConsentGranted: true } : {}),
        },
        'home',
      );
    },
    [openTool],
  );

  const handleSubmitTask = useCallback(
    async (promptText: string) => {
      setAttachError(null);
      const ready = attachments.filter((a) => a.status === 'ready');
      const decision = routeMobileTask({
        query: promptText,
        attachments: ready,
        installedApps,
        mobile: true,
        signedIn,
      });

      if (decision.mode === 'unsupported') {
        setAttachError(decision.message);
        return;
      }

      if (decision.mode === 'local-tool') {
        const filePaths = ready.map((a) => a.vfsPath).filter((p): p is string => Boolean(p));
        const launchArgs =
          filePaths.length > 0
            ? { filePath: filePaths[0], filePaths }
            : undefined;
        if (decision.requiresInstall) {
          const listing = runtime.marketplace.get(decision.appId);
          if (listing) {
            await installListing(listing, false);
          }
        }
        setQuery('');
        setAttachments([]);
        await openTool(decision.appId, launchArgs, 'home');
        return;
      }

      // External Assistant route: require explicit consent whenever files are attached
      if (decision.requiresExternalConsent && ready.length > 0) {
        if (decision.oversizedForExternal && decision.oversizedForExternal.length > 0) {
          setPendingConsent({
            prompt: decision.prompt,
            attachments: ready,
            oversized: decision.oversizedForExternal,
          });
          return;
        }
        if (!sessionExternalConsent) {
          setPendingConsent({
            prompt: decision.prompt,
            attachments: ready,
          });
          return;
        }
      }

      await dispatchAssistantWithFiles(decision.prompt, ready);
    },
    [
      attachments,
      dispatchAssistantWithFiles,
      installListing,
      installedApps,
      openTool,
      runtime.marketplace,
      sessionExternalConsent,
      signedIn,
    ],
  );

  const suggestions = useMemo(
    () =>
      buildMobileSuggestionPills({
        attachments,
        installedApps,
        onboardingProfiles: settings.onboardingProfiles,
        mobile: true,
        signedIn,
      }),
    [attachments, installedApps, settings.onboardingProfiles, signedIn],
  );

  const handleSelectSuggestion = useCallback(
    async (pill: MobileSuggestionPill) => {
      if (pill.kind === 'prompt' && pill.prompt) {
        await handleSubmitTask(pill.prompt);
        return;
      }
      if (pill.appId) {
        if (installedApps[pill.appId]) {
          await openTool(pill.appId, undefined, 'home');
          return;
        }
        const listing = runtime.marketplace.get(pill.appId);
        if (listing) {
          await installListing(listing, true);
        }
      }
    },
    [handleSubmitTask, installListing, installedApps, openTool, runtime.marketplace],
  );

  const handleSelectTab = useCallback(
    (tab: MobileTabId) => {
      preloaderRef.current?.cancelPending();
      if (tab === activeTab && tab === 'home') {
        setSearchFocused(false);
      }
      setActiveTab(tab);
    },
    [activeTab],
  );

  const handlePreloadTool = useCallback(
    (appId: string) => {
      preloaderRef.current?.preloadOnIntent(appId, {
        userEnabled: settings.predictivePreloading,
      });
    },
    [settings.predictivePreloading],
  );

  const hideBottomNav = Boolean(activeTool) || (activeTab === 'home' && searchFocused);

  return (
    <div className="tb-mob-shell" data-testid="mobile-shell">
      <main
        className={`tb-mob-main ${activeTool ? 'is-tool-open' : activeTab === 'home' ? 'is-home-idle' : ''}`}
      >
        {activeTool ? (
          <MobileToolHost
            runtime={runtime}
            instanceId={activeTool.instanceId}
            title={activeTool.title}
            appId={activeTool.appId}
            onBack={() => void closeActiveTool()}
          />
        ) : activeTab === 'home' ? (
          <MobileHomeView
            query={query}
            onQueryChange={setQuery}
            focused={searchFocused}
            onFocusChange={setSearchFocused}
            attachments={attachments}
            attachError={attachError}
            onDismissError={() => setAttachError(null)}
            onAttachFiles={(files) => void handleAttachFiles(files)}
            onRemoveAttachment={handleRemoveAttachment}
            onSubmitTask={(p) => void handleSubmitTask(p)}
            suggestions={suggestions}
            onSelectSuggestion={(pill) => void handleSelectSuggestion(pill)}
            installedApps={installedApps}
            storeListings={storeListings}
            signedIn={signedIn}
            onOpenTool={(id) => void openTool(id, undefined, 'home')}
            onInstallAndOpenTool={(listing) => void installListing(listing, true)}
            onPreloadTool={handlePreloadTool}
            busyInstallId={busyInstallId}
          />
        ) : activeTab === 'explore' ? (
          <MobileExploreView
            runtime={runtime}
            installedApps={installedApps}
            storeListings={storeListings}
            signedIn={signedIn}
            onOpenTool={(id) => void openTool(id, undefined, 'explore')}
            onInstallTool={(listing) => installListing(listing, false)}
            onPreloadTool={handlePreloadTool}
            busyInstallId={busyInstallId}
          />
        ) : activeTab === 'my-tools' ? (
          <MobileMyToolsView
            runtime={runtime}
            installedApps={installedApps}
            recentAppIds={recentAppIds}
            signedIn={signedIn}
            onOpenTool={(id) => void openTool(id, undefined, 'my-tools')}
            onGoExplore={() => setActiveTab('explore')}
            onPreloadTool={handlePreloadTool}
          />
        ) : (
          <MobileYouView
            kernel={kernel}
            onOpenTool={(id) => void openTool(id, undefined, 'you')}
            onOpenAbout={() => setAboutOpen(true)}
            onReopenSetup={() => kernel.settings.setSetupCompleted(false)}
          />
        )}
      </main>

      {!hideBottomNav ? (
        <MobileBottomNav activeTab={activeTab} onSelect={handleSelectTab} />
      ) : null}

      {pendingConsent ? (
        <ExternalConsentSheet
          attachments={pendingConsent.attachments}
          prompt={pendingConsent.prompt}
          oversized={pendingConsent.oversized}
          onConfirm={(remember) => {
            const task = pendingConsent;
            setPendingConsent(null);
            if (remember) setSessionExternalConsent(true);
            void dispatchAssistantWithFiles(task.prompt, task.attachments);
          }}
          onCancel={() => setPendingConsent(null)}
        />
      ) : null}

      {toast ? (
        <div className="tb-mob-toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {toast.appId ? (
              <button
                type="button"
                className="tb-mob-action-pill is-primary"
                onClick={() => {
                  const id = toast.appId!;
                  setToast(null);
                  void openTool(id);
                }}
              >
                Open
              </button>
            ) : null}
            <button
              type="button"
              className="tb-mob-attach-remove"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
            >
              <Icon name="close" size={13} />
            </button>
          </div>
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
              setActiveTab('explore');
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
