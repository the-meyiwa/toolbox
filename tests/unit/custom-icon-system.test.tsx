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
import { LEGACY_TOOL_DEFINITIONS } from '@apps/store-tools/legacy-tool-catalog';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';

const PHASE5_BATCH1_APP_IDS: readonly string[] = [
  // Core Documents & Knowledge (5)
  'com.toolbox.text',
  'dev.madselkie.scribe',
  'dev.madselkie.notes',
  'dev.madselkie.books-library',
  'dev.madselkie.markdown-preview',
  // Files, Archives & Transfer (4)
  'dev.madselkie.file-compressor',
  'dev.madselkie.file-decompressor',
  'dev.madselkie.file-drop',
  'dev.madselkie.lossless-archiver',
  // PDF Precision Instruments (16)
  'dev.madselkie.pdf-editor',
  'dev.madselkie.pdf-merge',
  'dev.madselkie.pdf-split',
  'dev.madselkie.image-to-pdf',
  'dev.madselkie.pdf-to-image',
  'dev.madselkie.pdf-ocr',
  'dev.madselkie.pdf-compare',
  'dev.madselkie.pdf-nup',
  'dev.madselkie.pdf-page-tools',
  'dev.madselkie.pdf-colour',
  'dev.madselkie.pdf-crop',
  'dev.madselkie.pdf-attachments',
  'dev.madselkie.pdf-tables',
  'dev.madselkie.pdf-protect',
  'dev.madselkie.pdf-repair',
  'dev.madselkie.pdf-workflow',
  // Text & Typography Instruments (12)
  'dev.madselkie.word-studio',
  'dev.madselkie.case-converter',
  'dev.madselkie.find-replace',
  'dev.madselkie.slug-generator',
  'dev.madselkie.lorem-ipsum',
  'dev.madselkie.text-diff',
  'dev.madselkie.text-cleaner',
  'dev.madselkie.list-tools',
  'dev.madselkie.text-transformer',
  'dev.madselkie.text-extractor',
  'dev.madselkie.hidden-characters',
  'dev.madselkie.morse-code',
];

describe('Toolbox Custom Skeuomorphic Icon System (Reference 12 + Phase 5 Batch 1)', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps System and Application registries logically separate (6 System + 43 Application = 49 total)', () => {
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
    expect(appIds).toHaveLength(43);

    // Original 6 reference application icons remain present and untouched
    for (const refId of ['assistant', 'browser', 'developer-studio', 'learn', 'loom', 'terminal']) {
      expect(appIds).toContain(refId);
    }

    for (const entry of Object.values(SYSTEM_ICON_REGISTRY)) {
      expect(entry.family).toBe('system');
      expect(entry.src).toMatch(/^\/app-icons\/system\/[a-z0-9-]+\.svg$/);
    }
    for (const entry of Object.values(APPLICATION_ICON_REGISTRY)) {
      expect(entry.family).toBe('application');
      expect(entry.src).toMatch(/^\/app-icons\/apps\/[a-z0-9-]+\.svg$/);
    }
  });

  it('ships valid, self-contained 128x128 SVG files on disk for all 49 registered icons with no orphan assets', () => {
    const all = [
      ...Object.values(SYSTEM_ICON_REGISTRY),
      ...Object.values(APPLICATION_ICON_REGISTRY),
    ];
    expect(all).toHaveLength(49);

    const registeredSrcs = new Set<string>();
    for (const entry of all) {
      expect(registeredSrcs.has(entry.src), `Duplicate src: ${entry.src}`).toBe(false);
      registeredSrcs.add(entry.src);

      const diskPath = path.resolve(process.cwd(), 'public', entry.src.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing SVG asset: ${diskPath}`).toBe(true);
      const svg = fs.readFileSync(diskPath, 'utf8');
      expect(svg).toContain('viewBox="0 0 128 128"');
      expect(svg).not.toMatch(/<script|foreignObject/i);
    }

    // Confirm no unregistered stray files in public/app-icons/{system,apps}
    const diskSystem = fs
      .readdirSync(path.resolve(process.cwd(), 'public/app-icons/system'))
      .filter((f) => f.endsWith('.svg'));
    const diskApps = fs
      .readdirSync(path.resolve(process.cwd(), 'public/app-icons/apps'))
      .filter((f) => f.endsWith('.svg'));
    expect(diskSystem).toHaveLength(6);
    expect(diskApps).toHaveLength(43);
  });

  it('maps every registered appId to an authoritative Toolbox system or Store catalog manifest without collisions', () => {
    const knownSystemIds = new Set(SYSTEM_APP_MANIFESTS.map((m) => m.id));
    const knownLegacyIds = new Set(LEGACY_TOOL_DEFINITIONS.map((d) => d.appId));

    const seenAppIds = new Set<string>();
    for (const entry of [
      ...Object.values(SYSTEM_ICON_REGISTRY),
      ...Object.values(APPLICATION_ICON_REGISTRY),
    ]) {
      for (const appId of entry.appIds) {
        expect(seenAppIds.has(appId), `Duplicate appId mapping: ${appId}`).toBe(false);
        seenAppIds.add(appId);
        expect(
          knownSystemIds.has(appId) || knownLegacyIds.has(appId),
          `Registered icon appId not found in authoritative manifests: ${appId}`,
        ).toBe(true);
      }
    }
  });

  it('resolves all 12 reference targets and all 37 Phase 5 Batch 1 targets without touching out-of-scope apps', () => {
    // Reference 12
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

    // Phase 5 Batch 1 (37 icons)
    expect(PHASE5_BATCH1_APP_IDS).toHaveLength(37);
    for (const appId of PHASE5_BATCH1_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 1 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Pure image tools & later batches remain untouched for Batch 2–6
    for (const deferredAppId of [
      'dev.madselkie.image-compressor',
      'dev.madselkie.image-converter',
      'dev.madselkie.image-resizer',
      'dev.madselkie.invoice-generator',
      'dev.madselkie.json-tools',
      'com.toolbox.calculator',
      'com.toolbox.code',
    ]) {
      expect(resolveCustomIcon({ appId: deferredAppId })).toBeUndefined();
    }
  });

  it('renders full-bleed static asset <img> tiles via AppIconView with zero inline <defs> collisions', () => {
    const ids: CustomIconId[] = [
      'files',
      'settings',
      'launcher',
      'store',
      'terminal',
      'loom',
      'text-editor',
      'scribe',
      'pdf-merge',
      'pdf-split',
      'image-to-pdf',
      'pdf-to-image',
      'word-studio',
      'morse-code',
    ];
    for (const id of ids) {
      const { container, unmount } = render(<AppIconView customId={id} size={44} />);
      const tile = container.querySelector('.tb-app-icon-tile');
      const img = container.querySelector('img.tb-app-icon-tile-img') as HTMLImageElement | null;
      expect(tile?.getAttribute('data-icon-style')).toBe('tile');
      expect(tile?.getAttribute('data-icon-id')).toBe(id);
      expect(img?.getAttribute('src')).toContain('/app-icons/');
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
