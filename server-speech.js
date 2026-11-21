/* ============================================================
   Toolbox Speech Server — Neural Text-to-Speech & Whisper STT

   POST /api/assistant/tts
     body: { text, voice, rate? }
     Returns audio/mpeg (MP3) for one of the four canonical voices:
       gb-female (default) -> British Female (en-GB-SoniaNeural)
       gb-male             -> British Male   (en-GB-RyanNeural)
       us-female           -> American Female (en-US-AvaMultilingualNeural)
       us-male             -> American Male   (en-US-AndrewMultilingualNeural)

     Provider failover order:
       1. Azure Cognitive Speech REST API (if AZURE_SPEECH_KEY & AZURE_SPEECH_REGION set)
       2. Microsoft Edge Read-Aloud Neural WebSocket (free, keyless, studio neural MP3)
       3. OpenAI TTS (/v1/audio/speech, if OPENAI_API_KEY set)

   POST /api/assistant/transcribe
     body: { audio, mimeType?, lang? }  (base64 audio from MediaRecorder)
     Returns { success: true, text, provider }

     Provider failover order:
       1. Groq Whisper (`whisper-large-v3-turbo`, free tier via GROQ_API_KEY)
       2. Gemini Flash native audio transcription (free tier via GEMINI_API_KEY)
       3. OpenAI Whisper (`whisper-1`, via OPENAI_API_KEY)
   ============================================================ */

import crypto from 'node:crypto';
import WebSocket from 'ws';
import { authenticatedUser } from './server-assistant.js';
import { isLocalDevelopmentRequest } from './server-security.js';

export const SPEECH_VOICES = Object.freeze({
  'gb-female': {
    id: 'gb-female',
    label: 'British Female',
    accent: 'British',
    gender: 'Female',
    lang: 'en-GB',
    edgeVoice: 'en-GB-AdaMultilingualNeural',
    edgeFallbackVoice: 'en-GB-SoniaNeural',
    geminiVoice: 'Aoede',
    openaiVoice: 'fable',
    openaiInstructions: 'Speak in a natural, warm, articulate British English (Received Pronunciation) female voice.',
  },
  'gb-male': {
    id: 'gb-male',
    label: 'British Male',
    accent: 'British',
    gender: 'Male',
    lang: 'en-GB',
    edgeVoice: 'en-GB-OllieMultilingualNeural',
    edgeFallbackVoice: 'en-GB-RyanNeural',
    geminiVoice: 'Puck',
    openaiVoice: 'ash',
    openaiInstructions: 'Speak in a clear, calm, natural British English male voice.',
  },
  'us-female': {
    id: 'us-female',
    label: 'American Female',
    accent: 'American',
    gender: 'Female',
    lang: 'en-US',
    edgeVoice: 'en-US-AvaMultilingualNeural',
    edgeFallbackVoice: 'en-US-AriaNeural',
    geminiVoice: 'Kore',
    openaiVoice: 'nova',
    openaiInstructions: 'Speak in a natural, conversational American English female voice.',
  },
  'us-male': {
    id: 'us-male',
    label: 'American Male',
    accent: 'American',
    gender: 'Male',
    lang: 'en-US',
    edgeVoice: 'en-US-AndrewMultilingualNeural',
    edgeFallbackVoice: 'en-US-BrianMultilingualNeural',
    geminiVoice: 'Charon',
    openaiVoice: 'onyx',
    openaiInstructions: 'Speak in a warm, natural American English male voice.',
  },
});

export const DEFAULT_SPEECH_VOICE = 'gb-female';

export function resolveVoiceConfig(voiceId) {
  return SPEECH_VOICES[voiceId] || SPEECH_VOICES[DEFAULT_SPEECH_VOICE];
}

// Small LRU cache for repeated phrases / UI previews (up to 48 clips, 15 min TTL)
const TTS_CACHE_MAX = 48;
const TTS_CACHE_TTL_MS = 15 * 60 * 1000;
const ttsCache = new Map();

function getCachedAudio(key) {
  const entry = ttsCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > TTS_CACHE_TTL_MS) {
    ttsCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedAudio(key, buffer, provider) {
  if (!buffer || buffer.length < 128 || buffer.length > 2 * 1024 * 1024) return;
  if (ttsCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsCache.keys().next().value;
    if (oldest) ttsCache.delete(oldest);
  }
  ttsCache.set(key, { buffer, provider, at: Date.now() });
}

function escapeSsml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatRatePercent(rate = 1) {
  const clamped = Math.max(0.5, Math.min(2.0, Number(rate) || 1));
  const pct = Math.round((clamped - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

// Microsoft Edge Read-Aloud Sec-MS-GEC token generator
const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM_FULL_VERSION = '130.0.2849.68';
const EDGE_CHROMIUM_MAJOR = '130';
const WIN_EPOCH_OFFSET = 11644473600n;

function generateSecMsGec() {
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  let ticks = nowSeconds + WIN_EPOCH_OFFSET;
  ticks -= ticks % 300n;
  const fileTimeTicks = ticks * 10000000n;
  const strToHash = `${fileTimeTicks.toString()}${EDGE_TRUSTED_CLIENT_TOKEN}`;
  return crypto.createHash('sha256').update(strToHash, 'ascii').digest('hex').toUpperCase();
}

export function buildEdgeSsml(text, voiceCfg, rate = 1, voiceNameOverride = '') {
  const ratePct = formatRatePercent(rate);
  const voiceName = voiceNameOverride || voiceCfg.edgeVoice;
  return (
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${voiceCfg.lang}'>` +
    `<voice name='${voiceName}'>` +
    `<prosody pitch='+0Hz' rate='${ratePct}' volume='+0%'>${escapeSsml(text)}</prosody>` +
    `</voice></speak>`
  );
}

/**
 * Tier 1A: Official Azure Speech REST API (when AZURE_SPEECH_KEY & AZURE_SPEECH_REGION are configured).
 */
async function synthesizeWithAzureRest(text, voiceCfg, rate = 1) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION || 'eastus';
  if (!key) return null;
  const ssml = buildEdgeSsml(text, voiceCfg, rate);
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
      'User-Agent': 'ToolboxSpeech/1.0',
    },
    body: ssml,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`Azure Speech HTTP ${res.status}`);
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length < 128) throw new Error('Azure Speech returned empty audio');
  return buf;
}

/**
 * Tier 1B: Microsoft Edge Neural Read-Aloud WebSocket stream (free, keyless).
 */
export function synthesizeWithEdgeNeural(text, voiceCfg, rate = 1, voiceNameOverride = '') {
  return new Promise((resolve, reject) => {
    const connectId = crypto.randomUUID().replace(/-/g, '');
    const requestId = crypto.randomUUID().replace(/-/g, '');
    const secMsGec = generateSecMsGec();
    const wsUrl =
      `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
      `?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
      `&Sec-MS-GEC=${secMsGec}` +
      `&Sec-MS-GEC-Version=1-${EDGE_CHROMIUM_FULL_VERSION}` +
      `&ConnectionId=${connectId}`;

    const ws = new WebSocket(wsUrl, {
      headers: {
        'Pragma': 'no-cache',
        'Cache-Control': 'no-cache',
        'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${EDGE_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${EDGE_CHROMIUM_FULL_VERSION}`,
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'en-GB,en-US;q=0.9,en;q=0.8',
      },
      handshakeTimeout: 8000,
    });

    const audioChunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch {}
        reject(new Error('Edge neural TTS timed out'));
      }
    }, 14000);

    const finish = (err, buf) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(buf);
    };

    ws.on('open', () => {
      const timestamp = new Date().toUTCString();
      const configHeader =
        `X-Timestamp:${timestamp}\r\n` +
        `Content-Type:application/json; charset=utf-8\r\n` +
        `Path:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
              },
            },
          },
        });
      ws.send(configHeader);

      const ssml = buildEdgeSsml(text, voiceCfg, rate, voiceNameOverride);
      const ssmlFrame =
        `X-RequestId:${requestId}\r\n` +
        `Content-Type:application/ssml+xml\r\n` +
        `X-Timestamp:${timestamp}Z\r\n` +
        `Path:ssml\r\n\r\n` +
        ssml;
      ws.send(ssmlFrame);
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (buf.length < 2) return;
        const headerLen = buf.readUInt16BE(0);
        if (buf.length > headerLen + 2) {
          const headerText = buf.subarray(2, 2 + headerLen).toString('utf8');
          if (headerText.includes('Path:audio')) {
            audioChunks.push(buf.subarray(2 + headerLen));
          }
        }
      } else {
        const msg = data.toString('utf8');
        if (msg.includes('Path:turn.end')) {
          const full = Buffer.concat(audioChunks);
          if (full.length < 64) finish(new Error('Edge neural TTS returned empty audio stream'));
          else finish(null, full);
        }
      }
    });

    ws.on('error', (err) => finish(err));
    ws.on('close', () => {
      if (!settled) {
        const full = Buffer.concat(audioChunks);
        if (full.length >= 64) finish(null, full);
        else finish(new Error('Edge neural TTS socket closed before audio completed'));
      }
    });
  });
}

/**
 * Tier 2: OpenAI TTS failover (when OPENAI_API_KEY is configured).
 */
async function synthesizeWithOpenAI(text, voiceCfg, rate = 1) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const speed = Math.max(0.5, Math.min(2.0, Number(rate) || 1));
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.ASSISTANT_OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      input: text,
      voice: voiceCfg.openaiVoice,
      instructions: voiceCfg.openaiInstructions,
      response_format: 'mp3',
      speed,
    }),
    signal: AbortSignal.timeout(14000),
  });
  if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}`);
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length < 128) throw new Error('OpenAI TTS returned empty audio');
  return buf;
}

export async function synthesizeSpeech({ text, voice = DEFAULT_SPEECH_VOICE, rate = 1 }) {
  const cleaned = String(text || '').trim().slice(0, 2400);
  if (!cleaned) throw new Error('Text is required for speech synthesis.');
  const voiceCfg = resolveVoiceConfig(voice);
  const clampedRate = Math.max(0.75, Math.min(1.5, Number(rate) || 1));
  const cacheKey = `${voiceCfg.id}:${clampedRate.toFixed(2)}:${cleaned}`;
  const cached = getCachedAudio(cacheKey);
  if (cached) return { buffer: cached.buffer, provider: cached.provider, voice: voiceCfg.id };

  const errors = [];

  // 1. Official Azure Speech REST API if configured
  if (process.env.AZURE_SPEECH_KEY) {
    try {
      const buffer = await synthesizeWithAzureRest(cleaned, voiceCfg, clampedRate);
      if (buffer) {
        setCachedAudio(cacheKey, buffer, 'azure');
        return { buffer, provider: 'azure', voice: voiceCfg.id };
      }
    } catch (err) {
      errors.push(`azure: ${err.message}`);
    }
  }

  // 2. Microsoft Edge Neural Read-Aloud (free, keyless — primary HD Multilingual voice, then fallback neural voice)
  for (const voiceName of [voiceCfg.edgeVoice, voiceCfg.edgeFallbackVoice].filter(Boolean)) {
    try {
      const buffer = await synthesizeWithEdgeNeural(cleaned, voiceCfg, clampedRate, voiceName);
      if (buffer) {
        setCachedAudio(cacheKey, buffer, 'edge-neural');
        return { buffer, provider: 'edge-neural', voice: voiceCfg.id };
      }
    } catch (err) {
      errors.push(`edge-neural(${voiceName}): ${err.message}`);
    }
  }

  // 3. OpenAI TTS failover if configured
  if (process.env.OPENAI_API_KEY) {
    try {
      const buffer = await synthesizeWithOpenAI(cleaned, voiceCfg, clampedRate);
      if (buffer) {
        setCachedAudio(cacheKey, buffer, 'openai');
        return { buffer, provider: 'openai', voice: voiceCfg.id };
      }
    } catch (err) {
      errors.push(`openai: ${err.message}`);
    }
  }

  const err = new Error(`Neural speech synthesis unavailable (${errors.join('; ') || 'no provider succeeded'})`);
  err.status = 503;
  throw err;
}

/* ============================================================
   Speech-to-Text (Whisper via Groq -> Gemini Flash -> OpenAI)
   ============================================================ */

const QUESTION_STARTERS = /^(?:what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|shall|may|might|is|are|am|was|were|do|does|did|have|has|had|isn't|aren't|don't|doesn't|didn't|won't|can't|couldn't|wouldn't|shouldn't)\b/i;

/**
 * Formats and auto-punctuates a raw spoken transcript so it has proper
 * sentence casing, commas on natural conjunctions, and a question mark
 * or full stop at the end.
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

function extForMime(mime = '') {
  const m = String(mime).toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return { ext: 'm4a', type: 'audio/mp4' };
  if (m.includes('ogg') || m.includes('opus') && !m.includes('webm')) return { ext: 'ogg', type: 'audio/ogg' };
  if (m.includes('wav')) return { ext: 'wav', type: 'audio/wav' };
  if (m.includes('mp3') || m.includes('mpeg')) return { ext: 'mp3', type: 'audio/mpeg' };
  return { ext: 'webm', type: 'audio/webm' };
}

const WHISPER_PUNCTUATION_PROMPT = 'Hello, how does this work? Let us check the details, step by step, with proper punctuation, capitalization, commas, and question marks.';

/**
 * Tier 1: OpenAI Whisper Large v3 Turbo running on Groq (free tier via GROQ_API_KEY).
 */
async function transcribeWithGroqWhisper(audioBuffer, mimeType, lang = 'en') {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  const { ext, type } = extForMime(mimeType);
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type }), `speech.${ext}`);
  form.append('model', process.env.ASSISTANT_GROQ_STT_MODEL || 'whisper-large-v3-turbo');
  form.append('language', String(lang || 'en').slice(0, 2).toLowerCase());
  form.append('prompt', WHISPER_PUNCTUATION_PROMPT);
  form.append('response_format', 'json');
  form.append('temperature', '0');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Groq Whisper HTTP ${res.status}: ${detail.slice(0, 140)}`);
  }
  const data = await res.json();
  return { text: autoPunctuateTranscript(data?.text || ''), provider: 'groq-whisper' };
}

/**
 * Tier 2: Gemini Flash native audio transcription (free tier via GEMINI_API_KEY).
 */
async function transcribeWithGemini(audioBuffer, mimeType) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const { type } = extForMime(mimeType);
  const model = process.env.ASSISTANT_GEMINI_STT_MODEL || 'gemini-2.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [
          { text: 'Transcribe the spoken words in this audio recording verbatim with natural punctuation, capitalization, commas, and question marks. Output only the spoken transcript. If there is no speech, output an empty string.' },
          { inlineData: { mimeType: type, data: audioBuffer.toString('base64') } },
        ],
      }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Gemini STT HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || '';
  return { text: autoPunctuateTranscript(text), provider: 'gemini-audio' };
}

/**
 * Tier 3: OpenAI Whisper API failover (when OPENAI_API_KEY is configured).
 */
async function transcribeWithOpenAIWhisper(audioBuffer, mimeType, lang = 'en') {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const { ext, type } = extForMime(mimeType);
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type }), `speech.${ext}`);
  form.append('model', process.env.ASSISTANT_OPENAI_STT_MODEL || 'whisper-1');
  form.append('language', String(lang || 'en').slice(0, 2).toLowerCase());
  form.append('prompt', WHISPER_PUNCTUATION_PROMPT);
  form.append('response_format', 'json');

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`OpenAI Whisper HTTP ${res.status}`);
  const data = await res.json();
  return { text: autoPunctuateTranscript(data?.text || ''), provider: 'openai-whisper' };
}

export async function transcribeAudio({ audioBase64, mimeType = 'audio/webm', lang = 'en' }) {
  const cleanB64 = String(audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) throw new Error('Audio payload is required.');
  const audioBuffer = Buffer.from(cleanB64, 'base64');
  if (audioBuffer.length < 100) throw new Error('Audio recording was too short.');
  if (audioBuffer.length > 12 * 1024 * 1024) throw new Error('Audio recording exceeds the 12 MB limit.');

  const errors = [];

  if (process.env.GROQ_API_KEY) {
    try {
      const out = await transcribeWithGroqWhisper(audioBuffer, mimeType, lang);
      if (out) return out;
    } catch (err) {
      errors.push(`groq: ${err.message}`);
    }
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      const out = await transcribeWithGemini(audioBuffer, mimeType);
      if (out) return out;
    } catch (err) {
      errors.push(`gemini: ${err.message}`);
    }
  }

  if (process.env.OPENAI_API_KEY) {
    try {
      const out = await transcribeWithOpenAIWhisper(audioBuffer, mimeType, lang);
      if (out) return out;
    } catch (err) {
      errors.push(`openai: ${err.message}`);
    }
  }

  const err = new Error('Voice transcription is not available right now.');
  err.status = 503;
  err.details = errors;
  throw err;
}

/* ============================================================
   HTTP Route Handler (/api/assistant/tts & /api/assistant/transcribe)
   ============================================================ */

function readJsonBody(request, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;
    request.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        const err = new Error('Request payload is too large.');
        err.status = 413;
        reject(err);
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (aborted) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON request body.');
        err.status = 400;
        reject(err);
      }
    });
    request.on('error', reject);
  });
}

export async function handleSpeechRequest(request, response, url) {
  if (url.pathname !== '/api/assistant/tts' && url.pathname !== '/api/assistant/transcribe') {
    return false;
  }

  if (request.method !== 'POST') {
    response.writeHead(405, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ success: false, error: 'Method not allowed.' }));
    return true;
  }

  // Require signed-in user in production (local dev allows testing without auth)
  if (!isLocalDevelopmentRequest(request)) {
    let user = null;
    try { user = await authenticatedUser(request); } catch { user = null; }
    if (!user) {
      response.writeHead(401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: 'Sign in to Toolbox to use voice features.' }));
      return true;
    }
  }

  if (url.pathname === '/api/assistant/tts') {
    try {
      const body = await readJsonBody(request, 64 * 1024);
      const { buffer, provider, voice } = await synthesizeSpeech({
        text: body.text,
        voice: body.voice || DEFAULT_SPEECH_VOICE,
        rate: body.rate ?? 1,
      });
      response.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'private, max-age=900',
        'X-Speech-Provider': provider,
        'X-Speech-Voice': voice,
      });
      response.end(buffer);
    } catch (err) {
      const status = err.status || 503;
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({
        success: false,
        fallback: 'browser',
        error: status === 400 || status === 413 ? err.message : 'Neural voice stream unavailable; switching to device voice.',
      }));
    }
    return true;
  }

  if (url.pathname === '/api/assistant/transcribe') {
    try {
      const body = await readJsonBody(request, 16 * 1024 * 1024);
      const { text, provider } = await transcribeAudio({
        audioBase64: body.audio,
        mimeType: body.mimeType || 'audio/webm',
        lang: body.lang || 'en',
      });
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: true, text, provider }));
    } catch (err) {
      const status = err.status || 503;
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({
        success: false,
        error: status === 400 || status === 413 ? err.message : 'Could not transcribe audio right now.',
      }));
    }
    return true;
  }

  return false;
}
