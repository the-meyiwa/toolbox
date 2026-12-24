import { ASSISTANT_MARK_PATH } from '../lib/assistant-mark.js';
/* ============================================================
   TOOLBOX — Automations

   Recipes that run on their own (on a schedule, once, when Toolbox
   opens, when you come back) or on tap. Each is a trigger and a list
   of steps; every step can use what the one before it produced.

   - Yours: the list, with run, pause and a menu per automation.
   - Describe one in a sentence and the quick lane drafts it.
   - Templates: ready recipes that open in the editor.
   - Activity: every run, step by step.
   - The editor: When (trigger), Do (steps), Test before saving.

   The engine is js/lib/automations.js; this is only the interface.
   ============================================================ */

import {
  loadAutomations, createAutomation, updateAutomation, deleteAutomation,
  duplicateAutomation, runAutomation, runRecipe, sanitizeRecipe, describeTrigger, nextRunOf,
  cronFromPreset, isRunning, TEMPLATES, AUTOMATION_COLORS, AUTOMATION_ICONS,
} from '../lib/automations.js';
import { parseCron, nextRuns, describeCron } from './cron-parser.js';
import { TOOLS } from '../registry/index.js';
import { tbConfirm } from '../lib/dialog.js';
import { showToast } from '../utils.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const pad = (n) => String(n).padStart(2, '0');
const DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------------- glyphs ---------------- */

const G = {
  assistant: ASSISTANT_MARK_PATH,
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  sparkles: '<path d="M12 3l1.7 4.8L18.5 9.5 13.7 11.2 12 16l-1.7-4.8L5.5 9.5l4.8-1.7z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clipboard: '<rect x="6" y="4.5" width="12" height="16" rx="2"/><path d="M9 4.5V3h6v1.5M9 10h6M9 14h4"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 15 18 9"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.8"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.4 2.4-2.2-.5-.5-2.2z"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
  braces: '<path d="M8 4c-2 0-2 1.5-2 3s0 3-2 4c2 1 2 2.5 2 4s0 3 2 3M16 4c2 0 2 1.5 2 3s0 3 2 4c-2 1-2 2.5-2 4s0 3-2 3"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-4 4-10 7"/>',
  hourglass: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
  volume: '<path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  alarm: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M5 3 2 6M19 3l3 3"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
};
const svg = (name, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${G[name] || G.bolt}</svg>`;

/* ---------------- steps ---------------- */

const STEPS = {
  assistant: { label: 'Ask the Assistant', glyph: 'assistant', cat: 'Think', desc: 'Write, summarise, decide or answer anything.' },
  tool: { label: 'Run a tool', glyph: 'wrench', cat: 'Toolbox', desc: 'Any Toolbox tool that takes text: word counter, case converter, JSON formatter…' },
  open: { label: 'Open a tool', glyph: 'open', cat: 'Toolbox', desc: 'A notification that opens a tool when tapped.' },
  note: { label: 'Save a note', glyph: 'note', cat: 'Keep', desc: 'Create a note, or add to one, in Notes.' },
  file: { label: 'Save to Files', glyph: 'file', cat: 'Keep', desc: 'Write or add to a document in Files.' },
  mind: { label: 'Remember in Mind', glyph: 'brain', cat: 'Keep', desc: 'Keep an idea, memory or task in Mind.' },
  calendar: { label: 'Calendar', glyph: 'calendar', cat: 'Time', desc: 'Get today’s events, or add one.' },
  reminder: { label: 'Set a reminder', glyph: 'alarm', cat: 'Time', desc: 'A reminder in the bell some minutes from now.' },
  datetime: { label: 'Date and time', glyph: 'clock', cat: 'Time', desc: 'Today, tomorrow, next week, in any format.' },
  delay: { label: 'Wait', glyph: 'hourglass', cat: 'Time', desc: 'Pause for up to 30 seconds.' },
  compose: { label: 'Write text', glyph: 'pen', cat: 'Text', desc: 'Build a message from earlier results and variables.' },
  transform: { label: 'Change text', glyph: 'type', cat: 'Text', desc: 'Case, trim, replace, count words, strip HTML, shorten.' },
  choose: { label: 'Pick at random', glyph: 'dice', cat: 'Text', desc: 'Choose one line from a list.' },
  calc: { label: 'Calculate', glyph: 'calc', cat: 'Text', desc: 'Arithmetic on numbers from earlier steps.' },
  variable: { label: 'Set a variable', glyph: 'braces', cat: 'Logic', desc: 'Name a value to use in later steps.' },
  condition: { label: 'If', glyph: 'branch', cat: 'Logic', desc: 'Only carry on when a condition holds.' },
  fetch: { label: 'Web request', glyph: 'globe', cat: 'Web', desc: 'Get a web address or API, or send to a webhook.' },
  json: { label: 'Read JSON', glyph: 'code', cat: 'Web', desc: 'Pick one value out of an API’s reply.' },
  clipboard: { label: 'Clipboard', glyph: 'clipboard', cat: 'Device', desc: 'Read what you copied, or copy a result.' },
  notify: { label: 'Notify me', glyph: 'bell', cat: 'Device', desc: 'A notification in the bell (and on the device).' },
  speak: { label: 'Speak', glyph: 'volume', cat: 'Device', desc: 'Read text aloud.' },
  sound: { label: 'Play a sound', glyph: 'bell', cat: 'Device', desc: 'A short chime.' },
};
const CATS = ['Think', 'Toolbox', 'Keep', 'Time', 'Text', 'Logic', 'Web', 'Device'];

const textTools = () => TOOLS.filter(t => !t.external && !t.hidden).map(t => ({ id: t.id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name));

// Fields per step type. show(a) hides fields that do not apply.
const F = {
  assistant: [{ k: 'prompt', l: 'Ask', kind: 'area', ph: 'Summarise {{previous}} in three bullet points.' }],
  tool: [{ k: 'toolId', l: 'Tool', kind: 'tool' }, { k: 'input', l: 'Input', kind: 'area', ph: '{{previous}}' }],
  open: [{ k: 'toolId', l: 'Tool', kind: 'tool' }, { k: 'message', l: 'Message', kind: 'text', ph: 'Tap to open' }],
  note: [{ k: 'mode', l: 'Note', kind: 'seg', opts: [['create', 'New note'], ['append', 'Add to a note']] }, { k: 'title', l: 'Title', kind: 'text', ph: 'Daily log {{today}}' }, { k: 'content', l: 'Text', kind: 'area', ph: '{{previous}}' }],
  file: [{ k: 'mode', l: 'File', kind: 'seg', opts: [['replace', 'Write'], ['append', 'Add to the end']] }, { k: 'folder', l: 'Folder', kind: 'text', ph: '/Home/Automations' }, { k: 'name', l: 'File name', kind: 'text', ph: 'Log {{today}}.md' }, { k: 'content', l: 'Content', kind: 'area', ph: '{{previous}}' }],
  mind: [{ k: 'name', l: 'Name', kind: 'text', ph: 'Idea from {{today}}' }, { k: 'mindType', l: 'Kind', kind: 'select', opts: [['Idea', 'Idea'], ['Memory', 'Memory'], ['Note', 'Note'], ['Task', 'Task'], ['Project', 'Project'], ['Person', 'Person']] }, { k: 'content', l: 'Details', kind: 'area', ph: '{{previous}}' }],
  calendar: [{ k: 'calAction', l: 'Calendar', kind: 'seg', opts: [['today', 'Today’s events'], ['add', 'Add an event']] }, { k: 'title', l: 'Event', kind: 'text', ph: 'Gym', show: a => a.calAction === 'add' }, { k: 'date', l: 'Date', kind: 'text', ph: '{{today}} or 2026-10-10', show: a => a.calAction === 'add' }, { k: 'time', l: 'Time', kind: 'time', show: a => a.calAction === 'add' }, { k: 'duration', l: 'Minutes', kind: 'number', min: 5, max: 720, show: a => a.calAction === 'add' }],
  reminder: [{ k: 'text', l: 'Remind me to', kind: 'text', ph: 'Stretch and drink water' }, { k: 'minutes', l: 'In (minutes)', kind: 'number', min: 1, max: 10080 }],
  datetime: [{ k: 'op', l: 'Date', kind: 'seg', opts: [['format', 'Now'], ['add', 'From now']] }, { k: 'amount', l: 'How many', kind: 'number', min: -3650, max: 3650, show: a => a.op === 'add' }, { k: 'unit', l: 'Unit', kind: 'select', opts: [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days'], ['weeks', 'Weeks'], ['months', 'Months']], show: a => a.op === 'add' }, { k: 'style', l: 'Format', kind: 'select', opts: [['long', 'Saturday, 4 October 2026'], ['date', '4 Oct 2026'], ['iso', '2026-10-04'], ['weekday', 'Saturday'], ['time', '08:30'], ['relative', 'tomorrow']] }],
  delay: [{ k: 'seconds', l: 'Seconds', kind: 'number', min: 1, max: 30 }],
  compose: [{ k: 'text', l: 'Text', kind: 'area', ph: 'Good morning! Today is {{date}}.\n\n{{previous}}' }],
  transform: [{ k: 'op', l: 'Change', kind: 'select', opts: [['trim', 'Trim spaces'], ['uppercase', 'UPPERCASE'], ['lowercase', 'lowercase'], ['titlecase', 'Title Case'], ['sentencecase', 'Sentence case'], ['slug', 'slug-for-links'], ['strip_html', 'Remove HTML'], ['truncate', 'Shorten'], ['first_line', 'First line'], ['words', 'Count words'], ['lines', 'Count lines'], ['length', 'Count characters'], ['replace', 'Find and replace']] }, { k: 'input', l: 'Text', kind: 'text', ph: '{{previous}}' }, { k: 'find', l: 'Find', kind: 'text', show: a => a.op === 'replace' }, { k: 'replaceWith', l: 'Replace with', kind: 'text', show: a => a.op === 'replace' }, { k: 'limit', l: 'Characters', kind: 'number', min: 1, max: 10000, show: a => a.op === 'truncate' }],
  choose: [{ k: 'list', l: 'Options, one per line', kind: 'area', ph: 'Jollof\nSuya\nPounded yam' }],
  calc: [{ k: 'expression', l: 'Expression', kind: 'text', ph: '{{previous}} * 1.075' }],
  variable: [{ k: 'varName', l: 'Name', kind: 'text', ph: 'summary' }, { k: 'value', l: 'Value', kind: 'text', ph: '{{previous}}' }],
  condition: [{ k: 'left', l: 'If', kind: 'text', ph: '{{previous}}' }, { k: 'op', l: '', kind: 'select', opts: [['contains', 'contains'], ['not_contains', 'does not contain'], ['equals', 'is'], ['not_equals', 'is not'], ['starts', 'starts with'], ['ends', 'ends with'], ['greater', 'is more than'], ['less', 'is less than'], ['not_empty', 'is not empty'], ['empty', 'is empty']] }, { k: 'right', l: 'Value', kind: 'text', show: a => !['empty', 'not_empty'].includes(a.op) }, { k: 'ifFalse', l: 'Otherwise', kind: 'seg', opts: [['stop', 'Stop here'], ['skip', 'Skip the next step']] }],
  fetch: [{ k: 'method', l: 'Method', kind: 'seg', opts: [['GET', 'GET'], ['POST', 'POST']] }, { k: 'url', l: 'Address', kind: 'text', ph: 'https://api.example.com/data' }, { k: 'body', l: 'Body', kind: 'area', ph: '{"text": "{{previous}}"}', show: a => a.method === 'POST' }],
  json: [{ k: 'path', l: 'Value at', kind: 'text', ph: 'data.items[0].title' }, { k: 'input', l: 'JSON', kind: 'text', ph: '{{previous}}' }],
  clipboard: [{ k: 'clipAction', l: 'Clipboard', kind: 'seg', opts: [['read', 'Read'], ['copy', 'Copy']] }, { k: 'text', l: 'Text to copy', kind: 'text', ph: '{{previous}}', show: a => a.clipAction !== 'read' }],
  notify: [{ k: 'title', l: 'Title', kind: 'text', ph: 'Done' }, { k: 'message', l: 'Message', kind: 'area', ph: '{{previous}}' }],
  speak: [{ k: 'text', l: 'Say', kind: 'area', ph: '{{previous}}' }],
  sound: [{ k: 'chime', l: 'Sound', kind: 'seg', opts: [['bell', 'Bell'], ['ping', 'Ping'], ['success', 'Success'], ['alert', 'Alert']] }],
};

const DEFAULTS = {
  assistant: { prompt: '' }, tool: { toolId: 'word-counter', input: '{{previous}}' }, open: { toolId: 'calendar', message: '' },
  note: { mode: 'create', title: 'Automation note {{today}}', content: '{{previous}}' }, file: { mode: 'append', folder: '/Home/Automations', name: 'Log.md', content: '{{previous}}' },
  mind: { name: 'Idea from {{today}}', mindType: 'Idea', content: '{{previous}}' }, calendar: { calAction: 'today', title: '', date: '{{today}}', time: '09:00', duration: 30 },
  reminder: { text: '', minutes: 30 }, datetime: { op: 'format', amount: 1, unit: 'days', style: 'long' }, delay: { seconds: 5 },
  compose: { text: '' }, transform: { op: 'trim', input: '{{previous}}', limit: 280 }, choose: { list: '' }, calc: { expression: '{{previous}}' },
  variable: { varName: 'result', value: '{{previous}}' }, condition: { left: '{{previous}}', op: 'contains', right: '', ifFalse: 'stop' },
  fetch: { method: 'GET', url: '', body: '' }, json: { path: '', input: '{{previous}}' }, clipboard: { clipAction: 'read', text: '{{previous}}' },
  notify: { title: '', message: '{{previous}}' }, speak: { text: '{{previous}}' }, sound: { chime: 'bell' },
};

const short = (s, n = 70) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const toolName = (id) => TOOLS.find(t => t.id === id)?.name || id;

/** One line saying what a step does, for the collapsed card and the list. */
function stepSummary(a) {
  switch (a.type) {
    case 'assistant': return a.prompt ? `“${short(a.prompt)}”` : 'Say what to ask';
    case 'tool': return `${toolName(a.toolId)}${a.input && a.input !== '{{previous}}' ? ` with “${short(a.input, 40)}”` : ''}`;
    case 'open': return `Notification that opens ${toolName(a.toolId)}`;
    case 'note': return `${a.mode === 'append' ? 'Add to' : 'New note'} “${short(a.title, 40)}”`;
    case 'file': return `${a.mode === 'append' ? 'Add to' : 'Write'} ${short(`${a.folder || '/Home/Automations'}/${a.name || ''}`, 50)}`;
    case 'mind': return `${a.mindType || 'Idea'}: “${short(a.name, 40)}”`;
    case 'calendar': return a.calAction === 'add' ? `Add “${short(a.title, 30)}” on ${a.date} at ${a.time}` : 'Get today’s events';
    case 'reminder': return `In ${a.minutes} min: ${short(a.text || 'the result', 40)}`;
    case 'datetime': return a.op === 'add' ? `${a.amount} ${a.unit} from now` : 'Now';
    case 'delay': return `${a.seconds} seconds`;
    case 'compose': return a.text ? `“${short(a.text)}”` : 'Write the text';
    case 'transform': return (F.transform[0].opts.find(o => o[0] === a.op) || [, a.op])[1];
    case 'choose': return `One of ${String(a.list || '').split(/\n/).filter(x => x.trim()).length} options`;
    case 'calc': return a.expression || '';
    case 'variable': return `${a.varName} = ${short(a.value, 40)}`;
    case 'condition': return `If ${short(a.left, 24)} ${(F.condition[1].opts.find(o => o[0] === a.op) || [, a.op])[1]} ${['empty', 'not_empty'].includes(a.op) ? '' : `“${short(a.right, 24)}”`}`;
    case 'fetch': return `${a.method || 'GET'} ${short(a.url, 50) || 'an address'}`;
    case 'json': return a.path ? `Value at ${a.path}` : 'Say which value';
    case 'clipboard': return a.clipAction === 'read' ? 'Read what you copied' : 'Copy the result';
    case 'notify': return a.title ? `“${short(a.title, 50)}”` : 'With the result';
    case 'speak': return short(a.text, 50);
    case 'sound': return a.chime || 'bell';
    default: return '';
  }
}

/* ---------------- schedules ---------------- */

const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function presetOf(cron) {
  const p = String(cron || '').trim().split(/\s+/);
  if (p.length !== 5) return { every: 'custom' };
  const [m, h, dom, mon, dow] = p;
  const num = (x) => /^\d+$/.test(x);
  const time = num(h) && num(m) ? `${pad(h)}:${pad(m)}` : '08:00';
  if (/^\*\/\d+$/.test(m) && h === '*' && dom === '*' && mon === '*' && dow === '*') return { every: 'minutes', minutes: Number(m.slice(2)) };
  if (num(m) && h === '*' && dom === '*' && mon === '*' && dow === '*') return { every: 'hour', time: `00:${pad(m)}` };
  if (num(m) && /^\*\/\d+$/.test(h) && dom === '*' && mon === '*' && dow === '*') return { every: 'hours', hours: Number(h.slice(2)), time: `00:${pad(m)}` };
  if (num(m) && num(h) && mon === '*') {
    if (dom === '*' && dow === '*') return { every: 'day', time };
    if (dom === '*' && dow === '1-5') return { every: 'weekday', time };
    if (dom === '*' && /^[0-6](,[0-6])*$/.test(dow)) return { every: 'days', time, days: dow.split(',').map(Number) };
    if (num(dom) && dow === '*') return { every: 'month', time, monthDay: Number(dom) };
  }
  return { every: 'custom' };
}

/* ---------------- the tool ---------------- */

export default {
  render(container) {
    let view = 'yours';          // 'yours' | 'templates' | 'activity'
    let editing = null;          // the draft open in the editor
    let query = '';
    let testing = null;          // AbortController of a test run
    let live = {};               // step index → { state, ms, output, error } during a run
    let openStep = 0;            // which step card is expanded
    let lastField = null;        // where variable chips insert
    let menu = null;

    container.innerHTML = `<div class="au" role="region" aria-label="Automations">
      <div class="au-main"></div>
      <input type="file" class="au-file" accept=".json,application/json" hidden>
    </div>`;
    const root = container.querySelector('.au');
    const main = root.querySelector('.au-main');
    const fileInput = root.querySelector('.au-file');

    /* ----- home: bar, describe, views ----- */

    function paint() {
      closeMenu();
      if (editing) { paintEditor(); return; }
      const list = loadAutomations();
      main.innerHTML = `
        <div class="au-bar">
          <div class="au-tabs" role="tablist" aria-label="Automations">
            ${[['yours', 'Yours', list.length], ['templates', 'Templates'], ['activity', 'Activity']].map(([id, label, n]) => `<button type="button" role="tab" class="au-tab${view === id ? ' is-on' : ''}" aria-selected="${view === id}" data-view="${id}">${label}${n ? `<span class="au-count">${n}</span>` : ''}</button>`).join('')}
          </div>
          <div class="au-bar-end">
            <button type="button" class="au-icon-btn" data-act="home-menu" aria-label="More" title="Import and export">${svg('more')}</button>
            <button type="button" class="au-btn is-ink" data-act="new">${svg('plus', 16)}<span>New</span></button>
          </div>
        </div>
        <form class="au-describe" data-form="describe">
          <span class="au-describe-ico">${svg('assistant', 18)}</span>
          <input name="q" autocomplete="off" maxlength="400" placeholder="Describe one: “every weekday at 8, list today’s events and notify me”" aria-label="Describe an automation">
          <button type="submit" class="au-describe-go" aria-label="Draft it">${svg('arrow', 17)}</button>
        </form>
        <div class="au-view"></div>`;
      const host = main.querySelector('.au-view');
      if (view === 'templates') paintTemplates(host);
      else if (view === 'activity') paintActivity(host, list);
      else paintYours(host, list);
    }

    function paintYours(host, list) {
      const q = query.trim().toLowerCase();
      const shown = q ? list.filter(a => `${a.name} ${a.description} ${a.actions.map(s => STEPS[s.type]?.label).join(' ')}`.toLowerCase().includes(q)) : list;
      if (!list.length) {
        host.innerHTML = `<div class="au-empty">
          <span class="au-empty-ico">${svg('bolt', 26)}</span>
          <h3>Nothing automated yet</h3>
          <p>Describe one above, start from a template, or build it step by step. Automations run while Toolbox is open in a tab.</p>
          <div class="au-starters">${TEMPLATES.slice(0, 3).map((t) => `<button type="button" class="au-starter" data-template="${TEMPLATES.indexOf(t)}"><span class="au-glyph c-${esc(t.color)}">${svg(t.icon, 16)}</span><span><strong>${esc(t.name)}</strong><em>${esc(describeTrigger(t.trigger))}</em></span></button>`).join('')}</div>
          <button type="button" class="au-link" data-view="templates">See all templates</button>
        </div>`;
        return;
      }
      host.innerHTML = `
        ${list.length > 5 ? `<label class="au-search">${svg('search', 16)}<input type="search" data-input="search" placeholder="Search your automations" value="${esc(query)}"></label>` : ''}
        <ul class="au-list" role="list">${shown.map(rowHtml).join('') || '<li class="au-none">No automation matches.</li>'}</ul>
        ${notifyHint()}`;
    }

    function rowHtml(a) {
      const next = nextRunOf(a);
      const last = a.log?.[0];
      const busy = isRunning(a.id);
      const status = !a.enabled ? 'Paused' : next ? `Next ${when(next)}` : a.trigger.type === 'manual' ? 'On tap' : describeTrigger(a.trigger);
      return `<li class="au-row${a.enabled ? '' : ' is-off'}${busy ? ' is-busy' : ''}" data-id="${esc(a.id)}">
        <button type="button" class="au-row-open" data-act="edit" aria-label="Edit ${esc(a.name)}">
          <span class="au-glyph c-${esc(a.color)}">${svg(a.icon, 18)}</span>
          <span class="au-row-text">
            <strong>${esc(a.name)}</strong>
            <span class="au-row-when">${esc(a.trigger.type === 'manual' ? 'On tap' : describeTrigger(a.trigger))}${a.enabled && next ? ` · ${esc(status)}` : !a.enabled ? ' · Paused' : ''}</span>
            <span class="au-row-steps" aria-label="${a.actions.length} steps">${a.actions.slice(0, 8).map(s => `<i title="${esc(STEPS[s.type]?.label || s.type)}">${svg(STEPS[s.type]?.glyph, 13)}</i>`).join('')}${a.actions.length > 8 ? `<i class="au-more-steps">+${a.actions.length - 8}</i>` : ''}</span>
          </span>
        </button>
        ${last ? `<span class="au-last ${last.ok ? 'is-ok' : 'is-fail'}" title="${esc(`${last.ok ? 'Last run worked' : 'Last run failed'} · ${ago(last.at)}${last.ok ? '' : `: ${last.summary}`}`)}"></span>` : ''}
        <button type="button" class="au-run" data-act="run" aria-label="Run ${esc(a.name)} now" title="Run now"${busy ? ' disabled' : ''}>${busy ? '<span class="au-spin"></span>' : svg('play', 15)}</button>
        <label class="au-switch" title="${a.enabled ? 'On' : 'Paused'}"><input type="checkbox" data-act="toggle" ${a.enabled ? 'checked' : ''} aria-label="${esc(a.name)} on"><span></span></label>
        <button type="button" class="au-icon-btn" data-act="row-menu" aria-label="More for ${esc(a.name)}">${svg('more')}</button>
      </li>`;
    }

    function notifyHint() {
      const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
      return `<p class="au-foot-note">Automations run while Toolbox is open in a tab; results arrive in the bell.${perm === 'default' ? ' <button type="button" class="au-link" data-act="allow-alerts">Also show device notifications</button>' : ''}</p>`;
    }

    function paintTemplates(host) {
      host.innerHTML = `<div class="au-templates">${TEMPLATES.map((t, i) => `
        <button type="button" class="au-tpl" data-template="${i}">
          <span class="au-glyph c-${esc(t.color)}">${svg(t.icon, 18)}</span>
          <strong>${esc(t.name)}</strong>
          <span class="au-tpl-desc">${esc(t.description)}</span>
          <span class="au-tpl-foot"><span>${esc(describeTrigger(t.trigger))}</span><span class="au-row-steps">${t.actions.map(s => `<i>${svg(STEPS[s.type]?.glyph, 12)}</i>`).join('')}</span></span>
        </button>`).join('')}</div>`;
    }

    function paintActivity(host, list) {
      const runs = list.flatMap(a => (a.log || []).map((e, i) => ({ ...e, a, key: `${a.id}:${i}` }))).sort((x, y) => y.at - x.at).slice(0, 80);
      if (!runs.length) { host.innerHTML = `<div class="au-empty is-small"><span class="au-empty-ico">${svg('history', 22)}</span><h3>No runs yet</h3><p>Each run shows here with what every step did.</p></div>`; return; }
      host.innerHTML = `<div class="au-activity-head"><span>${runs.length} recent run${runs.length === 1 ? '' : 's'}</span><button type="button" class="au-link" data-act="clear-activity">Clear</button></div>
        <ul class="au-runs" role="list">${runs.map(r => `
          <li><details class="au-runrow ${r.ok ? 'is-ok' : 'is-fail'}">
            <summary><span class="au-glyph is-sm c-${esc(r.a.color)}">${svg(r.a.icon, 14)}</span><span class="au-run-text"><strong>${esc(r.a.name)}</strong><em>${esc(short(r.summary, 90))}</em></span><span class="au-run-meta">${esc(ago(r.at))}<span class="au-last ${r.ok ? 'is-ok' : 'is-fail'}"></span></span></summary>
            <ol class="au-run-steps">${(r.steps || []).map(st => `<li class="${st.ok ? (st.skipped ? 'is-skip' : '') : 'is-fail'}"><span class="au-rs-ico">${svg(STEPS[st.type]?.glyph, 13)}</span><span class="au-rs-name">${esc(STEPS[st.type]?.label || st.type)}</span><span class="au-rs-out">${esc(st.error || st.output || 'Done')}</span><span class="au-rs-ms">${st.ms ? `${st.ms < 1000 ? `${st.ms} ms` : `${(st.ms / 1000).toFixed(1)} s`}` : ''}</span></li>`).join('')}</ol>
            <p class="au-run-why">${esc(r.reason === 'manual' ? 'Run by you' : r.reason === 'opened' ? 'Ran when Toolbox opened' : r.reason === 'came back' ? 'Ran when you came back' : r.reason === 'caught up' ? 'Ran late (Toolbox was closed at the time)' : 'Ran on schedule')} · ${esc(new Date(r.at).toLocaleString())}</p>
          </details></li>`).join('')}</ul>`;
    }

    /* ----- editor ----- */

    function openEditor(source = null, { fresh = false } = {}) {
      const base = source || { name: '', icon: 'bolt', color: 'indigo', trigger: { type: 'manual' }, actions: [] };
      const trig = { ...(base.trigger || { type: 'manual' }) };
      editing = {
        id: fresh ? null : (source?.id || null),
        name: base.name || '',
        description: base.description || '',
        icon: AUTOMATION_ICONS.includes(base.icon) ? base.icon : 'bolt',
        color: AUTOMATION_COLORS.includes(base.color) ? base.color : 'indigo',
        enabled: base.enabled !== false,
        trigger: trig,
        preset: { every: 'day', time: '08:00', days: [1, 2, 3, 4, 5], monthDay: 1, minutes: 30, hours: 2, ...(trig.type === 'cron' ? presetOf(trig.cron) : {}) },
        actions: (base.actions || []).map(a => ({ ...DEFAULTS[a.type], ...a })),
        dirty: false,
      };
      live = {};
      openStep = editing.actions.length ? -1 : 0;
      paint();
      root.scrollIntoView?.({ block: 'start' });
    }

    function cronOf() {
      return editing.preset.every === 'custom' ? (editing.trigger.cron || '') : cronFromPreset(editing.preset);
    }
    function triggerOut() {
      const t = editing.trigger;
      if (t.type === 'cron') return { type: 'cron', cron: cronOf() };
      if (t.type === 'once') return { type: 'once', at: t.at };
      if (t.type === 'return') return { type: 'return', awayMinutes: t.awayMinutes || 60 };
      return { type: t.type };
    }
    function schedulePreview() {
      const t = editing.trigger;
      if (t.type === 'manual') return 'Runs when you tap Run (here, or from the Assistant).';
      if (t.type === 'app-open') return 'Runs when you open Toolbox (at most every 10 minutes).';
      if (t.type === 'return') return describeTrigger(triggerOut());
      if (t.type === 'once') { const at = Date.parse(t.at); return Number.isFinite(at) ? (at < Date.now() ? 'That time has passed.' : `Runs once, ${when(at)}.`) : 'Pick a date and time.'; }
      try {
        const cron = cronOf();
        const s = parseCron(cron);
        return `${describeCron(s, cron)}. Next: ${nextRuns(s, new Date(), 3).map(d => when(d.getTime())).join(' · ')}`;
      } catch (err) { return err.message; }
    }

    function fieldHtml(a, i, f) {
      if (f.show && !f.show(a)) return '';
      const id = `au-f-${i}-${f.k}`;
      const v = a[f.k] ?? '';
      const lab = f.l ? `<label class="au-flabel" for="${id}">${esc(f.l)}</label>` : '';
      const data = `data-step="${i}" data-key="${f.k}"`;
      if (f.kind === 'area') return `<div class="au-field">${lab}<textarea id="${id}" ${data} rows="3" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea></div>`;
      if (f.kind === 'select') return `<div class="au-field${f.l ? '' : ' is-bare'}">${lab}<select id="${id}" ${data}>${f.opts.map(([val, l]) => `<option value="${esc(val)}"${String(v) === val ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
      if (f.kind === 'seg') return `<div class="au-field">${lab}<div class="au-seg" role="radiogroup">${f.opts.map(([val, l]) => `<button type="button" role="radio" aria-checked="${String(v) === val}" class="${String(v) === val ? 'is-on' : ''}" ${data} data-value="${esc(val)}">${esc(l)}</button>`).join('')}</div></div>`;
      if (f.kind === 'tool') return `<div class="au-field">${lab}<select id="${id}" ${data}>${textTools().map(t => `<option value="${esc(t.id)}"${v === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>`;
      if (f.kind === 'number') return `<div class="au-field is-narrow">${lab}<input id="${id}" ${data} type="number" inputmode="numeric" min="${f.min ?? ''}" max="${f.max ?? ''}" value="${esc(v)}"></div>`;
      if (f.kind === 'time') return `<div class="au-field is-narrow">${lab}<input id="${id}" ${data} type="time" value="${esc(v)}"></div>`;
      return `<div class="au-field">${lab}<input id="${id}" ${data} type="text" autocomplete="off" spellcheck="false" placeholder="${esc(f.ph || '')}" value="${esc(v)}"></div>`;
    }

    function varChips(i) {
      const vars = ['previous', 'today', 'date', 'weekday', 'now'];
      if (editing.actions.some(a => a.type === 'clipboard' && a.clipAction === 'read') || true) vars.push('clipboard');
      for (let j = 0; j < i; j++) if (editing.actions[j].type === 'variable' && editing.actions[j].varName) vars.push(`vars.${editing.actions[j].varName}`);
      return `<div class="au-vars" aria-label="Insert a value"><span>Insert</span>${[...new Set(vars)].map(v => `<button type="button" class="au-var" data-var="{{${esc(v)}}}" title="${v === 'previous' ? 'What the step before produced' : ''}">${esc(v === 'previous' ? 'previous result' : v.replace('vars.', ''))}</button>`).join('')}</div>`;
    }

    function stepHtml(a, i) {
      const meta = STEPS[a.type] || { label: a.type, glyph: 'bolt' };
      const st = live[i];
      const isOpen = openStep === i;
      const state = st ? (st.state === 'running' ? 'is-running' : st.ok === false ? 'is-fail' : st.skipped ? 'is-skip' : 'is-done') : '';
      return `<li class="au-step${isOpen ? ' is-open' : ''}${a.disabled ? ' is-disabled' : ''} ${state}" data-i="${i}">
        <div class="au-step-head">
          <span class="au-step-num" aria-hidden="true">${st?.state === 'running' ? '<span class="au-spin"></span>' : i + 1}</span>
          <button type="button" class="au-step-toggle" data-act="step-open" aria-expanded="${isOpen}">
            <span class="au-step-ico">${svg(meta.glyph, 17)}</span>
            <span class="au-step-text"><strong>${esc(meta.label)}</strong><em>${esc(stepSummary(a))}</em></span>
          </button>
          <span class="au-step-tools">
            <button type="button" class="au-icon-btn is-sm" data-act="step-up" aria-label="Move up"${i === 0 ? ' disabled' : ''}>${svg('up', 15)}</button>
            <button type="button" class="au-icon-btn is-sm" data-act="step-down" aria-label="Move down"${i === editing.actions.length - 1 ? ' disabled' : ''}>${svg('down', 15)}</button>
            <button type="button" class="au-icon-btn is-sm" data-act="step-menu" aria-label="More for this step">${svg('more', 15)}</button>
          </span>
        </div>
        ${isOpen ? `<div class="au-step-body">${(F[a.type] || []).map(f => fieldHtml(a, i, f)).join('')}${(F[a.type] || []).some(f => ['text', 'area'].includes(f.kind)) ? varChips(i) : ''}</div>` : ''}
        ${st && st.state !== 'running' ? `<div class="au-step-out ${st.ok === false ? 'is-fail' : ''}"><span>${st.ok === false ? 'Failed' : st.skipped ? 'Skipped' : 'Result'}${st.ms ? ` · ${st.ms < 1000 ? `${st.ms} ms` : `${(st.ms / 1000).toFixed(1)} s`}` : ''}</span><pre>${esc(st.error || st.output || '(nothing)')}</pre></div>` : ''}
      </li>`;
    }

    function paintEditor() {
      const e = editing;
      const t = e.trigger, p = e.preset;
      const onceValue = t.type === 'once' && t.at ? (() => { const d = new Date(typeof t.at === 'number' ? t.at : Date.parse(t.at)); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; })() : '';
      const TRIG = [['manual', 'On tap'], ['cron', 'Schedule'], ['once', 'Once'], ['app-open', 'Toolbox opens'], ['return', 'I come back']];
      const EVERY = [['day', 'Every day'], ['weekday', 'Weekdays'], ['days', 'Chosen days'], ['month', 'Monthly'], ['hour', 'Hourly'], ['hours', 'Every few hours'], ['minutes', 'Every few minutes'], ['custom', 'Cron']];
      main.innerHTML = `<div class="au-ed">
        <header class="au-ed-head">
          <button type="button" class="au-icon-btn" data-act="back" aria-label="Back to automations">${svg('back')}</button>
          <button type="button" class="au-glyph is-btn c-${esc(e.color)}" data-act="look" aria-label="Icon and colour" title="Icon and colour">${svg(e.icon, 19)}</button>
          <input class="au-ed-name" data-input="name" value="${esc(e.name)}" placeholder="Name this automation" maxlength="120" aria-label="Name">
          <div class="au-ed-actions">
            ${testing ? `<button type="button" class="au-btn" data-act="stop-test">${svg('stop', 14)}<span>Stop</span></button>` : `<button type="button" class="au-btn" data-act="test"${e.actions.length ? '' : ' disabled'}>${svg('play', 14)}<span>Test</span></button>`}
            <button type="button" class="au-btn is-ink" data-act="save">${e.id ? 'Save' : 'Create'}</button>
          </div>
        </header>
        <p class="au-ed-error" role="alert" hidden></p>

        <section class="au-sec">
          <h3 class="au-sec-title">When</h3>
          <div class="au-chips" role="radiogroup" aria-label="When it runs">${TRIG.map(([v, l]) => `<button type="button" role="radio" aria-checked="${t.type === v}" class="au-chip${t.type === v ? ' is-on' : ''}" data-trigger="${v}">${l}</button>`).join('')}</div>
          ${t.type === 'cron' ? `
            <div class="au-chips is-sub">${EVERY.map(([v, l]) => `<button type="button" class="au-chip is-sm${p.every === v ? ' is-on' : ''}" data-every="${v}">${l}</button>`).join('')}</div>
            <div class="au-sched">
              ${p.every === 'days' ? `<div class="au-days" role="group" aria-label="Days">${DAY_SHORT.map((d, i) => `<button type="button" class="au-day${(p.days || []).includes(i) ? ' is-on' : ''}" data-day="${i}" aria-pressed="${(p.days || []).includes(i)}" aria-label="${DAY_NAMES[i]}">${d}</button>`).join('')}</div>` : ''}
              ${['day', 'weekday', 'days', 'month'].includes(p.every) ? `<label class="au-field is-narrow"><span class="au-flabel">At</span><input type="time" data-preset="time" value="${esc(p.time)}"></label>` : ''}
              ${p.every === 'month' ? `<label class="au-field is-narrow"><span class="au-flabel">Day of month</span><input type="number" min="1" max="28" data-preset="monthDay" value="${esc(p.monthDay)}"></label>` : ''}
              ${p.every === 'minutes' ? `<label class="au-field is-narrow"><span class="au-flabel">Every (minutes)</span><input type="number" min="5" max="59" data-preset="minutes" value="${esc(p.minutes)}"></label>` : ''}
              ${p.every === 'hours' ? `<label class="au-field is-narrow"><span class="au-flabel">Every (hours)</span><input type="number" min="2" max="12" data-preset="hours" value="${esc(p.hours)}"></label>` : ''}
              ${p.every === 'custom' ? `<label class="au-field"><span class="au-flabel">Cron (minute hour day month weekday)</span><input type="text" class="is-mono" data-input="cron" spellcheck="false" placeholder="0 8 * * 1-5" value="${esc(t.cron || '')}"></label>` : ''}
            </div>` : ''}
          ${t.type === 'once' ? `<div class="au-sched"><label class="au-field is-narrow"><span class="au-flabel">On</span><input type="datetime-local" data-input="at" value="${esc(onceValue)}"></label></div>` : ''}
          ${t.type === 'return' ? `<div class="au-sched"><label class="au-field is-narrow"><span class="au-flabel">After being away for</span><select data-input="away">${[[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']].map(([v, l]) => `<option value="${v}"${Number(t.awayMinutes || 60) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>` : ''}
          <p class="au-sched-preview">${svg('clock', 14)}<span>${esc(schedulePreview())}</span></p>
        </section>

        <section class="au-sec">
          <h3 class="au-sec-title">Do</h3>
          ${e.actions.length ? `<ol class="au-flow">${e.actions.map(stepHtml).join('')}</ol>` : '<p class="au-flow-empty">Add the first step. Each step can use what the one before it produced.</p>'}
          <button type="button" class="au-add" data-act="add-step">${svg('plus', 16)}<span>Add a step</span></button>
        </section>

        <section class="au-sec is-quiet">
          <label class="au-field"><span class="au-flabel">Note (optional)</span><input data-input="description" maxlength="240" placeholder="What it is for" value="${esc(e.description)}"></label>
          ${e.id ? `<div class="au-ed-danger"><button type="button" class="au-link" data-act="duplicate-open">Duplicate</button><button type="button" class="au-link" data-act="export-open">Export</button><button type="button" class="au-link is-danger" data-act="delete-open">Delete</button></div>` : ''}
        </section>
      </div>`;
    }

    function showError(msg) {
      const el = main.querySelector('.au-ed-error');
      if (!el) { showToast(msg, 'error', 4500); return; }
      el.textContent = msg; el.hidden = !msg;
      if (msg) el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }

    function draftRecipe() {
      return { name: editing.name.trim() || 'Untitled automation', description: editing.description, icon: editing.icon, color: editing.color, trigger: triggerOut(), actions: editing.actions.map(a => ({ ...a })), enabled: editing.enabled };
    }

    function save() {
      const d = draftRecipe();
      if (!d.actions.length) { showError('Add at least one step.'); return; }
      try {
        const auto = editing.id ? updateAutomation(editing.id, d) : createAutomation(d);
        showToast(editing.id ? 'Saved.' : `“${auto.name}” is ready.`, 'success');
        editing = null; view = 'yours'; live = {};
        paint();
      } catch (err) { showError(err.message); }
    }

    async function test() {
      const recipe = sanitizeRecipe(draftRecipe());
      if (!recipe.actions.length) { showError('Each step needs its details filled in.'); return; }
      testing = new AbortController();
      live = {};
      showError('');
      paint();
      try {
        const entry = await runRecipe(recipe, {
          reason: 'test',
          signal: testing.signal,
          onStepStart: (i) => { live[i] = { state: 'running' }; if (editing) paintFlowOnly(); },
          onStepComplete: (i, a, r) => { live[i] = { state: 'done', ...r }; if (editing) paintFlowOnly(); },
        });
        if (editing) showToast(entry.ok ? 'Test finished: every step worked.' : `Test stopped: ${entry.steps.at(-1)?.error || 'a step failed'}`, entry.ok ? 'success' : 'error', 4500);
      } catch (err) { showError(err.message); }
      testing = null;
      if (editing) paint();
    }

    // During a test only the steps change: repaint them without losing focus elsewhere.
    function paintFlowOnly() {
      const flow = main.querySelector('.au-flow');
      if (!flow) return;
      flow.innerHTML = editing.actions.map(stepHtml).join('');
    }

    /* ----- describe in words ----- */

    const DESCRIBE_SYSTEM = `You turn a request into a Toolbox automation. Reply with JSON only:
{"name":"short name","icon":"one of ${AUTOMATION_ICONS.join(', ')}","color":"one of ${AUTOMATION_COLORS.join(', ')}","trigger":{...},"actions":[...]}
trigger: {"type":"manual"} | {"type":"cron","cron":"m h dom mon dow"} (local time) | {"type":"once","at":"ISO date-time"} | {"type":"app-open"} | {"type":"return","awayMinutes":60}.
actions run in order; text fields may use {{previous}} (the step before's output), {{today}}, {{date}}, {{weekday}}, {{now}}, {{clipboard}}, {{vars.name}}.
Step types and fields:
assistant {prompt} · tool {toolId, input} (toolIds: word-counter, case-converter, json-formatter, text-summarizer, translator, password-generator) · open {toolId, message} · note {title, content, mode create|append} · file {folder, name, content, mode replace|append} · mind {name, content, mindType Idea|Memory|Note|Task|Project|Person} · calendar {calAction today|add, title, date, time, duration} · reminder {text, minutes} · datetime {op format|add, amount, unit, style long|date|iso|weekday|time|relative} · delay {seconds 1-30} · compose {text} · transform {op trim|uppercase|lowercase|titlecase|sentencecase|slug|strip_html|truncate|first_line|words|lines|length|replace, input, find, replaceWith} · choose {list (one option per line)} · calc {expression} · variable {varName, value} · condition {left, op contains|not_contains|equals|not_equals|starts|ends|greater|less|empty|not_empty, right, ifFalse stop|skip} · fetch {url, method GET|POST, body} · json {path} · clipboard {clipAction read|copy, text} · notify {title, message} · speak {text} · sound {chime bell|ping|success|alert}.
Keep it as short as the request allows; end with notify when the person should see a result. Steps that ask the Assistant cannot run more often than hourly.`;

    async function describe(text, form) {
      const q = String(text || '').trim();
      if (!q) return;
      const btn = form.querySelector('.au-describe-go');
      form.classList.add('is-busy');
      btn.disabled = true;
      try {
        const { gatewayTurn } = await import('../lib/model-gateway.js');
        const res = await gatewayTurn({ messages: [{ role: 'system', content: DESCRIBE_SYSTEM }, { role: 'user', content: `Today is ${new Date().toString()}.\nRequest: ${q}` }], mode: 'quick' });
        const raw = String(res?.text || '');
        const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
        const draft = sanitizeRecipe(json);
        if (!draft.actions.length) throw new Error('empty');
        openEditor({ ...draft, id: null }, { fresh: true });
        showToast('Drafted. Check it, test it, then create it.', 'success');
      } catch (err) {
        showToast(/sign in|401|auth/i.test(err?.message || '') ? 'Sign in to draft automations from a description.' : 'Could not draft that one. Try saying when it runs and what it should do, or build it step by step.', 'error', 5000);
      } finally {
        if (form.isConnected) { form.classList.remove('is-busy'); btn.disabled = false; }
      }
    }

    /* ----- menus and sheets ----- */

    function closeMenu() { menu?.remove(); menu = null; }
    function openMenu(anchor, items) {
      closeMenu();
      menu = document.createElement('div');
      menu.className = 'au-menu';
      menu.setAttribute('role', 'menu');
      menu.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button type="button" role="menuitem" data-mi="${i}" class="${it.danger ? 'is-danger' : ''}">${it.glyph ? svg(it.glyph, 16) : ''}<span>${esc(it.label)}</span></button>`).join('');
      document.body.appendChild(menu);
      const r = anchor.getBoundingClientRect();
      const w = menu.offsetWidth, h = menu.offsetHeight;
      menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`;
      menu.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
      menu.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-mi]');
        if (!b) return;
        const it = items[Number(b.dataset.mi)];
        closeMenu();
        it.run();
      });
      requestAnimationFrame(() => menu?.classList.add('is-in'));
      menu.querySelector('button')?.focus({ preventScroll: true });
    }

    function openSheet(html, onClick) {
      closeMenu();
      const sheet = document.createElement('div');
      sheet.className = 'au-sheet';
      sheet.innerHTML = `<div class="au-sheet-scrim" data-close></div><div class="au-sheet-card" role="dialog" aria-modal="true">${html}</div>`;
      document.body.appendChild(sheet);
      requestAnimationFrame(() => sheet.classList.add('is-in'));
      const close = () => { sheet.classList.remove('is-in'); setTimeout(() => sheet.remove(), 200); document.removeEventListener('keydown', onKey, true); };
      const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); } };
      document.addEventListener('keydown', onKey, true);
      sheet.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) { close(); return; } onClick(ev, close, sheet); });
      return sheet;
    }

    function openPicker(at) {
      const html = (q = '') => {
        const k = q.trim().toLowerCase();
        return CATS.map(cat => {
          const items = Object.entries(STEPS).filter(([, m]) => m.cat === cat && (!k || `${m.label} ${m.desc}`.toLowerCase().includes(k)));
          if (!items.length) return '';
          return `<p class="au-pick-cat">${cat}</p>${items.map(([type, m]) => `<button type="button" class="au-pick" data-type="${type}"><span class="au-step-ico">${svg(m.glyph, 17)}</span><span><strong>${esc(m.label)}</strong><em>${esc(m.desc)}</em></span></button>`).join('')}`;
        }).join('') || '<p class="au-none">No step matches.</p>';
      };
      const sheet = openSheet(`<div class="au-sheet-head"><h3>Add a step</h3><button type="button" class="au-icon-btn" data-close aria-label="Close">${svg('x')}</button></div>
        <label class="au-search">${svg('search', 16)}<input type="search" placeholder="Search steps" data-pick-search></label>
        <div class="au-pick-list">${html()}</div>`, (ev, close) => {
        const b = ev.target.closest('[data-type]');
        if (!b) return;
        const type = b.dataset.type;
        editing.actions.splice(at, 0, { type, ...structuredClone(DEFAULTS[type] || {}) });
        openStep = at;
        live = {};
        close();
        paint();
        main.querySelector(`.au-step[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        main.querySelector(`.au-step[data-i="${at}"] .au-step-body :is(input,textarea,select)`)?.focus({ preventScroll: true });
      });
      const input = sheet.querySelector('[data-pick-search]');
      input.addEventListener('input', () => { sheet.querySelector('.au-pick-list').innerHTML = html(input.value); });
      setTimeout(() => input.focus(), 60);
    }

    function openLook() {
      const body = () => `<div class="au-sheet-head"><h3>Icon and colour</h3><button type="button" class="au-icon-btn" data-close aria-label="Done">${svg('x')}</button></div>
        <div class="au-look-colors">${AUTOMATION_COLORS.map(c => `<button type="button" class="au-swatch c-${c}${editing.color === c ? ' is-on' : ''}" data-color="${c}" aria-label="${c}"></button>`).join('')}</div>
        <div class="au-look-icons">${AUTOMATION_ICONS.map(ic => `<button type="button" class="au-glyph is-btn c-${esc(editing.color)}${editing.icon === ic ? ' is-on' : ''}" data-icon="${ic}" aria-label="${ic}">${svg(ic, 18)}</button>`).join('')}</div>`;
      openSheet(body(), (ev, close, sheet) => {
        const c = ev.target.closest('[data-color]'), ic = ev.target.closest('[data-icon]');
        if (c) editing.color = c.dataset.color;
        if (ic) editing.icon = ic.dataset.icon;
        if (c || ic) { sheet.querySelector('.au-sheet-card').innerHTML = body(); paint(); }
      });
    }

    /* ----- import / export ----- */

    function download(name, data) {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    const portable = (a) => ({ name: a.name, description: a.description, icon: a.icon, color: a.color, trigger: a.trigger, actions: a.actions, enabled: a.enabled });
    const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'automation';

    async function importFile(file) {
      try {
        const data = JSON.parse(await file.text());
        const items = Array.isArray(data) ? data : Array.isArray(data?.automations) ? data.automations : [data];
        let added = 0;
        for (const it of items) { try { createAutomation(portable(it)); added++; } catch { /* skip a bad one */ } }
        showToast(added ? `Imported ${added} automation${added === 1 ? '' : 's'}.` : 'Nothing in that file could be imported.', added ? 'success' : 'error');
        view = 'yours'; paint();
      } catch { showToast('That is not an automations file.', 'error'); }
    }

    /* ----- events ----- */

    const autoOf = (el) => loadAutomations().find(a => a.id === el.closest('[data-id]')?.dataset.id);

    async function runOne(a) {
      if (!a) return;
      const p = runAutomation(a.id, { reason: 'manual' });
      paint();
      const entry = await p.catch(err => ({ ok: false, summary: err.message }));
      // A recipe that ends by notifying has already said its result; failures arrive in the bell too.
      const notified = a.actions.some(s => !s.disabled && (s.type === 'notify' || s.type === 'open'));
      if (entry.ok && !notified) showToast(`${a.name}: ${short(entry.summary, 90)}`, 'success', 4500);
      else if (!entry.ok && entry.summary === 'Already running.') showToast(`${a.name} is already running.`, 'info');
      if (!editing) paint();
    }

    async function remove(a) {
      if (!a) return false;
      const ok = await tbConfirm(`“${a.name}” and its history will be deleted.`, { title: 'Delete this automation?', confirmText: 'Delete', destructive: true });
      if (!ok) return false;
      deleteAutomation(a.id);
      showToast('Deleted.', 'info');
      return true;
    }

    function onClick(ev) {
      const t = ev.target;
      const viewBtn = t.closest('[data-view]');
      if (viewBtn && !editing) { view = viewBtn.dataset.view; paint(); return; }
      const tpl = t.closest('[data-template]');
      if (tpl) { openEditor(TEMPLATES[Number(tpl.dataset.template)], { fresh: true }); return; }
      const chip = t.closest('.au-var');
      if (chip) { insertVar(chip.dataset.var); return; }
      if (editing) {
        const trig = t.closest('[data-trigger]');
        if (trig) {
          const type = trig.dataset.trigger;
          editing.trigger = type === 'cron' ? { type, cron: editing.trigger.cron || '' } : type === 'once' ? { type, at: editing.trigger.at || new Date(Date.now() + 3600_000).toISOString() } : type === 'return' ? { type, awayMinutes: editing.trigger.awayMinutes || 60 } : { type };
          paint(); return;
        }
        const ev2 = t.closest('[data-every]');
        if (ev2) { editing.preset.every = ev2.dataset.every; if (ev2.dataset.every === 'custom' && !editing.trigger.cron) editing.trigger.cron = cronFromPreset({ ...editing.preset, every: 'weekday' }); paint(); return; }
        const day = t.closest('[data-day]');
        if (day) { const d = Number(day.dataset.day); const set = new Set(editing.preset.days || []); set.has(d) ? set.delete(d) : set.add(d); editing.preset.days = [...set]; paint(); return; }
        const seg = t.closest('.au-seg [data-value]');
        if (seg) { editing.actions[Number(seg.dataset.step)][seg.dataset.key] = seg.dataset.value; paint(); return; }
      }
      const act = t.closest('[data-act]')?.dataset.act;
      if (!act) return;
      const stepEl = t.closest('.au-step');
      const i = stepEl ? Number(stepEl.dataset.i) : -1;
      switch (act) {
        case 'new': openEditor(null); break;
        case 'edit': { const a = autoOf(t); if (a) openEditor(a); break; }
        case 'run': runOne(autoOf(t)); break;
        case 'row-menu': {
          const a = autoOf(t);
          if (!a) break;
          openMenu(t.closest('[data-act]'), [
            { label: 'Edit', glyph: 'pen', run: () => openEditor(a) },
            { label: 'Duplicate', glyph: 'copy', run: () => { try { duplicateAutomation(a.id); paint(); } catch (err) { showToast(err.message, 'error'); } } },
            { label: 'Export', glyph: 'download', run: () => download(`${slug(a.name)}.automation.json`, portable(a)) },
            '-',
            { label: 'Delete', glyph: 'trash', danger: true, run: async () => { if (await remove(a)) paint(); } },
          ]);
          break;
        }
        case 'home-menu': openMenu(t.closest('[data-act]'), [
          { label: 'Import from a file', glyph: 'upload', run: () => fileInput.click() },
          { label: 'Export all', glyph: 'download', run: () => { const list = loadAutomations(); if (!list.length) { showToast('Nothing to export yet.', 'info'); return; } download('toolbox-automations.json', { automations: list.map(portable) }); } },
        ]); break;
        case 'allow-alerts': Notification.requestPermission?.().then(() => paint()).catch(() => {}); break;
        case 'clear-activity': tbConfirm('The run history of every automation will be cleared.', { title: 'Clear activity?', confirmText: 'Clear' }).then(ok => { if (!ok) return; for (const a of loadAutomations()) if (a.log?.length) { try { updateAutomation(a.id, { log: [] }); } catch { /* skip */ } } paint(); }); break;
        case 'back': if (testing) testing.abort(); editing = null; live = {}; paint(); break;
        case 'look': openLook(); break;
        case 'save': save(); break;
        case 'test': test(); break;
        case 'stop-test': testing?.abort(); break;
        case 'add-step': openPicker(editing.actions.length); break;
        case 'step-open': openStep = openStep === i ? -1 : i; paint(); break;
        case 'step-up': if (i > 0) { const [x] = editing.actions.splice(i, 1); editing.actions.splice(i - 1, 0, x); openStep = openStep === i ? i - 1 : openStep; live = {}; paint(); } break;
        case 'step-down': if (i < editing.actions.length - 1) { const [x] = editing.actions.splice(i, 1); editing.actions.splice(i + 1, 0, x); openStep = openStep === i ? i + 1 : openStep; live = {}; paint(); } break;
        case 'step-menu': {
          const a = editing.actions[i];
          openMenu(t.closest('[data-act]'), [
            { label: a.disabled ? 'Turn on' : 'Turn off', glyph: a.disabled ? 'check' : 'stop', run: () => { a.disabled = !a.disabled; paint(); } },
            { label: 'Add a step after', glyph: 'plus', run: () => openPicker(i + 1) },
            { label: 'Duplicate', glyph: 'copy', run: () => { editing.actions.splice(i + 1, 0, structuredClone(a)); live = {}; paint(); } },
            '-',
            { label: 'Remove', glyph: 'trash', danger: true, run: () => { editing.actions.splice(i, 1); openStep = -1; live = {}; paint(); } },
          ]);
          break;
        }
        case 'duplicate-open': try { duplicateAutomation(editing.id); editing = null; paint(); showToast('Duplicated.', 'success'); } catch (err) { showError(err.message); } break;
        case 'export-open': download(`${slug(editing.name)}.automation.json`, portable(draftRecipe())); break;
        case 'delete-open': { const a = loadAutomations().find(x => x.id === editing.id); remove(a).then(ok => { if (ok) { editing = null; paint(); } }); break; }
        default: break;
      }
    }

    function insertVar(token) {
      const el = lastField && main.contains(lastField) ? lastField : main.querySelector('.au-step.is-open .au-step-body :is(input[type=text],textarea)');
      if (!el) return;
      const s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, s) + token + el.value.slice(e);
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function onInput(ev) {
      const t = ev.target;
      if (t.matches('[data-input="search"]')) { query = t.value; const list = loadAutomations(); const host = main.querySelector('.au-view'); const keep = t.selectionStart; paintYours(host, list); const s = host.querySelector('[data-input="search"]'); s?.focus(); s?.setSelectionRange(keep, keep); return; }
      if (!editing) return;
      if (t.matches('[data-input="name"]')) { editing.name = t.value; return; }
      if (t.matches('[data-input="description"]')) { editing.description = t.value; return; }
      if (t.matches('[data-step]')) {
        const i = Number(t.dataset.step);
        editing.actions[i][t.dataset.key] = t.type === 'number' ? Number(t.value) : t.value;
        const em = t.closest('.au-step')?.querySelector('.au-step-text em');
        if (em) em.textContent = stepSummary(editing.actions[i]);
      }
    }

    function onChange(ev) {
      const t = ev.target;
      if (t === fileInput) { const f = t.files?.[0]; if (f) importFile(f); t.value = ''; return; }
      if (t.matches('[data-act="toggle"]')) { const a = autoOf(t); if (a) { try { updateAutomation(a.id, { enabled: t.checked }); } catch (err) { showToast(err.message, 'error'); t.checked = !t.checked; } paint(); } return; }
      if (!editing) return;
      if (t.matches('[data-preset]')) { editing.preset[t.dataset.preset] = t.type === 'number' ? Number(t.value) : t.value; paint(); return; }
      if (t.matches('[data-input="cron"]')) { editing.trigger.cron = t.value.trim(); paint(); return; }
      if (t.matches('[data-input="at"]')) { const d = new Date(t.value); editing.trigger.at = Number.isNaN(d.getTime()) ? '' : d.toISOString(); paint(); return; }
      if (t.matches('[data-input="away"]')) { editing.trigger.awayMinutes = Number(t.value); paint(); return; }
      if (t.matches('select[data-step]')) { editing.actions[Number(t.dataset.step)][t.dataset.key] = t.value; paint(); }
    }

    function onSubmit(ev) {
      if (!ev.target.matches('[data-form="describe"]')) return;
      ev.preventDefault();
      describe(ev.target.q.value, ev.target);
    }

    const onFocus = (ev) => { if (ev.target.matches?.('.au-step-body input[type=text], .au-step-body textarea')) lastField = ev.target; };
    const onDocDown = (ev) => { if (menu && !menu.contains(ev.target) && !ev.target.closest('[data-act$="menu"]')) closeMenu(); };
    const onKey = (ev) => { if (ev.key === 'Escape' && menu) { ev.preventDefault(); ev.stopImmediatePropagation(); closeMenu(); } };
    const onUpdated = () => { if (container.isConnected && !editing) paint(); };

    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('focusin', onFocus);
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('toolbox:automations-updated', onUpdated);
    const refresh = setInterval(() => { if (!editing && view === 'yours' && !document.hidden) paint(); }, 60_000);

    paint();

    this._cleanup = () => {
      clearInterval(refresh);
      testing?.abort();
      closeMenu();
      document.querySelectorAll('.au-sheet').forEach(s => s.remove());
      window.removeEventListener('toolbox:automations-updated', onUpdated);
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  },

  destroy() {
    this._cleanup?.();
    this._cleanup = null;
  },
};
