import test from 'node:test';
import assert from 'node:assert/strict';
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
globalThis.window = { dispatchEvent() {}, addEventListener() {} };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
const { recordUsage, rankForUser, suggestedQueries, queryAffinity } = await import('../../js/lib/personalization.js');

const mk = (id, score) => ({ tool: { id, name: id }, score });

test('a chosen result is promoted for the same query', () => {
  recordUsage('search_selected', { query: 'convert pics', resultTop: 'image-converter' });
  recordUsage('search_selected', { query: 'convert pics', resultTop: 'image-converter' });
  const ranked = rankForUser([mk('pdf-tool', 60), mk('image-converter', 55)], 'convert pics');
  assert.equal(ranked[0].tool.id, 'image-converter');
});

test('learned queries match as prefixes', () => {
  assert.ok(queryAffinity('convert', 'image-converter') > 0);
  assert.equal(queryAffinity('zzz', 'image-converter'), 0);
});

test('suggests earlier searches by prefix', () => {
  recordUsage('search_performed', { query: 'convert pics' });
  assert.deepEqual(suggestedQueries('conv'), ['convert pics']);
});
