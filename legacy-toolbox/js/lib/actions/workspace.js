import { createActionRuntime, ActionError } from './runtime.js';
import { getCurrentUser } from '../supabase.js';
import { BY_ID, canUseTool } from '../../registry/index.js';
import { readNotes, mutateNotes, noteVersion } from '../notes-store.js';
import { NOTEBOOK_KINDS, newTask, notebookSearchText, localDate } from '../notebook.js';
import { readMind, withMindWrite, forgetMindEntity, upsertMindEntity } from '../mind-store.js';
import { fileInMind } from '../mind-organizer.js';
import { loadEvents, loadStoredEvents, addEvent, updateEvent, deleteEvent } from '../calendar-store.js';
import { followEvent } from '../reminders.js';

export const actions = createActionRuntime({
  account: () => getCurrentUser()?.id || 'anonymous',
  authorize: action => !BY_ID.has(action.domain) || canUseTool(BY_ID.get(action.domain)),
  lock: (owner, run) => globalThis.navigator?.locks ? navigator.locks.request(`toolbox-actions:${owner}`, run) : run(),
});
const text = (maxLength = 100000) => ({ type: 'string', maxLength });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const requiredText = maxLength => ({ ...text(maxLength), minLength: 1 });
const fail = (code, message) => { throw new ActionError(code, message); };
const version = noteVersion;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (current, before) => { if (version(current) !== before?.version) fail('conflict', 'This item changed. Read the latest version before editing it.'); };
const resource = (type, item) => ({ type, id: item.id, version: version(item) });
const noteOutput = note => ({ type: 'note', noteId: note.id, title: note.title, body: note.body, folder: note.folder, message: `Saved “${note.title || 'Untitled'}”.`, note });
const getNote = id => readNotes().find(note => note.id === id && !note.trashed);
const prepared = item => ({ item: item ? JSON.parse(JSON.stringify(item)) : null, version: version(item) });
function register(name, domain, description, inputSchema, implementation, writes = false) {
  actions.register({ name, domain, description, inputSchema, effects: [writes ? `writes:${domain}` : `reads:${domain}`], requires: [`${domain}:${writes ? 'write' : 'read'}`], ...implementation });
}
register('notes.list', 'notes', 'Find notes by their title or content. Returns identifiers and versions for edits.', object({ query: text(500) }), {
  execute: ({ query = '' }) => ({ notes: readNotes().filter(note => !note.trashed && notebookSearchText(note).toLowerCase().includes(query.toLowerCase())).slice(0, 30).map(note => ({ ...note, version: version(note) })) }),
  verify: () => ({ passed: true }),
});
register('notes.read', 'notes', 'Read a note and its current version.', object({ id: requiredText(200) }, ['id']), {
  execute: ({ id }) => { const note = getNote(id); if (!note) fail('not_found', 'That note was not found.'); return { ...noteOutput(note), message: `Read “${note.title || 'Untitled'}”.` }; },
  verify: (_input, output) => ({ passed: !!getNote(output.noteId), resource: resource('note', output.note) }),
});
const taskFields = { id: text(200), text: text(1000), completed: {type:'boolean'}, due:text(40), flagged:{type:'boolean'}, priority:{type:'string',enum:['none','low','medium','high']}, repeat:{type:'string',enum:['none','daily','weekly','monthly']} };
const noteFields = { title: text(300), body: text(), folder: text(200), pinned: { type: 'boolean' }, kind:{type:'string',enum:NOTEBOOK_KINDS}, reminders:{type:'array',maxItems:1000,items:object(taskFields,['text'])}, journal:object({date:text(10),mood:text(40)}) };
register('notes.create', 'notes', 'Create a Notebook note, checklist, reminder list, reminder or journal. Reminder due uses local ISO date-time. Progress blocks use :::progress with JSON mode auto/manual, value 0-100, display bar/ring/percentage. Never use this to edit an existing item.', object(noteFields, ['title', 'body']), {
  execute: (input, { requestId }) => mutateNotes(notes => {
    const id = `note-action-${requestId}`;
    const existing = notes.find(note => note.id === id);
    if (existing) return noteOutput(existing);
    const now = Date.now(), note = { id, title: input.title, body: input.body, folder: input.folder || 'quick', pinned: input.pinned || false, createdAt: now, updatedAt: now };
    if(input.kind) note.kind=input.kind;
    if(input.reminders) note.reminders=input.reminders.map(task=>({...newTask(),...task}));
    if(input.journal||input.kind==='journal') note.journal={date:localDate(),mood:'',autoTitle:false,...input.journal};
    notes.unshift(note); return noteOutput(note);
  }),
  verify: (_input, output) => ({ passed: same(getNote(output.noteId), output.note), resource: resource('note', output.note) }),
  undo: (_before, result) => mutateNotes(notes => { const current = notes.find(note => note.id === result.noteId); check(current, { version: result.resource.version }); current.trashed = true; current.trashedAt = Date.now(); current.updatedAt = Date.now(); return { message: 'Moved the created note to Trash.', verification: { passed: true } }; }),
}, true);
register('notes.update', 'notes', 'Edit an existing note by identifier. Read it first and supply its expectedVersion to avoid overwriting newer edits.', object({ id: requiredText(200), ...noteFields }, ['id']), {
  prepare: ({ id }, options) => { if (!options.expectedVersion) fail('invalid_input', 'Read the note first and supply its expectedVersion.'); const note = getNote(id); if (!note) fail('not_found', 'That note was not found.'); return prepared(note); },
  execute: ({ id, ...patch }, { before }) => mutateNotes(notes => { const note = notes.find(item => item.id === id && !item.trashed); check(note, before); if(patch.reminders) patch.reminders=patch.reminders.map(task=>({...newTask(),...task})); if(patch.journal)patch.journal={...note.journal,...patch.journal}; Object.assign(note, patch, { updatedAt: Math.max(Date.now(), (note.updatedAt || 0) + 1) }); return noteOutput(note); }),
  verify: (_input, output) => ({ passed: same(getNote(output.noteId), output.note), resource: resource('note', output.note) }),
  undo: (before, result) => mutateNotes(notes => { const index = notes.findIndex(note => note.id === result.noteId); check(notes[index], { version: result.resource.version }); notes[index] = { ...before.item, updatedAt: Date.now() }; return { message: 'Restored the previous note.', verification: { passed: same(getNote(result.noteId), notes[index]) } }; }),
}, true);

const mindFields = { id: text(200), name: requiredText(120), type: text(100), content: text(50000), properties: { type: 'object' }, room: text(120), sourceRef: text(500), favorite: { type: 'boolean' }, confidence: { type: 'number', minimum: 0, maximum: 1 }, importance: { type: 'number', minimum: 0, maximum: 1 }, memoryType: { type: 'string', enum: ['explicit', 'learned', 'episodic'] } };
register('mind.recall', 'mind', 'Find remembered people, dates, preferences and facts. Use identifiers and versions to correct a memory.', object({ query: text(500) }), {
  execute: ({ query = '' }) => ({ entities: readMind().entities.filter(entity => entity.status === 'active' && `${entity.name} ${entity.content}`.toLowerCase().includes(query.toLowerCase())).slice(0, 30).map(entity => ({ ...entity, version: version(entity) })) }),
  verify: () => ({ passed: true }),
});
register('mind.remember', 'mind', 'Remember or correct a fact. Use properties.date or properties.birthday with YYYY-MM-DD for known dates; never invent a date from soon. Dated memories appear in Calendar automatically. Use id when correcting an existing entry.', object(mindFields, ['name']), {
  prepare: input => prepared(input.id ? readMind().entities.find(entity => entity.id === input.id) : null),
  execute: (input, { before }) => withMindWrite(() => {
    if (/\b(password|passcode|pin|cvv|card number|account number|bvn|nin)\b|\b\d{10,19}\b/i.test(`${input.name} ${input.content || ''} ${JSON.stringify(input.properties || {})}`)) fail('sensitive_memory', 'Sensitive secrets cannot be stored in Mind.');
    for (const key of ['date', 'birthday']) if (input.properties?.[key] != null && input.properties[key] !== '') {
      const date = input.properties[key], parsed = new Date(`${date}T00:00:00Z`);
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) fail('invalid_input', 'Give a known date as YYYY-MM-DD, or leave it unresolved.');
    }
    if (input.id) check(readMind().entities.find(entity => entity.id === input.id), before);
    const filed = fileInMind({ ...input, entityId: input.id, kind: input.type, memoryType: input.memoryType || 'explicit', source: { kind: 'assistant', ref: input.sourceRef || '' } });
    return { entity: filed.entity, message: filed.message, openHash: '#mind' };
  }),
  verify: (_input, output) => {
    const entity = readMind().entities.find(item => item.id === output.entity.id);
    const linked = loadEvents().filter(event => event.mindEntityId === entity?.id);
    return { passed: same(entity, output.entity), resource: resource('mind-entry', entity), linkedCalendarEvents: linked.map(event => ({ id: event.id, date: event.date, recurrence: event.recurrence })) };
  },
}, true);
register('mind.forget', 'mind', 'Forget a memory and remove its derived Calendar dates.', object({ id: requiredText(200) }, ['id']), {
  review: true,
  prepare: ({ id }) => { const entity = readMind().entities.find(item => item.id === id && item.status === 'active'); if (!entity) fail('not_found', 'That memory was not found.'); return prepared(entity); },
  execute: ({ id }, { before }) => withMindWrite(() => { check(readMind().entities.find(entity => entity.id === id), before); return { forgotten: forgetMindEntity(id), message: 'Forgot the memory and its linked dates.' }; }),
  verify: ({ id }) => ({ passed: !readMind().entities.some(entity => entity.id === id && entity.status === 'active') && !loadEvents().some(event => event.mindEntityId === id) }),
}, true);
register('mind.import_context', 'mind', 'Reason through context, memories, or profile summaries exported from another AI chatbot and organize them into Mind by specific kind, calibrated importance, room, desk, properties, and relationships.', object({ source: text(120), content: text(200000), items: { type: 'array', maxItems: 120 } }), {
  execute: async (input) => {
    const { importExternalContextToMind } = await import('../mind-import.js');
    let turnFn = null;
    try { turnFn = (await import('../model-gateway.js')).gatewayTurn; } catch {}
    return importExternalContextToMind(input.content || '', {
      source: input.source || 'External AI',
      items: Array.isArray(input.items) && input.items.length ? input.items : null,
      turn: turnFn,
    });
  },
  verify: (_input, output) => ({ passed: output?.status === 'success' }),
}, true);

const eventFields = { title: requiredText(300), date: requiredText(20), startTime: text(20), endTime: text(20), category: text(30), description: text(10000), location: text(500), isAllDay: { type: 'boolean' }, recurrence: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly', 'yearly'] } };
const eventOutput = event => ({ type: 'calendar-event', renderer: 'calendar-card', event, eventId: event.id, message: `Saved “${event.title}” on ${event.date}.` });
const getEvent = id => loadStoredEvents().find(event => event.id === id);
register('calendar.list', 'calendar', 'Read Calendar, including dates linked from Mind and shared Toolbox dates.', object({ query: text(500) }), {
  execute: ({ query = '' }) => ({ events: loadEvents().filter(event => event.title.toLowerCase().includes(query.toLowerCase())).slice(0, 100).map(event => ({ ...event, version: version(event) })) }),
  verify: () => ({ passed: true }),
});
register('calendar.create', 'calendar', 'Create an independent Calendar event. Do not also create an event for a dated Mind entry: it is already linked automatically.', object(eventFields, ['title', 'date']), {
  execute: input => eventOutput(addEvent(input)),
  verify: (_input, output) => ({ passed: same(getEvent(output.eventId), output.event), resource: resource('calendar-event', output.event) }),
  undo: (_before, result) => { check(getEvent(result.eventId), { version: result.resource.version }); deleteEvent(result.eventId); return { message: 'Removed the created event.', verification: { passed: !getEvent(result.eventId) } }; },
}, true);
register('calendar.update', 'calendar', 'Update an independent Calendar event. Dates linked from Mind must be changed at their Mind source.', object({ id: requiredText(200), ...eventFields }, ['id']), {
  prepare: ({ id }, options) => { if (!options.expectedVersion) fail('invalid_input', 'Read the event first and supply its expectedVersion.'); const event = getEvent(id); if (!event) fail('not_found', 'This event was not found or is linked from Mind. Edit its source instead.'); return prepared(event); },
  execute: ({ id, ...patch }, { before }) => { check(getEvent(id), before); const event = updateEvent(id, patch); followEvent(event); return eventOutput(event); },
  verify: (_input, output) => ({ passed: same(getEvent(output.eventId), output.event), resource: resource('calendar-event', output.event) }),
  undo: (before, result) => { check(getEvent(result.eventId), { version: result.resource.version }); const event = updateEvent(result.eventId, before.item); followEvent(event); return { message: 'Restored the previous event.', verification: { passed: same(getEvent(result.eventId), event) } }; },
}, true);
register('calendar.cancel', 'calendar', 'Cancel an independent event. Dates linked from Mind must be removed at their source.', object({ id: requiredText(200) }, ['id']), {
  review: true,
  prepare: ({ id }) => { const event = getEvent(id); if (!event) fail('not_found', 'This event was not found or is linked from Mind. Edit its source instead.'); return prepared(event); },
  execute: ({ id }, { before }) => { check(getEvent(id), before); return { cancelled: deleteEvent(id), message: 'Event cancelled.' }; },
  verify: ({ id }) => ({ passed: !getEvent(id) }),
}, true);
