import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const {itemProgress,progressLine,completion,matchesNotebookView,nextReminderTime,notebookExportBody}=await import('../../js/lib/notebook.js');
const {writeNotes,readNotes,searchNotes}=await import('../../js/lib/notes-store.js');
const {loadReminders,fireDue,cancelReminder,STORAGE_KEY_REMINDERS}=await import('../../js/lib/reminders.js');
test('Notebook derives completion from real tasks, skipping fenced code, or a manual override',()=>{
  const note={body:'- [x] One\n- [ ] Two\n```\n- [x] Example\n```',reminders:[{completed:true}]};
  assert.deepEqual(completion(note),{done:2,total:3});assert.equal(itemProgress(note).percent,67);
  note.body+='\n'+progressLine({mode:'manual',value:42,display:'ring'});
  assert.equal(itemProgress(note).percent,42);assert.equal(itemProgress(note).display,'ring');
});
test('Notebook copies and exports reminder details and journal metadata with the writing',()=>{
  const body=notebookExportBody({body:'Reflection\n'+progressLine({mode:'manual',value:42}),journal:{date:'2026-10-14',mood:'Good'},reminders:[{text:'Practice',completed:true,due:'2026-10-15T09:00',flagged:true,priority:'high',repeat:'weekly'}]},{readableProgress:true});
  for(const text of ['Entry date: 2026-10-14','Mood: Good','[x] Practice','Due: 2026-10-15 09:00','Flagged','high priority','Repeats weekly','Reflection','Progress: 42%'])assert.ok(body.includes(text),text);
});
test('Unreadable Notebook data is preserved instead of being mistaken for an empty notebook',()=>{
  const broken='[{"title":"Preserve this';localStorage.setItem('toolbox_notes_v1',broken);assert.throws(()=>readNotes(),/Nothing was changed/);assert.equal(localStorage.getItem('toolbox_notes_v1'),broken);localStorage.removeItem('toolbox_notes_v1');
});
test('Reminder smart lists include overdue tasks and journal searches include mood and date',()=>{
  const note={id:'smart',kind:'journal',journal:{date:'2026-10-14',mood:'Good'},reminders:[{id:'task',text:'Call piano teacher',due:'2026-10-13T09:00',flagged:true,completed:false}]};
  assert.equal(matchesNotebookView(note,'today','2026-10-14'),true);assert.equal(matchesNotebookView(note,'flagged'),true);assert.equal(matchesNotebookView(note,'completed'),false);
  writeNotes([note]);assert.equal(searchNotes('piano good')[0].id,'smart');
});
test('Notebook reminder edits, completion and trash reconcile from the authoritative note',async()=>{
  localStorage.removeItem(STORAGE_KEY_REMINDERS);
  const due='2026-10-14T09:00',at=new Date(due).getTime();
  writeNotes([{id:'notebook-rem',title:'Today',body:'',reminders:[{id:'task',text:'Practice',due,repeat:'none'}]}]);
  assert.equal(loadReminders()[0].notebookId,'notebook-rem');
  const sent=[];await fireDue({now:at+1,notify:r=>sent.push(r.text)});await fireDue({now:at+2,notify:r=>sent.push(r.text)});assert.deepEqual(sent,['Practice']);
  const notes=readNotes();notes[0].reminders[0].due='2026-10-14T10:00';writeNotes(notes);assert.equal(loadReminders()[0].firedAt,null);
  cancelReminder(loadReminders()[0].id);assert.equal(readNotes()[0].reminders[0].completed,true);assert.deepEqual(loadReminders(),[]);
  notes[0].reminders[0].completed=false;notes[0].trashed=true;writeNotes(notes);assert.deepEqual(loadReminders(),[]);
});
test('Recurring reminders keep local time and monthly dates without overflow',async()=>{
  const at=new Date('2026-01-31T09:00').getTime();
  assert.equal(new Date(nextReminderTime(at,'monthly',at)).getDate(),28);
  assert.equal(new Date(nextReminderTime(at,'monthly',new Date('2026-02-28T09:00').getTime())).getDate(),31);
  localStorage.removeItem(STORAGE_KEY_REMINDERS);writeNotes([{id:'repeat',body:'',reminders:[{id:'daily',text:'Practice',due:'2026-10-14T09:00',repeat:'daily'}]}]);
  const now=new Date('2026-10-14T09:01').getTime();await fireDue({now,notify:()=>{}});
  assert.equal(new Date(loadReminders()[0].at).getDate(),15);assert.equal(new Date(loadReminders()[0].at).getHours(),9);
});
