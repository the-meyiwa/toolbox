/* The Assistant's live-browser tools (client): batched actions go to the server in one request,
   the model sees compact text (never the screenshot), earlier cards give up their images, and a
   closed browser is restarted when the steps begin somewhere. */
import test from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
let closedOnce = false;
globalThis.fetch = async (url, init = {}) => {
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ url, method: init.method, body });
  const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
  if (url.endsWith('/session') && init.method === 'POST') return json(200, { success: true, id: `s${calls.filter(c => c.url.endsWith('/session')).length}` });
  if (url.endsWith('/act')) {
    if (body.actions[0].do === 'search' && !closedOnce) { closedOnce = true; return json(410, { error: 'This browser has closed.', gone: true }); }
    return json(200, { success: true, steps: body.actions.map(a => ({ ok: true, did: `${a.do} done` })), url: 'https://shop.example/', title: 'Shop', page: { text: 'Page: Shop\n[e1] button "Buy"', unchanged: false }, image: 'data:image/jpeg;base64,AAAA' });
  }
  if (url.endsWith('/extract')) return json(200, { success: true, kind: 'products', found: 1, rows: [{ title: 'Air', price: 1650000, currency: 'NGN', url: 'https://shop.example/air', source: 'page', priceText: '₦1,650,000' }], url: 'https://shop.example/' });
  if (url.endsWith('/screenshot')) return json(200, { success: true, image: 'data:image/jpeg;base64,BBBB', url: 'https://shop.example/' });
  return json(404, {});
};

const { executeBrowserTool, BROWSER_TOOL_DECLARATIONS } = await import('../../js/lib/assistant/browser-agent.js');
const { compactForModel } = await import('../../js/lib/ai-provider.js');

test('declarations: three small tools', () => {
  assert.deepEqual(BROWSER_TOOL_DECLARATIONS.map(d => d.name), ['browser_act', 'browser_extract', 'browser_screenshot']);
  assert.ok(JSON.stringify(BROWSER_TOOL_DECLARATIONS).length < 6000, 'the schemas stay small');
});

test('browser_act: one request for many steps; restarts a closed browser; the model never sees the image', async () => {
  const before = calls.length;
  const r = await executeBrowserTool('browser_act', { actions: [{ do: 'search', text: 'macbook air m4' }, { do: 'click', ref: 'e3' }] });
  assert.equal(r.status, 'success');
  assert.deepEqual(r.did, ['search done', 'click done']);
  assert.equal(calls.slice(before).filter(c => c.url.endsWith('/act')).length, 2, 'the closed browser was restarted once');
  const forModel = JSON.stringify(compactForModel(r));
  assert.ok(!forModel.includes('base64'), 'no screenshot for the model');
  assert.ok(!forModel.includes('sessionId'));
  assert.match(forModel, /\[e1\] button/);

  const r2 = await executeBrowserTool('browser_act', { actions: [{ do: 'scroll' }] });
  assert.equal(r.image, null, 'the earlier card lets its screenshot go');
  assert.equal(r.superseded, true);
  assert.ok(r2.image);
});

test('browser_extract and browser_screenshot', async () => {
  const e = await executeBrowserTool('browser_extract', { kind: 'products', query: 'air', sort: 'price_asc' });
  assert.deepEqual(e.rows, [{ title: 'Air', price: 1650000, currency: 'NGN', url: 'https://shop.example/air' }]);
  const s = await executeBrowserTool('browser_screenshot', {});
  assert.match(s.modelImage, /^data:image\/jpeg/);
  assert.ok(!JSON.stringify(compactForModel(s)).includes('BBBB'), 'the picture goes as an image, not as text');
});
