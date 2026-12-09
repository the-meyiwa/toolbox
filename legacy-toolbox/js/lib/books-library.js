import { communityRpc } from './community-api.js';
import { getCurrentUser } from './supabase.js';

export const booksLibrary = {
  list: ({ query = '', mine = false, offset = 0 } = {}, options) => communityRpc('list_library_books', { p_query: query, p_mine: mine, p_offset: offset, p_limit: 24 }, { ...options, anonymous: !mine }),
  book: (id, options) => communityRpc('get_library_book', { p_id: id }, { ...options, anonymous: true }),
  chapter: (id, edit = false, options) => communityRpc('get_library_chapter', { p_id: id, p_edit: edit }, { ...options, anonymous: !edit }),
  saveBook: (book, options) => communityRpc('save_library_book', { p_id: book.id || null, p_title: book.title, p_summary: book.summary || '', p_genre: book.genre || '', p_revision: book.revision ?? null }, options),
  saveChapter: (chapter, options) => communityRpc('save_library_chapter', { p_book: chapter.book_id, p_id: chapter.id || null, p_title: chapter.title, p_body: chapter.body, p_revision: chapter.revision ?? null }, options),
  publish: (chapter, publish = true, options) => communityRpc('publish_library_chapter', { p_id: chapter.id, p_revision: chapter.revision, p_publish: publish }, options),
  report: (id, reason, options) => communityRpc('report_library_book', { p_book: id, p_reason: reason }, options),
  reports: options => communityRpc('list_library_reports', {}, options),
  moderate: (id, hidden, reason = '', options) => communityRpc('moderate_library_book', { p_book: id, p_hidden: hidden, p_reason: reason }, options),
};
const bufferKey = owner => `toolbox.books.pending:${owner}`;
function pendingChapters(owner) {
  if (!owner) return [];
  try { const stored=JSON.parse(localStorage.getItem(bufferKey(owner)) || '[]'); return (Array.isArray(stored)?stored:[stored]).filter(v=>v&&typeof v.body==='string'&&v.body.length<=300000); } catch { return []; }
}
export function readPendingChapter(owner, bookId) { return pendingChapters(owner).find(v=>!bookId||v.book_id===bookId)||null; }
// Keep unsynced chapters independently. Refuse a full buffer instead of discarding work.
export function keepPendingChapter(owner, chapter) {
  if (!owner || getCurrentUser()?.id !== owner) throw new DOMException('Account changed.', 'AbortError');
  chapter.localId ||= chapter.id || crypto.randomUUID();
  const value={id:chapter.id,localId:chapter.localId,book_id:chapter.book_id,title:chapter.title,body:chapter.body,revision:chapter.revision,at:Date.now()};
  const rows=pendingChapters(owner).filter(v=>!(v.book_id===value.book_id&&((v.id&&v.id===value.id)||v.localId===value.localId)));
  rows.unshift(value);
  const raw=JSON.stringify(rows);
  if(rows.length>20||raw.length>1500000)throw Error('Save or copy earlier device drafts before starting another unsynced chapter.');
  localStorage.setItem(bufferKey(owner),raw);
  if(localStorage.getItem(bufferKey(owner))!==raw)throw Error('Your draft could not be kept on this device. Save or copy it before leaving.');
}
export function clearPendingChapter(owner,saved) {
  const rows=pendingChapters(owner).filter(v=>!(v.book_id===saved.book_id&&((v.id&&v.id===saved.id)||(v.localId&&v.localId===saved.localId))&&v.title===saved.title&&v.body===saved.body));
  if(rows.length)localStorage.setItem(bufferKey(owner),JSON.stringify(rows));else localStorage.removeItem(bufferKey(owner));
}

export function readingPosition(book, chapter, fraction) {
  const owner = getCurrentUser()?.id || 'guest', key = `toolbox.books.reading:${owner}`;
  let records; try { records = JSON.parse(localStorage.getItem(key) || '{}'); } catch { records = {}; }
  if (!records || typeof records !== 'object' || Array.isArray(records)) records = {};
  if (chapter) {
    delete records[book]; records[book] = { chapter, fraction: Math.min(1, Math.max(0, Number(fraction) || 0)) };
    while (Object.keys(records).length > 30) delete records[Object.keys(records)[0]];
    try { localStorage.setItem(key, JSON.stringify(records)); } catch { /* Reading must remain usable without storage. */ }
  }
  return records[book];
}
