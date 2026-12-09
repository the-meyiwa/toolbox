/* Legacy RFC 4180 CSV parser & type coercion shared by Data Converter and Assistant. */

/** Split CSV text into rows of raw string cells. */
export function parseCSV(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') { quoted = true; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }

  row.push(cell);
  rows.push(row);

  return rows.filter((r, i) => i < rows.length - 1 || r.length > 1 || r[0] !== '');
}

/** Comma is the default, but semicolon and tab files are just as common. */
export function detectDelimiter(text) {
  const firstLine = text.split('\n', 1)[0];
  const counts = [',', ';', '\t'].map(d => [d, firstLine.split(d).length - 1]);
  const [best, n] = counts.sort((a, b) => b[1] - a[1])[0];
  return n > 0 ? best : ',';
}

/** Turn a cell into a number or boolean where that is unambiguous. */
export function coerce(value) {
  const v = value.trim();
  if (v === '') return '';

  const lower = v.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (lower === 'null') return null;

  if (!/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)) return v;

  const n = Number(v);
  if (Number.isInteger(n) && !Number.isSafeInteger(n)) return v;
  return n;
}
