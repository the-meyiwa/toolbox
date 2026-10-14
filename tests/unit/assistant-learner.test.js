/* The Assistant learns lasting facts about the person without being asked. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const KEY = 'toolbox_mind_v1';
const reset = () => { localStorage.clear(); localStorage.setItem(KEY + ':memory-migrated', '1'); };
const store = await import('../../js/lib/mind-store.js');
const L = await import('../../js/lib/assistant/learner.js');
beforeEach(reset);

const memories = () => store.readMind().entities.filter(store.isAssistantMemoryEntity).map(e => e.content);

test('only messages about the person are worth a look', () => {
  assert.ok(L.worthLearning('I live in Ikeja and work at a bank'));
  assert.ok(L.worthLearning('please keep your answers shorter'));
  assert.ok(!L.worthLearning('what is the capital of France?'));
  assert.ok(!L.worthLearning('convert 5 km to miles'));
  assert.ok(!L.worthLearning('my password is hunter2 and I live in Lagos'));
  assert.ok(!L.worthLearning('ok'));
  assert.ok(!L.worthLearning('Give me directions from Ojota, Lagos to Ketu, Lagos.'));
  assert.ok(!L.worthLearning('I need directions to Ketu bus stop'));
  assert.ok(L.worthLearning('I live in Ojota. Give me directions to Ketu.'));
});

test('one-off directions cannot create a location or follow-up preference', async () => {
  let calls = 0;
  const kept = await L.learnFromTurn({ userText: 'Give me directions from Ojota, Lagos to Ketu, Lagos.', replyText: 'Would you like transit instead?', turn: async () => {
    calls++;
    return { text: '{"facts":[{"text":"Lives in Ojota."}],"style":["Prefers confirmation of alternative transport options."]}' };
  } });
  assert.equal(calls, 0);
  assert.deepEqual(kept, []);
  assert.deepEqual(memories(), []);
});

test('response preferences are discarded when only the assistant expressed them', async () => {
  await L.learnFromTurn({ userText: 'Mango knocked my coffee over again, that cat of mine.', replyText: 'Would you like more details?', turn: async () => ({ text: '{"facts":[{"text":"Has a cat called Mango.","kind":"Pet","name":"Mango"}],"style":["Prefers optional follow-up questions."]}' }), now: 1e12 });
  assert.ok(store.readMind().entities.some(e => e.type === 'Pet' && e.name === 'Mango'));
  assert.deepEqual(memories(), []);
});

test('clear sentences are learned on the device with no model', async () => {
  let called = 0;
  const turn = async () => { called++; return { text: '{"facts":[],"style":[]}' }; };
  const kept = await L.learnFromTurn({ userText: 'I live in Ikeja, Lagos.', turn, turnId: 'turn_abcdefgh' });
  assert.equal(called, 0);
  assert.deepEqual(kept.map(k => k.text), ['Lives in Ikeja, Lagos.']);
  assert.deepEqual(memories(), ['Lives in Ikeja, Lagos.']);
  // Saying it again does not duplicate it; moving replaces it.
  await L.learnFromTurn({ userText: 'I live in Ikeja, Lagos.', turn });
  await L.learnFromTurn({ userText: 'I just moved to Abuja.', turn });
  assert.deepEqual(memories(), ['Lives in Abuja.']);
});

test('a favourite becomes a thing filed in Mind', async () => {
  const kept = await L.learnFromTurn({ userText: 'My favourite composer is Chopin.' });
  assert.equal(kept.length, 1);
  assert.ok(kept[0].thing);
  const e = store.readMind().entities.find(x => x.name === 'Chopin');
  assert.ok(e);
  assert.equal(e.memoryType, 'learned');
  assert.equal(e.properties.favorite, true);
});

test('subtler messages go to the quick lane as part of the same turn', async () => {
  const seen = [];
  const turn = async (req) => { seen.push(req); return { text: 'Sure: {"facts":[{"text":"Has a cat called Mango.","kind":"Pet","name":"Mango"},{"text":"Card 4111111111111111"}],"style":["Prefers short answers without bullet points."]}' }; };
  const kept = await L.learnFromTurn({ userText: 'Mango knocked my coffee over again, that cat of mine. Also, can you stop with the bullet points and keep it short?', turn, turnId: 'turn_12345678', now: 1e12 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].mode, 'quick');
  assert.equal(seen[0].turnId, 'turn_12345678');
  assert.ok(kept.some(k => k.thing && /Mango/.test(k.text)));
  assert.ok(memories().includes('Prefers short answers without bullet points.'));
  assert.ok(!memories().some(m => /4111/.test(m)), 'secrets are never kept');
  // Throttled: a second call right away does not reach the model.
  await L.learnFromTurn({ userText: 'My sister Ada is a doctor and I really admire her work ethic', turn, now: 1e12 + 1000 });
  assert.equal(seen.length, 1);
});

test('turns that already saved a memory are left alone, and Undo forgets', async () => {
  assert.deepEqual(await L.learnFromTurn({ userText: 'I live in Yaba', toolNames: ['update_memory'] }), []);
  const kept = await L.learnFromTurn({ userText: 'I am allergic to penicillin' });
  assert.deepEqual(memories(), ['Allergic to penicillin.']);
  L.unlearn(kept.map(k => k.id));
  assert.deepEqual(memories(), []);
});

test('model replies are parsed tolerantly', () => {
  assert.deepEqual(L.parseLearned('nothing here'), { facts: [], style: [] });
  const r = L.parseLearned('```json\n{"facts":["Studies law."],"style":[]}\n```');
  assert.equal(r.facts[0].text, 'Studies law.');
});
