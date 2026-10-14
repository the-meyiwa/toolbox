import test from 'node:test';
import assert from 'node:assert/strict';
import { executeMapsTool, MAPS_TOOL_DECLARATIONS } from '../../js/lib/assistant/maps-tools.js';

async function routeWith(t, geolocation, args, taskState = {}) {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalFetch = globalThis.fetch;
  const requests = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation } });
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/maps/directions');
    const body = JSON.parse(options.body);
    requests.push(body);
    return Response.json({ status: 'success', from: typeof body.from === 'object' ? body.from : { name: body.from, lat: 6.58, lng: 3.38 }, to: { name: body.to, lat: 6.60, lng: 3.39 }, route: { distance: 3800, duration: 540, geometry: { type: 'LineString', coordinates: [[3.38, 6.58], [3.39, 6.60]] }, steps: [] } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else delete globalThis.navigator;
  });
  return { result: await executeMapsTool('get_directions', args, { taskState }), requests, taskState };
}

test('directions require only the destination and reuse a known precise location', async t => {
  assert.deepEqual(MAPS_TOOL_DECLARATIONS.find(d => d.name === 'get_directions').parameters.required, ['to']);
  const { result, requests } = await routeWith(t, { getCurrentPosition() { assert.fail('already have a location'); } }, { to: 'Ketu bus stop' }, { userLocation: { lat: 6.58, lng: 3.38, accuracy: 10 } });
  assert.equal(result.status, 'success');
  assert.deepEqual(requests[0].from, { lat: 6.58, lng: 3.38, name: 'Your location' });
  assert.equal(requests[0].mode, 'driving');
});

test('directions ask for an origin only after device location is unavailable', async t => {
  let attempted = 0;
  const { result, requests } = await routeWith(t, { getCurrentPosition(_success, failure) { attempted++; failure({ code: 1 }); } }, { to: 'Ketu bus stop' });
  assert.equal(attempted, 1);
  assert.equal(result.status, 'needs_location');
  assert.match(result.message, /Current location is unavailable/);
  assert.equal(requests.length, 0, 'no fabricated starting point sent to routing');
});

test('an explicit origin and travel mode work even when location is refused', async t => {
  const { result, requests } = await routeWith(t, { getCurrentPosition() { assert.fail('explicit origin must not request GPS'); } }, { from: 'Ojota', to: 'Ketu bus stop', mode: 'transit' });
  assert.equal(result.status, 'success');
  assert.equal(requests[0].from, 'Ojota');
  assert.equal(requests[0].mode, 'transit');
});

test('omitting the origin obtains device location and routes without an app confirmation', async t => {
  let attempted = 0;
  const { result, requests, taskState } = await routeWith(t, { getCurrentPosition(success, _failure, options) {
    attempted++;
    assert.equal(options.enableHighAccuracy, true);
    success({ coords: { latitude: 6.58, longitude: 3.38, accuracy: 10 } });
  } }, { to: 'Ketu bus stop', mode: 'walking' });
  assert.equal(result.status, 'success');
  assert.equal(attempted, 1);
  assert.equal(requests[0].from.name, 'Your location');
  assert.equal(requests[0].mode, 'walking');
  assert.equal(taskState.userLocation.lat, 6.58);
});
