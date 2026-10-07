import { animatedProperties, sliceKeyframes } from './animation.js';
// Editing operations are independent of the DOM and never mutate source media.
export const VERSION = 1;
export const uid = () => globalThis.crypto?.randomUUID?.() || `ve-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const clamp = (n, min, max) => Math.max(min, Math.min(max, Number(n) || 0));
export const clone = value => JSON.parse(JSON.stringify(value));
export const endOf = clip => clip.start + clip.duration;
export const durationOf = project => Math.max(0, ...project.clips.map(endOf));
export const frameTime = (seconds, fps = 30) => Math.round(seconds * fps) / fps;
export function timecode(time, fps = 30) {
  const frames = Math.max(0, Math.round(time * fps));
  const s = Math.floor(frames / fps);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, frames % fps].map(n => String(n).padStart(2, '0')).join(':');
}
export function newProject() {
  return { version: VERSION, name: 'Untitled sequence', width: 1920, height: 1080, fps: 30, tracks: [
    { id: 'v2', name: 'Overlay', type: 'video', muted: false, hidden: false, locked: false },
    { id: 'v1', name: 'Video', type: 'video', muted: false, hidden: false, locked: false },
    { id: 'a1', name: 'Audio', type: 'audio', muted: false, hidden: false, locked: false },
    { id: 'a2', name: 'Music', type: 'audio', muted: false, hidden: false, locked: false },
  ], clips: [] };
}
export function makeClip(asset, track, start = 0) {
  return { id: uid(), assetId: asset.id, type: asset.type, name: asset.name, track, start,
    in: 0, duration: asset.type === 'image' ? 5 : asset.duration, speed: 1,
    x: 0, y: 0, scale: 100, rotation: 0, fit: 'contain', flip: false,
    opacity: 100, brightness: 100, contrast: 100, saturation: 100,
    volume: 100, fadeIn: 0, fadeOut: 0 };
}
export function makeTitle(track, start = 0) {
  return { ...makeClip({ id: null, type: 'title', name: 'Title', duration: 5 }, track, start),
    text: 'Your story starts here.', fontSize: 72, color: '#ffffff', textAlign: 'center' };
}
export function splitClip(project, id, time) {
  const clip = project.clips.find(c => c.id === id);
  const tick = 1 / project.fps;
  if (!clip || project.clips.length >= 500 || project.tracks.find(t => t.id === clip.track)?.locked) return null;
  const cut = frameTime(time, project.fps);
  if (cut - clip.start < tick - 1e-8 || endOf(clip) - cut < tick - 1e-8) return null;
  const left = cut - clip.start;
  const right = { ...clone(clip), id: uid(), start: cut, in: clip.in + left * clip.speed,
    duration: clip.duration - left, fadeIn: 0 };
  if (clip.keyframes) {
    right.keyframes = sliceKeyframes(clip, left / clip.duration, 1);
    clip.keyframes = sliceKeyframes(clip, 0, left / clip.duration);
  }
  clip.duration = left; clip.fadeOut = 0;
  clip.fadeIn = Math.min(clip.fadeIn, left);
  right.fadeOut = Math.min(right.fadeOut, right.duration);
  if (clip.audioFadeOut !== undefined) clip.audioFadeOut = 0;
  if (right.audioFadeIn !== undefined) right.audioFadeIn = 0;
  if (clip.audioFadeIn !== undefined) clip.audioFadeIn = Math.min(clip.audioFadeIn, left);
  if (right.audioFadeOut !== undefined) right.audioFadeOut = Math.min(right.audioFadeOut, right.duration);
  project.clips.push(right);
  return right;
}
export function trimClip(clip, edge, time, sourceDuration, fps) {
  const tick = 1 / fps;
  const before = clone(clip);
  if (edge === 'start') {
    const next = clamp(frameTime(time, fps), Math.max(0, clip.start - clip.in / clip.speed), endOf(clip) - tick);
    const delta = next - clip.start;
    clip.in += delta * clip.speed; clip.duration -= delta; clip.start = next;
  } else {
    const available = Number.isFinite(sourceDuration) ? (sourceDuration - clip.in) / clip.speed : 86400;
    clip.duration = clamp(frameTime(time, fps) - clip.start, tick, available);
  }
  clip.fadeIn = Math.min(clip.fadeIn, clip.duration);
  clip.fadeOut = Math.min(clip.fadeOut, clip.duration);
  for (const key of ['audioFadeIn', 'audioFadeOut']) if (clip[key] !== undefined) clip[key] = Math.min(clip[key], clip.duration);
  if (before.keyframes) {
    const offset = (clip.start - before.start) / before.duration;
    clip.keyframes = sliceKeyframes(before, offset, offset + clip.duration / before.duration);
  }
}
export function removeClip(project, id, ripple = false) {
  const clip = project.clips.find(c => c.id === id);
  if (!clip || project.tracks.find(t => t.id === clip.track)?.locked) return false;
  project.clips = project.clips.filter(c => c.id !== id);
  if (ripple) for (const next of project.clips) {
    if (next.track === clip.track && next.start >= endOf(clip) - 1e-8) next.start -= clip.duration;
  }
  return true;
}
export function snapTime(time, project, exclude, playhead, pixelsPerSecond, enabled = true) {
  const value = Math.max(0, frameTime(time, project.fps));
  if (!enabled) return value;
  const points = [0, playhead, ...project.clips.filter(c => c.id !== exclude).flatMap(c => [c.start, endOf(c)])];
  const nearest = points.reduce((best, p) => Math.abs(p - value) < Math.abs(best - value) ? p : best, Infinity);
  return Math.abs(nearest - value) * pixelsPerSecond <= 8 ? nearest : value;
}
export function envelope(clip, time) {
  const local = time - clip.start;
  // FFmpeg applies the two fades successively; overlapping fades multiply.
  return clamp(clip.fadeIn ? local / clip.fadeIn : 1, 0, 1)
    * clamp(clip.fadeOut ? (clip.duration - local) / clip.fadeOut : 1, 0, 1);
}
export function audioEnvelope(clip, time) {
  return envelope({ ...clip, fadeIn: clip.audioFadeIn ?? clip.fadeIn, fadeOut: clip.audioFadeOut ?? clip.fadeOut }, time);
}
export function dissolveFromPrevious(project, id, seconds = .5) {
  const clip = project.clips.find(c => c.id === id);
  if (!clip || clip.type === 'audio' || project.tracks.find(t => t.id === clip.track)?.locked) return false;
  const previous = project.clips.filter(c => c.track === clip.track && c.id !== id && Math.abs(endOf(c) - clip.start) < .5 / project.fps).sort((a, b) => b.start - a.start)[0];
  if (!previous) return false;
  const length = Math.min(seconds, clip.duration / 2, previous.duration / 2);
  const oldStart = clip.start;
  for (const c of project.clips) if (c.track === clip.track && c.start >= oldStart) c.start -= length;
  // Keep the outgoing picture opaque under the incoming layer. Its sound crossfades separately.
  previous.fadeOut = 0; previous.audioFadeOut = length;
  clip.fadeIn = length; clip.audioFadeIn = length;
  return true;
}
export function visualGeometry(clip, asset, width, height) {
  const sideways = clip.rotation % 180 !== 0;
  const sw = sideways ? asset.height : asset.width;
  const sh = sideways ? asset.width : asset.height;
  const factor = (clip.fit === 'cover' ? Math.max(width / sw, height / sh) : Math.min(width / sw, height / sh)) * clip.scale / 100;
  return { width: Math.max(2, Math.round(sw * factor / 2) * 2), height: Math.max(2, Math.round(sh * factor / 2) * 2),
    cx: width / 2 + clip.x * width / 100, cy: height / 2 + clip.y * height / 100 };
}
export function validateProject(value, assets) {
  const fail = () => { throw new Error('This is not a supported Toolbox video project.'); };
  if (!value || value.version !== VERSION || !Array.isArray(value.clips) || !Array.isArray(value.tracks) ||
    value.clips.length > 500 || value.tracks.length > 20 || !value.tracks.length || !Array.isArray(assets) || assets.length > 100) fail();
  if (![24, 25, 30, 60].includes(value.fps) || !Number.isInteger(value.width) || !Number.isInteger(value.height) ||
    value.width < 240 || value.height < 240 || value.width > 3840 || value.height > 3840 || value.width % 2 || value.height % 2) fail();
  const ids = new Set(); const tracks = new Map();
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
  if (typeof value.name !== 'string' || value.name.length > 100) fail();
  for (const t of value.tracks) {
    if (!validId(t.id) || tracks.has(t.id) || !['video', 'audio'].includes(t.type) || typeof t.name !== 'string' || t.name.length > 100) fail();
    tracks.set(t.id, t);
    if (t.gain !== undefined && (!Number.isFinite(t.gain) || t.gain < 0 || t.gain > 200)) fail();
    if (t.solo !== undefined && typeof t.solo !== 'boolean') fail();
  }
  const media = new Map();
  for (const a of assets) {
    if (!validId(a.id) || media.has(a.id) || typeof a.name !== 'string' || !['video', 'audio', 'image'].includes(a.type) || !Number.isFinite(a.duration) || a.duration <= 0) fail();
    if (a.type !== 'audio' && (!(a.width > 0) || !(a.height > 0))) fail();
    media.set(a.id, a);
  }
  const limits = { start: [0, 86400], in: [0, 86400], duration: [1 / value.fps, 86400], speed: [0.25, 4],
    x: [-100, 100], y: [-100, 100], scale: [10, 300], opacity: [0, 100], brightness: [0, 200],
    contrast: [0, 200], saturation: [0, 200], volume: [0, 200], fadeIn: [0, 86400], fadeOut: [0, 86400] };
  for (const c of value.clips) {
    if (!validId(c.id) || ids.has(c.id) || !tracks.has(c.track) || typeof c.name !== 'string' || !['video', 'audio', 'image', 'title'].includes(c.type)) fail();
    ids.add(c.id);
    if ((c.type === 'audio') !== (tracks.get(c.track).type === 'audio')) fail();
    if (![0, 90, 180, 270].includes(c.rotation) || !['contain', 'cover'].includes(c.fit)) fail();
    for (const [key, [min, max]] of Object.entries(limits)) if (!Number.isFinite(c[key]) || c[key] < min - 1e-8 || c[key] > max) fail();
    if (endOf(c) > 86400 || c.fadeIn > c.duration || c.fadeOut > c.duration) fail();
    for (const key of ['audioFadeIn', 'audioFadeOut']) if (c[key] !== undefined && (!Number.isFinite(c[key]) || c[key] < 0 || c[key] > c.duration)) fail();
    if (c.keyframes !== undefined) {
      if (!c.keyframes || typeof c.keyframes !== 'object' || Array.isArray(c.keyframes)) fail();
      for (const [key, points] of Object.entries(c.keyframes)) {
        if (!Object.hasOwn(animatedProperties, key) || !Array.isArray(points) || points.length > 102) fail();
        let last = -1;
        for (const p of points) {
          if (!p || !Number.isFinite(p.time) || p.time < 0 || p.time > 1 || p.time <= last || !Number.isFinite(p.value) || p.value < animatedProperties[key][0] || p.value > animatedProperties[key][1]) fail();
          last = p.time;
        }
      }
    }
    if (c.type === 'title') {
      if (typeof c.text !== 'string' || c.text.length > 2000 || !/^#[0-9a-f]{6}$/i.test(c.color) ||
        !Number.isFinite(c.fontSize) || c.fontSize < 12 || c.fontSize > 240 || !['left', 'center', 'right'].includes(c.textAlign)) fail();
    } else {
      const a = media.get(c.assetId);
      if (!a || (a.type !== c.type && !(c.type === 'audio' && a.type === 'video')) || (c.type !== 'image' && c.in + c.duration * c.speed > a.duration + 0.05)) fail();
    }
  }
  return clone(value);
}
export function trackGain(project, track) {
  return track.muted || (project.tracks.some(t => t.solo) && !track.solo) ? 0 : (track.gain ?? 100) / 100;
}
export class History {
  constructor() { this.past = []; this.future = []; }
  push(project) { this.past.push(clone(project)); if (this.past.length > 80) this.past.shift(); this.future = []; }
  undo(project) { if (!this.past.length) return project; this.future.push(clone(project)); return this.past.pop(); }
  redo(project) { if (!this.future.length) return project; this.past.push(clone(project)); return this.future.pop(); }
}
