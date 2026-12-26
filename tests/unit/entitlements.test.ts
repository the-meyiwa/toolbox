import { describe, expect, it } from 'vitest';
import { EntitlementService } from '@kernel/entitlements/entitlement-service';

describe('EntitlementService', () => {
  it('allows ordinary users to install and run apps locally while restricting Developer Studio to authorized developers', () => {
    const ent = new EntitlementService();
    expect(ent.can('app.install.community')).toBe(true);
    expect(ent.can('app.run')).toBe(true);
    expect(ent.can('dev.studio.local')).toBe(false);
    expect(ent.getAccountRole()).toBe('guest');

    expect(ent.can('cloud.sync')).toBe(false);
    expect(ent.can('dev.publish')).toBe(false);
    expect(ent.can('dev.monetize')).toBe(false);

    // Ordinary authenticated user remains 'standard' without developer privileges
    ent.setAuthenticatedUser('std-user-1', { email: 'user@example.com' });
    expect(ent.getAccountRole()).toBe('standard');
    expect(ent.can('app.install.community')).toBe(true);
    expect(ent.can('dev.studio.local')).toBe(false);
  });

  it('requires authenticated, verified, non-expired developer subscription for publishing and analytics', () => {
    const ent = new EntitlementService();
    const future = Date.now() + 86_400_000;

    ent.applyServerSnapshot({
      user: {
        accountId: 'user-1',
        authenticated: true,
        cloudSyncEnabled: true,
        cloudQuotaBytes: 1024 * 1024 * 1024,
      },
      developer: {
        registered: true,
        developerId: 'dev-1',
        publisherName: 'Acme Labs',
        verified: true,
        subscriptionStatus: 'active',
        provider: 'flutterwave',
        currentPeriodEnd: future,
      },
      syncedAt: Date.now(),
      source: 'server',
    });

    expect(ent.can('cloud.sync')).toBe(true);
    expect(ent.can('dev.account.manage')).toBe(true);
    expect(ent.can('dev.publish')).toBe(true);
    expect(ent.can('dev.analytics')).toBe(true);
    expect(ent.can('dev.monetize')).toBe(true);

    // Expired subscription fails closed even before next sync
    expect(ent.can('dev.publish', future + 1000)).toBe(false);
  });

  it('fails closed when developer is unverified or canceled even if ordinary account is active', () => {
    const ent = new EntitlementService();
    ent.applyServerSnapshot({
      user: {
        accountId: 'user-2',
        authenticated: true,
        cloudSyncEnabled: true,
        cloudQuotaBytes: 100,
      },
      developer: {
        registered: true,
        developerId: 'dev-2',
        publisherName: 'Unverified',
        verified: false,
        subscriptionStatus: 'active',
        currentPeriodEnd: null,
      },
      syncedAt: Date.now(),
      source: 'server',
    });

    expect(ent.can('cloud.sync')).toBe(true);
    expect(ent.can('app.install.community')).toBe(true);
    expect(ent.can('dev.publish')).toBe(false);
  });
});
