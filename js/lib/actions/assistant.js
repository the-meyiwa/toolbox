import { actions } from './workspace.js';
import { readNotes, noteVersion } from '../notes-store.js';
import { loadEvents } from '../calendar-store.js';
import { readMind } from '../mind-store.js';
import { ActionError } from './runtime.js';
import { fs } from '../filesystem.js';
import { fileReference } from './resources.js';
import { tbConfirm } from '../dialog.js';
import './files.js';

export const WORKSPACE_TOOL_NAMES = new Set(['create_note', 'list_notes', 'get_note', 'update_note', 'calendar_add_event', 'calendar_cancel_event', 'list_files', 'create_folder', 'rename_file', 'move_file', 'delete_file']);
async function fileTarget(path) {
  if (typeof path!=='string' || !path || /[\\\0]/.test(path) || path.split('/').some(part=>part==='..'||part==='.' )) throw new ActionError('invalid_input','Choose an exact file path.');
  const full=path.startsWith('/')?path:`/${path}`;
  const item=await fs.stat(full,{storage:full.startsWith('/Online/')?'online':'offline'});
  if (!item) throw new ActionError('not_found','That item was not found.');
  return item;
}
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
      case 'list_files': {
        if(args.filter){const result=await actions.execute('files.search',{query:args.filter},options);return {...result,type:'file-list',renderer:'file-list',count:result.files?.length || 0};}
        let onlineError=null;try{await fs.list('/Online',{storage:'online'});}catch{onlineError='Online files could not be checked.';}
        const files=(await fs.listAllMeta()).filter(item=>!item.isDirectory).map(item=>({name:item.name,path:item.path,size:item.size,artifactRef:fileReference(item)}));
        return {status:'success',success:true,type:'file-list',renderer:'file-list',count:files.length,files,onlineError,message:`Found ${files.length} file(s).`};
      }
      case 'create_folder': {
        if(typeof args.path!=='string'||!args.path.trim())throw new ActionError('invalid_input','Give a folder path.');
        const result=await actions.execute('files.create_folder',{path:args.path.startsWith('/')?args.path:`/${args.path}`},options);return {...result,verified:result.verification?.passed===true};
      }
      case 'rename_file':
      case 'move_file': {
        const item=await fileTarget(args.oldPath || args.sourcePath),source=fileReference(item);
        if(typeof(name==='move_file'?args.destinationFolder:args.newPath)!=='string')throw new ActionError('invalid_input','Give a destination path.');
        const raw=name==='move_file'?`${args.destinationFolder}/${item.name}`:args.newPath;
        const path=raw?.includes('/')?(raw.startsWith('/')?raw:`/${raw}`):`${item.parentPath}/${raw}`;
        return actions.execute(name==='move_file'?'files.move':'files.rename',{source,path},{...options,expectedVersion:args.expectedVersion || source.version});
      }
      case 'delete_file': {
        const paths=Array.isArray(args.paths)?args.paths:[args.path],results=[];
        for(const path of paths){const item=await fileTarget(path),source=fileReference(item);const result=await actions.execute('files.delete',{source},{...options,requestId:options.requestId?`${options.requestId}:${results.length}`:undefined,expectedVersion:args.expectedVersion || source.version,confirm:()=>tbConfirm(`Permanently delete “${item.name}”${item.isDirectory?' and everything inside it':''}? This cannot be undone.`,{destructive:true})});results.push(result);if(!result.success)return {...result,completed:results.filter(r=>r.success)};}
        return {status:'success',success:true,files:results,deletedCount:results.length,verification:{passed:true},message:`Deleted ${results.length} item(s).`};
      }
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
