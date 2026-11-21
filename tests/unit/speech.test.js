import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  VOICE_OPTIONS,
  DEFAULT_VOICE_ID,
  normalizeVoiceId,
  getVoiceOption,
  cleanTextForSpeech,
  splitSpeechChunks,
  autoPunctuateTranscript,
} from '../../js/lib/speech.js';
import {
  SPEECH_VOICES,
  DEFAULT_SPEECH_VOICE,
  resolveVoiceConfig,
  buildEdgeSsml,
  handleSpeechRequest,
  autoPunctuateTranscript as serverAutoPunctuate,
} from '../../server-speech.js';
import { DEFAULT_SETTINGS } from '../../js/lib/settings.js';

test('strictly four canonical voices are exposed, with British Female as default', () => {
  assert.equal(VOICE_OPTIONS.length, 4);
  assert.deepEqual(
    VOICE_OPTIONS.map(v => v.id),
    ['gb-female', 'gb-male', 'us-female', 'us-male'],
  );
  assert.equal(DEFAULT_VOICE_ID, 'gb-female');
  assert.equal(DEFAULT_SPEECH_VOICE, 'gb-female');
  assert.equal(DEFAULT_SETTINGS.assistantVoice, 'gb-female');
  assert.equal(normalizeVoiceId('unknown-voice'), 'gb-female');
  assert.equal(normalizeVoiceId('gb-male'), 'gb-male');
  assert.equal(normalizeVoiceId('us-female'), 'us-female');
  assert.equal(normalizeVoiceId('us-male'), 'us-male');

  assert.equal(getVoiceOption('gb-female').lang, 'en-GB');
  assert.equal(getVoiceOption('gb-male').lang, 'en-GB');
  assert.equal(getVoiceOption('us-female').lang, 'en-US');
  assert.equal(getVoiceOption('us-male').lang, 'en-US');
});

test('server voice catalog matches the four British and American HD Multilingual neural voices with fallbacks', () => {
  assert.deepEqual(Object.keys(SPEECH_VOICES), ['gb-female', 'gb-male', 'us-female', 'us-male']);
  assert.equal(resolveVoiceConfig('gb-female').edgeVoice, 'en-GB-AdaMultilingualNeural');
  assert.equal(resolveVoiceConfig('gb-female').edgeFallbackVoice, 'en-GB-SoniaNeural');
  assert.equal(resolveVoiceConfig('gb-male').edgeVoice, 'en-GB-OllieMultilingualNeural');
  assert.equal(resolveVoiceConfig('gb-male').edgeFallbackVoice, 'en-GB-RyanNeural');
  assert.equal(resolveVoiceConfig('us-female').edgeVoice, 'en-US-AvaMultilingualNeural');
  assert.equal(resolveVoiceConfig('us-male').edgeVoice, 'en-US-AndrewMultilingualNeural');
  assert.equal(resolveVoiceConfig('invalid').id, 'gb-female');
});

test('buildEdgeSsml escapes XML characters and formats speaking rate cleanly', () => {
  const cfg = resolveVoiceConfig('gb-female');
  const ssml = buildEdgeSsml('Tom & Jerry: 5 < 10 and "hello"', cfg, 1.1);
  assert.match(ssml, /xml:lang='en-GB'/);
  assert.match(ssml, /name='en-GB-AdaMultilingualNeural'/);
  assert.match(ssml, /rate='\+10%'/);
  assert.match(ssml, /Tom &amp; Jerry: 5 &lt; 10 and &quot;hello&quot;/);
});

test('autoPunctuateTranscript capitalizes sentences, standalone I, and adds terminal ? or .', () => {
  assert.equal(autoPunctuateTranscript('how does photosynthesis work'), 'How does photosynthesis work?');
  assert.equal(autoPunctuateTranscript('i think i\'m ready to start the lesson'), 'I think I\'m ready to start the lesson.');
  assert.equal(serverAutoPunctuate('can you explain object oriented analysis'), 'Can you explain object oriented analysis?');
  assert.equal(serverAutoPunctuate('first sentence. second sentence is a question right'), 'First sentence. Second sentence is a question right?');
});

test('cleanTextForSpeech converts Markdown, code blocks, URLs, and LaTeX math to spoken English', () => {
  const input = [
    '<thought>private reasoning here</thought>',
    '# Quadratic Formula',
    'The equation is $\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$ where $a \\neq 0$.',
    'Read more at [Wikipedia](https://en.wikipedia.org/wiki/Quadratic_formula) or https://example.com/test.',
    '```python\ndef solve(a, b, c):\n    return 0\n```',
    '- **First point** → x >= 5',
  ].join('\n\n');

  const spoken = cleanTextForSpeech(input);
  assert.doesNotMatch(spoken, /private reasoning/);
  assert.doesNotMatch(spoken, /https?:\/\//);
  assert.doesNotMatch(spoken, /\\frac|\\sqrt|\\neq/);
  assert.doesNotMatch(spoken, /def solve/);
  assert.match(spoken, /Quadratic Formula/);
  assert.match(spoken, /plus or minus/);
  assert.match(spoken, /the square root of/);
  assert.match(spoken, /b squared/);
  assert.match(spoken, /is not equal to/);
  assert.match(spoken, /python code example shown on screen/i);
  assert.match(spoken, /First point leads to x greater than or equal to 5/);
});

test('splitSpeechChunks breaks long passages at natural sentence boundaries', () => {
  const text = 'First short sentence. Second sentence with a bit more detail! Third sentence asks a question? ' +
    'Fourth sentence is quite long and carries on across several clauses, with commas, semicolons; and extra explanations so that it exceeds a small limit.';
  const chunks = splitSpeechChunks(text, 110);
  assert.ok(chunks.length >= 2);
  for (const c of chunks) {
    assert.ok(c.length <= 110, `Chunk exceeded 110 chars: "${c}" (${c.length})`);
  }
  assert.equal(chunks.join(' '), cleanTextForSpeech(text));
});

test('handleSpeechRequest validates HTTP methods and empty payloads cleanly', async () => {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const handled = await handleSpeechRequest(req, res, url);
    if (!handled) {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    // GET on /api/assistant/tts returns 405
    const getRes = await fetch(`http://127.0.0.1:${port}/api/assistant/tts`);
    assert.equal(getRes.status, 405);

    // POST on /api/assistant/tts with empty text returns 503/400 JSON fallback hint
    const emptyTts = await fetch(`http://127.0.0.1:${port}/api/assistant/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ', voice: 'gb-female' }),
    });
    const ttsJson = await emptyTts.json();
    assert.equal(ttsJson.success, false);
    assert.equal(ttsJson.fallback, 'browser');

    // POST on /api/assistant/transcribe with empty audio fails cleanly
    const emptyStt = await fetch(`http://127.0.0.1:${port}/api/assistant/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio: '' }),
    });
    const sttJson = await emptyStt.json();
    assert.equal(sttJson.success, false);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
