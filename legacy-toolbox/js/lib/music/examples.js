import * as T from './theory.js';
const line = (notes, voice, duration = 1) => notes.map((note, i) => ({ note, beat: i * duration, duration, voice }));
export const COUNTERPOINT = {
  title: 'Two melodies, one conversation', tempo: 92,
  explanation: 'Two independent melodies fit together. Listen to each alone, then together: hear the upper line rise as the lower line falls. Their changing intervals create the harmony. This is a short composed teaching example.',
  voices: ['Upper melody', 'Lower melody'],
  events: [...line(['E4','F4','G4','A4','G4','F4','E4','C5'], 0), ...line(['C4','A3','G3','F3','E3','D3','C3','C3'], 1)],
};
export function validateExample(input) {
  const events = input.events;
  if (!Array.isArray(events) || !events.length || events.length > 128) throw new Error('Provide 1–128 note events.');
  const tempo = Number(input.tempo ?? 100);
  if (!Number.isFinite(tempo) || tempo < 30 || tempo > 240) throw new Error('Tempo must be 30–240 BPM.');
  const cleaned = events.map(e => {
    const n = T.parseNote(String(e.note)), m = n && T.midi(n);
    const beat = Number(e.beat), duration = Number(e.duration), voice = Number(e.voice ?? 0);
    if (!n || !Number.isFinite(m) || m < 21 || m > 108 || !Number.isFinite(beat) || beat < 0 || beat > 64 || !Number.isFinite(duration) || duration <= 0 || duration > 16 || !Number.isInteger(voice) || voice < 0 || voice > 3) throw new Error('Invalid note event: use piano notes, beats 0–64, duration 0–16 and voices 0–3.');
    const velocity=Number(e.velocity ?? .65);
    if(!Number.isFinite(velocity)||velocity<.05||velocity>1) throw new Error('Velocity must be 0.05–1.');
    return { note: T.noteName(n, { octave: true }), beat, duration, voice, velocity };
  });
  return { title: String(input.title || 'Musical example').slice(0, 120), explanation: String(input.explanation || '').slice(0, 1200), tempo, events: cleaned, voices: Array.from({ length: Math.max(...cleaned.map(e => e.voice)) + 1 }, (_, i) => String(input.voices?.[i] || `Voice ${i + 1}`).slice(0, 60)) };
}
export function libraryExample(topic) {
  if (topic.id === 'counterpoint') return COUNTERPOINT;
  const demo = [...(topic.simple || []), ...(topic.deep || [])].find(b => b?.example)?.example;
  if (!demo) return null;
  let events;
  if (demo.type === 'chord') events = T.chordNotes(T.parseNote(demo.root || 'C4'), demo.quality || '').map(n => ({ note: T.noteName(n, { octave: true }), beat: 0, duration: 3, voice: 0 }));
  if (demo.type === 'scale') events = line(T.scaleNotes(demo.tonic || 'C4', demo.scale || 'major').map(n => T.noteName(n, { octave: true })), 0);
  if (demo.type === 'progression') events = T.progression(demo.tonic || 'C4', demo.numerals).flatMap((c, i) => c.notes.map(n => ({ note: T.noteName(n, { octave: true }), beat: i * 2, duration: 1.9, voice: 0 })));
  return events ? { title: topic.title, explanation: topic.summary, tempo: 100, voices: ['Piano'], events } : null;
}
