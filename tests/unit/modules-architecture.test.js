import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  TOOLS,
  BY_ID,
  PUBLIC_TOOLS,
  OFFLINE_TOOLS,
  OPENABLE_KINDS,
  isCoreTool,
  isDynamicTool,
  listDynamicTools,
  onRegistryChange,
  registerDynamicTool,
  unregisterDynamicTool,
  toolsAccepting,
} from '../../js/registry/index.js';
import { KINDS, KIND_IDS, kindFromFilename } from '../../js/registry/kinds.js';
import { TOOL_STYLES, hasToolModule, loadToolModule } from '../../js/registry/loader.js';
import { validateRegistry } from '../../js/registry/schema.js';
import {
  MAX_SOURCE_BYTES,
  MODULE_ICON_PRESETS,
  MODULE_PERMISSIONS,
  normalizeModuleId,
  parseModulePackage,
  sanitizeModuleIcon,
  serializeModulePackage,
  validateModuleManifest,
} from '../../js/lib/modules/schema.js';
import { MODULE_TEMPLATES } from '../../js/lib/modules/templates.js';
import { hydrateInstalledModulesSync, MODULE_INDEX_KEY } from '../../js/lib/modules/boot.js';
import {
  MAX_DATA_KEYS_PER_MODULE,
  deleteModule,
  exportModulePackage,
  forkModule,
  getModule,
  getModuleData,
  importModulePackage,
  listModuleDataKeys,
  listModules,
  removeModuleData,
  resetMemoryModuleStore,
  rollbackModule,
  saveModule,
  setModuleData,
  setModuleEnabled,
} from '../../js/lib/modules/store.js';
import { buildSandboxSrcdoc, handleBridgeRpc } from '../../js/lib/modules/bridge.js';
import { executeModuleTool } from '../../js/lib/assistant/module-tools.js';

const ROOT = new URL('../../', import.meta.url);
const readFile = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

function withCleanStore(fn) {
  return async () => {
    resetMemoryModuleStore();
    try {
      await fn();
    } finally {
      resetMemoryModuleStore();
    }
  };
}

test('Static invariants: Core Modules hub, .tbmod kind, stylesheet, and navigation wiring', () => {
  assert.ok(KIND_IDS.has('module'));
  assert.equal(KINDS.module.ext, 'tbmod');
  assert.equal(kindFromFilename('tip-split.tbmod'), 'module');
  assert.equal(kindFromFilename('tip-split.tbmod.json'), 'module');

  const modulesTool = BY_ID.get('modules');
  assert.ok(modulesTool, 'modules tool must exist in registry');
  assert.equal(modulesTool.source, 'core');
  assert.ok(modulesTool.accepts.includes('module'));
  assert.deepEqual(validateRegistry(TOOLS), []);

  assert.deepEqual(TOOL_STYLES.modules, ['modules.css']);
  const modCss = readFile('css/modules.css');
  assert.ok(modCss.length > 500);
  assert.equal(/transition\s*:\s*all\b/i.test(modCss), false, 'css/modules.css must not use transition: all');

  const html = readFile('index.html');
  const desktopNav = html.match(/<nav[^>]*id="desktop-nav-links"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
  assert.ok(desktopNav.includes('href="#modules"'));
  assert.equal(desktopNav.includes('href="#about"'), false);

  const mobileNav = html.match(/<nav[^>]*id="mobile-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
  assert.ok(mobileNav.includes('href="#modules"'));

  const filesystemSrc = readFile('js/lib/filesystem.js');
  assert.ok(filesystemSrc.includes("'tbmod'"));

  const ideSrc = readFile('js/lib/playground/ide.js');
  assert.ok(ideSrc.includes('packageAsModule'));
});

test('Schema validation: slug normalization, malicious icon sanitization, permissions, package roundtrip, and source limits', () => {
  assert.equal(normalizeModuleId('Tip & Tax Splitter!'), 'mod-tip-tax-splitter');
  assert.equal(normalizeModuleId('mod-Existing-One'), 'mod-existing-one');

  const evilSvg = '<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(1)</script></svg>';
  assert.equal(sanitizeModuleIcon(evilSvg), MODULE_ICON_PRESETS.cube);
  assert.equal(sanitizeModuleIcon('<svg><foreignObject></foreignObject></svg>'), MODULE_ICON_PRESETS.cube);
  assert.equal(sanitizeModuleIcon('calculator'), MODULE_ICON_PRESETS.calculator);

  assert.throws(() => validateModuleManifest({ name: 'Private Test', kind: 'declarative', category: 'private', definition: { inputs: [{ id: 'a', label: 'A', type: 'number' }], outputs: [{ label: 'Out', operation: 'calculate', expression: 'a * 2' }] } }));

  const manifest = validateModuleManifest({
    name: 'Tip Calculator.',
    description: 'Calculate bill tip and split.',
    kind: 'declarative',
    category: 'numbers',
    permissions: ['storage', 'bogus-perm', 'clipboard', 'storage'],
    definition: {
      inputs: [
        { id: 'bill', label: 'Bill', type: 'number', defaultValue: '100' },
        { id: 'pct', label: 'Tip %', type: 'number', defaultValue: '15' },
      ],
      outputs: [
        { label: 'Tip', operation: 'calculate', expression: 'bill * (pct / 100)', decimals: 2 },
      ],
    },
  });

  assert.equal(manifest.id, 'mod-tip-calculator');
  assert.equal(manifest.description, 'Calculate bill tip and split');
  assert.deepEqual(manifest.permissions, ['storage', 'clipboard']);

  const pkgText = serializeModulePackage(manifest);
  const parsed = parseModulePackage(pkgText);
  assert.equal(parsed.id, manifest.id);
  assert.equal(parsed.name, manifest.name);
  assert.equal(parsed.definition.outputs[0].expression, 'bill * (pct / 100)');

  assert.throws(() => parseModulePackage(JSON.stringify({ format: 'wrong.format', module: {} })), /Unsupported Module package format/);

  assert.throws(() => validateModuleManifest({
    name: 'Too Big',
    kind: 'sandbox',
    source: { html: 'a'.repeat(MAX_SOURCE_BYTES + 10), css: '', js: '' },
  }), /size limit/);
});

test('Starter templates are all valid manifests', () => {
  assert.ok(MODULE_TEMPLATES.length >= 4);
  for (const tpl of MODULE_TEMPLATES) {
    const valid = validateModuleManifest(tpl);
    assert.ok(valid.id.startsWith('mod-'));
  }
});

test('Dynamic Registry: live registration/unregistration, openable kinds, change events, and Core tool protection', () => {
  assert.equal(isCoreTool('word-counter'), true);
  assert.equal(isCoreTool('modules'), true);

  assert.throws(() => registerDynamicTool({
    id: 'word-counter',
    name: 'Fake',
    description: 'Should fail',
    category: 'text',
    keywords: ['fake'],
    icon: MODULE_ICON_PRESETS.cube,
  }), /conflicts with a built-in Toolbox tool/);

  assert.equal(unregisterDynamicTool('word-counter'), false);

  const initialCount = TOOLS.length;
  const initialPublicCount = PUBLIC_TOOLS.length;
  const initialOfflineCount = OFFLINE_TOOLS.length;
  const events = [];
  const off = onRegistryChange((ev) => events.push(ev));

  try {
    const added = registerDynamicTool({
      id: 'mod-reg-smoke',
      name: 'Smoke Test Module',
      description: 'Tests live registration',
      category: 'developer',
      keywords: ['smoke', 'module'],
      accepts: ['text'],
      offline: true,
      icon: MODULE_ICON_PRESETS.code,
    });

    assert.equal(added.source, 'module');
    assert.equal(TOOLS.length, initialCount + 1);
    assert.equal(PUBLIC_TOOLS.length, initialPublicCount + 1);
    assert.equal(OFFLINE_TOOLS.length, initialOfflineCount + 1);
    assert.equal(isDynamicTool('mod-reg-smoke'), true);
    assert.equal(BY_ID.get('mod-reg-smoke')?.name, 'Smoke Test Module');
    assert.ok(toolsAccepting('text').some(t => t.id === 'mod-reg-smoke'));
    assert.ok(OPENABLE_KINDS.has('text'));
    assert.ok(listDynamicTools().some(t => t.id === 'mod-reg-smoke'));
    assert.equal(events.some(e => e.type === 'register' && e.id === 'mod-reg-smoke'), true);

    assert.equal(unregisterDynamicTool('mod-reg-smoke'), true);
    assert.equal(TOOLS.length, initialCount);
    assert.equal(PUBLIC_TOOLS.length, initialPublicCount);
    assert.equal(OFFLINE_TOOLS.length, initialOfflineCount);
    assert.equal(BY_ID.has('mod-reg-smoke'), false);
    assert.equal(isDynamicTool('mod-reg-smoke'), false);
    assert.equal(events.some(e => e.type === 'unregister' && e.id === 'mod-reg-smoke'), true);
  } finally {
    off();
    unregisterDynamicTool('mod-reg-smoke');
  }
});

test('Store, Loader & Declarative Headless Execution lifecycle', withCleanStore(async () => {
  hydrateInstalledModulesSync();

  const created = await saveModule({
    name: 'VAT Split',
    description: 'Calculate net and VAT breakdown',
    category: 'business',
    kind: 'declarative',
    iconKey: 'calculator',
    definition: {
      inputs: [
        { id: 'gross', label: 'Gross amount', type: 'number', defaultValue: '107.5' },
        { id: 'vat', label: 'VAT %', type: 'number', defaultValue: '7.5' },
      ],
      outputs: [
        { label: 'Net', operation: 'calculate', expression: 'gross / (1 + vat / 100)', decimals: 2 },
        { label: 'Tax', operation: 'calculate', expression: 'gross - (gross / (1 + vat / 100))', decimals: 2 },
      ],
    },
  });

  assert.equal(created.id, 'mod-vat-split');
  assert.ok(BY_ID.has('mod-vat-split'));
  assert.equal(hasToolModule('mod-vat-split'), true);

  const loaded = await loadToolModule('mod-vat-split');
  assert.equal(loaded.default.describe().kind, 'text');
  const res = await loaded.default.runHeadless('', { gross: 215, vat: 7.5 });
  assert.equal(res.status, 'success');
  assert.equal(res.outputs[0].value, 200);
  assert.equal(res.outputs[1].value, 15);

  const updated = await saveModule({
    ...created,
    definition: {
      inputs: created.definition.inputs,
      outputs: [
        { label: 'Net v2', operation: 'calculate', expression: 'gross / (1 + vat / 100)', decimals: 2 },
      ],
    },
  }, { note: 'Simplified outputs', bumpVersion: true });
  assert.equal(updated.version, '1.0.1');
  assert.equal(updated.revisions.length, 1);

  const restored = await rollbackModule(created.id, 0);
  assert.equal(restored.definition.outputs.length, 2);
  assert.equal(restored.version, '1.0.2');

  await setModuleEnabled(created.id, false);
  assert.equal(BY_ID.has(created.id), false);
  await setModuleEnabled(created.id, true);
  assert.equal(BY_ID.has(created.id), true);

  const forked = await forkModule(created.id, { name: 'VAT Split Custom' });
  assert.equal(forked.id, 'mod-vat-split-custom');
  assert.equal(forked.version, '1.0.0');

  const pkg = await exportModulePackage(created.id);
  assert.equal(pkg.filename, 'mod-vat-split.tbmod');
  const reimported = await importModulePackage(pkg.text);
  assert.equal(reimported.id, 'mod-vat-split-2');

  const firstSame = await saveModule({
    name: 'Same Name',
    kind: 'sandbox',
    source: { html: '<p>One</p>', css: '', js: '' },
  });
  const secondSame = await saveModule({
    name: 'Same Name',
    kind: 'sandbox',
    source: { html: '<p>Two</p>', css: '', js: '' },
  });
  assert.equal(firstSame.id, 'mod-same-name');
  assert.equal(secondSame.id, 'mod-same-name-2');
  assert.equal((await getModule('mod-same-name'))?.source?.html, '<p>One</p>');

  await setModuleData(created.id, 'lastGross', 500);
  assert.equal(await getModuleData(created.id, 'lastGross'), 500);
  assert.deepEqual(await listModuleDataKeys(created.id), ['lastGross']);
  await removeModuleData(created.id, 'lastGross');
  assert.equal(await getModuleData(created.id, 'lastGross'), null);

  await setModuleData(created.id, 'cleanupTest', { ok: true });
  assert.equal(await deleteModule(created.id), true);
  assert.equal(await getModule(created.id), null);
  assert.equal(BY_ID.has(created.id), false);
  assert.equal(await getModuleData(created.id, 'cleanupTest'), null);
}));

test('Store isolated KV bounds enforce key count limits cleanly', withCleanStore(async () => {
  const mod = await saveModule({
    name: 'Quota Module',
    kind: 'sandbox',
    permissions: ['storage'],
    source: { html: '<p>Hi</p>', css: '', js: '' },
  });
  for (let i = 0; i < MAX_DATA_KEYS_PER_MODULE; i++) {
    await setModuleData(mod.id, `k${i}`, i);
  }
  await assert.rejects(() => setModuleData(mod.id, 'overflow', 1), /storage limit/);
}));

test('Sandbox Security: strict CSP without network, safe tag escaping, and permission-checked RPC bridge', withCleanStore(async () => {
  const offlineMod = validateModuleManifest({
    name: 'Offline Sandbox',
    kind: 'sandbox',
    permissions: ['storage'],
    source: {
      html: '<div id="app"></div>',
      css: 'body { color: var(--text); }</style><script>evil()',
      js: 'console.log("</script>");',
    },
  });

  const offlineDoc = buildSandboxSrcdoc(offlineMod, { token: 'tok-1', themeMode: 'dark' });
  assert.ok(offlineDoc.includes("connect-src 'none'"));
  assert.ok(offlineDoc.includes('<\\/style>'), 'escaped </style> should appear inside style text');
  assert.equal(offlineDoc.match(/<\/style>/gi)?.length, 1, 'only the outer </style> tag may close the stylesheet');
  assert.equal(offlineDoc.includes('("</script>")'), false);

  const netMod = validateModuleManifest({
    ...offlineMod,
    permissions: ['storage', 'network', 'actions'],
  });
  const netDoc = buildSandboxSrcdoc(netMod, { token: 'tok-2', themeMode: 'light' });
  assert.ok(netDoc.includes('connect-src https:;'));

  // Undeclared permissions denied
  const deniedClip = await handleBridgeRpc(offlineMod, 'clipboard.writeText', { text: 'abc' });
  assert.equal(deniedClip.ok, false);
  assert.equal(deniedClip.code, 'permission_denied');

  const deniedFiles = await handleBridgeRpc(offlineMod, 'files.list', { path: '/Home' });
  assert.equal(deniedFiles.ok, false);
  assert.equal(deniedFiles.code, 'permission_denied');

  const deniedActions = await handleBridgeRpc(offlineMod, 'actions.run', { name: 'toolbox.describe', input: { tool_id: 'word-counter' } });
  assert.equal(deniedActions.ok, false);
  assert.equal(deniedActions.code, 'permission_denied');

  // Granted storage permission works and stays isolated
  const installed = await saveModule(offlineMod);
  const putRes = await handleBridgeRpc(installed, 'storage.set', { key: 'note', value: { text: 'hello' } });
  assert.equal(putRes.ok, true);
  const getRes = await handleBridgeRpc(installed, 'storage.get', { key: 'note' });
  assert.equal(getRes.ok, true);
  assert.deepEqual(getRes.result, { text: 'hello' });

  // Actions permission still blocks admin tools and dangerous non-allowlisted actions
  const blockedAdminAction = await handleBridgeRpc(netMod, 'actions.run', { name: 'toolbox.open', input: { tool_id: 'toolbox-admin' } });
  assert.equal(blockedAdminAction.ok, false);
  assert.equal(blockedAdminAction.code, 'permission_denied');

  const blockedDeleteAction = await handleBridgeRpc(netMod, 'actions.run', { name: 'files.delete', input: {} });
  assert.equal(blockedDeleteAction.ok, false);
  assert.equal(blockedDeleteAction.code, 'permission_denied');
}));

test('Assistant Module Tool Pack: create, list, get, update, fork, and confirmed delete', withCleanStore(async () => {
  const created = await executeModuleTool('modules_create', {
    name: 'Unit Multiplier',
    description: 'Multiply value by a factor',
    category: 'numbers',
    kind: 'declarative',
    definition: {
      inputs: [
        { id: 'value', label: 'Value', type: 'number', defaultValue: '10' },
        { id: 'factor', label: 'Factor', type: 'number', defaultValue: '2.5' },
      ],
      outputs: [
        { label: 'Result', operation: 'calculate', expression: 'value * factor', decimals: 2 },
      ],
    },
  });
  assert.equal(created.status, 'success');
  assert.equal(created.id, 'mod-unit-multiplier');

  const listed = await executeModuleTool('modules_list', {});
  assert.equal(listed.status, 'success');
  assert.equal(listed.modules.length, 1);

  const fetched = await executeModuleTool('modules_get', { id: created.id });
  assert.equal(fetched.status, 'success');
  assert.equal(fetched.module.name, 'Unit Multiplier');

  const updated = await executeModuleTool('modules_update', {
    id: created.id,
    name: 'Unit Multiplier Pro',
    note: 'Renamed via Assistant',
  });
  assert.equal(updated.status, 'success');
  assert.equal(updated.version, '1.0.1');

  const delUnconfirmed = await executeModuleTool('modules_delete', { id: created.id });
  assert.equal(delUnconfirmed.status, 'confirmation_required');
  assert.ok(await getModule(created.id));

  const delConfirmed = await executeModuleTool('modules_delete', { id: created.id, confirmed: true });
  assert.equal(delConfirmed.status, 'success');
  assert.equal(await getModule(created.id), null);
}));

test('Hydrate from lightweight index cache works cleanly', () => {
  const previous = typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  const mockStore = new Map();
  if (!previous) {
    globalThis.localStorage = {
      getItem: (k) => (mockStore.has(k) ? mockStore.get(k) : null),
      setItem: (k, v) => mockStore.set(k, String(v)),
      removeItem: (k) => mockStore.delete(k),
    };
  }
  try {
    globalThis.localStorage.setItem(MODULE_INDEX_KEY, JSON.stringify([
      {
        id: 'mod-cached-demo',
        name: 'Cached Demo',
        description: 'Hydrated without heavy runtime imports',
        category: 'everyday',
        kind: 'declarative',
        iconKey: 'spark',
        icon: MODULE_ICON_PRESETS.spark,
        keywords: ['cached', 'demo'],
        enabled: true,
        permissions: [],
      },
    ]));
    const count = hydrateInstalledModulesSync();
    assert.equal(count, 1);
    assert.ok(BY_ID.has('mod-cached-demo'));
    assert.equal(hasToolModule('mod-cached-demo'), true);
  } finally {
    unregisterDynamicTool('mod-cached-demo');
    globalThis.localStorage.removeItem(MODULE_INDEX_KEY);
    if (!previous) delete globalThis.localStorage;
  }
});
