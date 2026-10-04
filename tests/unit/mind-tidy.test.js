import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const KEY = 'toolbox_mind_v1';
const reset = () => { localStorage.clear(); localStorage.setItem(KEY + ':memory-migrated', '1'); };
const store = await import('../../js/lib/mind-store.js');
const tidy = await import('../../js/lib/mind-tidy.js');
beforeEach(reset);

function music() {
  const room = store.addMindRoom('Music');
  const add = (name, type) => { const e = store.upsertMindEntity({ name, type }); store.addMindMembership(room.id, e.id); return e; };
  return { room, add };
}

test('broad kinds in a music room are offered a narrower kind', () => {
  const { room, add } = music();
  add('Danse Macabre', 'Song'); add('Bolero', 'Song'); const a = add('Burna Boy', 'Artist'); const b = add('Asake', 'Artist');
  const list = tidy.localSuggestions(store.readMind(), { kind: 'room', id: room.id });
  const retype = list.find(s => s.action.type === 'retype');
  assert.ok(retype, JSON.stringify(list));
  assert.equal(retype.action.to, 'Music artist');
  assert.deepEqual(new Set(retype.action.items), new Set([a.id, b.id]));
  assert.match(tidy.applySuggestion(retype, { kind: 'room', id: room.id }), /music artists/);
  assert.equal(store.readMind().entities.find(e => e.id === a.id).type, 'Music artist');
});

test('a cluster from another part of life is offered its own room, and moving takes it out', () => {
  const { room, add } = music();
  ['Song A', 'Song B', 'Song C', 'Song D'].forEach(n => add(n, 'Song'));
  const m1 = add('Inception', 'Movie'), m2 = add('Arrival', 'Movie');
  const scope = { kind: 'room', id: room.id };
  const move = tidy.localSuggestions(store.readMind(), scope).find(s => s.action.type === 'move');
  assert.ok(move);
  assert.equal(move.action.room, 'Movies');
  tidy.applySuggestion(move, scope);
  const g = store.readMind();
  const movies = g.rooms.find(r => r.name === 'Movies');
  assert.ok(movies);
  assert.deepEqual(store.roomEntities(g, movies).map(e => e.id).sort(), [m1.id, m2.id].sort());
  assert.ok(!store.roomEntities(g, g.rooms.find(r => r.id === room.id)).some(e => e.id === m1.id));
});

test('duplicates merge into one; generic room names get a real one', () => {
  const room = store.addMindRoom('Stuff');
  const a = store.upsertMindEntity({ name: 'Danse Macabre', type: 'Song', content: 'by Saint-Saëns' });
  const b = store.upsertMindEntity({ name: 'danse macabre', type: 'Song', deduplicate: false, content: '' });
  const c = store.upsertMindEntity({ name: 'Bolero', type: 'Song' });
  for (const e of [a, b, c]) store.addMindMembership(room.id, e.id);
  const scope = { kind: 'room', id: room.id };
  const list = tidy.localSuggestions(store.readMind(), scope);
  const merge = list.find(s => s.action.type === 'merge');
  const rename = list.find(s => s.action.type === 'rename_room');
  assert.ok(merge && rename);
  assert.equal(rename.action.name, 'Music');
  tidy.applySuggestion(merge, scope);
  const g = store.readMind();
  assert.equal(g.entities.filter(e => e.status === 'active' && /danse/i.test(e.name)).length, 1);
  assert.equal(g.entities.find(e => e.status === 'active' && /danse/i.test(e.name)).content, 'by Saint-Saëns');
});

test('model replies are parsed, mapped from numbers to ids and checked', async () => {
  const { room, add } = music();
  const x = add('Kendrick Lamar', 'Person'); const y = add('Humble', 'Song');
  const turn = async ({ mode }) => {
    assert.equal(mode, 'quick');
    return { text: 'Here you go ```json\n{"suggestions":[{"title":"Make Kendrick a music artist","detail":"rapper","action":{"type":"retype","items":[1],"to":"music artist"}},{"title":"bogus","action":{"type":"delete_everything","items":[1,2]}},{"title":"Move ghost","action":{"type":"move","items":[9],"room":"X"}}]}\n```' };
  };
  const list = await tidy.modelSuggestions(store.readMind(), { kind: 'room', id: room.id }, { turn });
  assert.equal(list.length, 1);
  assert.equal(list[0].action.to, 'Music artist');
  assert.deepEqual(list[0].action.items, [x.id]);
  tidy.storeModel(store.readMind(), { kind: 'room', id: room.id }, list);
  assert.equal(tidy.cachedModel(store.readMind(), { kind: 'room', id: room.id }).length, 1);
  store.upsertMindEntity({ id: y.id, name: 'HUMBLE.' });
  assert.equal(tidy.cachedModel(store.readMind(), { kind: 'room', id: room.id }), null, 'cache invalidates when the room changes');
});

test('a thing with no room is offered one; smart rooms are never moved out of', () => {
  const e = store.upsertMindEntity({ name: 'Jollof', type: 'Dish' });
  const s = tidy.localSuggestions(store.readMind(), { kind: 'thing', id: e.id });
  assert.equal(s[0].action.type, 'move');
  assert.equal(s[0].action.room, 'Food & drink');
  tidy.applySuggestion(s[0], { kind: 'thing', id: e.id });
  assert.ok(store.readMind().rooms.some(r => r.name === 'Food & drink'));
  const smart = store.addMindRoom('Favs', { mode: 'smart', rule: { type: 'Dish' } });
  assert.equal(tidy.validAction(store.readMind(), { type: 'move', items: [e.id], room: 'Elsewhere' }, { kind: 'room', id: smart.id }), false);
});

test('applying one suggestion keeps the rest instead of asking again', () => {
  const { room, add } = music();
  const a = add('Kendrick Lamar', 'Person'); const b = add('Burna Boy', 'Person');
  const scope = { kind: 'room', id: room.id };
  const list = [
    { title: 'Make Kendrick a music artist', action: { type: 'retype', items: [a.id], to: 'Music artist' } },
    { title: 'Make Burna Boy a music artist', action: { type: 'retype', items: [b.id], to: 'Music artist' } },
  ];
  tidy.storeModel(store.readMind(), scope, list);
  const [first] = tidy.cachedModel(store.readMind(), scope);
  const before = store.readMind();
  tidy.applySuggestion(first, scope);
  tidy.carryOver(before, scope, first.id);
  const left = tidy.cachedModel(store.readMind(), scope);
  assert.ok(left, 'still cached after the room changed');
  assert.deepEqual(left.map(s => s.title), ['Make Burna Boy a music artist']);
});
