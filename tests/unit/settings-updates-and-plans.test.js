import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { openSettings, closeSettings, searchSettingsRows } from '../../js/lib/settings-ui.js';
import { UPDATES, latestUpdate } from '../../js/lib/updates.js';

const { document } = setupDOMEnvironment();

test('Settings: Update History page lists current and past releases with check button', () => {
  openSettings('updates');
  const modal = document.getElementById('settings-modal');
  const panel = modal.querySelector('[data-settings-panel="updates"]');
  assert.equal(panel.hidden, false);
  assert.equal(modal.querySelector('#stg-title').textContent, 'Update History');
  assert.ok(panel.querySelector('#btn-check-updates'));

  const cards = panel.querySelectorAll('.stg-release-card');
  assert.equal(cards.length, UPDATES.length);
  assert.ok(cards[0].textContent.includes(latestUpdate().title));
  assert.ok(cards[0].querySelector('.stg-badge')?.textContent.includes('Current'));

  closeSettings();
});

test('Settings search indexes Update History', () => {
  const hits = searchSettingsRows('update history');
  assert.ok(hits.some((h) => h.key.startsWith('setting:updates:')));
});

test('Settings: General preferences no longer expose Quick start guide', () => {
  openSettings('general');
  const modal = document.getElementById('settings-modal');
  const general = modal.querySelector('[data-settings-panel="general"]');
  assert.equal(general.hidden, false);
  assert.equal(general.querySelector('#btn-open-guide'), null);
  assert.equal(general.querySelector('#pref-opt-guide'), null);
  assert.equal(general.textContent.toLowerCase().includes('quick start'), false);
  closeSettings();
});

test('Settings: Subscriptions page renders plans without one-time contribution form', () => {
  openSettings('support');
  const modal = document.getElementById('settings-modal');
  const support = modal.querySelector('[data-settings-panel="support"]');
  assert.equal(support.hidden, false);
  assert.ok(support.querySelector('#upgrade-plans-root'));
  assert.equal(support.querySelector('#contribute-section'), null);
  assert.equal(support.querySelector('#contrib-flutterwave-btn'), null);
  assert.equal(support.textContent.toLowerCase().includes('one-time contribution'), false);
  closeSettings();
});
