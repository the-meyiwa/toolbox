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
const previews = new Map(), frameObservers = new Set();

function disposePreview(host) {
  const job = previews.get(host);
  if (!job) return;
  previews.delete(host);
  job.controller.abort();
  job.io?.disconnect();
  for (const canvas of host.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
  job.destroy?.().catch(() => {});
  delete host.dataset.ready;
}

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
    if (!frame.isConnected) return;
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
  const job = { controller: new AbortController(), destroy: null, io: null, tail: Promise.resolve() };
  previews.set(host, job);
  const active = () => host.isConnected && previews.get(host) === job && !job.controller.signal.aborted;
  try {
    const [{ openPdfJs }, { renderPage }] = await Promise.all([import('./pdf/pdfjs-loader.js'), import('./pdf/raster.js')]);
    if (!active()) return;
    const response = await fetch(src, { signal: job.controller.signal });
    if (!response.ok) throw new Error('PDF preview could not be loaded.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const { doc, destroy } = await openPdfJs(bytes, { signal: job.controller.signal });
    job.destroy = destroy;
    if (!active()) { await destroy(); return; }
    host.innerHTML = '';
    host.classList.add('is-drawn');
    const count = Math.min(doc.numPages, 200);
    const draw = sheet => {
      job.tail = job.tail.then(async () => {
        if (!active() || !sheet.isConnected) return;
        const width = sheet.clientWidth || host.clientWidth || 600;
        const page = await doc.getPage(Number(sheet.dataset.page) + 1);
        if (!active()) return;
        const scale = (width * Math.min(2, devicePixelRatio || 1)) / page.getViewport({ scale: 1 }).width;
        const { canvas } = await renderPage(doc, Number(sheet.dataset.page), { scale, signal: job.controller.signal });
        if (!active() || !sheet.isConnected) { canvas.width = canvas.height = 0; return; }
        canvas.className = 'sv-pdf-canvas';
        sheet.appendChild(canvas);
        requestAnimationFrame(() => { if (active()) canvas.classList.add('is-in'); });
      }).catch(() => { if (active()) sheet.textContent = 'This page couldn’t be previewed.'; });
    };
    job.io = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting && !entry.target.dataset.drawn) {
        entry.target.dataset.drawn = '1'; job.io.unobserve(entry.target); draw(entry.target);
      }
    }, { rootMargin: '600px 0px' });
    for (let i = 0; i < count; i++) {
      if (!active()) return;
      const page = await doc.getPage(i + 1);
      if (!active()) return;
      const vp = page.getViewport({ scale: 1 });
      const sheet = document.createElement('div');
      sheet.className = 'sv-pdf-page';
      sheet.style.aspectRatio = `${vp.width} / ${vp.height}`;
      sheet.dataset.page = String(i);
      sheet.setAttribute('aria-label', `Page ${i + 1} of ${doc.numPages}`);
      host.appendChild(sheet);
      job.io.observe(sheet);
    }
    if (doc.numPages > count) host.insertAdjacentHTML('beforeend', `<p class="sv-pdf-more">Showing the first ${count} of ${doc.numPages} pages.</p>`);
  } catch (err) {
    if (!active()) return;
    console.warn('PDF preview failed', err);
    if (host.isConnected) host.innerHTML = '<div class="sv-no-preview"><p>This PDF couldn’t be shown here. It may be password-protected or damaged.</p></div>';
    disposePreview(host);
  }
}

function scan(root) {
  if (!(root instanceof Element)) return;
  const frames = root.matches?.('.sv-doc-frame') ? [root] : root.querySelectorAll?.('.sv-doc-frame') || [];
  for (const f of frames) {
    if (f._blendWired) continue;
    f._blendWired = true;
    frameObservers.add(f);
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
  new MutationObserver(list => {
    for (const mutation of list) for (const node of mutation.addedNodes) scan(node);
    if (list.some(mutation => mutation.removedNodes.length)) {
      for (const host of previews.keys()) if (!host.isConnected) disposePreview(host);
      for (const frame of frameObservers) if (!frame.isConnected) { frame._fit?.disconnect(); frameObservers.delete(frame); }
    }
  }).observe(document.body, { childList: true, subtree: true });
  // A theme switch restyles any document already showing.
  const restyle = () => document.querySelectorAll('.sv-doc-frame.is-blended').forEach(blendFrame);
  new MutationObserver(restyle).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('toolbox:themechange', restyle);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', restyle);
}
