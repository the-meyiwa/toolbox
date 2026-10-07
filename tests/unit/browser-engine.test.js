/* The Assistant's live browser (server-browser.js) against local pages: actions by ref and by
   name, compact observations, extraction without a model, and the private-network guard.
   Needs a Chromium on this machine; skipped where there is none. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const B = await import('../../server-browser.js');
const chrome = B.findChrome();

test('failed browser startup rejects promptly and can be retried', { timeout: 10000 }, async () => {
  const previous = process.env.CHROME_PATH;
  process.env.CHROME_PATH = process.execPath; // Node rejects Chromium's switches and exits immediately.
  try { await assert.rejects(B.createSession({ id: 'startup-failure' }), /stopped while starting/); }
  finally { if (previous) process.env.CHROME_PATH = previous; else delete process.env.CHROME_PATH; await B.shutdownBrowser(); }
});

const SHOP = `<!doctype html><html><head><title>Gadget Shop</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[
 {"@type":"ListItem","item":{"@type":"Product","name":"MacBook Air M4 13-inch 16GB/256GB","url":"/p/air13","offers":{"@type":"Offer","price":"1650000","priceCurrency":"NGN","availability":"https://schema.org/InStock"}}}]}</script>
</head><body>
<nav><a href="/">Home</a></nav>
<form action="/search"><label for="q">Search products</label><input id="q" name="q" type="search"><button>Search</button></form>
<h1>Laptops</h1>
<div class="card"><h3>MacBook Air M4 15-inch 16GB/512GB</h3><span class="price">₦2,150,000</span><a href="/p/air15">View</a></div>
<div class="card"><h3>MacBook Air M4 13-inch 24GB/512GB</h3><span class="price">₦1,980,000</span><a href="/p/air13-24">View</a></div>
<div class="card"><h3>Dell XPS 13</h3><span class="price">₦1,400,000</span><a href="/p/xps">View</a></div>
<a href="/deals" target="_blank">Today's deals</a>
<table><tr><th>Model</th><th>Price</th></tr><tr><td>Air 13</td><td>₦1,650,000</td></tr></table>
</body></html>`;

test('live browser: act, observe, extract and guard', { skip: !chrome && 'no Chromium on this machine', timeout: 90_000 }, async (t) => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (u.pathname === '/search') res.end(`<!doctype html><title>Results for ${u.searchParams.get('q')}</title><h1>Results: ${u.searchParams.get('q')}</h1><a href="/">Back to shop</a>`);
    else if (u.pathname === '/deals') res.end('<!doctype html><title>Deals</title><h1>Deals</h1>');
    else res.end(SHOP);
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const owner = { id: 'test-owner', email: 'meyigbenee@icloud.com' };
  t.after(async () => { await B.shutdownBrowser(); server.close(); delete process.env.BROWSER_ALLOW_PRIVATE; });

  // The guard: private addresses are refused unless a local test turns that off.
  delete process.env.BROWSER_ALLOW_PRIVATE;
  const guarded = await B.createSession(owner);
  const refused = await B.act(guarded, [{ do: 'open', url: base }], { shot: false });
  assert.match(refused.error || '', /not allowed/);
  await B.closeSession(guarded.id);

  process.env.BROWSER_ALLOW_PRIVATE = '1';
  const s = await B.createSession(owner);
  const opened = await B.act(s, [{ do: 'open', url: base }]);
  assert.equal(opened.error, null, opened.error);
  assert.match(opened.page.text, /Page: Gadget Shop/);
  assert.match(opened.page.text, /\[e\d+\] input\[search\] "Search products"/);
  assert.match(opened.page.text, /₦2,150,000/);
  assert.ok(opened.page.text.length < 3500, `observation is compact (${opened.page.text.length} chars)`);
  assert.match(opened.image, /^data:image\/jpeg;base64,/);

  // Typing into a field by its label, then submitting: one call, several steps.
  const searched = await B.act(s, [{ do: 'type', target: 'Search products', text: 'macbook air', submit: true }], { shot: false });
  assert.equal(searched.error, null, searched.error);
  assert.match(searched.url, /\/search\?q=macbook\+air/);
  assert.match(searched.page.text, /Results: macbook air/);

  // Clicking by visible name, and back.
  const back = await B.act(s, [{ do: 'click', text: 'Back to shop' }], { shot: false });
  assert.match(back.page.text, /Gadget Shop/);

  // A link that opens a new window stays in this tab.
  const deals = await B.act(s, [{ do: 'click', text: "Today's deals" }], { shot: false });
  assert.match(deals.url, /\/deals$/);
  await B.act(s, [{ do: 'back' }], { observe: false, shot: false });

  // Clicking by ref from the observation.
  const obs = await B.observe(s, { find: 'xps' });
  const ref = obs.text.match(/\[(e\d+)\] link "View" \(Dell XPS 13\)/);
  assert.ok(obs.text.includes('Dell XPS 13'), 'find puts matching text first');
  assert.ok(ref);

  // Extraction without a model: structured data and visible cards, cheapest first.
  const products = await B.extract(s, { kind: 'products', query: 'macbook air m4', sort: 'price_asc' });
  assert.deepEqual(products.rows.map(r => r.price), [1650000, 1980000, 2150000]);
  assert.equal(products.rows[0].currency, 'NGN');
  assert.match(products.rows[0].url, /\/p\/air13$/);
  assert.ok(!products.rows.some(r => /Dell/.test(r.title)), 'the query filters products');
  const tables = await B.extract(s, { kind: 'tables' });
  assert.deepEqual(tables.tables[0][1], ['Air 13', '₦1,650,000']);
  const links = await B.extract(s, { kind: 'links', query: 'deals' });
  assert.match(links.rows[0].url, /\/deals$/);

  // A failing step stops the batch and says why.
  const bad = await B.act(s, [{ do: 'click', text: 'No such button anywhere' }, { do: 'scroll' }], { shot: false });
  assert.match(bad.error, /Nothing on the page matches/);
  assert.equal(bad.steps.length, 1);

  // Unchanged pages are flagged, so the client can skip resending them.
  const again = await B.observe(s);
  const same = await B.observe(s);
  assert.equal(same.unchanged, true);
  assert.ok(again.text);
  assert.throws(() => B.normaliseUrl('macbook prices'), /not a web address/);
});
