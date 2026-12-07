/* ============================================================
   TOOLBOX — Text that reads on glass

   Glass panes are see-through, so a dark pane over a white page turns
   light and its light text fades away (and the other way round). This
   looks at what is actually behind each pane (the page's colours,
   pictures and canvases at a few points under it), mixes in the pane's
   own tint, and marks the pane data-glass-on="light" or "dark". The CSS
   then gives that pane's text dark or light shades (css/glass-contrast.css).

   Panes are found by selector as they appear and re-checked as the page
   scrolls or changes under them.
   ============================================================ */

const SELECTOR = [
  '.finder-context-menu', '.mini-ast-turn', '.mini-ast-bar', '.mini-ast-fab',
  '.fv-dock', '.fv-info-fab', '.music-dock-bar',
  // Shared glass that floats over whatever the page shows.
  '.tb-glass', '.header-dropdown-menu', '.tb-text-popup',
  '.toolbox-toast', '.tb-update', '.sv-toast', '.nt-toast', '.ml-toast',
  '.mind-selbar', '.mind-dropdock',
].join(',');

const parse = (c) => {
  // color-mix() and friends compute to color(srgb r g b / a), with channels from 0 to 1.
  const srgb = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+))?\)/.exec(c || '');
  if (srgb) return { r: srgb[1] * 255, g: srgb[2] * 255, b: srgb[3] * 255, a: srgb[4] == null ? 1 : Number(srgb[4]) };
  const m = /rgba?\(([^)]+)\)/.exec(c || '');
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { r, g, b, a: Number.isFinite(a) ? a : 1 };
};
const lum = ({ r, g, b }) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

const probe = typeof document !== 'undefined' ? document.createElement('canvas') : null;
if (probe) { probe.width = 1; probe.height = 1; }

/** The colour of a picture or canvas at a page point, or null when it cannot be read. */
function pixelOf(el, x, y) {
  try {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const sw = el.naturalWidth || el.videoWidth || el.width, sh = el.naturalHeight || el.videoHeight || el.height;
    if (!sw || !sh) return null;
    const sx = ((x - r.left) / r.width) * sw, sy = ((y - r.top) / r.height) * sh;
    const g = probe.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, 1, 1);
    g.drawImage(el, Math.max(0, sx - 2), Math.max(0, sy - 2), 4, 4, 0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return d[3] ? { r: d[0], g: d[1], b: d[2], a: 1 } : null;
  } catch { return null; }   // cross-origin pictures cannot be read
}

/** What is behind a point, ignoring the pane itself and any other glass. */
function behind(x, y, pane) {
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    if (pane.contains(el) || el.closest(SELECTOR)) continue;
    if (/^(IMG|CANVAS|VIDEO)$/.test(el.tagName)) { const p = pixelOf(el, x, y); if (p) return p; }
    const bg = parse(getComputedStyle(el).backgroundColor);
    if (bg && bg.a > 0.5) return bg;
  }
  return parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
}

/** light or dark: what the pane's text sits on, seen through the glass. */
export function backdropOf(pane) {
  const r = pane.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const tint = parse(getComputedStyle(pane).backgroundColor) || { r: 128, g: 128, b: 128, a: 0 };
  if (tint.a >= 0.96) return lum(tint) > 0.18 ? 'light' : 'dark';
  const xs = [0.15, 0.5, 0.85], ys = [0.25, 0.5, 0.75];
  let total = 0, n = 0;
  for (const fx of xs) for (const fy of ys) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const b = behind(x, y, pane);
    // The pane's tint over what is behind it, as the eye sees it.
    const mix = { r: tint.r * tint.a + b.r * (1 - tint.a), g: tint.g * tint.a + b.g * (1 - tint.a), b: tint.b * tint.a + b.b * (1 - tint.a) };
    total += lum(mix); n++;
  }
  if (!n) return null;
  // Light text keeps 4.5:1 down to a background luminance of about 0.18.
  return total / n > 0.18 ? 'light' : 'dark';
}

function check(pane) {
  // Closed menus stay in the page: wait until they open.
  if (pane.checkVisibility && !pane.checkVisibility({ visibilityProperty: true })) return;
  const on = backdropOf(pane);
  if (on && pane.dataset.glassOn !== on) pane.dataset.glassOn = on;
}

let frame = 0;
let debouncedTimer = 0;
const panes = new Set();
const recheck = () => {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    for (const p of panes) { if (p.isConnected) check(p); else panes.delete(p); }
  });
};
const scheduleRecheck = (delayMs = 120) => {
  if (!panes.size) return;
  clearTimeout(debouncedTimer);
  debouncedTimer = setTimeout(recheck, delayMs);
};

function adopt(root) {
  if (!(root instanceof Element)) return;
  const found = root.matches(SELECTOR) ? [root] : [];
  found.push(...root.querySelectorAll(SELECTOR));
  for (const p of found) if (!panes.has(p)) { panes.add(p); requestAnimationFrame(() => check(p)); }
}

/** Starts watching the page's glass panes (once). */
export function installGlassContrast() {
  if (typeof document === 'undefined' || window.__toolboxGlassContrast) return;
  window.__toolboxGlassContrast = true;
  adopt(document.body);
  new MutationObserver((records) => {
    let opened = false;
    let added = false;
    for (const r of records) {
      if (r.type === 'childList') {
        if (r.addedNodes.length) {
          added = true;
          r.addedNodes.forEach(adopt);
        }
      } else if (panes.has(r.target)) {
        opened = true;
      }
    }
    if (panes.size && (opened || added)) scheduleRecheck(40);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  window.addEventListener('scroll', () => scheduleRecheck(120), { capture: true, passive: true });
  window.addEventListener('resize', () => scheduleRecheck(120), { passive: true });
  window.addEventListener('toolbox:themechange', recheck);
}
