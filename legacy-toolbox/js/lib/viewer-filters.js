/* ============================================================
   TOOLBOX — Colour filters, live in the file viewer

   A filter is a list of CSS filter functions. On screen it is a CSS
   filter on the picture or the PDF's pages, so every change shows at
   once; when saved, the same functions are applied to the pixels here,
   in the same order and with the same maths, so the file looks exactly
   as it did on screen.
   ============================================================ */

export const PRESETS = [
  { id: 'none', label: 'Original', ops: [] },
  { id: 'grey', label: 'Greyscale', ops: [['grayscale', 1]] },
  { id: 'scan', label: 'Scan', ops: [['grayscale', 1], ['contrast', 1.35], ['brightness', 1.08]] },
  { id: 'contrast', label: 'High contrast', ops: [['grayscale', 1], ['contrast', 1.9]] },
  { id: 'sepia', label: 'Sepia', ops: [['sepia', 0.85]] },
  { id: 'warm', label: 'Warm', ops: [['sepia', 0.3], ['saturate', 1.3]] },
  { id: 'vivid', label: 'Vivid', ops: [['saturate', 1.6], ['contrast', 1.1]] },
  { id: 'fade', label: 'Faded', ops: [['contrast', 0.82], ['brightness', 1.08], ['saturate', 0.75]] },
  { id: 'invert', label: 'Invert', ops: [['invert', 1]] },
];

export const DEFAULT_STATE = { preset: 'none', brightness: 100, contrast: 100, saturation: 100 };

/** The whole filter as a list of [function, amount]. */
export function filterOps(state = DEFAULT_STATE) {
  const preset = PRESETS.find((p) => p.id === state.preset) || PRESETS[0];
  const ops = [...preset.ops];
  if (state.brightness !== 100) ops.push(['brightness', state.brightness / 100]);
  if (state.contrast !== 100) ops.push(['contrast', state.contrast / 100]);
  if (state.saturation !== 100) ops.push(['saturate', state.saturation / 100]);
  return ops;
}

export const isIdentity = (state) => filterOps(state).length === 0;
export const cssFilter = (state) => filterOps(state).map(([f, v]) => `${f}(${v})`).join(' ') || 'none';

/* The CSS filter functions as colour matrices (Filter Effects spec), applied in order, clamped after each. */
function matrix(f, a) {
  switch (f) {
    case 'grayscale': { const k = 1 - Math.min(1, a); return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k]; }
    case 'sepia': { const k = 1 - Math.min(1, a); return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]; }
    case 'saturate': return [0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a, 0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a, 0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a];
    default: return null;
  }
}

/** Applies the filter to RGBA pixels in place. */
export function applyPixels(data, state) {
  const ops = filterOps(state);
  if (!ops.length) return data;
  const steps = ops.map(([f, a]) => ({ f, a, m: matrix(f, a) }));
  const c = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2];
    for (const { f, a, m } of steps) {
      if (m) {
        const nr = m[0] * r + m[1] * g + m[2] * b, ng = m[3] * r + m[4] * g + m[5] * b, nb = m[6] * r + m[7] * g + m[8] * b;
        r = c(nr); g = c(ng); b = c(nb);
      } else if (f === 'invert') {
        const k = Math.min(1, a);
        r = c(r + (255 - 2 * r) * k); g = c(g + (255 - 2 * g) * k); b = c(b + (255 - 2 * b) * k);
      } else if (f === 'brightness') {
        r = c(r * a); g = c(g * a); b = c(b * a);
      } else if (f === 'contrast') {
        const o = 127.5 * (1 - a);
        r = c(r * a + o); g = c(g * a + o); b = c(b * a + o);
      }
    }
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
  return data;
}

const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the picture.'))), type, quality));

/** A picture with the filter baked in, in its own format where the browser can write it (else PNG). */
export async function filterImageBlob(blob, state) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  applyPixels(img.data, state);
  g.putImageData(img, 0, 0);
  const type = ['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) ? blob.type : 'image/png';
  return canvasBlob(canvas, type, 0.92);
}

/**
 * A PDF with the filter baked into its pages. Each page is drawn, filtered and placed back at
 * its own size, so the pages become pictures (their text is no longer selectable).
 */
export async function filterPdfBlob(pdfDoc, state, { onProgress } = {}) {
  const { PDFDocument } = await import('pdf-lib');
  const out = await PDFDocument.create();
  for (let n = 1; n <= pdfDoc.numPages; n++) {
    const page = await pdfDoc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 2200 / Math.max(base.width, base.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    applyPixels(img.data, state);
    g.putImageData(img, 0, 0);
    const jpg = await out.embedJpg(new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.9)).arrayBuffer()));
    const p = out.addPage([base.width, base.height]);
    p.drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
    onProgress?.(n / pdfDoc.numPages);
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
