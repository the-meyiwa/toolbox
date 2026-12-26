import { createStore, type Store } from '../store';

export type SubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired';
export type AccountRole = 'guest' | 'standard' | 'developer' | 'admin';

const ADMIN_OWNER_EMAILS = new Set([
  'meyigbenee@gmail.com',
  'meyigbenee@icloud.com',
  'laoluwaabiodun1@gmail.com',
]);

export type Capability =
  | 'app.install.community'
  | 'app.run'
  | 'cloud.sync'
  | 'dev.studio.local'
  | 'dev.account.manage'
  | 'dev.publish'
  | 'dev.analytics'
  | 'dev.monetize';

export interface UserEntitlementProfile {
  accountId: string | null;
  authenticated: boolean;
  email?: string | null;
  role?: AccountRole;
  cloudSyncEnabled: boolean;
  cloudQuotaBytes: number;
}

export interface DeveloperEntitlementProfile {
  registered: boolean;
  developerId: string | null;
  publisherName: string | null;
  verified: boolean;
  subscriptionStatus: SubscriptionStatus;
  provider?: string;
  currentPeriodEnd: number | null;
}

export interface EntitlementSnapshot {
  user: UserEntitlementProfile;
  developer: DeveloperEntitlementProfile;
  syncedAt: number | null;
  source: 'local-default' | 'server';
}

const DEFAULT_SNAPSHOT: EntitlementSnapshot = {
  user: {
    accountId: null,
    authenticated: false,
    email: null,
    role: 'guest',
    cloudSyncEnabled: false,
    cloudQuotaBytes: 128 * 1024 * 1024,
  },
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

export class EntitlementService {
  readonly store: Store<EntitlementSnapshot>;

  constructor(initial: EntitlementSnapshot = structuredClone(DEFAULT_SNAPSHOT)) {
    this.store = createStore<EntitlementSnapshot>(initial);
  }

  getAccountRole(): AccountRole {
    const snap = this.store.getState();
    if (!snap.user.authenticated) return 'guest';
    if (snap.user.role === 'admin') return 'admin';
    if (snap.user.email && ADMIN_OWNER_EMAILS.has(snap.user.email.toLowerCase().trim())) {
      return 'admin';
    }
    if (snap.user.role === 'developer' || snap.developer.registered) {
      return 'developer';
    }
    return 'standard';
  }

  isDeveloper(): boolean {
    const role = this.getAccountRole();
    return role === 'developer' || role === 'admin';
  }

  /**
   * Authoritative client-side UX evaluation of capabilities.
   * Ordinary users can install and run Toolbox applications without developer privileges.
   * Developer Studio requires an authorized developer or admin account.
   * Publishing/analytics/monetization require a verified, active developer subscription.
   */
  can(capability: Capability, now = Date.now()): boolean {
    const snap = this.store.getState();
    const role = this.getAccountRole();
    switch (capability) {
      case 'app.install.community':
      case 'app.run':
        return true;

      case 'dev.studio.local':
        return role === 'developer' || role === 'admin';

      case 'cloud.sync':
        return snap.user.authenticated && snap.user.cloudSyncEnabled;

      case 'dev.account.manage':
        return snap.user.authenticated && (snap.developer.registered || role === 'admin');

      case 'dev.publish':
      case 'dev.analytics':
      case 'dev.monetize': {
        if (!snap.user.authenticated) return false;
        const dev = snap.developer;
        if (!dev.registered || !dev.verified) return false;
        if (dev.subscriptionStatus !== 'active' && dev.subscriptionStatus !== 'trialing') {
          return false;
        }
        if (dev.currentPeriodEnd !== null && dev.currentPeriodEnd <= now) {
          return false;
        }
        return true;
      }

      default:
        return false;
    }
  }

  applyServerSnapshot(snapshot: EntitlementSnapshot): void {
    const inferredRole: AccountRole = !snapshot.user.authenticated
      ? 'guest'
      : snapshot.user.role
        ? snapshot.user.role
        : snapshot.user.email && ADMIN_OWNER_EMAILS.has(snapshot.user.email.toLowerCase().trim())
          ? 'admin'
          : snapshot.developer.registered
            ? 'developer'
            : 'standard';
    this.store.setState({
      ...snapshot,
      user: {
        ...snapshot.user,
        role: inferredRole,
      },
      syncedAt: snapshot.syncedAt ?? Date.now(),
      source: 'server',
    });
  }

  setAuthenticatedUser(
    accountId: string | null,
    opts?: { email?: string | null; role?: AccountRole },
  ): void {
    if (!accountId) {
      this.store.setState(structuredClone(DEFAULT_SNAPSHOT));
      return;
    }
    const cleanEmail = opts?.email ? opts.email.toLowerCase().trim() : null;
    const isAdminEmail = Boolean(cleanEmail && ADMIN_OWNER_EMAILS.has(cleanEmail));
    this.store.setState((prev) => {
      const nextRole: AccountRole =
        opts?.role ??
        (isAdminEmail
          ? 'admin'
          : prev.developer.registered
            ? 'developer'
            : 'standard');
      return {
        ...prev,
        user: {
          ...prev.user,
          accountId,
          authenticated: true,
          email: cleanEmail ?? prev.user.email ?? null,
          role: nextRole,
          cloudSyncEnabled: true,
        },
      };
    });
  }

  reset(): void {
    this.store.setState(structuredClone(DEFAULT_SNAPSHOT));
  }
}
