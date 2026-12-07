import { notebookSearchText } from './notebook.js';
// Canonical Notebook persistence, shared by the editor and action adapters.
export const NOTES_KEY = 'toolbox_notes_v1';
export function readNotes({ nullable = false } = {}) {
  const raw = localStorage.getItem(NOTES_KEY);
  if (raw === null) return nullable ? null : [];
  let value;
  try { value=JSON.parse(raw); } catch { throw new Error('Your Notebook could not be read. Nothing was changed.'); }
  if (!Array.isArray(value)) throw new Error('Your Notebook could not be read. Nothing was changed.');
  return value.filter(note => note && typeof note === 'object' && note.id != null);
}
export function searchNotes(query) {
  const words = query.toLowerCase().trim().split(/\s+/);
  try { return readNotes().filter(note => !note.trashed && words.every(word => notebookSearchText(note).toLowerCase().includes(word))); }
  catch { return []; }
}
export function writeNotes(notes, { notify = true } = {}) {
  const serialized = JSON.stringify(notes);
  try {
    if (localStorage.getItem(NOTES_KEY) === serialized) return true;
  } catch { /* continue to write attempt */ }
  localStorage.setItem(NOTES_KEY, serialized);
  if (localStorage.getItem(NOTES_KEY) !== serialized) throw new Error('The note save could not be verified.');
  if (notify && typeof window !== 'undefined') window.dispatchEvent(new Event('toolbox:notes-changed'));
  return true;
}
export function noteVersion(note) {
  if (!note) return null;
  // Includes content because older writers do not all increment a revision counter.
  let hash = 2166136261;
  for (const char of JSON.stringify(note)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `${note.updatedAt || 0}:${hash >>> 0}`;
}
export function mutateNotes(mutator, options) {
  const fresh = readNotes(); const result = mutator(fresh); writeNotes(fresh, options); return result;
}
