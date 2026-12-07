import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

const { document, localStorage } = setupDOMEnvironment();

test('loader.js: resolver registration, dedup caching, invalid id guard, and Node ensureStyle no-op', async () => {
  const {
    loadToolModule,
    hasToolModule,
    registerModuleResolver,
    invalidateModuleCache,
    ensureStyle,
    ensureToolStyles,
  } = await import('../../js/registry/loader.js');

  await assert.rejects(() => loadToolModule('../escape'), /Invalid tool id/);
  assert.equal(hasToolModule('../escape'), false);

  let loads = 0;
  const unregister = registerModuleResolver((id) => {
    if (id !== 'custom-demo-mod') return null;
    return async () => {
      loads++;
      return { default: { render() {} } };
    };
  });

  try {
    assert.equal(hasToolModule('custom-demo-mod'), true);
    const [m1, m2] = await Promise.all([
      loadToolModule('custom-demo-mod'),
      loadToolModule('custom-demo-mod'),
    ]);
    assert.equal(m1, m2);
    assert.equal(loads, 1, 'concurrent loads of same module are deduplicated');

    invalidateModuleCache('custom-demo-mod');
    await loadToolModule('custom-demo-mod');
    assert.equal(loads, 2, 'invalidateModuleCache allows fresh reload');
  } finally {
    unregister();
    invalidateModuleCache('custom-demo-mod');
  }

  // Missing document / cssModules resolves cleanly in headless Node
  await ensureStyle('assistant.css', 'notes.css');
  await ensureToolStyles('calculator');
});

test('notes-store.js: writeNotes avoids redundant localStorage writes when serialized state is unchanged', async () => {
  const { NOTES_KEY, readNotes, writeNotes } = await import('../../js/lib/notes-store.js');
  localStorage.removeItem(NOTES_KEY);

  let setCalls = 0;
  const origSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k, v) => {
    setCalls++;
    return origSetItem(k, v);
  };

  try {
    const sample = [{ id: 'n1', title: 'Test Note', content: 'Body', updatedAt: 100 }];
    assert.equal(writeNotes(sample, { notify: false }), true);
    assert.equal(setCalls, 1);

    // Writing identical state again should skip setItem completely
    assert.equal(writeNotes([{ id: 'n1', title: 'Test Note', content: 'Body', updatedAt: 100 }], { notify: false }), true);
    assert.equal(setCalls, 1);
    assert.equal(readNotes().length, 1);
  } finally {
    localStorage.setItem = origSetItem;
    localStorage.removeItem(NOTES_KEY);
  }
});

test('tool-state.js: prune() skips scan below limit and deletes oldest excess entries when over MAX_TOOLS', async () => {
  const storeMap = new Map();
  for (let i = 0; i < 65; i++) {
    storeMap.set(`anon:tool-${i}`, { at: 1000 + i });
  }

  const fakeDb = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx = {
        oncomplete: null,
        onerror: null,
        objectStore: () => ({
          count() {
            const req = { onsuccess: null, onerror: null, result: storeMap.size };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          openCursor() {
            const entries = [...storeMap.entries()];
            let idx = 0;
            const req = { onsuccess: null, onerror: null, result: null };
            const step = () => {
              if (idx >= entries.length) {
                req.result = null;
                req.onsuccess?.();
                return;
              }
              const [k, v] = entries[idx++];
              req.result = {
                primaryKey: k,
                value: v,
                continue() { queueMicrotask(step); },
              };
              req.onsuccess?.();
            };
            queueMicrotask(step);
            return req;
          },
          delete(key) {
            storeMap.delete(key);
          },
        }),
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };

  const prevIdb = globalThis.indexedDB;
  globalThis.indexedDB = {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, result: fakeDb };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };

  try {
    const { prune } = await import('../../js/lib/tool-state.js');
    await prune();
    assert.equal(storeMap.size, 60);
    for (let i = 0; i < 5; i++) assert.equal(storeMap.has(`anon:tool-${i}`), false);
    for (let i = 5; i < 65; i++) assert.equal(storeMap.has(`anon:tool-${i}`), true);
  } finally {
    globalThis.indexedDB = prevIdb;
  }
});

test('search.js: exact, prefix, and typo queries stay accurate after buffer optimization', async () => {
  const { search } = await import('../../js/lib/search.js');
  const { PUBLIC_TOOLS, CATEGORY_LABELS } = await import('../../js/registry/index.js');

  const calc = search('calculator', PUBLIC_TOOLS, { labels: CATEGORY_LABELS }).results;
  assert.ok(calc.length > 0 && calc[0].tool.id === 'calculator');

  const prefix = search('comp', PUBLIC_TOOLS, { labels: CATEGORY_LABELS }).results;
  assert.ok(prefix.length > 0);

  const typo = search('calculatr', PUBLIC_TOOLS, { labels: CATEGORY_LABELS }).results;
  assert.ok(typo.some((r) => r.tool.id === 'calculator'));
});

test('XSS escaping & ZIP consolidation: regex-tester escapes HTML and file tools escape malicious filenames', async () => {
  const payload = '<img src=x onerror=alert(1)>';
  const rxHost = document.createElement('div');
  const rxTool = (await import('../../js/tools/regex-tester.js')).default;
  rxTool.render(rxHost);
  const testInput = rxHost.querySelector('#rx-test');
  const resultEl = rxHost.querySelector('#rx-result');
  testInput.value = payload;
  testInput.dispatchEvent(new Event('input'));
  assert.ok(!resultEl.querySelector('img'), 'regex-tester must not inject unescaped HTML element');
  assert.ok(resultEl.innerHTML.includes('&lt;img'), 'regex-tester should HTML-escape raw test string');
  rxTool.destroy?.();

  // Verify compressor and decompressor escape filenames and do not leave raw ZIP writers
  const compSrc = fs.readFileSync('js/tools/file-compressor.js', 'utf8');
  assert.match(compSrc, /createZip.*archive-engine/);
  assert.match(compSrc, /escapeHtml\(f\.name\)/);
  assert.match(compSrc, /destroy\s*\(\)/);
  assert.ok(!/function createZipArchive\b/.test(compSrc));

  const decompSrc = fs.readFileSync('js/tools/file-decompressor.js', 'utf8');
  assert.match(decompSrc, /extractZip.*archive-engine/);
  assert.match(decompSrc, /escapeHtml\(item\.name\)/);
  assert.match(decompSrc, /destroy\s*\(\)/);

  const dropSrc = fs.readFileSync('js/tools/file-drop.js', 'utf8');
  assert.ok(!/\bsendFileViaRTC\s*\(/.test(dropSrc));
  assert.match(dropSrc, /sendFileQueueViaRTC\s*\(/);
  assert.match(dropSrc, /escapeHtml\(fileName\)/);
});

test('server-handler.js: sendJson gzips payloads >= 2KB when accepted and skips small payloads', async () => {
  const { sendJson } = await import('../../server-handler.js');

  function captureResponse(acceptEncoding, payload) {
    let head = null;
    let body = null;
    const headers = {};
    const res = {
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      getHeader(k) { return headers[k.toLowerCase()]; },
      writeHead(status, hdrs) { head = { status, hdrs }; },
      end(buf) { body = buf; },
    };
    sendJson({ headers: acceptEncoding ? { 'accept-encoding': acceptEncoding } : {} }, res, 200, payload);
    return { head, body, headers };
  }

  const small = captureResponse('gzip', { ok: true });
  assert.equal(small.head.hdrs['Content-Encoding'], undefined);
  assert.deepEqual(JSON.parse(small.body.toString('utf8')), { ok: true });

  const largePayload = { items: Array.from({ length: 120 }, (_, i) => ({ id: i, text: `item-${i}-data` })) };
  const gzipped = captureResponse('gzip, deflate, br', largePayload);
  assert.equal(gzipped.head.hdrs['Content-Encoding'], 'gzip');
  assert.match(String(gzipped.headers.vary || ''), /Accept-Encoding/i);
  const inflated = JSON.parse(zlib.gunzipSync(gzipped.body).toString('utf8'));
  assert.deepEqual(inflated, largePayload);

  const plain = captureResponse('', largePayload);
  assert.equal(plain.head.hdrs['Content-Encoding'], undefined);
  assert.deepEqual(JSON.parse(plain.body.toString('utf8')), largePayload);
});
