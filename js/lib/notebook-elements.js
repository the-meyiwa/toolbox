import { MOODS, JOURNAL_PROMPTS, kindOf, localDate, newTask, completion, normalizeProgress } from './notebook.js';
import { openMenuFromButton } from './context-menu.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options = (values, value) => values.map(([id,label])=>`<option value="${id}"${value===id?' selected':''}>${label}</option>`).join('');
export function progressElement(config) {
  const node = document.createElement('div'); node.className = 'nt-progress-block'; node.contentEditable = 'false';
  node.setAttribute('data-notebook-progress', JSON.stringify(normalizeProgress(config)));
  node.innerHTML = `<div class="nt-progress-preview"></div><div class="nt-progress-options"><label>Progress<select data-progress-field="mode" aria-label="Progress source">${options([['auto','Checklist completion'],['manual','Manual percentage']],config.mode)}</select></label><label>Display<select data-progress-field="display" aria-label="Progress display">${options([['bar','Progress bar'],['ring','Ring'],['percentage','Percentage']],config.display)}</select></label><label data-manual-progress>Percentage<input type="number" min="0" max="100" step="1" data-progress-field="value" aria-label="Completion percentage" value="${Number(config.value)||0}"></label></div>`;
  return node;
}
export function progressHtml(progress) {
  if (!progress) return '';
  const percent = progress.percent;
  return `<span class="nt-progress nt-progress-${progress.display}" role="progressbar" aria-label="Completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" style="--nt-progress:${percent}%"><span class="nt-progress-track"></span><span>${percent}%${progress.mode==='auto'&&progress.total?` · ${progress.done}/${progress.total}`:''}</span></span>`;
}
export function installNotebookElements({ host, body, currentNote, changed, flush, insertText }) {
  let note = null;
  const taskHtml = (task, readOnly = false) => `<div class="nt-reminder${task.completed?' is-completed':''}" data-task-id="${esc(task.id)}">
    <div class="nt-reminder-main"><input type="checkbox" data-task-field="completed" aria-label="Complete reminder"${task.completed?' checked':''}${readOnly?' disabled':''}><input type="text" data-task-field="text" aria-label="Reminder title" value="${esc(task.text)}"${readOnly?' readonly':''}><button type="button" class="nt-ib" data-task-options aria-label="Reminder details" aria-expanded="false"${readOnly?' disabled':''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 10v7M12 6.5v1"/></svg></button></div>
    <div class="nt-reminder-summary">${task.due?`<time>${esc(new Date(task.due).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</time>`:''}${task.flagged?'<span>Flagged</span>':''}${task.priority&&task.priority!=='none'?`<span>${esc(task.priority)} priority</span>`:''}${task.repeat&&task.repeat!=='none'?`<span>${esc(task.repeat)}</span>`:''}</div>
    <div class="nt-reminder-details" hidden><label>Date and time<input type="datetime-local" data-task-field="due" aria-label="Reminder date and time" value="${esc(task.due)}"${readOnly?' disabled':''}></label><label>Priority<select data-task-field="priority" aria-label="Reminder priority">${options([['none','None'],['low','Low'],['medium','Medium'],['high','High']],task.priority||'none')}</select></label><label>Repeat<select data-task-field="repeat" aria-label="Reminder repeat">${options([['none','Never'],['daily','Daily'],['weekly','Weekly'],['monthly','Monthly']],task.repeat||'none')}</select></label><label class="nt-reminder-flag"><input type="checkbox" data-task-field="flagged"${task.flagged?' checked':''}>Flagged</label><button type="button" class="nt-btn" data-task-remove>Remove reminder</button></div></div>`;
  function render(record) {
    note = record;
    if (!record) { host.innerHTML = ''; host.hidden = true; return; }
    const journal = kindOf(record)==='journal', reminders = record.reminders || [], reminderKind = ['reminder','reminder-list'].includes(kindOf(record));
    host.hidden = !journal&&!reminders.length&&!reminderKind;
    host.innerHTML = `${journal?`<div class="nt-journal-fields"><label>Entry date<input type="date" data-journal-field="date" aria-label="Journal date" value="${esc(record.journal?.date||localDate())}"${record.trashed?' disabled':''}></label><label>Mood<select data-journal-field="mood" aria-label="Journal mood"${record.trashed?' disabled':''}><option value="">Not recorded</option>${MOODS.map(m=>`<option${record.journal?.mood===m?' selected':''}>${m}</option>`).join('')}</select></label><button type="button" class="nt-btn" data-journal-prompt${record.trashed?' disabled':''}>Writing prompt</button></div>`:''}
      ${reminders.length||reminderKind?`<section class="nt-reminders" aria-label="Reminders"><div data-task-list>${reminders.map(task=>taskHtml(task,!!record.trashed)).join('')}</div><button type="button" class="nt-btn" data-task-add${record.trashed?' disabled':''}>Add reminder</button></section>`:''}`;
    if(record.trashed)host.querySelectorAll('input,select,button').forEach(input=>input.disabled=true);
    refreshProgress();
  }
  function read() {
    if (!note) return {};
    const patch = {};
    if (host.querySelector('[data-task-list]')) patch.reminders = [...host.querySelectorAll('[data-task-id]')].map(row=>{
      const task = { ...(note.reminders||[]).find(t=>t.id===row.dataset.taskId), id: row.dataset.taskId };
      row.querySelectorAll('[data-task-field]').forEach(input=>{ task[input.dataset.taskField] = input.type==='checkbox'?input.checked:input.value; });
      return task;
    });
    if (kindOf(note)==='journal') { patch.journal = { ...currentNote()?.journal }; host.querySelectorAll('[data-journal-field]').forEach(input=>patch.journal[input.dataset.journalField]=input.value); patch.journal.date ||= note.journal?.date||localDate(); }
    return patch;
  }
  function refreshProgress() {
    const record = { ...currentNote(), ...read() }, counts = completion(record);
    body.querySelectorAll('[data-notebook-progress]').forEach(node=>{
      const config = normalizeProgress(JSON.parse(node.dataset.notebookProgress));
      const percent = config.mode==='manual'?config.value:counts.total?Math.round(100*counts.done/counts.total):0;
      node.querySelector('.nt-progress-preview').innerHTML = progressHtml({...config,...counts,percent});
      node.querySelector('[data-manual-progress]').hidden = config.mode!=='manual';
    });
  }
  function addReminder() {
    if (!note || note.trashed) return;
    flush(); const record = currentNote();
    render({ ...record, reminders: [...record.reminders||[], newTask()] });
    changed(); host.querySelector('[data-task-id]:last-child [data-task-field="text"]')?.focus();
  }
  function onInput(event) {
    if (note?.trashed) return;
    if (event.target.matches('[data-task-field],[data-journal-field]')) {
      changed(); refreshProgress();
      const row=event.target.closest('[data-task-id]'),task=read().reminders?.find(task=>task.id===row?.dataset.taskId);
      if(task) row.querySelector('.nt-reminder-summary').innerHTML = `${task.due?`<time>${esc(new Date(task.due).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</time>`:''}${task.flagged?'<span>Flagged</span>':''}${task.priority!=='none'?`<span>${esc(task.priority)} priority</span>`:''}${task.repeat!=='none'?`<span>${esc(task.repeat)}</span>`:''}`;
    }
    const block = event.target.closest('[data-notebook-progress]');
    if (block && event.target.dataset.progressField) {
      const config = normalizeProgress(JSON.parse(block.dataset.notebookProgress)); config[event.target.dataset.progressField] = event.target.value;
      block.dataset.notebookProgress = JSON.stringify(normalizeProgress(config)); changed(); refreshProgress();
    }
  }
  function onClick(event) {
    const row = event.target.closest('[data-task-id]');
    if (event.target.closest('[data-task-add]')) addReminder();
    else if (event.target.closest('[data-task-options]')) { const details = row.querySelector('.nt-reminder-details'); details.hidden=!details.hidden; row.querySelector('[data-task-options]').setAttribute('aria-expanded',String(!details.hidden)); }
    else if (event.target.closest('[data-task-remove]')) { row.remove(); changed(); refreshProgress(); }
    else if (event.target.matches('[data-task-field="completed"]')) { row.classList.toggle('is-completed',event.target.checked); flush(); }
    else if (event.target.closest('[data-journal-prompt]')) openMenuFromButton(event.target.closest('[data-journal-prompt]'),{label:'Writing prompts',items:JOURNAL_PROMPTS.map(prompt=>({label:prompt,action:()=>insertText(prompt)}))});
  }
  host.addEventListener('input',onInput); host.addEventListener('click',onClick); body.addEventListener('input',onInput);
  return { render, read, refreshProgress, addReminder, dispose(){host.removeEventListener('input',onInput);host.removeEventListener('click',onClick);body.removeEventListener('input',onInput);} };
}
