import { actions } from './workspace.js';
import { readNotes, noteVersion } from '../notes-store.js';
import { loadEvents } from '../calendar-store.js';
import { readMind } from '../mind-store.js';
import { ActionError } from './runtime.js';

export const WORKSPACE_TOOL_NAMES = new Set(['create_note', 'list_notes', 'get_note', 'update_note', 'calendar_add_event', 'calendar_cancel_event']);
const defined = value => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
function target(items, id, title) {
  if (id) { const match = items.find(item => item.id === id); if (match) return match; }
  const key = String(title || '').trim().toLowerCase();
  if (!key) throw new ActionError('invalid_input', 'Give an item identifier or title.');
  const exact = items.filter(item => String(item.title || item.name || '').toLowerCase() === key);
  const matches = exact.length ? exact : items.filter(item => String(item.title || item.name || '').toLowerCase().includes(key));
  if (matches.length !== 1) throw new ActionError(matches.length ? 'ambiguous_target' : 'not_found', matches.length ? 'Several items match. Read the list and choose an identifier.' : 'That item was not found.');
  return matches[0];
}
export async function executeWorkspaceTool(name, args = {}, options = {}) {
  try {
    switch (name) {
      case 'create_note': return actions.execute('notes.create', { title: args.title || 'Untitled Note', body: args.content || '', folder: args.folder || 'quick', pinned: true }, options);
      case 'list_notes': {
        const result = await actions.execute('notes.list', { query: args.query || '' }, options);
        return result.success ? { ...result, totalNotes: result.notes.length, message: `Found ${result.notes.length} note(s).` } : result;
      }
      case 'get_note': {
        const note = target(readNotes().filter(item => !item.trashed), args.noteId, args.title || args.query);
        return actions.execute('notes.read', { id: note.id }, options);
      }
      case 'update_note': {
        const note = target(readNotes().filter(item => !item.trashed), args.note, args.note);
        const body = args.append ? `${args.body ?? note.body ?? ''}${(args.body ?? note.body) ? '\n\n' : ''}${args.append}` : args.body;
        return actions.execute('notes.update', defined({ id: note.id, title: args.title, body }), { ...options, expectedVersion: args.expectedVersion ?? noteVersion(note) });
      }
      case 'calendar_add_event': return actions.execute('calendar.create', defined(args), options);
      case 'calendar_cancel_event': {
        const event = target(loadEvents().filter(item => !args.date || item.date === args.date), args.eventId, args.title);
        return actions.execute('calendar.cancel', { id: event.id }, { ...options, expectedVersion: noteVersion(event) });
      }
      case 'mind': {
        if (args.action === 'forget') return actions.execute('mind.forget', { id: args.entityId }, options);
        if (!['remember', 'update'].includes(args.action)) return undefined;
        const previous = args.entityId ? readMind().entities.find(item => item.id === args.entityId) : null;
        if (args.entityId && !previous) throw new ActionError('not_found', 'Mind entity not found.');
        return actions.execute('mind.remember', defined({ id: args.entityId, name: args.name || previous?.name, type: args.type || previous?.type, content: args.content, properties: args.properties, room: args.room, favorite: args.favorite, sourceRef: args.sourceRef, memoryType: args.memoryType || previous?.memoryType || 'learned', confidence: args.confidence, importance: args.importance }), { ...options, expectedVersion: args.expectedVersion ?? (previous ? noteVersion(previous) : undefined) });
      }
      default: return undefined;
    }
  } catch (error) { return { status: 'error', success: false, actionStatus: 'failed', error: error.code || 'action_failed', message: error.message }; }
}
