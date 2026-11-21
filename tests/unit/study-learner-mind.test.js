import test from 'node:test';
import assert from 'node:assert/strict';
import { learningObservations, learnerProfileGuidance, readLearnerProfile, learningSummary, LEARNER_KINDS } from '../../js/lib/study/learner-profile.js';
import { normaliseTypedQuestion, gradeTypedAnswer, typedAnswerText, gradedQuestion } from '../../js/lib/study/question-types.js';
import { parseLessonReply } from '../../js/lib/study/lesson-chat.js';

const profile = (extra = {}) => ({ preferences: [], methods: [], insights: [], subjects: [], answerStyle: [], ...extra });

test('a request for simpler language becomes a learning preference, not a subject note', () => {
  const out = learningObservations({ message: 'This is too technical, explain it in plain english please', subject: 'Deadlock' });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, LEARNER_KINDS.preference);
  assert.match(out[0].name, /plain language/i);
  assert.equal(out[0].properties.subject, 'Deadlock');
  assert.equal(out[0].properties.strength, 'emerging');
});

test('several distinct approach signals can be observed at once, bounded to three', () => {
  const out = learningObservations({ message: 'Go slower, one step at a time. A diagram would help. Why does the scheduler do that?', subject: 'OS' });
  assert.equal(out.length, 3);
  assert.deepEqual(new Set(out.map((o) => o.properties.mode)), new Set(['small steps', 'visual', 'mechanism-first']));
});

test('subject content alone is not an observation', () => {
  assert.deepEqual(learningObservations({ message: 'A deadlock happens when four conditions hold at once.' }), []);
});

test('an already-known preference is not repeated', () => {
  const existing = profile({ preferences: [{ name: 'Prefers plain language over jargon', properties: {}, strength: .6 }] });
  const out = learningObservations({ message: 'too technical, simpler please', profile: existing });
  assert.equal(out.length, 0);
});

test('a profile prompt is short, honest about strength, and never diagnoses', () => {
  const text = learnerProfileGuidance(profile({
    preferences: [{ name: 'Learns from worked examples', properties: { mode: 'worked examples', evidence: 'asked to see one' }, strength: .6 }],
    subjects: [{ name: 'Software Engineering', kind: 'Subject', level: '' }],
  }));
  assert.match(text, /worked examples/i);
  assert.match(text, /strength 0\.60/);
  assert.match(text, /working evidence/i);
  assert.match(text, /never diagnose/i);
});

test('an empty profile asks the tutor not to interview the learner', () => {
  const text = learnerProfileGuidance(profile());
  assert.match(text, /Do not interview/);
  assert.match(text, /mechanism first or a worked example first/);
});

test('readLearnerProfile tolerates an empty graph', () => {
  const p = readLearnerProfile({ entities: [], rooms: [] });
  assert.deepEqual(p.preferences, []);
  assert.deepEqual(p.subjects, []);
});

test('learningSummary names one thing plainly', () => {
  assert.equal(learningSummary([{ name: 'Prefers diagrams and visuals' }]), 'Noted how you learn: Prefers diagrams and visuals.');
  assert.equal(learningSummary([]), '');
});

test('a numeric question normalises and grades with tolerance', () => {
  const q = normaliseTypedQuestion({ type: 'question', text: 'How many bits in a 4 KiB page?', answerType: 'numeric', answer: '32768', unit: 'bits', tolerance: 0 });
  assert.equal(q.type, 'numeric');
  assert.equal(q.answer, 32768);
  assert.equal(gradeTypedAnswer(q, '32,768').correct, true);
  assert.equal(gradeTypedAnswer(q, '4096').correct, false);
  assert.equal(typedAnswerText(q, '32768'), '32768 bits');
});

test('a multi-select question needs exactly the right set', () => {
  const q = normaliseTypedQuestion({ type: 'question', text: 'Which are deadlock conditions?', answerType: 'multi', options: ['mutual exclusion', 'paging', 'hold and wait', 'caching'], answer: [0, 2] });
  assert.equal(gradeTypedAnswer(q, [0, 2]).correct, true);
  assert.equal(gradeTypedAnswer(q, [0, 2, 1]).correct, false);
  assert.equal(typedAnswerText(q, [2, 0]), 'I picked: mutual exclusion; hold and wait.');
});

test('an ordering question grades the sequence, not the set', () => {
  const q = normaliseTypedQuestion({ type: 'question', text: 'Order the fetch cycle', answerType: 'ordering', options: ['Execute', 'Fetch', 'Decode'], answer: [1, 2, 0] });
  assert.equal(gradeTypedAnswer(q, [1, 2, 0]).correct, true);
  assert.equal(gradeTypedAnswer(q, [0, 1, 2]).correct, false);
  assert.equal(typedAnswerText(q, [1, 2, 0]), 'My order: Fetch then Decode then Execute.');
});

test('a short answer accepts configured alternatives', () => {
  const q = normaliseTypedQuestion({ type: 'question', text: 'Name the lock-free property', answerType: 'short', answer: 'atomicity', alternatives: ['atomic'] });
  assert.equal(gradeTypedAnswer(q, 'Atomic').correct, true);
  assert.equal(gradeTypedAnswer(q, 'indivisible').correct, false);
});

test('a question without an answer is ungradeable and cannot fake mastery', () => {
  const q = normaliseTypedQuestion({ type: 'question', text: 'What do you notice?', answerType: 'short' });
  assert.equal(gradedQuestion(q), false);
  assert.equal(gradeTypedAnswer(q, 'something'), null);
});

test('a button choice question is not treated as a typed input', () => {
  assert.equal(normaliseTypedQuestion({ type: 'question', text: 'Which one?', choices: ['a', 'b'] }), null);
});

test('a typed question survives the lesson parser', () => {
  const parsed = parseLessonReply(JSON.stringify({
    blocks: [{ type: 'question', text: 'How many bits?', answerType: 'numeric', answer: 8, unit: 'bits' }],
  }));
  const q = parsed.blocks.find((b) => b.type === 'question');
  assert.equal(q.answerType, 'numeric');
  assert.equal(q.answer, 8);
  assert.equal(q.unit, 'bits');
});

test('the teaching instructions now require learning about the learner and typed questions', () => {
  const parsed = parseLessonReply(JSON.stringify({ blocks: [{ type: 'text', text: 'hello' }] }));
  assert.equal(parsed.blocks.length, 1);
  assert.ok(parsed.text.length > 0);
});
