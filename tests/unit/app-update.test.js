/* Update Toolbox: the live build is read from /version.json and compared with the running one. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { liveBuild, liveRelease, isNewer, newerBuildForModuleError, checkForUpdate, showUpdateCard } from '../../js/lib/app-update.js';
import { UPDATES, latestUpdate, normalizeRelease, formatUpdateDate } from '../../js/lib/updates.js';

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test('Release registry entries are well-formed and newest-first', () => {
  assert.ok(UPDATES.length >= 4);
  const latest = latestUpdate();
  assert.equal(latest, UPDATES[0]);
  const ids = new Set();
  for (const item of UPDATES) {
    assert.ok(item.id && !ids.has(item.id), `unique id for ${item.id}`);
    ids.add(item.id);
    assert.ok(item.version && item.title && item.summary);
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(item.highlights) && item.highlights.length >= 2);
  }
  assert.equal(formatUpdateDate('2026-12-05'), '5 Dec 2026');
  assert.equal(normalizeRelease(null), null);
  assert.equal(normalizeRelease({ title: '  ', highlights: [' '] }), null);
});

test('Reads the live build id, uncached', async () => {
  let asked;
  const id = await liveBuild(async (url, opts) => { asked = { url, opts }; return { ok: true, json: async () => ({ build: 'b2' }) }; });
  assert.equal(id, 'b2');
  assert.match(asked.url, /^\/version\.json\?t=\d+$/);
  assert.equal(asked.opts.cache, 'no-store');
});

test('liveRelease returns build and normalized what\'s new notes, or falls back for legacy manifests', async () => {
  const full = await liveRelease(reply({
    build: 'b3',
    release: { id: 'r3', version: '2026.12', date: '2026-12-05', title: 'Unified workspaces', summary: 'Faster.', highlights: ['Hubs', 'Notes'] },
  }));
  assert.equal(full.build, 'b3');
  assert.equal(full.release.version, '2026.12');
  assert.deepEqual(full.release.highlights, ['Hubs', 'Notes']);

  const legacy = await liveRelease(reply({ build: 'b2' }));
  assert.deepEqual(legacy, { build: 'b2', release: null });
});

test('A missing, broken or unreachable version.json is not an update', async () => {
  assert.equal(await liveBuild(reply({}, false)), '');
  assert.equal(await liveBuild(reply({ build: 42 })), '');
  assert.equal(await liveBuild(async () => { throw new Error('offline'); }), '');
});

test('Only a different build counts, and never in development', () => {
  assert.equal(isNewer('b2', 'b1'), true);
  assert.equal(isNewer('b1', 'b1'), false);
  assert.equal(isNewer('', 'b1'), false);
  assert.equal(isNewer('b2', ''), false);
});

test('checkForUpdate reports dev, unreachable, up-to-date, and available updates with release notes', async () => {
  assert.deepEqual(await checkForUpdate({ current: '', fetcher: reply({ build: 'b2' }) }), {
    available: false, dev: true, unreachable: false, build: '', release: null,
  });
  assert.deepEqual(await checkForUpdate({ current: 'b1', fetcher: async () => { throw new Error('offline'); } }), {
    available: false, dev: false, unreachable: true, build: '', release: null,
  });
  const currentRes = await checkForUpdate({ current: 'b2', fetcher: reply({ build: 'b2', release: latestUpdate() }) });
  assert.equal(currentRes.available, false);
  const availRes = await checkForUpdate({ current: 'b1', fetcher: reply({ build: 'b2', release: latestUpdate() }) });
  assert.equal(availRes.available, true);
  assert.equal(availRes.release.title, latestUpdate().title);
});

test('A stale lazy-module failure checks the live release; ordinary render errors do not', async () => {
  const error = new TypeError('Failed to fetch dynamically imported module: /assets/music-old.js');
  assert.equal(await newerBuildForModuleError(error, { current: 'old', fetcher: reply({ build: 'new' }) }), 'new');
  assert.equal(await newerBuildForModuleError(error, { current: 'new', fetcher: reply({ build: 'new' }) }), '');
  assert.equal(await newerBuildForModuleError(error, { current: 'old', fetcher: async () => { throw Error('Offline'); } }), '');
  const unexpected = () => { throw Error('Should not fetch'); };
  assert.equal(await newerBuildForModuleError(Error('Render bug'), { current: 'old', fetcher: unexpected }), '');
  assert.equal(await newerBuildForModuleError(error, { current: '', fetcher: unexpected }), '');
});

test('showUpdateCard renders What\'s New notes safely and falls back cleanly without release notes', () => {
  const { document } = setupDOMEnvironment();
  document.body.innerHTML = '';

  const rich = showUpdateCard('b-next', {
    version: '2026.12',
    title: 'New <Release>',
    summary: 'Short summary',
    highlights: ['Feature A <script>', 'Feature B', 'Feature C', 'Feature D'],
  });
  assert.ok(rich.classList.contains('has-notes'));
  assert.ok(rich.textContent.includes('What’s new'));
  assert.ok(rich.textContent.includes('2026.12'));
  assert.equal(rich.querySelectorAll('.tb-update-list li').length, 3);
  assert.equal(rich.querySelectorAll('script').length, 0);
  assert.ok(rich.querySelector('.tb-update-history'));

  const compact = showUpdateCard('b-legacy', null);
  assert.equal(compact.classList.contains('has-notes'), false);
  assert.ok(compact.textContent.includes('A new version is ready.'));
});
