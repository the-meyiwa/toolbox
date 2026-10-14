/* Update Toolbox: the live build is read from /version.json and compared with the running one. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { liveBuild, isNewer, newerBuildForModuleError } from '../../js/lib/app-update.js';

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test('Reads the live build id, uncached', async () => {
  let asked;
  const id = await liveBuild(async (url, opts) => { asked = { url, opts }; return { ok: true, json: async () => ({ build: 'b2' }) }; });
  assert.equal(id, 'b2');
  assert.match(asked.url, /^\/version\.json\?t=\d+$/);
  assert.equal(asked.opts.cache, 'no-store');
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
test('A stale lazy-module failure checks the live release; ordinary render errors do not', async () => {
  const error = new TypeError('Failed to fetch dynamically imported module: /assets/music-old.js');
  assert.equal(await newerBuildForModuleError(error, { current: 'old', fetcher: reply({ build: 'new' }) }), 'new');
  assert.equal(await newerBuildForModuleError(error, { current: 'new', fetcher: reply({ build: 'new' }) }), '');
  assert.equal(await newerBuildForModuleError(error, { current: 'old', fetcher: async () => { throw Error('Offline'); } }), '');
  const unexpected = () => { throw Error('Should not fetch'); };
  assert.equal(await newerBuildForModuleError(Error('Render bug'), { current: 'old', fetcher: unexpected }), '');
  assert.equal(await newerBuildForModuleError(error, { current: '', fetcher: unexpected }), '');
});
