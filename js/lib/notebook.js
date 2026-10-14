// Notebook's additive record fields. Legacy Markdown notes remain unchanged.
export const NOTEBOOK_KINDS = ['note', 'checklist', 'reminder-list', 'reminder', 'journal'];
export const MOODS = ['Great', 'Good', 'Okay', 'Low', 'Difficult'];
export const JOURNAL_PROMPTS = ['What made today memorable?', 'What am I grateful for today?', 'What challenged me, and what did I learn?', 'What would I like to do differently tomorrow?'];
export const localDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
export const journalTitle = date => new Date(`${date}T12:00:00`).toLocaleDateString([], {weekday:'long',month:'long',day:'numeric',year:'numeric'});
export const kindOf = note => NOTEBOOK_KINDS.includes(note?.kind) ? note.kind : 'note';
export const kindLabel = note => ({ note: 'Note', checklist: 'Checklist', 'reminder-list': 'Reminder list', reminder: 'Reminder', journal: 'Journal entry' })[kindOf(note)];
export function newTask() { return { id: globalThis.crypto?.randomUUID?.() || `task-${Date.now()}-${Math.random().toString(36).slice(2)}`, text: '', completed: false, due: '', flagged: false, priority: 'none', repeat: 'none' }; }
export function checklistCounts(body) {
  let done = 0, total = 0, fenced = false;
  for (const line of String(body || '').split('\n')) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const match = line.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+)?\[([ xX])\]/);
    if (match) { total++; if (/x/i.test(match[1])) done++; }
  }
  return { done, total };
}
export function completion(note) {
  const counts = checklistCounts(note?.body);
  for (const task of note?.reminders || []) { counts.total++; if (task.completed) counts.done++; }
  return counts;
}
export function normalizeProgress(value = {}) {
  return { mode: value.mode === 'manual' ? 'manual' : 'auto', value: Math.max(0, Math.min(100, Number(value.value) || 0)), display: ['bar','ring','percentage'].includes(value.display) ? value.display : 'bar' };
}
export const progressLine = progress => `:::progress ${JSON.stringify(normalizeProgress(progress))}`;
export function parseProgress(line) {
  if (!/^:::progress\s/.test(line)) return null;
  try { return normalizeProgress(JSON.parse(line.slice(12))); } catch { return null; }
}
export function itemProgress(note) {
  let explicit, fenced=false;
  for(const line of String(note?.body||'').split('\n')) { if(/^\s*```/.test(line)){fenced=!fenced;continue;} if(!fenced&&!explicit) explicit=parseProgress(line); }
  const counts = completion(note);
  if (!explicit && !counts.total) return null;
  const config = explicit || normalizeProgress();
  return { ...config, ...counts, percent: config.mode === 'manual' ? config.value : counts.total ? Math.round(100 * counts.done / counts.total) : 0 };
}
export function matchesNotebookView(note, view, today = localDate()) {
  if (view === 'journal') return kindOf(note) === 'journal';
  if (view === 'checklists') return kindOf(note) === 'checklist' || checklistCounts(note.body).total > 0;
  const tasks = note.reminders || [];
  if (view === 'reminders') return tasks.some(task => !task.completed) || ['reminder','reminder-list'].includes(kindOf(note));
  if (view === 'today') return tasks.some(task => !task.completed && task.due && task.due.slice(0,10) <= today);
  if (view === 'scheduled') return tasks.some(task => !task.completed && task.due);
  if (view === 'flagged') return tasks.some(task => !task.completed && task.flagged);
  if (view === 'completed') return tasks.some(task => task.completed);
  return true;
}
export function notebookSearchText(note) { return `${note.title || ''} ${note.body || ''} ${(note.tags || []).join(' ')} ${(note.reminders || []).map(task=>task.text).join(' ')} ${note.journal?.date || ''} ${note.journal?.mood || ''}`; }
export function notebookExportBody(note, { readableProgress=false } = {}) {
  const parts=[];
  if(note.journal) parts.push(`Entry date: ${note.journal.date || ''}${note.journal.mood?`\nMood: ${note.journal.mood}`:''}`);
  if(note.reminders?.length) parts.push(note.reminders.map(task=>`- [${task.completed?'x':' '}] ${task.text || ''}${task.due?` · Due: ${task.due.replace('T',' ')}`:''}${task.flagged?' · Flagged':''}${task.priority&&task.priority!=='none'?` · ${task.priority} priority`:''}${task.repeat&&task.repeat!=='none'?` · Repeats ${task.repeat}`:''}`).join('\n'));
  let body=String(note.body||'');
  if(readableProgress) body=body.split('\n').map(line=>{const config=parseProgress(line);if(!config)return line;const counts=completion(note);const percent=config.mode==='manual'?config.value:counts.total?Math.round(100*counts.done/counts.total):0;return `Progress: ${percent}%`;}).join('\n');
  if(body)parts.push(body);
  return parts.join('\n\n');
}

// Advance in local time so a recurring 09:00 alert stays at 09:00 across DST.
export function nextReminderTime(at, repeat, after) {
  if (!['daily','weekly','monthly'].includes(repeat)) return null;
  const origin = new Date(at), date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  if (repeat === 'monthly') {
    const target = new Date(after);
    let months = Math.max(1, (target.getFullYear()-origin.getFullYear())*12 + target.getMonth()-origin.getMonth());
    const setMonth = n => { date.setDate(1); date.setFullYear(origin.getFullYear(), origin.getMonth()+n, 1); const end = new Date(date.getFullYear(),date.getMonth()+1,0).getDate(); date.setDate(Math.min(origin.getDate(),end)); };
    setMonth(months); if (date.getTime() <= after) setMonth(++months);
  } else {
    const days = repeat === 'weekly' ? 7 : 1;
    date.setDate(date.getDate() + Math.max(1, Math.floor((after-at)/(days*86400000))) * days);
    while (date.getTime() <= after) date.setDate(date.getDate()+days);
  }
  return date.getTime();
}
