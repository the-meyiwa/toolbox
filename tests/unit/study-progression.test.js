import test from 'node:test';
import assert from 'node:assert/strict';
import { conceptEstimate, methodEvidence, prerequisitePath, progressionDecision } from '../../js/lib/study/progression.js';
import { restoreTeachingState, updateTeachingState } from '../../js/lib/study/teaching-state.js';
import { prepareTeachingTurn, finishTeachingTurn } from '../../js/lib/study/adaptive-policy.js';
import { parseLessonReply } from '../../js/lib/study/lesson-chat.js';
import { hasContextAccess } from '../../js/lib/study/context.js';

const map = { subject: 'Optimization', concepts: [
  { id: 'derivatives', title: 'Derivatives', prerequisites: [] },
  { id: 'loss', title: 'Prediction error', prerequisites: [] },
  { id: 'gradient', title: 'Gradient descent', prerequisites: ['loss', 'derivatives'] },
] };
const prose = text => ({ type: 'text', text });
const question = (text, concept = 'gradient', kind = 'understanding') => ({ type: 'question', text, concept, kind });
const stamp = day => `2026-10-${String(day).padStart(2, '0')}T10:00:00.000Z`;
function conversation() {
  let serial = 0;
  const events = [];
  const state = () => restoreTeachingState(events, 'Optimization');
  return { events, state, turn(text, blocks, teaching = {}, day = 1) {
    const message = { id: `u${++serial}`, session_id: 'session', kind: 'user', at: stamp(day), body: { text } };
    const previous = state(), decision = prepareTeachingTurn({ state: previous, message, events, context: { selected: [] } });
    const lesson = finishTeachingTurn(parseLessonReply(JSON.stringify({ blocks, teaching })), decision);
    const id = `a${serial}`;
    const next = updateTeachingState(previous, lesson.teaching, message, lesson.blocks, { checkpoint: id, explanation: decision.priorExplanation, decision: decision.move });
    next.dialogue = { ...next.dialogue, anchor: decision.anchor, move: decision.move };
    events.push(message, { id, session_id: 'session', kind: 'assistant', at: stamp(day), body: { text: lesson.text, lessonBlocks: lesson.blocks, teachingState: next } });
    return { decision, lesson, state: state() };
  } };
}
const initial = chat => chat.turn('Explain gradient descent', [prose('We want to reduce the error of predictions.'), question('A parameter change increases error. Which direction might you try next, and why?')], { knowledgeMap: map, focus: 'gradient', introduced: true, method: 'worked-example' });
const reason = 'I would move the parameter the other way because the first change made the prediction error increase.';
const observed = (quote, kind = 'reasoned', concept = 'gradient') => ({ concept, kind, quote });

test('saved reasoning, transfer and delayed fresh recall produce distinct uncertain states', () => {
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('You used the change in error to choose a direction.'), question('How would changing a fee affect a different cost function?', 'gradient', 'transfer')], { focus: 'gradient', observation: observed(reason), method: 'independent-application' });
  assert.equal(conceptEstimate(chat.state().coverage.gradient).state, 'understanding-in-familiar-context');
  const transfer = 'A rising marginal cost would make me reduce the fee because I need a change that lowers the cost function.';
  chat.turn(transfer, [prose('The direction comes from the local rate of change.')], { focus: 'gradient', observation: observed(transfer), method: 'direct-explanation' });
  assert.equal(conceptEstimate(chat.state().coverage.gradient).state, 'applied-in-new-context');
  assert.equal(chat.state().assistance, 'independent');
  const before = chat.events.length;
  chat.turn('Review my recall', [question('For an unfamiliar loss with negative slope, which local update reduces it?', 'gradient', 'transfer')], { focus: 'gradient', method: 'retrieval-practice' }, 4);
  assert.equal(chat.events.length, before + 2);
  const recall = 'A small increase in the parameter would lower the loss because the negative slope means it decreases as the parameter rises.';
  chat.turn(recall, [prose('That applies the rate-of-change argument in this new situation.')], { focus: 'gradient', observation: observed(recall), method: 'direct-explanation' }, 4);
  const estimate = conceptEstimate(chat.state().coverage.gradient, Date.parse(stamp(5)));
  assert.equal(estimate.state, 'retention-demonstrated');
  assert.equal(estimate.confidence, 'corroborated-in-these-checks');
  assert.equal(estimate.reviewAt, stamp(11));
  assert.equal(estimate.reviewDue, false);
  assert.equal(conceptEstimate(chat.state().coverage.gradient, Date.parse(stamp(12))).reviewDue, true);
  assert.equal(chat.state().coverage.gradient.mastered, undefined);
});

test('agreement, claimed knowledge and model-supplied dates cannot establish delayed retention', () => {
  const chat = conversation(); initial(chat);
  for (const claim of ['I understand', 'I already understand gradient descent']) {
    chat.turn(claim, [prose('Here is a further explanation.'), question('What changes if the slope is zero?')], { focus: 'gradient', observation: { ...observed(claim), at: stamp(1), retained: true } }, 9);
  }
  assert.equal(conceptEstimate(chat.state().coverage.gradient).state, 'not-assessed');
  const current = chat.events.at(-1).body.teachingState;
  current.coverage.gradient.evidence = [{ message: 'missing', checkpoint: 'a1', prompt: 'bogus', kind: 'reasoned', at: stamp(1) }];
  assert.equal(conceptEstimate(chat.state().coverage.gradient).state, 'not-assessed');
});

test('restoration rebuilds evidence timestamps and method from the actual referenced events', () => {
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('The direction follows from the change in the error.')], { focus: 'gradient', observation: observed(reason), method: 'comparison' }, 2);
  const raw = chat.events.at(-1).body.teachingState.coverage.gradient.evidence[0];
  raw.at = stamp(30); raw.method = 'visual-demonstration';
  const restored = chat.state().coverage.gradient.evidence[0];
  assert.equal(restored.at, stamp(2));
  assert.equal(restored.method, 'worked-example');
  assert.deepEqual(methodEvidence(chat.state().coverage.gradient), [{ method: 'worked-example', reasoned: 1, difficulty: 0, recall: 0 }]);
  delete chat.events.find(event => event.id === restored.message).at;
  assert.equal(chat.state().coverage.gradient.evidence[0].at, null);
});

test('old question repetitions and supplied-answer echoes do not establish retention', () => {
  const entry = { evidence: [
    { kind: 'reasoned', prompt: 'same', fingerprint: 'first', at: stamp(1) },
    { kind: 'reasoned', prompt: 'same', fingerprint: 'second', at: stamp(8) },
  ] };
  assert.notEqual(conceptEstimate(entry).state, 'retention-demonstrated');
  entry.evidence[1] = { ...entry.evidence[1], prompt: 'different', fingerprint: 'first' };
  assert.notEqual(conceptEstimate(entry).state, 'retention-demonstrated');
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('Changing the parameter in the opposite direction can reduce the error.'), question('Try this on a new loss function.', 'gradient', 'transfer')], { focus: 'gradient', observation: observed(reason) });
  const echo = 'Changing the parameter in the opposite direction can reduce the error.';
  chat.turn(echo, [prose('Let us look at the mechanism behind that statement.')], { focus: 'gradient', observation: observed(echo) }, 8);
  assert.equal(chat.state().coverage.gradient.understanding, 'recall');
  assert.notEqual(conceptEstimate(chat.state().coverage.gradient).state, 'retention-demonstrated');
});

test('new difficulty revises a formerly successful estimate without a permanent ability judgment', () => {
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('You inferred a direction from an observed change.'), question('Would the same step always reduce every error?', 'gradient', 'transfer')], { focus: 'gradient', observation: observed(reason), method: 'comparison' });
  const error = 'It would always reduce every error because any negative step must improve every possible function.';
  chat.turn(error, [prose('The useful direction depends on the local slope, so a negative step can also increase the loss.')], { focus: 'gradient', observation: observed(error, 'misconception'), method: 'counterexample' });
  assert.equal(conceptEstimate(chat.state().coverage.gradient).state, 'partial-understanding');
  assert.equal(chat.state().assistance, 'guided');
  assert.equal(methodEvidence(chat.state().coverage.gradient).find(row => row.method === 'comparison').difficulty, 1);
  const decision = progressionDecision(chat.state(), { body: { text: 'Try a different way' } });
  assert.equal(decision.changeRequested, true);
  assert.notEqual(decision.suggestedMethod, 'comparison');
  assert.notEqual(decision.suggestedMethod, 'counterexample');
});

test('help requests inform method selection without becoming incorrect-answer evidence', () => {
  const chat = conversation(); initial(chat);
  chat.turn("I don't understand", [prose('Compare the error before and after one small change.')], { focus: 'gradient', method: 'comparison' });
  const entry = chat.state().coverage.gradient;
  assert.equal(entry.understanding, undefined);
  assert.equal(entry.misconception, undefined);
  assert.equal(entry.evidence.length, 0);
  assert.equal(methodEvidence(entry)[0].method, 'worked-example');
  assert.equal(methodEvidence(entry)[0].supportRequests, 1);
  assert.equal(methodEvidence(entry)[0].difficulty, 0);
  const result = chat.turn('Try a different approach', [prose('A diagram can distinguish the input change from the resulting loss change.')], { focus: 'gradient', method: 'visual-demonstration' });
  assert.equal(result.decision.move, 'change-approach');
  assert.notEqual(result.decision.progression.suggestedMethod, 'worked-example');
  assert.notEqual(result.decision.progression.suggestedMethod, 'comparison');
});

test('a prerequisite bridge survives reopening and reconnects to the original goal', () => {
  const chat = conversation(); initial(chat);
  chat.turn("I don't understand derivatives", [prose('A derivative describes a local rate of change.'), question('A curve is falling as x increases. What sign would its slope have?', 'derivatives', 'prediction')], { focus: 'derivatives', method: 'visual-demonstration', bridge: { target: 'gradient', prerequisite: 'derivatives' } });
  assert.deepEqual(chat.state().bridge, { target: 'gradient', prerequisite: 'derivatives', message: 'u2' });
  chat.turn('Try a practice question', [question('A curve falls as x increases. What sign would its slope have?', 'derivatives', 'prediction')], { focus: 'derivatives', method: 'guided-problem' });
  const answer = 'Its slope would be negative because each increase in x produces a smaller value on the curve.';
  chat.turn(answer, [prose('That connects the slope sign to the local change.')], { focus: 'derivatives', observation: observed(answer, 'reasoned', 'derivatives'), method: 'direct-explanation' });
  const resumed = chat.turn('Continue', [prose('For gradient descent, use that local slope to choose a direction that reduces the loss.')], { focus: 'gradient', method: 'worked-example' });
  assert.equal(resumed.decision.move, 'return-to-goal');
  assert.equal(resumed.state.focus, 'gradient');
  assert.equal(resumed.state.bridge, null);
  assert.equal(resumed.state.coverage.derivatives.understanding, 'reasoned');
});

test('declining a bridge resumes the target while preserving uncertainty and a new subject clears it', () => {
  const chat = conversation(); initial(chat);
  chat.turn("I don't understand derivatives", [prose('Think of a local rate of change.')], { focus: 'derivatives', bridge: { target: 'gradient', prerequisite: 'derivatives' } });
  const result = chat.turn('Skip that', [prose('We can discuss the direction qualitatively and revisit derivatives later.')], { focus: 'gradient' });
  assert.equal(result.decision.move, 'return-to-goal');
  assert.equal(result.state.bridge, null);
  assert.equal(conceptEstimate(result.state.coverage.derivatives).state, 'not-assessed');
  chat.turn("I don't understand derivatives", [prose('A rate of change describes a changing quantity.')], { focus: 'derivatives', bridge: { target: 'gradient', prerequisite: 'derivatives' } });
  chat.turn('Instead teach me databases', [prose('We can choose a concrete database goal.'), question('What would you like your data to describe?', 'tables', 'direction')], { knowledgeMap: { subject: 'Databases', concepts: [{ id: 'tables', title: 'Tables' }] }, focus: 'tables' });
  assert.equal(chat.state().bridge, null);
});

test('unknown foundations and invalid graph claims cannot force a bridge', () => {
  const chat = conversation(); initial(chat);
  chat.turn('Continue', [prose('Here is the next observation.')], { focus: 'derivatives', bridge: { target: 'gradient', prerequisite: 'derivatives' } });
  assert.equal(chat.state().bridge, null, 'absence of evidence is not a diagnosed gap');
  assert.deepEqual(prerequisitePath(map, 'gradient', 'derivatives'), ['gradient', 'derivatives']);
  assert.equal(prerequisitePath(map, 'derivatives', 'gradient'), null);
  assert.equal(prerequisitePath(map, 'gradient', 'gradient'), null);
  assert.equal(prerequisitePath({ concepts: [{ id: 'a', prerequisites: ['b'] }, { id: 'b', prerequisites: ['a'] }] }, 'a', 'absent'), null);
});

test('competence can advance while direct explanation and requests for depth retain priority', () => {
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('You used the observed change.'), question('Use a fresh cost function with negative slope.', 'gradient', 'transfer')], { focus: 'gradient', observation: observed(reason) });
  const transfer = 'I would increase its input because a negative slope makes the output decrease as the input grows.';
  chat.turn(transfer, [prose('That transfers the direction argument to the new function.')], { focus: 'gradient', observation: observed(transfer) });
  assert.equal(chat.turn('Continue', [prose('Now consider when a step is too large.')], { focus: 'gradient' }).decision.move, 'advance-understanding');
  assert.equal(chat.turn('Just explain it directly', [prose('The gradient gives a local rate of change.')], { focus: 'gradient' }).decision.move, 'explain-on-request');
});

test('withdrawn context invalidates dependent evidence, method outcomes and bridge state', () => {
  const chat = conversation(); initial(chat);
  chat.turn(reason, [prose('The direction is grounded in the observed change.')], { focus: 'gradient', observation: observed(reason) });
  chat.events.filter(e => e.kind === 'assistant').forEach(e => { e.body.contextRefs = [{ source: 'external import', id: 'removed' }]; });
  const filtered = chat.events.filter(e => hasContextAccess(e, []));
  const state = restoreTeachingState(filtered, 'Optimization');
  assert.deepEqual(state.coverage, {});
  assert.equal(state.instruction, null);
  assert.equal(state.bridge, null);
});
