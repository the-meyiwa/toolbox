/* ============================================================
   Notification sounds

   All synthesised with Web Audio on the spot (nothing to download,
   works offline), except "Your own sound", a short audio file the
   person picks, kept in this browser.

     chime      the original soft single tone
     standard   a crisp two-note ding-dong, like phones' default alerts
     glass      a loud, bright glass strike: inharmonic partials with a
                long ring, the way struck glass sounds
     wilhelm    a Wilhelm-style scream: the short yelp, then the long
                rising-and-falling cry, shaped into an "aah" by vowel
                formants (a homage, not the film recording)
     custom     your own file (the real Wilhelm scream, if you have it)
   ============================================================ */

export const NOTIFICATION_SOUNDS = [
  { id: 'chime', label: 'Soft chime' },
  { id: 'standard', label: 'Standard' },
  { id: 'glass', label: 'Glass (loud)' },
  { id: 'wilhelm', label: 'Wilhelm scream' },
  { id: 'custom', label: 'Your own sound' },
];

const CUSTOM_KEY = 'toolbox.notificationSound.custom';
export const CUSTOM_MAX_BYTES = 600 * 1024;
let customBuffer = null;   // decoded once per session

export function customSoundName() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null')?.name || ''; } catch { return ''; }
}

/** Keeps a short audio file as the custom sound (as a data URL, in this browser only). */
export async function setCustomSound(file) {
  if (!file || !/^audio\//.test(file.type)) throw new Error('Choose an audio file (MP3, WAV, OGG or M4A).');
  if (file.size > CUSTOM_MAX_BYTES) throw new Error('Pick a sound under 600 KB: a second or two is plenty.');
  const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(file); });
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify({ name: file.name, url })); } catch { throw new Error('There is no room left in this browser\'s storage for that sound.'); }
  customBuffer = null;
}

function envelope(ctx, gainNode, t, peak, attack, decay) {
  gainNode.gain.setValueAtTime(0.0001, t);
  gainNode.gain.exponentialRampToValueAtTime(peak, t + attack);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(ctx, out, { freq, type = 'sine', at = 0, peak = 0.1, attack = 0.005, decay = 0.3, detune = 0 }) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.value = freq; o.detune.value = detune;
  envelope(ctx, g, t, peak, attack, decay);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + attack + decay + 0.05);
  o.onended = () => { o.disconnect(); g.disconnect(); };
}

function noiseBurst(ctx, out, { at = 0, peak = 0.2, decay = 0.03, highpass = 3000 }) {
  const t = ctx.currentTime + at;
  const len = Math.ceil(ctx.sampleRate * (decay + 0.02));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = highpass;
  const g = ctx.createGain(); envelope(ctx, g, t, peak, 0.002, decay);
  src.connect(hp); hp.connect(g); g.connect(out);
  src.start(t); src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); };
}

const SYNTH = {
  chime(ctx, out) { tone(ctx, out, { freq: 660, peak: 0.08, decay: 0.18 }); },

  standard(ctx, out) {
    // Two bright notes a sixth apart, each with a soft octave above for sparkle.
    for (const [freq, at, decay] of [[1046.5, 0, 0.22], [1568, 0.13, 0.5]]) {
      tone(ctx, out, { freq, at, peak: 0.16, decay });
      tone(ctx, out, { freq: freq * 2, at, peak: 0.03, decay: decay * 0.6 });
    }
  },

  glass(ctx, out) {
    // A struck glass: a click, then partials at glass-like (inharmonic) ratios, the high ones dying first.
    noiseBurst(ctx, out, { peak: 0.3, decay: 0.025, highpass: 4000 });
    const f = 1760;
    [[1, 0.36, 2.2], [2.32, 0.19, 1.4], [4.25, 0.12, 0.8], [6.63, 0.07, 0.45], [9.38, 0.045, 0.25]]
      .forEach(([ratio, peak, decay], i) => tone(ctx, out, { freq: f * ratio, peak, decay, attack: 0.002, detune: i ? 3 : 0 }));
    // A second, quieter strike a moment later: glass rarely rings only once.
    tone(ctx, out, { freq: f * 1.003, at: 0.09, peak: 0.16, decay: 1.4, attack: 0.002 });
  },

  wilhelm(ctx, out) {
    // A man's scream: a buzzy source gliding in pitch, through "aah" vowel formants.
    const t = ctx.currentTime;
    const src = ctx.createOscillator(); src.type = 'sawtooth';
    const vib = ctx.createOscillator(); const vibGain = ctx.createGain();
    vib.frequency.value = 7; vibGain.gain.value = 14;            // the strained wobble in the voice
    vib.connect(vibGain); vibGain.connect(src.frequency);
    const p = src.frequency;
    // The short yelp…
    p.setValueAtTime(330, t); p.exponentialRampToValueAtTime(560, t + 0.08); p.exponentialRampToValueAtTime(470, t + 0.2);
    // …a catch, then the long cry: up, held, and falling away.
    p.setValueAtTime(420, t + 0.26); p.exponentialRampToValueAtTime(690, t + 0.42); p.setValueAtTime(690, t + 0.7);
    p.exponentialRampToValueAtTime(380, t + 1.15);
    const amp = ctx.createGain(); const g = amp.gain;
    g.setValueAtTime(0.0001, t); g.exponentialRampToValueAtTime(0.32, t + 0.03); g.setValueAtTime(0.3, t + 0.17);
    g.exponentialRampToValueAtTime(0.04, t + 0.23); g.exponentialRampToValueAtTime(0.36, t + 0.32);
    g.setValueAtTime(0.34, t + 0.85); g.exponentialRampToValueAtTime(0.0001, t + 1.2);
    const mix = ctx.createGain(); mix.gain.value = 0.9;
    const formants = [[750, 6, 1], [1180, 8, 0.6], [2600, 10, 0.25], [3400, 12, 0.12]].map(([freq, Q, level]) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = Q;
      const lv = ctx.createGain(); lv.gain.value = level * 3;
      src.connect(bp); bp.connect(lv); lv.connect(mix); return [bp, lv];
    });
    mix.connect(amp); amp.connect(out);
    noiseBurst(ctx, amp, { peak: 0.05, decay: 1.1, highpass: 1800 });   // breath in the voice
    src.start(t); vib.start(t); src.stop(t + 1.25); vib.stop(t + 1.25);
    src.onended = () => { for (const [bp, lv] of formants) { bp.disconnect(); lv.disconnect(); } for (const n of [src, vib, vibGain, mix, amp]) n.disconnect(); };
  },

  async custom(ctx, out) {
    if (!customBuffer) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null'); } catch { /* none */ }
      if (!saved?.url) { SYNTH.chime(ctx, out); return; }
      const bytes = await (await fetch(saved.url)).arrayBuffer();
      customBuffer = await ctx.decodeAudioData(bytes);
    }
    const src = ctx.createBufferSource(); src.buffer = customBuffer;
    const g = ctx.createGain(); g.gain.value = 0.9;
    src.connect(g); g.connect(out); src.start();
    src.onended = () => { src.disconnect(); g.disconnect(); };
  },
};

/** Plays a notification sound on a running AudioContext. Never throws. */
export async function playNotificationSound(ctx, id = 'chime') {
  try {
    if (!ctx || ctx.state !== 'running') return;
    await (SYNTH[id] || SYNTH.chime)(ctx, ctx.destination);
  } catch { /* Sound is optional: a failure must never block a notification. */ }
}
