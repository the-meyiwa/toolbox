/* ============================================================
   TOOLBOX — PDF text, edited in place (the file viewer)

   A PDF's text becomes editable where it sits, the way a Word document
   is: click a line and type. Each line of the page is laid over the
   rendered page as an invisible editable line; the moment one changes it
   covers the original with the page's own background and shows the new
   words in the original's colour, size and style. Double-click empty
   space to add a line. Nothing is written until Save, which covers the
   old words and draws the new ones into the PDF with pdf-lib, so the
   rest of the file (images, vectors, links, forms) is untouched.

     createPdfTextLayer({ doc, onChange }) → {
       attach(box, pageNumber, scale)   lay the page's lines over its box
       layout(scale)                    follow a zoom
       changes() → [{ page, … }]        what differs from the file
       reset() / destroy()
     }
     bakeTextEdits(bytes, changes) → Uint8Array

   Lines on rotated pages and in rotated text are left as they are.
   ============================================================ */

import { loadPdfLib, openPdfLib, savePdf, safeText } from './core.js';

const ASCENT = 0.86;        // how much of a line sits above its baseline
const LINE = 1.18;          // the masked box's height, in font sizes

/** pdf.js text items → lines: same baseline, same size, close together. */
export function groupLines(items, styles = {}) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.transform) continue;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue;   // rotated or mirrored text stays as it is
    const size = Math.hypot(c, d) || Math.abs(d) || it.height || 0;
    if (!size) continue;
    const str = it.str;
    const width = it.width || 0;
    const fits = cur && Math.abs(cur.y - f) < size * 0.35 && Math.abs(cur.size - size) < size * 0.2
      && e >= cur.x + cur.width - size * 0.6 && e <= cur.x + cur.width + size * 1.6;
    if (!str.trim()) {
      if (cur && fits) { cur.width = Math.max(cur.width, e + width - cur.x); if (!cur.text.endsWith(' ')) cur.text += ' '; }
      if (it.hasEOL) cur = null;
      continue;
    }
    if (fits) {
      const gap = e - (cur.x + cur.width);
      if (gap > size * 0.18 && !cur.text.endsWith(' ') && !str.startsWith(' ')) cur.text += ' ';
      cur.text += str;
      cur.width = Math.max(cur.width, e + width - cur.x);
    } else {
      cur = { x: e, y: f, size, width, text: str, fontName: it.fontName || '', family: styles[it.fontName]?.fontFamily || 'sans-serif' };
      lines.push(cur);
    }
    if (it.hasEOL) cur = null;
  }
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+$/, '') })).filter((l) => l.text);
}

/** "ABCDEF+TimesNewRomanPS-BoldItalicMT" → { family, bold, italic } */
export function fontStyle(realName = '', family = 'sans-serif') {
  const n = realName.replace(/^[A-Z]{6}\+/, '');
  const serif = /times|serif|georgia|garamond|cambria|book|roman|minion|palatino/i.test(n) && !/sans/i.test(n);
  const mono = /courier|mono|consol|menlo/i.test(n) || family === 'monospace';
  return {
    family: mono ? 'monospace' : serif || (family === 'serif' && !n) ? 'serif' : 'sans-serif',
    bold: /bold|black|heavy|semibold|demi/i.test(n),
    italic: /italic|oblique/i.test(n),
  };
}

const CSS_FAMILY = { serif: '"Times New Roman", Times, serif', 'sans-serif': 'Helvetica, Arial, sans-serif', monospace: '"Courier New", Courier, monospace' };

export function createPdfTextLayer({ doc, onChange = () => {} }) {
  const pages = new Map();     // page number → { box, layer, page, lines: [{ …, el }] }
  let scale = 1;

  async function attach(box, n, s) {
    scale = s;
    if (pages.has(n)) { place(pages.get(n)); return; }
    const entry = { box, n, layer: null, page: null, lines: [], pending: true };
    pages.set(n, entry);
    const page = await doc.getPage(n);
    entry.page = page;
    if ((page.rotate || 0) % 360 !== 0) return;          // rotated pages are left as they are
    const tc = await page.getTextContent();
    const lines = groupLines(tc.items, tc.styles);
    const layer = document.createElement('div');
    layer.className = 'fv-textlayer';
    layer.setAttribute('aria-label', `Page ${n} text`);
    for (const l of lines) {
      let real = '';
      try { if (page.commonObjs.has(l.fontName)) real = page.commonObjs.get(l.fontName)?.name || ''; } catch { /* not loaded yet */ }
      const style = fontStyle(real, l.family);
      const el = document.createElement('span');
      el.className = 'fv-tl';
      el.contentEditable = 'true';
      el.spellcheck = false;
      el.textContent = l.text;
      Object.assign(el.style, { fontFamily: CSS_FAMILY[style.family], fontWeight: style.bold ? '700' : '400', fontStyle: style.italic ? 'italic' : 'normal' });
      layer.appendChild(el);
      entry.lines.push({ ...l, ...style, original: l.text, el, added: false });
    }
    box.appendChild(layer);
    entry.layer = layer;
    entry.pending = false;
    // A double-click on empty paper starts a new line there.
    layer.addEventListener('dblclick', (e) => {
      if (e.target !== layer) return;
      const r = layer.getBoundingClientRect();
      addLine(entry, (e.clientX - r.left) / scale, (e.clientY - r.top) / scale);
    });
    place(entry);
  }

  function addLine(entry, cssX, cssY) {
    const vp = entry.page.getViewport({ scale: 1 });
    const [x, y] = vp.convertToPdfPoint(cssX, cssY + 12 * ASCENT);
    const el = document.createElement('span');
    el.className = 'fv-tl is-added';
    el.contentEditable = 'true';
    el.spellcheck = true;
    Object.assign(el.style, { fontFamily: CSS_FAMILY['sans-serif'], color: '#111' });
    entry.layer.appendChild(el);
    const line = { x, y, size: 12, width: 0, text: '', original: '', family: 'sans-serif', bold: false, italic: false, el, added: true, fg: [0.07, 0.07, 0.07] };
    entry.lines.push(line);
    placeLine(entry, line);
    el.focus();
  }

  function placeLine(entry, l) {
    const vp = entry.page.getViewport({ scale });
    const [vx, vy] = vp.convertToViewportPoint(l.x, l.y);
    const fs = l.size * scale;
    Object.assign(l.el.style, {
      left: `${vx}px`, top: `${vy - fs * ASCENT}px`, fontSize: `${fs}px`, lineHeight: `${fs * LINE}px`,
      minWidth: `${Math.max(l.width * scale, l.added ? 24 : 0)}px`, height: `${fs * LINE}px`,
    });
  }
  function place(entry) {
    if (!entry.layer) return;
    entry.lines.forEach((l) => placeLine(entry, l));
  }

  /* Colours come from the drawn page: the paper just outside the line, the darkest ink inside it. */
  function sample(entry, l) {
    const canvas = entry.box.querySelector('canvas');
    if (!canvas?.width) return;
    const ratio = canvas.width / entry.box.clientWidth;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const vp = entry.page.getViewport({ scale });
    const [vx, vy] = vp.convertToViewportPoint(l.x, l.y);
    const fs = l.size * scale;
    const px = (x, y) => { const d = g.getImageData(Math.max(0, Math.round(x * ratio)), Math.max(0, Math.round(y * ratio)), 1, 1).data; return [d[0], d[1], d[2], d[3]]; };
    const spots = [[vx - 3, vy - fs * 0.4], [vx - 3, vy - fs * ASCENT - 2], [vx + l.width * scale + 3, vy - fs * 0.4], [vx + 2, vy + fs * 0.3]]
      .map(([x, y]) => px(x, y)).filter((p) => p[3] > 0);
    const bg = spots.length ? [0, 1, 2].map((i) => Math.round(spots.map((p) => p[i]).sort((a, b) => a - b)[Math.floor(spots.length / 2)])) : [255, 255, 255];
    let fg = [0, 0, 0], best = Infinity;
    const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    const bl = lum(bg);
    const w = Math.max(1, Math.round(l.width * scale * ratio)), h = Math.max(1, Math.round(fs * ratio));
    try {
      const data = g.getImageData(Math.round(vx * ratio), Math.round((vy - fs * ASCENT) * ratio), w, h).data;
      for (let i = 0; i < data.length; i += 16) {
        const p = [data[i], data[i + 1], data[i + 2]];
        const score = -Math.abs(lum(p) - bl);    // the pixel furthest from the paper is the ink
        if (score < best) { best = score; fg = p; }
      }
    } catch { /* tainted or off the canvas */ }
    if (Math.abs(lum(fg) - bl) < 40) fg = bl > 128 ? [0, 0, 0] : [255, 255, 255];
    l.bg = bg.map((v) => v / 255);
    l.fg = fg.map((v) => v / 255);
    l.el.style.setProperty('--tl-bg', `rgb(${bg.join(',')})`);
    l.el.style.setProperty('--tl-fg', `rgb(${fg.join(',')})`);
  }

  function changed(l) { return l.added ? !!l.el.textContent.trim() : l.el.textContent !== l.original; }

  // Typing anywhere in the layer: the line shows as edited at once.
  const onInput = (e) => {
    const el = e.target.closest?.('.fv-tl');
    if (!el) return;
    for (const entry of pages.values()) {
      const l = entry.lines.find((x) => x.el === el);
      if (!l) continue;
      if (!l.added && !l.bg) sample(entry, l);
      el.classList.toggle('is-edited', changed(l));
      onChange(changes().length);
      return;
    }
  };
  // Plain text only, one line per line: Enter moves to the next line, as a form does.
  const onKey = (e) => {
    const el = e.target.closest?.('.fv-tl');
    if (!el || e.key !== 'Enter') return;
    e.preventDefault();
    const all = [...document.querySelectorAll('.fv-tl')];
    const next = all[all.indexOf(el) + (e.shiftKey ? -1 : 1)];
    if (next) { next.focus(); const r = document.createRange(); r.selectNodeContents(next); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  };
  const onPaste = (e) => {
    if (!e.target.closest?.('.fv-tl')) return;
    e.preventDefault();
    const text = (e.clipboardData?.getData('text/plain') || '').replace(/\s*\n\s*/g, ' ');
    document.execCommand('insertText', false, text);
  };
  document.addEventListener('input', onInput, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('paste', onPaste, true);

  function changes() {
    const out = [];
    for (const entry of pages.values()) for (const l of entry.lines) {
      if (!changed(l)) continue;
      out.push({ page: entry.n, x: l.x, y: l.y, size: l.size, width: l.width, text: l.el.textContent.replace(/\s+/g, ' ').trim(), original: l.original, family: l.family, bold: l.bold, italic: l.italic, fg: l.fg || [0, 0, 0], bg: l.bg || [1, 1, 1], added: l.added });
    }
    return out;
  }

  return {
    attach,
    layout(s) { scale = s; pages.forEach(place); },
    changes,
    async setDocument(next) { doc = next; await Promise.all([...pages.values()].map(async entry => { entry.page = await doc.getPage(entry.n); })); },
    commit(saved) {
      for (const entry of pages.values()) for (const line of entry.lines) {
        const written = saved.find(change => change.page === entry.n && change.x === line.x && change.y === line.y);
        if (!written) continue;
        line.original = written.text; line.added = false;
        line.el.classList.remove('is-added');
        line.el.classList.toggle('is-edited', changed(line));
      }
      onChange(changes().length);
    },
    reset() {
      for (const entry of pages.values()) {
        entry.lines = entry.lines.filter((l) => { if (l.added) { l.el.remove(); return false; } l.el.textContent = l.original; l.el.classList.remove('is-edited'); return true; });
      }
      onChange(0);
    },
    destroy() {
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('paste', onPaste, true);
      pages.forEach((p) => p.layer?.remove());
      pages.clear();
    },
  };
}

const STANDARD = {
  'sans-serif': ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  monospace: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};

/* ---------- removing the original words from the page ----------
   A page's content stream is read as operations; the text-showing ones are placed with the
   text and graphics matrices, and those that start inside an edited line are cut out of the
   stream byte for byte (nothing else is rewritten). */

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** Content-stream bytes → [{ op, args: string[], start, end }]. */
export function parseOps(bytes) {
  const ops = [];
  let args = [], argStart = -1, i = 0;
  const n = bytes.length;
  const str = (a, b) => { let o = ''; for (let k = a; k < b; k++) o += String.fromCharCode(bytes[k]); return o; };
  while (i < n) {
    const c = bytes[i];
    if (WS.has(c)) { i++; continue; }
    const t0 = i;
    if (c === 37) { while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++; continue; }        // % comment
    if (c === 40) {                                                                              // (string)
      let depth = 0;
      for (; i < n; i++) {
        const d = bytes[i];
        if (d === 92) { i++; continue; }
        if (d === 40) depth++;
        else if (d === 41 && --depth === 0) { i++; break; }
      }
    } else if (c === 60 && bytes[i + 1] === 60) { i += 2; }                                     // <<
    else if (c === 62 && bytes[i + 1] === 62) { i += 2; }                                       // >>
    else if (c === 60) { while (i < n && bytes[i] !== 62) i++; i++; }                            // <hex>
    else if (c === 91 || c === 93 || c === 123 || c === 125) { i++; }                            // [ ] { }
    else if (c === 47) { i++; while (i < n && !WS.has(bytes[i]) && !DELIM.has(bytes[i])) i++; } // /Name
    else { while (i < n && !WS.has(bytes[i]) && !DELIM.has(bytes[i])) i++; if (i === t0) i++; }
    const tok = str(t0, i);
    const isOperand = c === 40 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47
      || /^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok) || tok === 'true' || tok === 'false' || tok === 'null';
    if (isOperand) { if (argStart < 0) argStart = t0; args.push(tok); continue; }
    if (tok === 'ID') {                                       // inline image data runs to EI
      let j = i + 1;
      while (j < n - 2 && !(WS.has(bytes[j - 1]) && bytes[j] === 69 && bytes[j + 1] === 73 && (j + 2 >= n || WS.has(bytes[j + 2])))) j++;
      i = Math.min(n, j + 2);
      ops.push({ op: 'BI…EI', args: [], start: argStart < 0 ? t0 : argStart, end: i });
      args = []; argStart = -1; continue;
    }
    ops.push({ op: tok, args, start: argStart < 0 ? t0 : argStart, end: i });
    args = []; argStart = -1;
  }
  return ops;
}

const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const I6 = [1, 0, 0, 1, 0, 0];

/** Where each text-showing operation starts, in page space: [{ index, x, y }]. */
export function placeTextOps(ops) {
  const out = [];
  let ctm = I6, stack = [], tm = I6, tlm = I6, leading = 0;
  const nums = (a) => a.map(Number);
  ops.forEach((o, index) => {
    switch (o.op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() || I6; break;
      case 'cm': { const m = nums(o.args); if (m.length === 6 && m.every(Number.isFinite)) ctm = mul(m, ctm); break; }
      case 'BT': tm = tlm = I6; break;
      case 'TL': leading = Number(o.args[0]) || 0; break;
      case 'Td': case 'TD': { const [tx, ty] = nums(o.args); if (o.op === 'TD') leading = -ty; tlm = mul([1, 0, 0, 1, tx || 0, ty || 0], tlm); tm = tlm; break; }
      case 'Tm': { const m = nums(o.args); if (m.length === 6) tm = tlm = m; break; }
      case 'T*': tlm = mul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; break;
      case "'": case '"': tlm = mul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; // falls through to show
      // eslint-disable-next-line no-fallthrough
      case 'Tj': case 'TJ': { const p = mul(tm, ctm); out.push({ index, x: p[4], y: p[5] }); break; }
      default:
    }
  });
  return out;
}

/** Cuts the text operations that start inside the edited lines out of a page; true where a line was found. */
async function removeOriginalText(doc, page, lines) {
  const { PDFName, PDFArray, PDFRawStream, decodePDFRawStream } = await loadPdfLib();
  const node = page.node;
  const contents = node.Contents?.() ?? node.get(PDFName.of('Contents'));
  if (!contents) return lines.map(() => false);
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  const parts = [];
  for (const r of refs) {
    const stream = doc.context.lookup(r);
    if (!(stream instanceof PDFRawStream)) return lines.map(() => false);
    parts.push(decodePDFRawStream(stream).decode());
  }
  const total = parts.reduce((t, p) => t + p.length + 1, 0);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.length; bytes[at++] = 10; }
  const ops = parseOps(bytes);
  const placed = placeTextOps(ops);
  const found = lines.map(() => false);
  const cut = new Set();
  for (const pl of placed) {
    lines.forEach((l, k) => {
      if (Math.abs(pl.y - l.y) < l.size * 0.45 && pl.x >= l.x - l.size * 0.5 && pl.x <= l.x + l.width + 1) { cut.add(pl.index); found[k] = true; }
    });
  }
  if (!cut.size) return found;
  const keep = [];
  let from = 0;
  [...cut].sort((a, b) => a - b).forEach((idx) => { const o = ops[idx]; keep.push(bytes.subarray(from, o.start)); from = o.end; });
  keep.push(bytes.subarray(from));
  const next = new Uint8Array(keep.reduce((t, k) => t + k.length, 0));
  at = 0;
  for (const k of keep) { next.set(k, at); at += k.length; }
  node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(next)));
  return found;
}

/** Writes the edits into the PDF: the old words are taken out of the page, the new ones drawn where they were. */
export async function bakeTextEdits(bytes, changes) {
  const { StandardFonts, rgb } = await loadPdfLib();
  const doc = await openPdfLib(bytes);
  if (doc.isEncrypted) throw new Error('This PDF is protected, so its text cannot be changed. Remove the password first.');
  const fonts = new Map();
  const font = async (c) => {
    const names = STANDARD[c.family] || STANDARD['sans-serif'];
    const name = names[(c.bold ? 1 : 0) + (c.italic ? 2 : 0)];
    if (!fonts.has(name)) fonts.set(name, await doc.embedFont(StandardFonts[name]));
    return fonts.get(name);
  };
  const pages = doc.getPages();
  const byPage = new Map();
  for (const c of changes) { if (!byPage.has(c.page)) byPage.set(c.page, []); byPage.get(c.page).push(c); }
  for (const [n, list] of byPage) {
    const page = pages[n - 1];
    if (!page) continue;
    const edited = list.filter((c) => !c.added);
    let found = edited.map(() => false);
    try { found = await removeOriginalText(doc, page, edited); } catch { /* unreadable stream: cover instead */ }
    for (const c of list) {
      const f = await font(c);
      const text = safeText(f, c.text);
      const k = edited.indexOf(c);
      // Words that could not be taken out (inside a form, an odd stream) are covered with the paper's colour.
      if (k >= 0 && !found[k]) {
        const newWidth = text ? f.widthOfTextAtSize(text, c.size) : 0;
        page.drawRectangle({ x: c.x - 1, y: c.y - c.size * (LINE - ASCENT) - 0.5, width: Math.max(c.width, newWidth) + 2, height: c.size * LINE + 1, color: rgb(...c.bg) });
      }
      if (text) page.drawText(text, { x: c.x, y: c.y, size: c.size, font: f, color: rgb(...c.fg) });
    }
  }
  return savePdf(doc);
}
