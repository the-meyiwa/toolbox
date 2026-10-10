/* PDF text edited in place: lines are found the way they read, and saving takes the old words
   out of the page (not just covers them) before drawing the new ones. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, PDFRawStream, decodePDFRawStream, PDFArray } from 'pdf-lib';
import { groupLines, fontStyle, parseOps, placeTextOps, bakeTextEdits } from '../../js/lib/pdf/live-edit.js';

const item = (str, x, y, size = 12, width = str.length * size * 0.5, extra = {}) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName: 'f1', hasEOL: false, ...extra });

test('Runs on one baseline join into a line; a new baseline starts another', () => {
  const lines = groupLines([item('Hello', 50, 700, 12, 30), item('world', 84, 700, 12, 30), item('Next line', 50, 680)]);
  assert.deepEqual(lines.map((l) => l.text), ['Hello world', 'Next line']);
  assert.equal(lines[0].x, 50);
  assert.equal(lines[0].width, 64);
});

test('Rotated text is left alone, and a far-away run on the same baseline is its own line', () => {
  const lines = groupLines([{ ...item('Up', 10, 10), transform: [0, 12, -12, 0, 10, 10] }, item('Left', 50, 500, 12, 24), item('Right column', 400, 500)]);
  assert.deepEqual(lines.map((l) => l.text), ['Left', 'Right column']);
});

test('Font names tell the family and the style', () => {
  assert.deepEqual(fontStyle('ABCDEF+TimesNewRomanPS-BoldItalicMT'), { family: 'serif', bold: true, italic: true });
  assert.deepEqual(fontStyle('Helvetica'), { family: 'sans-serif', bold: false, italic: false });
  assert.equal(fontStyle('CourierNewPSMT').family, 'monospace');
});

test('Content streams are read as operations, strings and inline images included', () => {
  const src = 'q 1 0 0 1 10 20 cm BT /F1 12 Tf 50 700 Td (a \\) b (nested)) Tj ET Q BI /W 1 /H 1 ID \x00\x01EI EI Q';
  const ops = parseOps(new TextEncoder().encode(src));
  assert.deepEqual(ops.map((o) => o.op), ['q', 'cm', 'BT', 'Tf', 'Td', 'Tj', 'ET', 'Q', 'BI', 'BI…EI', 'Q']);
  const placed = placeTextOps(ops);
  assert.deepEqual(placed.map(({ x, y }) => [x, y]), [[60, 720]]);
});

test('Saving replaces the words in the file itself', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  page.drawText('Launch in March', { x: 40, y: 300, size: 14, font });
  page.drawText('Keep this line', { x: 40, y: 270, size: 14, font });
  const bytes = await doc.save();
  const out = await bakeTextEdits(bytes, [{ page: 1, x: 40, y: 300, size: 14, width: font.widthOfTextAtSize('Launch in March', 14), text: 'Launch in April', original: 'Launch in March', family: 'sans-serif', bold: false, italic: false, fg: [0, 0, 0], bg: [1, 1, 1], added: false }]);
  const back = await PDFDocument.load(out);
  const node = back.getPage(0).node;
  const contents = node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  const text = refs.map((r) => back.context.lookup(r)).filter((s) => s instanceof PDFRawStream).map((s) => new TextDecoder('latin1').decode(decodePDFRawStream(s).decode())).join('\n');
  // pdf-lib writes text as hex strings: the old line's glyphs are gone, the kept line and the new line are there.
  const hex = (s) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join('');
  assert.ok(!text.includes(hex('Launch in March')), 'the old words are taken out');
  assert.ok(text.includes(hex('Keep this line')), 'the other line stays');
  assert.ok(text.includes(hex('Launch in April')), 'the new words are drawn');
});
