import test from 'node:test';
import assert from 'node:assert/strict';
const data = new Map();
globalThis.localStorage = { getItem: key => data.get(key) || null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
const { actions } = await import('../../js/lib/actions/workspace.js');
const { executeWorkspaceTool } = await import('../../js/lib/actions/assistant.js');
const { readNotes, mutateNotes } = await import('../../js/lib/notes-store.js');
const { loadEvents } = await import('../../js/lib/calendar-store.js');
test('legacy Notes calls use the same verified actions as direct callers', async () => {
  data.clear();
  const created = await executeWorkspaceTool('create_note', { title: 'Plan', content: 'Original' }, { requestId: 'legacy-note' });
  assert.equal(created.success, true); assert.equal(created.verification.passed, true);
  const read = await actions.execute('notes.read', { id: created.noteId });
  mutateNotes(notes => { notes[0].body = 'Edited elsewhere'; notes[0].updatedAt++; });
  const stale = await actions.execute('notes.update', { id: created.noteId, body: 'Overwrite' }, { expectedVersion: read.resource.version });
  assert.equal(stale.error, 'conflict'); assert.equal(readNotes()[0].body, 'Edited elsewhere');
  const edited = await executeWorkspaceTool('update_note', { note: created.noteId, append: 'Next step' });
  assert.equal(edited.verification.passed, true); assert.match(readNotes()[0].body, /Edited elsewhere\n\nNext step/);
});
test('Notebook action records retain reminder and journal fields across verified edits', async()=>{
  data.clear();
  const created=await actions.execute('notes.create',{title:'Practice journal',body:'Today’s reflection',kind:'journal',journal:{date:'2026-10-14',mood:'Good'},reminders:[{text:'Practice piano',due:'2026-10-15T09:00',repeat:'daily',flagged:true}]},{requestId:'notebook-fields'});
  assert.equal(created.success,true,created.message);assert.ok(created.note.reminders[0].id);assert.equal(created.note.journal.autoTitle,false);
  const edited=await actions.execute('notes.update',{id:created.noteId,journal:{mood:'Great'}},{expectedVersion:created.resource.version});
  assert.equal(edited.verification.passed,true);assert.equal(edited.note.journal.date,'2026-10-14');assert.equal(edited.note.journal.autoTitle,false);assert.equal(edited.note.reminders[0].text,'Practice piano');
});
test('dated Mind actions verify a single live Calendar link across corrections and forgetting', async () => {
  data.clear();
  const remembered = await actions.execute('mind.remember', { name: 'Ada', type: 'Person', content: "Ada's birthday", properties: { birthday: '2000-10-28' } }, { requestId: 'birthday' });
  assert.equal(remembered.success, true, remembered.message); const id = remembered.entity.id;
  assert.equal(remembered.verification.linkedCalendarEvents.length, 1);
  const corrected = await actions.execute('mind.remember', { id, name: 'Ada', type: 'Person', properties: { birthday: '2000-10-29' } }, { expectedVersion: remembered.resource.version });
  assert.equal(corrected.success, true, corrected.message);
  assert.equal(loadEvents().filter(event => event.mindEntityId === id).length, 1);
  assert.equal(loadEvents().find(event => event.mindEntityId === id).date, '2000-10-29');
  const linkedId = loadEvents().find(event => event.mindEntityId === id).id;
  assert.equal((await actions.execute('calendar.update', { id: linkedId, date: '2000-11-01' }, { expectedVersion: 'any' })).success, false);
  assert.equal((await actions.execute('mind.forget', { id }, { reviewed: true })).verification.passed, true);
  assert.equal(loadEvents().some(event => event.mindEntityId === id), false);
});
test('vague and invalid explicit dates do not create Calendar entries', async () => {
  data.clear();
  assert.equal((await actions.execute('mind.remember', { name: 'Birthday', properties: { date: 'soon' } })).success, false);
  assert.equal((await actions.execute('mind.remember', { name: 'Birthday', properties: { date: '2026-02-30' } })).success, false);
  const result = await actions.execute('mind.remember', { name: 'Friend birthday', content: 'Coming up soon' });
  assert.equal(result.success, true); assert.equal(result.verification.linkedCalendarEvents.length, 0);
});
test('Calendar cancellation is reviewed and ordinary events support verified undo', async () => {
  data.clear();
  const created = await actions.execute('calendar.create', { title: 'Meet', date: '2026-11-10', isAllDay: true }, { requestId: 'meeting' });
  assert.equal(created.verification.passed, true);
  assert.equal((await actions.execute('calendar.cancel', { id: created.eventId })).actionStatus, 'pending_approval');
  const undone = await actions.undo(created.actionId); assert.equal(undone.success, true); assert.equal(loadEvents().some(event => event.id === created.eventId), false);
});
test('Undo cannot overwrite a note edited after the original action', async () => {
  data.clear();
  const created = await actions.execute('notes.create', { title:'Draft', body:'Original' });
  const updated = await actions.execute('notes.update', { id:created.noteId, body:'First edit' }, { expectedVersion:created.resource.version });
  mutateNotes(notes => { notes[0].body='Later edit'; notes[0].updatedAt++; });
  assert.equal((await actions.undo(updated.actionId)).error, 'conflict');
  assert.equal(readNotes()[0].body, 'Later edit');
});
