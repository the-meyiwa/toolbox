import {
  validateAppManifest,
  validateAppSource,
  type AppCategory,
  type AppPermission,
  type AppSourceBundle,
} from './manifest';
import type { MarketplaceListing } from './marketplace';

const MADSELKIE_DEV = {
  id: 'madselkie',
  name: 'madselkie',
  verified: true,
} as const;

interface StoreToolBlueprint {
  id: string;
  name: string;
  shortName: string;
  version: string;
  description: string;
  category: AppCategory;
  permissions: AppPermission[];
  svgIcon: string;
  window: {
    defaultWidth: number;
    defaultHeight: number;
    minWidth: number;
    minHeight: number;
  };
  notes: string;
  entry?: string;
  source: AppSourceBundle;
}

const BASE_CSS = `
html, body { height: 100%; margin: 0; background: var(--tb-surface); color: var(--tb-text); font-family: var(--tb-font-sans); font-size: 13px; }
*, *::before, *::after { box-sizing: border-box; }
.tb-tool { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.tb-bar { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--tb-border); background: var(--tb-surface-alt); flex-wrap: wrap; }
.tb-body { flex: 1; overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
button, select, input, textarea { font: inherit; color: var(--tb-text); background: var(--tb-surface); border: 1px solid var(--tb-border); border-radius: 5px; }
button { height: 28px; padding: 0 10px; font-size: 12px; cursor: pointer; font-weight: 500; }
button.primary { background: var(--tb-accent); color: var(--tb-accent-fg); border-color: var(--tb-accent); }
button:hover { border-color: var(--tb-text-secondary); }
input, select { height: 28px; padding: 0 8px; }
textarea { padding: 8px 10px; font-family: var(--tb-font-mono); font-size: 12px; resize: none; outline: none; }
.mono { font-family: var(--tb-font-mono); }
.muted { color: var(--tb-text-secondary); font-size: 12px; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.card { border: 1px solid var(--tb-border); border-radius: 6px; padding: 10px; background: var(--tb-surface-alt); }
.kv { display: flex; justify-content: space-between; align-items: center; padding: 5px 0; border-bottom: 1px solid var(--tb-border-subtle); gap: 8px; }
.kv:last-child { border-bottom: none; }
`;

const BLUEPRINTS: StoreToolBlueprint[] = [
  {
    id: 'dev.madselkie.unit-converter',
    name: 'Unit Converter',
    shortName: 'Units',
    version: '1.0.0',
    description:
      'Bidirectional converter for length, mass, temperature, data storage, time, and speed.',
    category: 'utilities',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 7h16M7 4l-3 3 3 3M20 17H4m13-3 3 3-3 3"/></svg>',
    window: { defaultWidth: 520, defaultHeight: 400, minWidth: 380, minHeight: 300 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <select id="cat" aria-label="Unit Category"></select>
    <button id="swap" type="button">Swap</button>
    <button id="copy" type="button">Copy Result</button>
    <span id="msg" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <div class="grid-2">
      <div class="card">
        <div class="muted" style="margin-bottom:6px">From</div>
        <div style="display:flex;gap:6px">
          <input id="valA" type="number" step="any" value="1" style="flex:1" />
          <select id="unitA"></select>
        </div>
      </div>
      <div class="card">
        <div class="muted" style="margin-bottom:6px">To</div>
        <div style="display:flex;gap:6px">
          <input id="valB" type="number" step="any" style="flex:1" />
          <select id="unitB"></select>
        </div>
      </div>
    </div>
    <div class="card" id="allWrap"></div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const UNITS = {
  Length: {
    base: 'm',
    items: { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 }
  },
  Mass: {
    base: 'kg',
    items: { kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.0283495231 }
  },
  Temperature: {
    custom: true,
    units: ['C', 'F', 'K']
  },
  Data: {
    base: 'B',
    items: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }
  },
  Time: {
    base: 's',
    items: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400 }
  },
  Speed: {
    base: 'm/s',
    items: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 0.514444 }
  }
};

const catEl = document.getElementById('cat');
const unitA = document.getElementById('unitA');
const unitB = document.getElementById('unitB');
const valA = document.getElementById('valA');
const valB = document.getElementById('valB');
const allWrap = document.getElementById('allWrap');
const msg = document.getElementById('msg');

for (const name of Object.keys(UNITS)) {
  const opt = document.createElement('option');
  opt.value = name;
  opt.textContent = name;
  catEl.appendChild(opt);
}

function fmt(n) {
  if (!Number.isFinite(n)) return '';
  return String(Number(n.toPrecision(10)));
}

function convertValue(category, amount, from, to) {
  if (!Number.isFinite(amount)) return NaN;
  const spec = UNITS[category];
  if (spec.custom) {
    let c = amount;
    if (from === 'F') c = (amount - 32) * (5 / 9);
    else if (from === 'K') c = amount - 273.15;
    if (to === 'C') return c;
    if (to === 'F') return c * (9 / 5) + 32;
    return c + 273.15;
  }
  const inBase = amount * spec.items[from];
  return inBase / spec.items[to];
}

function populateUnits() {
  const spec = UNITS[catEl.value];
  const keys = spec.custom ? spec.units : Object.keys(spec.items);
  unitA.innerHTML = '';
  unitB.innerHTML = '';
  for (const k of keys) {
    unitA.add(new Option(k, k));
    unitB.add(new Option(k, k));
  }
  unitB.selectedIndex = Math.min(1, keys.length - 1);
  recalc('A');
}

function renderEquivalents(category, amount, from) {
  const spec = UNITS[category];
  const keys = spec.custom ? spec.units : Object.keys(spec.items);
  allWrap.innerHTML = '';
  for (const k of keys) {
    const row = document.createElement('div');
    row.className = 'kv';
    const left = document.createElement('span');
    left.className = 'muted';
    left.textContent = k;
    const right = document.createElement('span');
    right.className = 'mono';
    right.textContent = fmt(convertValue(category, amount, from, k));
    row.append(left, right);
    allWrap.appendChild(row);
  }
}

function recalc(source) {
  const cat = catEl.value;
  if (source === 'A') {
    const num = Number(valA.value);
    valB.value = fmt(convertValue(cat, num, unitA.value, unitB.value));
    renderEquivalents(cat, num, unitA.value);
  } else {
    const num = Number(valB.value);
    valA.value = fmt(convertValue(cat, num, unitB.value, unitA.value));
    renderEquivalents(cat, Number(valA.value), unitA.value);
  }
}

catEl.addEventListener('change', populateUnits);
valA.addEventListener('input', () => recalc('A'));
valB.addEventListener('input', () => recalc('B'));
unitA.addEventListener('change', () => recalc('A'));
unitB.addEventListener('change', () => recalc('A'));
document.getElementById('swap').addEventListener('click', () => {
  const tmp = unitA.value;
  unitA.value = unitB.value;
  unitB.value = tmp;
  recalc('A');
});
document.getElementById('copy').addEventListener('click', async () => {
  const text = valB.value + ' ' + unitB.value;
  try { await Toolbox.clipboard.writeText(text); } catch {}
  msg.textContent = 'Copied ' + text;
});

populateUnits();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.color-workbench',
    name: 'Color Workbench',
    shortName: 'Colors',
    version: '1.0.0',
    description:
      'Convert HEX, RGB, and HSL values, inspect WCAG contrast ratios, and generate monochrome ramps.',
    category: 'development',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/></svg>',
    window: { defaultWidth: 540, defaultHeight: 440, minWidth: 400, minHeight: 320 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <input id="picker" type="color" value="#1f2328" style="width:36px;padding:2px" />
    <input id="hex" value="#1f2328" class="mono" style="width:110px" />
    <button id="copyHex" type="button">Copy HEX</button>
    <button id="copyRgb" type="button">Copy RGB</button>
    <span id="msg" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <div id="swatch" style="height:64px;border-radius:6px;border:1px solid var(--tb-border);display:flex;align-items:center;justify-content:center;font-weight:600" class="mono"></div>
    <div class="card" id="values"></div>
    <div class="card">
      <div class="muted" style="margin-bottom:6px">Luminance Ramp</div>
      <div id="ramp" style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px"></div>
    </div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const picker = document.getElementById('picker');
const hexEl = document.getElementById('hex');
const swatch = document.getElementById('swatch');
const values = document.getElementById('values');
const ramp = document.getElementById('ramp');
const msg = document.getElementById('msg');

let current = { r: 31, g: 35, b: 40 };

function parseHex(str) {
  const m = str.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(m)) {
    return {
      r: parseInt(m[0] + m[0], 16),
      g: parseInt(m[1] + m[1], 16),
      b: parseInt(m[2] + m[2], 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(m)) {
    return {
      r: parseInt(m.slice(0, 2), 16),
      g: parseInt(m.slice(2, 4), 16),
      b: parseInt(m.slice(4, 6), 16),
    };
  }
  return null;
}

function toHex({ r, g, b }) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function toHsl({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function luminance({ r, g, b }) {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function render() {
  const hex = toHex(current);
  const hsl = toHsl(current);
  const lum = luminance(current);
  const onWhite = (1.05) / (lum + 0.05);
  const onBlack = (lum + 0.05) / 0.05;

  picker.value = hex;
  hexEl.value = hex;
  swatch.style.background = hex;
  swatch.style.color = onBlack > onWhite ? '#111111' : '#ffffff';
  swatch.textContent = hex.toUpperCase();

  const rows = [
    ['HEX', hex.toUpperCase()],
    ['RGB', 'rgb(' + current.r + ', ' + current.g + ', ' + current.b + ')'],
    ['HSL', 'hsl(' + hsl.h + ', ' + hsl.s + '%, ' + hsl.l + '%)'],
    ['Contrast vs #FFFFFF', onWhite.toFixed(2) + ':1 (' + (onWhite >= 4.5 ? 'AA' : 'Fail') + ')'],
    ['Contrast vs #000000', onBlack.toFixed(2) + ':1 (' + (onBlack >= 4.5 ? 'AA' : 'Fail') + ')'],
  ];
  values.innerHTML = '';
  for (const [k, v] of rows) {
    const div = document.createElement('div');
    div.className = 'kv';
    const left = document.createElement('span');
    left.className = 'muted';
    left.textContent = k;
    const right = document.createElement('span');
    right.className = 'mono';
    right.textContent = v;
    div.append(left, right);
    values.appendChild(div);
  }

  ramp.innerHTML = '';
  for (const step of [0.15, 0.3, 0.45, 0.65, 0.8, 0.92]) {
    const mixed = {
      r: Math.round(current.r * step + 255 * (1 - step)),
      g: Math.round(current.g * step + 255 * (1 - step)),
      b: Math.round(current.b * step + 255 * (1 - step)),
    };
    const hx = toHex(mixed);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.style.height = '40px';
    tile.style.background = hx;
    tile.title = hx;
    tile.addEventListener('click', () => { current = mixed; render(); });
    ramp.appendChild(tile);
  }
}

picker.addEventListener('input', () => {
  const parsed = parseHex(picker.value);
  if (parsed) { current = parsed; render(); }
});
hexEl.addEventListener('input', () => {
  const parsed = parseHex(hexEl.value);
  if (parsed) { current = parsed; render(); }
});
document.getElementById('copyHex').addEventListener('click', async () => {
  const txt = toHex(current);
  try { await Toolbox.clipboard.writeText(txt); } catch {}
  msg.textContent = 'Copied ' + txt;
});
document.getElementById('copyRgb').addEventListener('click', async () => {
  const txt = 'rgb(' + current.r + ', ' + current.g + ', ' + current.b + ')';
  try { await Toolbox.clipboard.writeText(txt); } catch {}
  msg.textContent = 'Copied RGB';
});

render();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.regex-tester',
    name: 'Regex Tester',
    shortName: 'Regex',
    version: '1.0.0',
    description:
      'Test regular expressions with flags, inline match highlighting, and capture group inspection.',
    category: 'development',
    permissions: [],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 17 19 7M9 5v4M7 7h4M15 15v4m-2-2h4"/></svg>',
    window: { defaultWidth: 620, defaultHeight: 460, minWidth: 420, minHeight: 340 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <span class="mono muted">/</span>
    <input id="pattern" value="([a-z0-9_.-]+)@([a-z0-9.-]+)" style="flex:1" class="mono" placeholder="Pattern" />
    <span class="mono muted">/</span>
    <input id="flags" value="gi" style="width:56px" class="mono" placeholder="flags" />
    <span id="status" class="muted"></span>
  </div>
  <div class="tb-body">
    <textarea id="sample" rows="5" placeholder="Sample text...">Contact team@toolbox.local or hello@madselkie.dev for store releases.</textarea>
    <div class="card">
      <div class="muted" style="margin-bottom:6px">Highlighted Matches</div>
      <div id="preview" class="mono" style="white-space:pre-wrap;line-height:1.6"></div>
    </div>
    <div class="card" id="groups"></div>
  </div>
</div>`,
      css:
        BASE_CSS +
        `mark { background: var(--tb-accent); color: var(--tb-accent-fg); padding: 1px 3px; border-radius: 3px; }`,
      js: `const patternEl = document.getElementById('pattern');
const flagsEl = document.getElementById('flags');
const sampleEl = document.getElementById('sample');
const previewEl = document.getElementById('preview');
const groupsEl = document.getElementById('groups');
const statusEl = document.getElementById('status');

function evaluate() {
  const pat = patternEl.value;
  const rawFlags = flagsEl.value.replace(/[^gimsuyd]/g, '');
  const text = sampleEl.value;
  previewEl.innerHTML = '';
  groupsEl.innerHTML = '';
  if (!pat) {
    previewEl.textContent = text;
    statusEl.textContent = '0 matches';
    return;
  }

  let re;
  try {
    const safeFlags = rawFlags.includes('g') ? rawFlags : rawFlags + 'g';
    re = new RegExp(pat, safeFlags);
  } catch (err) {
    statusEl.textContent = err.message || 'Invalid pattern';
    previewEl.textContent = text;
    return;
  }

  const matches = [];
  let cursor = 0;
  let m;
  let guard = 0;
  while ((m = re.exec(text)) !== null && guard < 250) {
    guard++;
    if (m.index > cursor) {
      previewEl.appendChild(document.createTextNode(text.slice(cursor, m.index)));
    }
    const mark = document.createElement('mark');
    mark.textContent = m[0] || '(empty)';
    previewEl.appendChild(mark);
    cursor = m.index + m[0].length;
    matches.push({ index: m.index, full: m[0], groups: m.slice(1) });
    if (m[0].length === 0) {
      re.lastIndex++;
    }
  }
  if (cursor < text.length) {
    previewEl.appendChild(document.createTextNode(text.slice(cursor)));
  }

  statusEl.textContent = matches.length + (matches.length === 1 ? ' match' : ' matches');
  if (matches.length === 0) {
    groupsEl.textContent = 'No matches captured.';
    return;
  }
  for (let i = 0; i < matches.length; i++) {
    const item = matches[i];
    const row = document.createElement('div');
    row.className = 'kv';
    const left = document.createElement('span');
    left.className = 'mono';
    left.textContent = '#' + (i + 1) + ' @' + item.index + ': ' + JSON.stringify(item.full);
    const right = document.createElement('span');
    right.className = 'muted mono';
    right.textContent = item.groups.length ? 'groups=' + JSON.stringify(item.groups) : 'no groups';
    row.append(left, right);
    groupsEl.appendChild(row);
  }
}

patternEl.addEventListener('input', evaluate);
flagsEl.addEventListener('input', evaluate);
sampleEl.addEventListener('input', evaluate);
evaluate();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.jwt-decoder',
    name: 'JWT Decoder',
    shortName: 'JWT',
    version: '1.0.0',
    description:
      'Decode JSON Web Token headers and claims cleanly, with readable timestamp inspection.',
    category: 'development',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 10h8M8 14h5"/></svg>',
    window: { defaultWidth: 620, defaultHeight: 480, minWidth: 420, minHeight: 340 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button id="sample" type="button">Load Sample Token</button>
    <button id="copyPayload" type="button">Copy Payload</button>
    <span id="msg" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <textarea id="token" rows="3" placeholder="Paste eyJ... JWT string"></textarea>
    <div id="claims" class="card"></div>
    <div class="grid-2" style="flex:1;min-height:160px">
      <div class="card" style="display:flex;flex-direction:column">
        <div class="muted" style="margin-bottom:6px">Header</div>
        <pre id="header" class="mono" style="margin:0;overflow:auto;font-size:12px"></pre>
      </div>
      <div class="card" style="display:flex;flex-direction:column">
        <div class="muted" style="margin-bottom:6px">Payload</div>
        <pre id="payload" class="mono" style="margin:0;overflow:auto;font-size:12px"></pre>
      </div>
    </div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const tokenEl = document.getElementById('token');
const headerEl = document.getElementById('header');
const payloadEl = document.getElementById('payload');
const claimsEl = document.getElementById('claims');
const msg = document.getElementById('msg');

const SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzAxIiwibmFtZSI6Im1hZHNlbGtpZSIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxOTAwMDAwMDAwfQ.signature_placeholder';
let lastPayloadText = '';

function b64UrlDecode(segment) {
  let b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function decode() {
  const raw = tokenEl.value.trim();
  claimsEl.innerHTML = '';
  if (!raw) {
    headerEl.textContent = '';
    payloadEl.textContent = '';
    msg.textContent = 'Paste a JWT';
    return;
  }
  const parts = raw.split('.');
  if (parts.length < 2) {
    headerEl.textContent = '';
    payloadEl.textContent = '';
    msg.textContent = 'Invalid JWT structure';
    return;
  }
  try {
    const hdr = JSON.parse(b64UrlDecode(parts[0]));
    const pay = JSON.parse(b64UrlDecode(parts[1]));
    headerEl.textContent = JSON.stringify(hdr, null, 2);
    lastPayloadText = JSON.stringify(pay, null, 2);
    payloadEl.textContent = lastPayloadText;

    const rows = [
      ['Algorithm', String(hdr.alg || 'none')],
      ['Subject', pay.sub != null ? String(pay.sub) : 'N/A'],
    ];
    for (const k of ['iat', 'nbf', 'exp']) {
      if (typeof pay[k] === 'number') {
        const dt = new Date(pay[k] * 1000).toISOString();
        const extra = k === 'exp' ? (pay[k] * 1000 < Date.now() ? ' (expired)' : ' (active)') : '';
        rows.push([k.toUpperCase(), dt + extra]);
      }
    }
    for (const [k, v] of rows) {
      const div = document.createElement('div');
      div.className = 'kv';
      const l = document.createElement('span');
      l.className = 'muted';
      l.textContent = k;
      const r = document.createElement('span');
      r.className = 'mono';
      r.textContent = v;
      div.append(l, r);
      claimsEl.appendChild(div);
    }
    msg.textContent = 'Decoded ' + parts.length + ' segments';
  } catch (err) {
    msg.textContent = 'Decode error: ' + (err.message || 'Malformed Base64/JSON');
  }
}

document.getElementById('sample').addEventListener('click', () => {
  tokenEl.value = SAMPLE;
  decode();
});
document.getElementById('copyPayload').addEventListener('click', async () => {
  if (!lastPayloadText) return;
  try { await Toolbox.clipboard.writeText(lastPayloadText); } catch {}
  msg.textContent = 'Copied payload JSON';
});
tokenEl.addEventListener('input', decode);
tokenEl.value = SAMPLE;
decode();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.hash-encoder',
    name: 'Hash & Codec Lab',
    shortName: 'Hashes',
    version: '1.0.0',
    description:
      'Compute SHA-1/SHA-256/SHA-384/SHA-512 cryptographic digests and Base64 or URL encodings.',
    category: 'utilities',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/></svg>',
    window: { defaultWidth: 620, defaultHeight: 460, minWidth: 420, minHeight: 340 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button id="b64Enc" type="button">Base64 Encode</button>
    <button id="b64Dec" type="button">Base64 Decode</button>
    <button id="urlEnc" type="button">URL Encode</button>
    <button id="urlDec" type="button">URL Decode</button>
    <span id="msg" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <textarea id="input" rows="5" placeholder="Enter text...">Toolbox Rebirth</textarea>
    <div class="card" id="hashes"></div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const inputEl = document.getElementById('input');
const hashesEl = document.getElementById('hashes');
const msg = document.getElementById('msg');

async function computeHashes() {
  const bytes = new TextEncoder().encode(inputEl.value);
  const algos = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];
  hashesEl.innerHTML = '';
  for (const algo of algos) {
    const row = document.createElement('div');
    row.className = 'kv';
    const label = document.createElement('span');
    label.className = 'muted';
    label.textContent = algo;
    const val = document.createElement('span');
    val.className = 'mono';
    val.style.wordBreak = 'break-all';
    val.style.textAlign = 'right';
    try {
      const buf = await crypto.subtle.digest(algo, bytes);
      const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
      val.textContent = hex;
    } catch {
      val.textContent = 'Unavailable';
    }
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      try { await Toolbox.clipboard.writeText(val.textContent || ''); } catch {}
      msg.textContent = 'Copied ' + algo;
    });
    row.append(label, val, copyBtn);
    hashesEl.appendChild(row);
  }
}

document.getElementById('b64Enc').addEventListener('click', () => {
  const bytes = new TextEncoder().encode(inputEl.value);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  inputEl.value = btoa(bin);
  void computeHashes();
});
document.getElementById('b64Dec').addEventListener('click', () => {
  try {
    const bin = atob(inputEl.value.trim());
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    inputEl.value = new TextDecoder().decode(bytes);
    msg.textContent = 'Decoded Base64';
    void computeHashes();
  } catch {
    msg.textContent = 'Invalid Base64 input';
  }
});
document.getElementById('urlEnc').addEventListener('click', () => {
  inputEl.value = encodeURIComponent(inputEl.value);
  void computeHashes();
});
document.getElementById('urlDec').addEventListener('click', () => {
  try {
    inputEl.value = decodeURIComponent(inputEl.value);
    void computeHashes();
  } catch {
    msg.textContent = 'Invalid URL encoding';
  }
});

inputEl.addEventListener('input', () => void computeHashes());
void computeHashes();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.password-generator',
    name: 'Passphrase & Key Generator',
    shortName: 'Passwords',
    version: '1.0.0',
    description:
      'Generate cryptographically random passwords with configurable length, character classes, and entropy bits.',
    category: 'utilities',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    window: { defaultWidth: 500, defaultHeight: 380, minWidth: 380, minHeight: 300 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button id="gen" class="primary" type="button">Generate</button>
    <button id="copy" type="button">Copy</button>
    <span id="entropy" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <input id="out" class="mono" readonly style="height:40px;font-size:15px;padding:0 12px" />
    <div class="card">
      <div class="kv">
        <span>Length: <strong id="lenLabel">20</strong></span>
        <input id="len" type="range" min="8" max="64" value="20" style="width:200px" />
      </div>
      <div class="kv"><span>Uppercase (A-Z)</span><input id="up" type="checkbox" checked /></div>
      <div class="kv"><span>Lowercase (a-z)</span><input id="lo" type="checkbox" checked /></div>
      <div class="kv"><span>Digits (0-9)</span><input id="num" type="checkbox" checked /></div>
      <div class="kv"><span>Symbols (!@#$...)</span><input id="sym" type="checkbox" checked /></div>
    </div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const lenEl = document.getElementById('len');
const lenLabel = document.getElementById('lenLabel');
const outEl = document.getElementById('out');
const entropyEl = document.getElementById('entropy');
const up = document.getElementById('up');
const lo = document.getElementById('lo');
const num = document.getElementById('num');
const sym = document.getElementById('sym');

function build() {
  let pool = '';
  if (up.checked) pool += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (lo.checked) pool += 'abcdefghijklmnopqrstuvwxyz';
  if (num.checked) pool += '0123456789';
  if (sym.checked) pool += '!@#$%^&*()-_=+[]{}';
  if (!pool) pool = 'abcdefghijklmnopqrstuvwxyz';

  const length = Number(lenEl.value);
  lenLabel.textContent = String(length);
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let res = '';
  for (let i = 0; i < length; i++) {
    res += pool[bytes[i] % pool.length];
  }
  outEl.value = res;
  const bits = Math.round(length * Math.log2(pool.length));
  entropyEl.textContent = bits + ' bits entropy';
}

lenEl.addEventListener('input', build);
for (const c of [up, lo, num, sym]) c.addEventListener('change', build);
document.getElementById('gen').addEventListener('click', build);
document.getElementById('copy').addEventListener('click', async () => {
  try { await Toolbox.clipboard.writeText(outEl.value); } catch {}
  entropyEl.textContent = 'Copied to clipboard';
});

build();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.text-diff',
    name: 'Text Diff',
    shortName: 'Diff',
    version: '1.0.0',
    description:
      'Compare two blocks of text line-by-line and inspect added, removed, and unchanged lines.',
    category: 'productivity',
    permissions: [],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/><path d="M5 9h4M15 9h4M15 13h4"/></svg>',
    window: { defaultWidth: 680, defaultHeight: 500, minWidth: 460, minHeight: 340 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button id="compare" class="primary" type="button">Compare</button>
    <button id="swap" type="button">Swap</button>
    <span id="summary" class="muted" style="margin-left:auto"></span>
  </div>
  <div class="tb-body">
    <div class="grid-2" style="height:170px">
      <textarea id="left" placeholder="Original text...">alpha
beta
gamma
delta</textarea>
      <textarea id="right" placeholder="Modified text...">alpha
beta updated
gamma
epsilon</textarea>
    </div>
    <div class="card mono" id="diff" style="flex:1;overflow:auto;font-size:12px;line-height:1.55"></div>
  </div>
</div>`,
      css:
        BASE_CSS +
        `.d-row { padding: 2px 6px; white-space: pre-wrap; border-radius: 3px; }
.d-add { background: rgba(128,128,128,0.16); font-weight: 600; }
.d-del { opacity: 0.65; text-decoration: line-through; }`,
      js: `const leftEl = document.getElementById('left');
const rightEl = document.getElementById('right');
const diffEl = document.getElementById('diff');
const summaryEl = document.getElementById('summary');

function lcsDiff(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ kind: 'same', line: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: 'del', line: a[i] }); i++; }
    else { out.push({ kind: 'add', line: b[j] }); j++; }
  }
  while (i < m) out.push({ kind: 'del', line: a[i++] });
  while (j < n) out.push({ kind: 'add', line: b[j++] });
  return out;
}

function runDiff() {
  const a = leftEl.value.split(/\\r?\\n/);
  const b = rightEl.value.split(/\\r?\\n/);
  const ops = lcsDiff(a, b);
  diffEl.innerHTML = '';
  let added = 0, removed = 0;
  for (const op of ops) {
    const div = document.createElement('div');
    div.className = 'd-row ' + (op.kind === 'add' ? 'd-add' : op.kind === 'del' ? 'd-del' : '');
    const prefix = op.kind === 'add' ? '+ ' : op.kind === 'del' ? '- ' : '  ';
    div.textContent = prefix + op.line;
    diffEl.appendChild(div);
    if (op.kind === 'add') added++;
    if (op.kind === 'del') removed++;
  }
  summaryEl.textContent = '+' + added + ' / -' + removed + ' lines';
}

document.getElementById('compare').addEventListener('click', runDiff);
document.getElementById('swap').addEventListener('click', () => {
  const tmp = leftEl.value;
  leftEl.value = rightEl.value;
  rightEl.value = tmp;
  runDiff();
});
leftEl.addEventListener('input', runDiff);
rightEl.addEventListener('input', runDiff);
runDiff();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.cron-parser',
    name: 'Cron Inspector',
    shortName: 'Cron',
    version: '1.0.0',
    description:
      'Validate 5-field crontab expressions, explain each field, and preview the next 5 execution timestamps.',
    category: 'development',
    permissions: [],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
    window: { defaultWidth: 540, defaultHeight: 420, minWidth: 380, minHeight: 300 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <input id="expr" value="0 9 * * 1-5" class="mono" style="flex:1" placeholder="* * * * *" />
    <button data-ex="*/15 * * * *" type="button">Every 15m</button>
    <button data-ex="0 9 * * 1-5" type="button">Weekdays 9am</button>
    <button data-ex="0 0 1 * *" type="button">Monthly</button>
  </div>
  <div class="tb-body">
    <div id="fields" class="card"></div>
    <div class="card">
      <div class="muted" style="margin-bottom:6px">Next 5 Runs (Local Time)</div>
      <div id="runs"></div>
    </div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const exprEl = document.getElementById('expr');
const fieldsEl = document.getElementById('fields');
const runsEl = document.getElementById('runs');

function expandField(token, min, max) {
  const set = new Set();
  for (const part of token.split(',')) {
    const [rangePart, stepStr] = part.split('/');
    const step = stepStr ? Math.max(1, Number(stepStr)) : 1;
    if (!Number.isFinite(step) || step <= 0) return null;
    if (rangePart === '*') {
      for (let v = min; v <= max; v += step) set.add(v);
    } else if (rangePart.includes('-')) {
      const [aStr, bStr] = rangePart.split('-');
      const a = Number(aStr), b = Number(bStr);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) return null;
      for (let v = a; v <= b; v += step) set.add(v);
    } else {
      const v = Number(rangePart);
      if (!Number.isInteger(v) || v < min || v > max) return null;
      if (stepStr) {
        for (let k = v; k <= max; k += step) set.add(k);
      } else {
        set.add(v);
      }
    }
  }
  return set;
}

function inspect() {
  const parts = exprEl.value.trim().split(/\\s+/);
  fieldsEl.innerHTML = '';
  runsEl.innerHTML = '';
  if (parts.length !== 5) {
    fieldsEl.textContent = 'Expected 5 space-separated fields: minute hour dom month dow';
    return;
  }
  const defs = [
    ['Minute', parts[0], 0, 59],
    ['Hour', parts[1], 0, 23],
    ['Day of Month', parts[2], 1, 31],
    ['Month', parts[3], 1, 12],
    ['Day of Week', parts[4], 0, 6],
  ];
  const parsed = defs.map(([name, tok, min, max]) => ({
    name,
    tok,
    set: expandField(tok, min, max),
  }));
  for (const item of parsed) {
    const row = document.createElement('div');
    row.className = 'kv';
    const l = document.createElement('span');
    l.className = 'muted';
    l.textContent = item.name;
    const r = document.createElement('span');
    r.className = 'mono';
    r.textContent = item.set ? item.tok + ' (' + item.set.size + ' matched)' : 'Invalid: ' + item.tok;
    row.append(l, r);
    fieldsEl.appendChild(row);
  }
  if (parsed.some((p) => !p.set)) return;

  const [mSet, hSet, domSet, monSet, dowSet] = parsed.map((p) => p.set);
  const found = [];
  const cursor = new Date();
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  for (let iter = 0; iter < 525600 && found.length < 5; iter++) {
    if (
      mSet.has(cursor.getMinutes()) &&
      hSet.has(cursor.getHours()) &&
      domSet.has(cursor.getDate()) &&
      monSet.has(cursor.getMonth() + 1) &&
      dowSet.has(cursor.getDay())
    ) {
      found.push(cursor.toLocaleString());
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  for (const ts of found) {
    const row = document.createElement('div');
    row.className = 'kv mono';
    row.textContent = ts;
    runsEl.appendChild(row);
  }
  if (found.length === 0) {
    runsEl.textContent = 'No occurrence in the next 365 days.';
  }
}

exprEl.addEventListener('input', inspect);
for (const btn of document.querySelectorAll('[data-ex]')) {
  btn.addEventListener('click', () => {
    exprEl.value = btn.getAttribute('data-ex') || '';
    inspect();
  });
}
inspect();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.focus-timer',
    name: 'Focus Timer',
    shortName: 'Timer',
    version: '1.0.0',
    description:
      'Minimal focus countdown and stopwatch with completion alerts.',
    category: 'productivity',
    permissions: ['notifications'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="13" r="7"/><path d="M9 3h6M12 10v4M12 6v-3"/></svg>',
    window: { defaultWidth: 420, defaultHeight: 340, minWidth: 320, minHeight: 260 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button data-min="25" type="button">25m Focus</button>
    <button data-min="5" type="button">5m Break</button>
    <button data-min="0" type="button">Stopwatch</button>
    <span id="mode" class="muted" style="margin-left:auto">Countdown</span>
  </div>
  <div class="tb-body" style="align-items:center;justify-content:center;gap:16px">
    <div id="clock" class="mono" style="font-size:48px;font-weight:600;letter-spacing:-0.02em">25:00</div>
    <div style="display:flex;gap:8px">
      <button id="toggle" class="primary" type="button">Start</button>
      <button id="reset" type="button">Reset</button>
    </div>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const clockEl = document.getElementById('clock');
const modeEl = document.getElementById('mode');
const toggleBtn = document.getElementById('toggle');
const resetBtn = document.getElementById('reset');

let isStopwatch = false;
let durationSec = 25 * 60;
let remainingSec = 25 * 60;
let elapsedSec = 0;
let timerId = null;

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function render() {
  clockEl.textContent = formatTime(isStopwatch ? elapsedSec : remainingSec);
  toggleBtn.textContent = timerId ? 'Pause' : 'Start';
}

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  render();
}

function startTimer() {
  if (timerId !== null) return;
  timerId = setInterval(() => {
    if (isStopwatch) {
      elapsedSec++;
    } else if (remainingSec > 0) {
      remainingSec--;
      if (remainingSec === 0) {
        stopTimer();
        try {
          void Toolbox.notifications.send({ title: 'Focus Timer', body: 'Session complete.' });
        } catch {}
      }
    }
    render();
  }, 1000);
  render();
}

toggleBtn.addEventListener('click', () => {
  if (timerId) stopTimer();
  else startTimer();
});

resetBtn.addEventListener('click', () => {
  stopTimer();
  remainingSec = durationSec;
  elapsedSec = 0;
  render();
});

for (const btn of document.querySelectorAll('[data-min]')) {
  btn.addEventListener('click', () => {
    stopTimer();
    const mins = Number(btn.getAttribute('data-min'));
    if (mins === 0) {
      isStopwatch = true;
      elapsedSec = 0;
      modeEl.textContent = 'Stopwatch';
    } else {
      isStopwatch = false;
      durationSec = mins * 60;
      remainingSec = durationSec;
      modeEl.textContent = 'Countdown';
    }
    render();
  });
}

Toolbox.lifecycle.onSuspend(() => stopTimer());
render();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.word-studio',
    name: 'Word & Text Studio',
    shortName: 'Words',
    version: '1.0.0',
    description:
      'Analyze words, characters, sentences, reading time, and transform casing or whitespace.',
    category: 'productivity',
    permissions: ['clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 6h16M4 10h10M4 14h16M4 18h8"/></svg>',
    window: { defaultWidth: 620, defaultHeight: 460, minWidth: 420, minHeight: 320 },
    notes: 'Ported by madselkie for Toolbox Store.',
    source: {
      html: `<div class="tb-tool">
  <div class="tb-bar">
    <button data-xf="upper" type="button">UPPER</button>
    <button data-xf="lower" type="button">lower</button>
    <button data-xf="title" type="button">Title Case</button>
    <button data-xf="trim" type="button">Clean Lines</button>
    <button id="copy" type="button">Copy</button>
  </div>
  <div class="tb-body">
    <div id="stats" class="card" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center"></div>
    <textarea id="text" style="flex:1;font-family:var(--tb-font-sans)" placeholder="Type or paste text to inspect...">Toolbox Rebirth replaces monolithic utilities with independent sandboxed applications.</textarea>
  </div>
</div>`,
      css: BASE_CSS,
      js: `const textEl = document.getElementById('text');
const statsEl = document.getElementById('stats');

function updateStats() {
  const txt = textEl.value;
  const trimmed = txt.trim();
  const words = trimmed ? trimmed.split(/\\s+/).length : 0;
  const chars = txt.length;
  const noSpaces = txt.replace(/\\s/g, '').length;
  const mins = Math.max(1, Math.ceil(words / 200));

  const metrics = [
    ['Words', String(words)],
    ['Characters', String(chars)],
    ['No Spaces', String(noSpaces)],
    ['Read Time', words ? mins + ' min' : '0 min'],
  ];
  statsEl.innerHTML = '';
  for (const [label, value] of metrics) {
    const box = document.createElement('div');
    const v = document.createElement('div');
    v.className = 'mono';
    v.style.fontSize = '16px';
    v.style.fontWeight = '600';
    v.textContent = value;
    const l = document.createElement('div');
    l.className = 'muted';
    l.textContent = label;
    box.append(v, l);
    statsEl.appendChild(box);
  }
}

for (const btn of document.querySelectorAll('[data-xf]')) {
  btn.addEventListener('click', () => {
    const kind = btn.getAttribute('data-xf');
    const v = textEl.value;
    if (kind === 'upper') textEl.value = v.toUpperCase();
    else if (kind === 'lower') textEl.value = v.toLowerCase();
    else if (kind === 'title') {
      textEl.value = v.replace(/\\b\\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
    } else if (kind === 'trim') {
      textEl.value = v
        .split(/\\r?\\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\\n');
    }
    updateStats();
  });
}

document.getElementById('copy').addEventListener('click', async () => {
  try { await Toolbox.clipboard.writeText(textEl.value); } catch {}
});

textEl.addEventListener('input', updateStats);
updateStats();
Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'dev.madselkie.study',
    name: 'Study',
    shortName: 'Study',
    version: '2.0.0',
    description:
      'Original Toolbox Study suite: adaptive learning sessions, Software Engineering curriculum, live AI tutor, notes extraction, multiple-choice quizzes, and progress analytics.',
    category: 'productivity',
    permissions: ['storage', 'network', 'clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7.5 12 4l9 3.5-9 3.5z"/><path d="M7 9.3v4.4c0 1.4 2.2 2.8 5 2.8s5-1.4 5-2.8V9.3"/><path d="M21 7.5v5"/></svg>',
    window: { defaultWidth: 1020, defaultHeight: 680, minWidth: 640, minHeight: 440 },
    notes: 'Imported directly from Toolbox main (js/tools/study.js + curriculum + AI tutor).',
    entry: 'rebirth-store:study',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.container-builder',
    name: 'Container Builder',
    shortName: 'Containers',
    version: '2.0.0',
    description:
      '3D shipping container and modular cabin planner with parts library, snapping layout, live material & logistics pricing, and printable quotations.',
    category: 'productivity',
    permissions: ['storage', 'clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7l9-4 9 4v10l-9 4-9-4V7z"/><path d="M12 3v18M3 7l9 4 9-4"/></svg>',
    window: { defaultWidth: 1120, defaultHeight: 700, minWidth: 720, minHeight: 480 },
    notes: 'Imported directly from Toolbox main (js/tools/container-planner.js + Three.js 3D site).',
    entry: 'rebirth-store:container-planner',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.notes',
    name: 'Notes',
    shortName: 'Notes',
    version: '2.0.0',
    description:
      'Three-pane Markdown notebook with folders, tags, pinned notes, task progress tracking, trash recovery, and Supabase cloud sync.',
    category: 'productivity',
    permissions: ['storage', 'network', 'clipboard:write'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/></svg>',
    window: { defaultWidth: 960, defaultHeight: 640, minWidth: 600, minHeight: 420 },
    notes: 'Imported directly from Toolbox main (js/tools/notes.js).',
    entry: 'rebirth-store:notes',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.mail',
    name: 'Mail',
    shortName: 'Mail',
    version: '2.0.0',
    description:
      'Connected multi-account email client with OAuth/IMAP setup, threads, search, compose, attachments, and server-side mail routing.',
    category: 'communication',
    permissions: ['storage', 'network', 'notifications'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    window: { defaultWidth: 1040, defaultHeight: 680, minWidth: 640, minHeight: 440 },
    notes: 'Imported directly from Toolbox main (js/tools/mail.js + /api/mail/*).',
    entry: 'rebirth-store:mail',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.mind',
    name: 'Mind',
    shortName: 'Mind',
    version: '2.0.0',
    description:
      'Personal Knowledge Graph & Mind Palace with spatial rooms, entities, typed relationships, interactive map view, and recall.',
    category: 'productivity',
    permissions: ['storage', 'network'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M6.8 7.2 9.8 10M17.2 7.2 14.2 10M6.8 16.8 9.8 14M17.2 16.8 14.2 14"/></svg>',
    window: { defaultWidth: 1020, defaultHeight: 680, minWidth: 640, minHeight: 440 },
    notes: 'Imported directly from Toolbox main (js/tools/mind.js).',
    entry: 'rebirth-store:mind',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.device-comparisons',
    name: 'Device Comparisons',
    shortName: 'Devices',
    version: '2.0.0',
    description:
      'Side-by-side smartphone, laptop, and hardware specification comparisons backed by the Toolbox device specs catalog.',
    category: 'utilities',
    permissions: ['storage', 'network'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/><path d="M6.5 17h1M16.5 17h1"/></svg>',
    window: { defaultWidth: 1040, defaultHeight: 660, minWidth: 640, minHeight: 420 },
    notes: 'Imported directly from Toolbox main (js/tools/tech-device-comparisons.js + /api/device-specs).',
    entry: 'rebirth-store:tech-device-comparisons',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
  {
    id: 'dev.madselkie.video-editor',
    name: 'Video Editor',
    shortName: 'Video',
    version: '2.0.0',
    description:
      'Browser-native multi-track timeline video editor with trimming, audio mixing, filters, and FFmpeg WebAssembly export.',
    category: 'media',
    permissions: ['storage'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="5" width="14" height="14" rx="2"/><path d="m16.5 10 5-3v10l-5-3"/></svg>',
    window: { defaultWidth: 1100, defaultHeight: 680, minWidth: 700, minHeight: 460 },
    notes: 'Imported directly from Toolbox main (js/tools/video-editor.js + FFmpeg).',
    entry: 'rebirth-store:video-editor',
    source: { html: '<div id="legacy-placeholder"></div>', css: '', js: '' },
  },
];

export function createMadselkieStoreListings(): MarketplaceListing[] {
  const ts = Date.UTC(2026, 3, 1);
  const dateStr = '2026-04-01';
  return BLUEPRINTS.map((bp) => {
    const manifest = validateAppManifest(
      {
        schemaVersion: 1,
        id: bp.id,
        name: bp.name,
        shortName: bp.shortName,
        version: bp.version,
        description: bp.description,
        class: 'community',
        category: bp.category,
        developer: MADSELKIE_DEV,
        icon: { kind: 'svg', svg: bp.svgIcon },
        runtime: { mode: 'sandbox-iframe', entry: bp.entry || 'index.html', minSdkVersion: '1.0.0' },
        window: { ...bp.window, resizable: true, maximizable: true },
        permissions: bp.permissions,
        ...(bp.permissions.includes('network')
          ? {
              networkAllowlist: [
                'https://ssoruyruzbvgyondxlgj.supabase.co',
                'https://toolbox-signaling.onrender.com',
              ],
            }
          : {}),
      },
      { allowSystem: false },
    );
    const source = validateAppSource(bp.source);
    return {
      appId: manifest.id,
      manifest,
      source,
      pricing: { model: 'free' },
      downloads: 0,
      publishedAt: ts,
      updatedAt: ts,
      reviews: [],
      reports: [],
      changelog: [{ version: bp.version, date: dateStr, summary: bp.notes }],
    };
  });
}
