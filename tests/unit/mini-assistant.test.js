/* The mini Assistant in the file viewer suggests the full chat by itself when a request
   needs more than a short answer. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { wantsFullChat } from '../../js/lib/mini-assistant.js';

test('Quick questions stay in the mini Assistant', () => {
  assert.equal(wantsFullChat('What is this about?', 'A three-month website plan.'), false);
  assert.equal(wantsFullChat('Who signed it?', 'Ada Obi, on 3 March.'), false);
});

test('Bigger jobs, long answers, long back-and-forths and the model’s own signal suggest the chat', () => {
  assert.equal(wantsFullChat('Draft a full project plan from it', 'Sure.'), true);
  assert.equal(wantsFullChat('Research the competitors it mentions', 'Okay.'), true);
  assert.equal(wantsFullChat('Summarise it', 'x'.repeat(1500)), true);
  assert.equal(wantsFullChat('And the next point?', 'Short.', 4), true);
  assert.equal(wantsFullChat('Fix all of it', 'Here is the gist. [[CONTINUE]]'), true);
});
