import { resolveEnvironmentsApiBase } from '@kernel/execution/environments-client';

export type VoiceInputState = 'idle' | 'listening' | 'transcribing';

export interface VoiceInputSessionOptions {
  onInterim?: (text: string) => void;
  onComplete?: (text: string) => void;
  onLevel?: (level: number) => void;
  onStateChange?: (state: VoiceInputState) => void;
  onError?: (message: string) => void;
  getAccessToken?: () => Promise<string | null> | string | null;
  lang?: string;
  silenceTimeoutMs?: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function isVoiceInputSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const hasMedia = Boolean(navigator.mediaDevices?.getUserMedia);
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return hasMedia || Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function autoPunctuateTranscript(raw: string): string {
  let text = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  text = text.replace(/\bi\b/g, 'I').replace(/\bi'm\b/gi, "I'm");
  text = text.replace(/^[a-z]/, (c) => c.toUpperCase());
  text = text.replace(/([.?!]\s+)([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  if (!/[.?!…]$/.test(text)) {
    const startsQuestion =
      /^(what|why|how|when|where|who|which|can|could|would|will|should|do|does|did|is|are|was|were|have|has|had)\b/i.test(
        text,
      );
    text += startsQuestion ? '?' : '.';
  }
  return text;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* ignore */
    }
  }
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode audio.'));
    reader.readAsDataURL(blob);
  });
}

export class RebirthVoiceInputSession {
  private readonly opts: VoiceInputSessionOptions;
  private readonly lang: string;
  private readonly silenceTimeoutMs: number;
  private state: VoiceInputState = 'idle';
  private aborted = false;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private mimeType = 'audio/webm';
  private levelRaf = 0;
  private recognition: SpeechRecognitionLike | null = null;
  private interimText = '';
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private fetchAbort: AbortController | null = null;
  private hasSpoken = false;
  private speechFrames = 0;
  private startedAt = 0;
  private lastSpeechAt = 0;

  constructor(opts: VoiceInputSessionOptions = {}) {
    this.opts = opts;
    this.lang = opts.lang || (typeof navigator !== 'undefined' ? navigator.language : '') || 'en-US';
    this.silenceTimeoutMs = opts.silenceTimeoutMs ?? 1750;
  }

  getState(): VoiceInputState {
    return this.state;
  }

  private setState(next: VoiceInputState): void {
    this.state = next;
    try {
      this.opts.onStateChange?.(next);
    } catch {
      /* ignore */
    }
  }

  private cleanupMedia(): void {
    if (this.levelRaf) {
      cancelAnimationFrame(this.levelRaf);
      this.levelRaf = 0;
    }
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        /* ignore */
      }
      this.recognition = null;
    }
    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        /* ignore */
      }
      this.audioCtx = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      this.stream = null;
    }
    try {
      this.opts.onLevel?.(0);
    } catch {
      /* ignore */
    }
  }

  async start(): Promise<void> {
    if (this.state !== 'idle') return;
    this.aborted = false;
    stopAssistantSpeech();

    this.chunks = [];
    this.interimText = '';
    this.hasSpoken = false;
    this.speechFrames = 0;
    this.startedAt = Date.now();
    this.lastSpeechAt = this.startedAt;

    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    const hasGetUserMedia = Boolean(navigator.mediaDevices?.getUserMedia);

    if (!hasGetUserMedia && !SpeechRec) {
      throw new Error('Microphone and speech recognition are not available in this browser.');
    }

    if (hasGetUserMedia) {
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

      let recordStream = this.stream;
      const AudioCtxCtor = w.AudioContext || w.webkitAudioContext;
      if (AudioCtxCtor) {
        try {
          const ctx = new AudioCtxCtor();
          this.audioCtx = ctx;
          const src = ctx.createMediaStreamSource(this.stream);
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
          gain.gain.value = 2.1;

          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.72;

          const dest = ctx.createMediaStreamDestination();
          src.connect(highpass);
          highpass.connect(compressor);
          compressor.connect(gain);
          gain.connect(analyser);
          analyser.connect(dest);
          recordStream = dest.stream;

          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tickLevel = () => {
            if (this.state !== 'listening' || this.aborted) return;
            analyser.getByteFrequencyData(bins);
            let sum = 0;
            const end = Math.min(40, bins.length);
            for (let i = 2; i < end; i++) sum += bins[i] ?? 0;
            const norm = Math.min(1, sum / (38 * 140));
            try {
              this.opts.onLevel?.(norm);
            } catch {
              /* ignore */
            }
            if (norm > 0.14) {
              this.speechFrames += 1;
              if (this.speechFrames >= 4) {
                this.hasSpoken = true;
                this.lastSpeechAt = Date.now();
              }
            } else if (norm > 0.09 && this.hasSpoken) {
              this.lastSpeechAt = Date.now();
            } else if (!this.hasSpoken) {
              this.speechFrames = Math.max(0, this.speechFrames - 1);
            }
            this.levelRaf = requestAnimationFrame(tickLevel);
          };
          this.levelRaf = requestAnimationFrame(tickLevel);
        } catch {
          recordStream = this.stream;
        }
      }

      if (typeof MediaRecorder !== 'undefined') {
        try {
          this.mimeType = pickRecorderMimeType();
          this.recorder = new MediaRecorder(recordStream, { mimeType: this.mimeType });
          this.recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
          };
          this.recorder.start(200);
        } catch {
          this.recorder = null;
        }
      }
    }

    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = this.lang;
        rec.onresult = (ev) => {
          let combined = '';
          for (let i = 0; i < ev.results.length; i++) {
            const item = ev.results[i];
            const transcript = item?.[0]?.transcript || '';
            combined += transcript;
          }
          const trimmed = combined.trim();
          if (trimmed) {
            this.interimText = trimmed;
            this.hasSpoken = true;
            this.lastSpeechAt = Date.now();
            try {
              this.opts.onInterim?.(trimmed);
            } catch {
              /* ignore */
            }
          }
        };
        rec.onerror = () => {
          /* fall back to server Whisper transcription */
        };
        rec.start();
        this.recognition = rec;
      } catch {
        this.recognition = null;
      }
    }

    this.setState('listening');

    this.vadTimer = setInterval(() => {
      if (this.state !== 'listening' || this.aborted) return;
      const now = Date.now();
      if (this.hasSpoken && now - this.lastSpeechAt >= this.silenceTimeoutMs) {
        void this.finalize();
      } else if (!this.hasSpoken && now - this.startedAt >= 8000) {
        void this.finalize();
      }
    }, 150);

    this.maxTimer = setTimeout(() => {
      if (this.state === 'listening') {
        void this.finalize();
      }
    }, 90_000);
  }

  private async finalize(): Promise<void> {
    const text = await this.stop();
    if (!this.aborted && text) {
      try {
        this.opts.onComplete?.(text);
      } catch {
        /* ignore */
      }
    }
  }

  cancel(): void {
    this.aborted = true;
    this.fetchAbort?.abort();
    this.fetchAbort = null;
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.onstop = null;
        this.recorder.stop();
      } catch {
        /* ignore */
      }
    }
    this.recorder = null;
    this.chunks = [];
    this.interimText = '';
    this.cleanupMedia();
    if (this.state !== 'idle') this.setState('idle');
  }

  async stop(): Promise<string> {
    if (this.state !== 'listening' || this.aborted) return '';
    this.setState('transcribing');

    const blob = await new Promise<Blob>((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
        return;
      }
      this.recorder.onstop = () =>
        resolve(new Blob(this.chunks, { type: this.recorder?.mimeType || this.mimeType }));
      try {
        this.recorder.stop();
      } catch {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
      }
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
    const timeoutId = setTimeout(() => fetchController.abort(), 12_000);

    try {
      if (!blob || blob.size < 250) {
        return this.aborted ? '' : fallbackText;
      }
      const base64 = await blobToBase64(blob);
      if (this.aborted) return '';
      const token = await Promise.resolve(this.opts.getAccessToken?.() ?? null);
      if (this.aborted) return '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token.trim()) {
        headers.Authorization = `Bearer ${token.trim()}`;
      }
      const apiBase = resolveEnvironmentsApiBase();
      const res = await fetch(`${apiBase}/api/assistant/transcribe`, {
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
        const data = (await res.json().catch(() => null)) as { text?: unknown } | null;
        const text = autoPunctuateTranscript(typeof data?.text === 'string' ? data.text : '');
        if (text) return this.aborted ? '' : text;
      }
      return this.aborted ? '' : fallbackText;
    } catch {
      return this.aborted ? '' : fallbackText;
    } finally {
      clearTimeout(timeoutId);
      if (this.fetchAbort === fetchController) this.fetchAbort = null;
      if (this.getState() !== 'idle') this.setState('idle');
    }
  }
}

let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let activeAbort: AbortController | null = null;
let speechGeneration = 0;

function cleanTextForSpeech(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^[#>*\-\s]+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopAssistantSpeech(): void {
  speechGeneration += 1;
  activeAbort?.abort();
  activeAbort = null;
  if (activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio.src = '';
    } catch {
      /* ignore */
    }
    activeAudio = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {
      /* ignore */
    }
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

export async function speakAssistantText(
  rawText: string,
  opts: {
    getAccessToken?: () => Promise<string | null> | string | null;
    voice?: string;
    lang?: string;
    rate?: number;
    onEnd?: () => void;
  } = {},
): Promise<void> {
  stopAssistantSpeech();
  const myGen = speechGeneration;
  const clean = cleanTextForSpeech(rawText);
  if (!clean) {
    opts.onEnd?.();
    return;
  }

  const rate =
    typeof opts.rate === 'number' && Number.isFinite(opts.rate)
      ? Math.max(0.75, Math.min(1.5, opts.rate))
      : 1;
  const voice = typeof opts.voice === 'string' && opts.voice.trim() ? opts.voice.trim() : undefined;
  const lang = typeof opts.lang === 'string' && opts.lang.trim() ? opts.lang.trim() : undefined;

  const controller = new AbortController();
  activeAbort = controller;

  try {
    const token = await Promise.resolve(opts.getAccessToken?.() ?? null);
    if (controller.signal.aborted || myGen !== speechGeneration) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token && token.trim()) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }
    const apiBase = resolveEnvironmentsApiBase();
    const res = await fetch(`${apiBase}/api/assistant/tts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: clean.slice(0, 3000),
        ...(voice ? { voice } : {}),
        ...(rate !== 1 ? { rate } : {}),
      }),
      signal: controller.signal,
    });
    if (controller.signal.aborted || myGen !== speechGeneration) return;
    if (res.ok) {
      const blob = await res.blob();
      if (controller.signal.aborted || myGen !== speechGeneration) return;
      const url = URL.createObjectURL(blob);
      activeAudioUrl = url;
      const audio = new Audio(url);
      audio.playbackRate = rate;
      activeAudio = audio;
      audio.onended = () => {
        if (myGen === speechGeneration) stopAssistantSpeech();
        opts.onEnd?.();
      };
      audio.onerror = () => {
        if (myGen === speechGeneration) stopAssistantSpeech();
        opts.onEnd?.();
      };
      await audio.play();
      return;
    }
  } catch {
    if (controller.signal.aborted || myGen !== speechGeneration) return;
  }

  if (controller.signal.aborted || myGen !== speechGeneration) return;

  // Fallback to browser SpeechSynthesis (guarded against superseded generations)
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean.slice(0, 3000));
      if (lang) utterance.lang = lang;
      utterance.rate = rate;
      utterance.onend = () => {
        if (myGen === speechGeneration) opts.onEnd?.();
      };
      utterance.onerror = () => {
        if (myGen === speechGeneration) opts.onEnd?.();
      };
      window.speechSynthesis.speak(utterance);
      return;
    } catch {
      /* ignore */
    }
  }
  if (myGen === speechGeneration) opts.onEnd?.();
}
