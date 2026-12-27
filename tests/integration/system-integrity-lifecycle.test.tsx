import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import AppManagerApp from '@apps/app-manager/AppManagerApp';
import SystemMonitorApp from '@apps/system-monitor/SystemMonitorApp';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { resetWindowPrefsCache } from '@kernel/window-manager/window-manager';
import { AppRuntime, DependentAppsError } from '@runtime/lifecycle';
import type { AppManifest, AppSourceBundle } from '@runtime/manifest';
import { exportWorkspaceSnapshot, importWorkspaceSnapshot } from '@runtime/snapshot';
import { NotificationCenter } from '@shell/NotificationCenter';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: 'dev.integrity.demo',
    name: 'Integrity Demo',
    shortName: 'Integrity Demo',
    version: '1.0.0',
    description: 'End-to-end Phase 1 system integrity test application.',
    class: 'community',
    category: 'utilities',
    developer: { id: 'dev-int', name: 'Integrity QA' },
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: {
      defaultWidth: 640,
      defaultHeight: 460,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: ['storage', 'fs:read', 'fs:write', 'notifications', 'intents:receive'],
    ...overrides,
  };
}

function makeSource(label = 'v1'): AppSourceBundle {
  return {
    html: `<main><h1>${label}</h1></main>`,
    css: 'body { margin: 0; }',
    js: `Toolbox.lifecycle.ready();`,
  };
}

function listInstances(rt: AppRuntime) {
  return Object.values(rt.instancesStore.getState());
}

describe('Phase 1: Toolbox System Integrity — End-to-End Lifecycle & Invariants', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    resetWindowPrefsCache();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    kernel.dispose();
  });

  it('proves full continuous lifecycle: Install → Launch → Interact → Persist (pagehide) → Reboot → Restore → Update → Rollback → Uninstall', async () => {
    const manifestV1 = makeManifest({
      id: 'dev.integrity.lifecycle',
      name: 'Lifecycle Proof',
      version: '1.0.0',
      permissions: ['storage', 'fs:read', 'fs:write', 'notifications'],
    });
    const sourceV1 = makeSource('v1-payload-' + 'x'.repeat(256));

    // 1. Install
    await runtime.installPackage(manifestV1, sourceV1);
    expect(runtime.getAppState(manifestV1.id)).toBe('installed');

    // Grant permissions explicitly so HostBridge enforces live grants
    runtime.permissions.setGrant(manifestV1.id, 'storage', 'granted');
    runtime.permissions.setGrant(manifestV1.id, 'fs:read', 'granted');
    runtime.permissions.setGrant(manifestV1.id, 'fs:write', 'granted');
    runtime.permissions.setGrant(manifestV1.id, 'notifications', 'granted');

    // 2. Launch & Interact across VFS, isolatedStorage, notifications, and ActivityService
    const inst = await runtime.launchApp(manifestV1.id);
    expect(runtime.getAppState(manifestV1.id)).toBe('running');
    const sdk = inst.bridge.createDirectSdk();

    await sdk.fs.writeFile('/home/Documents/user-work.txt', 'Keep this user file safe');
    await sdk.fs.writeFile(`/apps/${manifestV1.id}/data/cache.txt`, 'Private app cache');
    // Cross-app isolation check (INV-FS-02)
    await expect(sdk.fs.writeFile('/apps/dev.other.app/data/hijack.txt', 'no')).rejects.toThrow();
    await sdk.storage.set('draft', { count: 42, body: 'persisted-value' });
    await sdk.notifications.send({
      title: 'Lifecycle Ready',
      body: 'Background sync finished',
      action: { label: 'Open App', appId: manifestV1.id },
    });
    const taskId = kernel.activity.startTask({
      title: 'Indexing workspace',
      appName: manifestV1.name,
      appId: manifestV1.id,
      cancellable: true,
    });
    expect(taskId).toBeTruthy();

    // 3. Storage accounting stays exact and ignores opaque browser estimate inflation (INV-STOR-01)
    const origNavStorage = navigator.storage;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => true,
        estimate: async () => ({ usage: 99_999_999, quota: 500_000_000 }),
      },
    });
    try {
      const healthBefore = await kernel.storageHealth.getStatus();
      expect(healthBefore.packageBytes).toBeGreaterThan(256);
      expect(healthBefore.kvBytes).toBeGreaterThan(0);
      expect(healthBefore.vfsBytes).toBeGreaterThan(0);
      expect(healthBefore.usageBytes).toBe(
        healthBefore.vfsBytes + healthBefore.kvBytes + healthBefore.packageBytes,
      );
      expect(healthBefore.originEstimateBytes).toBe(99_999_999);
    } finally {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: origNavStorage,
      });
    }

    // 4. Persist immediately before 100ms debounce via pagehide (INV-WIN-01)
    kernel.windows.moveWindow(inst.windowId, 140, 95);
    window.dispatchEvent(new Event('pagehide'));
    const rawSession = localStorage.getItem('toolbox.v2.window_session');
    expect(rawSession).toBeTruthy();
    const parsedSession = JSON.parse(rawSession!) as Array<{
      appId: string;
      bounds: { x: number; y: number };
    }>;
    const savedWin = parsedSession.find((w) => w.appId === manifestV1.id);
    expect(savedWin).toBeTruthy();
    expect(savedWin!.bounds.x).toBe(140);
    expect(savedWin!.bounds.y).toBe(95);

    // 5. Simulate reboot & restore (fresh kernel + runtime reading persisted session)
    const snapshotBeforeReboot = await exportWorkspaceSnapshot(kernel, runtime);
    kernel.dispose();
    const kernel2 = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel2.boot();
    const runtime2 = new AppRuntime(kernel2);
    // Restore installed package into new registry before boot so session restoration finds it
    await runtime2.registry.install(manifestV1, sourceV1);
    await runtime2.boot({ restoreSession: true });
    try {
      const restoredInstances = listInstances(runtime2).filter((i) => i.appId === manifestV1.id);
      expect(restoredInstances.length).toBe(1);
      const restoredWin = kernel2.windows.store.getState().windows[restoredInstances[0]!.windowId];
      expect(restoredWin).toBeTruthy();
      expect(restoredWin!.bounds.x).toBe(140);
      expect(restoredWin!.bounds.y).toBe(95);
      expect(snapshotBeforeReboot).toContain(manifestV1.id);
    } finally {
      kernel2.dispose();
    }

    // Re-create kernel/runtime for Update → Rollback → Uninstall continuation
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();
    await importWorkspaceSnapshot(snapshotBeforeReboot, kernel, runtime);
    runtime.permissions.setGrant(manifestV1.id, 'storage', 'granted');
    runtime.permissions.setGrant(manifestV1.id, 'notifications', 'granted');

    // Launch again, send notification + task so uninstall cleanup is tested end-to-end
    const inst2 = await runtime.launchApp(manifestV1.id);
    const sdk2 = inst2.bridge.createDirectSdk();
    await sdk2.notifications.send({
      title: 'Pre-Uninstall Alert',
      body: 'Still active before uninstall',
      action: { label: 'Open App', appId: manifestV1.id },
    });
    const activeTaskId = kernel.activity.startTask({
      title: 'Syncing before uninstall',
      appName: manifestV1.name,
      appId: manifestV1.id,
      cancellable: true,
    });

    // 6. Update v1.0.0 -> v2.0.0 (removing 'notifications' permission)
    const manifestV2 = makeManifest({
      ...manifestV1,
      version: '2.0.0',
      permissions: ['storage', 'fs:read', 'fs:write'],
    });
    await runtime.updatePackage(manifestV1.id, manifestV2, makeSource('v2'));
    expect(runtime.registry.get(manifestV1.id)?.manifest.version).toBe('2.0.0');
    expect(runtime.permissions.getDecision(manifestV1.id, 'notifications')).toBeUndefined();
    expect(await kernel.isolatedStorage.get(manifestV1.id, 'draft')).toEqual({
      count: 42,
      body: 'persisted-value',
    });

    // 7. Rollback v2.0.0 -> v1.0.0
    await runtime.rollbackPackage(manifestV1.id, '1.0.0');
    expect(runtime.registry.get(manifestV1.id)?.manifest.version).toBe('1.0.0');

    // 8. Uninstall and verify total cleanup + user file preservation (INV-LIFE-06, INV-STOR-02, INV-TASK-03, INV-NOTIF-01/03)
    await runtime.uninstallApp(manifestV1.id);
    expect(runtime.getAppState(manifestV1.id)).toBe('unavailable');
    expect(listInstances(runtime).some((i) => i.appId === manifestV1.id)).toBe(false);
    expect(await kernel.vfs.exists('/home/Documents/user-work.txt')).toBe(true);
    expect(await kernel.vfs.readText('/home/Documents/user-work.txt')).toBe(
      'Keep this user file safe',
    );
    expect(await kernel.vfs.exists(`/apps/${manifestV1.id}/data/cache.txt`)).toBe(false);
    expect((await kernel.isolatedStorage.usage(manifestV1.id)).bytesUsed).toBe(0);
    expect((await kernel.storageHealth.getStatus()).packageBytes).toBe(0);
    expect(
      kernel.activity.store.getState().find((t) => t.id === activeTaskId)?.status,
    ).toBe('cancelled');

    // Uninstalled app cannot be relaunched
    await expect(runtime.launchApp(manifestV1.id)).rejects.toThrow();
  });

  it('enforces Policy #1 end-to-end: blocks uninstall of depended-on app by default, surfaces impact in Tools Manager, and allows explicit force override without cascade uninstall', async () => {
    const coreLib = makeManifest({
      id: 'dev.integrity.corelib',
      name: 'Core Math Library',
      version: '1.2.0',
      permissions: ['storage'],
    });
    const clientApp = makeManifest({
      id: 'dev.integrity.client',
      name: 'Client Calculator',
      version: '1.0.0',
      dependencies: { 'dev.integrity.corelib': '^1.0.0' },
      permissions: ['storage'],
    });

    await runtime.installPackage(coreLib, makeSource('corelib'));
    await runtime.installPackage(clientApp, makeSource('client'));

    const libInst = await runtime.launchApp(coreLib.id);
    await kernel.isolatedStorage.set(coreLib.id, 'state', 'preserved');

    // 1. Impact inspection returns clear list of dependents
    const impact = runtime.getUninstallImpact(coreLib.id);
    expect(impact.canUninstallWithoutForce).toBe(false);
    expect(impact.dependents).toHaveLength(1);
    expect(impact.dependents[0]).toMatchObject({
      appId: clientApp.id,
      appName: clientApp.name,
      version: '1.0.0',
      requiredVersion: '^1.0.0',
    });

    // 2. Default uninstall refuses and leaves both apps & running instance completely intact
    let caught: unknown;
    try {
      await runtime.uninstallApp(coreLib.id);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DependentAppsError);
    expect((caught as DependentAppsError).dependents).toHaveLength(1);
    expect(runtime.registry.get(coreLib.id)).toBeTruthy();
    expect(runtime.registry.get(clientApp.id)).toBeTruthy();
    expect(listInstances(runtime).some((i) => i.instanceId === libInst.instanceId)).toBe(true);
    expect(await kernel.isolatedStorage.get(coreLib.id, 'state')).toBe('preserved');

    // 3. Tools Manager UI surfaces dependent impact, disables Force Uninstall until confirmed, and never cascade-uninstalls
    const managerInst = await runtime.launchApp('com.toolbox.apps', {
      selectedAppId: coreLib.id,
    });
    render(<AppManagerApp sdk={managerInst.bridge.createDirectSdk()} />);

    const uninstallBtn = screen.getByRole('button', { name: /^Uninstall$/i });
    fireEvent.click(uninstallBtn);

    expect(await screen.findByText(/Uninstall Blocked by Dependent Apps/i)).toBeTruthy();
    expect(screen.getByText(/Client Calculator/i)).toBeTruthy();
    expect(screen.getByText(/Requires \^1\.0\.0/i)).toBeTruthy();

    const forceBtn = screen.getByRole('button', { name: /Force Uninstall/i }) as HTMLButtonElement;
    expect(forceBtn.disabled).toBe(true);

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    expect(forceBtn.disabled).toBe(false);

    fireEvent.click(forceBtn);

    await waitFor(() => {
      expect(runtime.registry.get(coreLib.id)).toBeUndefined();
    });

    // Dependent app is NOT cascade-uninstalled, and its unmet dependency is explicitly detectable
    expect(runtime.registry.get(clientApp.id)).toBeTruthy();
    const depCheck = runtime.registry.checkDependencies(clientApp);
    expect(depCheck.satisfied).toBe(false);
    expect(depCheck.issues).toEqual([
      { appId: coreLib.id, requiredVersion: '^1.0.0', reason: 'missing' },
    ]);
  });

  it('enforces Policy #2 end-to-end: clears active toasts immediately on uninstall, preserves history with actions disabled, and blocks notifications from disabled/uninstalled apps', async () => {
    const notifier = makeManifest({
      id: 'dev.integrity.notifier',
      name: 'Notifier Pro',
      permissions: ['notifications'],
    });
    await runtime.installPackage(notifier, makeSource('notifier'));
    runtime.permissions.setGrant(notifier.id, 'notifications', 'granted');

    const pushed = kernel.notifications.push({
      appId: notifier.id,
      appName: notifier.name,
      title: 'Build Complete',
      body: 'Artifacts are ready to inspect.',
      action: { label: 'Open Notifier', appId: notifier.id },
    });
    expect(pushed).toBeTruthy();
    expect(kernel.notifications.store.getState().toasts.some((t) => t.id === pushed!.id)).toBe(
      true,
    );

    const createdAt = pushed!.createdAt;

    // Uninstall removes active toasts immediately, preserves historical record, and strips action
    await runtime.uninstallApp(notifier.id);

    const notifState = kernel.notifications.store.getState();
    expect(notifState.toasts.some((t) => t.appId === notifier.id)).toBe(false);
    const preserved = notifState.history.find((n) => n.id === pushed!.id);
    expect(preserved).toBeTruthy();
    expect(preserved!.title).toBe('Build Complete');
    expect(preserved!.body).toBe('Artifacts are ready to inspect.');
    expect(preserved!.appName).toBe('Notifier Pro');
    expect(preserved!.createdAt).toBe(createdAt);
    expect(preserved!.action).toBeUndefined();

    // Even if a historical item still carries an action pointing to a disabled app,
    // NotificationCenter hides the action so clicking cannot launch an unavailable app
    const secondary = makeManifest({
      id: 'dev.integrity.disabled-target',
      name: 'Disabled Target',
      permissions: ['notifications'],
    });
    await runtime.installPackage(secondary, makeSource('secondary'));
    const histItem = kernel.notifications.push({
      appId: secondary.id,
      appName: secondary.name,
      title: 'Historical Action Entry',
      body: 'Action target will be disabled.',
      action: { label: 'Open Disabled Target', appId: secondary.id },
    });
    expect(histItem).toBeTruthy();
    await runtime.disableApp(secondary.id);

    render(
      <NotificationCenter
        kernel={kernel}
        runtime={runtime}
        open={true}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText('Build Complete')).toBeTruthy();
    expect(screen.getAllByText('Historical Action Entry').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Open Notifier' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open Disabled Target' })).toBeNull();

    // Uninstalled and disabled apps (including disabled/uninstalled com.toolbox.* apps) cannot push notifications (INV-NOTIF-01)
    expect(
      kernel.notifications.push({
        appId: notifier.id,
        appName: notifier.name,
        title: 'Spoofed after uninstall',
      }),
    ).toBeNull();
    expect(
      kernel.notifications.push({
        appId: secondary.id,
        appName: secondary.name,
        title: 'Spoofed while disabled',
      }),
    ).toBeNull();
    expect(
      kernel.notifications.push({
        appId: 'com.toolbox.uninstalled-ghost',
        appName: 'Ghost System Prefix',
        title: 'Should be rejected',
      }),
    ).toBeNull();
  });

  it('guards transient lifecycle states, SDK compatibility, beforeClose hang timeouts, and rollback-safe uninstall ordering (INV-REG-04/05, INV-LIFE-02/03)', async () => {
    const app = makeManifest({
      id: 'dev.integrity.guards',
      name: 'Lifecycle Guards',
      permissions: ['storage'],
    });
    await runtime.installPackage(app, makeSource('guards'));

    // 1. launchApp blocked while updating/uninstalling
    (runtime as unknown as { transientStates: Map<string, string> }).transientStates.set(
      app.id,
      'updating',
    );
    await expect(runtime.launchApp(app.id)).rejects.toThrow(/currently updating/i);
    (runtime as unknown as { transientStates: Map<string, string> }).transientStates.delete(app.id);

    // 2. launchApp blocked if minSdkVersion exceeds host SDK
    const futureManifest = makeManifest({
      id: 'dev.integrity.future-sdk',
      name: 'Future SDK App',
      runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '99.0.0' },
    });
    runtime.registry.store.setState((prev) => ({
      ...prev,
      [futureManifest.id]: {
        manifest: futureManifest,
        source: makeSource('future'),
        installedAt: Date.now(),
        updatedAt: Date.now(),
        enabled: true,
        versionHistory: [],
      },
    }));
    await expect(runtime.launchApp(futureManifest.id)).rejects.toThrow(/requires Toolbox SDK/i);

    // 3. Hanging native beforeClose hook is bounded and cannot deadlock closeInstance (INV-LIFE-03)
    const inst = await runtime.launchApp(app.id);
    const nativeSdk = inst.bridge.createDirectSdk();
    nativeSdk.lifecycle.onBeforeClose(
      () =>
        new Promise<void>(() => {
          /* intentionally never resolves */
        }),
    );

    const start = Date.now();
    await inst.bridge.runBeforeClose(50);
    expect(Date.now() - start).toBeLessThan(400);

    await runtime.closeInstance(inst.instanceId);
    expect(listInstances(runtime).some((i) => i.instanceId === inst.instanceId)).toBe(false);

    // 4. Failed uninstall (e.g., system app) never wipes permissions or storage (INV-REG-04)
    await kernel.isolatedStorage.set('com.toolbox.files', 'marker', 'keep');
    await expect(runtime.uninstallApp('com.toolbox.files')).rejects.toThrow();
    expect(await kernel.isolatedStorage.get('com.toolbox.files', 'marker')).toBe('keep');
  });

  it('clamps windows properly with left dock on viewport resize and invalidates cached window prefs on reset (INV-WIN-04/05)', () => {
    const activeWorkspaceId = kernel.workspaces.store.getState().activeWorkspaceId;
    kernel.windows.setViewport(1280, 800);
    kernel.windows.setDockLayout({ position: 'left', size: 'md', autoHide: false });

    const win = kernel.windows.openWindow({
      appId: 'com.toolbox.notes',
      instanceId: 'inst-left-dock',
      title: 'Left Dock Test',
      workspaceId: activeWorkspaceId,
      bounds: { x: 900, y: 100, width: 600, height: 420 },
    });

    // Resize viewport narrower so clamping engages
    kernel.windows.setViewport(1000, 700);
    const updated = kernel.windows.store.getState().windows[win.id]!;
    // area.minX = 68 (md), area.maxWidth = 1000 - 68 = 932 => max valid x = 68 + 932 - 600 = 400
    expect(updated.bounds.x).toBe(400);
    expect(updated.bounds.x + updated.bounds.width).toBe(1000);

    // Persist window prefs, clear localStorage, reset cache, and verify no stale prefs leak
    kernel.windows.resizeWindow(win.id, { ...updated.bounds, width: 777, height: 555 });
    expect(localStorage.getItem('toolbox.v2.window_prefs')).toContain('777');
    localStorage.clear();
    resetWindowPrefsCache();

    const freshWin = kernel.windows.openWindow({
      appId: 'com.toolbox.notes',
      instanceId: 'inst-fresh-prefs',
      title: 'Fresh Prefs Test',
      workspaceId: activeWorkspaceId,
      width: 500,
      height: 400,
    });
    expect(freshWin.bounds.width).toBe(500);
    expect(freshWin.bounds.height).toBe(400);
  });

  it('closes active windows on snapshot import, rejects VFS path traversal nodes, and strips unauthorized/uninstalled permissions (INV-FS-01, INV-FS-04, INV-REG-03)', async () => {
    const running = await runtime.launchApp('com.toolbox.files');
    expect(listInstances(runtime).some((i) => i.instanceId === running.instanceId)).toBe(true);

    const safeContentB64 = Buffer.from('Safe payload', 'utf8').toString('base64');
    const craftedSnapshot = JSON.stringify({
      format: 'toolbox.snapshot.v1',
      exportedAt: Date.now(),
      settings: kernel.settings.store.getState(),
      workspaces: kernel.workspaces.store.getState(),
      vfs: [
        {
          path: '/home/Documents/safe.txt',
          name: 'safe.txt',
          parent: '/home/Documents',
          kind: 'file',
          mimeType: 'text/plain',
          contentBase64: safeContentB64,
          size: 12,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          revision: 1,
        },
        {
          path: '/../etc/passwd',
          name: 'passwd',
          parent: '/../etc',
          kind: 'file',
          mimeType: 'text/plain',
          contentBase64: safeContentB64,
          size: 12,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          revision: 1,
        },
        {
          path: '/home/Documents/../../escape.txt',
          name: 'escape.txt',
          parent: '/home/Documents/../..',
          kind: 'file',
          mimeType: 'text/plain',
          contentBase64: safeContentB64,
          size: 12,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          revision: 1,
        },
      ],
      kv: [],
      packages: [],
      permissions: {
        'dev.ghost.uninstalled': { 'fs:write': 'granted' },
        'com.toolbox.files': { 'system:apps': 'granted' },
      },
    });

    const result = await importWorkspaceSnapshot(craftedSnapshot, kernel, runtime);
    expect(result.importedFiles).toBe(1);
    expect(listInstances(runtime).length).toBe(0);
    expect(await kernel.vfs.exists('/home/Documents/safe.txt')).toBe(true);
    expect(await kernel.vfs.exists('/escape.txt')).toBe(false);
    expect(runtime.permissions.getDecision('dev.ghost.uninstalled', 'fs:write')).toBeUndefined();
    expect(runtime.permissions.getDecision('com.toolbox.files', 'system:apps')).toBeUndefined();
  });

  it('cancels pending permission prompts on close/disable/uninstall, locks terminal Activity tasks, and fails in-flight interop immediately on handler close (INV-PERM-03, INV-TASK-02/03, INV-IPC-02)', async () => {
    const app = makeManifest({
      id: 'dev.integrity.runtime-safety',
      name: 'Runtime Safety App',
      permissions: ['fs:write', 'intents:receive'],
      intents: { handles: [{ action: 'integrity.hang', description: 'Hang Test' }] },
    });
    await runtime.installPackage(app, makeSource('safety'));
    runtime.permissions.setGrant(app.id, 'intents:receive', 'granted');

    const inst = await runtime.launchApp(app.id);

    // 1. Pending permission prompt is cancelled cleanly without persisting 'denied' when last instance closes
    const permPromise = runtime.permissions.ensure(app, 'fs:write');
    expect(runtime.permissions.pendingRequestStore.getState()?.appId).toBe(app.id);
    await runtime.closeInstance(inst.instanceId);
    await expect(permPromise).rejects.toThrow(/denied/i);
    expect(runtime.permissions.pendingRequestStore.getState()).toBeNull();
    expect(runtime.permissions.getDecision(app.id, 'fs:write')).toBeUndefined();

    // 2. ActivityService terminal states cannot be overwritten by stale update/complete/fail calls
    const onCancel = vi.fn();
    const taskId = kernel.activity.startTask({
      title: 'Cancellable Export',
      appName: app.name,
      appId: app.id,
      cancellable: true,
      onCancel,
    });
    expect(kernel.activity.cancelTask(taskId)).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    kernel.activity.updateTask(taskId, { progress: 99, detail: 'late update' });
    kernel.activity.completeTask(taskId, 'late complete');
    kernel.activity.failTask(taskId, 'late fail');
    expect(kernel.activity.store.getState().find((t) => t.id === taskId)?.status).toBe('cancelled');

    // 3. Interop dispatch fails immediately when target instance closes mid-dispatch (no 30s hang)
    const inst2 = await runtime.launchApp(app.id);
    runtime.interop.registerIntentHandler(
      inst2.instanceId,
      app.id,
      'integrity.hang',
      () =>
        new Promise(() => {
          /* hangs forever */
        }),
    );
    const dispatchStart = Date.now();
    const dispatchPromise = runtime.interop.dispatch('integrity.hang', { test: 1 }, app.id);
    // Close target instance right away
    await runtime.closeInstance(inst2.instanceId);
    await expect(dispatchPromise).rejects.toThrow(/closed before completing/i);
    expect(Date.now() - dispatchStart).toBeLessThan(500);
  });

  it('unifies storage accounting in System Monitor from StorageHealthService (INV-STOR-01, INV-STOR-03)', async () => {
    const app = makeManifest({
      id: 'dev.integrity.storage-probe',
      name: 'Storage Probe',
      permissions: ['storage'],
    });
    await runtime.installPackage(app, makeSource('storage-probe-' + 'a'.repeat(512)));
    await kernel.isolatedStorage.set(app.id, 'blob', 'z'.repeat(1024));

    const monitorInst = await runtime.launchApp('com.toolbox.monitor');
    render(<SystemMonitorApp sdk={monitorInst.bridge.createDirectSdk()} />);

    fireEvent.click(screen.getByRole('tab', { name: /^Storage$/i }));

    expect(await screen.findByText(/Accounted Workspace Storage/i)).toBeTruthy();
    expect(screen.getByText(/Installed Apps/i)).toBeTruthy();
    expect(screen.getByText(/App Data/i)).toBeTruthy();
    expect(screen.getByText(app.id)).toBeTruthy();

    // Uninstalling while System Monitor stays open immediately drops reported package + app data to 0 (INV-STOR-02)
    await runtime.uninstallApp(app.id);
    await waitFor(() => {
      expect(screen.queryByText(app.id)).toBeNull();
    });
    expect((await kernel.storageHealth.getStatus()).packageBytes).toBe(0);
  });

  it('survives 20 repeated install → launch → close → uninstall cycles with zero leaked windows, processes, or storage and boots cleanly over corrupted localStorage (INV-LIFE-01, INV-WIN-02, INV-PERF-02)', async () => {
    const baseWindows = Object.keys(kernel.windows.store.getState().windows).length;
    const baseProcesses = kernel.processes.list().length;

    for (let i = 0; i < 20; i++) {
      const m = makeManifest({
        id: `dev.integrity.cycle${i}`,
        name: `Cycle App ${i}`,
        permissions: ['storage'],
      });
      await runtime.installPackage(m, makeSource(`cycle-${i}`));
      const inst = await runtime.launchApp(m.id);
      await kernel.isolatedStorage.set(m.id, 'k', `val-${i}`);
      await runtime.closeInstance(inst.instanceId);
      await runtime.uninstallApp(m.id);
    }

    expect(Object.keys(kernel.windows.store.getState().windows).length).toBe(baseWindows);
    expect(kernel.processes.list().length).toBe(baseProcesses);
    expect((await kernel.storageHealth.getStatus()).packageBytes).toBe(0);
    expect(
      (await kernel.isolatedStorage.listAllUsage()).filter((u) =>
        u.appId.startsWith('dev.integrity.cycle'),
      ),
    ).toHaveLength(0);

    // Corrupt persisted localStorage keys and confirm clean resilient boot
    kernel.dispose();
    localStorage.setItem('toolbox.v2.window_session', '{not-valid-json');
    localStorage.setItem('toolbox.v2.window_prefs', '[[[corrupted');
    localStorage.setItem('toolbox.v2.notifications', '}{broken');
    localStorage.setItem('toolbox.v2.permissions', 'undefined');
    resetWindowPrefsCache();

    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await expect(runtime.boot()).resolves.toBeUndefined();
    expect(Object.keys(runtime.registry.store.getState()).length).toBeGreaterThan(0);
  });
});
