/** Import a public Open Beauty Facts TSV export, retaining only public label fields.
 * Download: https://static.openbeautyfacts.org/data/en.openbeautyfacts.org.products.csv.gz
 * Usage: node scripts/import-cosmetics.mjs <download.csv.gz> [limit=4000] [--nigeria] [--all]
 *   --nigeria  ranks labels common in Nigeria first: sold there (countries list), then brands
 *              that are everyday names in Nigerian shops (made there or not), then the rest.
 *   --all      takes every usable label, from every brand. The first `limit` labels from
 *              catalogue brands are bundled with the tool; the rest go to public/cosmetics/
 *              as shards the tool loads after it opens (most Nigerian-relevant first).
 * The GitHub workflow "Import cosmetics" runs this where the download is reachable.
 * This never contacts a service, copies contributor identities, or invents ingredients.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { BRAND_ROWS } from '../js/lib/cosmetics/brands.js';
import { NIGERIA_BRAND_ROWS } from '../js/lib/cosmetics/products-nigeria.js';
import { INCI } from '../js/lib/cosmetics/inci.js';
import { splitIngredients } from '../js/lib/cosmetics/db.js';

/** Rows of a tab-separated text, from one string or from any iterable of string chunks. */
export function* parseTSV(input) {
  const state = { row: [], value: '', quoted: false };
  for (const chunk of typeof input === 'string' ? [input] : input) yield* feedTSV(state, chunk);
  if (state.value || state.row.length) { state.row.push(state.value); yield state.row; }
}

function* feedTSV(st, text) {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && (st.quoted || !st.value)) {
      if (st.quoted && text[i + 1] === '"') { st.value += '"'; i++; }
      else st.quoted = !st.quoted;
    } else if (!st.quoted && (ch === '\t' || ch === '\n')) {
      st.row.push(st.value.replace(/\r$/, '')); st.value = '';
      if (ch === '\n') { yield st.row; st.row = []; }
    } else st.value += ch;
  }
}

/** Streams a gzip file as text chunks, so exports larger than a string can hold still import. */
export async function* gunzipChunks(file) {
  const stream = fs.createReadStream(file).pipe(zlib.createGunzip());
  stream.setEncoding('utf8');
  for await (const chunk of stream) yield chunk;
}

const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const brandIds = new Map(`${BRAND_ROWS}\n${NIGERIA_BRAND_ROWS}`.split('\n').filter(l => l && !l.startsWith('#')).map(l => {
  const [id, name] = l.split(' | '); return [norm(name), id.trim()];
}));
const names = new Set(Object.keys(INCI).map(norm));
const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Everyday names on Nigerian shelves, wherever they are made (matched against the label's brand).
export const COMMON_IN_NIGERIA = new Set([
  'Nivea', 'Nivea Men', 'Vaseline', 'Dove', 'Dove Men+Care', 'Colgate', 'Close Up', 'Closeup', 'Close-Up', 'Pepsodent', 'Oral-B', 'Sensodyne',
  'Aquafresh', 'Macleans', 'Signal', 'Garnier', "L'Oréal", "L'Oréal Paris", 'Loreal', "Johnson's", "Johnson's Baby", 'Johnson & Johnson',
  "Palmer's", 'Cantu', 'SheaMoisture', 'Shea Moisture', 'Dark and Lovely', 'Dark & Lovely', 'Pears', 'Lux', 'Rexona', 'Sure', 'Degree',
  'Axe', 'Lynx', 'Simple', 'Neutrogena', 'CeraVe', 'The Ordinary', 'Clean & Clear', 'Nice & Lovely', 'Gillette', 'Old Spice',
  'Head & Shoulders', 'Pantene', 'Sunsilk', 'TRESemmé', 'Tresemme', 'ORS', 'Organic Root Stimulator', 'Blue Magic', 'Eva', 'Maybelline',
  'Fenty Beauty', 'MAC', 'Mary Kay', 'Avon', 'Oriflame', 'Himalaya', 'Dettol', 'Lifebuoy', 'Protex', 'Imperial Leather', 'Carex',
  'Cussons', 'Cussons Baby', 'Joy', 'Premier', 'Jergens', 'St. Ives', 'St Ives', 'Veet', 'Nair', 'Clere', "Pond's", 'Ponds',
  'Fair & Lovely', 'Glow & Lovely', 'Olay', 'Vatika', 'Dabur', 'Parachute', 'Bio-Oil', 'Cetaphil', 'Eucerin', 'La Roche-Posay',
  'Schwarzkopf', 'Wella', 'Revlon', 'Black Opal', 'Sleek', 'Sleek MakeUP', 'Zaron', 'Fashion Fair', 'Ambi', 'Palmolive', 'Fogg',
  'Enchanteur', 'Aveeno', 'Mielle', "Carol's Daughter", 'Creme of Nature', "Africa's Best", "Dr. Miracle's", "Luster's", 'Motions',
  'Just for Me', 'Profectiv', 'Bigen', 'Darling', 'Kiss', 'L.A. Girl', 'Ruby Rose', 'Bioaqua', 'Dr. Rashel', 'Armaf', 'Al-Rehab',
  'Swiss Arabian', 'Lacoste', 'Hugo Boss', 'Calvin Klein', 'Versace', 'Davidoff', 'Elizabeth Arden', 'Adidas', 'Playboy', 'Nivea Sun',
  'Huggies', 'Pampers', 'Molfix', 'Always', 'Kotex', 'Carefree', 'Listerine', 'Durex', 'Fa', 'Lady Speed Stick', 'Mennen', 'Speed Stick',
  'Brut', 'Arrid', 'Ballet', 'Venus', 'Skala', 'Inecto', 'Hollywood Beauty', 'Ampro', 'Eco Style', 'Ecostyler', 'Murray\'s', 'Sta-Sof-Fro',
  'Pink Oil', 'Aunt Jackie\'s', 'As I Am', 'Camille Rose', 'Kinky-Curly', 'Taliah Waajid', 'Dax', 'Black Seed', 'Carmex', 'Labello',
  'Blistex', 'EOS', 'Bic', 'Wilkinson Sword', 'Schick', 'Sebamed', 'Mustela', 'Bepanthen', 'Sudocrem', 'E45', 'Elizabeth Anne\'s',
].map(norm));
const NIGERIA_BRANDS = new Set(NIGERIA_BRAND_ROWS.split('\n').map(l => l.split(' | ')).filter(r => r.length > 2).map(r => r[0].trim()));

/** 0 sold in Nigeria · 1 an everyday Nigerian brand · 2 a catalogue brand · 3 anything else. */
export function nigeriaRank(p) {
  if (/nigeria/i.test(p.countries)) return 0;
  if ((p.brandId && NIGERIA_BRANDS.has(p.brandId)) || p.brandNames.some(b => COMMON_IN_NIGERIA.has(norm(b)))) return 1;
  return p.brandId ? 2 : 3;
}

/** A reader for one export: given its header row, turns each later row into a record or null. */
export function recordReader(header, { all = false, stats = null } = {}) {
  const pos = Object.fromEntries(header.map((key, i) => [key, i]));
  // --all keeps labels with rarer ingredients too: the tool marks what the dictionary does not know.
  const threshold = all ? 0.5 : 0.8;
  const no = (why) => { if (stats) stats[why] = (stats[why] || 0) + 1; return null; };
  return (row) => {
    if (stats) stats.rows = (stats.rows || 0) + 1;
    const get = key => row[pos[key]] || '';
    const code = get('code'), name = clean(get('product_name'), 220);
    const brandNames = get('brands').split(',').map(s => clean(s, 80)).filter(Boolean);
    const brandId = brandNames.map(s => brandIds.get(norm(s))).find(Boolean) || null;
    const ingredients = clean(get('ingredients_text'), 6000);
    if (!/^\d{8,14}$/.test(code)) return no('badCode');
    if (!ingredients) return no('noIngredients');
    if (!brandId && !all) return no('noBrand');
    if (name.length < 3) return no('noName');
    if (get('data_quality_errors_tags')) return no('qualityErrors');
    // Reject likely OCR prose, advertisements, URLs and truncated/incoherent labels.
    if (/[<>]|https?:\/\/|\bwww\.|@/.test(name + brandNames.join(' ') + ingredients) || ingredients.length >= 6000) return no('prose');
    const list = ingredients.replace(/^ingredients\s*:?\s*/i, '').split(/[,;•·]\s*(?![^()]*\))/).map(s => s.trim()).filter(Boolean);
    if (list.length < 3 || list.length > 90 || list.some(n => n.length > 160)) return no('listShape');
    // The tool reads the label with its own splitter: it must find the same ingredients.
    if (splitIngredients(ingredients).length < 3) return no('listShape');
    const known = list.filter(n => names.has(norm(n)) || n.split(/[()/]/).some(part => names.has(norm(part)))).length;
    const share = known / list.length;
    if (stats) { const k = `match${Math.floor(share * 10) * 10}`; stats[k] = (stats[k] || 0) + 1; }
    if (share < threshold) return no('lowMatch');
    return {
      code, brandId, brandNames, product_name: name, quantity: clean(get('quantity'), 100),
      categories: clean(get('categories_en') || get('categories'), 700),
      ingredients_text: ingredients, countries: clean(get('countries_en'), 240),
      modified: /^\d{4}-\d{2}-\d{2}T/.test(get('last_modified_datetime')) ? get('last_modified_datetime').slice(0, 10) : null,
    };
  };
}

/** Usable records from rows of the export (the first row is the header). */
export function* readProducts(rows, opts) {
  const read = recordReader(rows.next().value, opts);
  for (const row of rows) { const p = read(row); if (p) yield p; }
}

/** Orders records: (with --nigeria) by Nigerian relevance, then round-robin across brands, newest first. */
export function rankProducts(records, { nigeria = false } = {}) {
  const seen = new Set(), dupes = new Set(), tiers = new Map();
  for (const p of records) {
    if (seen.has(p.code)) continue;
    seen.add(p.code);
    // The same label under several barcodes (sizes, reprints) is kept once.
    const key = `${norm(p.brandNames[0] || p.brandId || '')}|${norm(p.product_name)}|${norm(p.ingredients_text).slice(0, 400)}`;
    if (dupes.has(key)) continue;
    dupes.add(key);
    const tier = nigeria ? nigeriaRank(p) : (p.brandId ? 2 : 3);
    const brand = p.brandId || `~${norm(p.brandNames[0] || '')}`;
    if (!tiers.has(tier)) tiers.set(tier, new Map());
    const buckets = tiers.get(tier);
    if (!buckets.has(brand)) buckets.set(brand, []);
    buckets.get(brand).push(p);
  }
  const out = [];
  for (const tier of [...tiers.keys()].sort()) {
    // Round-robin across brands prevents a large single-brand catalogue dominating.
    const lists = [...tiers.get(tier)].sort(([a], [b]) => a.localeCompare(b))
      .map(([, rows]) => rows.sort((a, b) => (b.modified || '').localeCompare(a.modified || '') || a.code.localeCompare(b.code)));
    for (let i = 0; lists.some(rows => i < rows.length); i++) for (const rows of lists) if (rows[i]) out.push(rows[i]);
  }
  return out;
}

const bundled = p => ({
  code: p.code, brandId: p.brandId, product_name: p.product_name, quantity: p.quantity, categories: p.categories,
  ingredients_text: p.ingredients_text, countries: p.countries, modified: p.modified,
});
const sortByBrand = (a, b) => a.brandId.localeCompare(b.brandId) || a.product_name.localeCompare(b.product_name);

/** The old single-file selection (kept for callers and tests): catalogue brands only. */
export function selectProducts(text, limit, { nigeria = false } = {}) {
  const ranked = rankProducts(readProducts(parseTSV(text)), { nigeria });
  return ranked.slice(0, limit).map(bundled).sort(sortByBrand);
}

/** Compact shard record; the tool expands it (db.js expandShardRecord). */
const shardRecord = p => {
  const r = { c: p.code, p: p.product_name, i: p.ingredients_text };
  if (p.brandId) r.b = p.brandId; else if (p.brandNames[0]) r.n = p.brandNames[0];
  if (p.quantity) r.q = p.quantity;
  if (p.categories) r.k = p.categories.slice(0, 200);
  if (p.countries) r.w = p.countries;
  if (p.modified) r.m = p.modified;
  return r;
};

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = process.argv[2];
  if (!input) throw new Error('Supply a downloaded Open Beauty Facts .csv.gz file.');
  const flags = new Set(process.argv.slice(3).filter(a => a.startsWith('--')));
  const limit = Math.max(1, Math.min(20000, Number(process.argv.slice(3).find(a => /^\d+$/.test(a))) || 4000));
  const all = flags.has('--all'), nigeria = flags.has('--nigeria');

  const hash = crypto.createHash('sha256');
  const hashed = new Promise((resolve, reject) => fs.createReadStream(input).on('data', d => hash.update(d)).on('end', resolve).on('error', reject));
  const records = [];
  const st = { row: [], value: '', quoted: false };
  let read = null;
  const stats = {};
  const take = (row) => { if (!read) read = recordReader(row, { all, stats }); else { const p = read(row); if (p) records.push(p); } };
  for await (const chunk of gunzipChunks(input)) for (const row of feedTSV(st, chunk)) take(row);
  if (st.value || st.row.length) { st.row.push(st.value); take(st.row); }
  await hashed;
  const sha256 = hash.digest('hex');

  const ranked = rankProducts(records, { nigeria });
  const core = ranked.filter(p => p.brandId).slice(0, limit);
  const coreCodes = new Set(core.map(p => p.code));
  const rest = all ? ranked.filter(p => !coreCodes.has(p.code)) : [];
  const meta = {
    source: 'Open Beauty Facts', url: 'https://world.openbeautyfacts.org',
    download: 'https://static.openbeautyfacts.org/data/en.openbeautyfacts.org.products.csv.gz',
    license: 'ODbL-1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    contentsLicense: 'https://opendatacommons.org/licenses/dbcl/1-0/',
    imported: new Date().toISOString().slice(0, 10), sha256,
    selection: `Barcode, product name${all ? '' : ', brand'} and label required; at least ${all ? 50 : 80}% of label entries match the ingredient dictionary; source quality errors and duplicate labels excluded${nigeria ? '; labels sold in Nigeria and everyday Nigerian brands first' : ''}. Community labels, not manufacturer verification.`,
  };
  const data = { ...meta, products: core.map(bundled).sort(sortByBrand) };
  fs.writeFileSync(new URL('../js/lib/cosmetics/products-openbeautyfacts.json', import.meta.url), JSON.stringify(data) + '\n');

  const dir = new URL('../public/cosmetics/', import.meta.url);
  fs.rmSync(dir, { recursive: true, force: true });
  if (rest.length) {
    fs.mkdirSync(dir, { recursive: true });
    const SIZE = 2500, shards = [];
    for (let i = 0; i < rest.length; i += SIZE) {
      const file = `obf-${String(shards.length).padStart(3, '0')}.json`;
      const part = rest.slice(i, i + SIZE);
      fs.writeFileSync(new URL(file, dir), JSON.stringify(part.map(shardRecord)) + '\n');
      shards.push({ file, count: part.length, nigeria: part.filter(p => nigeriaRank(p) <= 1).length });
    }
    fs.writeFileSync(new URL('manifest.json', dir), JSON.stringify({ ...meta, total: rest.length, shards }, null, 1) + '\n');
  }
  console.log(JSON.stringify({
    usable: records.length, bundled: core.length, shards: rest.length,
    nigeria: ranked.filter(p => nigeriaRank(p) === 0).length, nigeriaCommon: ranked.filter(p => nigeriaRank(p) === 1).length,
    brands: new Set(ranked.map(p => p.brandId || norm(p.brandNames[0] || ''))).size, stats,
  }));
}
