import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { readMind, writeMind, upsertMindEntity, addMindRoom, removeMindRoom } from '../../js/lib/mind-store.js';

setupDOMEnvironment();
function reset() { localStorage.clear(); localStorage.setItem('toolbox_mind_v1:memory-migrated', '1'); }
test('Mind merges independent edits made from stale snapshots', () => {
  reset();
  const one = upsertMindEntity({ name: 'One', content: 'original' });
  const two = upsertMindEntity({ name: 'Two', content: 'original' });
  const first = readMind(), second = readMind();
  first.entities.find(e => e.id === one.id).content = 'first tab'; writeMind(first);
  second.entities.find(e => e.id === two.id).content = 'second tab'; writeMind(second);
  assert.equal(readMind().entities.find(e => e.id === one.id).content, 'first tab');
  assert.equal(readMind().entities.find(e => e.id === two.id).content, 'second tab');
});
test('Mind rejects conflicting edits and retains the pending version', () => {
  reset(); const entity = upsertMindEntity({ name: 'Shared', content: 'original' });
  const first = readMind(), second = readMind();
  first.entities[0].content = 'saved'; writeMind(first);
  second.entities[0].content = 'pending';
  assert.throws(() => writeMind(second), error => error.code === 'MIND_CONFLICT' && error.pendingGraph.entities[0].content === 'pending');
  assert.equal(readMind().entities.find(e => e.id === entity.id).content, 'saved');
});
test('Form updates use the opened snapshot, including deletion conflicts', () => {
  reset(); const entity = upsertMindEntity({ name: 'Shared', content: 'original' });
  const opened = readMind();
  upsertMindEntity({ id: entity.id, content: 'newer', name: 'Shared' });
  assert.throws(() => upsertMindEntity({ id: entity.id, name: 'Shared', content: 'older' }, { graph: opened }), { code: 'MIND_CONFLICT' });
  const stale = readMind(), latest = readMind(); latest.entities = []; writeMind(latest);
  stale.entities[0].content = 'resurrected';
  assert.throws(() => writeMind(stale), { code: 'MIND_CONFLICT' });
  assert.equal(readMind().entities.length, 0);
});
test('Mind rejects a snapshot opened under a different account', () => {
  reset(); localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'one', token: 'test' }));
  const opened = readMind();
  localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'two', token: 'test' }));
  assert.throws(() => writeMind(opened), { code: 'MIND_ACCOUNT_CHANGED' });
  assert.equal(readMind().entities.length, 0);
});
test('A stale edit cannot create a membership in a deleted room', () => {
  reset(); const room = addMindRoom('Room'), entity = upsertMindEntity({ name: 'Note' });
  const stale = readMind();
  stale.memberships.push({ id: 'pending-membership', roomId: room.id, entityId: entity.id, parentId: null });
  removeMindRoom(room.id);
  assert.throws(() => writeMind(stale), { code: 'MIND_CONFLICT' });
  assert.equal(readMind().memberships.length, 0);
});
test('A failed storage write leaves the graph revision and stored data unchanged', () => {
  reset(); upsertMindEntity({ name: 'Original' }); const graph = readMind(), revision = graph.revision;
  const original = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('Storage full'); };
  try { assert.throws(() => writeMind(graph), /Storage full/); assert.equal(graph.revision, revision); }
  finally { localStorage.setItem = original; }
  assert.equal(readMind().revision, revision);
});
