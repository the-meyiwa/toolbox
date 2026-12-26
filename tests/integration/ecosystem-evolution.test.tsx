import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from '@runtime/lifecycle';
import { executeAssistantTool } from '@runtime/assistant/assistant-tools';
import { DesktopShell } from '@shell/DesktopShell';
import {
  FileTypeIcon,
  detectSystemFolderPreset,
  getCustomFolderIcon,
  renderFolderIconSvg,
  resetCustomFolderIcon,
  setCustomFolderIcon,
} from '@design/FileTypeIcon';

describe('Toolbox Ecosystem Architecture & Experience Evolution', () => {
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
    kernel.dispose();
  });

  it('propagates application install/uninstall across registry state, capabilities, commands, file associations, and notifications', async () => {
    const manifest = {
      schemaVersion: 1 as const,
      id: 'dev.test.audiomerge',
      name: 'Audio Merger',
      shortName: 'Audio Merger',
      version: '1.0.0',
      description: 'Combine multiple audio tracks into a single file.',
      class: 'community' as const,
      category: 'media' as const,
      developer: { id: 'dev-1', name: 'Test Dev' },
      icon: { kind: 'builtin' as const, name: 'apps' as const },
      runtime: { mode: 'sandbox-iframe' as const, entry: 'index.html', minSdkVersion: '1.0.0' },
      window: {
        defaultWidth: 640,
        defaultHeight: 440,
        minWidth: 320,
        minHeight: 240,
        resizable: true,
        maximizable: true,
        singleton: false,
      },
      permissions: ['notifications' as const],
      capabilities: [
        {
          id: 'audio.merge',
          name: 'Audio Merging',
          description: 'Merge MP3 and WAV audio files',
          inputTypes: ['.mp3', '.wav'],
        },
      ],
      commands: [{ id: 'merge-tracks', label: 'Merge Audio Tracks' }],
      fileAssociations: [{ extensions: ['.mp3', '.wav'], role: 'editor' as const }],
    };
    const source = { html: '<div>Audio Merger</div>', css: '', js: '' };

    // Before installation: not installed, cannot push notifications, capabilities absent
    expect(runtime.getAppState(manifest.id)).toBe('unavailable');
    expect(runtime.findAppsByCapability('audio.merge')).toHaveLength(0);
    expect(
      kernel.notifications.push({
        appId: manifest.id,
        title: 'Blocked before install',
        bypassRateLimit: true,
      }),
    ).toBeNull();

    // Install: capabilities, commands, file associations, and notifications become active
    await runtime.installPackage(manifest, source);
    expect(runtime.getAppState(manifest.id)).toBe('installed');
    expect(runtime.findAppsByCapability('audio.merge').map((r) => r.manifest.id)).toContain(
      manifest.id,
    );
    expect(runtime.getRegisteredCommands().some((c) => c.appId === manifest.id)).toBe(true);
    expect(runtime.interop.setDefaultAppForExtension('.mp3', manifest.id)).toBe(true);
    expect(runtime.interop.getDefaultAppForExtension('.mp3')).toBe(manifest.id);
    expect(
      kernel.notifications.push({
        appId: manifest.id,
        title: 'Allowed while installed',
        bypassRateLimit: true,
      }),
    ).not.toBeNull();

    // Launch -> state becomes 'running'
    const inst = await runtime.launchApp(manifest.id);
    expect(runtime.getAppState(manifest.id)).toBe('running');

    // Uninstall -> active instance closed, capabilities/commands/file-assoc/notifications revoked
    await runtime.uninstallApp(manifest.id);
    expect(runtime.instancesStore.getState()[inst.instanceId]).toBeUndefined();
    expect(runtime.getAppState(manifest.id)).toBe('unavailable');
    expect(runtime.findAppsByCapability('audio.merge')).toHaveLength(0);
    expect(runtime.getRegisteredCommands().some((c) => c.appId === manifest.id)).toBe(false);
    expect(runtime.interop.getDefaultAppForExtension('.mp3')).toBeNull();
    expect(
      kernel.notifications.push({
        appId: manifest.id,
        title: 'Blocked after uninstall',
        bypassRateLimit: true,
      }),
    ).toBeNull();
  });

  it('Assistant accurately distinguishes installed vs available-to-install applications', async () => {
    const assistantInst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = assistantInst.bridge.createDirectSdk();

    // Calculator is installed
    const calcDiscovery = await executeAssistantTool(
      sdk,
      'discover_capabilities',
      JSON.stringify({ query: 'calculator' }),
    );
    expect(calcDiscovery.ok).toBe(true);
    const calcData = calcDiscovery.data as {
      installed: Array<{ appId: string }>;
      availableToInstall: Array<{ appId: string }>;
    };
    expect(calcData.installed.some((a) => a.appId === 'com.toolbox.calculator')).toBe(true);

    // An uninstalled Store app is returned under availableToInstall, NEVER under installed
    const storeListings = runtime.marketplace.list();
    const uninstalledListing = storeListings.find((l) => !runtime.registry.get(l.appId));
    expect(uninstalledListing).toBeTruthy();

    const storeDiscovery = await executeAssistantTool(
      sdk,
      'discover_capabilities',
      JSON.stringify({ query: uninstalledListing!.manifest.name }),
    );
    expect(storeDiscovery.ok).toBe(true);
    const storeData = storeDiscovery.data as {
      installed: Array<{ appId: string }>;
      availableToInstall: Array<{ appId: string; state: string }>;
    };
    expect(storeData.installed.some((a) => a.appId === uninstalledListing!.appId)).toBe(false);
    expect(
      storeData.availableToInstall.some(
        (a) => a.appId === uninstalledListing!.appId && a.state === 'available',
      ),
    ).toBe(true);

    // Attempting to launch an uninstalled Store app recommends installing it
    const launchAttempt = await executeAssistantTool(
      sdk,
      'launch_app',
      JSON.stringify({ app: uninstalledListing!.manifest.name }),
    );
    expect(launchAttempt.ok).toBe(false);
    expect((launchAttempt.data as { availableToInstall?: boolean })?.availableToInstall).toBe(true);
  });

  it('enforces Developer Account access control for Developer Studio and handles revocation', async () => {
    // 1. Guest account cannot launch Developer Studio
    await expect(runtime.launchApp('com.toolbox.studio')).rejects.toThrow(/Access denied/i);
    expect(runtime.getAppState('com.toolbox.studio')).toBe('unavailable');

    // 2. Standard authenticated user still cannot launch Developer Studio
    kernel.entitlements.setAuthenticatedUser('std-user', { email: 'standard@example.com' });
    expect(kernel.entitlements.getAccountRole()).toBe('standard');
    await expect(runtime.launchApp('com.toolbox.studio')).rejects.toThrow(/Access denied/i);

    // DesktopShell hides Developer Studio from Dock for non-developers
    const { rerender } = render(<DesktopShell kernel={kernel} runtime={runtime} />);
    expect(screen.queryByRole('button', { name: 'Developer Studio' })).toBeNull();

    // 3. Authorized developer account CAN launch Developer Studio and sees it in Dock
    kernel.entitlements.setAuthenticatedUser('dev-user', {
      email: 'dev@example.com',
      role: 'developer',
    });
    rerender(<DesktopShell kernel={kernel} runtime={runtime} />);
    expect(screen.getByRole('button', { name: 'Developer Studio' })).toBeTruthy();

    const studioInst = await runtime.launchApp('com.toolbox.studio');
    expect(studioInst.appId).toBe('com.toolbox.studio');

    // 4. Revoking developer privileges closes open Developer Studio instances
    kernel.entitlements.setAuthenticatedUser(null);
    await new Promise((r) => setTimeout(r, 20));
    expect(runtime.instancesStore.getState()[studioInst.instanceId]).toBeUndefined();
  });

  it('renders distinct semantic system folder icons and persists custom folder icon overrides', () => {
    expect(detectSystemFolderPreset('Desktop').glyph).toBe('desktop');
    expect(detectSystemFolderPreset('Documents').glyph).toBe('documents');
    expect(detectSystemFolderPreset('Downloads').glyph).toBe('downloads');
    expect(detectSystemFolderPreset('Images').glyph).toBe('images');
    expect(detectSystemFolderPreset('Projects').glyph).toBe('projects');
    expect(detectSystemFolderPreset('.Trash').glyph).toBe('trash');

    const docsSvg = renderFolderIconSvg({ name: 'Documents', path: '/home/Documents', size: 28 });
    const projectsSvg = renderFolderIconSvg({ name: 'Projects', path: '/home/Projects', size: 28 });
    expect(docsSvg).not.toBe(projectsSvg);

    // Apply custom icon override for a user folder
    const folderPath = '/home/ClientWork';
    setCustomFolderIcon(folderPath, { glyph: 'archives', color: 'emerald' });
    expect(getCustomFolderIcon(folderPath)).toEqual({ glyph: 'archives', color: 'emerald' });

    const { container } = render(
      <FileTypeIcon name="ClientWork" path={folderPath} kind="folder" size={32} />,
    );
    expect(container.innerHTML).toContain('#2E9464'); // Emerald front color

    // Restore default removes custom override cleanly
    resetCustomFolderIcon(folderPath);
    expect(getCustomFolderIcon(folderPath)).toBeUndefined();
  });
});
