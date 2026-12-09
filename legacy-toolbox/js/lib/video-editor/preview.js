import { endOf, envelope, audioEnvelope, visualGeometry, clamp, trackGain } from './model.js';
import { animatedClip } from './animation.js';

// The same transparent title raster is used in the monitor and the encoder.
export function titleCanvas(clip, width, height) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.font = `600 ${clip.fontSize * width / 1920}px ${getComputedStyle(document.documentElement).getPropertyValue('--font-sans') || 'sans-serif'}`;
  ctx.fillStyle = clip.color; ctx.textAlign = clip.textAlign; ctx.textBaseline = 'middle';
  const lines = []; const max = width * 0.86;
  for (const paragraph of clip.text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const trial = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(trial).width > max) { lines.push(line); line = word; } else line = trial;
    }
    lines.push(line);
  }
  const spacing = clip.fontSize * width / 1920 * 1.25;
  const x = clip.textAlign === 'left' ? width * 0.07 : clip.textAlign === 'right' ? width * 0.93 : width / 2;
  if (clip.caption) { ctx.strokeStyle = '#080808'; ctx.lineWidth = Math.max(2, width / 400); ctx.lineJoin = 'round'; }
  lines.forEach((line, i) => {
    const y = height / 2 + (i - (lines.length - 1) / 2) * spacing;
    if (clip.caption) ctx.strokeText(line, x, y, max);
    ctx.fillText(line, x, y, max);
  });
  return canvas;
}

export class Preview {
  constructor(canvas, getProject, getAssets, onTime, onError) {
    this.canvas = canvas; this.project = getProject; this.assets = getAssets; this.onTime = onTime; this.onError = onError;
    this.nodes = new Map(); this.titles = new Map(); this.time = 0; this.playing = false; this.frame = 0;
  }
  media(clip, asset) {
    let entry = this.nodes.get(clip.id);
    if (entry && entry.assetId !== asset.id) { this.release(clip.id); entry = null; }
    if (entry) return entry;
    const element = document.createElement(clip.type === 'audio' ? 'audio' : 'video');
    element.preload = 'auto'; element.playsInline = true; element.src = asset.url;
    entry = { element, assetId: asset.id, gain: null, source: null };
    element.onseeked = () => { if (!this.playing) this.draw(); };
    element.onloadeddata = () => { if (!this.playing) this.draw(); };
    element.onerror = () => this.onError?.(`The preview for “${asset.name}” could not play. Reimport it to prepare a fresh preview.`);
    this.nodes.set(clip.id, entry);
    return entry;
  }
  connect(entry) {
    if (!this.audio || entry.gain) return;
    entry.source = this.audio.createMediaElementSource(entry.element);
    entry.gain = this.audio.createGain(); entry.source.connect(entry.gain); entry.gain.connect(this.audio.destination);
  }
  async play() {
    if (this.playing) return;
    const attempt = this.playEpoch = (this.playEpoch || 0) + 1;
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (Audio) { this.audio ??= new Audio(); await this.audio.resume(); }
    if (this.destroyed || attempt !== this.playEpoch) return;
    this.playing = true; this.originTime = this.time; this.originClock = performance.now();
    this.tick();
  }
  pause() {
    this.playEpoch = (this.playEpoch || 0) + 1;
    this.playing = false; cancelAnimationFrame(this.frame);
    for (const { element } of this.nodes.values()) element.pause();
  }
  seek(time) { this.time = Math.max(0, time); this.originTime = this.time; this.originClock = performance.now(); this.draw(); this.onTime(this.time); }
  tick() {
    if (!this.playing) return;
    this.time = this.originTime + (performance.now() - this.originClock) / 1000;
    this.draw(); this.onTime(this.time);
    if (this.playing) this.frame = requestAnimationFrame(() => this.tick());
  }
  draw() {
    if (this.destroyed) return;
    const p = this.project(); const assets = this.assets(); const canvas = this.canvas;
    // Monitor resolution is bounded independently of the delivery resolution.
    const w = Math.min(1280, p.width); const h = Math.round(w * p.height / p.width);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#080808'; ctx.fillRect(0, 0, w, h);
    const live = new Set();
    const active = p.clips.filter(c => this.time >= c.start && this.time < endOf(c));
    const trackIndex = id => p.tracks.findIndex(t => t.id === id);
    active.sort((a, b) => trackIndex(b.track) - trackIndex(a.track) || a.start - b.start);
    for (const original of active) {
      const c = animatedClip(original, this.time);
      const track = p.tracks.find(t => t.id === c.track);
      const asset = assets.get(c.assetId);
      let source;
      if (c.type === 'title') {
        const key = JSON.stringify([c.text, c.color, c.fontSize, c.textAlign, c.caption, p.width, p.height]);
        if (this.titles.get(c.id)?.key !== key) this.titles.set(c.id, { key, canvas: titleCanvas(c, p.width, p.height) });
        source = this.titles.get(c.id).canvas;
      } else if (c.type === 'image') source = asset?.image;
      else if (asset) {
        const entry = this.media(c, asset); const el = entry.element; live.add(c.id);
        this.connect(entry);
        const target = c.in + (this.time - c.start) * c.speed;
        if (Number.isFinite(el.duration) && !el.seeking && Math.abs(el.currentTime - target) > (this.playing ? 0.15 : 0.001)) el.currentTime = clamp(target, 0, el.duration);
        el.playbackRate = c.speed;
        const volume = trackGain(p, track) * c.volume / 100 * audioEnvelope(c, this.time);
        if (entry.gain) { entry.gain.gain.value = volume; el.volume = 1; } else el.volume = Math.min(1, volume);
        if (this.playing && el.paused) el.play().catch(() => {});
        if (!this.playing && !el.paused) el.pause();
        if (el.readyState >= 2 && c.type === 'video') source = el;
      }
      if (track.hidden || c.type === 'audio' || !source) continue;
      const dim = c.type === 'title' ? { width: p.width, height: p.height } : asset;
      const g = visualGeometry(c, dim, w, h); const sideways = c.rotation % 180 !== 0;
      ctx.save(); ctx.translate(g.cx, g.cy); ctx.rotate(c.rotation * Math.PI / 180); ctx.scale(c.flip ? -1 : 1, 1);
      ctx.globalAlpha = c.opacity / 100 * envelope(c, this.time);
      ctx.filter = `brightness(${c.brightness}%) contrast(${c.contrast}%) saturate(${c.saturation}%)`;
      const dw = sideways ? g.height : g.width; const dh = sideways ? g.width : g.height;
      ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh); ctx.restore();
    }
    for (const [id, entry] of this.nodes) {
      if (!p.clips.some(c => c.id === id)) this.release(id);
      else if (!live.has(id)) entry.element.pause();
    }
    for (const id of this.titles.keys()) if (!p.clips.some(c => c.id === id)) this.titles.delete(id);
  }
  release(id) {
    const entry = this.nodes.get(id); if (!entry) return;
    entry.element.pause(); entry.element.onseeked = null; entry.element.onloadeddata = null; entry.element.onerror = null;
    entry.element.removeAttribute('src'); entry.element.load(); entry.source?.disconnect(); entry.gain?.disconnect();
    this.nodes.delete(id);
  }
  destroy() { this.destroyed = true; this.pause(); for (const id of this.nodes.keys()) this.release(id); this.titles.clear(); this.audio?.close().catch(() => {}); }
}
