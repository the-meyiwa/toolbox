import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import {
  APPLICATION_ICON_REGISTRY,
  SYSTEM_ICON_REGISTRY,
  resolveCustomIcon,
  type CustomIconId,
} from '@design/app-icons';
import { AppIconView } from '@shell/AppIconView';

describe('Toolbox Custom Skeuomorphic Icon System (Phase 2/4 Reference Integration)', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps System and Application registries logically separate with all 12 approved icons', () => {
    const sysIds = Object.keys(SYSTEM_ICON_REGISTRY).sort();
    const appIds = Object.keys(APPLICATION_ICON_REGISTRY).sort();

    expect(sysIds).toEqual([
      'files',
      'launcher',
      'notifications',
      'settings',
      'store',
      'workspaces',
    ]);
    expect(appIds).toEqual([
      'assistant',
      'browser',
      'developer-studio',
      'learn',
      'loom',
      'terminal',
    ]);

    for (const entry of Object.values(SYSTEM_ICON_REGISTRY)) {
      expect(entry.family).toBe('system');
      expect(entry.src).toMatch(/^\/app-icons\/system\/[a-z-]+\.svg$/);
    }
    for (const entry of Object.values(APPLICATION_ICON_REGISTRY)) {
      expect(entry.family).toBe('application');
      expect(entry.src).toMatch(/^\/app-icons\/apps\/[a-z-]+\.svg$/);
    }
  });

  it('ships valid, self-contained 128x128 SVG files on disk for every registered icon', () => {
    const all = [
      ...Object.values(SYSTEM_ICON_REGISTRY),
      ...Object.values(APPLICATION_ICON_REGISTRY),
    ];
    expect(all).toHaveLength(12);

    for (const entry of all) {
      const diskPath = path.resolve(process.cwd(), 'public', entry.src.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing SVG asset: ${diskPath}`).toBe(true);
      const svg = fs.readFileSync(diskPath, 'utf8');
      expect(svg).toContain('viewBox="0 0 128 128"');
      expect(svg).not.toMatch(/<script|foreignObject/i);
    }
  });

  it('maps Learn to dev.madselkie.study without affecting Code Tutor, and resolves all 12 targets', () => {
    expect(resolveCustomIcon({ appId: 'dev.madselkie.study' })?.id).toBe('learn');
    expect(resolveCustomIcon({ appId: 'dev.madselkie.code-tutor' })).toBeUndefined();
    expect(resolveCustomIcon({ appId: 'com.toolbox.files' })?.family).toBe('system');
    expect(resolveCustomIcon({ appId: 'com.toolbox.settings' })?.family).toBe('system');
    expect(resolveCustomIcon({ appId: 'com.toolbox.apps' })?.id).toBe('store');
    expect(resolveCustomIcon({ appId: 'com.toolbox.terminal' })?.family).toBe('application');
    expect(resolveCustomIcon({ appId: 'com.toolbox.assistant' })?.family).toBe('application');
    expect(resolveCustomIcon({ appId: 'com.toolbox.studio' })?.id).toBe('developer-studio');
    expect(resolveCustomIcon({ appId: 'dev.madselkie.browser' })?.id).toBe('browser');
    expect(resolveCustomIcon({ customId: 'launcher' })?.family).toBe('system');
    expect(resolveCustomIcon({ customId: 'notifications' })?.family).toBe('system');
    expect(resolveCustomIcon({ customId: 'workspaces' })?.family).toBe('system');
    expect(resolveCustomIcon({ customId: 'loom' })?.family).toBe('application');
  });

  it('renders full-bleed static asset <img> tiles via AppIconView with zero inline <defs> collisions', () => {
    const ids: CustomIconId[] = ['files', 'settings', 'launcher', 'store', 'terminal', 'loom'];
    for (const id of ids) {
      const { container, unmount } = render(<AppIconView customId={id} size={44} />);
      const tile = container.querySelector('.tb-app-icon-tile');
      const img = container.querySelector('img.tb-app-icon-tile-img') as HTMLImageElement | null;
      expect(tile?.getAttribute('data-icon-style')).toBe('tile');
      expect(tile?.getAttribute('data-icon-id')).toBe(id);
      expect(img?.getAttribute('src')).toContain(`/app-icons/`);
      expect(img?.getAttribute('width')).toBe('44');
      expect(container.querySelector('svg')).toBeNull();
      unmount();
    }
  });

  it('preserves full backward compatibility for unmigrated builtin and third-party SVG app icons', () => {
    // 1. Third-party app using builtin Lucide icon (must NOT be hijacked even if icon.name === "folder")
    const thirdPartyBuiltin = render(
      <AppIconView appId="dev.acme.custom-drive" icon={{ kind: 'builtin', name: 'folder' }} size={20} />,
    );
    expect(thirdPartyBuiltin.container.querySelector('.tb-app-icon-tile')).toBeNull();
    expect(thirdPartyBuiltin.container.querySelector('svg')).not.toBeNull();
    thirdPartyBuiltin.unmount();

    // 2. Third-party / unmigrated Store app using inline SVG manifest icon
    const thirdPartySvg = render(
      <AppIconView
        appId="dev.madselkie.json-tools"
        icon={{
          kind: 'svg',
          svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
        }}
        size={22}
      />,
    );
    expect(thirdPartySvg.container.querySelector('.tb-app-icon-tile')).toBeNull();
    expect(thirdPartySvg.container.querySelector('.tb-app-icon-svg svg circle')).not.toBeNull();
    thirdPartySvg.unmount();
  });
});
