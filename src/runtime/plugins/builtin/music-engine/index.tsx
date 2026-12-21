import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { PluginInlineCardProps, ToolboxPlugin } from '../../types';

const MUSIC_PLUGIN_ID = 'plugin.toolbox.music-engine';

const MUSIC_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M9 9l12-2"/></svg>';

const NOTE_SEMITONES: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const PATTERNS: Record<string, { label: string; intervals: number[] }> = {
  major: { label: 'Major Scale', intervals: [0, 2, 4, 5, 7, 9, 11, 12] },
  minor: { label: 'Natural Minor Scale', intervals: [0, 2, 3, 5, 7, 8, 10, 12] },
  pentatonic: { label: 'Major Pentatonic', intervals: [0, 2, 4, 7, 9, 12] },
  dorian: { label: 'Dorian Mode', intervals: [0, 2, 3, 5, 7, 9, 10, 12] },
  maj7: { label: 'Major 7th Chord', intervals: [0, 4, 7, 11] },
  min7: { label: 'Minor 7th Chord', intervals: [0, 3, 7, 10] },
  dom7: { label: 'Dominant 7th Chord', intervals: [0, 4, 7, 10] },
  triad: { label: 'Major Triad', intervals: [0, 4, 7] },
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function buildPattern(root: string, patternKey: string) {
  const cleanRoot = Object.keys(NOTE_SEMITONES).find((k) => k.toLowerCase() === root.toLowerCase()) || 'C';
  const key = patternKey.toLowerCase();
  const pattern = PATTERNS[key] || PATTERNS.major!;
  const baseMidi = 60 + (NOTE_SEMITONES[cleanRoot] ?? 0);
  const notes = pattern.intervals.map((semi) => {
    const midi = baseMidi + semi;
    const name = `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
    return { midi, name, freq: Number(midiToFreq(midi).toFixed(2)) };
  });
  return { root: cleanRoot, patternKey: key in PATTERNS ? key : 'major', label: pattern.label, notes };
}

function MusicPreviewCard({ payload }: PluginInlineCardProps) {
  const root = typeof payload.root === 'string' ? payload.root : 'C';
  const patternKey = typeof payload.patternKey === 'string' ? payload.patternKey : 'major';
  const bpm = typeof payload.bpm === 'number' && payload.bpm >= 40 && payload.bpm <= 220 ? payload.bpm : 110;
  const built = buildPattern(root, patternKey);

  const [playing, setPlaying] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  const ensureAudio = useCallback(() => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    if (ctxRef.current.state === 'suspended') void ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      void ctxRef.current?.close().catch(() => {});
    };
  }, []);

  const playNotes = (asChord: boolean) => {
    const ctx = ensureAudio();
    if (!ctx) return;
    setPlaying(true);
    const now = ctx.currentTime;
    const step = asChord ? 0.025 : 60 / bpm / 2;
    built.notes.forEach((n, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = n.freq;
      const start = now + idx * step;
      const dur = asChord ? 0.95 : Math.max(0.24, step * 0.95);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14 / Math.sqrt(asChord ? built.notes.length : 1), start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.04);
    });
    const totalMs = Math.round(((built.notes.length - 1) * step + 0.6) * 1000);
    window.setTimeout(() => setPlaying(false), totalMs);
  };

  const toggleMetronome = () => {
    if (metronomeOn) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      setMetronomeOn(false);
      return;
    }
    const ctx = ensureAudio();
    if (!ctx) return;
    let beat = 0;
    const tick = () => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = beat % 4 === 0 ? 1040 : 760;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
      beat += 1;
    };
    tick();
    timerRef.current = window.setInterval(tick, Math.round(60000 / bpm));
    setMetronomeOn(true);
  };

  return (
    <div className="tb-ast-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="tb-ast-card-head" style={{ padding: 0, borderBottom: 'none' }}>
        <div className="tb-ast-card-title">
          <Icon name="volume" size={13} />
          <span>{built.root} {built.label}</span>
          <Badge>{bpm} BPM</Badge>
        </div>
        <div className="tb-ast-card-actions">
          <Button size="sm" variant="primary" disabled={playing} onClick={() => playNotes(false)}>
            <Icon name="play" size={11} /> Play Sequence
          </Button>
          <Button size="sm" variant="ghost" disabled={playing} onClick={() => playNotes(true)}>
            Chord
          </Button>
          <Button size="sm" variant="ghost" onClick={toggleMetronome}>
            {metronomeOn ? 'Stop Click' : 'Metronome'}
          </Button>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {built.notes.map((n) => (
          <div
            key={`${n.name}-${n.midi}`}
            style={{
              padding: '6px 10px',
              borderRadius: 10,
              background: 'color-mix(in srgb, var(--tb-text) 5%, transparent)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              minWidth: 52,
            }}
          >
            <strong style={{ fontSize: 13 }}>{n.name}</strong>
            <span style={{ fontSize: 10.5, color: 'var(--tb-text-muted)' }}>{n.freq} Hz</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export const musicEnginePlugin: ToolboxPlugin = {
  manifest: {
    id: MUSIC_PLUGIN_ID,
    name: 'Music Engine',
    shortName: 'Music Engine',
    version: '1.0.0',
    description:
      'Modular Web Audio engine for music theory lookup, scale and chord synthesis, tempo timing, and inline audio playback inside Toolbox Assistant.',
    category: 'audio',
    author: { id: 'toolbox', name: 'Toolbox Core', verified: true },
    icon: { kind: 'svg', svg: MUSIC_ICON_SVG },
    capabilities: [
      {
        id: 'music.synthesis',
        name: 'Web Audio Chord & Scale Synthesis',
        description: 'Generate and audition scales, modes, and chord voicings with accurate equal-temperament frequencies.',
        status: 'active',
      },
      {
        id: 'music.tempo',
        name: 'Tempo & Metronome Timing',
        description: 'Compute beat/delay timings and run an inline Web Audio click track.',
        status: 'active',
      },
      {
        id: 'music.composition',
        name: 'Composition & Stem Pipeline',
        description: 'Extensible hook surface for future MIDI sequencing and multi-track generation.',
        status: 'extensible',
      },
    ],
    permissions: ['assistant:tools', 'assistant:ui', 'audio:playback'],
    dependencies: [],
    assistantSummary:
      'Use music_theory_preview when the user asks to hear, generate, or inspect a musical scale, mode, chord voicing, or tempo metronome.',
    defaultInstalled: false,
  },

  inlineCards: {
    'music-preview': MusicPreviewCard,
  },

  assistantTools: [
    {
      definition: {
        type: 'function',
        function: {
          name: 'music_theory_preview',
          description:
            'Generate notes, frequencies, and an interactive Web Audio playback card for a musical scale, mode, or chord.',
          parameters: {
            type: 'object',
            properties: {
              root: { type: 'string', description: 'Root note (e.g. "C", "D", "F#", "Bb").' },
              pattern: {
                type: 'string',
                enum: ['major', 'minor', 'pentatonic', 'dorian', 'maj7', 'min7', 'dom7', 'triad'],
                description: 'Scale, mode, or chord pattern.',
              },
              bpm: { type: 'number', description: 'Tempo in BPM (40-220, default 110).' },
            },
          },
        },
      },
      async execute(args) {
        const root = typeof args.root === 'string' ? args.root : 'C';
        const pattern = typeof args.pattern === 'string' ? args.pattern : 'major';
        const bpm = typeof args.bpm === 'number' ? Math.max(40, Math.min(220, args.bpm)) : 110;
        const built = buildPattern(root, pattern);
        return {
          ok: true,
          summary: `${built.root} ${built.label} (${built.notes.map((n) => n.name).join(', ')})`,
          data: { ...built, bpm },
          card: {
            kind: 'plugin-card',
            pluginId: MUSIC_PLUGIN_ID,
            cardType: 'music-preview',
            title: `${built.root} ${built.label}`,
            payload: { root: built.root, patternKey: built.patternKey, bpm },
          },
        };
      },
    },
  ],
};
