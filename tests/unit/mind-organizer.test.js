import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const KEY = 'toolbox_mind_v1';
const reset = () => { localStorage.clear(); localStorage.setItem(KEY + ':memory-migrated', '1'); };
const kinds = await import('../../js/lib/mind-kinds.js');
const store = await import('../../js/lib/mind-store.js');
const org = await import('../../js/lib/mind-organizer.js');
beforeEach(reset);

test('plain memories are filed and report a real destination', () => {
  const saved = org.fileInMind({ name: 'Meeting decisions', content: 'Keep the complete decisions and next steps.' });
  assert.ok(saved.room);
  assert.ok(!saved.message.includes('undefined'));
  const graph = store.readMind();
  assert.ok(graph.memberships.some(m => m.entityId === saved.entity.id));
  assert.equal(saved.entity.content, 'Keep the complete decisions and next steps.');
});

test('an explicit room wins over a room containing more matching entities', () => {
  const old = store.addMindRoom('Songs');
  for (let i = 0; i < 25; i++) {
    const item = store.upsertMindEntity({ name: 'Song ' + i, type: 'Song' });
    store.addMindMembership(old.id, item.id);
  }
  const requested = store.addMindRoom('Trip soundtrack');
  const saved = org.fileInMind({ name: 'Bolero', kind: 'Song', room: requested.name });
  assert.equal(saved.room, requested.name);
  assert.ok(store.readMind().memberships.some(m => m.roomId === requested.id && m.entityId === saved.entity.id));
});

test('catalogue is large and keeps related kinds distinct', () => {
  assert.ok(kinds.KINDS.length > 500, `only ${kinds.KINDS.length} kinds`);
  assert.equal(kinds.resolveKind('singer').name, 'Music artist');
  assert.equal(kinds.resolveKind('painter').name, 'Visual artist');
  assert.notEqual(kinds.resolveKind('Artist').name, kinds.resolveKind('Music artist').name);
  assert.equal(kinds.resolveKind('songs').name, 'Song');
  assert.equal(kinds.resolveKind('favourite song').name, 'Song');
});

test('suggestions: empty query spreads across domains; typing narrows; synonyms and typos match', () => {
  const spread = kinds.suggestKinds('');
  assert.ok(new Set(spread.map(k => k.domain)).size >= 10);
  assert.equal(kinds.suggestKinds('musician')[0].name, 'Music artist');
  assert.ok(kinds.suggestKinds('allergi').some(k => k.name === 'Allergy'));
  assert.ok(kinds.suggestKinds('restarant').some(k => k.name === 'Restaurant'));
});

test('free-text kinds are kept; unknown kind is registered with its properties', () => {
  const e = store.upsertMindEntity({ name: 'Rex', type: 'Pet' });
  assert.equal(e.type, 'Pet');
  const custom = store.upsertMindEntity({ name: 'Zorb', type: 'sneaker line' });
  assert.equal(custom.type, 'Sneaker line');
  store.defineMindKind('Sneaker line', ['maker', 'year']);
  assert.deepEqual(store.mindKinds()[0].properties, ['maker', 'year']);
  assert.equal(store.readMind().entities.length, 2);
});

test('favourite song with no structure creates Music room + Favorites and files it', () => {
  const r = org.fileInMind({ name: 'Danse Macabre', kind: 'Song', favorite: true, properties: { singer: 'Saint-Saëns' } });
  assert.equal(r.room, 'Music');
  assert.equal(r.createdRoom, 'Music');
  const g = store.readMind();
  assert.ok(g.rooms.some(x => x.name === 'Music' && x.mode === 'manual'));
  const fav = g.rooms.find(x => x.name === 'Favorites');
  assert.equal(fav.mode, 'smart');
  assert.ok(store.roomEntities(g, fav).some(e => e.name === 'Danse Macabre'));
  assert.equal(r.entity.properties.artist, 'Saint-Saëns');
});

test('an existing structure is followed, not duplicated', () => {
  const songs = store.addMindRoom('Songs');
  const a = store.upsertMindEntity({ name: 'Bolero', type: 'Song' });
  store.addMindMembership(songs.id, a.id);
  const r = org.fileInMind({ name: 'Danse Macabre', kind: 'Song', favorite: true });
  assert.equal(r.room, 'Songs');
  assert.equal(r.createdRoom, null);
  assert.equal(store.readMind().rooms.filter(x => x.mode === 'manual').length, 1);
  // an album joins the room that already holds music
  const album = org.fileInMind({ name: 'Four Seasons', kind: 'Album' });
  assert.equal(album.room, 'Songs');
});

test('an existing Favorites room is respected and a named room is used', () => {
  store.addMindRoom('Favorites');
  const r = org.fileInMind({ name: 'Jollof rice', kind: 'Dish', favorite: true });
  assert.equal(store.readMind().rooms.filter(x => /favorite/i.test(x.name)).length, 1);
  assert.equal(r.room, 'Food & drink');
  const t = org.fileInMind({ name: 'Lagos', kind: 'City', room: 'Travel' });
  assert.equal(t.room, 'Travel');
});

test('custom kind is registered and gets its own room', () => {
  const r = org.fileInMind({ name: 'Air Max', kind: 'Sneaker line', properties: { maker: 'Nike' } });
  assert.equal(r.customKind, true);
  assert.equal(r.entity.type, 'Sneaker line');
  assert.ok(store.mindKinds().some(k => k.name === 'Sneaker line' && k.properties.includes('maker')));
});

test('readFact reads preferences, leaves vague sentences alone; secrets refused', () => {
  assert.deepEqual(org.readFact('My favourite song is Danse Macabre').name, 'Danse Macabre');
  assert.equal(org.readFact('My favorite music artist is Burna Boy').kind, 'Music artist');
  assert.equal(org.readFact('I need to buy milk'), null);
  assert.throws(() => org.fileInMind({ name: 'bank', content: 'my pin is 1234 and card number 1234567890123456' }));
});

test('inspect reports rooms, kinds and examples', () => {
  org.fileInMind({ name: 'Danse Macabre', kind: 'Song' });
  const i = org.inspectMind();
  assert.equal(i.rooms[0].name, 'Music');
  assert.equal(i.kinds.Song, 1);
  assert.deepEqual(i.rooms[0].examples, ['Danse Macabre']);
});
