/* ============================================================
   Document previews for the File Explorer.

   Each preview is a whole HTML page meant for a sandboxed iframe
   (no scripts, no same-origin) with a content policy that blocks all
   network access, so a hostile document can neither run code nor
   phone home. Only the parser a file needs is loaded.
   ============================================================ */

import { extOf, docFamily } from './formats.js';
export { RICH_PREVIEW, hasRichPreview } from './formats.js';
import { modelToHtml, textToModel } from './model.js';
import { slideHtml, DECK_CSS } from './deck-render.js';
import { escHtml } from './xml.js';

const CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:";

// The host (Files) fills the --pv-* variables from the app's own theme once the frame loads
// (js/lib/file-preview-blend.js), so a document reads like the rest of Toolbox rather than a
// page from another program. The defaults below are the light theme, for anywhere else.
function page(body, css = '') {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:light dark;--pv-text:#161616;--pv-text-2:#555;--pv-text-3:#888;--pv-line:#e2e2df;--pv-surface:#f4f4f2;--pv-font:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;--pv-mono:ui-monospace,Menlo,Consolas,monospace}
html,body{margin:0;background:transparent}
body{font:15px/1.65 var(--pv-font);color:var(--pv-text);padding:4px 2px 24px;-webkit-font-smoothing:antialiased}
.pv-page{max-width:760px;margin:0 0 28px;padding:0;box-sizing:border-box;overflow-wrap:break-word}
.pv-page + .pv-page{padding-top:28px;border-top:1px solid var(--pv-line)}
.pv-page h1,.pv-page h2,.pv-page h3,.pv-page h4{font-family:var(--pv-font);font-weight:650;letter-spacing:-.01em;line-height:1.25;margin:1.3em 0 .45em}
.pv-page h1{font-size:1.6em}.pv-page h2{font-size:1.3em}.pv-page h3{font-size:1.1em}
.pv-page h1:first-child,.pv-page h2:first-child,.pv-page h3:first-child{margin-top:0}
.pv-page p{margin:0 0 .8em}
.pv-page a{color:inherit}
.pv-page img{max-width:100%;height:auto;border-radius:10px}
.pv-page table{border-collapse:collapse;margin:0 0 1.1em;width:100%;font-size:.93em}
.pv-page td,.pv-page th{border-bottom:1px solid var(--pv-line);padding:7px 10px;vertical-align:top;text-align:left}
.pv-page th{color:var(--pv-text-2);font-weight:600}
.pv-page blockquote{margin:0 0 .9em;padding-left:1em;border-left:3px solid var(--pv-line);color:var(--pv-text-2)}
.pv-page pre{white-space:pre-wrap;font:13px/1.5 var(--pv-mono);background:var(--pv-surface);padding:12px 14px;border-radius:12px}
.pv-page hr{border:0;border-top:1px solid var(--pv-line);margin:1.6em 0}
.pv-page hr[data-page-break]{border-top-style:dashed}
.pv-note{font:12.5px/1.4 var(--pv-font);color:var(--pv-text-3);margin:0 0 14px}
${css}
</style></head><body>${body}</body></html>`;
}

async function documentPage(bytes, ext) {
  let blocks;
  let note = '';
  if (ext === 'docx') blocks = await (await import('./docx.js')).docxToModel(bytes);
  else if (ext === 'odt') blocks = await (await import('./odf.js')).odtToModel(bytes);
  else if (ext === 'rtf') blocks = (await import('./rtf.js')).rtfToModel(new TextDecoder('latin1').decode(bytes));
  else if (ext === 'doc') {
    blocks = textToModel(await (await import('./legacy.js')).docToText(bytes));
    note = 'Text only: this is an older document format, so layout and formatting are not shown.';
  }
  return page(`${note ? `<p class="pv-note">${escHtml(note)}</p>` : ''}<article class="pv-page">${modelToHtml(blocks || [])}</article>`);
}

const SHEET_CSS = `
body{font-size:13px;line-height:1.35;padding:0 0 12px}
h2{font:600 13px/1.3 var(--pv-font);margin:0 0 8px;color:var(--pv-text)}
.pv-sheet{margin-bottom:22px}
.pv-wrap{overflow:auto;border:1px solid var(--pv-line);border-radius:12px}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{border-bottom:1px solid var(--pv-line);border-right:1px solid var(--pv-line);padding:5px 10px;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis}
tr:last-child td,tr:last-child th{border-bottom:0}
th{background:var(--pv-surface);color:var(--pv-text-3);font-weight:500;text-align:center;min-width:28px}
td.n{text-align:right}
.pv-note{padding:8px 2px 0;margin:0}
`;

const ROW_LIMIT = 300, COL_LIMIT = 40;

async function sheetPage(bytes, name) {
  const { readWorkbook, fillFormulaValues } = await import('./sheets.js');
  const { indexToCol } = await import('./formula.js');
  const book = fillFormulaValues(await readWorkbook(bytes, name));
  const parts = book.sheets.slice(0, 12).map(sheet => {
    const rows = Math.min(sheet.rows, ROW_LIMIT);
    const cols = Math.min(sheet.cols, COL_LIMIT);
    if (!rows || !cols) return `<section class="pv-sheet"><h2>${escHtml(sheet.name)}</h2><p class="pv-note">This sheet is empty.</p></section>`;
    let html = `<tr><th></th>${Array.from({ length: cols }, (_, c) => `<th>${indexToCol(c)}</th>`).join('')}</tr>`;
    for (let r = 0; r < rows; r++) {
      html += `<tr><th>${r + 1}</th>`;
      for (let c = 0; c < cols; c++) {
        const v = sheet.cells.get(`${r}:${c}`)?.v;
        const isNum = typeof v === 'number';
        const text = v == null ? '' : isNum ? String(Math.round(v * 1e9) / 1e9) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v);
        html += `<td${isNum ? ' class="n"' : ''}>${escHtml(text)}</td>`;
      }
      html += '</tr>';
    }
    const more = sheet.rows > rows || sheet.cols > cols ? `<p class="pv-note">Showing ${rows} of ${sheet.rows} rows and ${cols} of ${sheet.cols} columns. Open it in Ledger to see everything.</p>` : '';
    return `<section class="pv-sheet"><h2>${escHtml(sheet.name)}</h2><div class="pv-wrap"><table>${html}</table></div>${more}</section>`;
  });
  if (book.sheets.length > 12) parts.push(`<p class="pv-note">${book.sheets.length - 12} more sheets. Open it in Ledger to see them.</p>`);
  return page(parts.join(''), SHEET_CSS);
}

async function deckPage(bytes, ext) {
  let deck;
  let note = '';
  if (ext === 'pptx') deck = await (await import('./pptx.js')).pptxToDeck(bytes);
  else if (ext === 'odp') deck = await (await import('./odf.js')).odpToDeck(bytes);
  else {
    deck = await (await import('./legacy.js')).pptToDeck(bytes);
    note = 'Text only: this is an older presentation format, so layout and pictures are not shown.';
  }
  const slides = deck.slides.slice(0, 200).map((s, i) => `<figure class="pv-slide"><figcaption>${i + 1}</figcaption>${slideHtml(s, deck)}</figure>`).join('');
  return page(`${note ? `<p class="pv-note">${escHtml(note)}</p>` : ''}${slides}`, `
body{padding:2px 2px 12px}
.pv-slide{margin:0 0 18px;max-width:900px;position:relative}
.pv-slide .dk-slide{border-radius:12px;box-shadow:0 0 0 1px var(--pv-line),0 6px 18px -10px rgba(0,0,0,.25)}
.pv-slide figcaption{font:500 11.5px var(--pv-font);color:var(--pv-text-3);margin:0 0 6px}
${DECK_CSS}`);
}

async function epubPage(bytes) {
  const { readEpub } = await import('./epub.js');
  const book = await readEpub(bytes);
  const head = book.title ? `<header class="pv-page pv-cover"><h1>${escHtml(book.title)}</h1>${book.creator ? `<p>${escHtml(book.creator)}</p>` : ''}</header>` : '';
  return page(head + book.chapters.map(c => `<article class="pv-page">${c.html}</article>`).join(''), '.pv-cover{text-align:center;padding:48px 0}.pv-cover h1{font-size:2em}');
}

/**
 * Build a preview page for a document.
 * @param {Blob|ArrayBuffer|Uint8Array} data
 * @param {string} name file name, for the format
 * @returns {Promise<string>} a complete HTML document for iframe srcdoc
 */
export async function renderPreview(data, name) {
  const ext = extOf(name);
  const { toBytes } = await import('./xml.js');
  const bytes = await toBytes(data);
  if (ext === 'epub') return epubPage(bytes);
  const family = docFamily(name);
  if (family === 'document') return documentPage(bytes, ext);
  if (family === 'spreadsheet') return sheetPage(bytes, name);
  if (family === 'presentation') return deckPage(bytes, ext);
  throw new Error('No preview for this format');
}

/** A small page that says why a preview failed, in the same frame. */
export function errorPage(message) {
  return page(`<p class="pv-note" style="padding:40px 16px">${escHtml(message)}</p>`);
}
