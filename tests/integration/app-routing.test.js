/* ============================================================
   App Routing, Views & UI Navigation Integration Tests
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { resolveId, resolveRoute } from '../../js/registry/index.js';
import { renderSaved } from '../../js/views/saved.js';

const { document } = setupDOMEnvironment();
const artifacts = await import('../../js/lib/artifacts.js');

test('Routing: resolveId handles canonical IDs, aliases, and bad hashes', () => {
  // Direct tool
  assert.deepEqual(resolveId('json-tools'), { id: 'json-tools', redirected: false });
  assert.deepEqual(resolveId('legal-workbench'), { id: 'legal-workbench', redirected: false });
  assert.deepEqual(resolveId('case-digest'), { id: 'legal-workbench', redirected: true });

  // Renamed alias
  assert.deepEqual(resolveId('loan-calculator'), { id: 'amortization-schedule', redirected: true });
  assert.deepEqual(resolveId('clean-text'), { id: 'text-cleaner', redirected: true });

  // Unknown
  assert.deepEqual(resolveId('some-random-unknown-tool'), { id: null, redirected: false });
});

test('Routing: tool links with options after "?" still open the tool', () => {
  assert.deepEqual(resolveRoute('file-drop?room=AB12CD'), { id: 'file-drop', redirected: false, query: '?room=AB12CD' });
  assert.deepEqual(resolveRoute('loan-calculator?amount=5'), { id: 'amortization-schedule', redirected: true, query: '?amount=5' });
  assert.deepEqual(resolveRoute('json-formatter'), { id: 'json-tools', redirected: true, query: '?mode=format&mergedFrom=json-formatter' });
  assert.equal(resolveRoute('?room=AB12CD').id, null);
});

test('Saved View: renders empty state when no artifacts exist', () => {
  for (const item of artifacts.list()) artifacts.remove(item.id);

  const host = document.createElement('div');
  const unmount = renderSaved(host);

  assert.ok(host.querySelector('.sv-empty'));
  assert.ok(host.textContent.includes('Nothing saved yet'));

  unmount();
});

test('Saved View: renders full list and detail view when artifacts exist', () => {
  for (const item of artifacts.list()) artifacts.remove(item.id);

  const savedArt = artifacts.save({
    name: 'meeting_notes.md',
    kind: 'markdown',
    text: '# Meeting Notes\n- Item 1\n- Item 2',
    from: 'scribe',
  });

  const host = document.createElement('div');
  const unmount = renderSaved(host, savedArt.id);

  assert.ok(host.querySelector('.sv'));
  assert.ok(host.textContent.includes('meeting_notes.md'));
  assert.ok(host.querySelector('.sv-rename'));
  assert.ok(host.querySelector('.sv-preview'));

  // Test Open In button exists (since markdown has accepting tools)
  const openInBtns = host.querySelectorAll('.sv-open-btn');
  assert.ok(openInBtns.length > 0);

  // The main button opens the viewer; the tools are under "Open with".
  assert.equal(openInBtns[0].dataset.open, 'viewer');
  const firstOpenIn = [...openInBtns].find(b => b.dataset.open !== 'viewer');
  assert.ok(firstOpenIn);
  firstOpenIn.click();

  const taken = artifacts.takeHandoff();
  assert.ok(taken);
  assert.equal(taken.name, 'meeting_notes.md');

  unmount();
  artifacts.remove(savedArt.id);
});
