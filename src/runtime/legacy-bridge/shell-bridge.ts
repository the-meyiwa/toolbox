import type { ToolboxKernel } from '@kernel/kernel';
import { resolveLegacyToolAppId } from '@apps/store-tools/legacy-tool-catalog';
import { installAuthBridge } from './auth-bridge';
import { installSettingsBridge } from './settings-bridge';
import { installFilesystemBridge } from './fs-bridge';

export interface LegacyNavRequest {
  kind: 'tool' | 'files' | 'assistant' | 'settings' | 'account';
  appId?: string;
  legacyId?: string;
  args?: Record<string, unknown>;
}

let backgroundServicesStarted = false;

/**
 * Boots all global services from main's `js/app.js` once per page session:
 * - Auth bridge (OAuth redirect parsing, session-keeper JWT auto-refresh, idle session validation & profile sync)
 * - Bidirectional Settings bridge (kernel.settings <-> legacy settings.js + toolbox_theme)
 * - Bidirectional Filesystem bridge (kernel.vfs <-> legacy filesystem.js)
 * - Admin access, supporter profile, reminder clock, automation clock, message notifications,
 *   file-surface drag/drop & preview layer, and placeholder learning.
 */
export function installLegacyRuntimeBridges(kernel: ToolboxKernel): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(installAuthBridge(kernel));
  cleanups.push(installSettingsBridge(kernel));
  cleanups.push(installFilesystemBridge(kernel));

  if (!backgroundServicesStarted && typeof window !== 'undefined') {
    backgroundServicesStarted = true;
    // Load and start main's non-blocking global services asynchronously so first paint stays instant.
    void Promise.allSettled([
      import('../../../legacy-toolbox/js/lib/admin-access.js').then((m) => m.installAdminAccess?.()),
      import('../../../legacy-toolbox/js/lib/supporter.js').then((m) => m.initSupporterProfile?.()),
      import('../../../legacy-toolbox/js/lib/reminders.js').then((m) => m.startReminderClock?.()),
      import('../../../legacy-toolbox/js/lib/automations.js').then((m) => m.startAutomationClock?.()),
      import('../../../legacy-toolbox/js/lib/message-notifications.js').then((m) =>
        m.initMessageNotifications?.(),
      ),
      import('../../../legacy-toolbox/js/lib/file-surface.js').then((m) => m.installFileSurface?.()),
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
 * Resolves a legacy hash or tool ID (`#pdf-editor`, `#tool/notes`, `#files`, `#saved`,
 * `#assistant`, `#settings`, `#account`) into a structured Rebirth navigation request.
 */
export function parseLegacyRouteHash(rawHash: string): LegacyNavRequest | null {
  const clean = String(rawHash || '')
    .replace(/^#\/?/, '')
    .split('?')[0]
    ?.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (lower === 'files' || lower === 'saved' || lower.startsWith('files/') || lower.startsWith('saved/')) {
    return { kind: 'files', appId: 'com.toolbox.files' };
  }
  if (lower === 'assistant' || lower.startsWith('assistant/')) {
    return { kind: 'assistant', appId: 'com.toolbox.assistant' };
  }
  if (lower === 'settings') {
    return { kind: 'settings', appId: 'com.toolbox.settings' };
  }
  if (lower === 'account') {
    return { kind: 'account', appId: 'com.toolbox.settings', args: { section: 'account' } };
  }
  const toolSlug = lower.startsWith('tool/') ? lower.slice('tool/'.length) : lower;
  const appId = resolveLegacyToolAppId(toolSlug);
  if (appId) {
    return { kind: 'tool', appId, legacyId: toolSlug };
  }
  return null;
}

/**
 * Listens for hash navigation (`window.location.hash = '#pdf-editor'`) and custom events
 * (`toolbox:open-tool`, `toolbox:open-account`, `toolbox:reopen-tool`, `toolbox:assistant-drop`)
 * emitted by legacy tools, interop handoffs, and Assistant result cards, routing them natively
 * into the active Rebirth shell (`StandardShell` or `DesktopShell`).
 */
export function subscribeLegacyNavigation(
  onNavigate: (req: LegacyNavRequest) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleHash = () => {
    const req = parseLegacyRouteHash(window.location.hash);
    if (!req) return;
    onNavigate(req);
    // Clear the hash after routing so repeated clicks to the same tool re-trigger hashchange cleanly.
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } catch {
      /* ignore */
    }
  };

  const handleOpenTool = (ev: Event) => {
    const detail = (ev as CustomEvent<{ toolId?: string; id?: string; args?: Record<string, unknown> }>).detail;
    const rawId = detail?.toolId || detail?.id;
    if (!rawId) return;
    const req = parseLegacyRouteHash(`#${rawId}`);
    if (req) {
      onNavigate({ ...req, args: { ...req.args, ...detail?.args } });
    }
  };

  const handleOpenAccount = () => {
    onNavigate({ kind: 'account', appId: 'com.toolbox.settings', args: { section: 'account' } });
  };

  window.addEventListener('hashchange', handleHash);
  window.addEventListener('toolbox:open-tool', handleOpenTool);
  window.addEventListener('toolbox:reopen-tool', handleOpenTool);
  window.addEventListener('toolbox:open-account', handleOpenAccount);

  // Also honor an initial deep-link hash on first load (ignoring OAuth access_token fragments)
  if (window.location.hash && !window.location.hash.includes('access_token=')) {
    handleHash();
  }

  return () => {
    window.removeEventListener('hashchange', handleHash);
    window.removeEventListener('toolbox:open-tool', handleOpenTool);
    window.removeEventListener('toolbox:reopen-tool', handleOpenTool);
    window.removeEventListener('toolbox:open-account', handleOpenAccount);
  };
}
