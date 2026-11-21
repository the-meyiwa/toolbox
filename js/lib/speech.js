/* ============================================================
   TOOLBOX — Speech Engine (Text-to-Speech & Speech-to-Text)

   Voices (strictly four canonical options):
     gb-female (default) — British Female
     gb-male             — British Male
     us-female           — American Female
     us-male             — American Male

   Text-to-Speech (TTS):
     - Cleans Markdown, code blocks, URLs, and LaTeX math into natural
       spoken English so the listener never hears raw markup.
     - Splits replies into sentence chunks and pipelines synthesis:
       Chunk 1 plays immediately while Chunk 2 pre-fetches in the
       background for gapless playback.
     - Streams neural audio from /api/assistant/tts (Edge Neural /
       Azure / OpenAI) and automatically falls back to the browser's
       best matching en-GB / en-US voice if offline.

   Speech-to-Text (STT):
     - Conditions microphone input through a WebAudio high-pass filter,
       dynamics compressor, and makeup gain so quiet or relaxed speech
       is captured without the user straining their voice.
     - Sends compact audio to /api/assistant/transcribe (OpenAI Whisper
       Large v3 Turbo via Groq, with Gemini/OpenAI failover), while
       providing live interim preview and offline fallback via browser
       SpeechRecognition where supported.
   ============================================================ */

import { getSetting } from './settings.js';
import { authHeader } from './model-gateway.js';
import { AssistantAudioManager } from './assistant-audio.js';

export const VOICE_OPTIONS = Object.freeze([
  { id: 'gb-female', label: 'British · Female', accent: 'British', gender: 'Female', lang: 'en-GB', sample: 'Hello! I am ready to read your Assistant replies aloud.' },
  { id: 'gb-male',   label: 'British · Male',   accent: 'British', gender: 'Male',   lang: 'en-GB', sample: 'Hello! I am ready to read your Assistant replies aloud.' },
  { id: 'us-female', label: 'American · Female', accent: 'American', gender: 'Female', lang: 'en-US', sample: 'Hello! I am ready to read your Assistant replies aloud.' },
  { id: 'us-male',   label: 'American · Male',   accent: 'American', gender: 'Male',   lang: 'en-US', sample: 'Hello! I am ready to read your Assistant replies aloud.' },
]);

export const DEFAULT_VOICE_ID = 'gb-female';

export function normalizeVoiceId(id) {
  return VOICE_OPTIONS.some(v => v.id === id) ? id : DEFAULT_VOICE_ID;
}

export function getVoiceOption(id) {
  const norm = normalizeVoiceId(id || getSetting('assistantVoice'));
  return VOICE_OPTIONS.find(v => v.id === norm) || VOICE_OPTIONS[0];
}

/* ---------------- Spoken-English Text Normalizer ---------------- */

const GREEK_WORDS = {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon',
  theta: 'theta', lambda: 'lambda', mu: 'mu', pi: 'pi', sigma: 'sigma', tau: 'tau',
  phi: 'phi', omega: 'omega', infty: 'infinity',
};

/**
 * Converts Markdown, LaTeX math, and technical symbols into clear spoken English.
 */
export function cleanTextForSpeech(raw = '') {
  let s = String(raw || '');
  if (!s.trim()) return '';

  // Remove <thought>...</thought> or internal tags if any
  s = s.replace(/<thought>[\s\S]*?<\/thought>/gi, ' ');

  // Replace fenced code blocks with a concise spoken notice
  s = s.replace(/```([a-zA-Z0-9_+-]*)\n[\s\S]*?```/g, (_, lang) => {
    const label = lang ? `${lang} code example` : 'code example';
    return ` (${label} shown on screen.) `;
  });

  // Strip raw HTML/SVG blocks
  s = s.replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  s = s.replace(/<\/?[a-z][^>]*>/gi, ' ');

  // Translate common LaTeX math expressions before stripping delimiters
  s = s.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1 over $2');
  s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'the square root of $1');
  s = s.replace(/\^2\b/g, ' squared');
  s = s.replace(/\^3\b/g, ' cubed');
  s = s.replace(/\^\{([^{}]+)\}/g, ' to the power of $1');
  s = s.replace(/\\times\b/g, ' times ');
  s = s.replace(/\\div\b/g, ' divided by ');
  s = s.replace(/\\pm\b/g, ' plus or minus ');
  s = s.replace(/\\neq\b/g, ' is not equal to ');
  s = s.replace(/\\leq\b/g, ' is less than or equal to ');
  s = s.replace(/\\geq\b/g, ' is greater than or equal to ');
  s = s.replace(/\\approx\b/g, ' is approximately ');
  s = s.replace(/\\([a-zA-Z]+)\b/g, (_, cmd) => GREEK_WORDS[cmd.toLowerCase()] || cmd);
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  s = s.replace(/\$([^$\n]+)\$/g, ' $1 ');

  // Convert Markdown links [label](url) -> label, and strip bare URLs
  s = s.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  s = s.replace(/https?:\/\/[^\s)]+/g, '');

  // Convert Markdown headings, bullets, blockquotes, bold/italics, inline code
  s = s.replace(/^#{1,6}\s+(.+)$/gm, '$1.');
  s = s.replace(/^\s*[-*•]\s+/gm, '');
  s = s.replace(/^\s*\d+\.\s+/gm, '');
  s = s.replace(/^\s*>\s+/gm, '');
  s = s.replace(/`([^`]+)`/g, '$1');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
  s = s.replace(/\*([^*]+)\*/g, '$1');
  s = s.replace(/__([^_]+)__/g, '$1');
  s = s.replace(/_([^_]+)_/g, '$1');

  // Table pipes & horizontal rules
  s = s.replace(/^\s*\|?[-:\s|]+\|?\s*$/gm, ' ');
  s = s.replace(/\|/g, ', ');
  s = s.replace(/---+/g, ' ');

  // Clean up arrows & comparison operators
  s = s.replace(/→|->/g, ' leads to ');
  s = s.replace(/≥|>=/g, ' greater than or equal to ');
  s = s.replace(/≤|<=/g, ' less than or equal to ');
  s = s.replace(/!=/g, ' not equal to ');

  // Collapse whitespace
  s = s.replace(/\n{2,}/g, '. ').replace(/\n/g, ' ').replace(/\s{2,}/g, ' ').trim();
  s = s.replace(/\.\s*\./g, '.');
  return s;
}

/**
 * Splits cleaned text into natural sentence chunks (max ~360 chars each)
 * so the first chunk plays in <300ms while subsequent chunks prefetch.
 */
export function splitSpeechChunks(text, maxLen = 360) {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) return [];
  const rawSentences = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [cleaned];
  const chunks = [];
  let current = '';

  const pushPiece = (piece) => {
    const trimmed = piece.trim();
    if (!trimmed) return;
    if (!current) {
      current = trimmed;
    } else if ((current + ' ' + trimmed).length <= maxLen) {
      current = `${current} ${trimmed}`;
    } else {
      chunks.push(current);
      current = trimmed;
    }
  };

  for (const raw of rawSentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length <= maxLen) {
      pushPiece(sentence);
    } else {
      const clauses = sentence.split(/(?<=[,;:])\s+/);
      for (const c of clauses) {
        if (c.length <= maxLen) {
          pushPiece(c);
        } else {
          for (const w of c.split(/\s+/)) pushPiece(w);
        }
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/* ---------------- Browser Native Fallback Voice Picker ---------------- */

function pickBrowserVoice(voiceOpt) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const isGB = voiceOpt.lang === 'en-GB';
  const isMale = voiceOpt.gender === 'Male';

  const preferredNames = isGB
    ? (isMale
        ? ['Ryan', 'Daniel', 'Oliver', 'Arthur', 'George', 'Thomas', 'Google UK English Male', 'Male']
        : ['Sonia', 'Libby', 'Serena', 'Kate', 'Martha', 'Stephanie', 'Google UK English Female', 'Female'])
    : (isMale
        ? ['Andrew', 'Guy', 'Brian', 'Christopher', 'Aaron', 'Alex', 'Fred', 'Google US English', 'Male']
        : ['Ava', 'Aria', 'Jenny', 'Emma', 'Samantha', 'Victoria', 'Nicky', 'Allison', 'Google US English', 'Female']);

  const langVoices = voices.filter(v => String(v.lang || '').toLowerCase().replace('_', '-').startsWith(voiceOpt.lang.toLowerCase()));
  const pool = langVoices.length ? langVoices : voices.filter(v => /^en[-_]/i.test(v.lang || ''));

  for (const token of preferredNames) {
    const match = pool.find(v => v.name.toLowerCase().includes(token.toLowerCase()) && v.name.toLowerCase().includes('natural'));
    if (match) return match;
  }
  for (const token of preferredNames) {
    const match = pool.find(v => v.name.toLowerCase().includes(token.toLowerCase()));
    if (match) return match;
  }
  return pool[0] || voices[0] || null;
}

/* ---------------- Speech Synthesis Controller ---------------- */

class SpeechController {
  constructor() {
    this.activeId = null;
    this.state = 'idle'; // 'idle' | 'loading' | 'speaking'
    this.abort = null;
    this.currentAudio = null;
    this.objectUrls = new Set();
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    const snapshot = { id: this.activeId, state: this.state };
    for (const fn of this.listeners) {
      try { fn(snapshot); } catch {}
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('toolbox:speech', { detail: snapshot }));
    }
  }

  isSpeaking(id) {
    return (this.state === 'speaking' || this.state === 'loading') && (!id || this.activeId === id);
  }

  stop() {
    this.abort?.abort();
    this.abort = null;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {}
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    for (const u of this.objectUrls) {
      try { URL.revokeObjectURL(u); } catch {}
    }
    this.objectUrls.clear();
    const hadActive = this.activeId !== null || this.state !== 'idle';
    this.activeId = null;
    this.state = 'idle';
    if (hadActive) this.notify();
  }

  toggle(id, text, options = {}) {
    if (this.isSpeaking(id)) {
      this.stop();
      return false;
    }
    void this.speak(id, text, options);
    return true;
  }

  async fetchNeuralChunk(text, voiceId, rate, signal) {
    const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
    const res = await fetch('/api/assistant/tts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, voice: voiceId, rate }),
      signal,
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('audio')) throw new Error('Unexpected TTS response type');
    const blob = await res.blob();
    if (!blob || blob.size < 64) throw new Error('Empty TTS audio blob');
    const url = URL.createObjectURL(blob);
    this.objectUrls.add(url);
    return url;
  }

  playAudioUrl(url, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
      const audio = new Audio(url);
      this.currentAudio = audio;
      const onAbort = () => {
        try { audio.pause(); audio.src = ''; } catch {}
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      audio.onended = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      audio.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Audio playback failed'));
      };
      audio.play().catch((err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
    });
  }

  speakBrowserFallback(chunks, voiceOpt, rate, signal) {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        reject(new Error('Speech synthesis is not supported in this browser.'));
        return;
      }
      window.speechSynthesis.cancel();
      const chosenVoice = pickBrowserVoice(voiceOpt);
      let idx = 0;

      const next = () => {
        if (signal?.aborted) {
          window.speechSynthesis.cancel();
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        if (idx >= chunks.length) {
          resolve();
          return;
        }
        const utt = new SpeechSynthesisUtterance(chunks[idx++]);
        utt.lang = voiceOpt.lang;
        utt.rate = Math.max(0.75, Math.min(1.5, Number(rate) || 1));
        if (chosenVoice) utt.voice = chosenVoice;
        utt.onend = () => next();
        utt.onerror = (e) => {
          if (e.error === 'canceled' || e.error === 'interrupted') resolve();
          else next();
        };
        if (this.state !== 'speaking') {
          this.state = 'speaking';
          this.notify();
        }
        window.speechSynthesis.speak(utt);
      };

      next();
    });
  }

  async speak(id, rawText, { voice, rate } = {}) {
    this.stop();
    const chunks = splitSpeechChunks(rawText);
    if (!chunks.length) return;

    try { AssistantAudioManager?.pauseAll?.(); } catch {}

    const voiceOpt = getVoiceOption(voice || getSetting('assistantVoice'));
    const speechRate = Number(rate || getSetting('assistantSpeechRate') || 1) || 1;
    const controller = new AbortController();
    const { signal } = controller;

    this.abort = controller;
    this.activeId = id || `tts_${Date.now()}`;
    this.state = 'loading';
    this.notify();

    try {
      // Pipeline neural chunks: fetch chunk i+1 while chunk i is playing
      let nextPromise = this.fetchNeuralChunk(chunks[0], voiceOpt.id, speechRate, signal);
      for (let i = 0; i < chunks.length; i++) {
        const currentUrl = await nextPromise;
        if (signal.aborted) return;
        if (i + 1 < chunks.length) {
          nextPromise = this.fetchNeuralChunk(chunks[i + 1], voiceOpt.id, speechRate, signal);
          nextPromise.catch(() => {}); // Prevent unhandled rejection if current chunk aborts
        }
        if (this.state !== 'speaking') {
          this.state = 'speaking';
          this.notify();
        }
        await this.playAudioUrl(currentUrl, signal);
        try { URL.revokeObjectURL(currentUrl); this.objectUrls.delete(currentUrl); } catch {}
      }
    } catch (err) {
      if (signal.aborted || err?.name === 'AbortError') return;
      // Seamless fallback to browser's native en-GB / en-US voice if offline or server unreachable
      try {
        await this.speakBrowserFallback(chunks, voiceOpt, speechRate, signal);
      } catch {}
    } finally {
      if (this.abort === controller) {
        this.stop();
      }
    }
  }
}

export const speechEngine = new SpeechController();

/* ---------------- Auto-Punctuation & Transcript Formatting ---------------- */

const QUESTION_STARTERS = /^(?:what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|shall|may|might|is|are|am|was|were|do|does|did|have|has|had|isn't|aren't|don't|doesn't|didn't|won't|can't|couldn't|wouldn't|shouldn't)\b/i;

/**
 * Formats and auto-punctuates a raw spoken transcript so it has proper
 * sentence casing, capitalized standalone I / I'm, and a terminal ? or .
 */
export function autoPunctuateTranscript(raw = '') {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Fix standalone lowercase 'i' and "i'm", "i've", "i'll", "i'd"
  s = s.replace(/\bi\b/g, 'I').replace(/\bi'([a-z]+)/gi, (_, suf) => `I'${suf.toLowerCase()}`);

  // Capitalize first letter of the transcript and any letter following sentence punctuation
  s = s.replace(/(^\s*[a-z]|[.!?]\s+[a-z])/g, (m) => m.toUpperCase());

  // Add terminal punctuation if missing
  if (!/[.!?]["')\]}]*$/.test(s)) {
    const lastClause = s.split(/[.!]\s+/).pop()?.trim() || s;
    const isQuestion = QUESTION_STARTERS.test(lastClause) || /\b(?:right|isn't it|aren't they|don't you|do you know|can you tell me|what about)\s*$/i.test(lastClause);
    s += isQuestion ? '?' : '.';
  }
  return s;
}

/* ---------------- Effortless Microphone Recorder & Whisper STT ---------------- */

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function pickRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const c of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(c)) return c;
    } catch {}
  }
  return '';
}

/**
 * Effortless Voice Input Controller:
 * - Applies WebAudio high-pass filtering (85 Hz rumble cut), dynamic compression,
 *   and +7 dB makeup gain so quiet voices are picked up clearly without straining.
 * - Streams real-time audio level (0..1) and optional live interim dictation preview.
 * - Automatically detects when the user finishes speaking (VAD silence detection)
 *   and finalizes transcription via `onComplete`.
 * - Transcribes via /api/assistant/transcribe (OpenAI Whisper Large v3 Turbo on Groq).
 */
export class VoiceInputSession {
  constructor({ onInterim, onComplete, onLevel, onStateChange, lang, silenceTimeoutMs = 1750 } = {}) {
    this.onInterim = onInterim;
    this.onComplete = onComplete;
    this.onLevel = onLevel;
    this.onStateChange = onStateChange;
    this.silenceTimeoutMs = silenceTimeoutMs;
    const voiceOpt = getVoiceOption();
    this.lang = lang || voiceOpt.lang || 'en-GB';
    this.state = 'idle'; // 'idle' | 'listening' | 'transcribing'
    this.aborted = false;
    this.stream = null;
    this.audioCtx = null;
    this.recorder = null;
    this.chunks = [];
    this.levelRaf = 0;
    this.recognition = null;
    this.interimText = '';
    this.maxTimer = 0;
    this.vadTimer = 0;
    this.fetchAbort = null;
    this.hasSpoken = false;
    this.speechFrames = 0;
    this.startedAt = 0;
    this.lastSpeechAt = 0;
  }

  setState(next) {
    this.state = next;
    try { this.onStateChange?.(next); } catch {}
  }

  async start() {
    if (this.state !== 'idle') return;
    this.aborted = false;
    speechEngine.stop(); // Stop any ongoing TTS before recording

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not available in this browser.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (this.aborted) {
      this.cleanupMedia();
      return;
    }

    this.chunks = [];
    this.interimText = '';
    this.hasSpoken = false;
    this.speechFrames = 0;
    this.startedAt = Date.now();
    this.lastSpeechAt = this.startedAt;
    let recordStream = this.stream;

    // WebAudio conditioning pipeline: High-pass (85Hz) -> DynamicsCompressor -> Makeup Gain (2.1x / ~+6.5dB)
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx === 'function') {
      try {
        const ctx = new AudioCtx();
        this.audioCtx = ctx;
        const source = ctx.createMediaStreamSource(this.stream);

        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 85;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -36;
        compressor.knee.value = 24;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.2;

        const gain = ctx.createGain();
        gain.gain.value = 2.1; // Effortless pickup for quiet/relaxed voice

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;

        source.connect(highpass);
        highpass.connect(compressor);
        compressor.connect(gain);
        gain.connect(analyser);

        if (typeof ctx.createMediaStreamDestination === 'function') {
          const dest = ctx.createMediaStreamDestination();
          gain.connect(dest);
          if (dest.stream.getAudioTracks().length) {
            recordStream = dest.stream;
          }
        }

        const bins = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (this.state !== 'listening' || this.aborted) return;
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          // Voice fundamentals & harmonics (~170Hz to ~3.5kHz)
          for (let i = 2; i < 40 && i < bins.length; i++) sum += bins[i];
          const norm = Math.min(1, sum / (38 * 140));
          const now = Date.now();
          if (norm > 0.14) {
            this.speechFrames++;
            this.lastSpeechAt = now;
            if (this.speechFrames >= 4) this.hasSpoken = true;
          } else if (norm > 0.09 && this.hasSpoken) {
            // Trailing syllable energy keeps the window open
            this.lastSpeechAt = now;
          } else {
            this.speechFrames = Math.max(0, this.speechFrames - 1);
          }
          try { this.onLevel?.(norm); } catch {}
          this.levelRaf = requestAnimationFrame(tick);
        };
        this.levelRaf = requestAnimationFrame(tick);
      } catch {
        // Fallback to raw stream if WebAudio graph fails
      }
    }

    const mimeType = pickRecorderMimeType();
    this.mimeType = mimeType || 'audio/webm';
    this.recorder = mimeType ? new MediaRecorder(recordStream, { mimeType }) : new MediaRecorder(recordStream);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start(200);

    // Optional live browser SpeechRecognition for instant interim text preview & offline fallback
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (typeof SpeechRec === 'function') {
      try {
        const rec = new SpeechRec();
        rec.lang = this.lang;
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (event) => {
          if (this.aborted || this.state !== 'listening') return;
          let full = '';
          for (let i = 0; i < event.results.length; i++) {
            full += event.results[i][0]?.transcript || '';
          }
          const trimmed = full.trim();
          if (trimmed) {
            this.interimText = trimmed;
            this.hasSpoken = true;
            this.lastSpeechAt = Date.now();
            try { this.onInterim?.(this.interimText); } catch {}
          }
        };
        rec.onerror = () => {};
        rec.start();
        this.recognition = rec;
      } catch {}
    }

    this.setState('listening');

    // Automatic End-of-Speech Detection (VAD): stop when user pauses after speaking
    if (this.silenceTimeoutMs > 0) {
      this.vadTimer = setInterval(() => {
        if (this.state !== 'listening' || this.aborted) return;
        const now = Date.now();
        if (this.hasSpoken && now - this.lastSpeechAt >= this.silenceTimeoutMs) {
          void this.finishFromVad();
        } else if (!this.hasSpoken && now - this.startedAt >= 8000) {
          // Auto-close if mic was clicked but nobody spoke for 8 seconds
          void this.finishFromVad();
        }
      }, 150);
    }

    this.maxTimer = setTimeout(() => {
      if (this.state === 'listening') void this.finishFromVad();
    }, 90_000);
  }

  async finishFromVad() {
    if (this.state !== 'listening' || this.aborted) return;
    const text = await this.stop();
    if (!this.aborted && text) {
      try { this.onComplete?.(text); } catch {}
    }
  }

  cleanupMedia() {
    clearTimeout(this.maxTimer);
    clearInterval(this.vadTimer);
    this.maxTimer = 0;
    this.vadTimer = 0;
    if (this.levelRaf) { cancelAnimationFrame(this.levelRaf); this.levelRaf = 0; }
    try { this.onLevel?.(0); } catch {}
    if (this.recognition) {
      try { this.recognition.onresult = null; this.recognition.stop(); } catch {}
      this.recognition = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try { track.stop(); } catch {}
      }
      this.stream = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch {}
      this.audioCtx = null;
    }
  }

  cancel() {
    this.aborted = true;
    this.fetchAbort?.abort();
    this.fetchAbort = null;
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.onstop = null; this.recorder.stop(); } catch {}
    }
    this.recorder = null;
    this.chunks = [];
    this.interimText = '';
    this.cleanupMedia();
    if (this.state !== 'idle') this.setState('idle');
  }

  async stop() {
    if (this.state !== 'listening' || this.aborted) return '';
    this.setState('transcribing');

    const blob = await new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
        return;
      }
      this.recorder.onstop = () => resolve(new Blob(this.chunks, { type: this.recorder?.mimeType || this.mimeType }));
      try { this.recorder.stop(); } catch { resolve(new Blob(this.chunks, { type: this.mimeType })); }
    });

    const fallbackText = autoPunctuateTranscript(this.interimText);
    const hadSpeech = this.hasSpoken || Boolean(fallbackText);
    this.recorder = null;
    this.cleanupMedia();

    if (this.aborted || !hadSpeech) {
      this.setState('idle');
      return '';
    }

    const fetchController = new AbortController();
    this.fetchAbort = fetchController;
    const timeoutId = setTimeout(() => fetchController.abort(), 12000);

    try {
      if (!blob || blob.size < 250) {
        return this.aborted ? '' : fallbackText;
      }
      const base64 = await blobToBase64(blob);
      if (this.aborted) return '';
      const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
      if (this.aborted) return '';
      const res = await fetch('/api/assistant/transcribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          audio: base64,
          mimeType: blob.type || this.mimeType,
          lang: this.lang.slice(0, 2),
        }),
        signal: fetchController.signal,
      });
      if (this.aborted) return '';
      if (res.ok) {
        const data = await res.json();
        const text = autoPunctuateTranscript(data?.text || '');
        if (text) return this.aborted ? '' : text;
      }
      return this.aborted ? '' : fallbackText;
    } catch {
      return this.aborted ? '' : fallbackText;
    } finally {
      clearTimeout(timeoutId);
      if (this.fetchAbort === fetchController) this.fetchAbort = null;
      if (this.state !== 'idle') this.setState('idle');
    }
  }
}
