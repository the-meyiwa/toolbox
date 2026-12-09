import { fs } from '../filesystem.js';
import { getRecent, remember, retainRecentDraft, recoverRecentDraft } from '../recent.js';
import { getCurrentUser } from '../supabase.js';
import { fileVersion, fileOwner } from '../file-identity.js';
import { kindOf } from '../interop.js';
import { ActionError } from './runtime.js';
import { actions } from './workspace.js';

export const resourceOwner = () => getCurrentUser()?.id || 'anonymous';
export const referenceSchema = { type: 'object', properties: {
  kind: { type: 'string', enum: ['file', 'recent'] }, path: { type: 'string', maxLength: 1000 }, id: { type: 'string', maxLength: 200 },
  storage: { type: 'string', enum: ['offline', 'online'] }, owner: { type: 'string' }, version: { type: 'string' },
}, required: ['kind', 'owner'], additionalProperties: false };
export function fileReference(record) { return { kind: 'file', ...(record.id?{id:record.id}:{}), path: record.path, storage: record.storage || 'offline', owner: fileOwner(record) || resourceOwner(), version: fileVersion(record) }; }
export async function previewReference(item) {
  const entry = remember({ ...item, owner: resourceOwner() });
  if (!entry) throw new ActionError('invalid_result', 'The tool did not produce usable work.');
  await retainRecentDraft(entry);
  return { kind: 'recent', id: entry.id, owner: entry.owner };
}
export async function readResource(ref) {
  const owner = resourceOwner();
  if (!ref || ref.owner !== owner) throw new ActionError('forbidden', 'This work belongs to another account.');
  let item;
  if (ref.kind === 'recent') {
    item = getRecent(ref.id) || await recoverRecentDraft(ref.id);
    if (!item || item.owner !== owner || item.expiresAt<=Date.now()) throw new ActionError('not_found', 'This preview is no longer available. Run the tool again or use a saved file.');
  } else if (ref.kind === 'file') {
    const record = ref.id ? await fs.statById(ref.id, { storage: ref.storage || 'offline' }) || (await fs.listAllMeta()).find(item=>item.id===ref.id) : await fs.stat(ref.path, { storage: ref.storage || 'offline' });
    if (!record || record.isDirectory) throw new ActionError('not_found', 'That file was not found.');
    if (record.storage === 'online' && record.onlineOwner !== owner) throw new ActionError('forbidden', 'This work belongs to another account.');
    if (ref.version && ref.version !== fileVersion(record)) throw new ActionError('conflict', 'This file changed. Select its current version before continuing.');
    const blob = await fs.readFile(record.path, { storage: record.storage || 'offline', encoding: 'blob' });
    const current=await fs.statById(record.id,{storage:record.storage||'offline'});
    if(!current||fileVersion(current)!==fileVersion(record)) throw new ActionError('conflict','The file changed while it was being read. Read its current version.');
    item = { name: record.name, kind: kindOf(record.name, record.mimeType), blob, record };
  } else throw new ActionError('invalid_input', 'Unsupported work reference.');
  if (resourceOwner() !== owner) throw new ActionError('account_changed', 'Your account changed. Select the work again.');
  return { ...item, blob: item.blob || new Blob([item.text || ''], { type: 'text/plain' }) };
}
export async function previewResult(output, from = 'assistant') {
  if (output?.status !== 'success') return output;
  let item;
  if (output.dataUrl) {
    const response = await fetch(output.dataUrl);
    item = { name: output.filename || 'result', kind: output.format, blob: await response.blob(), from };
  } else if (output.type === 'chart') {
    item = { name: `${output.title || 'Chart'}.json`, kind: 'json', text: JSON.stringify(output), from };
  } else if (output.resultText != null || output.output != null) {
    item = { name: 'Result.txt', kind: 'text', text: String(output.resultText ?? output.output), from };
  }
  return item ? { ...output, artifactRef: await previewReference(item) } : output;
}
export async function savePreviewToFiles(source, filename, { storage = 'offline', folder } = {}) {
  await import('./files.js');
  const safeName = String(filename || 'Result.txt').replace(/[\\/\0]/g, '-');
  const directory = folder || (storage === 'online' ? '/Online' : '/Documents');
  if(storage==='online') {
    const pending=(await fs.listAllMeta()).find(item=>item.storage==='online'&&item.sourcePreviewId===source.id&&['pending','failed','conflict'].includes(item.syncStatus));
    if(pending) {
      const retried=await actions.execute('files.sync',{source:fileReference(pending)});
      if(!retried.success) throw new ActionError(retried.error,retried.message);
      return retried;
    }
  }
  let path = `${directory}/${safeName}`;
  for (let index = 2; await fs.stat(path); index++) {
    if (index > 1000) throw new ActionError('conflict', 'Choose another file name.');
    path = `${directory}/${safeName.replace(/(\.[^.]+)?$/, ` (${index})$1`)}`;
  }
  const result = await actions.execute('files.save_preview', { source, path, storage });
  if (!result.success) throw new ActionError(result.error, result.message);
  return result;
}
