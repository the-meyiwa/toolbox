import test from 'node:test';
import assert from 'node:assert/strict';
import { datesInText, mindCalendarEvents, isToolboxBirthday } from '../../js/lib/calendar-dates.js';
import { loadEvents, loadStoredEvents, saveEvents, getEventsForDate, deleteEvent, updateEvent, exportToICS, importFromICS } from '../../js/lib/calendar-store.js';
import { upsertMindEntity, forgetMindEntity } from '../../js/lib/mind-store.js';
import { calendarTextItems, textSelectionItems } from '../../js/lib/text-actions.js';
import { modelSelection, mountModelPicker } from '../../js/lib/assistant/model-picker.js';
import { usesAutomaticAssistant } from '../../js/lib/account-policy.js';
const data = new Map();
globalThis.localStorage = { getItem:k=>data.get(k)||null, setItem:(k,v)=>data.set(k,String(v)), removeItem:k=>data.delete(k), clear:()=>data.clear() };
test.beforeEach(() => data.clear());
const now = new Date(2026, 9, 11);
test('recognizes named and ISO dates, ordinals, relative dates, and rejects invalid dates', () => {
  assert.deepEqual(datesInText('Born 26th of October 2007; October 26, 2007; 2026-10-12; tomorrow', now).map(d=>d.date), ['2007-10-26','2026-10-12','2026-10-12'].filter((v,i,a)=>a.indexOf(v)===i));
  assert.deepEqual(datesInText('Soon. 31 February 2026. 2026-02-30. 12/13/14. 2007.', now), []);
  assert.deepEqual(datesInText('26/10/2007, 10/26/2007, 2026-10-12T09:00, Oct. 27, 2026',now).map(d=>d.date),['2007-10-26','2026-10-12','2026-10-27']);
  assert.deepEqual(datesInText('Ambiguous: 5/6/2026',now),[]);
});
test('dated Mind entries appear once, follow edits and disappear when forgotten', () => {
  const entry = upsertMindEntity({ name:"Ada's birthday", content:'26 October 2007', type:'Person' });
  assert.equal(getEventsForDate('2027-10-26').filter(e=>e.mindEntityId===entry.id).length,1);
  assert.equal(loadStoredEvents().length,0);
  upsertMindEntity({ id:entry.id, name:entry.name, content:'27 October 2007' });
  assert.equal(getEventsForDate('2027-10-26').filter(e=>e.mindEntityId).length,0);
  assert.equal(getEventsForDate('2027-10-27').filter(e=>e.mindEntityId).length,1);
  saveEvents(loadEvents());
  assert.equal(loadStoredEvents().length,0);
  forgetMindEntity(entry.id);
  assert.equal(loadEvents().filter(e=>e.source==='mind').length,0);
});
test('explicit dates take precedence, timestamps alone never become events, and relatives stay anchored', () => {
  const graph = { entities:[{ id:'a',status:'active',name:'Meeting',content:'Tomorrow',updatedAt:new Date(2026,9,11).getTime(),properties:{} },{ id:'b',status:'active',name:'Plan',content:'26 October 2007',properties:{date:'2026-11-02'} },{ id:'c',status:'active',name:'Undated memory',properties:{},createdAt:Date.now() }] };
  assert.deepEqual(mindCalendarEvents(graph,new Date(2027,0,1)).map(e=>e.date),['2026-10-12','2026-11-02']);
});
test('shared birthday recurs for everyone, survives deletion, and export reimport does not copy it', () => {
  const event = getEventsForDate('2028-10-26').find(e=>e.source==='toolbox');
  assert.equal(event.date,'2007-10-26');
  assert.equal(deleteEvent(event.id),false);
  assert.equal(updateEvent(event.id,{date:'2028-10-27'}),null);
  assert.equal(importFromICS(exportToICS()).length,0);
  assert.equal(loadStoredEvents().length,0);
  assert.equal(isToolboxBirthday(new Date(2026,9,26)),true);
  assert.equal(isToolboxBirthday(now),false);
});
test('private Mind dates stay scoped to their account when switching accounts', () => {
  const signIn = id => data.set('toolbox_supabase_session',JSON.stringify({id,token:'fixture',email:`${id}@example.invalid`}));
  signIn('first');
  upsertMindEntity({name:'Private appointment',type:'Event',properties:{date:'2026-10-28'}});
  assert.equal(loadEvents().filter(e=>e.source==='mind').length,1);
  signIn('second');
  assert.equal(loadEvents().filter(e=>e.source==='mind').length,0);
  assert.equal(loadEvents().filter(e=>e.source==='toolbox').length,1);
  signIn('first');
  assert.equal(loadEvents().filter(e=>e.source==='mind').length,1);
});
test('Mind kind date fields include task due, reminder when, birthday kinds and birth-date aliases', () => {
  const graph = {entities:[
    {id:'task',type:'Task',name:'Submit report',status:'active',properties:{due:'2026-10-30'}},
    {id:'reminder',type:'Reminder',name:'Call',status:'active',properties:{when:'2026-10-31T09:00'}},
    {id:'birthday',type:'Birthday',name:'Ada',status:'active',properties:{date:'2000-10-28'}},
    {id:'person',type:'Person',name:'Ben',status:'active',properties:{'Birth date':'2001-10-29'}},
  ]};
  assert.deepEqual(mindCalendarEvents(graph,now).map(e=>[e.date,e.recurrence]),[['2026-10-30','none'],['2026-10-31','none'],['2000-10-28','yearly'],['2001-10-29','yearly']]);
});
test('calendar suggestion is present only in context menu, never the selection bar', () => {
  const snapshot = {text:'Meet on 26 October 2026',target:null,writable:false};
  assert.ok(!textSelectionItems(snapshot).some(i=>i.label.includes('Calendar')));
  assert.ok(textSelectionItems(snapshot,{contextMenu:true}).some(i=>i.label.includes('Add to Calendar')));
  assert.deepEqual(calendarTextItems('birthday coming soon'),[]);
});
test('all accounts ignore saved model preferences and never mount a picker', () => {
  for (const email of ['meyigbenee@gmail.com','meyigbenee@icloud.com','friend@example.com']) assert.equal(usesAutomaticAssistant({email}),true);
  data.set('toolbox_assistant_model_main_guest', JSON.stringify({provider:'openai',model:'old'}));
  assert.equal(modelSelection(),null);
  const host = {innerHTML:'old selector',hidden:false};
  mountModelPicker(host)();
  assert.equal(host.hidden,true); assert.equal(host.innerHTML,'');
});
