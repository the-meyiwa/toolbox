import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForWork } from '../../js/lib/assistant/async-work.js';

test('Stop releases the caller while attachment preparation remains pending', async () => {
  const controller = new AbortController();
  let release;
  const work = new Promise(resolve => { release = resolve; });
  const waiting = waitForWork(work, controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  release('background complete');
  assert.equal(await work, 'background complete');
});

test('Preparation preserves successful values and failures and removes its abort listener', async () => {
  const signal = new AbortController().signal;
  let listeners = 0;
  const add = signal.addEventListener.bind(signal), remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (...args) => { listeners++; add(...args); };
  signal.removeEventListener = (...args) => { listeners--; remove(...args); };
  assert.equal(await waitForWork(Promise.resolve(42), signal), 42);
  assert.equal(listeners, 0);
  await assert.rejects(waitForWork(Promise.reject(new Error('bad document')), signal), /bad document/);
  assert.equal(listeners, 0);
});
