import { beforeEach, describe, expect, it } from 'vitest';
import { AppRegistry } from '@runtime/app-registry';
import { validateAppManifest } from '@runtime/manifest';
import { MarketplaceService, StoreService } from '@runtime/marketplace';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';

describe('MarketplaceService / StoreService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('seeds initial community and madselkie Store applications without pre-installing them', async () => {
    const mp = new StoreService();
    const list = mp.list();
    expect(list.length).toBeGreaterThanOrEqual(20);
    expect(list.map((l) => l.appId)).toEqual(
      expect.arrayContaining([
        'dev.toolbox.scratchpad',
        'dev.toolbox.json-formatter',
        'dev.toolbox.vfs-inspector',
        'dev.madselkie.study',
        'dev.madselkie.container-builder',
        'dev.madselkie.notes',
        'dev.madselkie.mail',
        'dev.madselkie.mind',
        'dev.madselkie.device-comparisons',
        'dev.madselkie.video-editor',
      ]),
    );
    const madselkieApps = mp.list({ developer: 'madselkie' });
    expect(madselkieApps.length).toBeGreaterThanOrEqual(105);
    expect(
      madselkieApps.some(
        (a) => a.appId === 'dev.madselkie.study' && a.manifest.runtime.entry === 'rebirth-store:study',
      ),
    ).toBe(true);
    expect(
      madselkieApps.some(
        (a) => a.appId === 'dev.madselkie.pdf-editor' && a.manifest.runtime.entry === 'rebirth-store:pdf-editor',
      ),
    ).toBe(true);
    expect(
      madselkieApps.some(
        (a) => a.appId === 'dev.madselkie.interactive-map' && a.manifest.runtime.entry === 'rebirth-store:interactive-map',
      ),
    ).toBe(true);

    const registry = new AppRegistry();
    await registry.boot(SYSTEM_APP_MANIFESTS);
    expect(registry.get('com.toolbox.apps')?.manifest.name).toBe('Tools Manager');
    for (const item of madselkieApps) {
      expect(item.manifest.class).toBe('community');
      expect(item.manifest.runtime.mode).toBe('sandbox-iframe');
      expect(item.pricing.model).toBe('free');
      expect(registry.get(item.appId)).toBeUndefined();
    }
  });

  it('supports search, category filtering, reviews with average rating, reports, and publishing', () => {
    const mp = new MarketplaceService();
    expect(mp.list({ category: 'development' }).some((l) => l.appId === 'dev.toolbox.json-formatter')).toBe(true);
    expect(mp.list({ query: 'scratchpad' }).map((l) => l.appId)).toEqual(['dev.toolbox.scratchpad']);

    mp.addReview('dev.toolbox.scratchpad', {
      author: 'Alice',
      rating: 5,
      comment: 'Clean isolated storage.',
    });
    mp.addReview('dev.toolbox.scratchpad', {
      author: 'Bob',
      rating: 4,
      comment: 'Works reliably offline.',
    });
    expect(mp.getAverageRating('dev.toolbox.scratchpad')).toEqual({ average: 4.5, count: 2 });

    const report = mp.reportListing('dev.toolbox.scratchpad', 'Broken shortcut label');
    expect(report.reason).toBe('Broken shortcut label');
    expect(mp.get('dev.toolbox.scratchpad')?.reports.length).toBe(1);

    const customManifest = validateAppManifest({
      schemaVersion: 1,
      id: 'dev.example.timer',
      name: 'Precision Timer',
      shortName: 'Timer',
      version: '1.0.0',
      description: 'Clean interval timer built in Developer Studio.',
      class: 'community',
      category: 'utilities',
      developer: { id: 'dev-1', name: 'Sample Studio' },
      icon: { kind: 'builtin', name: 'monitor' },
      runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
      window: { defaultWidth: 420, defaultHeight: 320, minWidth: 300, minHeight: 220 },
      permissions: ['notifications'],
    });
    const published = mp.publishListing(
      customManifest,
      { html: '<p>Timer</p>', css: '', js: 'Toolbox.lifecycle.ready();' },
      {
        changelog: 'Initial public release',
        pricing: { model: 'paid', amountMinorUnits: 499, currency: 'USD', revenueShareBps: 8500 },
      },
    );
    expect(published.pricing).toMatchObject({ model: 'paid', amountMinorUnits: 499, currency: 'USD' });
    expect(mp.get('dev.example.timer')?.changelog[0]?.summary).toBe('Initial public release');
  });
});
