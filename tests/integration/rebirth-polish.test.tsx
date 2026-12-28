import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { LEGACY_TOOL_DEFINITIONS } from '@apps/store-tools/legacy-tool-catalog';
import { FileTypeIcon } from '@design/index';
import { createKernel } from '@kernel/kernel';
import { isValidWallpaperPreset, WALLPAPER_PRESETS } from '@kernel/settings/wallpapers';
import { createRuntime } from '@runtime/index';
import { getNativeAppLoader } from '@runtime/system-manifests';
import { DesktopShell } from '@shell/DesktopShell';

describe('Rebirth Polish: Wallpapers, Title Bars, Workspaces, Legacy Icons & All Tools', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localStorage.clear();
    registerSystemApps();
  });

  it('defaults to a randomized solid/gradient wallpaper and supports custom wallpaper data URLs', async () => {
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();

    const initial = kernel.settings.store.getState().wallpaper;
    expect(isValidWallpaperPreset(initial)).toBe(true);
    expect(WALLPAPER_PRESETS.some((p) => p.id === initial)).toBe(true);

    const next = kernel.settings.randomizeWallpaper();
    expect(next).not.toBe(initial);
    expect(WALLPAPER_PRESETS.some((p) => p.id === next)).toBe(true);

    await kernel.settings.setCustomWallpaperDataUrl('data:image/png;base64,iVBORw0KGgo=');
    expect(kernel.settings.store.getState().wallpaper).toBe('custom');
    expect(kernel.settings.customWallpaperStore.getState()).toBe('data:image/png;base64,iVBORw0KGgo=');

    await kernel.settings.clearCustomWallpaper();
    expect(kernel.settings.customWallpaperStore.getState()).toBeNull();
    expect(kernel.settings.store.getState().wallpaper).not.toBe('custom');
  });

  it('renders only centered title and close/minimize/maximize buttons on window title bars', async () => {
    const kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    const runtime = createRuntime(kernel);
    await runtime.boot();

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.calculator');

    const dialog = await screen.findByRole('dialog', { name: 'Calculator' });
    const titlebar = dialog.querySelector('.tb-window-titlebar')!;
    const buttons = titlebar.querySelectorAll('button');
    expect(buttons.length).toBe(3);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Close Calculator');
    expect(buttons[1]?.getAttribute('aria-label')).toBe('Minimize Calculator');
    expect(buttons[2]?.getAttribute('aria-label')).toBe('Maximize Calculator');
    expect(titlebar.querySelector('.tb-window-util-controls')).toBeNull();
    expect(titlebar.querySelector('.tb-window-title-center')?.textContent).toBe('Calculator');
  });

  it('starts with a single workspace and no pre-created extra workspaces', async () => {
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();
    expect(kernel.workspaces.store.getState().workspaces).toHaveLength(1);
    expect(kernel.workspaces.store.getState().workspaces[0]?.name).toBe('Main');
  });

  it('renders legacy Toolbox colored SVG file & folder icons via FileTypeIcon', () => {
    const { container } = render(
      <div>
        <FileTypeIcon name="report.pdf" kind="file" size={28} />
        <FileTypeIcon name="Projects" kind="directory" size={24} />
        <FileTypeIcon name="index.ts" kind="file" size={24} />
      </div>,
    );
    expect(container.querySelector('.file-icon-pdf')).toBeTruthy();
    expect(container.querySelector('.file-icon-folder')).toBeTruthy();
    expect(container.querySelector('.file-icon-code')).toBeTruthy();
  });

  it('builds and registers every legacy Toolbox tool natively in Rebirth', () => {
    // 182 legacy tools minus 4 excluded (assistant & code-playground promoted to native system apps; chess & sudoku retired)
    expect(LEGACY_TOOL_DEFINITIONS.length).toBe(178);
    for (const def of LEGACY_TOOL_DEFINITIONS) {
      expect(getNativeAppLoader(def.appId)).toBeDefined();
    }
  });
});
