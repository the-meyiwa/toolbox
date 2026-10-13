import test from 'node:test';
import assert from 'node:assert/strict';
import { executeDomainTool } from '../../js/lib/assistant/domain-tools.js';
import { sampleFor, createSamplePlayer } from '../../js/lib/music/sampled-piano.js';
import { validateExample, libraryExample } from '../../js/lib/music/examples.js';
import { TOPICS } from '../../js/lib/music/library/index.js';

test('counterpoint inquiry includes independently playable simultaneous voices', async () => {
  const r = await executeDomainTool('music_library', { query: 'counterpoint' });
  assert.equal(r.example.voices.length, 2);
  assert.equal(r.example.events.filter(e => e.beat === 0).length, 2);
  const demo = await executeDomainTool('music_theory', { action: 'example', concept: 'counterpoint' });
  assert.equal(demo.mode, 'example'); assert.equal(demo.events.length, 16);
});
test('all piano keys use recordings within one semitone', () => {
  for (let m = 21; m <= 108; m++) { const sample = sampleFor(m); assert.ok(Math.abs(sample.root - m) <= 1); assert.match(sample.file, /^(C|Ds|Fs|A)\d.mp3$/); }
  assert.throws(() => sampleFor(109));
});
test('example input rejects invalid notes, timing, voice and oversized scores', async () => {
  const event = { note:'C4',beat:0,duration:1,voice:0 };
  for (const change of [{note:'H4'},{beat:-1},{duration:Infinity},{voice:4}]) assert.throws(() => validateExample({events:[{...event,...change}]}));
  assert.throws(() => validateExample({events:Array(129).fill(event)}));
  assert.throws(() => validateExample({events:[event],tempo:0}));
  const bad = await executeDomainTool('music_theory',{action:'example',events:[{...event,note:'H4'}]}); assert.equal(bad.status,'error');
});
test('library demos yield valid playable scores', () => {
  for (const topic of TOPICS) { const e=libraryExample(topic); if(e) assert.ok(validateExample(e).events.length,topic.id); }
});
test('stopping during sample download prevents scheduled sound', async () => {
  let release, started=0;
  const originalFetch=globalThis.fetch, originalAudio=globalThis.AudioContext;
  const node=()=>({gain:{value:1},threshold:{},ratio:{},attack:{},release:{},connect(){return this;},disconnect(){}});
  globalThis.AudioContext=class { state='running'; currentTime=0; createGain(){return node();} createDynamicsCompressor(){return node();} async resume(){} async decodeAudioData(){return {}} createBufferSource(){started++;throw new Error('Should not schedule after stop');} };
  globalThis.fetch=()=>new Promise(resolve=>{release=()=>resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});});
  try { const p=createSamplePlayer(); const pending=p.play([{note:'C4',beat:0,duration:1}]); await Promise.resolve(); p.stop(); release(); await pending; assert.equal(started,0); }
  finally { globalThis.fetch=originalFetch; globalThis.AudioContext=originalAudio; }
});
