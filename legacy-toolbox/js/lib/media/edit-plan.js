/* ============================================================
TOOLBOX — Audio and video edits in the file viewer, as plans
   The viewer keeps one edit per open file: trim, speed, sound and
size. While it is chosen it plays live on the file itself (see
js/lib/media/viewer-media.js); on Save this module turns the same
state into one ffmpeg job (js/lib/media/ops.js). Pure functions, so
every plan is tested without a browser or the engine.
============================================================ */
import { editAudio, editVideo, convertAudio, videoToGif, AUDIO_OUT, ext, stem } from './ops.js';
export const AUDIO_DEFAULT = Object.freeze({ start: 0, end: null, volume: 100, fadeIn: 0, fadeOut: 0, normalize: false, speed: 1 });
export const VIDEO_DEFAULT = Object.freeze({ start: 0, end: null, exact: false, speed: 1, mute: false, volume: 100, quality: '', maxHeight: 0 });
export const defaultState = (kind) => ({ ...(kind === 'video' ? VIDEO_DEFAULT : AUDIO_DEFAULT) });
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
export const VIDEO_FORMATS = ['mp4', 'webm', 'mov', 'mkv'];
const EPS = 0.05;
const MIN_CLIP = 0.1;
/** "1:05.3" for 65.3 s: minutes and seconds to a tenth, hours when there are any. */
export function clock(sec) {
if (!Number.isFinite(sec) || sec < 0) sec = 0;
const tenths = Math.round(sec * 10);
const h = Math.floor(tenths / 36000), m = Math.floor((tenths % 36000) / 600), s = (tenths % 600) / 10;
const ss = s.toFixed(1).padStart(4, '0');
return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** "1:05.3", "65.3", "1:02:03" → seconds; null when it is not a time. */
export function parseClock(text) {
const t = String(text ?? '').trim().replace(',', '.');
if (!/^(?:\d+(?::\d+)*(?:\.\d+)?|\d*\.\d+)$/.test(t)) return null;
return t.split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
}
const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', gif: 'image/gif',
mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
/** The type to give a file the engine wrote. */
export const mimeFor = (name) => MIME[ext(name)] || 'application/octet-stream';
/** The part of the file kept: start and end in seconds, inside the file and never empty. */
export function trimmed(state, duration) {
const d = Number.isFinite(duration) && duration > 0 ? duration : null;
let start = Math.max(0, Number(state.start) || 0);
let end = state.end == null || state.end === '' ? d : Number(state.end);
if (!Number.isFinite(end)) end = d;
if (d != null) { start = Math.min(start, Math.max(0, d - MIN_CLIP)); end = Math.min(end ?? d, d); }
if (end != null && end - start < MIN_CLIP) end = d == null ? start + MIN_CLIP : Math.min(d, start + MIN_CLIP);
return { start, end };
}
const isTrimmed = (state, duration) => {
const { start, end } = trimmed(state, duration);
return start > EPS || (end != null && (!Number.isFinite(duration) || end < duration - EPS));
};
/** The changes, in words, in the order they are applied. Empty when the file would come out as it went in. */
export function changes(kind, state, duration) {
const out = [];
if (isTrimmed(state, duration)) { const { start, end } = trimmed(state, duration); out.push(`Trimmed to ${clock(start)}–${clock(end ?? duration)}`); }
if ((Number(state.speed) || 1) !== 1) out.push(`Speed ${Number(state.speed)}×`);
if (state.mute) out.push('Sound removed');
else {
if (Number(state.volume ?? 100) !== 100) out.push(`Volume ${Math.round(state.volume)}%`);
if (Number(state.fadeIn) > 0) out.push(`Fade in ${state.fadeIn} s`);
if (Number(state.fadeOut) > 0) out.push(`Fade out ${state.fadeOut} s`);
if (state.normalize) out.push('Loudness evened out');
}
if (kind === 'video' && (state.quality || Number(state.maxHeight) > 0)) out.push(`Smaller${Number(state.maxHeight) > 0 ? `: up to ${state.maxHeight}p` : ''}${state.quality ? `, ${({ small: 'smallest file', balanced: 'balanced', high: 'high quality' })[state.quality] || state.quality}` : ''}`);
return out;
}
export const isUnchanged = (kind, state, duration) => changes(kind, state, duration).length === 0;
/** The format an edit is written in: the file's own where the engine can write it. */
export function editFormat(kind, name) {
const e = ext(name);
if (kind === 'video') return VIDEO_FORMATS.includes(e) ? e : 'mp4';
return AUDIO_OUT[e] ? e : 'mp3';
}
/** The bitrate (kbps) nearest to what the file has now, so an edit does not quietly lower its quality. */
export function bitrateFor(size, duration) {
if (!(size > 0) || !(duration > 0)) return '192';
const kbps = (size * 8) / duration / 1000;
const steps = [96, 128, 160, 192, 256, 320];
return String(steps.reduce((best, s) => (Math.abs(s - kbps) < Math.abs(best - kbps) ? s : best), steps[0]));
}
const range = (state, duration) => {
if (!isTrimmed(state, duration)) return { start: '', end: '' };
const { start, end } = trimmed(state, duration);
return { start: start > EPS ? String(+start.toFixed(3)) : '', end: end != null && !(Number.isFinite(duration) && end >= duration - EPS) ? String(+end.toFixed(3)) : '' };
};
const inputName = (name) => `in.${ext(name) && ext(name) !== String(name).toLowerCase() ? ext(name) : 'bin'}`;
/**
* The whole edit as one ffmpeg job.
* @returns {{ input: string, args: string[], output: string, format: string }}
*/
export function planEdit(kind, name, state, { duration, size } = {}) {
const input = inputName(name);
const { start, end } = range(state, duration);
const format = state.format || editFormat(kind, name);
if (kind === 'video') {
const job = editVideo([input], { ...state, start, end, format, duration });
return { input, ...job, format };
}
const lossless = format === 'wav' || format === 'flac';
const job = editAudio([input], { ...state, start, end, format, duration, bitrate: lossless ? undefined : (state.bitrate || bitrateFor(size, duration)) });
return { input, ...job, format };
}
/** How long the output runs, for the progress bar (ffmpeg reports time written). */
export function outputLength(state, duration) {
const { start, end } = trimmed(state, duration);
const len = (end ?? duration ?? 0) - start;
return len > 0 ? len / (Number(state.speed) || 1) : null;
}
/* ---------- making something else from the file: a GIF, its sound, another format ---------- */
/**
* A new file made from this one, using the part kept by the trim.
* opts: gif { width, fps }, extract { format, bitrate }, convert { format, bitrate }.
*/
export function planExport(tool, kind, name, state, opts = {}, { duration, size } = {}) {
const input = inputName(name);
if (tool === 'gif') {
// A GIF of a whole film would be enormous: without a trim it takes the first five seconds.
const t = isTrimmed(state, duration) ? range(state, duration) : { start: '', end: String(Math.min(5, duration || 5)) };
const job = videoToGif([input], { start: t.start, end: t.end, width: Number(opts.width) || 480, fps: Number(opts.fps) || 12 });
return { input, ...job, name: outputName(name, { format: 'gif' }), length: Math.max(0, (parseFloat(t.end || duration) || 0) - (parseFloat(t.start) || 0)) || null };
}
if (tool === 'extract') {
const format = opts.format || 'mp3';
const job = convertAudio([input], { format, bitrate: opts.bitrate || '192', ...range(state, duration) });
return { input, ...job, name: outputName(name, { format }), length: outputLength({ ...state, speed: 1 }, duration) };
}
if (tool === 'convert') {
const format = opts.format || 'mp3';
const lossless = format === 'wav' || format === 'flac';
const job = planEdit(kind, name, { ...state, format, bitrate: lossless ? undefined : opts.bitrate || bitrateFor(size, duration) }, { duration, size });
return { ...job, name: outputName(name, { format }), length: outputLength(state, duration) };
}
throw new Error(`Unknown export: ${tool}`);
}
/** "Talk.mp3" → "Talk (edited).mp3"; with only a new format, "Talk.wav". */
export function outputName(name, { format, suffix = '' } = {}) {
const f = format || ext(name);
return `${stem(name)}${suffix ? ` (${suffix})` : ''}.${f}`;
}
/* ---------- live preview ---------- */
/** The gain the preview plays at time t (seconds in the file): volume, shaped by the fades. */
export function previewGain(t, state, duration) {
if (state.mute) return 0;
let g = Math.max(0, Number(state.volume ?? 100)) / 100;
const { start, end } = trimmed(state, duration);
const stop = end ?? duration;
const rel = t - start;
const fi = Number(state.fadeIn) || 0, fo = Number(state.fadeOut) || 0;
if (fi > 0 && rel < fi) g *= Math.max(0, rel / fi);
if (fo > 0 && stop != null && stop - t < fo) g *= Math.max(0, (stop - t) / fo);
return g;
}
/** The loudest sample in each of `buckets` slices: a waveform to draw. */
export function peaks(samples, buckets) {
const out = new Float32Array(Math.max(0, buckets | 0));
if (!samples?.length || !out.length) return out;
const per = samples.length / out.length;
for (let b = 0; b < out.length; b++) {
let max = 0;
const from = Math.floor(b * per), to = Math.min(samples.length, Math.max(from + 1, Math.floor((b + 1) * per)));
for (let i = from; i < to; i++) { const v = samples[i] < 0 ? -samples[i] : samples[i]; if (v > max) max = v; }
out[b] = max > 1 ? 1 : max;
}
return out;
}
/* ---------- what a device can take ---------- */
const MB = 1024 * 1024;
/**
* The largest file the engine should take on this device. The engine works in one block of
* memory that cannot grow past 2 GB; phones give a page far less than that.
*/
export function memoryLimit({ deviceMemory, touch = false } = {}) {
if (Number(deviceMemory) > 0) return Math.min(1536, Math.max(256, Number(deviceMemory) * 160)) * MB;
return (touch ? 400 : 1200) * MB;
}
/** Plain words when the file is too big for this device; empty when it is fine. */
export function tooLarge(size, env = {}) {
const limit = memoryLimit(env);
if (!(size > limit)) return '';
const mb = (n) => (n >= 1024 * MB ? `${(n / 1024 / MB).toFixed(1)} GB` : `${Math.round(n / MB)} MB`);
return `This file is ${mb(size)}, more than this device can edit in the browser (about ${mb(limit)}). Trim a shorter part first, or use a computer.`;
}
