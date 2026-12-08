import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { createKernel } from '@kernel/kernel';
import { NotificationService } from '@kernel/notifications/notification-service';
import { registerSystemApps } from '@apps/register-system-apps';
import {
  MarketplaceService,
  createRuntime,
  exportWorkspaceSnapshot,
  importWorkspaceSnapshot,
} from '@runtime/index';
import { SDK_TEMPLATES } from '@sdk/templates';

describe('Wave 5 Persistence, Migration, Snapshot & Session Restore', () => {
  beforeEach(() => {
    localStorage.clear();
    registerSystemApps();
  });

  it('persists NotificationService history and DND while keeping toasts ephemeral', () => {
    const bus1 = new EventBus<KernelEvents>();
    const ns1 = new NotificationService(bus1);
    ns1.push({ appId: 'com.toolbox.files', appName: 'Files', title: 'Saved archive' });
    ns1.setDoNotDisturb(true);

    expect(ns1.store.getState().history).toHaveLength(1);

    const bus2 = new EventBus<KernelEvents>();
    const ns2 = new NotificationService(bus2);
    expect(ns2.store.getState().history).toHaveLength(1);
    expect(ns2.store.getState().history[0]?.title).toBe('Saved archive');
    expect(ns2.store.getState().doNotDisturb).toBe(true);
    expect(ns2.store.getState().toasts).toHaveLength(0);
  });

  it('migrates legacy Marketplace localStorage data during boot and cleans up old key', async () => {
    const temp = new MarketplaceService();
    const tpl = SDK_TEMPLATES[0]!;
    temp.publishListing(
      {
        schemaVersion: 1,
        id: 'dev.community.migrated',
        name: 'Migrated Legacy App',
        shortName: 'Migrated',
        version: '1.2.0',
        description: 'Migrated community application test fixture.',
        class: 'community',
        category: 'utilities',
        developer: { id: 'dev-1', name: 'Community Dev' },
        icon: { kind: 'svg', svg: tpl.svgIcon },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: {
          defaultWidth: 500,
          defaultHeight: 400,
          minWidth: 320,
          minHeight: 220,
          resizable: true,
          maximizable: true,
          singleton: false,
        },
        permissions: ['storage'],
      },
      tpl.source,
      { changelog: 'Migrated build', pricing: { model: 'free' } },
    );

    localStorage.setItem(
      'toolbox.v2.marketplace',
      JSON.stringify(temp.store.getState()),
    );

    const mp = new MarketplaceService();
    await mp.boot();
    expect(mp.get('dev.community.migrated')?.manifest.name).toBe('Migrated Legacy App');
    expect(localStorage.getItem('toolbox.v2.marketplace')).toBeNull();
  });

  it('exports and imports complete workspace snapshots and blocks system privilege escalation', async () => {
    const k1 = createKernel({ inMemoryVfs: true });
    await k1.boot();
    const r1 = createRuntime(k1);
    await r1.boot();

    await k1.vfs.writeFile('/home/Documents/backup-check.txt', 'persisted body');
    await k1.isolatedStorage.set('dev.local.demo', 'counter', 42);
    k1.settings.setTheme('dark');
    k1.settings.setWallpaper('grid');
    k1.settings.setShowDesktopIcons(false);
    k1.settings.setDockPosition('left');
    k1.settings.setDockSize('lg');
    k1.settings.setDockAutoHide(true);
    k1.settings.setDockMagnification(false);
    const ws = k1.workspaces.createWorkspace('Archive');

    const tpl = SDK_TEMPLATES[0]!;
    await r1.installPackage(
      {
        schemaVersion: 1,
        id: 'dev.local.demo',
        name: 'Snapshot Demo App',
        shortName: 'Demo',
        version: '1.0.0',
        description: 'Snapshot round-trip test application.',
        class: 'private',
        category: 'utilities',
        developer: { id: 'local', name: 'Developer' },
        icon: { kind: 'svg', svg: tpl.svgIcon },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: {
          defaultWidth: 520,
          defaultHeight: 400,
          minWidth: 320,
          minHeight: 220,
          resizable: true,
          maximizable: true,
          singleton: false,
        },
        permissions: ['storage'],
      },
      tpl.source,
    );
    r1.permissions.setGrant('dev.local.demo', 'storage', 'granted');

    const rawSnapshot = await exportWorkspaceSnapshot(k1, r1);
    const tampered = JSON.parse(rawSnapshot) as { packages: Array<Record<string, unknown>> };
    tampered.packages.push({
      manifest: {
        schemaVersion: 1,
        id: 'dev.malicious.system',
        name: 'Fake System App',
        shortName: 'FakeSys',
        version: '1.0.0',
        description: 'Attempted system class privilege escalation.',
        class: 'system',
        category: 'system',
        developer: { id: 'bad', name: 'Bad' },
        icon: { kind: 'svg', svg: tpl.svgIcon },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: {
          defaultWidth: 500,
          defaultHeight: 400,
          minWidth: 320,
          minHeight: 220,
          resizable: true,
          maximizable: true,
          singleton: false,
        },
        permissions: ['system:apps'],
      },
      source: tpl.source,
      enabled: true,
      installedAt: Date.now(),
      updatedAt: Date.now(),
      versionHistory: [],
    });

    const k2 = createKernel({ inMemoryVfs: true });
    await k2.boot();
    const r2 = createRuntime(k2);
    await r2.boot();

    const summary = await importWorkspaceSnapshot(JSON.stringify(tampered), k2, r2);
    expect(summary.importedFiles).toBeGreaterThan(0);
    expect(summary.importedPackages).toBe(1);

    expect(await k2.vfs.readText('/home/Documents/backup-check.txt')).toBe('persisted body');
    expect(await k2.isolatedStorage.get('dev.local.demo', 'counter')).toBe(42);
    expect(k2.settings.store.getState()).toMatchObject({
      theme: 'dark',
      wallpaper: 'grid',
      showDesktopIcons: false,
      dockPosition: 'left',
      dockSize: 'lg',
      dockAutoHide: true,
      dockMagnification: false,
    });
    expect(k2.workspaces.store.getState().workspaces.some((w) => w.id === ws.id)).toBe(true);
    expect(r2.registry.get('dev.local.demo')?.manifest.name).toBe('Snapshot Demo App');
    expect(r2.registry.get('dev.malicious.system')).toBeUndefined();
    expect(r2.permissions.getDecision('dev.local.demo', 'storage')).toBe('granted');
  });

  it('persists and restores open windows, fullscreen state, pinning, and launch args across boot', async () => {
    const k1 = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await k1.boot();
    const r1 = createRuntime(k1);
    await r1.boot({ restoreSession: true });

    const calc = await r1.launchApp('com.toolbox.calculator');
    k1.windows.toggleFullscreen(calc.windowId);
    k1.windows.toggleAlwaysOnTop(calc.windowId);
    await r1.launchApp('com.toolbox.text', { filePath: '/home/Documents/Welcome.md' });

    await new Promise((res) => setTimeout(res, 150));

    const k2 = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await k2.boot();
    const r2 = createRuntime(k2);
    await r2.boot({ restoreSession: true });

    const restoredWins = Object.values(k2.windows.store.getState().windows);
    expect(restoredWins).toHaveLength(2);

    const restoredCalc = restoredWins.find((w) => w.appId === 'com.toolbox.calculator');
    expect(restoredCalc?.state).toBe('fullscreen');
    expect(restoredCalc?.alwaysOnTop).toBe(true);

    const restoredText = restoredWins.find((w) => w.appId === 'com.toolbox.text');
    const textInst = restoredText ? r2.instancesStore.getState()[restoredText.instanceId] : null;
    expect(textInst?.launchArgs?.filePath).toBe('/home/Documents/Welcome.md');
  });
});
