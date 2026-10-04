/* The full cosmetics catalogue: the importer ranks labels common in Nigeria first and
   drops duplicates; the tool loads the extra shards into the catalogue once. */
import test from 'node:test';
import assert from 'node:assert/strict';

const imp = await import('../../scripts/import-cosmetics.mjs');
const db = await import('../../js/lib/cosmetics/db.js');

const H = ['code', 'product_name', 'brands', 'quantity', 'categories_en', 'ingredients_text', 'countries_en', 'last_modified_datetime', 'data_quality_errors_tags'];
const row = (code, name, brand, ing, countries = 'France') => [code, name, brand, '100 ml', 'Creams', ing, countries, '2025-01-01T00:00:00Z', ''];
const LABEL = 'Aqua, Glycerin, Cetyl Alcohol, Dimethicone, Parfum';
const tsv = (rows) => [H, ...rows].map(r => r.join('\t')).join('\n') + '\n';

test('importer: sold in Nigeria, then everyday Nigerian brands, then the rest', () => {
  const rows = [
    row('4000000000001', 'Unknown Cream', 'Someunknownbrand', LABEL),
    row('4000000000002', 'Nivea Cream', 'Nivea', LABEL, 'Nigeria, Ghana'),
    row('4000000000003', 'Dove Lotion', 'Dove', LABEL),
    row('4000000000004', 'Chanel Cream', 'Chanel', LABEL),
    row('4000000000005', 'Dove Lotion', 'Dove', LABEL),            // same label, another barcode
    row('4000000000006', 'Garbage', 'Dove', 'see www.example.com, a, b'),
  ];
  const all = imp.rankProducts(imp.readProducts(imp.parseTSV(tsv(rows)), { all: true }), { nigeria: true });
  assert.deepEqual(all.map(p => p.product_name), ['Nivea Cream', 'Dove Lotion', 'Chanel Cream', 'Unknown Cream']);
  assert.equal(imp.nigeriaRank(all[0]), 0);
  assert.equal(imp.nigeriaRank(all[1]), 1);
  // Without --all, labels from brands outside the catalogue are left out.
  const known = imp.selectProducts(tsv(rows), 10, { nigeria: true });
  assert.ok(known.every(p => p.brandId));
  assert.ok(!known.some(p => p.product_name === 'Unknown Cream'));
});

test('importer: streamed chunks parse like one string', () => {
  const text = tsv([row('4000000000002', 'Nivea Cream', 'Nivea', LABEL)]);
  const whole = [...imp.parseTSV(text)];
  const pieces = [...imp.parseTSV([text.slice(0, 37), text.slice(37, 90), text.slice(90)])];
  assert.deepEqual(pieces, whole);
});

test('tool: extra shards join the catalogue once, with unknown brands kept by name', async () => {
  const before = db.PRODUCTS.length;
  const files = {
    '/x/cosmetics/manifest.json': { imported: '2026-10-04', total: 3, shards: [{ file: 'obf-000.json' }, { file: '../evil.json' }] },
    '/x/cosmetics/obf-000.json': [
      { c: '4000000000101', p: 'Shea Body Lotion', i: 'Aqua, Butyrospermum Parkii Butter, Glycerin', n: 'Local Brand', w: 'Nigeria' },
      { c: '4000000000102', p: 'Gentle Wash', i: 'Aqua, Sodium Laureth Sulfate, Parfum', b: 'dove' },
      { c: 'not-a-code', p: 'x', i: 'y' },
    ],
  };
  const fetchImpl = async (url) => files[url] ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 };
  const seen = [];
  const added = await db.loadMoreLabels({ base: '/x/', fetchImpl, onProgress: (s) => seen.push(s) });
  assert.equal(added, 2);
  assert.equal(db.PRODUCTS.length, before + 2);
  const local = db.PRODUCT_BY_ID.get('obf-4000000000101');
  assert.equal(local.brand, 'Local Brand');
  assert.equal(local.brandId, null);
  assert.ok(db.soldInNigeria(local));
  assert.equal(db.PRODUCT_BY_ID.get('obf-4000000000102').brandId, 'dove');
  assert.ok(seen.at(-1).done);
  assert.equal(await db.loadMoreLabels({ base: '/x/', fetchImpl }), 2, 'loads once');
  assert.equal(db.PRODUCTS.length, before + 2);
});
