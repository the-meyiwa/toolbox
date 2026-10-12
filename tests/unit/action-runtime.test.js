import test from 'node:test';
import assert from 'node:assert/strict';
import { createActionRuntime } from '../../js/lib/actions/runtime.js';

function fixture() {
  const data = new Map(); let owner = 'alice', value = 0, writes = 0;
  const storage = { getItem: key => data.get(key) || null, setItem: (key, item) => data.set(key, item) };
  const runtime = createActionRuntime({ storage: () => storage, account: () => owner });
  runtime.register({ name: 'notes.set', domain: 'notes', description: 'Set a value', effects: ['writes:notes'], inputSchema: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'], additionalProperties: false },
    prepare: () => ({ version: value, value }), execute: async input => { writes++; value = input.value; return { value }; }, verify: (_input, output) => ({ passed: output.value === value, resource: { id: 'note', version: value } }),
    undo: (before, result) => { assert.equal(value, result.value); value = before.value; return { value, verification: { passed: true } }; },
  });
  return { runtime, data, storage, setOwner: name => { owner = name; }, get value() { return value; }, get writes() { return writes; } };
}
test('schema, scope and stale versions stop changes before execution', async () => {
  const f = fixture();
  for (const [input, options, error] of [[{ value: '2' }, {}, 'invalid_input'], [{ value: 2, surprise: true }, {}, 'invalid_input'], [{ value: 2 }, { scope: 'calendar' }, 'forbidden'], [{ value: 2 }, { expectedVersion: 10 }, 'conflict']]) {
    const result = await f.runtime.execute('notes.set', input, options); assert.equal(result.error, error); assert.equal(f.writes, 0);
  }
});
test('concurrent and reloaded duplicate requests return the receipt without repeating writes', async () => {
  const f = fixture(), input = { value: 3 }, options = { requestId: 'one' };
  const results = await Promise.all([f.runtime.execute('notes.set', input, options), f.runtime.execute('notes.set', input, options)]);
  assert.equal(f.writes, 1); assert.equal(results[0].verification.passed, true);
  const reloaded = createActionRuntime({ storage: () => f.storage, account: () => 'alice' });
  reloaded.register({ name: 'notes.set', domain: 'notes', effects: ['writes:notes'], inputSchema: { type: 'object' }, execute: () => { throw Error('Must not run'); }, verify: () => ({ passed: true }) });
  assert.equal((await reloaded.execute('notes.set', input, options)).replayed, true);
  assert.equal((await f.runtime.execute('notes.set', { value: 4 }, options)).error, 'conflict');
});
test('storage failure prevents a write and verification failure never claims success', async () => {
  const f = fixture(); f.storage.setItem = () => { throw Error('Full'); };
  assert.equal((await f.runtime.execute('notes.set', { value: 3 })).success, false); assert.equal(f.writes, 0);
  const runtime = createActionRuntime({ storage: () => ({ getItem: () => null, setItem() {} }) });
  runtime.register({ name: 'broken', domain: 'notes', effects: ['writes:notes'], inputSchema: { type: 'object' }, execute: () => ({ message: 'Saved' }), verify: () => ({ passed: false }) });
  const result = await runtime.execute('broken', {}); assert.equal(result.error, 'verification_failed'); assert.equal(result.success, false); assert.equal(result.mayHaveChanged, true);
});
test('task resume skips successful steps and retries a known pre-mutation failure', async () => {
  const f = fixture(); let available = false;
  f.runtime.register({ name: 'notes.ready', domain: 'notes', effects: ['writes:notes'], inputSchema: { type: 'object' }, prepare: () => { if (!available) throw Error('Unavailable'); }, execute: () => ({ message: 'Ready' }), verify: () => ({ passed: true }) });
  const plan = { id: 'plan', steps: [{ action: 'notes.set', input: { value: 5 } }, { action: 'notes.ready', input: {} }] };
  assert.equal((await f.runtime.runTask(plan)).status, 'partial'); assert.equal(f.writes, 1);
  available = true; const resumed = await f.runtime.runTask(plan); assert.equal(resumed.status, 'succeeded'); assert.equal(f.writes, 1);
  assert.equal((await f.runtime.runTask({ ...plan, steps: [] })).success, false);
  f.setOwner('bob'); assert.equal(f.runtime.getTask('plan'), null);
});
test('undo uses the correct receipt for each action and refuses changed resources', async () => {
  const f = fixture(); await f.runtime.execute('notes.set', { value: 3 }, { requestId: 'first' });
  assert.equal((await f.runtime.undo('first')).success, true); assert.equal(f.value, 0);
  await f.runtime.execute('notes.set', { value: 7 }, { requestId: 'second' });
  assert.equal((await f.runtime.undo('second')).success, true); assert.equal(f.value, 0);
  assert.equal((await f.runtime.undo('first')).success, true);
});
test('review and cancellation cannot be bypassed by an action input', async () => {
  const f = fixture(); let writes = 0;
  f.runtime.register({ name: 'mind.forget', domain: 'mind', review: true, effects: ['writes:mind'], inputSchema: { type: 'object', additionalProperties: false }, execute: () => { writes++; return {}; }, verify: () => ({ passed: true }) });
  assert.equal((await f.runtime.execute('mind.forget', {})).actionStatus, 'pending_approval'); assert.equal(writes, 0);
  assert.equal((await f.runtime.execute('mind.forget', {}, { confirm: async () => true })).success, true);
  const controller = new AbortController(); controller.abort();
  assert.equal((await f.runtime.execute('notes.set', { value: 9 }, { signal: controller.signal })).error, 'cancelled');
});
test('an interrupted receipt refuses to repeat a potentially completed write', async () => {
  const f = fixture(); await f.runtime.execute('notes.set', { value: 3 }, { requestId: 'interrupted' });
  const key = 'toolbox_actions_v1:alice', journal = JSON.parse(f.data.get(key));
  delete journal.receipts.interrupted.result; journal.receipts.interrupted.state = 'running'; f.data.set(key, JSON.stringify(journal));
  const interrupted = await f.runtime.execute('notes.set', { value: 3 }, { requestId: 'interrupted' });
  assert.equal(interrupted.error, 'interrupted'); assert.equal(interrupted.mayHaveChanged, true);
  assert.equal(f.writes, 1);
});

test('resuming a task cannot turn an interrupted step into a fresh write', async () => {
  const f = fixture(), plan = { id: 'interrupted-task', steps: [{ action: 'notes.set', input: { value: 3 } }] };
  await f.runtime.runTask(plan);
  const key = 'toolbox_actions_v1:alice', journal = JSON.parse(f.data.get(key));
  delete journal.receipts['interrupted-task:0:0'].result;
  // Crash after the action starts, before its task result/attempt is persisted.
  journal.tasks[plan.id].results = [];
  journal.tasks[plan.id].attempts = {};
  f.data.set(key, JSON.stringify(journal));
  assert.equal((await f.runtime.runTask(plan)).results[0].error, 'interrupted');
  assert.equal((await f.runtime.runTask(plan)).results[0].error, 'interrupted');
  assert.equal(f.writes, 1);
});
test('old receipts remain deduplicated after full draft data is compacted', async () => {
  const f = fixture();
  for (let index = 0; index < 27; index++) await f.runtime.execute('notes.set', { value: index }, { requestId: `receipt-${index}` });
  assert.equal((await f.runtime.execute('notes.set', { value: 0 }, { requestId: 'receipt-0' })).replayed, true);
  assert.equal(f.writes, 27);
  assert.equal((await f.runtime.undo('receipt-0')).success, false);
});
test('switching accounts while an executor is running never returns the previous account result', async () => {
  const f = fixture();
  f.runtime.register({ name: 'notes.slow', domain: 'notes', effects: ['writes:notes'], inputSchema: { type: 'object' }, execute: async () => { f.setOwner('bob'); return { privateText: 'Alice only' }; }, verify: () => ({ passed: true }) });
  const result = await f.runtime.execute('notes.slow', {});
  assert.equal(result.error, 'account_changed'); assert.equal(result.privateText, undefined);
});

test('task bookkeeping and action receipts share the cross-tab lock', async () => {
  const data = new Map(); let locked = false, writes = 0;
  const runtime = createActionRuntime({
    storage: () => ({ getItem: key => data.get(key) || null, setItem: (key, value) => { assert.equal(locked, true); data.set(key, value); } }),
    lock: async (_owner, run) => { assert.equal(locked, false); locked = true; try { return await run(); } finally { locked = false; } },
  });
  runtime.register({ name: 'notes.write', domain: 'notes', effects: ['writes:notes'], inputSchema: { type: 'object' }, execute: () => { writes++; return {}; }, verify: () => ({ passed: true }) });
  const plan = { id: 'locked-plan', steps: [{ action: 'notes.write' }] };
  assert.equal((await runtime.runTask(plan)).status, 'succeeded');
  assert.equal((await runtime.runTask(plan)).status, 'succeeded');
  assert.equal(writes, 1);
});
