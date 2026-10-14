import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlace } from '../../server-maps.js';

const feature = (name, coordinates, city) => ({ geometry: { coordinates }, properties: { name, city, country: 'Nigeria', countrycode: 'NG', osm_value: 'bus_stop' } });

test('route endpoints prefer the requested stop over an earlier generic Bus Stop result', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => Response.json({ features: [
    feature('Bus Stop', [5.63, 6.34], 'Benin City'),
    feature('Ojota bus stop', [3.38, 6.58], 'Lagos'),
  ] });
  const { place, alternatives } = await resolvePlace('Ojota bus stop, Lagos route regression');
  assert.equal(place.name, 'Ojota bus stop');
  assert.equal(place.city, 'Lagos');
  assert.equal(alternatives.length, 0);
});

test('an unrelated generic stop cannot become the fallback for a missing named stop', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    const q = new URL(url).searchParams.get('q');
    if (q === 'Ketu bus stop, Unknown regression area') return Response.json({ features: [feature('Bus Stop', [5.63, 6.34], 'Benin City')] });
    return Response.json(String(url).includes('photon') ? { features: [] } : []);
  };
  const result = await resolvePlace('Ketu bus stop, Unknown regression area');
  assert.equal(result.place, null);
  assert.deepEqual(result.alternatives, []);
});
