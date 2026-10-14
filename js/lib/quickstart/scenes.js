/* ============================================================
   TOOLBOX — Quick start: the animated scenes

   Each chapter shows a small, faithful drawing of the real interface
   (480 × 360, scaled to fit its stage) and plays what you would do in
   it, step by step, on a loop: the pointer moves and taps, menus open,
   text types, results arrive.

   One clock per scene. Every move is written as waypoints on that
   clock ([time in ms, state]) and becomes a Web Animation of transform
   or opacity only (the bar that folds in the Assistant scene also
   clips, as the real one does), so it all runs on the compositor.
   Positions are measured from the drawing itself ("at": the pointer
   lands on the real button, wherever the layout puts it). Scenes that
   are off screen are paused; with reduced motion each scene shows one
   still frame that tells its story.

     sceneHtml(id, ctx)             the drawing
     playScene(stage, id)           start it; returns { pause, play, stop }
     demoHtml(tool, guide)          a tool guide's in → tool → out
   ============================================================ */

import { icon } from '../icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const W = 480;                                   // every scene is drawn at 480 × 360
const EASE = 'cubic-bezier(.32, .72, 0, 1)';     // the house curve: quick start, long settle, no overshoot
const STEP = 'steps(1, end)';
// The same beats in every scene.
const MOVE = 640;    // the pointer travelling to its next target
const SHOW = 420;    // something appearing
const TAP = 180;     // a press
const TYPE = 60;     // per character

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- small drawing parts ---------------- */

const CURSOR = `<span class="qs-cursor" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="currentColor" stroke="var(--surface)" stroke-width="1.4" stroke-linejoin="round"/></svg></span><span class="qs-tap" aria-hidden="true"></span>`;
const CURSOR_TIP = [4.6, 2.8];
const typed = (text, cls = '') => `<span class="qs-typed ${cls}" data-type="${esc(text)}"><span class="qs-caret"></span></span>`;
const keycap = (k, cls = '') => `<kbd class="qs-kc ${cls}"><b>${esc(k)}</b></kbd>`;
const fileIco = (ext) => `<span class="qs-fi k-${ext}">${ext === 'folder' ? icon('folder') : ext.toUpperCase()}</span>`;
// A menu row; the one the pointer will choose has a highlight that lights when it gets there.
const menuRow = (r) => (r === '-' ? '<hr>' : `<span class="${r[2] || ''}">${r[2] === 'qs-hl' ? '<em class="qs-hlbg"></em>' : ''}${icon(r[0])}<span>${r[1]}</span></span>`);

/* ---------------- the drawings ---------------- */

export function sceneHtml(id, ctx = {}) {
  const tiles = (ctx.tools || []).slice(0, 8);
  switch (id) {
    case 'welcome':
      return `<div class="qs-sc qs-sc-welcome">
        <div class="qs-home">
          <div class="qs-topbar"><span class="qs-logo">${icon('grid')}<b>Toolbox</b></span><span class="qs-nav"><i class="is-on">Home</i><i>Tools</i><i>Files</i></span></div>
          <small class="qs-eyebrow">Everything runs in your browser</small>
          <strong class="qs-hero">What do you need to do?</strong>
          <div class="qs-sbox">${icon('search')}<span>Describe the job, not the tool</span></div>
          <div class="qs-tiles">${tiles.map((t, i) => `<span class="qs-tile${i === 1 ? ' qs-pick' : ''}">${i === 1 ? '<em class="qs-tile-hl"></em>' : ''}<span class="qs-tile-ico">${t.icon || icon('grid')}</span><small>${esc(t.name)}</small></span>`).join('')}</div>
        </div>
        <div class="qs-toolwin"><div class="qs-toolwin-head"><span class="qs-tile-ico">${tiles[1]?.icon || icon('grid')}</span><span><b>${esc(tiles[1]?.name || 'A tool')}</b><small>${esc(tiles[1]?.description || 'Ready to use')}</small></span></div>
          <div class="qs-toolwin-body"><i></i><i></i><i class="short"></i></div></div>
        ${CURSOR}
      </div>`;
    case 'find':
      return `<div class="qs-sc qs-sc-find">
        <small class="qs-eyebrow">Everything runs in your browser</small>
        <strong class="qs-hero">What do you need to do?</strong>
        <div class="qs-sbox qs-sbox-live">${icon('search')}${typed('count words')}<span class="qs-go">${icon('arrow-right')}</span></div>
        <svg class="qs-wires" viewBox="0 0 480 360" aria-hidden="true">${[[240, 150, 240, 182], [150, 150, 96, 222], [190, 150, 170, 262], [300, 150, 330, 224], [350, 150, 404, 266]].map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`).join('')}</svg>
        <span class="qs-hit is-top" style="left:182px;top:172px">${icon('file')}<span>Word Counter</span></span>
        <span class="qs-hit" style="left:44px;top:212px">${icon('grid')}<span>List Tools</span></span>
        <span class="qs-hit" style="left:118px;top:252px">${icon('file')}<span>Scribe</span></span>
        <span class="qs-hit" style="left:276px;top:214px">${icon('chart')}<span>Number to Words</span></span>
        <span class="qs-hit" style="left:352px;top:256px">${icon('bookmark')}<span>Dictionary</span></span>
        <div class="qs-toolwin qs-wc"><div class="qs-toolwin-head"><span class="qs-tile-ico">${icon('file')}</span><span><b>Word Counter</b><small>Words, characters and reading time</small></span></div>
          <div class="qs-wc-stats"><span><b>248</b><small>Words</small></span><span><b>1,402</b><small>Characters</small></span><span><b>14</b><small>Sentences</small></span><span><b>1 min</b><small>Reading</small></span></div>
          <div class="qs-toolwin-body"><i></i><i></i><i class="short"></i></div></div>
        ${CURSOR}
      </div>`;
    case 'files': {
      const item = (cls, ext, name) => `<span class="qs-item ${cls}">${fileIco(ext)}<small>${name}</small></span>`;
      const menu = (cls, rows) => `<div class="qs-menu ${cls}">${rows.map(menuRow).join('')}</div>`;
      return `<div class="qs-sc qs-sc-files">
        <div class="qs-win">
          <div class="qs-files-head"><b>Files</b><span class="qs-btn">${icon('folder-plus')}New folder</span><span class="qs-btn is-ink">${icon('arrow-up')}Upload</span></div>
          <div class="qs-files-tools"><span class="qs-seg"><i class="is-on">Offline</i><i>Online</i></span><span class="qs-crumb">Files ${icon('chevron-right')} <b>Home</b></span></div>
          <div class="qs-grid">
            ${item('f-photos', 'folder', 'Photos')}${item('f-inv', 'zip', 'Invoices.zip')}${item('', 'pdf', 'Report.pdf')}${item('', 'xlsx', 'Budget.xlsx')}${item('', 'docx', 'Brief.docx')}
            ${item('', 'mp3', 'Song.mp3')}${item('f-sunset', 'jpg', 'Sunset.jpg')}${item('f-pzip', 'zip', 'Photos.zip')}${item('f-invdir', 'folder', 'Invoices')}
          </div>
          <div class="qs-files-foot">Double-click to open, Space to preview, right-click for more</div>
        </div>
        <span class="qs-drag">${fileIco('jpg')}<small>Sunset.jpg</small></span>
        ${menu('m-compress', [['eye', 'Open'], ['pencil', 'Rename'], ['copy', 'Copy'], '-', ['collapse', 'Compress', 'qs-hl'], ['download', 'Download as ZIP'], ['info', 'Get info'], '-', ['trash', 'Delete folder', 'is-red']])}
        ${menu('m-extract', [['eye', 'Open'], ['eye', 'Quick Look'], '-', ['collapse', 'Extract here', 'qs-hl'], ['download', 'Download'], ['info', 'Get info']])}
        <div class="qs-peek"><div class="qs-pic"></div><small>Sunset.jpg</small></div>
        ${CURSOR}
      </div>`;
    }
    case 'viewer':
      return `<div class="qs-sc qs-sc-viewer">
        <div class="qs-win qs-fv">
          <div class="qs-fv-bar">${icon('arrow-left')}<span class="qs-fv-title"><b>Sunset.jpg</b><small>JPG image · 2.4 MB · 4000 × 3000</small></span>
            <span class="qs-fv-menus"><i>File</i><i class="v-edit">Edit</i><i>Tools</i><i>View</i></span></div>
          <div class="qs-fv-body">
            <div class="qs-fv-stage"><div class="qs-pic"><i class="qs-pic-warm"></i><i class="qs-pic-grey"></i></div></div>
            <aside class="qs-fv-side">
              <div class="qs-specs"><b>Details</b>${[['Name', 'Sunset.jpg'], ['Kind', 'JPG image'], ['Size', '2.4 MB'], ['Dimensions', '4000 × 3000']].map(([k, v]) => `<span><small>${k}</small>${v}</span>`).join('')}</div>
              <div class="qs-filters"><b>Colour filters</b>
                <div class="qs-presets">${[['Original', ''], ['Warm', 'warm'], ['Greyscale', 'grey'], ['Vivid', 'vivid']].map(([n, k]) => `<span class="p-${k || 'none'}"><i class="qs-sw qs-sw-${k || 'none'}"></i><small>${n}</small></span>`).join('')}<span class="qs-ring"></span></div>
                ${['Brightness', 'Contrast', 'Saturation'].map((n) => `<div class="qs-slider s-${n.toLowerCase()}"><small>${n}</small><span class="qs-track"><i class="qs-knob"></i></span></div>`).join('')}
                <div class="qs-fbtns"><span class="qs-btn">Reset</span><span class="qs-btn">Save as copy</span><span class="qs-btn is-ink v-save">Save</span></div>
              </div>
            </aside>
          </div>
        </div>
        <div class="qs-menu m-edit">${[['copy', 'Copy image'], '-', ['sun', 'Filters…', 'qs-hl'], ['collapse', 'Compress…'], ['swap', 'Convert…'], ['maximize', 'Resize…'], ['grid', 'Crop…'], ['file', 'Make PDF…']].map(menuRow).join('')}</div>
        <div class="qs-toast">${icon('check')}Saved to Files</div>
        ${CURSOR}
      </div>`;
    case 'edit':
      return `<div class="qs-sc qs-sc-edit">
        <div class="qs-win qs-fv">
          <div class="qs-fv-bar">${icon('arrow-left')}<span class="qs-fv-title"><b>Agreement.pdf</b><small>PDF · 3 pages</small></span>
            <span class="qs-pill"><i class="p-view">View only</i><i class="p-edited">Edited</i></span><span class="qs-btn is-ink v-save">${icon('save')}Save</span></div>
          <div class="qs-fv-body qs-pdf">
            <div class="qs-page">
              <b class="qs-page-h">Service agreement</b>
              <p>This agreement is between Northwind Studio and the client named below.</p>
              <p class="qs-line">Payment is due within <span class="qs-word"><span class="w-old">30</span><span class="w-sel"></span>${typed('14', 'w-new')}</span> days of the invoice.</p>
              <p>Either side may end it with one month’s written notice.</p>
              <i></i><i></i><i class="short"></i>
            </div>
          </div>
        </div>
        <div class="qs-keys-over">${keycap('Ctrl')}<em>+</em>${keycap('S', 'k-s')}</div>
        <div class="qs-toast">${icon('check')}Saved · Agreement.pdf</div>
        ${CURSOR}
      </div>`;
    case 'assistant':
      return `<div class="qs-sc qs-sc-assistant">
        <div class="qs-win qs-docpage">
          <b class="qs-page-h">Project brief</b>
          <p>The new website goes live in spring. Drafts of every page are due on 1 March; the final report follows on 14 March.</p>
          <p>Budget: £12,000, of which £3,000 is held back for testing.</p>
          <i></i><i></i><i class="short"></i>
        </div>
        <div class="qs-keys-over k-open">${keycap('Ctrl')}<em>+</em>${keycap('K', 'k-k')}</div>
        <div class="qs-ast">
          <div class="qs-ans"><small>When is the draft due?</small><span class="qs-ans-text">Drafts are due on <b>1 March</b>; the final report on 14 March.</span>
            <span class="qs-think"><span class="qs-glyph"><i></i></span>Thinking</span></div>
          <div class="qs-abar"><span class="qs-abar-glow"><i></i></span><span class="qs-abar-mark">${icon('assistant')}</span><span class="qs-abar-words">${typed('When is the draft due?')}<span class="qs-ph">Ask about this page…</span><span class="qs-send">${icon('arrow-up')}</span><span class="qs-ax">${icon('x')}</span></span></div>
        </div>
        <span class="qs-afab">${icon('assistant')}</span>
        ${CURSOR}
      </div>`;
    case 'together':
      return `<div class="qs-sc qs-sc-together">
        <div class="qs-chain">${[['image', 'Sunset.jpg', 'In Files'], ['collapse', 'Compress', 'Picture viewer'], ['file', 'Make PDF', 'Picture viewer'], ['folder', 'Save to Files', 'Documents']].map(([ic, n, s], i) => `<span class="qs-node n${i}"><span class="qs-node-box">${icon(ic)}<i class="qs-node-on">${icon(ic)}</i><i class="qs-node-spin"></i></span><b>${n}</b><small>${s}</small></span>`).join('<span class="qs-link"></span>')}</div>
        <div class="qs-carry">${[['jpg', 'Sunset.jpg', '2.4 MB'], ['webp', 'Sunset.webp', '210 KB'], ['pdf', 'Sunset.pdf', '230 KB'], ['pdf', 'Saved', 'Documents']].map(([e, n, s], i) => `<span class="qs-carry-v c${i}">${fileIco(e)}<span><b>${n}</b><small>${s}</small></span></span>`).join('')}</div>
        <div class="qs-menu qs-domore"><small>Do more with Sunset.webp</small>${[['file', 'Make PDF', 'qs-hl'], ['maximize', 'Resize'], ['swap', 'Convert']].map(menuRow).join('')}</div>
        ${CURSOR}
      </div>`;
    case 'music': {
      const songs = [['Morning Light', 'Ada Lane', 'a'], ['Slow Tide', 'The Harbours', 'b'], ['City Rain', 'Mira Okafor', 'c']];
      return `<div class="qs-sc qs-sc-music">
        <div class="qs-win qs-mus">
          <div class="qs-mus-head"><span class="qs-tile-ico">${icon('play')}</span><b>Music</b><span class="qs-seg"><i class="is-on">YouTube Music</i><i>Spotify</i></span></div>
          <div class="qs-sbox">${icon('search')}<span>Search songs, albums, artists</span></div>
          <small class="qs-label">Your liked songs</small>
          <div class="qs-songs">${songs.map(([t, a, k], i) => `<span class="qs-song s${i}"><i class="qs-art art-${k}"></i><span><b>${t}</b><small>${a}</small></span><span class="qs-eq"><i></i><i></i><i></i></span><small class="qs-dur">3:${['42', '18', '55'][i]}</small></span>`).join('')}</div>
        </div>
        <div class="qs-win qs-other"><div class="qs-toolwin-head"><span class="qs-tile-ico">${icon('file')}</span><span><b>Notes</b><small>Working on something else</small></span></div><div class="qs-toolwin-body"><i></i><i></i><i class="short"></i><i></i></div></div>
        <div class="qs-player"><i class="qs-art art-b"></i><span><b>Slow Tide</b><small>The Harbours</small></span><span class="qs-pp">${icon('pause')}</span><span class="qs-prog"><i></i></span></div>
        <div class="qs-keys-over k-m">${keycap('Ctrl')}<em>+</em>${keycap('M', 'k-mm')}</div>
        ${CURSOR}
      </div>`;
    }
    case 'notes':
      return `<div class="qs-sc qs-sc-notes">
        <div class="qs-win qs-notes">
          <aside class="qs-n-side"><span class="is-on">${icon('file')}All notes</span><span>${icon('bookmark')}Pinned</span><small>Folders</small><span>${icon('folder')}Quick Notes</span><span>${icon('folder')}Personal</span><small>Tags</small><span class="t-ideas"># ideas</span><span class="t-home"># home</span></aside>
          <div class="qs-n-list"><div class="qs-n-listhead"><b>All notes</b><span class="qs-n-new">${icon('pencil')}</span></div>
            <span class="qs-n-card c-new"><b>Shopping</b><small>Just now · Milk, Bread</small></span>
            <span class="qs-n-card c-old"><b>Welcome to Notes</b><small>Everything you write is saved…</small></span></div>
          <div class="qs-n-ed">
            <div class="qs-n-tools"><i>H1</i><i>H2</i><i><b>B</b></i><i><em>I</em></i><i>${icon('check')}</i></div>
            <div class="qs-n-doc">
              <strong class="qs-n-title">${typed('Shopping')}</strong>
              <span class="qs-n-tag"># home</span>
              <span class="qs-check r1"><i class="qs-box"><b>${icon('check')}</b></i>${typed('Milk')}<s class="qs-strike"></s></span>
              <span class="qs-check r2"><i class="qs-box"><b>${icon('check')}</b></i>${typed('Bread')}</span>
              <span class="qs-n-hint">Type <code>[]</code> for a checklist, <code>#</code> for a heading</span>
            </div>
            <div class="qs-n-foot"><span>3 words</span><span class="qs-n-saved">${icon('check')}Saved on this device</span></div>
          </div>
        </div>
        ${CURSOR}
      </div>`;
    case 'learn':
      return `<div class="qs-sc qs-sc-learn">
        <div class="qs-tabsbar"><span class="t-tb">${icon('grid')}Toolbox</span><span class="t-kl is-on">${ctx.learnIcon || icon('bookmark')}KoreLearn</span></div>
        <div class="qs-win qs-kl">
          <div class="qs-course"><span class="qs-tile-ico">${ctx.learnIcon || icon('bookmark')}</span><span><b>Biology · Cell structure</b><small>Lesson 3 of 8</small></span><span class="qs-bar"><i></i></span></div>
          <div class="qs-quiz"><small>Practice question · WAEC style</small><b>Which part of the cell releases energy?</b>
            ${['Nucleus', 'Mitochondrion', 'Ribosome'].map((o, i) => `<span class="qs-opt o${i}"><i>${'ABC'[i]}</i>${o}${i === 1 ? `<em class="qs-opt-ok"></em><b class="qs-tick-ok">${icon('check')}</b>` : ''}</span>`).join('')}
            <span class="qs-why">Correct: the mitochondrion turns food into energy (ATP).</span></div>
          <div class="qs-plan">${icon('assistant')}<span>Today’s plan: 20 minutes · exam in 6 weeks</span></div>
        </div>
        ${CURSOR}
      </div>`;
    case 'keys':
      return `<div class="qs-sc qs-sc-keys">${[[['/'], 'Search for a tool', 'From any page'], [['Ctrl', 'K'], 'Ask the Assistant', 'About the page you are on'], [['?'], 'Open the guide', 'Inside a tool: its own guide'], [['Ctrl', 'M'], 'Open Music', 'A pop-up while something plays'], [['Space'], 'Quick Look', 'The selected file in Files'], [['←', '→'], 'Previous, next file', 'In the viewer']].map(([ks, a, b], i) => `<div class="qs-combo g${i}"><span class="qs-combo-keys">${ks.map((k, j) => keycap(k, `kk${j}`)).join('<em>+</em>')}</span><b>${a}</b><small>${b}</small></div>`).join('')}
        <div class="qs-slots">${Array.from({ length: 6 }, (_, i) => `<i class="d${i}"></i>`).join('')}</div></div>`;
    case 'ready':
      return `<div class="qs-sc qs-sc-ready"><span class="qs-done"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></span>${Array.from({ length: 14 }, (_, i) => `<i class="qs-spark" style="--i:${i}"></i>`).join('')}</div>`;
    default:
      return '';
  }
}

/** A tool's own demo: what goes in, the tool at work, what comes out. */
export const demoHtml = (tool, g) => `<div class="qs-sc-demo">
  <span class="qs-chip qs-in">${icon('file')}<span>${esc(g.demo.input)}</span></span>
  <span class="qs-flow f1"><i></i><i></i><i></i></span>
  <span class="qs-tool"><span class="qs-tool-ring"></span><span class="qs-tool-ico">${tool.icon || icon('grid')}</span><small>${esc(tool.name)}</small></span>
  <span class="qs-flow f2"><i></i><i></i><i></i></span>
  <span class="qs-chip qs-out">${icon('check')}<span>${esc(g.demo.output)}</span></span>
</div>`;

/* ---------------- the clock ---------------- */

/* A plan is a list of tracks: { sel, frames: [[ms, state, easing?], …], stagger? }.
   A state is { o, x, y, s, sx, sy, r, at, to, anchor, fit, clip }:
     o            opacity
     x, y, s, r   translate (px), scale, rotate (deg)
     at: sel      move so that `anchor` (px inside the element, default its centre)
                  lands on point `to` ([0..1, 0..1], default centre) of that element
     fit: sel     sit over that element, scaled to its width (an element growing out of it)
     clip         a clip-path, for the one bar that folds into a circle
   Between waypoints it eases on the house curve; a waypoint repeated at the same time is a cut. */

function cursor(steps, { from = [380, 320] } = {}) {
  // steps: [{ t, at, to?, tap?: 1 | 2 }]: the pointer arrives at `at` by time t, then presses.
  const frames = [[0, { x: from[0], y: from[1], o: 0 }], [Math.max(0, steps[0].t - MOVE - 300), { x: from[0], y: from[1], o: 0 }], [Math.max(0, steps[0].t - MOVE), { x: from[0], y: from[1], o: 1 }]];
  const taps = [[0, { o: 0, s: 0.4 }]];
  let free = steps[0].t - MOVE;
  for (const st of steps) {
    const p = { at: st.at, to: st.to, anchor: CURSOR_TIP };
    const leave = Math.max(free, st.t - MOVE);
    if (frames.length > 3) frames.push([leave, { ...frames.at(-1)[1] }]);
    frames.push([st.t, { ...p, o: 1 }]);
    let t = st.t;
    for (let n = 0; n < (st.tap || 0); n++) {
      frames.push([t + 40, { ...p, o: 1, s: 1 }], [t + 40 + TAP / 2, { ...p, o: 1, s: 0.84 }], [t + 40 + TAP, { ...p, o: 1, s: 1 }]);
      const tp = { at: st.at, to: st.to };
      taps.push([t + 40, { ...tp, o: 0, s: 0.4 }], [t + 41, { ...tp, o: 0.5, s: 0.4 }], [t + 40 + (st.tap > 1 ? TAP + 40 : 420), { ...tp, o: 0, s: 1.4 }]);
      t += TAP + 60;
    }
    free = t + 40;
  }
  return [{ sel: '.qs-cursor', frames }, { sel: '.qs-tap', frames: taps }];
}

/** Things arriving: hidden until `t`, then in on the house curve. */
const show = (sel, t, { y = 8, x = 0, s = 1, stagger = 0, hide = null } = {}) => ({
  sel, stagger,
  frames: [[0, { o: 0, x, y, s }], [t, { o: 0, x, y, s }], [t + SHOW, { o: 1, x: 0, y: 0, s: 1 }], ...(hide ? [[hide, { o: 1 }], [hide + 240, { o: 0 }]] : [])],
});
/** Something growing out of another element (a window opening from the thing tapped). */
const grow = (sel, from, t) => ({ sel, frames: [[0, { fit: from, o: 0 }], [t, { fit: from, o: 0 }], [t + 80, { fit: from, o: 1 }, 'linear'], [t + 560, { o: 1, x: 0, y: 0, s: 1 }]] });
const lit = (sel, t) => ({ sel, frames: [[0, { o: 0 }], [t - 120, { o: 0 }], [t, { o: 1 }]] });
const fade = (sel, frames) => ({ sel, frames: frames.map(([t, o]) => [t, { o }]) });
const press = (sel, t) => ({ sel, frames: [[0, { s: 1 }], [t, { s: 1 }], [t + TAP / 2, { s: 0.94 }], [t + TAP, { s: 1 }]] });
// A keycap pressed: its face goes down and comes back.
const key = (sel, t) => ({ sel: `${sel} > b`, frames: [[0, { y: 0 }], [t, { y: 0 }], [t + 90, { y: 2 }, STEP], [t + 260, { y: 0 }]] });

/* The story of each scene, on its own clock (ms). */
const PLANS = {
  welcome: { loop: 9000, poster: 4200, plan: () => [
    show('.qs-tile', 300, { y: 10, stagger: 60 }),
    ...cursor([{ t: 2400, at: '.qs-pick', tap: 1 }]),
    lit('.qs-pick .qs-tile-hl', 2400),
grow('.qs-toolwin', '.qs-pick', 2700),
    fade('.qs-toolwin > *', [[0, 0], [2900, 0], [3300, 1]]),
  ] },
  find: { loop: 10000, poster: 5400, plan: () => [
    { type: '.qs-sbox-live .qs-typed', at: 700 },
    fade('.qs-wires line', [[0, 0], [1600, 0], [2000, 1]]),
    show('.qs-hit.is-top', 1600, { y: -10, s: 0.92 }),
    show('.qs-hit:not(.is-top)', 1700, { y: -14, s: 0.92, stagger: 80 }),
    ...cursor([{ t: 3500, at: '.qs-hit.is-top', tap: 1 }]),
    grow('.qs-wc', '.qs-hit.is-top', 3800),
    fade('.qs-wc > *', [[0, 0], [4000, 0], [4400, 1]]),
    show('.qs-wc-stats > span', 4300, { y: 6, stagger: 70 }),
  ] },
  files: { loop: 12000, poster: 7600, plan: () => [
    // An upload: a picture dragged in from outside drops into its place.
    { sel: '.qs-drag', frames: [[0, { x: 150, y: -40, o: 0 }], [300, { x: 150, y: -40, o: 0 }], [500, { x: 150, y: -40, o: 1 }], [1500, { at: '.f-sunset', o: 1 }], [1700, { at: '.f-sunset', o: 0, s: 0.9 }]] },

    show('.f-sunset', 1600, { y: 0, s: 0.86 }),
    ...cursor([{ t: 1500, at: '.f-sunset' }, { t: 2900, at: '.f-photos', tap: 1 }, { t: 3900, at: '.m-compress .qs-hl' }, { t: 4100, at: '.m-compress .qs-hl', tap: 1 }, { t: 5600, at: '.f-inv', tap: 1 }, { t: 6500, at: '.m-extract .qs-hl', tap: 1 }, { t: 8300, at: '.f-sunset', tap: 2 }], { from: [470, 10] }),
    { sel: '.m-compress', frames: [[0, { at: '.f-photos', anchor: [4, 4], o: 0, y: -4 }], [3000, { at: '.f-photos', anchor: [4, 4], o: 0, y: -4 }], [3000 + 200, { at: '.f-photos', anchor: [4, 4], o: 1 }], [4300, { at: '.f-photos', anchor: [4, 4], o: 1 }], [4300 + 160, { at: '.f-photos', anchor: [4, 4], o: 0 }]] },
        lit('.m-compress .qs-hlbg', 3900),
lit('.m-extract .qs-hlbg', 6500),

    show('.f-pzip', 4500, { y: 0, s: 0.86 }),
    { sel: '.m-extract', frames: [[0, { at: '.f-inv', anchor: [4, 4], o: 0, y: -4 }], [5700, { at: '.f-inv', anchor: [4, 4], o: 0, y: -4 }], [5700 + 200, { at: '.f-inv', anchor: [4, 4], o: 1 }], [6700, { at: '.f-inv', anchor: [4, 4], o: 1 }], [6700 + 160, { at: '.f-inv', anchor: [4, 4], o: 0 }]] },
    show('.f-invdir', 6900, { y: 0, s: 0.86 }),
    grow('.qs-peek', '.f-sunset', 8800),
  ] },
  viewer: { loop: 11000, poster: 6400, plan: () => [
    ...cursor([{ t: 1000, at: '.v-edit', tap: 1 }, { t: 1900, at: '.m-edit .qs-hl', tap: 1 }, { t: 3300, at: '.p-warm', tap: 1 }, { t: 4500, at: '.p-grey', tap: 1 }, { t: 5700, at: '.s-contrast .qs-knob', tap: 0 }, { t: 6500, at: '.s-contrast .qs-track', to: [0.78, 0.5] }, { t: 7700, at: '.v-save', tap: 1 }]),
    lit('.m-edit .qs-hlbg', 1900),
{ sel: '.m-edit', frames: [[0, { o: 0, y: -4 }], [1100, { o: 0, y: -4 }], [1300, { o: 1, y: 0 }], [2100, { o: 1 }], [2260, { o: 0 }]] },
    fade('.qs-specs', [[0, 1], [2200, 1], [2400, 0]]),
    show('.qs-filters', 2300, { y: 0, x: 12 }),
    // Live: the picture itself changes as each preset is chosen.
    fade('.qs-pic-warm', [[0, 0], [3400, 0], [3800, 1], [4600, 1], [5000, 0]]),
    fade('.qs-pic-grey', [[0, 0], [4600, 0], [5000, 1]]),
    { sel: '.qs-ring', frames: [[0, { at: '.p-none .qs-sw' }], [3400, { at: '.p-none .qs-sw' }], [3800, { at: '.p-warm .qs-sw' }], [4600, { at: '.p-warm .qs-sw' }], [5000, { at: '.p-grey .qs-sw' }]] },
    { sel: '.s-contrast .qs-knob', frames: [[0, { x: 0 }], [5800, { x: 0 }], [6500, { at: '.s-contrast .qs-track', to: [0.78, 0.5] }]] },
    fade('.qs-pic', [[0, 1], [5800, 1], [6500, 0.86]]),
    show('.qs-toast', 7900, { y: 10, hide: 10000 }),
  ] },
  edit: { loop: 10500, poster: 6200, plan: () => [
    ...cursor([{ t: 1100, at: '.w-old', tap: 2 }, { t: 5600, at: '.qs-page-h', to: [0.9, 2.2] }]),
    fade('.w-sel', [[0, 0], [1500, 0], [1600, 1], [2000, 1], [2100, 0]]),
    fade('.w-old', [[0, 1], [2050, 1], [2060, 0]]),
    { type: '.w-new', at: 2200, speed: 220 },
    fade('.p-view', [[0, 1], [2200, 1], [2500, 0]]),
    fade('.p-edited', [[0, 0], [2200, 0], [2500, 1]]),
    show('.v-save', 2300, { y: 0, s: 0.9 }),
    show('.qs-keys-over', 3800, { y: 10, hide: 5300 }),
    key('.qs-keys-over .qs-kc:first-child', 4300), key('.qs-keys-over .k-s', 4500),
    show('.qs-toast', 4900, { y: 10, hide: 9800 }),
  ] },
  assistant: { loop: 12000, poster: 5600, plan: () => [
    show('.qs-keys-over', 200, { y: 10, hide: 1300 }),
    key('.qs-keys-over .qs-kc:first-child', 600), key('.qs-keys-over .k-k', 780),
    show('.qs-abar', 1100, { y: 18 }),
    fade('.qs-ph', [[0, 1], [1700, 1], [1701, 0]]),
    { type: '.qs-abar .qs-typed', at: 1700 },
    ...cursor([{ t: 3300, at: '.qs-send', tap: 1 }, { t: 6700, at: '.qs-docpage', to: [0.7, 0.25], tap: 1 }, { t: 9100, at: '.qs-afab', tap: 1 }], { from: [400, 330] }),
    fade('.qs-abar .qs-typed', [[0, 1], [3500, 1], [3700, 0]]),
    show('.qs-ans', 3600, { y: 16 }),
    fade('.qs-think', [[0, 1], [4700, 1], [4900, 0]]),
    fade('.qs-abar-glow', [[0, 0], [3600, 0], [3900, 0.55], [4700, 0.55], [5000, 0]]),
    { sel: '.qs-abar-glow > i', frames: [[0, { r: 0 }], [3600, { r: 0 }, 'linear'], [5000, { r: 300 }]] },
    show('.qs-ans-text', 4800, { y: 4 }),
    // A click elsewhere: the words go first, the answer card shrinks toward the corner and the bar
    // closes onto its circle as it travels there; the button takes over as it lands. Then back out.
    fade('.qs-abar-words', [[0, 1], [6800, 1], [6950, 0], [9300, 0], [9700, 1]]),
{ sel: '.qs-ans', frames: [[0, { o: 0, y: 16, s: 1 }], [3600, { o: 0, y: 16, s: 1 }], [3600 + SHOW, { o: 1, y: 0, s: 1 }], [6800, { o: 1, y: 0, s: 1 }], [7040, { o: 0, y: 26, s: 0.92 }], [9200, { o: 0, y: 16, s: 1 }], [9200 + SHOW, { o: 1, y: 0, s: 1 }]] },
{ sel: '.qs-abar', frames: [[0, { o: 0, y: 18 }], [1100, { o: 0, y: 18 }], [1100 + SHOW, { o: 1, x: 0, y: 0 }], [6800, { o: 1, x: 0, y: 0 }], [7100, { o: 1 }], [7240, { o: 0, at: '.qs-afab', anchor: [20, 20] }], [9200, { o: 0, at: '.qs-afab', anchor: [20, 20] }], [9260, { o: 1 }], [9640, { x: 0, y: 0 }]] },
{ sel: '.qs-abar', frames: [[0, { clip: 'inset(-30px round 50px)' }], [6800, { clip: 'inset(-30px round 50px)' }], [7240, { clip: 'inset(0px 336px 0px 0px round 20px)' }], [9200, { clip: 'inset(0px 336px 0px 0px round 20px)' }], [9640, { clip: 'inset(-30px round 50px)' }]] },
    { sel: '.qs-afab', frames: [[0, { o: 0 }], [6950, { o: 0 }], [7150, { o: 1 }], [9200, { o: 1 }], [9300, { o: 0 }]] },
  ] },
  together: { loop: 11000, poster: 6600, plan: () => {
    const hop = (t, n) => [[t, { at: `.n${n} .qs-node-box`, to: [0.5, 1.95] }]];
    return [
      show('.qs-node', 200, { y: 10, stagger: 90 }),
      { sel: '.qs-carry', frames: [[0, { at: '.n0 .qs-node-box', to: [0.5, 1.95], o: 0 }], [900, { at: '.n0 .qs-node-box', to: [0.5, 1.95], o: 0 }], [1200, { at: '.n0 .qs-node-box', to: [0.5, 1.95], o: 1 }], ...hop(2000, 0), ...hop(2700, 1), ...hop(4400, 1), ...hop(6600, 2), ...hop(7600, 2), ...hop(8400, 3)] },
      fade('.c0', [[0, 1], [2900, 1], [3200, 0]]), fade('.c1', [[0, 0], [2900, 0], [3200, 1], [6800, 1], [7100, 0]]),
      fade('.c2', [[0, 0], [6800, 0], [7100, 1], [8500, 1], [8800, 0]]), fade('.c3', [[0, 0], [8500, 0], [8800, 1]]),
      ...[1, 2, 3].map((n) => fade(`.n${n} .qs-node-on`, [[0, 0], [[2500, 6400, 8200][n - 1], 0], [[2700, 6600, 8400][n - 1], 1]])),
      ...[1, 2].map((n) => ({ sel: `.n${n} .qs-node-spin`, frames: [[0, { o: 0, r: 0 }], [[2700, 6600][n - 1], { o: 0, r: 0 }], [[2800, 6700][n - 1], { o: 1, r: 0 }, 'linear'], [[3200, 7100][n - 1], { o: 1, r: 420 }], [[3300, 7200][n - 1], { o: 0, r: 420 }]] })),
      { sel: '.qs-domore', frames: [[0, { at: '.n1 .qs-node-box', to: [0.5, 3.1], anchor: [70, 0], o: 0, y: 6 }], [4400, { at: '.n1 .qs-node-box', to: [0.5, 3.1], anchor: [70, 0], o: 0, y: 6 }], [4400 + SHOW, { at: '.n1 .qs-node-box', to: [0.5, 3.1], anchor: [70, 0], o: 1 }], [5900, { at: '.n1 .qs-node-box', to: [0.5, 3.1], anchor: [70, 0], o: 1 }], [6100, { at: '.n1 .qs-node-box', to: [0.5, 3.1], anchor: [70, 0], o: 0 }]] },
      ...cursor([{ t: 5600, at: '.qs-domore .qs-hl', tap: 1 }], { from: [420, 340] }),
    ];
  } },
  music: { loop: 12000, poster: 4600, plan: () => [
    ...cursor([{ t: 1300, at: '.s1', to: [0.3, 0.5], tap: 1 }, { t: 3500, at: '.qs-pp', tap: 1 }, { t: 4300, at: '.qs-pp', tap: 1 }], { from: [440, 40] }),
    fade('.qs-player', [[0, 0], [1500, 0], [1500 + SHOW, 1]]),
    fade('.s1 .qs-eq', [[0, 0], [1500, 0], [1700, 1]]),
    { sel: '.s1 .qs-eq i', stagger: 140, frames: [[0, { sy: 0.3 }], [1700, { sy: 0.3 }], [2000, { sy: 1 }], [2300, { sy: 0.45 }], [2600, { sy: 0.9 }], [2900, { sy: 0.35 }], [3200, { sy: 1 }], [3500, { sy: 0.5 }]] },
    { sel: '.qs-prog > i', frames: [[0, { sx: 0.02 }], [1700, { sx: 0.02 }, 'linear'], [11000, { sx: 0.6 }]] },
    // Somewhere else in Toolbox: Music goes, the player stays and folds into the corner.
    fade('.qs-mus', [[0, 1], [5600, 1], [6000, 0], [9500, 0], [9900, 1]]),
    show('.qs-other', 5700, { y: 10, hide: 9400 }),
    { sel: '.qs-player', frames: [[0, { y: 24 }], [1500, { y: 24 }], [1500 + SHOW, { x: 0, y: 0, s: 1 }], [5600, { x: 0, y: 0, s: 1 }], [6200, { x: 112, y: 10, s: 0.62 }], [9500, { x: 112, y: 10, s: 0.62 }], [10000, { x: 0, y: 0, s: 1 }]] },
    show('.qs-keys-over', 8200, { y: 10, hide: 9600 }),
    key('.qs-keys-over .qs-kc:first-child', 8700), key('.qs-keys-over .k-mm', 8880),
  ] },
  notes: { loop: 11000, poster: 7000, plan: () => [
    ...cursor([{ t: 800, at: '.qs-n-new', tap: 1 }, { t: 6400, at: '.r1 .qs-box', tap: 1 }], { from: [300, 330] }),
    show('.c-new', 1000, { y: -10 }),
    { sel: '.c-old', frames: [[0, { y: -46 }], [1000, { y: -46 }], [1000 + SHOW, { y: 0 }]] },
    fade('.qs-n-hint', [[0, 1], [1300, 1], [1500, 0]]),
    { type: '.qs-n-title .qs-typed', at: 1400 },
    show('.r1 .qs-box', 2300, { y: 0, s: 0.6 }),
    { type: '.r1 .qs-typed', at: 2500 },
    show('.r2 .qs-box', 3100, { y: 0, s: 0.6 }),
    { type: '.r2 .qs-typed', at: 3300 },
    show('.qs-n-tag', 4300, { y: 4 }),
    show('.t-home', 4500, { x: -6, y: 0 }),
    fade('.r1 .qs-box b', [[0, 0], [6500, 0], [6700, 1]]),
    { sel: '.r1 .qs-strike', frames: [[0, { sx: 0 }], [6550, { sx: 0 }], [6950, { sx: 1 }]] },
    show('.qs-n-saved', 7100, { y: 4 }),
  ] },
  learn: { loop: 11000, poster: 6200, plan: () => [
    show('.t-kl', 200, { x: -10, y: 0 }),
    show('.qs-kl', 500, { y: 12 }),
    { sel: '.qs-bar > i', frames: [[0, { sx: 0.25 }], [1000, { sx: 0.25 }], [2000, { sx: 0.375 }], [4800, { sx: 0.375 }], [5600, { sx: 0.5 }]] },
    show('.qs-opt', 1200, { y: 6, stagger: 90 }),
    ...cursor([{ t: 3400, at: '.o1', tap: 1 }], { from: [420, 340] }),
    fade('.qs-opt-ok', [[0, 0], [3600, 0], [3900, 1]]),
    show('.qs-tick-ok', 3700, { y: 0, s: 0.6 }),
    show('.qs-why', 4100, { y: 6 }),
    show('.qs-plan', 5600, { y: 8 }),
  ] },
  keys: { loop: 12000, poster: 2600, plan: () => {
    const tracks = [];
    for (let i = 0; i < 6; i++) {
      const t = i * 2000;
      tracks.push({ sel: `.g${i}`, frames: [[0, { o: i ? 0 : 1, y: 0 }], ...(i ? [[t, { o: 0, y: 10 }], [t + SHOW, { o: 1, y: 0 }]] : []), [t + 1700, { o: 1, y: 0 }], [t + 1940, { o: 0, y: -8 }]] });
      tracks.push(key(`.g${i} .kk0`, t + 600), key(`.g${i} .kk1`, t + 760));
      tracks.push({ sel: `.d${i}`, frames: [[0, { o: 0.25 }], [t, { o: 0.25 }], [t + 200, { o: 1 }], [t + 1800, { o: 1 }], [t + 2000, { o: 0.25 }]] });
    }
    return tracks;
  } },
  ready: { loop: 2600, once: true, poster: 2600, plan: () => [
    { sel: '.qs-done circle', frames: [[0, { o: 0, s: 0.7 }], [200, { o: 0, s: 0.7 }], [200 + 560, { o: 1, s: 1 }]] },
    { sel: '.qs-done path', frames: [[0, { o: 0, s: 0.6 }], [620, { o: 0, s: 0.6 }], [620 + 480, { o: 1, s: 1 }]] },
    { sel: '.qs-spark', each: (el) => { const a = Number(el.style.getPropertyValue('--i')) * 25.7; const rad = (a * Math.PI) / 180; return [[0, { o: 0, x: 0, y: 0, r: a }], [1000, { o: 1, x: 0, y: 0, r: a }], [2100, { o: 0, x: Math.cos(rad) * 130, y: Math.sin(rad) * 130, r: a + 180 }]]; } },
  ] },
  demo: { loop: 4800, poster: 3600, plan: () => [
    { sel: '.qs-in', frames: [[0, { o: 0, x: -16 }], [100, { o: 0, x: -16 }], [100 + SHOW, { o: 1, x: 0 }], [3800, { o: 1, x: 0 }], [4200, { o: 0, x: 0 }]] },
    { sel: '.f1 i', stagger: 120, frames: [[0, { o: 0.2 }], [700, { o: 0.2 }], [900, { o: 1 }], [1300, { o: 0.2 }]] },
    { sel: '.qs-tool-ring', frames: [[0, { o: 0, r: 0 }], [1300, { o: 0, r: 0 }], [1450, { o: 1, r: 0 }, 'linear'], [2600, { o: 1, r: 720 }], [2750, { o: 0, r: 720 }]] },
    { sel: '.f2 i', stagger: 120, frames: [[0, { o: 0.2 }], [2600, { o: 0.2 }], [2800, { o: 1 }], [3200, { o: 0.2 }]] },
    { sel: '.qs-out', frames: [[0, { o: 0, x: -12, s: 0.92 }], [3000, { o: 0, x: -12, s: 0.92 }], [3000 + SHOW, { o: 1, x: 0, s: 1 }], [4200, { o: 1, x: 0, s: 1 }], [4500, { o: 0, x: 0, s: 1 }]] },
  ] },
};
export const SCENES = Object.keys(PLANS).filter((k) => k !== 'demo');

/* ---------------- playing a scene ---------------- */

function transformOf(p, box, local) {
  let x = p.x || 0, y = p.y || 0, sx = p.sx ?? p.s ?? 1, sy = p.sy ?? p.s ?? 1;
  if (p.at) {
    const t = local(p.at);
    if (t) {
      const [fx, fy] = p.to || [0.5, 0.5];
      const [ax, ay] = p.anchor || [box.w / 2, box.h / 2];
      x += t.x + t.w * fx - (box.x + ax);
      y += t.y + t.h * fy - (box.y + ay);
    }
  }
  if (p.fit) {
    const t = local(p.fit);
    if (t) {
      x += t.x + t.w / 2 - (box.x + box.w / 2);
      y += t.y + t.h / 2 - (box.y + box.h / 2);
      sx = sy = t.w / box.w;
    }
  }
  return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${+sx.toFixed(4)}, ${+sy.toFixed(4)}) rotate(${p.r || 0}deg)`;
}
const MOVES = ['x', 'y', 's', 'sx', 'sy', 'r', 'at', 'fit'];

/** Typed text: one span per letter, ahead of the caret. */
function splitLetters(el) {
if (el.querySelector('.qs-ch')) return;
el.insertAdjacentHTML('afterbegin', [...(el.dataset.type || '')].map((c) => `<span class="qs-ch">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join(''));
}
/** The letters appear one by one and the caret rides after the last one. */
function typeFrames(el, at, speed, box, loop) {
const chars = [...el.querySelectorAll('.qs-ch')];
const caret = el.querySelector('.qs-caret');
const out = chars.map((c, i) => {
const t = Math.min(1, (at + i * speed) / loop);
return [c, [{ opacity: 0, offset: 0 }, { opacity: 0, offset: t }, { opacity: 1, offset: t }, { opacity: 1, offset: 1 }]];
});
if (caret) {
const cx = box(caret).x;
const frames = [{ transform: `translateX(${(box(el).x - cx).toFixed(2)}px)`, offset: 0, easing: STEP }];
chars.forEach((c, i) => { const b = box(c); frames.push({ transform: `translateX(${(b.x + b.w - cx).toFixed(2)}px)`, offset: Math.min(1, (at + i * speed) / loop), easing: STEP }); });
frames.push({ transform: frames.at(-1).transform, offset: 1 });
out.push([caret, frames]);
}
return out;
}
/** Plays a scene in its stage. The stage scales the 480-wide drawing to fit. */
export function playScene(stage, id) {
  const sc = stage?.querySelector('.qs-sc, .qs-sc-demo');
  const spec = PLANS[id];
  if (!sc || !spec || !sc.animate) return null;
  const fitScale = () => { if (sc.classList.contains('qs-sc')) sc.style.setProperty('--qs-k', String(stage.clientWidth / W || 1)); };
  fitScale();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fitScale) : null;
  ro?.observe(stage);

  const { loop } = spec;
  const origin = sc.getBoundingClientRect();
  const k = origin.width / (sc.offsetWidth || origin.width) || 1;
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - origin.left) / k, y: (r.top - origin.top) / k, w: r.width / k, h: r.height / k }; };
  const cache = new Map();
  const local = (sel) => { if (!cache.has(sel)) { const el = sc.querySelector(sel); cache.set(sel, el && box(el)); } return cache.get(sel); };

  const tracks = spec.plan();
// Letters first (they take their room in the layout), then measure everything while nothing has
// moved, then start it all in the same frame.
const typing = [];
for (const tr of tracks) if (tr.type) sc.querySelectorAll(tr.type).forEach((el) => { splitLetters(el); typing.push({ el, at: tr.at, speed: tr.speed || TYPE }); });
const plans = [];
for (const tr of tracks) {
if (tr.type) continue;
sc.querySelectorAll(tr.sel).forEach((el, i) => {
const b = box(el);
let frames = tr.each ? tr.each(el, i) : tr.frames;
if (tr.stagger && i) frames = frames.map(([t, p, e]) => [t ? Math.min(loop - 1, t + i * tr.stagger) : 0, p, e]);
// One animation per property, so each holds its own waypoints.
const props = { opacity: [], transform: [], clipPath: [] };
for (const [t, p, e] of frames) {
const offset = Math.min(1, Math.max(0, t / loop));
const easing = e || EASE;
if ('o' in p) props.opacity.push({ opacity: p.o, offset, easing });
if (MOVES.some((m) => m in p)) props.transform.push({ transform: transformOf(p, b, local), offset, easing });
if (p.clip) props.clipPath.push({ clipPath: p.clip, offset, easing });
}
for (const list of Object.values(props)) {
if (!list.length) continue;
if (list[0].offset > 0) list.unshift({ ...list[0], offset: 0 });
if (list.at(-1).offset < 1) list.push({ ...list.at(-1), offset: 1 });
for (let j = 1; j < list.length; j++) list[j].offset = Math.max(list[j].offset, list[j - 1].offset);
plans.push([el, list]);
}
});
}
const typed = typing.map(({ el, at, speed }) => typeFrames(el, at, speed, box, loop));
const opts = { duration: loop, iterations: spec.once ? 1 : Infinity, fill: spec.once ? 'both' : 'auto' };
const anims = [];
for (const [el, list] of plans) { try { anims.push(el.animate(list, opts)); } catch { /* a value this browser cannot animate: leave it still */ } }
for (const t of typed) for (const [el, list] of t) anims.push(el.animate(list, opts));
  // Each round starts from a clean frame: the scene fades out at the end of its loop and back in.
  if (!spec.once) anims.push(sc.animate([{ opacity: 0 }, { opacity: 1, offset: 300 / loop }, { opacity: 1, offset: 1 - 400 / loop }, { opacity: 0 }], { duration: loop, iterations: Infinity }));

  const all = () => [...anims, ...sc.getAnimations({ subtree: true }).filter((a) => !anims.includes(a))];
  if (reduced()) {
    // One still frame that tells the story.
    all().forEach((a) => { a.pause(); a.currentTime = Math.min(spec.poster ?? loop / 2, loop - 1); });
    sc.getAnimations().forEach((a) => { a.currentTime = loop / 2; });
    return { pause() {}, play() {}, stop() { ro?.disconnect(); } };
  }
  let paused = false;
  return {
    pause() { if (!paused) { paused = true; all().forEach((a) => a.pause()); } },
    play() { if (paused) { paused = false; all().forEach((a) => a.play()); } },
    stop() { ro?.disconnect(); anims.forEach((a) => a.cancel()); },
  };
}
