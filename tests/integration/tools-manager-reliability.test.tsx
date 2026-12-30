import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { MAX_PACKAGE_BYTES, parseAppPackage, serializeAppPackage } from '@runtime/packaging';
import { DesktopShell } from '@shell/DesktopShell';

describe('Tools Manager Reliability, Edge Cases & Security', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    kernel.settings.setSetupCompleted(true);
    kernel.settings.setEnvironmentMode('immersive');
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('prevents simultaneous duplicate installation requests and keeps state consistent across rapid tab switches', async () => {
    const installSpy = vi.spyOn(runtime, 'installPackage');
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps', { tab: 'store' });

    const searchInput = await screen.findByLabelText('Search applications', {}, { timeout: 5000 });
    fireEvent.change(searchInput, { target: { value: 'Unit Converter' } });

    const installBtn = await screen.findByRole('button', { name: 'Install' }, { timeout: 5000 });
    // Trigger two rapid simultaneous clicks in the same tick
    fireEvent.click(installBtn);
    fireEvent.click(installBtn);

    // Rapidly switch tabs while install settles
    fireEvent.click(screen.getByRole('tab', { name: /Installed/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Tools Store/i }));

    await waitFor(() => {
      expect(runtime.registry.get('dev.madselkie.unit-converter')).toBeTruthy();
    });
    expect(installSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Open' })).toBeTruthy();
  });

  it('preserves state consistency after failed installation and failed uninstallation', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps', { tab: 'store' });

    const searchInput = await screen.findByLabelText('Search applications', {}, { timeout: 5000 });
    fireEvent.change(searchInput, { target: { value: 'Unit Converter' } });

    const installSpy = vi
      .spyOn(runtime, 'installPackage')
      .mockRejectedValueOnce(new Error('Simulated storage write error'));

    fireEvent.click(await screen.findByRole('button', { name: 'Install' }, { timeout: 5000 }));

    expect(await screen.findByText('Simulated storage write error')).toBeTruthy();
    expect(runtime.registry.get('dev.madselkie.unit-converter')).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy();

    // Now let install succeed, then fail uninstall
    installSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    await waitFor(() => {
      expect(runtime.registry.get('dev.madselkie.unit-converter')).toBeTruthy();
    });

    vi.spyOn(runtime, 'uninstallApp').mockRejectedValueOnce(new Error('Uninstall blocked'));
    fireEvent.click(screen.getByRole('tab', { name: /Installed/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall' }));
    // Confirm inside dialog
    const dialogButtons = screen.getAllByRole('button', { name: 'Uninstall' });
    fireEvent.click(dialogButtons[dialogButtons.length - 1]!);

    expect(await screen.findByText('Uninstall blocked')).toBeTruthy();
    // Tool must remain installed in authoritative registry
    expect(runtime.registry.get('dev.madselkie.unit-converter')).toBeTruthy();
  });

  it('handles special characters, case-insensitive search, Escape clear without losing category, and tab persistence', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps', { tab: 'store' });

    // Open horizontal Filters tray and select Utilities category + madselkie publisher
    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }, { timeout: 5000 }));
    fireEvent.click(screen.getByLabelText('Filter by category'));
    fireEvent.click(await screen.findByRole('option', { name: 'Utilities' }));
    fireEvent.click(screen.getByRole('button', { name: 'madselkie' }));

    const searchInput = screen.getByLabelText('Search applications') as HTMLInputElement;

    // Special regex characters should not crash and should show empty state
    fireEvent.change(searchInput, { target: { value: '[a-z]+(.*)?^$' } });
    expect(await screen.findByText('No matching tools found.')).toBeTruthy();

    // Case-insensitive search
    fireEvent.change(searchInput, { target: { value: 'uNiT cOnVeRtEr' } });
    expect(await screen.findByText('Unit Converter')).toBeTruthy();

    // Persists across tabs
    fireEvent.click(screen.getByRole('tab', { name: /Installed/i }));
    expect(searchInput.value).toBe('uNiT cOnVeRtEr');
    fireEvent.click(screen.getByRole('tab', { name: /Tools Store/i }));
    expect(searchInput.value).toBe('uNiT cOnVeRtEr');

    // Escape clears search WITHOUT losing selected filters (tray auto-collapsed on tab switch; filters persist)
    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(searchInput.value).toBe('');
    const filtersBtn = screen.getByRole('button', { name: 'Filters (2)' });
    expect(filtersBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(filtersBtn);
    expect(screen.getByRole('button', { name: 'madselkie' }).className).toContain('primary');
  });

  it('guards developer plugin toggles, requires removal confirmation, and surfaces errors as alerts', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.apps', { tab: 'plugins' });

    // Chess Engine is active by default
    const disableBtn = await screen.findByRole('button', { name: 'Disable' }, { timeout: 5000 });
    const toggleSpy = vi.spyOn(runtime.plugins, 'setEnabled');

    // Rapid double-click should only invoke once while busy
    fireEvent.click(disableBtn);
    fireEvent.click(disableBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Enable' })).toBeTruthy();
    });
    expect(toggleSpy).toHaveBeenCalledTimes(1);

    // Failed toggle surfaces an error alert and preserves disabled state
    toggleSpy.mockRejectedValueOnce(new Error('Engine failed to initialize'));
    fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Engine failed to initialize')).toBeTruthy();

    // Remove requires confirmation; Cancel leaves plugin intact
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Remove Developer Plugin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      runtime.plugins.listCatalog().find((e) => e.manifest.id === 'plugin.toolbox.chess-engine')
        ?.installed,
    ).toBe(true);
  });

  it('rejects empty, malformed, oversized, tampered, and unsupported package inputs without partial registration', async () => {
    await expect(parseAppPackage('')).rejects.toThrow(/empty/i);
    await expect(parseAppPackage('   ')).rejects.toThrow(/empty/i);
    await expect(parseAppPackage('{not-json')).rejects.toThrow(/not valid JSON/i);
    await expect(parseAppPackage(JSON.stringify({ format: 'wrong.v0' }))).rejects.toThrow(
      /Unsupported package format/i,
    );
    await expect(parseAppPackage('x'.repeat(MAX_PACKAGE_BYTES + 16))).rejects.toThrow(
      /maximum allowed size/i,
    );

    // Valid package tampered after signing fails SHA-256 integrity
    const validRaw = await serializeAppPackage(
      {
        schemaVersion: 1,
        id: 'dev.test.integrity',
        name: 'Integrity Test',
        shortName: 'Integrity',
        version: '1.0.0',
        description: 'Validates SHA-256 package integrity checks.',
        class: 'community',
        category: 'utilities',
        developer: { id: 'test', name: 'Test Dev', verified: false },
        icon: { kind: 'builtin', name: 'apps' },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: {
          defaultWidth: 500,
          defaultHeight: 400,
          minWidth: 320,
          minHeight: 240,
          resizable: true,
          maximizable: true,
          singleton: false,
        },
        permissions: [],
      },
      { html: '<h1>OK</h1>', css: '', js: '' },
    );
    const parsedOk = await parseAppPackage(validRaw);
    expect(parsedOk.manifest.id).toBe('dev.test.integrity');

    const tampered = JSON.parse(validRaw) as { source: { html: string } };
    tampered.source.html = '<h1>TAMPERED</h1>';
    await expect(parseAppPackage(JSON.stringify(tampered))).rejects.toThrow(/SHA-256 mismatch/i);
    expect(runtime.registry.get('dev.test.integrity')).toBeUndefined();
  });
});
