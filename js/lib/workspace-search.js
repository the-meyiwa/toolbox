import { searchNotes } from './notes-store.js';
import { searchEvents } from './calendar-store.js';
import { readMind } from './mind-store.js';
import { getCurrentUser } from './supabase.js';
import { BY_ID } from '../registry/index.js';

const allowed = id => { const tool = BY_ID.get(id); return tool && !tool.hidden && (!tool.account || !!getCurrentUser()); };

const matches = (query, text) => query.toLowerCase().split(/\s+/).every(word => String(text).toLowerCase().includes(word));
const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>';

// Reuse each surface's search field so its own navigation and state stay authoritative.
function openSurface(tool, query, selector) {
  location.hash = `#${tool}`;
  const find = () => {
    const field = document.querySelector(selector);
    if (!field) return false;
    field.value = query;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
    return true;
  };
  if (find()) return;
  const observer = new MutationObserver(() => { if (find()) observer.disconnect(); });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 5000);
}
const row = (group, id, title, hint, go) => ({ key: `${group}:${id}`, group, title, hint, icon, go });

export async function searchWorkspaceRows(query) {
  if (!query.trim()) return [];
  const notes = searchNotes(query).map(n => row('Notebook', n.id, n.title || n.reminders?.find(task=>task.text)?.text || 'Untitled item', String(n.body || n.reminders?.map(task=>task.text).join(' · ') || '').slice(0, 100), () => { location.hash=`#notes?note=${encodeURIComponent(n.id)}`; }));
  const events = searchEvents(query).map(e => row('Calendar', e.id, e.title, `${e.startDate || e.date || ''} · ${e.description || e.location || 'Calendar event'}`, () => openSurface('calendar', e.title, '#cal-search-input')));
  const graph = readMind();
  const mind = [...(graph.rooms || []), ...(graph.entities || [])].filter(e => matches(query, `${e.name} ${e.content || ''} ${e.type || ''}`)).map(e => row('Mind', e.id, e.name, e.type || 'Room', () => openSurface('mind', e.name, '.mind-find input')));
  const results = [...notes, ...events, ...mind];
  const extra = await Promise.allSettled([
    import('./file-processing.js').then(async({searchProcessedAttachments})=>(await searchProcessedAttachments(query)).map(file=>row(file.from==='mail'?'Mail':'Messages',file.key,file.name,'Attachment contents indexed on this device',()=>{location.hash=file.from==='mail'?'#mail':'#messaging';}))),
    import('./study/store.js').then(async ({ createStudyStore }) => {
      if (!allowed('study')) return [];
      const sessions = await createStudyStore(getCurrentUser()?.id || 'local').list();
      return sessions.filter(s => matches(query, `${s.title} ${s.notes || ''}`)).map(s => row('Study', s.id, s.title, 'Study session', () => {
        sessionStorage.setItem('toolbox_study_open_session', s.id);
        location.hash = '#study';
      }));
    }),
    import('./music/library/index.js').then(({ searchLibrary }) => !allowed('music-theory-library') ? [] : searchLibrary(query, { limit: 6 }).map(hit => row('Music theory', hit.id, hit.title, hit.def || 'Music Theory Library', () => {
      localStorage.setItem('toolbox.music.focus', JSON.stringify(hit.kind === 'term' ? { query: hit.title } : { [hit.kind]: hit.id }));
      location.hash = '#music-theory-library';
    }))),
    import('./invoicing/store.js').then(({ getStore }) => {
      const store = getStore();
      return store.listDocs({ type: 'all', q: query }).map(d => row('Invoices', d.id, `${d.number} · ${d.clientName}`, d.title || d.effectiveStatus, () => {
        store.setPending({ id: d.id });
        location.hash = '#invoice-generator';
      }));
    }),
  ]);
  for (const result of extra) if (result.status === 'fulfilled') results.push(...result.value);
  try {
    const { fs } = await import('./filesystem.js');
    const files = await fs.search(query);
    results.push(...files.map(f => row('Files', f.path, f.name, f.path, () => f.isDirectory ? openSurface('saved', f.name, '#sv-search-box') : import('./file-viewer.js').then(m => m.openFileViewer(f)))));
  } catch { /* Other local sources remain available if file storage is unavailable. */ }
  const sourceTools = { Notebook: 'notes', Calendar: 'calendar', Mind: 'mind', Study: 'study', Invoices: 'invoice-generator', 'Music theory': 'music-theory-library', Mail:'mail', Messages:'messaging' };
  return results.filter(hit => !sourceTools[hit.group] || allowed(sourceTools[hit.group])).slice(0, 24);
}
