/* ============================================================
   TOOLBOX — Previews that look like Toolbox

   Files shows documents (Word, Excel, PowerPoint, EPUB) and PDFs in
   its preview pane and in Quick Look. Left alone they look like
   another program pasted in: a grey canvas, serif paper, a viewer's
   own toolbar and a second scrollbar. This makes them part of the
   page instead:

   - Document frames take the app's font, colours and lines (the
     frame is sandboxed with no scripts, so the host can style it),
     and grow to their content so the pane scrolls as one.
   - PDFs are drawn page by page with pdf.js onto plain sheets,
     sized to the pane, instead of the browser's PDF viewer.
   ============================================================ */

const VARS = [['--pv-text', '--text', 'color'], ['--pv-text-2', '--text-2'], ['--pv-text-3', '--text-3'], ['--pv-line', '--line'], ['--pv-surface', '--surface-2']];

function themeVars() {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const out = {};
  for (const [to, from, fallback] of VARS) {
    const v = root.getPropertyValue(from).trim() || (fallback ? body[fallback] : '');
    if (v) out[to] = v;
  }
  out['--pv-font'] = body.fontFamily;
  const mono = root.getPropertyValue('--font-mono').trim();
  if (mono) out['--pv-mono'] = mono;
  return out;
}
const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);

function blendFrame(frame) {
  let doc;
  try { doc = frame.contentDocument; } catch { return; }
  if (!doc?.documentElement) return;
  const vars = themeVars();
  for (const [k, v] of Object.entries(vars)) doc.documentElement.style.setProperty(k, v);
  doc.documentElement.style.colorScheme = isDark() ? 'dark' : 'light';
  frame.classList.add('is-blended');
  const fit = () => {
    const h = Math.ceil(doc.documentElement.scrollHeight);
    if (h > 0) frame.style.height = `${h}px`;
  };
  fit();
  try {
    frame._fit?.disconnect();
    const ro = new ResizeObserver(fit);
    ro.observe(doc.body);
    frame._fit = ro;
  } catch { /* old engine */ }
  for (const img of doc.images) if (!img.complete) img.addEventListener('load', fit, { once: true });
}

async function drawPdf(host) {
  if (host.dataset.ready) return;
  host.dataset.ready = '1';
  const src = host.dataset.pdfSrc;
  try {
    const [{ openPdfJs }, { renderPage }] = await Promise.all([import('./pdf/pdfjs-loader.js'), import('./pdf/raster.js')]);
    const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
    const { doc } = await openPdfJs(bytes);
    if (!host.isConnected) return;
    host.innerHTML = '';
    host.classList.add('is-drawn');
    const count = Math.min(doc.numPages, 200);
    const sheets = [];
    for (let i = 0; i < count; i++) {
      const page = await doc.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      const sheet = document.createElement('div');
      sheet.className = 'sv-pdf-page';
      sheet.style.aspectRatio = `${vp.width} / ${vp.height}`;
      sheet.dataset.page = String(i);
      sheet.setAttribute('aria-label', `Page ${i + 1} of ${doc.numPages}`);
      host.appendChild(sheet);
      sheets.push(sheet);
    }
    if (doc.numPages > count) host.insertAdjacentHTML('beforeend', `<p class="sv-pdf-more">Showing the first ${count} of ${doc.numPages} pages.</p>`);
    // Draw pages as they come into view, at the size they are shown.
    const draw = async (sheet) => {
      if (sheet.dataset.drawn) return;
      sheet.dataset.drawn = '1';
      const width = sheet.clientWidth || host.clientWidth || 600;
      const page = await doc.getPage(Number(sheet.dataset.page) + 1);
      const scale = (width * Math.min(2, devicePixelRatio || 1)) / page.getViewport({ scale: 1 }).width;
      const { canvas } = await renderPage(doc, Number(sheet.dataset.page), { scale });
      canvas.className = 'sv-pdf-canvas';
      sheet.appendChild(canvas);
      requestAnimationFrame(() => canvas.classList.add('is-in'));
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); draw(e.target).catch(() => {}); }
    }, { rootMargin: '600px 0px' });
    sheets.forEach(s => io.observe(s));
  } catch (err) {
    console.warn('PDF preview failed', err);
    if (host.isConnected) host.innerHTML = '<div class="sv-no-preview"><p>This PDF couldn’t be shown here. It may be password-protected or damaged.</p></div>';
  }
}

function scan(root) {
  if (!(root instanceof Element)) return;
  const frames = root.matches?.('.sv-doc-frame') ? [root] : root.querySelectorAll?.('.sv-doc-frame') || [];
  for (const f of frames) {
    if (f._blendWired) continue;
    f._blendWired = true;
    f.addEventListener('load', () => blendFrame(f));
    if (f.contentDocument?.readyState === 'complete' && f.contentDocument.body?.childElementCount) blendFrame(f);
  }
  const pdfs = root.matches?.('.sv-pdf[data-pdf-src]') ? [root] : root.querySelectorAll?.('.sv-pdf[data-pdf-src]') || [];
  for (const p of pdfs) drawPdf(p);
}

let installed = false;
export function installPreviewBlend() {
  if (installed || typeof MutationObserver === 'undefined') return;
  installed = true;
  scan(document.body);
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) scan(n); }).observe(document.body, { childList: true, subtree: true });
  // A theme switch restyles any document already showing.
  const restyle = () => document.querySelectorAll('.sv-doc-frame.is-blended').forEach(blendFrame);
  new MutationObserver(restyle).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', restyle);
}
