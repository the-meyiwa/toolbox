import { createStore, type Store } from '../store';

export type SubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired';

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

  /**
   * Authoritative client-side UX evaluation of capabilities.
   * Ordinary users can install/run approved apps & build locally without a developer subscription.
   * Publishing/analytics/monetization require a verified, active developer subscription.
   */
  can(capability: Capability, now = Date.now()): boolean {
    const snap = this.store.getState();
    switch (capability) {
      case 'app.install.community':
      case 'app.run':
      case 'dev.studio.local':
        return true;

      case 'cloud.sync':
        return snap.user.authenticated && snap.user.cloudSyncEnabled;

      case 'dev.account.manage':
        return snap.user.authenticated && snap.developer.registered;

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
    this.store.setState({
      ...snapshot,
      syncedAt: snapshot.syncedAt ?? Date.now(),
      source: 'server',
    });
  }

  setAuthenticatedUser(accountId: string | null): void {
    if (!accountId) {
      this.store.setState(structuredClone(DEFAULT_SNAPSHOT));
      return;
    }
    this.store.setState((prev) => ({
      ...prev,
      user: {
        ...prev.user,
        accountId,
        authenticated: true,
        cloudSyncEnabled: true,
      },
    }));
  }

  reset(): void {
    this.store.setState(structuredClone(DEFAULT_SNAPSHOT));
  }
}
