import { getCurrentUser } from './supabase.js';
import { previewReference, savePreviewToFiles } from './actions/resources.js';
import { tbChoose } from './dialog.js';

/** One explicit destination choice shared by generated cards and file surfaces. */
export async function chooseFileSave(source, filename, options = {}) {
  const account = getCurrentUser()?.id;
  let storage = options.storage;
  if (!storage) storage = await tbChoose(`Where should “${filename}” be saved?`, { title: 'Save to Files', choices: [
    { id:'offline', label:'On this device', hint:'Available in this browser. It will not sync to other devices.' },
    ...(account ? [{ id:'online', label:'Online', hint:'Save to your account for access on other devices.' }] : []),
  ] });
  if (!storage) return null;
  if (getCurrentUser()?.id !== account) throw new Error('The account changed. Choose the destination again.');
  const reference = source.owner && ['recent','file'].includes(source.kind) ? source : await previewReference(source);
  if (getCurrentUser()?.id !== account) throw new Error('The account changed. Choose the destination again.');
  const result = await savePreviewToFiles(reference, filename, { storage, folder:options.folder });
  return { ...result, saveLabel: storage === 'online' ? 'Saved online' : 'Saved on this device' };
}
