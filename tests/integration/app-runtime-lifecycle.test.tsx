import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { validateAppManifest } from '@runtime/manifest';
import { registerNativeApp } from '@runtime/system-manifests';
import { DesktopShell } from '@shell/DesktopShell';

function makeThirdPartyApp(version: string, bodyText: string) {
  const manifest = validateAppManifest({
    schemaVersion: 1,
    id: 'dev.test.lifecycle',
    name: 'Lifecycle Widget',
    shortName: 'Widget',
    version,
    description: 'Third-party application used to verify runtime lifecycle operations.',
    class: 'community',
    category: 'utilities',
    developer: { id: 'testdev', name: 'Test Developer' },
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 500, defaultHeight: 360, minWidth: 300, minHeight: 220 },
    permissions: ['storage', 'fs:read', 'fs:write', 'intents:send', 'intents:receive'],
    fileAssociations: [{ extensions: ['.lcw'], role: 'editor' }],
    intents: {
      handles: [{ action: 'inspect-widget', description: 'Inspect payload inside Widget' }],
    },
  });

  const source = {
    html: `<main>${bodyText}</main>`,
    css: '',
    js: `Toolbox.lifecycle.ready();`,
  };

  return { manifest, source };
}

describe('AppRuntime Lifecycle, Native ErrorBoundary & Interop Integration', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    localStorage.clear();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  it('runs install -> launch -> suspend -> resume -> update -> rollback -> disable -> enable -> uninstall', async () => {
    const v1 = makeThirdPartyApp('1.0.0', 'Version One');
    const v2 = makeThirdPartyApp('2.0.0', 'Version Two');

    const installed = await runtime.installPackage(v1.manifest, v1.source);
    expect(installed.manifest.version).toBe('1.0.0');

    // Grant storage/fs to test data cleanup upon uninstall
    runtime.permissions.setGrant('dev.test.lifecycle', 'storage', 'granted');
    await kernel.isolatedStorage.set('dev.test.lifecycle', 'note', 'keep-until-uninstall');
    await kernel.vfs.mkdir('/apps/dev.test.lifecycle', { recursive: true });
    await kernel.vfs.writeFile('/apps/dev.test.lifecycle/state.json', '{"ok":true}');

    // Launch
    const inst = await runtime.launchApp('dev.test.lifecycle');
    expect(inst.status).toBe('running');
    expect(kernel.windows.store.getState().windows[inst.windowId]).toBeTruthy();

    // Suspend & Resume lifecycle hooks + status
    let suspendedCount = 0;
    let resumedCount = 0;
    const directSdk = inst.bridge.createDirectSdk();
    directSdk.lifecycle.onSuspend(() => {
      suspendedCount += 1;
    });
    directSdk.lifecycle.onResume(() => {
      resumedCount += 1;
    });

    runtime.suspendInstance(inst.instanceId);
    expect(runtime.instancesStore.getState()[inst.instanceId]?.status).toBe('suspended');
    expect(suspendedCount).toBe(1);

    runtime.resumeInstance(inst.instanceId);
    expect(runtime.instancesStore.getState()[inst.instanceId]?.status).toBe('running');
    expect(resumedCount).toBe(1);

    // Update package -> closes open instances and pushes v1 to versionHistory
    const updated = await runtime.updatePackage('dev.test.lifecycle', v2.manifest, v2.source);
    expect(updated.manifest.version).toBe('2.0.0');
    expect(updated.versionHistory.some((h) => h.version === '1.0.0')).toBe(true);
    expect(runtime.instancesStore.getState()[inst.instanceId]).toBeUndefined();

    // Rollback to 1.0.0
    const rolled = await runtime.rollbackPackage('dev.test.lifecycle', '1.0.0');
    expect(rolled.manifest.version).toBe('1.0.0');

    // Disable closes open instances and blocks new launches until enabled
    const inst2 = await runtime.launchApp('dev.test.lifecycle');
    await runtime.disableApp('dev.test.lifecycle');
    expect(runtime.instancesStore.getState()[inst2.instanceId]).toBeUndefined();
    await expect(runtime.launchApp('dev.test.lifecycle')).rejects.toThrow(/disabled/i);

    await runtime.enableApp('dev.test.lifecycle');
    const inst3 = await runtime.launchApp('dev.test.lifecycle');
    expect(runtime.instancesStore.getState()[inst3.instanceId]?.status).toBe('running');

    // Uninstall closes windows, revokes permissions, clears isolatedStorage & /apps/<id>
    await runtime.uninstallApp('dev.test.lifecycle');
    expect(runtime.registry.get('dev.test.lifecycle')).toBeUndefined();
    expect(runtime.instancesStore.getState()[inst3.instanceId]).toBeUndefined();
    expect(runtime.permissions.getDecision('dev.test.lifecycle', 'storage')).toBeUndefined();
    expect(await kernel.isolatedStorage.get('dev.test.lifecycle', 'note')).toBeNull();
    expect(await kernel.vfs.exists('/apps/dev.test.lifecycle')).toBe(false);
  });

  it('isolates crashing NativeHost System Apps inside ErrorBoundary without crashing sibling windows or shell', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    registerNativeApp('com.toolbox.calculator', async () => ({
      default: function CrashingCalculator() {
        throw new Error('Simulated divide-by-zero render crash');
      },
    }));

    render(<DesktopShell kernel={kernel} runtime={runtime} />);

    // Launch a healthy sibling app alongside the crashing app
    await runtime.launchApp('com.toolbox.files');
    await runtime.launchApp('com.toolbox.calculator');

    // Calculator renders isolated crash fallback UI while File Manager and DesktopShell remain live
    expect(
      await screen.findByText(/Calculator stopped unexpectedly/i),
    ).toBeTruthy();
    expect(screen.getByText(/Simulated divide-by-zero render crash/i)).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'File Manager' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Application Launcher' })).toBeTruthy();
  });

  it('resolves file extensions and dispatches intents across applications', async () => {
    const app = makeThirdPartyApp('1.0.0', 'Interop Receiver');
    await runtime.installPackage(app.manifest, app.source);

    // File extension resolution via InteropService & openFile
    const assocApps = runtime.interop.getAppsForFile('/home/Documents/sample.lcw');
    expect(assocApps[0]?.manifest.id).toBe('dev.test.lifecycle');

    const launchedFromFile = await runtime.openFile('/home/Documents/sample.lcw');
    expect(launchedFromFile.appId).toBe('dev.test.lifecycle');
    expect(launchedFromFile.launchArgs).toEqual({ filePath: '/home/Documents/sample.lcw' });

    // Intent dispatch to an active instance registered handler
    const sender = await runtime.launchApp('com.toolbox.assistant');
    const receiver = await runtime.launchApp('dev.test.lifecycle');
    const receiverSdk = receiver.bridge.createDirectSdk();
    const receivedPayloads: unknown[] = [];

    receiverSdk.intents.onHandle('inspect-widget', (payload) => {
      receivedPayloads.push(payload);
      return { inspected: true, payload };
    });

    const senderSdk = sender.bridge.createDirectSdk();
    const handlers = await senderSdk.intents.listHandlers('inspect-widget');
    expect(handlers.some((h) => h.appId === 'dev.test.lifecycle')).toBe(true);

    const intentResult = await senderSdk.intents.dispatch(
      'inspect-widget',
      { target: 'metrics' },
      'dev.test.lifecycle',
    );
    expect(receivedPayloads).toEqual([{ target: 'metrics' }]);
    expect(intentResult).toEqual({ inspected: true, payload: { target: 'metrics' } });
  });
});
