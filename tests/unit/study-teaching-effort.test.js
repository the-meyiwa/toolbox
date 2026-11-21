import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { assessTopic, studyModeFor, effortGuidance, TIER_MODES } from '../../js/lib/study/teaching-effort.js';
setupDOMEnvironment();
localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'learner', email: 'learner@example.com', token: 'token' }));
const { requestLesson } = await import('../../js/lib/study/tutor-client.js');
const { readTurn } = await import('../../js/lib/model-gateway.js');

const answer = JSON.stringify({ blocks: [{ type: 'text', text: 'An egg is a shell of water and protein.' }] });
function stream(text) {
  const chunk = JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] });
  return new Response('data: ' + chunk + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('a topic far from everyday experience gets the deep tier', () => {
  assert.equal(assessTopic({ title: 'Machine Learning' }).tier, 'deep');
  assert.equal(assessTopic({ title: 'quantum entanglement' }).tier, 'deep');
});

test('a topic a child already meets gets the light tier', () => {
  assert.equal(assessTopic({ title: 'how do I boil an egg' }).tier, 'light');
  assert.equal(assessTopic({ title: 'how to tie a shoelace' }).tier, 'light');
});

test('an ordinary school topic stays standard', () => {
  assert.equal(assessTopic({ title: 'photosynthesis' }).tier, 'standard');
});

test('existing knowledge in Mind makes the same topic cheaper to teach', () => {
  const without = assessTopic({ title: 'machine learning' });
  const withPrior = assessTopic({ title: 'machine learning', prior: [{ name: 'Machine Learning' }] });
  assert.ok(withPrior.score < without.score);
  assert.ok(withPrior.signals.some(s => s.name === 'prior knowledge'));
});

test('every tier maps to its own gateway mode', () => {
  assert.equal(studyModeFor('light'), 'study-quick');
  assert.equal(studyModeFor('standard'), 'study');
  assert.equal(studyModeFor('deep'), 'study-deep');
  assert.equal(studyModeFor('nonsense'), 'study');
  assert.deepEqual(Object.values(TIER_MODES).sort(), ['study', 'study-deep', 'study-quick']);
});

test('guidance names the effort, and standard adds nothing', () => {
  assert.match(effortGuidance('deep'), /far from everyday experience/);
  assert.match(effortGuidance('light'), /brisk/);
  assert.equal(effortGuidance('standard'), '');
});

test('the tutor asks the gateway for the tier it was given', async () => {
  const seen = [];
  const openGateway = async body => { seen.push(body.mode); return stream(answer); };
  const base = { history: [{ role: 'user', content: 'x' }], instruction: 'teach' };
  await requestLesson({ ...base, messageId: 'm1', tier: 'light' }, { openGateway, readTurn });
  assert.equal(seen.at(-1), 'study-quick');
  await requestLesson({ ...base, messageId: 'm2', tier: 'deep' }, { openGateway, readTurn });
  assert.equal(seen.at(-1), 'study-deep');
  await requestLesson({ ...base, messageId: 'm3' }, { openGateway, readTurn });
  assert.equal(seen.at(-1), 'study');
});
