/* ============================================================
   TOOLBOX — Audio and video tools, live in the file viewer

   One edit per open file. Trim, speed and sound play on the file
   itself as they are chosen: the player keeps to the part kept, at
   the chosen speed and volume, with the fades. A bar under the
   player shows the part kept (and, for audio, its waveform) with a
   handle at each end. Save runs the whole edit once, in ffmpeg.wasm
   (its own worker, so the page stays smooth), with progress and
   Cancel. Making a GIF, saving the sound or converting give a new
   file instead, for the viewer's Save to… / Download tray.

     const ed = createMediaEditor({ media, bar, kind, name, size, onChange })
     ed.renderPanel(host, section, { batch, onSave, onExport })
     ed.state / ed.dirty / ed.reset() / ed.destroy()
     runPlan(blob, plan, { signal, onProgress })  → Blob
   ============================================================ */

import {
defaultState, trimmed, changes, isUnchanged, clock, parseClock, previewGain, peaks, SPEEDS, tooLarge, mimeFor,
} from './edit-plan.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The sections of the edit, and the new files that can be made, per kind. */
export const SECTIONS = {
  audio: [['trim', 'Trim'], ['sound', 'Volume'], ['speed', 'Speed']],
  video: [['trim', 'Trim'], ['size', 'Compress'], ['speed', 'Speed'], ['sound', 'Sound']],
};

const device = () => ({
  deviceMemory: typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined,
  touch: typeof matchMedia === 'function' && matchMedia('(hover: none)').matches,
});

/** Plain words when a job would not fit on this device (estimated from what it writes). */
export function sizeProblem(size, fraction = 1) { return tooLarge(size * Math.min(1, Math.max(0.05, fraction)), device()); }

/** Runs one planned job on a file. The file is mounted, not copied, so it never sits in memory twice. */
export async function runPlan(blob, plan, { signal, onProgress } = {}) {
  const { runFFmpeg, resetFFmpeg } = await import('./ffmpeg.js');
  const data = await runFFmpeg([{ name: plan.input, file: blob }], plan.args, plan.output, { signal, onProgress, duration: plan.length || null });
  // Phones: the engine's memory only grows; start fresh next time (the engine itself is cached).
  if (device().touch) resetFFmpeg();
  return new Blob([data], { type: mimeFor(plan.output) });
}

/** Duration of a file, read by the browser. */
export async function durationOf(blob, name = 'file') {
  const { probeDuration } = await import('./ffmpeg.js');
  return probeDuration(blob instanceof File ? blob : new File([blob], name, { type: blob.type || mimeFor(name) }));
}

export function createMediaEditor({ media, bar, kind, name = '', size = 0, onChange = () => {} }) {
  const state = defaultState(kind);
  let duration = Number.isFinite(media.duration) ? media.duration : null;
  let graph = null;          // Web Audio, only once the volume goes past 100% or fades are heard
  let raf = 0;
  let section = null;        // the section open in the panel, if any
  let panelHost = null;
  let destroyed = false;
  const listeners = [];
  const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); listeners.push(() => el.removeEventListener(ev, fn, opts)); };

  /* ---------- live preview on the player ---------- */

  const range = () => trimmed(state, duration);
  function applyGain() {
    const g = previewGain(media.currentTime, state, duration);
    if (g === 1 && !graph) { media.volume = 1; return; }
    if (!graph && g <= 1 && !/iP(hone|ad|od)/.test(navigator.userAgent)) { media.volume = Math.max(0, Math.min(1, g)); return; }
    if (!graph) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaElementSource(media);
        const gain = ctx.createGain();
        src.connect(gain).connect(ctx.destination);
        graph = { ctx, gain };
        media.volume = 1;
      } catch { media.volume = Math.max(0, Math.min(1, g)); return; }
    }
    if (graph.ctx.state === 'suspended') graph.ctx.resume().catch(() => {});
    graph.gain.gain.value = g;
  }
  function applyPreview() {
    media.playbackRate = Number(state.speed) || 1;
    if ('preservesPitch' in media) media.preservesPitch = true;
    media.muted = !!state.mute;
    applyGain();
    paintBar();
  }
  // While playing: keep to the part kept (looping it), shape the sound, move the playhead.
  const tick = () => {
    raf = 0;
    if (destroyed) return;
    const { start, end } = range();
    if (end != null && media.currentTime >= end - 0.02 && !media.paused) media.currentTime = start;
    applyGain();
    paintHead();
    if (!media.paused) raf = requestAnimationFrame(tick);
  };
  on(media, 'play', () => {
    const { start, end } = range();
    if (media.currentTime < start - 0.05 || (end != null && media.currentTime >= end - 0.05)) media.currentTime = start;
    if (graph?.ctx.state === 'suspended') graph.ctx.resume().catch(() => {});
    if (!raf) raf = requestAnimationFrame(tick);
  });
  on(media, 'seeked', () => { applyGain(); paintHead(); });
  on(media, 'loadedmetadata', () => { if (Number.isFinite(media.duration)) { duration = media.duration; paintBar(); } });
  on(media, 'durationchange', () => { if (Number.isFinite(media.duration)) { duration = media.duration; paintBar(); } });

  /* ---------- the bar under the player: the part kept, with a handle at each end ---------- */

  bar.innerHTML = `
    <div class="fv-trim" data-trim>
      ${kind === 'audio' ? '<canvas class="fv-trim-wave" aria-hidden="true"></canvas>' : ''}
      <span class="fv-trim-shade is-start" aria-hidden="true"></span><span class="fv-trim-shade is-end" aria-hidden="true"></span>
      <span class="fv-trim-sel" aria-hidden="true"></span>
      <span class="fv-trim-head" aria-hidden="true"></span>
      <button type="button" class="fv-trim-h is-start" data-h="start" role="slider" aria-label="Start of the part kept"></button>
      <button type="button" class="fv-trim-h is-end" data-h="end" role="slider" aria-label="End of the part kept"></button>
    </div>
    <div class="fv-trim-times"><span data-t="start"></span><span data-t="len"></span><span data-t="end"></span></div>`;
  const track = bar.querySelector('[data-trim]');
  const head = bar.querySelector('.fv-trim-head');
  let trackW = 0;
  const measure = () => { trackW = track.clientWidth; };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { measure(); paintHead(); drawWave(); }) : null;
  ro?.observe(track);

  function paintHead() {
    if (!duration) return;
    head.style.transform = `translateX(${(media.currentTime / duration) * (trackW || track.clientWidth)}px)`;
  }
    function paintBar() {
if (destroyed) return;
const showing = section === 'trim' || changes(kind, { ...defaultState(kind), start: state.start, end: state.end }, duration).length > 0;
    bar.hidden = !showing || !duration;
    if (bar.hidden) return;
    const { start, end } = range();
    const a = (start / duration) * 100, b = ((end ?? duration) / duration) * 100;
    track.style.setProperty('--a', `${a}%`);
    track.style.setProperty('--b', `${b}%`);
    const hs = track.querySelector('[data-h="start"]'), he = track.querySelector('[data-h="end"]');
    hs.setAttribute('aria-valuetext', clock(start)); he.setAttribute('aria-valuetext', clock(end ?? duration));
    for (const [handle, value] of [[hs, start], [he, end ?? duration]]) {
      handle.setAttribute('aria-valuemin', '0'); handle.setAttribute('aria-valuemax', String(duration));
      handle.setAttribute('aria-valuenow', String(value));
    }
    bar.querySelector('[data-t="start"]').textContent = clock(start);
    bar.querySelector('[data-t="end"]').textContent = clock(end ?? duration);
    bar.querySelector('[data-t="len"]').textContent = `${clock((end ?? duration) - start)} kept`;
    paintHead();
    syncInputs();
  }

  // Drag a handle (the picture follows it); tap the track to move the playhead.
  let drag = null;
  const timeAt = (x) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (duration || 0); };
  on(track, 'pointerdown', (e) => {
    if (!duration || e.button > 0) return;
    const h = e.target.closest('[data-h]')?.dataset.h;
    if (h) { drag = { h, paused: media.paused }; media.pause(); track.setPointerCapture?.(e.pointerId); track.classList.add('is-dragging'); e.preventDefault(); return; }
    const t = timeAt(e.clientX);
    const { start, end } = range();
    media.currentTime = Math.max(start, Math.min(t, (end ?? duration) - 0.05));
  });
  on(track, 'pointermove', (e) => {
    if (!drag) return;
    const t = timeAt(e.clientX);
    set(drag.h === 'start' ? { start: Math.min(t, (range().end ?? duration) - 0.1) } : { end: Math.max(t, range().start + 0.1) });
    media.currentTime = drag.h === 'start' ? range().start : Math.max(range().start, (range().end ?? duration) - 0.05);
  });
  const endDrag = () => {
    if (!drag) return;
    const was = drag; drag = null;
    track.classList.remove('is-dragging');
    media.currentTime = range().start;
    if (!was.paused) media.play().catch(() => {});
  };
  on(track, 'pointerup', endDrag);
  on(track, 'pointercancel', endDrag);
  on(track, 'keydown', (e) => {
    const h = e.target.closest('[data-h]')?.dataset.h;
    if (!h || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const { start, end } = range();
    const step = e.shiftKey ? 1 : 0.1;
    const now = h === 'start' ? start : (end ?? duration);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? duration : now + (e.key === 'ArrowRight' ? step : -step);
    set(h === 'start' ? { start: Math.min(Math.max(0, next), (end ?? duration) - 0.1) } : { end: Math.max(Math.min(duration, next), start + 0.1) });
    media.currentTime = h === 'start' ? range().start : Math.max(range().start, (range().end ?? duration) - 0.05);
  });

  // Audio: the waveform behind the bar, decoded small (8 kHz) so a long file stays light.
  let wave = null;
  async function loadWave(blob) {
    if (kind !== 'audio' || !blob || blob.size > 40 * 1024 * 1024 || !(duration > 0) || duration > 1800) return;
    try {
      const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const rate = 8000;
      const ctx = new Off(1, Math.max(1, Math.ceil(duration * rate)), rate);
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      if (destroyed) return;
      wave = peaks(buf.getChannelData(0), 600);
      drawWave();
    } catch { /* no waveform: the bar still works */ }
  }
  function drawWave() {
    const c = bar.querySelector('.fv-trim-wave');
    if (!c || !wave) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.fillStyle = getComputedStyle(c).color;
    const n = wave.length, bw = w / n;
    for (let i = 0; i < n; i++) { const v = Math.max(0.04, wave[i]) * (h - 4); g.fillRect(i * bw, (h - v) / 2, Math.max(1, bw - 0.6), v); }
  }

  /* ---------- the state ---------- */

  function set(patch) {
    Object.assign(state, patch);
    applyPreview();
    paintSummary();
    onChange(!isUnchanged(kind, state, duration));
  }
  function reset() {
    Object.assign(state, defaultState(kind));
    applyPreview();
    if (panelHost) renderPanel(panelHost, section, lastOpts);
    onChange(false);
  }

  /* ---------- the panel ---------- */

  let lastOpts = {};
  let busy = null;           // { ctrl } while a job runs
  function renderPanel(host, sec, opts = {}) {
    panelHost = host;
    lastOpts = opts;
    section = sec;
    const batch = (opts.batch || []).length > 1;
    const exportTool = ['gif', 'extract', 'convert'].includes(sec) ? sec : null;
    const tabs = !batch && !exportTool ? SECTIONS[kind] : [];
    const trimNote = kind === 'video'
      ? 'Drag the handles under the video. A plain trim is instant and keeps the quality; it starts at the nearest keyframe unless you choose an exact cut.'
      : 'Drag the handles under the waveform, or set the ends here while it plays.';
    const seg = (key, list) => `<div class="fv-seg" role="radiogroup" data-seg="${key}">${list.map(([v, l]) => `<button type="button" role="radio" data-v="${esc(v)}" aria-checked="false">${esc(l)}</button>`).join('')}</div>`;
    const slider = (key, label, min, max, step, unit) => `<label class="fv-filter-slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" data-k="${key}" aria-label="${label}"><output data-unit="${unit}"></output></label>`;
    const sections = {
      trim: `<div class="fv-mt-sec" data-sec="trim">
          <div class="fv-mt-ends">
            <label class="fv-mt-end"><span>Start</span><input type="text" inputmode="decimal" data-time="start" aria-label="Start time" autocomplete="off"><button type="button" class="btn btn-ghost btn-sm" data-here="start">Use playhead</button></label>
            <label class="fv-mt-end"><span>End</span><input type="text" inputmode="decimal" data-time="end" aria-label="End time" autocomplete="off"><button type="button" class="btn btn-ghost btn-sm" data-here="end">Use playhead</button></label>
          </div>
          ${kind === 'video' ? '<label class="fv-mt-check"><input type="checkbox" data-k="exact"><span>Exact cut (slower: the video is re-encoded)</span></label>' : ''}
          <p class="fv-filter-note">${trimNote}</p>
        </div>`,
      sound: `<div class="fv-mt-sec" data-sec="sound">
          ${kind === 'video' ? '<label class="fv-mt-check"><input type="checkbox" data-k="mute"><span>Remove the sound</span></label>' : ''}
          <div class="fv-filter-sliders">
            ${slider('volume', 'Volume', 0, 300, 5, '%')}
            ${slider('fadeIn', 'Fade in', 0, 10, 0.5, ' s')}
            ${slider('fadeOut', 'Fade out', 0, 10, 0.5, ' s')}
          </div>
          ${kind === 'audio' ? '<label class="fv-mt-check"><input type="checkbox" data-k="normalize"><span>Even out the loudness (for speech and podcasts)</span></label>' : ''}
          <p class="fv-filter-note">${kind === 'audio' ? 'You hear the volume and fades as it plays. Evening out the loudness is applied when you save.' : 'You hear the change as it plays.'}</p>
        </div>`,
      speed: `<div class="fv-mt-sec" data-sec="speed">
          ${seg('speed', SPEEDS.map((s) => [String(s), `${s}×`]))}
          <p class="fv-filter-note">It plays at the new speed now. Voices keep their pitch.</p>
        </div>`,
      size: `<div class="fv-mt-sec" data-sec="size">
          <span class="fv-mt-label">Quality</span>
          ${seg('quality', [['', 'Keep'], ['high', 'High'], ['balanced', 'Balanced'], ['small', 'Smallest']])}
          <span class="fv-mt-label">Size</span>
          ${seg('maxHeight', [['0', 'Keep'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p']])}
          <p class="fv-filter-note">For sharing on WhatsApp or by email, choose Balanced and 720p. The size before and after shows once it is saved.</p>
        </div>`,
      gif: `<div class="fv-mt-sec">
          <span class="fv-mt-label">Width</span>${seg('width', [['320', '320 px'], ['480', '480 px'], ['640', '640 px']])}
          <span class="fv-mt-label">Smoothness</span>${seg('fps', [['8', '8 fps'], ['12', '12 fps'], ['15', '15 fps']])}
          <p class="fv-filter-note">Made from the part kept by Trim, or the first five seconds. Keep GIFs short: they grow fast.</p>
        </div>`,
      extract: `<div class="fv-mt-sec">
          <span class="fv-mt-label">Format</span>${seg('format', [['mp3', 'MP3'], ['m4a', 'M4A'], ['wav', 'WAV']])}
          <p class="fv-filter-note">The sound of the part kept by Trim (or all of it), as its own file.</p>
        </div>`,
      convert: `<div class="fv-mt-sec">
          <span class="fv-mt-label">Format</span>${seg('format', [['mp3', 'MP3'], ['m4a', 'M4A'], ['wav', 'WAV'], ['flac', 'FLAC'], ['ogg', 'OGG'], ['opus', 'Opus']])}
          <span class="fv-mt-label" data-lossy>Bitrate</span><span data-lossy>${seg('bitrate', [['128', '128k'], ['192', '192k'], ['256', '256k'], ['320', '320k']])}</span>
          <p class="fv-filter-note">${batch ? 'Each file is converted as it is.' : 'With any trim, speed or volume changes made here. The original stays as it is.'}</p>
        </div>`,
    };
    const many = batch ? opts.batch.length : 0;
    host.innerHTML = `<div class="fv-tool fv-filters fv-mt">
      ${tabs.length ? `<div class="fv-mt-tabs" role="tablist">${tabs.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === sec}">${label}</button>`).join('')}</div>` : ''}
      ${exportTool ? sections[exportTool] : batch ? sections[sec] : tabs.map(([id]) => sections[id]).join('')}
      <p class="fv-mt-sum" data-sum hidden></p>
      <div class="fv-mt-progress" data-progress hidden role="status" aria-live="polite">
        <div class="fv-mt-bar"><i></i></div>
        <div class="fv-mt-progress-row"><span data-plabel>Starting…</span><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button></div>
      </div>
      <div class="fv-filter-actions" data-actions>
        ${exportTool ? `<span></span><button type="button" class="btn btn-primary btn-sm" data-export>${esc(({ gif: 'Make GIF', extract: many ? `Extract ${many}` : 'Extract audio', convert: many ? `Convert ${many}` : 'Convert' })[exportTool])}</button>`
          : `<button type="button" class="btn btn-secondary btn-sm" data-reset>Reset</button><span></span>
        <button type="button" class="btn btn-secondary btn-sm" data-save="copy">Save as copy</button>
        <button type="button" class="btn btn-primary btn-sm" data-save="replace">${many ? `Save ${many}` : 'Save'}</button>`}
      </div>
    </div>`;
    const root = host.firstElementChild;
    const exportOpts = { width: '480', fps: '12', format: kind === 'video' ? 'mp3' : 'mp3', bitrate: '192' };
    const segValue = (key) => (key in exportOpts && exportTool ? exportOpts[key] : String(state[key] ?? ''));
    const paintControls = () => {
      root.querySelectorAll('[data-sec]').forEach((el) => { el.hidden = !(exportTool || batch || el.dataset.sec === section); });
      root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === section)));
      root.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === segValue(g.dataset.seg)))));
      root.querySelectorAll('input[type="range"][data-k]').forEach((r) => {
        r.value = state[r.dataset.k];
        r.nextElementSibling.textContent = `${state[r.dataset.k]}${r.nextElementSibling.dataset.unit}`;
        r.disabled = !!state.mute;
      });
      root.querySelectorAll('input[type="checkbox"][data-k]').forEach((c) => { c.checked = !!state[c.dataset.k]; });
      root.querySelectorAll('[data-lossy]').forEach((el) => { el.hidden = ['wav', 'flac'].includes(exportOpts.format); });
      syncInputs();
      paintSummary();
    };
    root.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]')?.dataset.tab;
      if (tab) { section = tab; paintControls(); paintBar(); opts.onSection?.(tab); return; }
      const opt = e.target.closest('[data-seg] [data-v]');
      if (opt) {
        const key = opt.closest('[data-seg]').dataset.seg;
        if (exportTool && key in exportOpts) exportOpts[key] = opt.dataset.v;
        else set({ [key]: key === 'speed' || key === 'maxHeight' ? Number(opt.dataset.v) : opt.dataset.v });
        paintControls();
        return;
      }
      const here = e.target.closest('[data-here]')?.dataset.here;
      if (here) {
        const t = media.currentTime, { start, end } = range();
        set(here === 'start' ? { start: Math.min(t, (end ?? duration ?? Infinity) - 0.1) } : { end: Math.max(t, start + 0.1) });
        return;
      }
      if (e.target.closest('[data-reset]')) { reset(); return; }
      if (e.target.closest('[data-cancel]')) { busy?.ctrl.abort(); return; }
      const mode = e.target.closest('[data-save]')?.dataset.save;
      if (mode) { run((signal, progress) => opts.onSave?.({ copy: mode === 'copy', signal, progress })); return; }
      if (e.target.closest('[data-export]')) run((signal, progress) => opts.onExport?.({ tool: exportTool, opts: { ...exportOpts }, signal, progress }));
    });
    root.addEventListener('input', (e) => {
      const k = e.target.dataset?.k;
      if (k && e.target.type === 'range') { set({ [k]: Number(e.target.value) }); e.target.nextElementSibling.textContent = `${state[k]}${e.target.nextElementSibling.dataset.unit}`; }
      else if (k && e.target.type === 'checkbox') { set({ [k]: e.target.checked }); paintControls(); }
    });
    const commitTime = (e) => {
      const which = e.target.dataset?.time;
      if (!which) return;
      const t = parseClock(e.target.value);
      const { start, end } = range();
      if (t == null) { syncInputs(); return; }
      set(which === 'start' ? { start: Math.max(0, Math.min(t, (end ?? duration ?? Infinity) - 0.1)) } : { end: Math.min(duration ?? t, Math.max(t, start + 0.1)) });
    };
    root.addEventListener('change', commitTime);
    root.addEventListener('focusout', commitTime);
    paintControls();
    paintBar();
    return root;
  }

  function syncInputs() {
    if (!panelHost) return;
    const { start, end } = range();
    const s = panelHost.querySelector('[data-time="start"]'), e = panelHost.querySelector('[data-time="end"]');
        if (s && document.activeElement !== s) s.value = duration ? clock(start) : '';
if (e && document.activeElement !== e) e.value = duration ? clock(end ?? duration) : '';
  }
  function paintSummary() {
    const el = panelHost?.querySelector('[data-sum]');
    if (!el) return;
    const list = changes(kind, state, duration);
    const isExport = ['gif', 'extract', 'convert'].includes(section);
    el.hidden = !list.length || (isExport && section !== 'convert');
    el.textContent = list.length ? `${isExport ? 'Includes' : 'Changes'}: ${list.join(' · ')}` : '';
    panelHost.querySelectorAll('[data-save]').forEach((b) => { b.disabled = !!busy || isUnchanged(kind, state, duration); });
  }

  /** Runs a job with the progress bar and Cancel in place of the buttons. */
  async function run(job) {
    if (busy || !panelHost) return;
    const ctrl = new AbortController();
    busy = { ctrl };
    const prog = panelHost.querySelector('[data-progress]');
    const actions = panelHost.querySelector('[data-actions]');
    const fill = prog.querySelector('i'), label = prog.querySelector('[data-plabel]');
    prog.hidden = false; actions.hidden = true;
    fill.style.transform = 'scaleX(0)';
    label.textContent = 'Starting…';
    const progress = (f, text) => {
      if (text) label.textContent = Number.isFinite(f) && f > 0 ? `${text} · ${Math.round(Math.min(1, f) * 100)}%` : text;
      if (Number.isFinite(f)) fill.style.transform = `scaleX(${Math.max(0, Math.min(1, f))})`;
    };
    try { await job(ctrl.signal, progress); } catch (err) { if (!err?.cancelled) console.warn(err); } finally {
      busy = null;
      if (panelHost?.isConnected) { prog.hidden = true; actions.hidden = false; paintSummary(); }
    }
  }

  applyPreview();
  measure();

  return {
    get state() { return state; },
    get duration() { return duration; },
    get dirty() { return !isUnchanged(kind, state, duration); },
    get busy() { return !!busy; },
    renderPanel,
    loadWave,
    reset,
    set,
    /** The panel closed: the edit stays (and keeps playing), the bar only while there is a trim. */
    closePanel() { busy?.ctrl.abort(); panelHost = null; section = null; if (!destroyed) paintBar(); },
    destroy() {
      destroyed = true;
      busy?.ctrl.abort();
      cancelAnimationFrame(raf);
      ro?.disconnect();
      listeners.splice(0).forEach((off) => off());
      try { graph?.ctx.close(); } catch { /* gone */ }
      graph = null;
      bar.innerHTML = '';
      bar.hidden = true;
    },
  };
}
