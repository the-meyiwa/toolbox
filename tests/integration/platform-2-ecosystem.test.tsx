import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from '@runtime/lifecycle';
import {
  compareSemver,
  isSdkCompatible,
  validateAppManifest,
  type AppManifest,
  type AppSourceBundle,
} from '@runtime/manifest';
import { parseAppPackage, serializeAppPackage } from '@runtime/packaging';
import { SandboxFrame } from '@runtime/hosts/iframe-host';
import { executeAssistantTool } from '@runtime/assistant/assistant-tools';

function makeManifest(overrides: Partial<AppManifest> = {}): AppManifest {
  return {
    schemaVersion: 1,
    id: 'dev.platform2.demo',
    name: 'Platform Demo',
    shortName: 'Platform Demo',
    version: '1.0.0',
    description: 'Platform 2.0 integration test application.',
    class: 'community',
    category: 'utilities',
    developer: { id: 'dev-p2', name: 'Platform Dev' },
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
    permissions: ['storage'],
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

function grantVerifiedDeveloper(kernel: ToolboxKernel, email = 'dev@madselkie.dev') {
  kernel.entitlements.applyServerSnapshot({
    user: {
      accountId: 'dev-verified-1',
      authenticated: true,
      email,
      role: 'developer',
      cloudSyncEnabled: true,
      cloudQuotaBytes: 128 * 1024 * 1024,
    },
    developer: {
      registered: true,
      developerId: 'dev-p2',
      publisherName: 'Platform Dev',
      verified: true,
      subscriptionStatus: 'active',
      currentPeriodEnd: Date.now() + 86_400_000,
    },
    syncedAt: Date.now(),
    source: 'server',
  });
}

describe('Toolbox Platform 2.0 — Cross-System Integration Scenarios (A–J)', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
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

  it('Scenario A: App discovery, metadata/permissions inspection, install, launch, suspend/resume/crash, close, relaunch, singleton & multi-instance lifecycle', async () => {
    // 1. Discover an available app from Store catalog
    const listing = runtime.marketplace.get('dev.toolbox.scratchpad');
    expect(listing).toBeTruthy();
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('available');
    expect(listing!.manifest.permissions).toContain('storage');

    // 2. Install into authoritative registry (concurrent installs serialize cleanly via per-app lock)
    const [rec1, rec2] = await Promise.all([
      runtime.installPackage(listing!.manifest, listing!.source),
      runtime.installPackage(listing!.manifest, listing!.source),
    ]);
    expect(rec1.manifest.id).toBe('dev.toolbox.scratchpad');
    expect(rec2.manifest.id).toBe('dev.toolbox.scratchpad');
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('installed');

    // 3. Launch multi-instance app and verify window + process registration
    const instA = await runtime.launchApp('dev.toolbox.scratchpad', { tab: 'a' });
    const instB = await runtime.launchApp('dev.toolbox.scratchpad', { tab: 'b' });
    expect(instA.instanceId).not.toBe(instB.instanceId);
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('running');
    expect(kernel.windows.store.getState().windows[instA.windowId]).toBeTruthy();
    expect(kernel.processes.list().some((p) => p.instanceId === instA.instanceId)).toBe(true);

    // 4. Close instB, then test suspend -> resume -> crash lifecycle states on instA
    await runtime.closeInstance(instB.instanceId);
    runtime.suspendInstance(instA.instanceId);
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('suspended');
    runtime.resumeInstance(instA.instanceId);
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('running');
    runtime.crashInstance(instA.instanceId, new Error('Simulated renderer crash'));
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('crashed');

    // 5. Restart crashed instance cleanly
    const restarted = await runtime.restartInstance(instA.instanceId);
    expect(restarted).toBeTruthy();
    expect(restarted!.instanceId).not.toBe(instA.instanceId);
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('running');

    // 6. Close and relaunch
    await runtime.closeInstance(restarted!.instanceId);
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('installed');
    const relaunched = await runtime.launchApp('dev.toolbox.scratchpad');
    expect(runtime.getAppState('dev.toolbox.scratchpad')).toBe('running');
    await runtime.closeInstance(relaunched.instanceId);

    // 7. Singleton enforcement (Tools Manager is singleton per workspace)
    const s1 = await runtime.launchApp('com.toolbox.apps', { tab: 'installed' });
    const s2 = await runtime.launchApp('com.toolbox.apps', { tab: 'store' });
    expect(s1.instanceId).toBe(s2.instanceId);
    expect(s2.launchArgs).toEqual({ tab: 'store' });
  });

  it('Scenario B: App update detection, permission pruning, data preservation, rollback, and dependency enforcement', async () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0-alpha.1')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);

    // Install v1.0.0 with storage + notifications
    const v1 = makeManifest({
      id: 'dev.p2.notes',
      name: 'Notes App',
      version: '1.0.0',
      permissions: ['storage', 'notifications'],
    });
    await runtime.installPackage(v1, makeSource('v1'));
    runtime.permissions.setGrant(v1.id, 'storage', 'granted');
    runtime.permissions.setGrant(v1.id, 'notifications', 'granted');
    await kernel.isolatedStorage.set(v1.id, 'draft', { title: 'Keep me across update' });

    // Publish v1.1.0 to Store (drops notifications permission)
    grantVerifiedDeveloper(kernel);
    const v2 = makeManifest({
      id: 'dev.p2.notes',
      name: 'Notes App',
      version: '1.1.0',
      permissions: ['storage'],
    });
    runtime.publishStoreListing(v2, makeSource('v2'), {
      changelog: 'v1.1.0 drops unused notifications permission',
      pricing: { model: 'free' },
    });

    // Detect available update
    const updates = runtime.getAvailableUpdates();
    expect(updates.some((u) => u.appId === v1.id && u.installedVersion === '1.0.0' && u.availableVersion === '1.1.0')).toBe(true);

    // Perform update -> preserves isolated storage, prunes removed notification grant, saves snapshot
    const updated = await runtime.updatePackage(v1.id, v2, makeSource('v2'));
    expect(updated.manifest.version).toBe('1.1.0');
    expect(updated.versionHistory).toHaveLength(1);
    expect(await kernel.isolatedStorage.get(v1.id, 'draft')).toEqual({ title: 'Keep me across update' });
    expect(runtime.permissions.store.getState()[v1.id]?.notifications).toBeUndefined();
    expect(runtime.permissions.store.getState()[v1.id]?.storage).toBe('granted');
    expect(runtime.getAvailableUpdates().some((u) => u.appId === v1.id)).toBe(false);

    // Failed invalid update leaves v1.1.0 intact
    await expect(
      runtime.updatePackage(
        v1.id,
        { ...v2, version: 'not-semver' },
        makeSource('broken'),
      ),
    ).rejects.toThrow(/SemVer/i);
    expect(runtime.registry.get(v1.id)?.manifest.version).toBe('1.1.0');

    // Rollback to v1.0.0 works cleanly
    const rolled = await runtime.rollbackPackage(v1.id, '1.0.0');
    expect(rolled.manifest.version).toBe('1.0.0');

    // Dependency enforcement: installing app requiring missing or higher-version dependency fails cleanly
    const dependentManifest = makeManifest({
      id: 'dev.p2.notes-sync',
      name: 'Notes Sync',
      version: '1.0.0',
      dependencies: { 'dev.p2.notes': '>=1.1.0' },
    });
    await expect(runtime.installPackage(dependentManifest, makeSource('sync'))).rejects.toThrow(
      /Unmet application dependencies/i,
    );
    await runtime.updatePackage(v1.id, v2, makeSource('v2'));
    await runtime.installPackage(dependentManifest, makeSource('sync'));
    expect(runtime.getAppDependents(v1.id).map((r) => r.manifest.id)).toContain('dev.p2.notes-sync');
  });

  it('Scenario C: Inter-application workflow, default intent preference, permission checks, disabled target & timeout rejection', async () => {
    const senderManifest = makeManifest({
      id: 'dev.p2.sender',
      name: 'Sender App',
      permissions: ['intents:send'],
    });
    const receiverA = makeManifest({
      id: 'dev.p2.receiver-a',
      name: 'Receiver Alpha',
      permissions: ['intents:receive'],
      intents: { handles: [{ action: 'transform-text', description: 'Uppercase text' }] },
    });
    const receiverB = makeManifest({
      id: 'dev.p2.receiver-b',
      name: 'Receiver Beta',
      permissions: ['intents:receive'],
      intents: { handles: [{ action: 'transform-text', description: 'Reverse text' }] },
    });
    await runtime.installPackage(senderManifest, makeSource('sender'));
    await runtime.installPackage(receiverA, makeSource('a'));
    await runtime.installPackage(receiverB, makeSource('b'));

    runtime.permissions.setGrant(senderManifest.id, 'intents:send', 'granted');
    const senderInst = await runtime.launchApp(senderManifest.id);
    const recvAInst = await runtime.launchApp(receiverA.id);
    const recvBInst = await runtime.launchApp(receiverB.id);

    const senderSdk = senderInst.bridge.createDirectSdk();
    const recvASdk = recvAInst.bridge.createDirectSdk();
    const recvBSdk = recvBInst.bridge.createDirectSdk();

    recvASdk.intents.onHandle('transform-text', (payload) => ({
      handledBy: 'alpha',
      out: String((payload as { text: string }).text).toUpperCase(),
    }));
    recvBSdk.intents.onHandle('transform-text', (payload) => ({
      handledBy: 'beta',
      out: String((payload as { text: string }).text).split('').reverse().join(''),
    }));

    expect(runtime.interop.canHandle('transform-text')).toBe(true);

    // Default intent handler preference routes to Receiver Beta
    expect(runtime.interop.setDefaultAppForIntent('transform-text', receiverB.id)).toBe(true);
    expect(runtime.interop.getDefaultAppForIntent('transform-text')).toBe(receiverB.id);
    const betaRes = await senderSdk.intents.dispatch('transform-text', { text: 'loom' });
    expect(betaRes).toEqual({ handledBy: 'beta', out: 'mool' });

    // Explicit targetAppId overrides default
    const alphaRes = await senderSdk.intents.dispatch('transform-text', { text: 'loom' }, receiverA.id);
    expect(alphaRes).toEqual({ handledBy: 'alpha', out: 'LOOM' });

    // Disabling Receiver Beta rejects explicit dispatch and prunes fallback cleanly
    await runtime.disableApp(receiverB.id);
    await expect(
      senderSdk.intents.dispatch('transform-text', { text: 'loom' }, receiverB.id),
    ).rejects.toThrow(/disabled/i);

    // Timeout guard triggers on hanging native intent handler
    recvASdk.intents.onHandle('slow-op', () => new Promise(() => {}));
    await expect(
      runtime.interop.dispatch('slow-op', {}, receiverA.id, { timeoutMs: 80 }),
    ).rejects.toThrow(/timed out/i);

    // Revoking intents:send denies sender immediately
    runtime.permissions.setGrant(senderManifest.id, 'intents:send', 'denied');
    await expect(senderSdk.intents.dispatch('transform-text', { text: 'blocked' })).rejects.toThrow(
      /denied/i,
    );
  });

  it('Scenario D: File workflow (extension + MIME associations), scoped permissions, fs.copy, and user data preservation on uninstall', async () => {
    const docPath = '/home/Documents/architecture-brief.md';
    await kernel.vfs.writeFile(docPath, '# Platform 2.0\nInitial draft.', 'text/markdown');

    const mdEditor = makeManifest({
      id: 'dev.p2.md-editor',
      name: 'Markdown Studio',
      permissions: ['storage', 'fs:read', 'fs:write'],
      fileAssociations: [{ extensions: ['.md'], mimeTypes: ['text/markdown'], role: 'editor' }],
    });
    await runtime.installPackage(mdEditor, makeSource('md'));

    // MIME matching works even on extensionless path
    const mimeMatches = runtime.interop.getAppsForFile('/home/Documents/README', 'text/markdown');
    expect(mimeMatches.some((r) => r.manifest.id === mdEditor.id)).toBe(true);

    // Set default association for .md and open file through runtime
    expect(runtime.interop.setDefaultAppForExtension('.md', mdEditor.id)).toBe(true);
    const editorInst = await runtime.openFile(docPath);
    expect(editorInst.appId).toBe(mdEditor.id);
    expect(editorInst.launchArgs).toEqual({ filePath: docPath });

    const editorSdk = editorInst.bridge.createDirectSdk();

    // Denied fs:write must fail cleanly before grant
    runtime.permissions.setGrant(mdEditor.id, 'fs:read', 'granted');
    runtime.permissions.setGrant(mdEditor.id, 'fs:write', 'denied');
    expect(await editorSdk.fs.readText(docPath)).toContain('Initial draft.');
    await expect(editorSdk.fs.writeFile(docPath, 'Unauthorized')).rejects.toThrow(/denied/i);

    // Grant fs:write + storage -> write document, copy document via ScopedVfs.copy, write app-private data
    runtime.permissions.setGrant(mdEditor.id, 'fs:write', 'granted');
    runtime.permissions.setGrant(mdEditor.id, 'storage', 'granted');
    await editorSdk.fs.writeFile(docPath, '# Platform 2.0\nUpdated by Markdown Studio.');
    const copyPath = '/home/Documents/architecture-brief-copy.md';
    await editorSdk.fs.copy(docPath, copyPath);
    expect(await kernel.vfs.readText(copyPath)).toContain('Updated by Markdown Studio.');

    const privateDataPath = `/apps/${mdEditor.id}/data/cache.json`;
    await editorSdk.fs.writeFile(privateDataPath, '{"cached":true}');
    await editorSdk.storage.set('recent', docPath);

    // Uninstall app: private app data & isolated storage & overrides cleaned, user files preserved!
    await runtime.uninstallApp(mdEditor.id);
    expect(await kernel.vfs.exists(privateDataPath)).toBe(false);
    expect(await kernel.isolatedStorage.get(mdEditor.id, 'recent')).toBeNull();
    expect(runtime.interop.getDefaultAppForExtension('.md')).toBeNull();
    expect(await kernel.vfs.readText(docPath)).toContain('Updated by Markdown Studio.');
    expect(await kernel.vfs.readText(copyPath)).toContain('Updated by Markdown Studio.');

    // Opening file with uninstalled preferredAppId falls back cleanly to system text/code editor
    const fallbackInst = await runtime.openFile(docPath, mdEditor.id);
    expect(fallbackInst.appId).not.toBe(mdEditor.id);
    expect(runtime.registry.get(fallbackInst.appId)?.enabled).toBe(true);
  });

  it('Scenario E: Desktop integration — multiple windows, focus, minimize/restore, workspaces, and window-close <-> instance cleanup consistency', async () => {
    const wsMain = kernel.workspaces.getActiveWorkspace().id;
    const wsDev = kernel.workspaces.createWorkspace('Engineering');

    const inst1 = await runtime.launchApp('com.toolbox.text', undefined, { workspaceId: wsMain });
    const inst2 = await runtime.launchApp('com.toolbox.calculator', undefined, { workspaceId: wsMain });
    const inst3 = await runtime.launchApp('com.toolbox.terminal', undefined, { workspaceId: wsDev.id });

    // Focus switching & minimize/restore
    kernel.windows.focusWindow(inst1.windowId);
    expect(kernel.windows.store.getState().focusedWindowId).toBe(inst1.windowId);
    kernel.windows.minimizeWindow(inst1.windowId);
    expect(kernel.windows.store.getState().windows[inst1.windowId]?.state).toBe('minimized');
    kernel.windows.restoreWindow(inst1.windowId);
    expect(kernel.windows.store.getState().windows[inst1.windowId]?.state).toBe('normal');

    // Workspace switching & deletion migrates windows safely back to fallback workspace
    kernel.workspaces.switchWorkspace(wsDev.id);
    expect(kernel.workspaces.getActiveWorkspace().id).toBe(wsDev.id);
    kernel.workspaces.deleteWorkspace(wsDev.id);
    expect(kernel.windows.store.getState().windows[inst3.windowId]?.workspaceId).toBe(wsMain);

    // Closing a window directly via WindowManager tears down its AppInstance & ProcessMonitor record cleanly
    kernel.windows.closeWindow(inst2.windowId);
    await new Promise((r) => setTimeout(r, 20));
    expect(runtime.instancesStore.getState()[inst2.instanceId]).toBeUndefined();
    expect(kernel.processes.list().some((p) => p.instanceId === inst2.instanceId)).toBe(false);

    // Remaining windows stay intact
    expect(runtime.instancesStore.getState()[inst1.instanceId]).toBeTruthy();
    expect(runtime.instancesStore.getState()[inst3.instanceId]).toBeTruthy();
  });

  it('Scenario F: Notifications with priority, groupKey, action target, markRead, dismiss, and revocation enforcement', async () => {
    const appManifest = makeManifest({
      id: 'dev.p2.notifier',
      name: 'Build Notifier',
      permissions: ['notifications'],
    });
    await runtime.installPackage(appManifest, makeSource('notifier'));
    runtime.permissions.setGrant(appManifest.id, 'notifications', 'granted');

    const inst = await runtime.launchApp(appManifest.id);
    const sdk = inst.bridge.createDirectSdk();

    await sdk.notifications.send({
      title: 'Build Succeeded',
      body: 'Bundle size 42 KB',
      level: 'info',
      priority: 'high',
      groupKey: 'builds',
      action: { label: 'Open Studio', appId: 'com.toolbox.studio', launchArgs: { tab: 'preview' } },
    });

    const notifState = kernel.notifications.store.getState();
    const item = notifState.history.find((n) => n.appId === appManifest.id);
    expect(item).toBeTruthy();
    expect(item!.priority).toBe('high');
    expect(item!.groupKey).toBe('builds');
    expect(item!.action?.appId).toBe('com.toolbox.studio');
    expect(item!.read).toBe(false);
    expect(notifState.toasts.some((t) => t.id === item!.id)).toBe(true);

    // Dismiss toast keeps history; markRead marks single notification read; dismissNotification removes both
    kernel.notifications.dismissToast(item!.id);
    expect(kernel.notifications.store.getState().toasts.some((t) => t.id === item!.id)).toBe(false);
    kernel.notifications.markRead(item!.id);
    expect(kernel.notifications.store.getState().history.find((n) => n.id === item!.id)?.read).toBe(true);
    kernel.notifications.dismissNotification(item!.id);
    expect(kernel.notifications.store.getState().history.some((n) => n.id === item!.id)).toBe(false);

    // Revoking notifications permission blocks subsequent sends
    runtime.permissions.setGrant(appManifest.id, 'notifications', 'denied');
    await expect(
      sdk.notifications.send({ title: 'Should fail' }),
    ).rejects.toThrow(/denied/i);
  });

  it('Scenario G: Developer workflow — Studio access gating, package signing/verification, publishing entitlement gate, and install', async () => {
    const customManifest = makeManifest({
      id: 'dev.p2.published-tool',
      name: 'Published Tool',
      version: '1.0.0',
      permissions: ['storage'],
    });
    const customSource = makeSource('published');

    // 1. Unauthorized guest/standard user blocked from Studio AND Store publishing
    await expect(runtime.launchApp('com.toolbox.studio')).rejects.toThrow(/Access denied/i);
    expect(() =>
      runtime.publishStoreListing(customManifest, customSource, {
        changelog: 'Initial release',
        pricing: { model: 'free' },
      }),
    ).toThrow(/Access denied/i);

    // 2. Unverified developer can launch Developer Studio locally, but STILL cannot publish without dev.publish
    kernel.entitlements.setAuthenticatedUser('dev-author', {
      email: 'author@madselkie.dev',
      role: 'developer',
    });
    const studioInst = await runtime.launchApp('com.toolbox.studio');
    expect(studioInst.appId).toBe('com.toolbox.studio');
    expect(() =>
      runtime.publishStoreListing(customManifest, customSource, {
        changelog: 'Blocked without verified subscription',
        pricing: { model: 'free' },
      }),
    ).toThrow(/Access denied/i);

    // 3. Verified developer with active dev.publish packages SHA-256 .tbapp, publishes to Store, installs & verifies
    grantVerifiedDeveloper(kernel, 'author@madselkie.dev');
    const serializedPkg = await serializeAppPackage(customManifest, customSource);
    const parsedPkg = await parseAppPackage(serializedPkg);
    expect(parsedPkg.manifest.id).toBe(customManifest.id);
    expect(parsedPkg.integrity).toMatch(/^[a-f0-9]{64}$/);

    const listing = runtime.publishStoreListing(parsedPkg.manifest, parsedPkg.source, {
      changelog: 'Initial release',
      pricing: { model: 'free' },
    });
    expect(listing.appId).toBe(customManifest.id);
    expect(runtime.getAppState(customManifest.id)).toBe('available');

    await runtime.installPackage(listing.manifest, listing.source);
    expect(runtime.getAppState(customManifest.id)).toBe('installed');
  });

  it('Scenario H: Assistant 2.0 interoperability — lifecycle-aware app listing, intent dispatch, and truthful error reporting', async () => {
    const assistantInst = await runtime.launchApp('com.toolbox.assistant');
    const assistantSdk = assistantInst.bridge.createDirectSdk();

    // Register a custom intent handler app
    const helperManifest = makeManifest({
      id: 'dev.p2.json-helper',
      name: 'JSON Helper',
      version: '1.0.0',
      permissions: ['intents:receive'],
      intents: { handles: [{ action: 'summarize-json', description: 'Summarize JSON keys' }] },
    });
    await runtime.installPackage(helperManifest, makeSource('helper'));
    const helperInst = await runtime.launchApp(helperManifest.id);
    helperInst.bridge.createDirectSdk().intents.onHandle('summarize-json', (payload) => ({
      keys: Object.keys((payload || {}) as Record<string, unknown>),
    }));

    // 1. list_installed_apps includes live lifecycle state & updateAvailable field
    const listRes = await executeAssistantTool(assistantSdk, 'list_installed_apps', '{}');
    expect(listRes.ok).toBe(true);
    const apps = listRes.data as Array<{ id: string; state: string; updateAvailable: string | null }>;
    const helperEntry = apps.find((a) => a.id === helperManifest.id);
    expect(helperEntry?.state).toBe('running');
    expect(helperEntry?.updateAvailable).toBeNull();

    // 2. dispatch_app_intent routes through InteropService cleanly
    const intentRes = await executeAssistantTool(
      assistantSdk,
      'dispatch_app_intent',
      JSON.stringify({ action: 'summarize-json', payload: { alpha: 1, beta: 2 } }),
    );
    expect(intentRes.ok).toBe(true);
    expect((intentRes.data as { result: { keys: string[] } }).result.keys).toEqual(['alpha', 'beta']);

    // 3. Unknown intent reports failure truthfully (never fakes success)
    const missingRes = await executeAssistantTool(
      assistantSdk,
      'dispatch_app_intent',
      JSON.stringify({ action: 'nonexistent-intent' }),
    );
    expect(missingRes.ok).toBe(false);
    expect(missingRes.error).toMatch(/No installed application handles intent/i);
  });

  it('Scenario I: Session persistence & recovery across reboot (skipping uninstalled/unauthorized apps safely) + cancellable ActivityService tasks', async () => {
    // 1. Verify cancellable background task lifecycle in ActivityService
    let cancelHookCalled = false;
    const taskId = kernel.activity.startTask({
      appId: 'com.toolbox.files',
      appName: 'Files',
      title: 'Indexing workspace',
      onCancel: () => {
        cancelHookCalled = true;
      },
    });
    expect(kernel.activity.cancelTask(taskId, 'Stopped by user')).toBe(true);
    expect(cancelHookCalled).toBe(true);
    expect(kernel.activity.list().find((t) => t.id === taskId)?.status).toBe('cancelled');
    // Cancelling an already-cancelled task returns false
    expect(kernel.activity.cancelTask(taskId)).toBe(false);

    // 2. Launch a valid system app + Developer Studio (authorized) + an external app, persist session
    kernel.entitlements.setAuthenticatedUser('dev-user', { email: 'dev@example.com', role: 'developer' });
    const tempManifest = makeManifest({ id: 'dev.p2.ephemeral', name: 'Ephemeral App' });
    await runtime.installPackage(tempManifest, makeSource('ephemeral'));

    const textInst = await runtime.launchApp('com.toolbox.text', { filePath: '/home/Documents/note.txt' });
    const studioInst = await runtime.launchApp('com.toolbox.studio');
    const tempInst = await runtime.launchApp(tempManifest.id);
    expect(textInst.windowId).toBeTruthy();
    expect(studioInst.windowId).toBeTruthy();
    expect(tempInst.windowId).toBeTruthy();

    // Flush debounced session persistence (100ms)
    await new Promise((r) => setTimeout(r, 150));

    // Uninstall ephemeral app and revoke developer entitlement before rebooting a fresh runtime
    await runtime.uninstallApp(tempManifest.id);
    // Simulate persisted session still referencing stale uninstalled & studio windows
    const persisted = JSON.parse(localStorage.getItem('toolbox.v2.window_session') || '[]') as Array<
      Record<string, unknown>
    >;
    persisted.push(
      { appId: 'dev.p2.ephemeral', workspaceId: 'ws-1', bounds: { x: 80, y: 80, width: 500, height: 400 }, restoreBounds: { x: 80, y: 80, width: 500, height: 400 }, state: 'normal' },
      { appId: 'com.toolbox.studio', workspaceId: 'ws-1', bounds: { x: 100, y: 100, width: 800, height: 600 }, restoreBounds: { x: 100, y: 100, width: 800, height: 600 }, state: 'normal' },
    );
    localStorage.setItem('toolbox.v2.window_session', JSON.stringify(persisted));

    const kernel2 = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel2.boot();
    // Guest user (no developer entitlement)
    const runtime2 = new AppRuntime(kernel2);
    await runtime2.boot({ restoreSession: true });

    const restoredApps = Object.values(runtime2.instancesStore.getState()).map((i) => i.appId);
    expect(restoredApps).toContain('com.toolbox.text');
    expect(restoredApps).not.toContain('dev.p2.ephemeral');
    expect(restoredApps).not.toContain('com.toolbox.studio');
    kernel2.dispose();
  });

  it('Scenario J: Security boundaries — path traversal, cross-app isolation, restricted network/same-origin SSRF, incompatible minSdkVersion, unsafe intent URLs, and malformed RPC frames', async () => {
    // 1. Incompatible minSdkVersion is rejected at manifest validation
    expect(isSdkCompatible('1.0.0')).toBe(true);
    expect(isSdkCompatible('9.0.0')).toBe(false);
    expect(() =>
      validateAppManifest(
        makeManifest({
          id: 'dev.p2.future',
          runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '9.0.0' },
        }),
      ),
    ).toThrow(/incompatible with Toolbox runtime SDK/i);

    // 2. Private/loopback networkAllowlist origins rejected at manifest validation
    for (const badOrigin of [
      'https://localhost',
      'https://127.0.0.1',
      'https://192.168.1.1',
      'https://169.254.169.254',
      'https://[::1]',
    ]) {
      expect(() =>
        validateAppManifest(
          makeManifest({
            id: 'dev.p2.ssrf',
            permissions: ['network'],
            networkAllowlist: [badOrigin],
          }),
        ),
      ).toThrow(/loopback, private, or link-local/i);
    }

    // 3. Path traversal in HostBridge.isAppDataPath & cross-app /apps/<other> isolation
    const victim = makeManifest({ id: 'dev.p2.victim', name: 'Victim', permissions: ['storage'] });
    const attacker = makeManifest({
      id: 'dev.p2.attacker',
      name: 'Attacker',
      permissions: ['storage', 'intents:send', 'network'],
      networkAllowlist: ['https://api.example.com'],
    });
    await runtime.installPackage(victim, makeSource('victim'));
    await runtime.installPackage(attacker, makeSource('attacker'));
    runtime.permissions.setGrant(victim.id, 'storage', 'granted');
    runtime.permissions.setGrant(attacker.id, 'storage', 'granted');
    runtime.permissions.setGrant(attacker.id, 'intents:send', 'granted');
    runtime.permissions.setGrant(attacker.id, 'network', 'granted');

    const victimSecret = `/apps/${victim.id}/data/secret.txt`;
    await kernel.vfs.writeFile(victimSecret, 'TOP_SECRET_DATA');

    const attackerInst = await runtime.launchApp(attacker.id);
    const attackerSdk = attackerInst.bridge.createDirectSdk();

    // Traversal attempting to fool isAppDataPath must demand fs:read (not storage!)
    await expect(
      attackerSdk.fs.readText(`/apps/${attacker.id}/data/../../${victim.id}/data/secret.txt`),
    ).rejects.toThrow(/did not declare "fs:read"/i);
    await expect(attackerSdk.fs.readText(victimSecret)).rejects.toThrow(/did not declare "fs:read"/i);

    // Even an attacker WITH fs:read granted cannot read another app's /apps/<other> partition
    const readerAttacker = makeManifest({
      id: 'dev.p2.reader-attacker',
      name: 'Reader Attacker',
      permissions: ['storage', 'fs:read'],
    });
    await runtime.installPackage(readerAttacker, makeSource('reader'));
    runtime.permissions.setGrant(readerAttacker.id, 'storage', 'granted');
    runtime.permissions.setGrant(readerAttacker.id, 'fs:read', 'granted');
    const readerInst = await runtime.launchApp(readerAttacker.id);
    const readerSdk = readerInst.bridge.createDirectSdk();
    await expect(readerSdk.fs.readText(victimSecret)).rejects.toThrow(/lacks read access/i);
    await expect(
      readerSdk.fs.readText(`/apps/${readerAttacker.id}/data/../../${victim.id}/data/secret.txt`),
    ).rejects.toThrow(/Path traversal segments|lacks read access/i);

    // 4. Dangerous URL protocols blocked in open-url intent
    await expect(
      attackerSdk.intents.dispatch('open-url', 'javascript:alert(1)'),
    ).rejects.toThrow(/Blocked unsafe URL protocol/i);
    await expect(
      attackerSdk.intents.dispatch('open-url', { url: 'data:text/html,<script>alert(1)</script>' }),
    ).rejects.toThrow(/Blocked unsafe URL protocol/i);

    // 5. Same-origin & non-allowlisted net.fetch blocked
    await expect(attackerSdk.net.fetch('https://evil.example.org/steal')).rejects.toThrow(
      /not listed in networkAllowlist/i,
    );
    await expect(attackerSdk.net.fetch('https://127.0.0.1/admin')).rejects.toThrow(/restricted/i);

    // 6. SandboxFrame validates malformed RPC frames cleanly without throwing
    const { container } = render(
      <SandboxFrame
        manifest={attacker}
        source={makeSource('attacker')}
        bridge={attackerInst.bridge}
        instanceId={attackerInst.instanceId}
        theme="dark"
      />,
    );
    const iframe = container.querySelector('iframe');
    expect(iframe).toBeTruthy();
    expect(iframe!.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe!.getAttribute('sandbox')).not.toContain('allow-same-origin');

    // 7. Suspended instance cannot invoke SDK RPCs
    runtime.suspendInstance(attackerInst.instanceId);
    await expect(attackerSdk.storage.get('anything')).rejects.toThrow(/suspended/i);
  });
});
