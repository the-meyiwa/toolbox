import test from 'node:test';
import assert from 'node:assert/strict';
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { dispatchEvent() {}, addEventListener() {}, innerWidth: 1200 };
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.Event = class { constructor(t) { this.type = t; } };
const w = await import('../../js/lib/widgets.js');
const { updateSettings } = await import('../../js/lib/settings.js');

test('starts empty and ignores unknown ids', () => {
  assert.deepEqual(w.widgetLayout(), []);
  updateSettings({ homeWidgets: ['ghost', 'notes', 'notes'] });
  assert.deepEqual(w.widgetLayout(), ['notes']);
});

test('add, move and remove keep order', () => {
  updateSettings({ homeWidgets: [] });
  w.addWidget('notes'); w.addWidget('upcoming'); w.addWidget('notes'); w.addWidget('nope');
  assert.deepEqual(w.widgetLayout(), ['notes', 'upcoming']);
  w.moveWidget('upcoming', -1);
  assert.deepEqual(w.widgetLayout(), ['upcoming', 'notes']);
  w.moveWidget('upcoming', -1);
  assert.deepEqual(w.widgetLayout(), ['upcoming', 'notes']);
  w.removeWidget('upcoming');
  assert.deepEqual(w.widgetLayout(), ['notes']);
  assert.ok(w.availableWidgets().some(x => x.id === 'upcoming'));
});

test('every widget reads to a structured result', () => {
  for (const widget of w.WIDGETS) {
    const r = widget.read();
    assert.ok(Array.isArray(r.rows) && typeof r.empty === 'string', widget.id);
  }
});

test('notes widget shows pinned, non-trashed notes first', () => {
  store.set('toolbox_notes_v1', JSON.stringify([
    { id: 1, title: 'Old', updatedAt: 1 }, { id: 2, title: 'Pinned', pinned: true, updatedAt: 0 },
    { id: 3, title: 'Gone', trashed: true, updatedAt: 9 },
  ]));
  const { rows } = w.getWidget('notes').read();
  assert.deepEqual(rows.map(r => r.label), ['Pinned', 'Old']);
});
