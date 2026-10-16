import test from 'node:test';
import assert from 'node:assert/strict';
import { priorStudyContext, sessionScore } from '../../js/lib/study/learning.js';
import { createStudyStore } from '../../js/lib/study/store.js';

test('declining earlier context keeps it out of learning requests', () => {
  const sessions = [{ id: 'old', title: 'Earlier private objective', quizzes: [] }];
  for (const choice of [false, undefined, null, 'true']) assert.equal(priorStudyContext(choice, sessions, 'current'), '');
  assert.deepEqual(JSON.parse(priorStudyContext(true, sessions, 'current')), [{ objective: 'Earlier private objective', answered: 0, right: 0 }]);
  assert.equal(priorStudyContext(true, sessions, 'old'), '[]');
});

test('progress adds quiz and archived chat assessments without counting conversation as mastery', () => {
  const session = {
    quizzes: [{ questions: [{id:'a'}, {id:'b'}, {id:'c'}], answers: { a:{correct:true}, b:{correct:false} } }],
    live: { archived: [{role:'grade',correct:true}], turns: [{role:'ask'}, {role:'answer'}, {role:'grade',correct:null}, {role:'grade',correct:false}] },
  };
  assert.deepEqual(sessionScore(session), { answered: 4, right: 2 });
});

test('new sessions start in conversational personalized learning', () => {
  const session = createStudyStore('test').blank();
  assert.equal(session.mode, 'live');
  assert.equal(session.kind, 'learning');
});
