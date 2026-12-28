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

const PHASE5_BATCH2_APP_IDS: readonly string[] = [
  // Accounting & Bookkeeping (4)
  'dev.madselkie.ledger',
  'dev.madselkie.depreciation-calculator',
  'dev.madselkie.vat-calculator',
  'dev.madselkie.margin-markup',
  // Banking, Loans & Payments (4)
  'dev.madselkie.currency-exchange',
  'dev.madselkie.amortization-schedule',
  'dev.madselkie.salary-converter',
  'dev.madselkie.payroll-cost',
  // Invoicing, Billing & Quotations (4)
  'dev.madselkie.invoice-generator',
  'dev.madselkie.timesheet',
  'dev.madselkie.concrete-estimator',
  'dev.madselkie.business-days',
  // Investment, Valuation & Markets (5)
  'dev.madselkie.compound-interest',
  'dev.madselkie.npv-irr',
  'dev.madselkie.break-even',
  'dev.madselkie.cap-table',
  'dev.madselkie.runway-calculator',
  // Business Operations & Management (5)
  'dev.madselkie.podium',
  'dev.madselkie.meeting-cost',
  'dev.madselkie.pto-accrual',
  'dev.madselkie.email-signature',
  'dev.madselkie.unit-economics',
  // Financial Analytics & Reporting (3)
  'dev.madselkie.financial-analyzer',
  'dev.madselkie.subscription-analyzer',
  'dev.madselkie.data-bot',
];

const PHASE5_BATCH3_APP_IDS: readonly string[] = [
  // Code, Compilers & Interactive Labs (6 — Code Playground replaced Code Editor under com.toolbox.code)
  'com.toolbox.code',
  'dev.madselkie.code-tutor',
  'dev.madselkie.algorithm-lab',
  'dev.madselkie.uml-diagram',
  'dev.madselkie.logic-lab',
  'dev.madselkie.flowchart',
  // System Infrastructure, Monitoring & Admin (4)
  'com.toolbox.environments',
  'com.toolbox.monitor',
  'dev.madselkie.toolbox-admin',
  'dev.madselkie.cron-parser',
  // Codecs, Parsers & Developer Utilities (9)
  'dev.madselkie.regex-tester',
  'dev.madselkie.timestamp-converter',
  'dev.madselkie.number-base-converter',
  'dev.madselkie.base64-codec',
  'dev.madselkie.url-codec',
  'dev.madselkie.html-entity-codec',
  'dev.madselkie.string-escaper',
  'dev.madselkie.gzip-codec',
  'dev.madselkie.uuid-generator',
  // Data Formats, Queries & Databases (6)
  'dev.madselkie.json-tools',
  'dev.madselkie.jsonpath-tester',
  'dev.madselkie.xml-tools',
  'dev.madselkie.csv-tools',
  'dev.madselkie.data-converter',
  'dev.madselkie.sql-formatter',
  // Networking, DNS & Web Infrastructure (10)
  'dev.madselkie.net-subnet',
  'dev.madselkie.ip-lookup',
  'dev.madselkie.net-dns-lookup',
  'dev.madselkie.net-whois',
  'dev.madselkie.net-domain-availability',
  'dev.madselkie.net-ssl-viewer',
  'dev.madselkie.net-url-analyzer',
  'dev.madselkie.net-sitemap',
  'dev.madselkie.net-mac-lookup',
  'dev.madselkie.speed-test',
  // Security, Cryptography & Verification (6)
  'dev.madselkie.password-generator',
  'dev.madselkie.file-hash',
  'dev.madselkie.hash-encoder',
  'dev.madselkie.bcrypt-tool',
  'dev.madselkie.jwt-decoder',
  'dev.madselkie.cert-decoder',
];

const PHASE5_BATCH4_APP_IDS: readonly string[] = [
  // Playback, Studio Production & Instruments (5)
  'dev.madselkie.music',
  'dev.madselkie.composition-studio',
  'dev.madselkie.instruments',
  'dev.madselkie.beat-maker',
  'dev.madselkie.sound-effects',
  // Precision Timing, Pitch & Tuning Instruments (3)
  'dev.madselkie.metronome',
  'dev.madselkie.tuner',
  'dev.madselkie.tempo-delay',
  // Music Theory, Chords & Ear Training (3)
  'dev.madselkie.music-theory-library',
  'dev.madselkie.chord-finder',
  'dev.madselkie.ear-training',
  // Audio Engineering, Editing & Acoustic Utilities (6)
  'dev.madselkie.audio-analysis',
  'dev.madselkie.audio-editor',
  'dev.madselkie.audio-converter',
  'dev.madselkie.audio-merger',
  'dev.madselkie.audio-tag-editor',
  'dev.madselkie.speaker-cleaner',
];

const PHASE5_BATCH5_APP_IDS: readonly string[] = [
  // Colour, Optics & Visual Design (6)
  'dev.madselkie.color-workbench',
  'dev.madselkie.color-palette-generator',
  'dev.madselkie.contrast-checker',
  'dev.madselkie.color-blindness-simulator',
  'dev.madselkie.aspect-ratio',
  'dev.madselkie.qr-generator',
  // Photography & Image Processing (6)
  'dev.madselkie.image-compressor',
  'dev.madselkie.image-converter',
  'dev.madselkie.image-resizer',
  'dev.madselkie.image-cropper',
  'dev.madselkie.image-metadata',
  'dev.madselkie.watermark-remover',
  // Cinema, Video Editing & Conversion (8)
  'dev.madselkie.video-editor',
  'dev.madselkie.video-player',
  'dev.madselkie.video-compressor',
  'dev.madselkie.video-trimmer',
  'dev.madselkie.video-merger',
  'dev.madselkie.video-speed',
  'dev.madselkie.video-to-gif',
  'dev.madselkie.add-audio-to-video',
  // 3D & Spatial Design (3)
  'dev.madselkie.3d-lab',
  'dev.madselkie.architecture-editor',
  'dev.madselkie.container-builder',
];

const PHASE5_BATCH6_APP_IDS: readonly string[] = [
  // Communication, Personal Productivity & Platform (7)
  'dev.madselkie.mail',
  'dev.madselkie.messaging',
  'dev.madselkie.calendar',
  'dev.madselkie.focus-timer',
  'dev.madselkie.automations',
  'dev.madselkie.mind',
  'com.toolbox.about',
  // Everyday World, Maps & Interactive Guides (4)
  'dev.madselkie.weather-forecast',
  'dev.madselkie.interactive-map',
  'dev.madselkie.device-comparisons',
  'dev.madselkie.automobile-guide',
  // Dedicated Law & Legal Practice Family (5)
  'dev.madselkie.case-digest',
  'dev.madselkie.case-comparator',
  'dev.madselkie.legal-document-analyzer',
  'dev.madselkie.legal-research',
  'dev.madselkie.legal-pdf',
  // Reference, Knowledge & Sacred Texts (4)
  'dev.madselkie.wiki',
  'dev.madselkie.dictionary',
  'dev.madselkie.bible',
  'dev.madselkie.quran',
  // Science, Chemistry & Medicine (7)
  'dev.madselkie.periodic-table',
  'dev.madselkie.chemical-equation-balancer',
  'dev.madselkie.stoichiometry-calculator',
  'dev.madselkie.compound-database',
  'dev.madselkie.cosmetics-database',
  'dev.madselkie.diseases-database',
  'dev.madselkie.anatomy-explorer',
  // Mathematics, Calculators & Engineering (12)
  'com.toolbox.calculator',
  'dev.madselkie.calculator',
  'dev.madselkie.math-utility',
  'dev.madselkie.percentage-calculator',
  'dev.madselkie.unit-converter',
  'dev.madselkie.random-number',
  'dev.madselkie.ohms-law',
  'dev.madselkie.resistor-code',
  'dev.madselkie.voltage-drop',
  'dev.madselkie.beam-calculator',
  'dev.madselkie.number-to-words',
  'dev.madselkie.date-calculator',
];

describe('Toolbox Custom Skeuomorphic Icon System (Reference 12 + Batches 1–6 — 100% First-Party Coverage)', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps System and Application registries logically separate (6 System + 188 Application = 194 total)', () => {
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
    expect(appIds).toHaveLength(188);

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

  it('ships valid, self-contained 128x128 SVG files on disk for all 194 registered icons with no orphan assets', () => {
    const all = [
      ...Object.values(SYSTEM_ICON_REGISTRY),
      ...Object.values(APPLICATION_ICON_REGISTRY),
    ];
    expect(all).toHaveLength(194);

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
    expect(diskApps).toHaveLength(188);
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

  it('resolves all 12 reference, 37 Batch 1, 25 Batch 2, and 42 Batch 3 targets without touching out-of-scope apps', () => {
    // Reference 12 (Learn and Code Tutor remain distinct identities!)
    expect(resolveCustomIcon({ appId: 'dev.madselkie.study' })?.id).toBe('learn');
    expect(resolveCustomIcon({ appId: 'dev.madselkie.code-tutor' })?.id).toBe('code-tutor');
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

    // Phase 5 Batch 2 (25 icons)
    expect(PHASE5_BATCH2_APP_IDS).toHaveLength(25);
    for (const appId of PHASE5_BATCH2_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 2 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Phase 5 Batch 3 (41 active icons; Code Playground merged into com.toolbox.code)
    expect(PHASE5_BATCH3_APP_IDS).toHaveLength(41);
    for (const appId of PHASE5_BATCH3_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 3 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Phase 5 Batch 4 (17 icons)
    expect(PHASE5_BATCH4_APP_IDS).toHaveLength(17);
    for (const appId of PHASE5_BATCH4_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 4 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Phase 5 Batch 5 (23 icons)
    expect(PHASE5_BATCH5_APP_IDS).toHaveLength(23);
    for (const appId of PHASE5_BATCH5_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 5 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Phase 5 Batch 6 (39 icons -> 100% first-party catalogue coverage)
    expect(PHASE5_BATCH6_APP_IDS).toHaveLength(39);
    for (const appId of PHASE5_BATCH6_APP_IDS) {
      const resolved = resolveCustomIcon({ appId });
      expect(resolved, `Expected Batch 6 icon for ${appId}`).toBeDefined();
      expect(resolved?.family).toBe('application');
    }

    // Verify 100% coverage across every built-in System manifest and every built-in Store tool
    for (const manifest of SYSTEM_APP_MANIFESTS) {
      expect(
        resolveCustomIcon({ appId: manifest.id }),
        `Missing custom icon for System app: ${manifest.id}`,
      ).toBeDefined();
    }
    for (const def of LEGACY_TOOL_DEFINITIONS) {
      expect(
        resolveCustomIcon({ appId: def.appId }),
        `Missing custom icon for first-party Store app: ${def.appId}`,
      ).toBeDefined();
    }

    // Third-party & community app IDs must NEVER receive a first-party custom override
    for (const thirdPartyId of [
      'com.example.third-party',
      'dev.community.json-formatter',
      'org.acme.custom-tool',
    ]) {
      expect(resolveCustomIcon({ appId: thirdPartyId })).toBeUndefined();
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
      'ledger',
      'podium',
      'data-bot',
      'code-editor',
      'environments',
      'system-monitor',
      'music',
      'instruments',
      'beat-maker',
      'metronome',
      'tuner',
      'audio-analysis',
      'speaker-cleaner',
      'color-workbench',
      'color-palette-generator',
      'image-cropper',
      'video-editor',
      'video-player',
      '3d-lab',
      'architecture-editor',
      'container-builder',
      'mail',
      'calendar',
      'case-comparator',
      'legal-pdf',
      'bible',
      'quran',
      'periodic-table',
      'calculator',
      'calculator-pro',
      'resistor-code',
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

    // 2. Third-party Store / community app using inline SVG manifest icon
    const thirdPartySvg = render(
      <AppIconView
        appId="dev.community.custom-svg-tool"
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
