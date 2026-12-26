import type { ToolboxKernel } from '@kernel/kernel';
import {
  parseAuthRedirect,
  syncProfileFromCloud,
  validateSession,
} from '../../../legacy-toolbox/js/lib/supabase.js';
import { installSessionKeeper } from '../../../legacy-toolbox/js/lib/session-keeper.js';

/**
 * Wires Rebirth's kernel.auth directly into main's Supabase auth lifecycle:
 * - parses OAuth redirect fragments/queries on boot (`parseAuthRedirect`)
 * - installs `session-keeper` so JWTs auto-refresh before expiry across every fetch
 * - reconciles `kernel.auth` -> `kernel.entitlements` + profile identity in `kernel.settings`
 * - runs idle `validateSession()` + `syncProfileFromCloud()` to match main's behavior
 */
export function installAuthBridge(kernel: ToolboxKernel): () => void {
  // 1. Capture any OAuth redirect tokens from Google/GitHub sign-in before rendering.
  try {
    const redirected = parseAuthRedirect();
    if (redirected) {
      kernel.auth.syncFromLegacySession();
    }
  } catch {
    /* non-browser or no redirect params */
  }

  // 2. Keep JWT access tokens fresh across all fetch requests (Mail, Messages, S3, Assistant).
  try {
    installSessionKeeper();
  } catch {
    /* ignore in non-browser tests */
  }

  const syncUserToKernel = () => {
    const user = kernel.auth.store.getState().user;
    kernel.entitlements.setAuthenticatedUser(user?.userId ?? null, { email: user?.email ?? null });
    if (user) {
      const curSettings = kernel.settings.store.getState();
      const patch: { displayName?: string; username?: string; profileAvatar?: string } = {};
      if (user.displayName && !curSettings.displayName) {
        patch.displayName = user.displayName;
      }
      if (user.username && !curSettings.username) {
        patch.username = user.username;
      }
      if (user.profilePicture && user.profilePicture !== 'default' && curSettings.profileAvatar === 'default') {
        patch.profileAvatar = user.profilePicture;
      }
      if (Object.keys(patch).length > 0) {
        kernel.settings.setProfileIdentity(patch);
      }
    }
  };

  syncUserToKernel();
  const unsubAuth = kernel.auth.store.subscribe(syncUserToKernel);

  // 3. Validate the stored session and pull cloud profile in the background once settled.
  const scheduleIdle =
    typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? (fn: () => void) => window.requestIdleCallback(fn)
      : (fn: () => void) => setTimeout(fn, 1200);

  scheduleIdle(() => {
    void validateSession()
      .then((validUser) => {
        kernel.auth.syncFromLegacySession();
        if (validUser) {
          return syncProfileFromCloud().then(() => {
            kernel.auth.syncFromLegacySession();
          });
        }
      })
      .catch(() => {});
  });

  return () => {
    unsubAuth();
  };
}
