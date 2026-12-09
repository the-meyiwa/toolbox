import { newProject, makeClip, makeTitle, uid, clone, History, clamp, durationOf, endOf, timecode, frameTime, splitClip, trimClip, removeClip, snapTime, validateProject, dissolveFromPrevious } from '../lib/video-editor/model.js';
import { Preview } from '../lib/video-editor/preview.js';
import { createDraftSession, draftOwner } from '../lib/video-editor/storage.js';
import { readMedia, mediaAccept } from '../lib/video-editor/media.js';
import { animatedProperties, valueAt, setKeyframe } from '../lib/video-editor/animation.js';
import { parseCaptions, serializeCaptions } from '../lib/video-editor/captions.js';
import videoMergerPanel from '../lib/media/panels/video-merger-panel.js';
import addAudioPanel from '../lib/media/panels/add-audio-panel.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  film: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 3v18M17 3v18M3 8h4m10 0h4M3 16h4m10 0h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="m9 5 11 7-11 7z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
  import: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>', export: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a7 7 0 0 1 0 14"/>', redo: '<path d="m16 4 5 5-5 5m5-5H10a7 7 0 0 0 0 14"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  text: '<path d="M4 6V3h16v3M12 3v18m-4 0h8"/>',
  magnet: '<path d="M4 4v9a8 8 0 0 0 16 0V4h-5v9a3 3 0 0 1-6 0V4zM4 8h5m6 0h5"/>',
  audio: '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>',
  volume: '<path d="m11 4-6 5H2v6h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  start: '<path d="M5 5v14m14-14-10 7 10 7z"/>', back: '<path d="M5 5v14m14-14-10 7 10 7z"/>',
  next: '<path d="M19 5v14M5 5l10 7-10 7z"/>', settings: '<path d="M4 6h16M4 18h16M8 3v6m8 6v6M4 12h16m-4-3v6"/>',
  save: '<path d="M5 3h12l4 4v14H3V3zM7 3v6h10V3M7 21v-8h10v8"/>', folder: '<path d="M3 6h7l2 3h9v12H3zM3 6V3h7l2 3h7v3"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>', help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 0-1 1-1 2m0 3h.01"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.film}</svg>`;
const button = (action, label, glyph, cls = '', extra = '') => `<button type="button" class="ve-button ${cls}" data-action="${action}" title="${esc(label)}" ${extra}>${glyph ? icon(glyph) : ''}<span>${esc(label)}</span></button>`;
const small = (action, label, glyph, extra = '') => button(action, label, glyph, 've-icon-button', `aria-label="${esc(label)}" ${extra}`);
const metadata = asset => ({ id: asset.id, name: asset.name, type: asset.type, duration: asset.duration, width: asset.width, height: asset.height, size: asset.file.size, mime: asset.file.type, hdr: !!asset.hdr, codec: asset.codec || '' });
const fileTypes = mediaAccept;
const safeName = name => String(name || 'Sequence').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'Sequence';
const legacyOptions = [
  { key: 'rotate', label: 'Rotate', type: 'select', default: '0', options: ['0', '90', '180', '270'] },
  { key: 'flip', label: 'Flip', type: 'select', default: 'none', options: ['none', 'h', 'v', 'both'] },
  { key: 'crop', label: 'Crop to', type: 'select', default: 'none', options: ['none', '1:1', '9:16', '4:5', '16:9'] },
  { key: 'maxHeight', label: 'Resize to', type: 'select', default: '', options: ['', '1080', '720', '480', '360'] },
  { key: 'format', label: 'Format', type: 'select', default: 'mp4', options: ['mp4', 'webm'] },
];

function download(blob, name) {
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}


class Editor {
  constructor(container, context) {
    this.container = container; this.context = context; this.project = newProject(); this.assets = new Map(); this.history = new History();
    this.drafts = createDraftSession();
    this.selected = null; this.time = 0; this.zoom = 60; this.snap = true; this.abort = new AbortController(); this.closed = false; this.quickPanel = null;
    try { this.preferredMode = localStorage.getItem('toolbox-video-mode') === 'pro' ? 'pro' : 'express'; } catch { this.preferredMode = 'express'; }
    this.expressSection = 'Timing';
    this.mount();
  }
  q(selector) { return this.root.querySelector(selector); }
  mount() {
    this.container.innerHTML = `<section class="ve" aria-label="Video editing workspace" tabindex="0">
      <header class="ve-topbar">
        <div class="ve-project-heading"><span class="ve-mark">${icon('film')}</span><div><input class="ve-project-name" aria-label="Project name" value="Untitled sequence" maxlength="100"><span class="ve-save-state">Local workspace · media stays on your device</span></div></div>
        <div class="ve-actions">${small('new', 'New project', 'plus')}${small('open', 'Open project', 'folder')}${small('save', 'Save project (Ctrl/⌘ S)', 'save')}${small('help', 'Keyboard shortcuts', 'help')}${button('export', 'Export', 'export', 've-primary')}</div>
      </header>
      <div class="ve-modebar"><div class="ve-mode-switch" role="group" aria-label="Editing mode">${button('mode-express', 'Express', null, '', 'aria-pressed="true"')}${button('mode-pro', 'Pro', null, '', 'aria-pressed="false"')}</div><span class="ve-mode-description"></span><div class="ve-mode-tools">${button('quick-merge', 'Join Clips', 'film')}${button('quick-audio', 'Add Audio', 'audio')}${button('captions', 'Captions', 'text')}${button('mixer', 'Mixer', 'volume', 've-pro-only')}</div></div>
      <div class="ve-quick-wrap" hidden><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;"><h2 class="ve-quick-title" style="margin:0;font-size:1rem;"></h2>${button('quick-close', 'Back to Video Editor', 'back')}</div><div class="ve-quick-body"></div></div>
      <div class="ve-recovery" hidden><span>A saved local draft is available.</span>${button('restore', 'Restore draft', 'undo')}${button('download-recovery', 'Download copy', 'save')}${small('dismiss-restore', 'Dismiss recovery notice', 'close')}</div>
      <div class="ve-legacy-recovery ve-recovery" hidden><span>An older project is stored on this device.</span>${button('review-legacy', 'Recover older project', 'undo')}${small('dismiss-legacy', 'Dismiss older project notice', 'close')}</div>
      <div class="ve-import-state ve-recovery" hidden><progress max="1" value="0" aria-label="Media preparation progress"></progress><span role="status" aria-live="polite"></span>${button('cancel-import', 'Cancel', 'close')}</div>
      <div class="ve-edit-area">
        <nav class="ve-panel-tabs" aria-label="Workspace panels">${button('panel-media', 'Media', 'folder', 'is-active', 'aria-pressed="true"')}${button('panel-inspector', 'Inspector', 'settings', '', 'aria-pressed="false"')}</nav>
        <div class="ve-workspace" data-panel="media">
          <aside class="ve-bin ve-panel" aria-label="Project media">
            <div class="ve-panel-heading"><h2>Project media <span class="ve-media-count">0</span></h2>${small('pick-media', 'Import from Toolbox Files', 'folder')}${small('import', 'Import media', 'plus')}</div>
            <div class="ve-bin-content"></div>
            <div class="ve-bin-footer">${button('import', 'Import media', 'import')}<span>Video, audio & images</span></div>
          </aside>
          <section class="ve-monitor ve-panel" aria-label="Program monitor">
            <div class="ve-panel-heading"><h2>Program</h2><span class="ve-sequence-label">1920 × 1080 · 30 fps</span>${small('sequence', 'Sequence settings', 'settings')}</div>
            <div class="ve-screen"><canvas aria-label="Sequence preview"></canvas><div class="ve-monitor-empty"><span>${icon('film')}</span><h3>A blank frame. A new story.</h3><p>Import your footage, then add it to the timeline.</p>${button('import', 'Choose media', 'plus')}</div><span class="ve-preview-badge" hidden>Preview</span></div>
            <div class="ve-transport"><output class="ve-time">00:00:00:00</output><div>${small('start', 'Go to beginning (Home)', 'start')}${small('previous-frame', 'Previous frame (←)', 'back')}${small('play', 'Play / pause (Space)', 'play')}${small('next-frame', 'Next frame (→)', 'next')}</div><span class="ve-duration">/ 00:00:00:00</span></div>
            <input class="ve-scrub" type="range" min="0" max="0" value="0" step="0.033333" aria-label="Seek sequence">
          </section>
          <aside class="ve-inspector ve-panel" aria-label="Clip inspector"><div class="ve-panel-heading"><h2>Inspector</h2><span class="ve-selection-label">No selection</span></div><div class="ve-inspector-content"></div></aside>
        </div>
        <nav class="ve-express-tools" aria-label="Express editing tools">${[['Timing', 'Trim & speed', 'cut'], ['Transform', 'Frame', 'settings'], ['Typography', 'Text', 'text'], ['Colour correction', 'Colour', 'image'], ['Fades & sound', 'Sound & fades', 'volume']].map(([section, label, glyph]) => button('express-section', label, glyph, '', `data-section="${section}"`)).join('')}</nav>
        <section class="ve-timeline" aria-label="Multitrack timeline">
          <div class="ve-timeline-toolbar"><div class="ve-actions">${small('undo', 'Undo (Ctrl/⌘ Z)', 'undo')}${small('redo', 'Redo (Ctrl/⌘ Shift Z)', 'redo')}<span class="ve-divider"></span>${small('split', 'Split at playhead (S)', 'cut')}${small('duplicate', 'Duplicate clip (Ctrl/⌘ D)', 'copy')}${small('delete', 'Delete clip (Delete)', 'trash')}${button('title', 'Title', 'text')}${small('snap', 'Snap to edges (N)', 'magnet', 'aria-pressed="true"')}</div><div class="ve-zoom"><span>Timeline</span><input type="range" min="12" max="180" value="60" aria-label="Timeline zoom">${button('fit', 'Fit', null)}</div></div>
          <div class="ve-timeline-body"><div class="ve-track-labels"></div><div class="ve-timeline-scroll"><div class="ve-timeline-content"><div class="ve-ruler" aria-label="Timeline ruler"></div><div class="ve-lanes"></div><div class="ve-playhead" aria-hidden="true"><i></i></div></div></div></div>
          <footer class="ve-timeline-footer"><span class="ve-edit-hint">Drag media into a track · S to split · Drag clip edges to trim</span><div>${button('add-video-track', '+ Video track', null)}${button('add-audio-track', '+ Audio track', null)}</div></footer>
        </section>
      </div>
      <div class="ve-status" role="status" aria-live="polite">Ready when you are.</div>
      <input class="ve-file-input" type="file" multiple accept="${fileTypes}" hidden>
      <input class="ve-project-input" type="file" accept=".toolbox-video,.zip" hidden>
      <input class="ve-caption-input" type="file" accept=".srt,.vtt,text/vtt" hidden>
      <dialog class="ve-dialog"><div class="ve-dialog-content"></div></dialog>
    </section>`;
    this.root = this.container.querySelector('.ve');
    this.preview = new Preview(this.q('canvas'), () => this.project, () => this.assets, time => this.onTime(time), message => this.status(message, true));
    const listen = (node, name, callback, options = {}) => node.addEventListener(name, callback, { ...options, signal: this.abort.signal });
    listen(this.root, 'click', event => this.click(event));
    listen(this.root, 'keydown', event => this.key(event));
    listen(this.root, 'change', event => this.change(event));
    listen(this.root, 'input', event => {
      if (event.target.matches('.ve-scrub')) this.seek(+event.target.value);
      if (event.target.matches('.ve-zoom input')) { this.zoom = +event.target.value; this.renderTimeline(); }
      if (event.target.matches('[data-prop][type="range"]')) {
        event.target.closest('label').querySelector('output').textContent = event.target.value;
        const clip = this.current();
        if (clip && !this.project.tracks.find(t => t.id === clip.track)?.locked) {
          this.rangeEdit ??= { clipId: clip.id, key: event.target.dataset.prop, before: clone(this.project) };
          clip[event.target.dataset.prop] = Number(event.target.value); this.preview.draw();
        }
      }
    });
    listen(this.root, 'pointerdown', event => this.pointerDown(event));
    listen(this.root, 'pointermove', event => this.pointerMove(event));
    listen(this.root, 'pointerup', event => this.pointerUp(event));
    listen(this.root, 'pointercancel', () => this.cancelDrag());
    listen(this.root, 'dragstart', event => {
      const asset = event.target.closest('[data-asset]'); if (!asset) return;
      event.dataTransfer.setData('application/x-toolbox-media', asset.dataset.asset); event.dataTransfer.effectAllowed = 'copy';
    });
    listen(this.root, 'dragover', event => { if (event.dataTransfer.types.includes('Files') || event.dataTransfer.types.includes('application/x-toolbox-media')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; this.root.classList.add('is-dragover'); } });
    listen(this.root, 'dragleave', event => { if (!this.root.contains(event.relatedTarget)) this.root.classList.remove('is-dragover'); });
    listen(this.root, 'drop', event => this.drop(event));
    listen(this.q('.ve-file-input'), 'change', event => { this.importFiles([...event.target.files]); event.target.value = ''; });
    listen(this.q('.ve-project-input'), 'change', event => { if (event.target.files[0]) this.openProject(event.target.files[0]); event.target.value = ''; });
    listen(this.q('.ve-caption-input'), 'change', event => { if (event.target.files[0]) this.importCaptions(event.target.files[0]); event.target.value = ''; });
    this.mobileQuery = window.matchMedia('(max-width: 768px), (pointer: coarse) and (max-height: 600px)');
    listen(this.mobileQuery, 'change', () => this.applyMode());
    listen(this.q('.ve-dialog'), 'cancel', event => { if (this.exportController) { event.preventDefault(); this.cancelExport(); } });
    listen(this.q('.ve-dialog'), 'close', () => this.q('.ve-source-media')?.pause?.());
    listen(document, 'visibilitychange', () => { if (document.hidden) this.pause(); });
    listen(window, 'beforeunload', event => { if (this.unsaved && !this.savedLocally) { event.preventDefault(); event.returnValue = ''; } });
    this.applyMode();
    const hashQ = typeof window !== 'undefined' ? (window.location.hash.split('?')[1] || '') : '';
    const reqMode = this.context?.mode || new URLSearchParams(hashQ).get('mode');
    if (reqMode === 'merge') this.openQuickTool('merge');
    else if (reqMode === 'add-audio') this.openQuickTool('add-audio');
    this.drafts.draft('get').then(value => { if (!this.closed && value?.project?.clips?.length && !this.project.clips.length && !this.assets.size) { this.recovery = value; this.q('.ve-recovery').hidden = false; } }).catch(error => { if (!this.closed) this.status(error.message, true); });
    this.drafts.legacyAvailable().then(available => { if (!this.closed) this.q('.ve-legacy-recovery').hidden = !available; }).catch(error => this.status(error.message, true));
    this.onAccountChange = () => {
      if (this.closed || draftOwner() === this.drafts.owner) return;
      if (this.unsaved && !this.savedLocally) this.drafts.preserveOnAccountChange(this.snapshot()).catch(() => {});
      this.destroy(); editor = new Editor(this.container, this.context);
      editor.status('Account changed. This account has its own editing workspace.');
    };
    window.addEventListener('toolbox:authchange', this.onAccountChange);
    window.addEventListener('storage', this.onAccountChange);
  }
  status(message, error = false) { if (this.closed) return; this.q('.ve-status').textContent = message; this.q('.ve-status').classList.toggle('is-error', error); }
  current() { return this.project.clips.find(c => c.id === this.selected); }
  mobileOnly() { return this.mobileQuery.matches || navigator.userAgentData?.mobile || /Android.*Mobile|iPhone|iPod/i.test(navigator.userAgent); }
  applyMode(requested) {
    this.cancelDrag();
    if (requested && !(requested === 'pro' && this.mobileOnly())) {
      this.preferredMode = requested;
      try { localStorage.setItem('toolbox-video-mode', requested); } catch { /* Mode remains usable without storage. */ }
    }
    this.mode = this.mobileOnly() ? 'express' : this.preferredMode;
    this.root.dataset.mode = this.mode;
    this.q('[data-action="mode-pro"]').hidden = !!this.mobileOnly();
    for (const mode of ['express', 'pro']) this.q(`[data-action="mode-${mode}"]`).setAttribute('aria-pressed', String(this.mode === mode));
    this.q('.ve-mode-description').textContent = this.mode === 'pro' ? 'Multitrack editing · precise control' : this.mobileOnly() ? 'Express · made for touch' : 'Your story, one simple edit at a time';
    this.inspectorClipId = null; this.render();
  }
  edit(operation) {
    if (this.exportController) return false;
    this.pause(); const before = clone(this.project), selected = this.selected;
    try { operation(); validateProject(this.project, [...this.assets.values()].map(metadata)); }
    catch { this.project = before; this.selected = selected; this.render(); this.status('That edit exceeds the source or project limits. Your previous edit is intact.', true); return false; }
    this.history.push(before); this.changed(); return true;
  }
  changed() { this.unsaved = true; this.savedLocally = false; this.output = null; this.render(); this.scheduleSave(); }
  render() {
    this.q('.ve-project-name').value = this.project.name;
    this.q('.ve-sequence-label').textContent = `${this.project.width} × ${this.project.height} · ${this.project.fps} fps`;
    this.q('.ve-screen').style.setProperty('--ve-ratio', `${this.project.width} / ${this.project.height}`);
    this.q('.ve-monitor-empty').hidden = this.project.clips.length > 0;
    this.q('[data-action="export"]').disabled = !this.project.clips.length;
    this.q('[data-action="undo"]').disabled = !this.history.past.length;
    this.q('[data-action="redo"]').disabled = !this.history.future.length;
    const clip = this.current(); const locked = this.project.tracks.find(t => t.id === clip?.track)?.locked;
    for (const action of ['split', 'duplicate', 'delete']) this.q(`[data-action="${action}"]`).disabled = !clip || locked;
    this.q('[data-action="snap"]').setAttribute('aria-pressed', String(this.snap));
    this.preview.time = Math.min(this.time, durationOf(this.project));
    this.renderBin(); this.renderTimeline(); this.renderInspector(); this.preview.draw(); this.onTime(this.preview.time);
  }
  renderBin() {
    const signature = [...this.assets.values()].map(a => `${a.id}:${a.url}`).join('|');
    if (signature === this.binSignature) return;
    this.binSignature = signature;
    this.q('.ve-media-count').textContent = this.assets.size;
    this.q('.ve-bin-content').innerHTML = this.assets.size ? [...this.assets.values()].map(a => `<div class="ve-asset" draggable="true" data-asset="${esc(a.id)}">
      <div class="ve-asset-thumb">${a.type === 'image' ? `<img src="${esc(a.url)}" alt="" draggable="false">` : a.type === 'video' ? `<video src="${esc(a.url)}#t=0.1" preload="metadata" muted playsinline></video>` : icon('audio')}<span>${a.type === 'image' ? 'STILL' : timecode(a.duration, this.project.fps).slice(3, 8)}</span></div>
      <div class="ve-asset-info"><strong title="${esc(a.name)}">${esc(a.name)}</strong><span>${a.type === 'audio' ? 'Audio' : `${a.width} × ${a.height}`}</span></div>${small('add-asset', `Add ${a.name} to timeline`, 'plus', `data-id="${esc(a.id)}"`)}${button('source', 'Preview & trim', 'eye', 've-source-button', `data-id="${esc(a.id)}"`)}</div>`).join('')
      : `<div class="ve-bin-empty">${icon('import')}<strong>Your source material</strong><p>Drop files here.<br>Keep the originals untouched.</p></div>`;
  }
  renderTimeline() {
    const duration = durationOf(this.project); const scroll = this.q('.ve-timeline-scroll');
    const tracks = this.mode === 'pro' ? this.project.tracks : this.project.tracks.filter(t => t.id === 'v1' || this.project.clips.some(c => c.track === t.id));
    const width = Math.max(scroll.clientWidth || 600, (Math.max(10, duration) + 3) * this.zoom);
    this.q('.ve-timeline-content').style.width = `${width}px`;
    const interval = this.zoom >= 100 ? 1 : this.zoom >= 40 ? 2 : 5;
    let ruler = '';
    for (let t = 0; t < width / this.zoom; t += interval) ruler += `<span style="left:${t * this.zoom}px">${timecode(t, this.project.fps).slice(3, 8)}</span>`;
    this.q('.ve-ruler').innerHTML = ruler;
    this.q('.ve-track-labels').innerHTML = `<div class="ve-track-corner">TRACKS</div>${tracks.map((t, i) => `<div class="ve-track-label ${t.locked ? 'is-locked' : ''}"><div><b>${esc(t.name)}</b><span>${t.type === 'audio' ? 'A' : 'V'}${(t.type === 'audio' ? this.project.tracks.filter(x => x.type === 'audio').findIndex(x => x.id === t.id) + 1 : this.project.tracks.filter(x => x.type === 'video').length - this.project.tracks.filter(x => x.type === 'video').findIndex(x => x.id === t.id))}</span></div><div>${small('track-mute', `${t.muted ? 'Unmute' : 'Mute'} ${t.name}`, 'volume', `data-track="${t.id}" aria-pressed="${t.muted}"`)}${t.type === 'video' ? small('track-hide', `${t.hidden ? 'Show' : 'Hide'} ${t.name}`, 'eye', `data-track="${t.id}" aria-pressed="${t.hidden}"`) : ''}${small('track-lock', `${t.locked ? 'Unlock' : 'Lock'} ${t.name}`, 'lock', `data-track="${t.id}" aria-pressed="${t.locked}"`)}</div></div>`).join('')}`;
    this.q('.ve-lanes').innerHTML = tracks.map(t => `<div class="ve-lane ${t.locked ? 'is-locked' : ''} ${t.hidden || t.muted ? 'is-muted' : ''}" data-track="${t.id}" data-type="${t.type}" style="--ve-grid:${interval * this.zoom}px">${this.project.clips.filter(c => c.track === t.id).map(c => `<div class="ve-clip ve-clip-${c.type} ${c.id === this.selected ? 'is-selected' : ''}" data-clip="${c.id}" style="left:${c.start * this.zoom}px;width:${Math.max(2, c.duration * this.zoom)}px" tabindex="0" role="button" aria-label="${esc(c.name)}, ${timecode(c.start, this.project.fps)}, ${c.duration.toFixed(2)} seconds" aria-pressed="${c.id === this.selected}">
      <span class="ve-trim ve-trim-start" data-edge="start" aria-hidden="true"></span><span class="ve-clip-name">${icon(c.type === 'title' ? 'text' : c.type === 'audio' ? 'audio' : c.type === 'image' ? 'image' : 'film')}${esc(c.type === 'title' ? c.text : c.name)}</span><span class="ve-clip-detail">${c.speed !== 1 ? `${c.speed}× · ` : ''}${c.duration.toFixed(1)}s${c.volume === 0 ? ' · muted' : ''}</span>${this.waveform(c)}${c.fadeIn ? `<span class="ve-fade ve-fade-in" style="width:${Math.min(c.fadeIn, c.duration / 2) * this.zoom}px"></span>` : ''}${c.fadeOut ? `<span class="ve-fade ve-fade-out" style="width:${Math.min(c.fadeOut, c.duration / 2) * this.zoom}px"></span>` : ''}<span class="ve-trim ve-trim-end" data-edge="end" aria-hidden="true"></span></div>`).join('')}${!this.project.clips.some(c => c.track === t.id) ? `<span class="ve-lane-hint">${t.type === 'audio' ? 'Drop audio here' : 'Drop video or images here'}</span>` : ''}</div>`).join('');
    this.q('.ve-duration').textContent = `/ ${timecode(duration, this.project.fps)}`;
    this.q('.ve-scrub').max = duration; this.q('.ve-scrub').step = 1 / this.project.fps;
    this.updatePlayhead();
  }
  waveform(clip) {
    const asset = this.assets.get(clip.assetId); if (!asset?.peaks) return '';
    const steps = Math.max(2, Math.min(180, Math.round(clip.duration * this.zoom / 3)));
    let path = '';
    for (let i = 0; i < steps; i++) {
      const index = Math.floor((clip.in + i / steps * clip.duration * clip.speed) / asset.duration * asset.peaks.length);
      const peak = (asset.peaks[index] || 0) * 8; const x = (i / steps * 200).toFixed(2);
      path += `M${x},${(9 - peak).toFixed(2)}v${(peak * 2).toFixed(2)}`;
    }
    return `<svg class="ve-waveform" viewBox="0 0 200 18" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" stroke="currentColor" stroke-width="1"/></svg>`;
  }
  renderInspector() {
    const clip = this.current();
    if (clip && ((this.expressSection === 'Typography' && clip.type !== 'title') || (clip.type === 'audio' && ['Transform', 'Colour correction'].includes(this.expressSection)))) this.expressSection = 'Timing';
    const sameClip = this.inspectorClipId === clip?.id;
    const expanded = new Set([...this.q('.ve-inspector-content').querySelectorAll('details[open]')].map(el => el.querySelector('summary').textContent));
    this.inspectorClipId = clip?.id;
    this.q('.ve-selection-label').textContent = clip ? clip.type === 'title' ? 'Title' : clip.type : 'No selection';
    if (!clip) { this.q('.ve-inspector-content').innerHTML = `<div class="ve-inspector-empty">${icon('settings')}<h3>Make it your own.</h3><p>Select a clip to adjust its timing, picture, and sound.</p><div class="ve-sequence-summary"><span>SEQUENCE</span><strong>${this.project.width} × ${this.project.height}</strong><p>${this.project.fps} frames / second</p>${button('sequence', 'Sequence settings', 'settings')}</div></div>`; return; }
    const number = (key, label, min, max, step = .01) => `<label class="ve-field"><span>${label}</span><input type="number" data-prop="${key}" value="${Number(clip[key].toFixed(3))}" min="${min}" max="${max}" step="${step}"></label>`;
    const range = (key, label, min, max, unit = '%') => `<label class="ve-field ve-range-field"><span>${label}<span><output>${clip[key]}</output>${unit}</span></span><input type="range" data-prop="${key}" value="${clip[key]}" min="${min}" max="${max}" step="1"></label>`;
    const select = (key, label, options) => `<label class="ve-field"><span>${label}</span><select data-prop="${key}">${options.map(([v, text]) => `<option value="${v}" ${String(clip[key]) === String(v) ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
    const locked = this.project.tracks.find(t => t.id === clip.track).locked;
    this.q('.ve-inspector-content').innerHTML = `<div class="ve-clip-heading"><strong>${esc(clip.name)}</strong><span>${locked ? 'Track locked · unlock to edit' : 'Changes apply to this clip'}</span></div><fieldset ${locked ? 'disabled' : ''}><details open><summary>Timing</summary><div class="ve-field-grid">${number('start', 'Timeline start (s)', 0, 86400)}${number('duration', 'Duration (s)', 1 / this.project.fps, 86400)}${['video', 'audio'].includes(clip.type) ? number('in', 'Source in (s)', 0, 86400) + select('speed', 'Speed', [[.25, '0.25×'], [.5, '0.5×'], [.75, '0.75×'], [1, '1×'], [1.5, '1.5×'], [2, '2×'], [4, '4×']]) : ''}</div></details>
      ${clip.type === 'title' ? `<details open><summary>Typography</summary><label class="ve-field"><span>Title text</span><textarea data-prop="text" maxlength="2000" rows="3">${esc(clip.text)}</textarea></label><div class="ve-field-grid">${number('fontSize', 'Size (at 1080p)', 12, 240, 1)}<label class="ve-field"><span>Text colour</span><input type="color" data-prop="color" value="${clip.color}"></label></div>${select('textAlign', 'Alignment', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']])}</details>` : ''}
      ${clip.type !== 'audio' ? `<details open><summary>Transform</summary>${select('fit', 'Frame fit', [['contain', 'Fit within frame'], ['cover', 'Fill / crop to frame']])}${range('scale', 'Scale', 10, 300)}<div class="ve-field-grid">${number('x', 'Position X (%)', -100, 100, 1)}${number('y', 'Position Y (%)', -100, 100, 1)}${select('rotation', 'Rotation', [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']])}<label class="ve-check"><input type="checkbox" data-prop="flip" ${clip.flip ? 'checked' : ''}>Mirror</label></div>${range('opacity', 'Opacity', 0, 100)}</details><details><summary>Colour correction</summary>${range('brightness', 'Exposure', 0, 200)}${range('contrast', 'Contrast', 0, 200)}${range('saturation', 'Saturation', 0, 200)}</details>` : ''}
      <details open><summary>${clip.type === 'audio' ? 'Audio' : 'Fades & sound'}</summary>${['video', 'audio'].includes(clip.type) ? range('volume', 'Volume', 0, 200) : ''}<div class="ve-field-grid">${number('fadeIn', 'Fade in (s)', 0, clip.duration)}${number('fadeOut', 'Fade out (s)', 0, clip.duration)}</div><p class="ve-field-note">Fades affect picture and sound. Overlap clips on separate tracks for a dissolve.</p></details>
      <div class="ve-inspector-actions">${button('ripple-delete', 'Ripple delete', 'trash')}${button('reset', 'Reset appearance', 'undo')}</div></fieldset>`;
    this.renderAdvancedInspector(clip);
    if (sameClip && this.mode === 'pro') for (const details of this.q('.ve-inspector-content').querySelectorAll('details')) details.open = expanded.has(details.querySelector('summary').textContent);
  }
  updatePlayhead() {
    this.q('.ve-playhead').style.transform = `translateX(${this.time * this.zoom}px)`;
    this.q('.ve-time').textContent = timecode(this.time, this.project.fps); this.q('.ve-scrub').value = this.time;
    this.updateAnimationReadout();
  }
  renderAdvancedInspector(clip) {
    const fieldset = this.q('.ve-inspector fieldset');
    const colour = [...fieldset.querySelectorAll('details')].find(d => d.querySelector('summary').textContent === 'Colour correction');
    colour?.insertAdjacentHTML('beforeend', `<div class="ve-look-options">${['Original', 'Vivid', 'Soft', 'Mono'].map(name => button('look', name, null, '', `data-look="${name}"`)).join('')}</div>`);
    const fades = [...fieldset.querySelectorAll('details')].at(-1);
    fades.insertAdjacentHTML('beforeend', `<div class="ve-look-options">${button('fade-preset', 'Soft fade', null, '', 'data-seconds="0.5"')}${button('fade-preset', 'No fade', null, '', 'data-seconds="0"')}${clip.type !== 'audio' ? button('dissolve', 'Dissolve from previous', 'film') : ''}${clip.type === 'video' ? button('detach', 'Detach audio', 'audio') : ''}</div>`);
    if (this.mode === 'pro') {
      const keys = clip.type === 'audio' ? ['volume'] : clip.type === 'video' ? Object.keys(animatedProperties) : ['x', 'y', 'scale', 'opacity'];
      const key = keys.includes(this.animationKey) ? this.animationKey : keys[0]; this.animationKey = key;
      const [min, max] = animatedProperties[key];
      fieldset.insertAdjacentHTML('beforeend', `<details class="ve-animation" open><summary>Animation keyframes</summary><p class="ve-field-note">Set values at the playhead. Motion interpolates between keyframes.</p><div class="ve-field-grid"><label class="ve-field"><span>Property</span><select class="ve-animation-property">${keys.map(k => `<option value="${k}" ${k === key ? 'selected' : ''}>${{x:'Position X',y:'Position Y',scale:'Scale',opacity:'Opacity',volume:'Volume'}[k]}</option>`).join('')}</select></label><label class="ve-field"><span>Value (%)</span><input type="number" class="ve-animation-value" min="${min}" max="${max}" step="1"></label></div><output class="ve-animation-time"></output><div class="ve-look-options">${button('keyframe-add', 'Set keyframe', 'plus')}${button('animation-clear', 'Clear property', 'undo')}</div><div class="ve-keyframes">${(clip.keyframes?.[key] || []).map((p, i) => `<div>${button('keyframe-seek', `${timecode(p.time * clip.duration, this.project.fps)} · ${p.value.toFixed(1)}%`, null, '', `data-index="${i}"`)}${small('keyframe-delete', 'Remove keyframe', 'close', `data-index="${i}"`)}</div>`).join('')}</div></details>`);
    } else {
      for (const details of fieldset.querySelectorAll('details')) {
        const name = details.querySelector('summary').textContent;
        details.hidden = name !== this.expressSection && !(name === 'Audio' && this.expressSection === 'Fades & sound');
        details.open = !details.hidden;
      }
    }
    for (const el of this.root.querySelectorAll('[data-action="express-section"]')) {
      el.setAttribute('aria-pressed', String(el.dataset.section === this.expressSection));
      el.disabled = !clip || (el.dataset.section === 'Typography' && clip.type !== 'title') || (['Transform', 'Colour correction'].includes(el.dataset.section) && clip.type === 'audio');
    }
    this.updateAnimationReadout();
  }
  updateAnimationReadout() {
    const input = this.q('.ve-animation-value'), clip = this.current(); if (!input || !clip) return;
    const local = clamp(this.time - clip.start, 0, clip.duration);
    this.q('.ve-animation-time').textContent = `Clip time ${timecode(local, this.project.fps)}`;
    if (document.activeElement !== input) input.value = Number(valueAt(clip, this.animationKey, local / clip.duration).toFixed(3));
  }
  onTime(time) {
    const duration = durationOf(this.project);
    this.time = Math.min(time, duration);
    if (time >= duration && this.preview.playing) { this.pause(); this.preview.time = Math.max(0, duration - 1 / this.project.fps); this.preview.draw(); }
    this.updatePlayhead();
    if (this.preview.playing) { const scroll = this.q('.ve-timeline-scroll'); const x = this.time * this.zoom; if (x > scroll.scrollLeft + scroll.clientWidth - 30) scroll.scrollLeft = Math.max(0, x - 50); }
  }
  seek(time) { this.preview.seek(clamp(frameTime(time, this.project.fps), 0, durationOf(this.project))); }
  pause() { this.preview.pause(); const play = this.q('[data-action="play"]'); play.innerHTML = icon('play') + '<span>Play / pause (Space)</span>'; play.setAttribute('aria-pressed', 'false'); }
  async play() {
    if (this.preview.playing) { this.pause(); return; }
    if (!durationOf(this.project)) return;
    if (this.time >= durationOf(this.project)) this.seek(0);
    try { await this.preview.play(); if (!this.closed) { this.q('[data-action="play"]').innerHTML = icon('pause') + '<span>Play / pause (Space)</span>'; this.q('[data-action="play"]').setAttribute('aria-pressed', 'true'); } } catch (error) { this.status(error.message, true); }
  }
  select(id) { this.selected = id; this.renderTimeline(); this.renderInspector(); for (const a of ['split', 'duplicate', 'delete']) this.q(`[data-action="${a}"]`).disabled = !this.current() || this.project.tracks.find(t => t.id === this.current()?.track)?.locked; }
  addAsset(id, trackId, time, sourceRange) {
    const asset = this.assets.get(id); if (!asset) return;
    const type = asset.type === 'audio' ? 'audio' : 'video';
    const track = trackId ? this.project.tracks.find(t => t.id === trackId) : this.project.tracks.find(t => t.id === (type === 'audio' ? 'a1' : 'v1')) || this.project.tracks.find(t => t.type === type && !t.locked);
    if (!track || track.type !== type || track.locked) { this.status('Choose an unlocked track of the matching media type.', true); return; }
    if (this.project.clips.length >= 500) { this.status('This project has reached the 500 clip limit.', true); return; }
    const start = time ?? Math.max(0, ...this.project.clips.filter(c => c.track === track.id).map(endOf));
    if (this.edit(() => { const clip = makeClip(asset, track.id, start); if (sourceRange) { clip.in = sourceRange.in; clip.duration = sourceRange.out - sourceRange.in; } this.project.clips.push(clip); this.selected = clip.id; })) {
      this.seek(start); this.status(`Added ${asset.name} to ${track.name}.`);
    }
  }
  async importFiles(files) {
    if (this.importing || this.exportController) return;
    this.beginImport(); let added = 0; const errors = [];
    try {
      for (const file of files) {
        if (this.closed) return; if (this.importController.signal.aborted) break;
        if (this.assets.size >= 100) { errors.push('The media bin is limited to 100 files per project.'); break; }
        this.status(`Importing ${file.name}…`);
        try { const asset = await readMedia(file, { signal: this.importController.signal, id: uid(), progress: (value, message) => this.importProgress(value, message) }); if (this.closed) { URL.revokeObjectURL(asset.url); return; } this.assets.set(asset.id, asset); added++; }
        catch (error) { if (error.name !== 'AbortError') errors.push(error.message); }
      }
      if (!this.closed) { this.renderBin(); if (added) { this.unsaved = true; this.scheduleSave(); this.context.analytics?.started?.(); } this.status(this.importController.signal.aborted ? `Import cancelled. ${added} completed file${added === 1 ? '' : 's'} kept.` : errors.length ? errors.join(' ') : `${added} file${added === 1 ? '' : 's'} imported. Use + or drag a file onto a track.`, !!errors.length); }
    } finally { this.endImport(); }
  }
  beginImport() {
    this.importing = true; this.importController = new AbortController();
    this.abortImport = () => this.importController?.abort();
    this.abort.signal.addEventListener('abort', this.abortImport, { once: true });
  }
  endImport() {
    this.abort.signal.removeEventListener('abort', this.abortImport); this.importing = false; this.importController = null;
    if (!this.closed) this.q('.ve-import-state').hidden = true;
  }
  importProgress(value, message) {
    if (this.closed) return;
    const panel = this.q('.ve-import-state'); panel.hidden = false;
    panel.querySelector('progress').value = value; panel.querySelector('span').textContent = `${message}${value ? ` ${Math.round(value * 100)}%` : ''}`;
    this.status(message);
  }
  addLayer(id, range) {
    const asset = this.assets.get(id); if (!asset || this.project.clips.length >= 500) return;
    const type = asset.type === 'audio' ? 'audio' : 'video';
    const track = this.project.tracks.find(t => t.type === type && !t.locked && !t.hidden && !t.muted && !['v1', 'a1'].includes(t.id) && !this.project.clips.some(c => c.track === t.id));
    if (!track && this.project.tracks.length >= 20) { this.status('This project has reached the 20 track limit.', true); return; }
    this.edit(() => {
      const target = track || { id: uid(), name: type === 'audio' ? 'Sound layer' : 'Overlay', type, muted: false, hidden: false, locked: false };
      if (!track) type === 'audio' ? this.project.tracks.push(target) : this.project.tracks.unshift(target);
      const clip = makeClip(asset, target.id, this.time); clip.in = range.in; clip.duration = range.out - range.in;
      this.project.clips.push(clip); this.selected = clip.id;
    });
  }
  async drop(event) {
    event.preventDefault(); this.root.classList.remove('is-dragover');
    const lane = event.target.closest('.ve-lane'); const id = event.dataTransfer.getData('application/x-toolbox-media');
    if (id) { const time = lane ? snapTime((event.clientX - lane.getBoundingClientRect().left) / this.zoom, this.project, null, this.time, this.zoom, this.snap) : undefined; this.addAsset(id, lane?.dataset.track, time); }
    else if (event.dataTransfer.files.length) await this.importFiles([...event.dataTransfer.files]);
  }
  click(event) {
    const action = event.target.closest('[data-action]');
    if (action && !action.disabled) { this.action(action.dataset.action, action); return; }
    const clip = event.target.closest('[data-clip]'); if (clip) this.select(clip.dataset.clip);
  }
  action(action, node) {
    if (this.exportController && !['cancel-export', 'close-dialog'].includes(action)) return;
    const clip = this.current();
    if (['split', 'duplicate', 'delete', 'ripple-delete', 'reset', 'detach', 'keyframe-add', 'keyframe-delete', 'animation-clear', 'look', 'fade-preset', 'dissolve'].includes(action) && (!clip || this.project.tracks.find(t => t.id === clip.track)?.locked)) return;
    switch (action) {
      case 'cancel-import': this.importController?.abort(); break;
      case 'quick-merge': this.quickPanel === videoMergerPanel ? this.closeQuickTool() : this.openQuickTool('merge'); break;
      case 'quick-audio': this.quickPanel === addAudioPanel ? this.closeQuickTool() : this.openQuickTool('add-audio'); break;
      case 'quick-close': this.closeQuickTool(); break;
      case 'mode-express': case 'mode-pro': this.applyMode(action.slice(5)); break;
      case 'express-section': this.expressSection = node.dataset.section; this.action('panel-inspector'); this.renderInspector(); break;
      case 'captions': this.dialog(`<h2>Captions</h2><p>Add editable captions from an SRT or WebVTT file, or write a caption at the playhead. Captions appear in your exported video.</p><div class="ve-dialog-actions">${button('import-captions', 'Import captions', 'import')}${button('add-caption', 'Write caption', 'text')}${button('export-captions', 'Download SRT', 'export', '', this.project.clips.some(c => c.caption) ? '' : 'disabled')}</div>`); break;
      case 'import-captions': this.q('.ve-caption-input').click(); break;
      case 'add-caption': { const previous = this.selected; this.q('.ve-dialog').close(); this.action('title'); if (this.selected !== previous && this.current()?.type === 'title') { this.current().caption = true; this.current().fontSize = 58; this.current().y = 36; this.current().name = 'Caption'; this.changed(); } break; }
      case 'export-captions': download(new Blob([serializeCaptions(this.project)], { type: 'text/plain' }), `${safeName(this.project.name)}.srt`); break;
      case 'mixer': if (this.mode === 'pro') this.mixerDialog(); break;
      case 'mixer-solo': case 'mixer-mute': { const track = this.project.tracks.find(t => t.id === node.dataset.track); if (!track) break; this.edit(() => { const key = action === 'mixer-solo' ? 'solo' : 'muted'; track[key] = !track[key]; }); this.mixerDialog(); break; }
      case 'detach': this.detachAudio(); break;
      case 'dissolve': { const before = clone(this.project); if (dissolveFromPrevious(this.project, clip.id)) { this.pause(); this.history.push(before); this.changed(); this.status('Dissolve added with an audio crossfade. Later clips on this track move earlier.'); } else this.status('Place this clip immediately after another clip on the same track first.', true); break; }
      case 'keyframe-add': {
        if (this.mode !== 'pro') break;
        const key = this.animationKey, input = this.q('.ve-animation-value');
        if (!input || !input.checkValidity()) { input?.reportValidity(); break; }
        if (this.time < clip.start || this.time > endOf(clip)) { this.status('Move the playhead inside this clip to set a keyframe.', true); break; }
        this.edit(() => setKeyframe(clip, key, (this.time - clip.start) / clip.duration, +input.value)); break;
      }
      case 'keyframe-seek': { const point = clip?.keyframes?.[this.animationKey]?.[+node.dataset.index]; if (point) this.seek(clip.start + point.time * clip.duration); break; }
      case 'keyframe-delete': this.edit(() => { clip.keyframes?.[this.animationKey]?.splice(+node.dataset.index, 1); }); break;
      case 'animation-clear': this.edit(() => { if (clip.keyframes) delete clip.keyframes[this.animationKey]; }); break;
      case 'look': this.edit(() => { const looks = { Original: [100,100,100], Vivid: [102,112,125], Soft: [108,90,85], Mono: [100,110,0] }; const values = looks[node.dataset.look]; if (values) [clip.brightness, clip.contrast, clip.saturation] = values; }); break;
      case 'fade-preset': this.edit(() => { clip.fadeIn = clip.fadeOut = Math.min(+node.dataset.seconds, clip.duration / 2); delete clip.audioFadeIn; delete clip.audioFadeOut; }); break;
      case 'import': this.q('.ve-file-input').click(); break;
      case 'pick-media': this.pickMedia(); break;
      case 'open': this.q('.ve-project-input').click(); break;
      case 'save': this.saveProject(); break;
      case 'new': if (this.importing || this.savingProject) break; if ((this.assets.size || this.project.clips.length) && !confirm('Start a new project? Save a project file first if you want to keep this edit.')) break; this.replaceProject(newProject(), new Map()); break;
      case 'restore': this.restoreDraft(); break;
      case 'download-recovery': if (this.recovery) this.saveProject(this.recovery); break;
      case 'dismiss-legacy': this.q('.ve-legacy-recovery').hidden = true; break;
      case 'review-legacy': this.dialog(`<h2>Recover older project</h2><p>This older project has no recorded account owner. Confirm that it is your project to copy it into this account. Your current edit stays open.</p><p class="ve-legacy-status" role="status"></p>${button('claim-legacy', 'This is my project', null, 've-primary')}`); break;
      case 'claim-legacy': this.recoverLegacy(); break;
      case 'dismiss-restore': this.q('.ve-recovery').hidden = true; this.recovery = null; break;
      case 'add-asset': this.addAsset(node.dataset.id); break;
      case 'source': this.sourceDialog(node.dataset.id); break;
      case 'source-mark-in': case 'source-mark-out': { const media = this.q('.ve-source-media'); if (Number.isFinite(media?.currentTime)) this.q(action === 'source-mark-in' ? '.ve-source-in' : '.ve-source-out').value = frameTime(media.currentTime, this.project.fps); break; }
      case 'source-add': case 'source-overlay': {
        const asset = this.assets.get(node.dataset.id); if (!asset) break;
        const range = { in: +this.q('.ve-source-in').value, out: +this.q('.ve-source-out').value };
        if (!Number.isFinite(range.in) || !Number.isFinite(range.out) || range.in < 0 || range.out > asset.duration || range.out - range.in < 1 / this.project.fps) { this.q('.ve-source-error').textContent = 'Set an out point after the in point, within the source duration.'; break; }
        this.q('.ve-source-media')?.pause?.(); this.q('.ve-dialog').close();
        if (action === 'source-overlay') this.addLayer(asset.id, range); else this.addAsset(asset.id, undefined, undefined, range); break;
      }
      case 'play': this.play(); break;
      case 'start': this.seek(0); break;
      case 'previous-frame': this.pause(); this.seek(this.time - 1 / this.project.fps); break;
      case 'next-frame': this.pause(); this.seek(this.time + 1 / this.project.fps); break;
      case 'undo': this.pause(); this.project = this.history.undo(this.project); if (!this.current()) this.selected = this.project.clips.at(-1)?.id; this.changed(); break;
      case 'redo': this.pause(); this.project = this.history.redo(this.project); if (!this.current()) this.selected = this.project.clips.at(-1)?.id; this.changed(); break;
      case 'split': { const before = clone(this.project); const right = splitClip(this.project, this.selected, this.time); if (right) { this.history.push(before); this.selected = right.id; this.changed(); } else this.status('Place the playhead inside the selected clip to split it.'); break; }
      case 'duplicate': if (this.project.clips.length >= 500) { this.status('This project has reached the 500 clip limit.', true); break; } this.edit(() => { const copy = { ...clone(clip), id: uid(), start: endOf(clip) }; this.project.clips.push(copy); this.selected = copy.id; }); break;
      case 'delete': case 'ripple-delete': this.edit(() => { removeClip(this.project, this.selected, action === 'ripple-delete'); this.selected = null; }); break;
      case 'reset': this.edit(() => { Object.assign(clip, { x: 0, y: 0, scale: 100, rotation: 0, fit: 'contain', flip: false, opacity: 100, brightness: 100, contrast: 100, saturation: 100, volume: 100, fadeIn: 0, fadeOut: 0 }); delete clip.keyframes; delete clip.audioFadeIn; delete clip.audioFadeOut; }); break;
      case 'snap': this.snap = !this.snap; this.q('[data-action="snap"]').setAttribute('aria-pressed', String(this.snap)); break;
      case 'title': { if (this.project.clips.length >= 500) break; const track = this.project.tracks.find(t => t.type === 'video' && !t.locked); if (!track) { this.status('Unlock a video track to add a title.', true); break; } this.expressSection = 'Typography'; this.edit(() => { const title = makeTitle(track.id, this.time); this.project.clips.push(title); this.selected = title.id; }); this.action('panel-inspector'); break; }
      case 'add-video-track': case 'add-audio-track': { if (this.project.tracks.length >= 20) { this.status('This project has reached the 20 track limit.', true); break; } const type = action === 'add-video-track' ? 'video' : 'audio'; this.edit(() => { const track = { id: uid(), name: type === 'video' ? 'Video layer' : 'Audio layer', type, hidden: false, muted: false, locked: false }; type === 'video' ? this.project.tracks.unshift(track) : this.project.tracks.push(track); }); break; }
      case 'track-mute': case 'track-hide': case 'track-lock': this.edit(() => { const t = this.project.tracks.find(t => t.id === node.dataset.track); const key = { 'track-mute': 'muted', 'track-hide': 'hidden', 'track-lock': 'locked' }[action]; t[key] = !t[key]; }); break;
      case 'fit': this.zoom = clamp((this.q('.ve-timeline-scroll').clientWidth - 40) / Math.max(5, durationOf(this.project)), 12, 180); this.q('.ve-zoom input').value = this.zoom; this.renderTimeline(); break;
      case 'panel-media': case 'panel-inspector': this.q('.ve-workspace').dataset.panel = action === 'panel-media' ? 'media' : 'inspector'; for (const el of this.root.querySelectorAll('.ve-panel-tabs button')) { const active = el.dataset.action === action; el.classList.toggle('is-active', active); el.setAttribute('aria-pressed', active); } break;
      case 'sequence': this.sequenceDialog(); break;
      case 'apply-sequence': this.applySequence(); break;
      case 'export': this.exportDialog(); break;
      case 'render-export': this.runExport(); break;
      case 'cancel-export': this.cancelExport(); break;
      case 'download-export': if (this.output) download(this.output, `${safeName(this.project.name)}.${this.outputFormat}`); break;
      case 'save-export': this.saveExport(); break;
      case 'close-dialog': if (this.exportController) this.cancelExport(); else { this.q('.ve-source-media')?.pause?.(); this.q('.ve-dialog').close(); } break;
      case 'help': this.dialog(`<h2>A few shortcuts. A faster edit.</h2><dl class="ve-shortcuts">${[['Space', 'Play / pause'], ['← / →', 'Step one frame'], ['Shift + ← / →', 'Jump one second'], ['Home / End', 'Sequence start / end'], ['S', 'Split selected clip at playhead'], ['Delete', 'Delete selected clip'], ['Shift + Delete', 'Ripple delete on this track'], ['Ctrl / ⌘ + D', 'Duplicate selected clip'], ['Ctrl / ⌘ + Z', 'Undo'], ['Ctrl / ⌘ + Shift + Z', 'Redo'], ['Ctrl / ⌘ + S', 'Save portable project'], ['N', 'Toggle snapping']].map(([key, text]) => `<div><dt><kbd>${key}</kbd></dt><dd>${text}</dd></div>`).join('')}</dl><p>Drag clips between matching tracks. Drag either edge to trim. Shift temporarily disables snapping. Use the inspector for exact values.</p>`); break;
    }
  }
  change(event) {
    const input = event.target;
    if (input.matches('.ve-animation-property')) { this.animationKey = input.value; this.renderInspector(); return; }
    if (input.matches('[data-track-gain]')) { const track = this.project.tracks.find(t => t.id === input.dataset.trackGain); if (track && input.checkValidity()) { this.edit(() => { track.gain = +input.value; }); } return; }
    if (input.matches('.ve-project-name')) { this.edit(() => { this.project.name = input.value.trim().slice(0, 100) || 'Untitled sequence'; }); return; }
    if (!input.dataset.prop) return;
    const clip = this.current(); if (!clip || this.project.tracks.find(t => t.id === clip.track)?.locked) return;
    const key = input.dataset.prop; const numeric = !['text', 'color', 'textAlign', 'fit', 'flip'].includes(key);
    const value = key === 'flip' ? input.checked : numeric ? Number(input.value) : input.value;
    if (numeric && (!Number.isFinite(value) || (input.min !== '' && value < Number(input.min)) || (input.max !== '' && value > Number(input.max)))) { this.status('Enter a value within the field’s range.', true); this.renderInspector(); return; }
    const before = this.rangeEdit?.clipId === clip.id && this.rangeEdit?.key === key ? this.rangeEdit.before : clone(this.project);
    this.rangeEdit = null; const asset = this.assets.get(clip.assetId);
    if (key === 'speed') { clip.duration = clip.duration * clip.speed / value; clip.speed = value; }
    else clip[key] = value;
    if (['start', 'duration'].includes(key)) clip[key] = frameTime(clip[key], this.project.fps);
    if (asset && ['audio', 'video'].includes(clip.type)) {
      clip.in = clamp(clip.in, 0, Math.max(0, asset.duration - clip.speed / this.project.fps));
      clip.duration = Math.max(1 / this.project.fps, Math.min(clip.duration, (asset.duration - clip.in) / clip.speed));
    }
    clip.fadeIn = Math.min(clip.fadeIn, clip.duration); clip.fadeOut = Math.min(clip.fadeOut, clip.duration);
    if (['fadeIn', 'fadeOut'].includes(key)) delete clip[key === 'fadeIn' ? 'audioFadeIn' : 'audioFadeOut'];
    for (const prop of ['audioFadeIn', 'audioFadeOut']) if (clip[prop] !== undefined) clip[prop] = Math.min(clip[prop], clip.duration);
    try { validateProject(this.project, [...this.assets.values()].map(metadata)); }
    catch { this.project = before; this.renderInspector(); this.status('That value exceeds the source or sequence limits.', true); return; }
    this.pause(); this.history.push(before); this.changed();
  }
  key(event) {
    if (event.target.closest('input, textarea, select, dialog') || this.exportController) return;
    const mod = event.ctrlKey || event.metaKey; let action;
    if (mod && event.key.toLowerCase() === 'z') action = event.shiftKey ? 'redo' : 'undo';
    else if (mod && event.key.toLowerCase() === 's') action = 'save';
    else if (mod && event.key.toLowerCase() === 'd') action = 'duplicate';
    else if (event.key === ' ' && !event.target.closest('button')) action = 'play';
    else if (event.key === 'Delete' || event.key === 'Backspace') action = event.shiftKey ? 'ripple-delete' : 'delete';
    else if (event.key.toLowerCase() === 's' && !mod) action = 'split';
    else if (event.key.toLowerCase() === 'n' && !mod) action = 'snap';
    else if (event.key === 'Home') { this.seek(0); action = ''; }
    else if (event.key === 'End') { this.seek(durationOf(this.project)); action = ''; }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { this.pause(); this.seek(this.time + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 1 / this.project.fps)); action = ''; }
    else if (event.key === 'Enter' && event.target.closest('[data-clip]')) { this.select(event.target.closest('[data-clip]').dataset.clip); action = ''; }
    if (action !== undefined) { event.preventDefault(); event.stopPropagation(); if (action) this.action(action); }
  }
  pointerDown(event) {
    if (event.button !== 0 || this.exportController) return;
    const target = event.target.closest('[data-clip]'); const ruler = event.target.closest('.ve-ruler');
    if (!target && !ruler) return;
    event.preventDefault(); this.pause(); this.root.focus({ preventScroll: true });
    if (ruler) { this.drag = { kind: 'seek' }; this.seek((event.clientX - ruler.getBoundingClientRect().left) / this.zoom); }
    else {
      this.selected = target.dataset.clip; const clip = this.current();
      if (this.project.tracks.find(t => t.id === clip.track)?.locked) { this.select(clip.id); return; }
      this.drag = { kind: event.target.dataset.edge || 'move', x: event.clientX, clip: clone(clip), before: clone(this.project), element: target };
      target.classList.add('is-dragging'); this.renderInspector();
    }
    this.root.setPointerCapture(event.pointerId);
  }
  pointerMove(event) {
    const d = this.drag; if (!d) return;
    if (d.kind === 'seek') { this.seek((event.clientX - this.q('.ve-ruler').getBoundingClientRect().left) / this.zoom); return; }
    const clip = this.current(); if (!clip) return;
    const delta = (event.clientX - d.x) / this.zoom;
    Object.assign(clip, d.clip);
    const snapping = this.snap && !event.shiftKey;
    if (d.kind === 'move') {
      clip.start = snapTime(d.clip.start + delta, this.project, clip.id, this.time, this.zoom, snapping);
      const lane = document.elementFromPoint(event.clientX, event.clientY)?.closest('.ve-lane');
      const track = this.project.tracks.find(t => t.id === lane?.dataset.track);
      if (track && !track.locked && track.type === (clip.type === 'audio' ? 'audio' : 'video')) { clip.track = track.id; if (d.element.parentNode !== lane) lane.appendChild(d.element); }
    } else {
      const time = snapTime((d.kind === 'start' ? d.clip.start : endOf(d.clip)) + delta, this.project, clip.id, this.time, this.zoom, snapping);
      const asset = this.assets.get(clip.assetId);
      trimClip(clip, d.kind, time, ['image', 'title'].includes(clip.type) ? Infinity : asset.duration, this.project.fps);
    }
    d.element.style.left = `${clip.start * this.zoom}px`; d.element.style.width = `${Math.max(2, clip.duration * this.zoom)}px`;
    this.preview.draw(); this.status(`${clip.name} · ${timecode(clip.start, this.project.fps)} → ${timecode(endOf(clip), this.project.fps)}`);
  }
  pointerUp(event) {
    const d = this.drag; if (!d) return; this.drag = null;
    if (this.root.hasPointerCapture(event.pointerId)) this.root.releasePointerCapture(event.pointerId);
    if (d.kind !== 'seek') {
      try { validateProject(this.project, [...this.assets.values()].map(metadata)); }
      catch { this.project = d.before; this.render(); this.status('Keep the clip within its source and the 24-hour sequence limit.', true); return; }
      if (JSON.stringify(d.before) !== JSON.stringify(this.project)) { this.history.push(d.before); this.changed(); } else this.select(this.selected);
    }
  }
  cancelDrag() { if (this.drag?.before) { this.project = this.drag.before; this.render(); } this.drag = null; }
  scheduleSave() {
    clearTimeout(this.saveTimer); this.savedLocally = false; this.q('.ve-save-state').textContent = 'Saving local draft…';
    this.q('.ve-recovery').hidden = true; this.recovery = null;
    const generation = this.generation = (this.generation || 0) + 1;
    this.saveTimer = setTimeout(() => this.persist(generation), 500);
  }
  snapshot() { return { project: clone(this.project), assets: [...this.assets.values()].map(a => ({ ...metadata(a), file: a.file, previewFile: a.previewFile, renderFile: a.renderFile })) }; }
  async persist(generation = this.generation) {
    const snapshot = this.snapshot();
    try { await this.drafts.draft('put', snapshot); if (!this.closed && generation === this.generation) { this.savedLocally = true; this.q('.ve-save-state').textContent = 'Draft saved on this device'; } }
    catch (error) { if (!this.closed) { this.savedLocally = false; this.q('.ve-save-state').textContent = 'Draft not saved · download a project'; this.status(error.code ? error.message : 'Your edit is still open. Save a project file to protect it from storage limits.', true); } }
  }
  async saveProject(recovery = null) {
    if (this.savingProject || this.importing) return;
    this.savingProject = true; this.status('Packing project and original media…');
    const snapshot = recovery || this.snapshot();
    try {
      const { default: JSZip } = await import('jszip'); const zip = new JSZip();
      const assets = snapshot.assets.map((a, index) => { const path = `media/${index}`; zip.file(path, a.file); const { file, previewFile, renderFile, ...rest } = a; const previewPath = previewFile ? `media/preview-${index}` : undefined; if (previewFile) zip.file(previewPath, previewFile); const renderPath = renderFile ? `media/render-${index}` : undefined; if (renderFile) zip.file(renderPath, renderFile); return { ...rest, path, previewPath, previewMime: previewFile?.type, renderPath, renderMime: renderFile?.type }; });
      zip.file('project.json', JSON.stringify({ project: snapshot.project, assets }, null, 2));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      if (!this.closed) { download(blob, `${safeName(snapshot.project.name)}.toolbox-video`); this.status('Project saved with all source media. Open it here to keep editing.'); }
    } catch (error) { this.status(`Project could not be saved: ${error.message}`, true); }
    finally { this.savingProject = false; }
  }
  async loadSnapshot(snapshot, getFile) {
    const signal = this.importController.signal;
    const check = () => { if (this.closed || signal.aborted) throw new DOMException('Import cancelled', 'AbortError'); };
    check();
    const project = validateProject(snapshot.project, snapshot.assets); const assets = new Map();
    try {
      for (const data of snapshot.assets) {
        check(); const file = await getFile(data); check();
        const asset = await readMedia(file, { signal, id: data.id, progress: (value, message) => this.importProgress(value, message), cached: data.previewFile || data.renderFile ? { previewFile: data.previewFile, renderFile: data.renderFile, type: data.type, probe: { width: data.width, height: data.height, duration: data.duration, hdr: data.hdr, codec: data.codec } } : undefined }); assets.set(asset.id, asset); check();
      }
      validateProject(project, [...assets.values()].map(metadata));
      check();
      this.replaceProject(project, assets); this.status('Project restored. All source media is linked.');
    } catch (error) { for (const a of assets.values()) URL.revokeObjectURL(a.url); throw error; }
  }
  async openProject(file) {
    if (this.importing) return;
    if ((this.assets.size || this.project.clips.length) && !confirm('Replace the current edit with this project? Save your current project first if you need it.')) return;
    this.beginImport();
    try {
      if (file.size > 1024 ** 3) throw new Error('This project archive exceeds the 1 GB browser limit.');
      this.importProgress(0, 'Opening project…'); const { default: JSZip } = await import('jszip'); const zip = await JSZip.loadAsync(file);
      const manifest = zip.file('project.json'); if (!manifest) throw new Error('This archive contains no Toolbox video project.');
      const text = await manifest.async('string'); if (text.length > 2_000_000) throw new Error('The project manifest is too large.');
      const snapshot = JSON.parse(text);
      await this.loadSnapshot(snapshot, async data => {
        if (!/^media\/\d+$/.test(data.path) || !zip.file(data.path)) throw new Error(`Missing source media: ${data.name}`);
        const blob = await zip.file(data.path).async('blob');
        if (data.previewPath && /^media\/preview-\d+$/.test(data.previewPath) && zip.file(data.previewPath)) data.previewFile = new File([await zip.file(data.previewPath).async('blob')], 'preview', { type: data.previewMime || '' });
        if (data.renderPath && /^media\/render-\d+$/.test(data.renderPath) && zip.file(data.renderPath)) data.renderFile = new File([await zip.file(data.renderPath).async('blob')], 'compatible.' + (data.renderMime === 'video/mp4' ? 'mp4' : 'webm'), { type: data.renderMime || '' });
        return new File([blob], data.name, { type: data.mime });
      });
    } catch (error) { this.status(error.name === 'AbortError' ? 'Opening cancelled. Your current edit is intact.' : error.message, error.name !== 'AbortError'); }
    finally { this.endImport(); }
  }
  async restoreDraft() {
    if (!this.recovery || this.importing) return;
    if ((this.assets.size || this.project.clips.length) && !confirm('Replace the current edit with the recovery copy? Download your current project first to keep both.')) return;
    this.beginImport();
    try { await this.loadSnapshot(this.recovery, data => data.file); }
    catch (error) { this.status(error.name === 'AbortError' ? 'Restore cancelled. Your current edit is intact.' : `Draft could not be restored: ${error.message}`, error.name !== 'AbortError'); }
    finally { this.endImport(); }
  }
  async recoverLegacy() {
    try {
      const recovery = await this.drafts.claimLegacy();
      if (this.closed) return;
      this.q('.ve-dialog').close();
      this.recovery = recovery; this.q('.ve-recovery').hidden = false; this.q('.ve-legacy-recovery').hidden = true;
      this.status('Older project copied to this account. Restore it or download a separate copy.');
    } catch (error) { const state = this.q('.ve-legacy-status'); if (state) state.textContent = error.message; this.status(error.message, true); }
  }
  replaceProject(project, assets) {
    this.pause(); clearTimeout(this.saveTimer); this.preview.destroy();
    for (const asset of this.assets.values()) URL.revokeObjectURL(asset.url);
    this.project = project; this.assets = assets; this.history = new History(); this.selected = null; this.time = 0; this.output = null;
    this.preview = new Preview(this.q('canvas'), () => this.project, () => this.assets, time => this.onTime(time), message => this.status(message, true));
    this.q('.ve-recovery').hidden = true; this.recovery = null; this.changed();
  }
  dialog(content) { this.pause(); this.q('.ve-dialog-content').innerHTML = `<div class="ve-dialog-close">${small('close-dialog', 'Close dialog', 'close')}</div>${content}`; if (!this.q('.ve-dialog').open) this.q('.ve-dialog').showModal(); }
  sequenceDialog() {
    this.dialog(`<h2>Sequence settings</h2><p>Choose the canvas for your story. Clip timing stays in seconds when the frame rate changes.</p><label class="ve-field"><span>Frame</span><select class="ve-frame-select">${[['1920x1080', 'Landscape · 1920 × 1080'], ['1280x720', 'Landscape · 1280 × 720'], ['1080x1920', 'Portrait · 1080 × 1920'], ['1080x1080', 'Square · 1080 × 1080'], ['1080x1350', 'Social · 1080 × 1350'], ['3840x2160', '4K · 3840 × 2160']].map(([v, label]) => `<option value="${v}" ${v === `${this.project.width}x${this.project.height}` ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="ve-field"><span>Frame rate</span><select class="ve-fps-select">${[24, 25, 30, 60].map(n => `<option ${n === this.project.fps ? 'selected' : ''}>${n}</option>`).join('')}</select></label><p class="ve-field-note">Large frames require more browser memory and take longer to export.</p>${button('apply-sequence', 'Apply settings', null, 've-primary')}`);
  }
  applySequence() {
    const [width, height] = this.q('.ve-frame-select').value.split('x').map(Number); const fps = +this.q('.ve-fps-select').value;
    // A lower frame rate must not make a previously valid short clip invalid.
    if (this.project.clips.some(c => c.duration + 1e-8 < 1 / fps)) { this.status('One or more clips are shorter than a frame at that rate. Extend them before changing the frame rate.', true); return; }
    this.edit(() => { Object.assign(this.project, { width, height, fps }); }); this.q('.ve-dialog').close();
  }
  exportDialog() {
    if (!this.project.clips.length) return;
    this.dialog(`<h2>Export your sequence</h2><p>${timecode(durationOf(this.project), this.project.fps)} · ${this.project.width} × ${this.project.height} · ${this.project.fps} fps</p><div class="ve-field-grid"><label class="ve-field"><span>Format</span><select class="ve-export-format"><option value="mp4">MP4 · H.264 / AAC</option><option value="webm">WebM · VP8 / Opus</option></select></label><label class="ve-field"><span>Quality</span><select class="ve-export-quality"><option value="high">High quality</option><option value="compact">Smaller file</option></select></label></div><p class="ve-export-note">Your media is processed on this device. First export downloads the encoding engine (about 30 MB). Keep this tab open while it renders.</p><div class="ve-export-progress" hidden><progress max="1" value="0"></progress><span role="status" aria-live="polite"></span></div><div class="ve-dialog-actions">${button('render-export', 'Render video', 'export', 've-primary')}${button('cancel-export', 'Cancel export', null, '', 'hidden')}${button('download-export', 'Download video', 'export', 've-primary', 'hidden')}${button('save-export', 'Save to Files', 'folder', '', 'hidden')}</div>`);
  }
  async runExport() {
    if (this.exportController) return;
    this.pause(); this.output = null;
    const controller = this.exportController = new AbortController();
    const format = this.q('.ve-export-format').value; const quality = this.q('.ve-export-quality').value;
    this.q('[data-action="render-export"]').hidden = true; this.q('[data-action="cancel-export"]').hidden = false;
    this.q('.ve-export-progress').hidden = false; this.q('.ve-export-format').disabled = this.q('.ve-export-quality').disabled = true;
    this.q('.ve-edit-area').inert = true;
    try {
      validateProject(this.project, [...this.assets.values()].map(metadata));
      const { exportProject } = await import('../lib/video-editor/export.js');
      this.output = await exportProject(clone(this.project), this.assets, { format, quality }, { signal: controller.signal, progress: (value, label) => {
        if (this.closed) return; this.q('.ve-export-progress progress').value = value; this.q('.ve-export-progress span').textContent = `${label} ${value > 0 ? `${Math.round(value * 100)}%` : ''}`;
      } });
      if (this.closed) return;
      this.scheduleSave(); this.outputFormat = format; this.q('[data-action="download-export"]').hidden = false; this.q('[data-action="save-export"]').hidden = false; this.q('.ve-export-progress span').textContent = `Ready · ${(this.output.size / 1024 / 1024).toFixed(1)} MB`;
      this.context.analytics?.completed?.(); this.status('Export complete. Download your video from the export window.');
    } catch (error) { if (!this.closed) { this.q('.ve-export-progress span').textContent = error.name === 'AbortError' ? 'Export cancelled. Your edit is intact.' : error?.message || String(error); this.q('[data-action="render-export"]').hidden = false; } }
    finally { this.exportController = null; if (!this.closed) { this.q('.ve-edit-area').inert = false; this.q('[data-action="cancel-export"]').hidden = true; this.q('.ve-export-format').disabled = this.q('.ve-export-quality').disabled = false; } }
  }
  cancelExport() { if (this.exportController) { this.exportController.abort(); this.status('Cancelling export…'); } }
  mixerDialog() {
    this.dialog(`<h2>Track mixer</h2><p>Balance the sequence. Solo isolates a track’s sound; mute silences it. Picture visibility stays independent.</p><div class="ve-mixer">${this.project.tracks.map(t => `<div class="ve-mixer-channel"><strong>${esc(t.name)}</strong><label class="ve-field"><span>Level (%)</span><input type="number" min="0" max="200" step="1" value="${t.gain ?? 100}" data-track-gain="${t.id}"></label><div>${button('mixer-solo', 'Solo', null, '', `data-track="${t.id}" aria-pressed="${!!t.solo}"`)}${button('mixer-mute', 'Mute', null, '', `data-track="${t.id}" aria-pressed="${!!t.muted}"`)}</div></div>`).join('')}</div>`);
  }
  sourceDialog(id) {
    const asset = this.assets.get(id); if (!asset) return;
    this.pause();
    const media = asset.type === 'image' ? `<img class="ve-source-media" src="${esc(asset.url)}" alt="${esc(asset.name)}">` : `<${asset.type} class="ve-source-media" src="${esc(asset.url)}" controls playsinline preload="metadata"></${asset.type}>`;
    this.dialog(`<h2>${esc(asset.name)}</h2>${media}<div class="ve-field-grid"><label class="ve-field"><span>Source in (seconds)</span><input class="ve-source-in" type="number" min="0" max="${asset.duration}" step="0.01" value="0"></label><label class="ve-field"><span>Source out (seconds)</span><input class="ve-source-out" type="number" min="0" max="${asset.duration}" step="0.01" value="${asset.duration}"></label></div><div class="ve-dialog-actions">${asset.type !== 'image' ? button('source-mark-in', 'Mark in', null) + button('source-mark-out', 'Mark out', null) : ''}${button('source-add', 'Add selection', 'plus', 've-primary', `data-id="${asset.id}"`)}${button('source-overlay', asset.type === 'audio' ? 'Add sound layer' : 'Add as overlay', 'plus', '', `data-id="${asset.id}"`)}</div><p class="ve-source-error" role="status"></p>`);
  }
  detachAudio() {
    const clip = this.current(); if (clip?.type !== 'video' || this.project.clips.length >= 500) return;
    const track = this.project.tracks.find(t => t.type === 'audio' && !t.locked);
    if (!track) { this.status('Add or unlock an audio track first.', true); return; }
    this.edit(() => {
      const audio = { ...clone(clip), id: uid(), type: 'audio', track: track.id, name: `${clip.name} · audio` };
      audio.keyframes = clip.keyframes?.volume ? { volume: clone(clip.keyframes.volume) } : {};
      clip.volume = 0; if (clip.keyframes) delete clip.keyframes.volume;
      this.project.clips.push(audio); this.selected = audio.id; this.expressSection = 'Fades & sound';
    });
    this.status('Audio detached. The video is muted; its audio clip can now be edited independently.');
  }
  async importCaptions(file) {
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a caption file smaller than 2 MB.');
      const text = await file.text(); if (this.closed || this.exportController) return;
      if (this.project.tracks.length >= 20) throw new Error('Remove a track before adding a caption track.');
      const track = { id: uid(), name: 'Captions', type: 'video', muted: false, hidden: false, locked: false };
      const clips = parseCaptions(text, track.id, this.project.fps);
      if (this.project.clips.length + clips.length > 500) throw new Error('These captions exceed the project’s 500 clip limit.');
      this.edit(() => { this.project.tracks.unshift(track); this.project.clips.push(...clips); this.selected = clips[0].id; this.expressSection = 'Typography'; });
      this.q('.ve-dialog').close(); this.action('panel-inspector'); this.seek(clips[0].start); this.status(`${clips.length} editable captions added.`);
    } catch (error) { this.status(error.message, true); }
  }
  async pickMedia() {
    try {
      const { pickWork, handoffBlob } = await import('../lib/interop.js');
      const picked = await pickWork({ kinds: ['video', 'audio', 'image'], multiple: true, title: 'Add media to your project' });
      if (!picked || this.closed) return;
      const files = [];
      for (const item of Array.isArray(picked) ? picked : [picked]) { const blob = await handoffBlob(item); if (blob) files.push(new File([blob], item.name || 'Media', { type: blob.type })); }
      if (!this.closed) await this.importFiles(files);
    } catch (error) { this.status(`Media could not be opened: ${error.message}`, true); }
  }
  async saveExport() {
    if (!this.output) return;
    const item = { kind: 'video', name: `${safeName(this.project.name)}.${this.outputFormat}`, blob: this.output, from: 'video-editor' };
    try { const { saveToFiles, publish } = await import('../lib/interop.js'); const path = await saveToFiles(item); if(!path) return; publish(item); this.status(`Saved to Files: ${path}`); }
    catch (error) { this.status(`Could not save to Files: ${error.message}`, true); }
  }
  async setArtifact(artifact) {
    if (!artifact) return;
    try {
      const { handoffBlob } = await import('../lib/interop.js');
      let blob = artifact.data instanceof Blob ? artifact.data : artifact.data instanceof ArrayBuffer || ArrayBuffer.isView(artifact.data)
        ? new Blob([artifact.data], { type: artifact.mime || 'application/octet-stream' }) : await handoffBlob(artifact);
      if (blob && !this.closed) await this.importFiles([new File([blob], artifact.name || 'Imported media', { type: blob.type })]);
    } catch (error) { this.status(`Media could not be opened: ${error.message}`, true); }
  }
  openQuickTool(which) {
    this.pause();
    this.closeQuickTool(false);
    const wrap = this.q('.ve-quick-wrap');
    const body = this.q('.ve-quick-body');
    const title = this.q('.ve-quick-title');
    const editArea = this.q('.ve-edit-area');
    if (!wrap || !body) return;
    const panel = which === 'merge' ? videoMergerPanel : addAudioPanel;
    if (title) title.textContent = which === 'merge' ? 'Join Video Clips' : 'Add Audio to Video';
    editArea.hidden = true;
    wrap.hidden = false;
    this.quickPanel = panel;
    this.q('[data-action="quick-merge"]')?.setAttribute('aria-pressed', String(which === 'merge'));
    this.q('[data-action="quick-audio"]')?.setAttribute('aria-pressed', String(which === 'add-audio'));
    panel.render(body, this.context);
  }
  closeQuickTool(showEditor = true) {
    if (this.quickPanel) {
      try { this.quickPanel.destroy?.(); } catch { /* ignore */ }
      this.quickPanel = null;
    }
    const wrap = this.q('.ve-quick-wrap');
    const body = this.q('.ve-quick-body');
    const editArea = this.q('.ve-edit-area');
    if (body) body.innerHTML = '';
    if (wrap) wrap.hidden = true;
    if (showEditor && editArea) editArea.hidden = false;
    this.q('[data-action="quick-merge"]')?.setAttribute('aria-pressed', 'false');
    this.q('[data-action="quick-audio"]')?.setAttribute('aria-pressed', 'false');
  }
  destroy() {
    if (this.closed) return;
    this.closeQuickTool(false);
    window.removeEventListener('toolbox:authchange', this.onAccountChange);
    window.removeEventListener('storage', this.onAccountChange);
    this.q('.ve-source-media')?.pause?.();
    clearTimeout(this.saveTimer); if (this.unsaved && !this.savedLocally) this.persist();
    this.closed = true; this.abort.abort(); this.exportController?.abort(); this.preview.destroy();
    for (const asset of this.assets.values()) URL.revokeObjectURL(asset.url); this.assets.clear(); this.output = null;
    this.q('.ve-dialog')?.close?.();
  }
}

let editor;
export default {
  ownFileChrome: true,
  persist: false,
  // Preserve the pre-existing Assistant contract for rotate/crop/resize jobs.
  describe() { return { kind: 'files', accept: 'video/*', minFiles: 1, maxFiles: 1, action: 'Transform video', options: legacyOptions }; },
  async runHeadless(inputs, options = {}, { signal, progress } = {}) {
    if (!inputs?.length) throw new Error('Choose a video to transform.');
    const values = {};
    for (const field of legacyOptions) { const value = String(options[field.key] ?? field.default); if (!field.options.includes(value)) throw new Error(`Unsupported ${field.label.toLowerCase()} option.`); values[field.key] = value; }
    const [{ transformVideo }, { runFFmpeg }] = await Promise.all([import('../lib/media/ops.js'), import('../lib/media/ffmpeg.js')]);
    const source = inputs[0]; const extension = source.name?.match(/\.([a-z0-9]{1,8})$/i)?.[1] || 'mp4'; const name = `source.${extension}`;
    const data = source.data instanceof Blob ? new Uint8Array(await source.data.arrayBuffer()) : source.data;
    const job = transformVideo([name], values);
    const output = await runFFmpeg([{ name, data }], job.args, job.output, { signal, onProgress: progress });
    return { files: [{ name: `${safeName(source.name?.replace(/\.[^.]+$/, '') || 'video')}-edited.${values.format}`, data: output }], preview: 'video' };
  },
  render(container, context = {}) { editor?.destroy(); editor = new Editor(container, context); },
  destroy() { editor?.destroy(); editor = null; },
  setArtifact(artifact) { return editor?.setArtifact(artifact); },
  getArtifact() { return editor?.output ? { kind: 'video', name: `${safeName(editor.project.name)}.${editor.outputFormat}`, data: editor.output, blob: editor.output, mime: editor.output.type } : null; },
};
