import '../../../legacy-toolbox/css/app-update.css';
import '../../../legacy-toolbox/css/text-actions.css';
import './legacy-overlays.css';
import type { ToolboxKernel } from '@kernel/kernel';
import {
  resolveLegacyToolAppId,
  resolveLegacyToolRoute,
} from '@apps/store-tools/legacy-tool-catalog';
import { installAuthBridge } from './auth-bridge';
import { installSettingsBridge } from './settings-bridge';
import { installFilesystemBridge } from './fs-bridge';
import { installMusicShortcut } from '../../../legacy-toolbox/js/lib/music/popup.js';

export interface LegacyNavRequest {
  kind: 'home' | 'tools' | 'tool' | 'files' | 'assistant' | 'settings' | 'account';
  appId?: string;
  legacyId?: string;
  query?: string;
  args?: Record<string, unknown>;
}

let backgroundServicesStarted = false;

/**
 * Boots all global services from main's `js/app.js` once per page session:
 * - Auth bridge (OAuth redirect parsing, session-keeper JWT auto-refresh, idle session validation & profile sync)
 * - Bidirectional Settings bridge (kernel.settings <-> legacy settings.js + toolbox_theme + theme-color meta)
 * - Bidirectional Filesystem bridge (kernel.vfs <-> legacy filesystem.js)
 * - Admin access, supporter profile, reminder clock, automation clock, message notifications,
 *   owner broadcasts, live update watcher, persistent Music Ctrl+M popup shortcut,
 *   file-surface drag/drop & preview layer, text selection actions, placeholder learning, and PWA mode.
 */
export function installLegacyRuntimeBridges(kernel: ToolboxKernel): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(installAuthBridge(kernel));
  cleanups.push(installSettingsBridge(kernel));
  cleanups.push(installFilesystemBridge(kernel));

  if (!backgroundServicesStarted && typeof window !== 'undefined') {
    backgroundServicesStarted = true;
    try {
      installMusicShortcut();
    } catch {
      /* ignore in non-browser tests */
    }
    // Load and start main's non-blocking global services asynchronously so first paint stays instant.
    void Promise.allSettled([
      import('../../../legacy-toolbox/js/lib/admin-access.js').then((m) => m.installAdminAccess?.()),
      import('../../../legacy-toolbox/js/lib/supporter.js').then((m) => m.initSupporterProfile?.()),
      import('../../../legacy-toolbox/js/lib/reminders.js').then((m) => m.startReminderClock?.()),
      import('../../../legacy-toolbox/js/lib/automations.js').then((m) => m.startAutomationClock?.()),
      import('../../../legacy-toolbox/js/lib/message-notifications.js').then((m) =>
        m.initMessageNotifications?.(),
      ),
      import('../../../legacy-toolbox/js/lib/broadcasts.js').then((m) => m.startBroadcasts?.()),
      import('../../../legacy-toolbox/js/lib/app-update.js').then((m) => m.installAppUpdate?.()),
      import('../../../legacy-toolbox/js/lib/file-surface.js').then((m) => m.installFileSurface?.()),
      import('../../../legacy-toolbox/js/lib/text-actions.js').then((m) => m.installTextActions?.()),
      import('../../../legacy-toolbox/js/lib/personalization.js').then((m) =>
        m.installPlaceholderLearning?.(),
      ),
      import('../../../legacy-toolbox/js/lib/web-app.js').then((m) => m.installWebAppMode?.()),
    ]);
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        /* ignore cleanup errors */
      }
    }
  };
}

/**
 * Resolves a legacy hash or tool ID (`#pdf-editor`, `#json-formatter`, `#tool/notes`,
 * `#files/<id>`, `#saved`, `#assistant?research=...`, `#settings`, `#account`,
 * `#about`, `#support`, `#donate`, `#spaces/<code>`, `#set-new-password`, `#verify-pending`)
 * into a structured Rebirth navigation request while honoring all 60+ `TOOL_MERGES`.
 */
export function parseLegacyRouteHash(rawHash: string): LegacyNavRequest | null {
  const withoutHash = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!withoutHash) return null;

  const qIdx = withoutHash.indexOf('?');
  const pathPart = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).trim();
  const rawQuery = qIdx >= 0 ? withoutHash.slice(qIdx) : '';
  const params = new URLSearchParams(rawQuery.startsWith('?') ? rawQuery.slice(1) : '');
  const lower = pathPart.toLowerCase();

  if (lower === 'home') {
    return { kind: 'home' };
  }
  if (lower === 'tools') {
    return { kind: 'tools' };
  }
  if (lower === 'files' || lower === 'saved' || lower.startsWith('files/') || lower.startsWith('saved/')) {
    const fileId = pathPart.includes('/') ? decodeURIComponent(pathPart.slice(pathPart.indexOf('/') + 1)) : undefined;
    return {
      kind: 'files',
      appId: 'com.toolbox.files',
      args: fileId ? { fileId } : undefined,
    };
  }
  if (lower === 'assistant' || lower.startsWith('assistant/')) {
    const research = params.get('research') || undefined;
    const prompt = params.get('prompt') || undefined;
    return {
      kind: 'assistant',
      appId: 'com.toolbox.assistant',
      query: rawQuery || undefined,
      args: research || prompt ? { ...(research ? { research } : {}), ...(prompt ? { prompt } : {}) } : undefined,
    };
  }
  if (lower === 'about' || lower === 'support') {
    return { kind: 'settings', appId: 'com.toolbox.settings', args: { section: 'about' } };
  }
  if (lower === 'donate' || lower === 'upgrade') {
    return { kind: 'settings', appId: 'com.toolbox.settings', args: { section: 'upgrade' } };
  }
  if (lower === 'settings' || lower.startsWith('settings/')) {
    const sec = lower.includes('/') ? lower.slice('settings/'.length) : params.get('section') || undefined;
    const toolId = sec?.startsWith('tool:') ? sec.slice('tool:'.length) : params.get('tool') || undefined;
    return {
      kind: 'settings',
      appId: 'com.toolbox.settings',
      args: toolId
        ? { section: 'tools', toolId }
        : sec
          ? { section: sec }
          : undefined,
    };
  }
  if (
    lower === 'account' ||
    lower === 'set-new-password' ||
    lower === 'reset' ||
    lower === 'reset-password' ||
    lower === 'verify-pending'
  ) {
    return {
      kind: 'account',
      appId: 'com.toolbox.settings',
      args: { section: 'account', authFlow: lower !== 'account' ? lower : undefined },
    };
  }
  // #spaces/<code> -> #messaging?code=<code>
  if (lower.startsWith('spaces/')) {
    const code = pathPart.slice('spaces/'.length).trim();
    const msgAppId = resolveLegacyToolAppId('messaging');
    if (msgAppId) {
      const nextQuery = code ? `?code=${encodeURIComponent(code)}` : rawQuery;
      return {
        kind: 'tool',
        appId: msgAppId,
        legacyId: 'messaging',
        query: nextQuery || undefined,
        args: { query: nextQuery || undefined, code: code || undefined },
      };
    }
  }

  const toolSlug = lower.startsWith('tool/') ? pathPart.slice('tool/'.length) : pathPart;
  const resolved = resolveLegacyToolRoute(`${toolSlug}${rawQuery}`);
  if (resolved) {
    if (resolved.appId === 'com.toolbox.assistant') {
      return {
        kind: 'assistant',
        appId: 'com.toolbox.assistant',
        query: resolved.query || undefined,
      };
    }
    return {
      kind: 'tool',
      appId: resolved.appId,
      legacyId: resolved.legacyId,
      query: resolved.query || undefined,
      args: resolved.query ? { query: resolved.query } : undefined,
    };
  }

  return null;
}

/**
 * Listens for hash navigation (`window.location.hash = '#pdf-editor'`, `#json-formatter`,
 * `#spaces/abc`, `#about`, `#donate`) and custom events (`toolbox:open-tool`,
 * `toolbox:reopen-tool`, `toolbox:open-account`, `toolbox:open-settings`,
 * `toolbox:assistant-ask`, `toolbox:maps-handoff`, `toolbox:mail-intent`,
 * `toolbox:lab3d-open`, `toolbox:music-open`) emitted by legacy tools, interop handoffs,
 * text selection actions, and Assistant result cards, routing them natively into the
 * active Rebirth shell (`StandardShell` or `DesktopShell`).
 */
export function subscribeLegacyNavigation(
  onNavigate: (req: LegacyNavRequest) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleHash = () => {
    const req = parseLegacyRouteHash(window.location.hash);
    if (!req) return;
    onNavigate(req);
    // Preserve query params temporarily if a tool needs to read them from location.hash,
    // otherwise clear the hash so repeated clicks to the same route re-trigger cleanly.
    if (!req.query) {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      } catch {
        /* ignore */
      }
    }
  };

  const handleOpenTool = (ev: Event) => {
    const detail = (
      ev as CustomEvent<{ toolId?: string; id?: string; query?: string; args?: Record<string, unknown> }>
    ).detail;
    const rawId = detail?.toolId || detail?.id;
    if (!rawId) return;
    const suffix = detail?.query ? (detail.query.startsWith('?') ? detail.query : `?${detail.query}`) : '';
    const req = parseLegacyRouteHash(`#${rawId}${suffix}`);
    if (req) {
      onNavigate({ ...req, args: { ...req.args, ...detail?.args } });
    }
  };

  const handleOpenAccount = () => {
    onNavigate({ kind: 'account', appId: 'com.toolbox.settings', args: { section: 'account' } });
  };

  const handleOpenSettings = (ev: Event) => {
    const detail = (ev as CustomEvent<{ section?: string; toolId?: string }>).detail;
    const rawSec = detail?.section || '';
    if (rawSec.startsWith('tool:')) {
      onNavigate({
        kind: 'settings',
        appId: 'com.toolbox.settings',
        args: { section: 'tools', toolId: rawSec.slice('tool:'.length) },
      });
      return;
    }
    onNavigate({
      kind: 'settings',
      appId: 'com.toolbox.settings',
      args: {
        ...(rawSec ? { section: rawSec } : {}),
        ...(detail?.toolId ? { toolId: detail.toolId, section: 'tools' } : {}),
      },
    });
  };

  const handleAssistantAsk = (ev: Event) => {
    const detail = (ev as CustomEvent<{ prompt?: string; send?: boolean; context?: unknown }>).detail;
    const prompt = typeof detail?.prompt === 'string' ? detail.prompt : '';
    onNavigate({
      kind: 'assistant',
      appId: 'com.toolbox.assistant',
      args: { ...(prompt ? { prompt } : {}), ...(detail?.send ? { autoSend: true } : {}) },
    });
  };

  const routeToolById = (legacyId: string, extraArgs?: Record<string, unknown>) => {
    const appId = resolveLegacyToolAppId(legacyId);
    if (!appId) return;
    onNavigate({ kind: 'tool', appId, legacyId, args: extraArgs });
  };

  const handleMapsHandoff = () => routeToolById('interactive-map');
  const handleMailIntent = () => routeToolById('mail');
  const handleLab3dOpen = () => routeToolById('3d-lab');
  const handleMusicOpen = () => {
    // Only navigate to Music page if the Music popup isn't already open
    if (document.querySelector('.mu-pop')) return;
    routeToolById('music');
  };

  window.addEventListener('hashchange', handleHash);
  window.addEventListener('toolbox:open-tool', handleOpenTool);
  window.addEventListener('toolbox:reopen-tool', handleOpenTool);
  window.addEventListener('toolbox:open-account', handleOpenAccount);
  window.addEventListener('toolbox:open-settings', handleOpenSettings);
  window.addEventListener('toolbox:assistant-ask', handleAssistantAsk);
  window.addEventListener('toolbox:maps-handoff', handleMapsHandoff);
  window.addEventListener('toolbox:mail-intent', handleMailIntent);
  window.addEventListener('toolbox:lab3d-open', handleLab3dOpen);
  window.addEventListener('toolbox:music-open', handleMusicOpen);

  // Also honor an initial deep-link hash on first load (ignoring OAuth access_token fragments)
  if (window.location.hash && !window.location.hash.includes('access_token=')) {
    handleHash();
  }

  return () => {
    window.removeEventListener('hashchange', handleHash);
    window.removeEventListener('toolbox:open-tool', handleOpenTool);
    window.removeEventListener('toolbox:reopen-tool', handleOpenTool);
    window.removeEventListener('toolbox:open-account', handleOpenAccount);
    window.removeEventListener('toolbox:open-settings', handleOpenSettings);
    window.removeEventListener('toolbox:assistant-ask', handleAssistantAsk);
    window.removeEventListener('toolbox:maps-handoff', handleMapsHandoff);
    window.removeEventListener('toolbox:mail-intent', handleMailIntent);
    window.removeEventListener('toolbox:lab3d-open', handleLab3dOpen);
    window.removeEventListener('toolbox:music-open', handleMusicOpen);
  };
}
