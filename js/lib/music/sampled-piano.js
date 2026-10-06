import { midi, parseNote } from './theory.js';

// Recordings, not oscillator approximations. Pitch shifts never exceed one semitone.
export const PIANO_SOURCE = {
  name: 'Salamander · Yamaha C5 grand piano', author: 'Alexander Holm',
  url: 'https://github.com/Tonejs/audio/blob/master/salamander/README',
  license: 'CC BY 3.0', base: 'https://tonejs.github.io/audio/salamander/',
};
let context, output;
const buffers = new Map();
export function sampleFor(note) {
  const n = typeof note === 'number' ? note : midi(parseNote(note));
  if (!Number.isFinite(n) || n < 21 || n > 108) throw new Error('Notes must be within the piano range A0–C8.');
  const root = Math.max(21, Math.min(108, Math.round(n / 3) * 3));
  const pitch = ['C', '', '', 'Ds', '', '', 'Fs', '', '', 'A'][root % 12];
  return { midi: n, root, file: `${pitch}${Math.floor(root / 12) - 1}.mp3`, rate: 2 ** ((n - root) / 12) };
}
async function load(note, ac) {
  const sample = sampleFor(note);
  if (!buffers.has(sample.file)) {
    const request = (async () => {
      const response = await fetch(PIANO_SOURCE.base + sample.file, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Piano recording could not be downloaded.');
      return ac.decodeAudioData(await response.arrayBuffer());
    })();
    buffers.set(sample.file, request);
    request.catch(() => buffers.delete(sample.file));
  }
  return { ...sample, buffer: await buffers.get(sample.file) };
}
export function createSamplePlayer() {
  let generation = 0;
  const sources = new Set(), timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
  const stop = () => {
    generation++;
    timers.forEach(clearTimeout); timers.clear();
    sources.forEach(s => { try { s.stop(); } catch {} }); sources.clear();
  };
  return {
    stop,
    async play(events, { tempo = 100, onNote, onEnd } = {}) {
      stop();
      const token = generation;
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) throw new Error('Audio playback is unavailable in this browser.');
      if (!context) {
        context = new AC();
        output = context.createDynamicsCompressor();
        output.threshold.value = -12; output.ratio.value = 4;
        output.connect(context.destination);
      }
      // Resume before fetching so the click retains its browser gesture authorization.
      await context.resume();
      if (context.state !== 'running') throw new Error('Press Play to enable audio.');
      const loaded = await Promise.all(events.map(e => load(e.note, context)));
      if (token !== generation) return;
      const beat = 60 / tempo, start = context.currentTime + 0.06;
      let end = 0;
      events.forEach((e, i) => {
        const at = e.beat * beat, duration = e.duration * beat;
        const source = context.createBufferSource(), gain = context.createGain();
        source.buffer = loaded[i].buffer; source.playbackRate.value = loaded[i].rate;
        const volume=Math.max(.05,Math.min(1,Number(e.velocity ?? .65)))*.6;
        gain.gain.setValueAtTime(volume, start + at);
        gain.gain.setValueAtTime(volume, start + at + duration);
        gain.gain.linearRampToValueAtTime(0, start + at + duration + 0.12);
        source.connect(gain).connect(output);
        sources.add(source);
        source.onended = () => { sources.delete(source); source.disconnect(); gain.disconnect(); };
        source.start(start + at); source.stop(start + at + duration + 0.15);
        later(() => onNote?.(e, true), (at + 0.06) * 1000);
        later(() => onNote?.(e, false), (at + duration + 0.06) * 1000);
        end = Math.max(end, at + duration + 0.21);
      });
      later(() => onEnd?.(), end * 1000);
    },
  };
}
