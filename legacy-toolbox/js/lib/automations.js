/* ============================================================
   TOOLBOX — Automations & Shortcuts Engine

   A modular workflow engine modeled after Apple Shortcuts, built
   for the Toolbox ecosystem.

   Recipes run either:
     1. On demand / manual tap (Shortcuts tile)
     2. On a schedule (cron expression with natural builder)
     3. Once at a specific date and time
     4. Whenever Toolbox opens

   Actions:
     Intelligence & AI:
       assistant  prompt, mode              → ask the Assistant (fast mode)
     Toolbox Tools:
       tool       toolId, input, options    → run any of the 130+ Toolbox tools
       open       toolId, message           → notification or button that opens a tool
     Personal Knowledge & Docs:
       note       title, content, mode      → create or append to Notes
       mind       name, content, mindType   → save memory/idea/thought to Mind palace
     Time & Calendar:
       calendar   calAction, title, date    → check today's events or add event
       delay      seconds                   → pause workflow for 1-30 seconds
     Device & Media:
       clipboard  clipAction, text          → read or copy to clipboard
       speak      text                      → text-to-speech voice read aloud
       sound      chime                     → audio chime (bell, ping, success, alert)
     Data & Transforms:
       transform  op, input, find, replace  → case, trim, slug, regex replace, length
       calc       expression                → arithmetic calculation
     Logic & Variables:
       variable   varName, value            → store custom variable for later steps
       condition  left, op, right, ifFalse  → if condition (contains, equals, >/<, empty)
     Web & Network:
       fetch      url, method, headers, body → HTTP GET/POST API request or webhook
     Alerts:
       notify     title, message            → notification bell, toast, system alert

   Variables:
     {{previous}}   → output of the preceding step
     {{clipboard}}  → current clipboard text
     {{today}}      → YYYY-MM-DD
     {{now}}        → HH:MM
     {{time}}       → HH:MM:SS
     {{date}}       → Human-formatted date
     {{timestamp}}  → Epoch ms
     {{random}}     → Random integer (0-999)
     {{vars.name}}  → User-defined variable from a variable step

   Automations run entirely client-side in the browser.
   ============================================================ */

import { parseCron, nextRuns, describeCron } from '../tools/cron-parser.js';

export const STORAGE_KEY_AUTOMATIONS = 'toolbox_automations_v1';
export const ACTION_TYPES = [
  'notify', 'assistant', 'tool', 'note', 'open',
  'mind', 'calendar', 'clipboard', 'fetch', 'transform',
  'calc', 'variable', 'condition', 'delay', 'speak', 'sound',
  'compose', 'json', 'datetime', 'choose', 'file', 'reminder',
];

export const AUTOMATION_COLORS = ['indigo', 'blue', 'cyan', 'emerald', 'amber', 'rose', 'purple', 'slate'];
export const AUTOMATION_ICONS = ['sparkles', 'brain', 'calendar', 'clipboard', 'bell', 'bolt', 'note', 'code', 'globe', 'clock', 'check', 'star', 'sun', 'moon'];
export const SHORTCUT_COLORS = AUTOMATION_COLORS;
export const SHORTCUT_ICONS = AUTOMATION_ICONS;

const MAX_AUTOMATIONS = 50;
const MAX_ACTIONS = 24;
const MAX_LOG = 20;
const CATCH_UP_MS = 24 * 60 * 60_000;
export const MIN_ASSISTANT_INTERVAL_MS = 60 * 60_000;
const MIN_INTERVAL_MS = 5 * 60_000;

const memory = { list: null };

export function loadAutomations() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_AUTOMATIONS) || '[]');
    return Array.isArray(raw) ? raw.filter(a => a && typeof a.id === 'string').map(sanitize).filter(Boolean) : [];
  } catch { return memory.list ? memory.list.slice() : []; }
}

function save(list) {
  const limited = list.slice(0, MAX_AUTOMATIONS);
  memory.list = limited;
  try { localStorage.setItem(STORAGE_KEY_AUTOMATIONS, JSON.stringify(limited)); } catch { /* session only */ }
  try { window.dispatchEvent(new CustomEvent('toolbox:automations-updated')); } catch { /* no window */ }
  return limited;
}

const str = (v, max = 2000) => (v == null ? '' : String(v)).slice(0, max);

/* ---------------- variables & formatting ---------------- */

/** Replaces dynamic tokens in text: {{previous}}, {{clipboard}}, {{today}}, {{vars.name}}, etc. */
export function fill(text, previous = '', context = {}) {
  const src = String(text ?? '');
  if (!src.includes('{{')) return src;
  const prev = typeof previous === 'string' ? previous : (context?.previous ?? '');
  const vars = (context && typeof context === 'object' && context.vars) ? context.vars : {};
  const clip = (context && typeof context === 'object' && context.clipboard) ? context.clipboard : '';
  const now = context?.now ? new Date(context.now) : new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const builtIn = {
    previous: () => prev,
    clipboard: () => clip,
    today: () => `${yyyy}-${mm}-${dd}`,
    now: () => `${hh}:${min}`,
    time: () => `${hh}:${min}:${ss}`,
    date: () => now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
    weekday: () => now.toLocaleDateString(undefined, { weekday: 'long' }),
    timestamp: () => String(now.getTime()),
    random: () => String(Math.floor(Math.random() * 1000)),
  };
  // One pass, with a function replacer: what a step produced is inserted literally (a "$&" or
  // "{{today}}" inside a web page's text stays as it is) and never expanded a second time.
  return src.replace(/\{\{\s*(vars\.)?([a-zA-Z0-9_]+)\s*\}\}/g, (match, isVar, key) => {
    if (!isVar && Object.prototype.hasOwnProperty.call(builtIn, key.toLowerCase())) return builtIn[key.toLowerCase()]();
    if (Object.prototype.hasOwnProperty.call(vars, key)) return String(vars[key] ?? '');
    return match;
  });
}

export function playChime(type = 'bell') {
  if (typeof window === 'undefined' || (!window.AudioContext && !window.webkitAudioContext)) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'ping') {
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (type === 'success') {
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.1);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.start(now);
      osc.stop(now + 0.5);
    } else if (type === 'alert') {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(330, now + 0.15);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    } else {
      osc.frequency.setValueAtTime(523.25, now);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.start(now);
      osc.stop(now + 0.8);
    }
    setTimeout(() => { ctx.close().catch(() => {}); }, 1200);
  } catch { /* audio gesture restricted */ }
}

/* ---------------- triggers & schedules ---------------- */

export function normalizeTrigger(trigger = {}) {
  const type = trigger.type || (trigger.cron ? 'cron' : trigger.at ? 'once' : 'cron');
  if (type === 'cron') {
    const cron = str(trigger.cron, 120).trim();
    if (!cron) throw new Error('A schedule needs a cron expression, e.g. "0 8 * * 1-5" for weekdays at 08:00.');
    const schedule = parseCron(cron);
    const [a, b] = nextRuns(schedule, new Date(), 2);
    if (!a) throw new Error('That schedule never runs.');
    if (b && b - a < MIN_INTERVAL_MS) throw new Error('Automations can run at most every 5 minutes.');
    return { type, cron };
  }
  if (type === 'once') {
    const at = typeof trigger.at === 'number' ? trigger.at : Date.parse(trigger.at);
    if (!Number.isFinite(at)) throw new Error('Give the date and time to run at.');
    return { type, at };
  }
  if (type === 'app-open') return { type };
  if (type === 'manual') return { type };
  // Coming back to Toolbox after being away a while (the tab or app was in the background).
  if (type === 'return') return { type, awayMinutes: Math.max(5, Math.min(24 * 60, Math.round(Number(trigger.awayMinutes) || 60))) };
  throw new Error(`Unknown trigger "${type}". Use cron, once, app-open, return or manual.`);
}

export function nextRunOf(auto, from = Date.now()) {
  const t = auto.trigger;
  if (!auto.enabled || !t) return null;
  if (t.type === 'manual') return null;
  if (t.type === 'once') return auto.lastRun ? null : t.at;
  if (t.type === 'cron') {
    try { return nextRuns(parseCron(t.cron), new Date(from), 1)[0]?.getTime() ?? null; } catch { return null; }
  }
  return null;
}

const pad = (n) => String(n).padStart(2, '0');

export function describeTrigger(trigger) {
  if (!trigger) return 'No trigger';
  if (trigger.type === 'manual') return 'On demand (tap to run)';
  if (trigger.type === 'app-open') return 'Whenever Toolbox opens';
  if (trigger.type === 'return') { const m = trigger.awayMinutes || 60; return `When you come back after ${m >= 60 ? `${Math.round(m / 60 * 10) / 10} hour${m === 60 ? '' : 's'}` : `${m} minutes`} away`; }
  if (trigger.type === 'once') {
    const d = new Date(trigger.at);
    return `Once, on ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} at ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  try { return describeCron(parseCron(trigger.cron), trigger.cron); } catch { return trigger.cron; }
}

export function cronFromPreset({ every = 'day', time = '08:00', weekday = 1, monthDay = 1, minutes = 30, days = null, hours = 2 } = {}) {
  const [h, m] = String(time || '08:00').split(':').map(n => Math.max(0, Number(n) || 0));
  const hh = Math.min(23, h), mm = Math.min(59, m);
  switch (every) {
    case 'minutes': return `*/${Math.min(59, Math.max(5, Math.round(minutes) || 30))} * * * *`;
    case 'hour': return `${mm} * * * *`;
    case 'hours': return `${mm} */${Math.min(12, Math.max(2, Math.round(Number(hours) || 2)))} * * *`;
    case 'days': {
      const list = [...new Set((Array.isArray(days) ? days : []).map(Number).filter(d => d >= 0 && d <= 6))].sort((a, b) => a - b);
      return `${mm} ${hh} * * ${list.length ? list.join(',') : '1-5'}`;
    }
    case 'weekday': return `${mm} ${hh} * * 1-5`;
    case 'week': return `${mm} ${hh} * * ${Math.min(6, Math.max(0, Number(weekday) || 0))}`;
    case 'month': return `${mm} ${hh} ${Math.min(28, Math.max(1, Number(monthDay) || 1))} * *`;
    default: return `${mm} ${hh} * * *`;
  }
}

/* ---------------- recipes & sanitization ---------------- */

function sanitizeAction(a) {
  if (!a || !ACTION_TYPES.includes(a.type)) return null;
  const out = { type: a.type, disabled: a.disabled === true };

  if (a.type === 'notify') {
    out.title = str(a.title, 120) || 'Automation';
    out.message = str(a.message, 1000);
  }
  if (a.type === 'assistant') {
    out.prompt = str(a.prompt, 4000);
    if (!out.prompt.trim()) return null;
  }
  if (a.type === 'tool') {
    out.toolId = str(a.toolId || a.tool_id, 80);
    if (!out.toolId) return null;
    out.input = str(a.input, 20000);
    out.options = a.options && typeof a.options === 'object' && !Array.isArray(a.options) ? a.options : {};
  }
  if (a.type === 'note') {
    out.title = str(a.title, 120) || 'Automation note';
    out.content = str(a.content, 20000) || '{{previous}}';
    out.mode = a.mode === 'append' ? 'append' : 'create';
  }
  if (a.type === 'open') {
    out.toolId = str(a.toolId || a.tool_id, 80);
    if (!out.toolId) return null;
    out.message = str(a.message, 300);
  }
  if (a.type === 'mind') {
    out.name = str(a.name, 120) || 'Thought from Automation';
    out.content = str(a.content, 20000) || '{{previous}}';
    out.mindType = ['Idea', 'Memory', 'Note', 'Project', 'Task', 'Person'].includes(a.mindType) ? a.mindType : 'Idea';
    out.memoryType = ['explicit', 'learned', 'episodic'].includes(a.memoryType) ? a.memoryType : 'explicit';
  }
  if (a.type === 'calendar') {
    out.calAction = a.calAction === 'today' ? 'today' : 'add';
    out.title = str(a.title, 120) || 'Automation Event';
    out.date = str(a.date, 30) || '{{today}}';
    out.time = str(a.time, 10) || '09:00';
    out.duration = Math.max(5, Math.min(720, Number(a.duration) || 30));
  }
  if (a.type === 'clipboard') {
    out.clipAction = a.clipAction === 'read' ? 'read' : 'copy';
    out.text = str(a.text, 20000) || '{{previous}}';
  }
  if (a.type === 'fetch') {
    out.url = str(a.url, 1000);
    if (!out.url) return null;
    out.method = a.method === 'POST' ? 'POST' : 'GET';
    out.headers = a.headers && typeof a.headers === 'object' ? a.headers : {};
    out.body = str(a.body, 10000);
  }
  if (a.type === 'transform') {
    out.op = ['uppercase', 'lowercase', 'titlecase', 'sentencecase', 'trim', 'slug', 'length', 'words', 'lines', 'first_line', 'replace', 'strip_html', 'truncate'].includes(a.op) ? a.op : 'trim';
    out.limit = Math.max(1, Math.min(10000, Number(a.limit) || 280));
    out.input = str(a.input, 20000) || '{{previous}}';
    out.find = str(a.find, 500);
    out.replaceWith = str(a.replaceWith, 500);
  }
  if (a.type === 'calc') {
    out.expression = str(a.expression, 500) || '{{previous}}';
  }
  if (a.type === 'variable') {
    out.varName = str(a.varName, 60).replace(/[^a-zA-Z0-9_]/g, '') || 'result';
    out.value = str(a.value, 20000) || '{{previous}}';
  }
  if (a.type === 'condition') {
    out.left = str(a.left, 5000) || '{{previous}}';
    out.op = ['contains', 'not_contains', 'equals', 'not_equals', 'starts', 'ends', 'greater', 'less', 'empty', 'not_empty'].includes(a.op) ? a.op : 'contains';
    out.right = str(a.right, 5000);
    out.ifFalse = a.ifFalse === 'stop' ? 'stop' : 'skip';
  }
  if (a.type === 'delay') {
    out.seconds = Math.max(1, Math.min(30, Number(a.seconds) || 1));
  }
  if (a.type === 'speak') {
    out.text = str(a.text, 1000) || '{{previous}}';
  }
  if (a.type === 'sound') {
    out.chime = ['bell', 'ping', 'success', 'alert'].includes(a.chime) ? a.chime : 'bell';
  }
  if (a.type === 'compose') {
    out.text = str(a.text, 20000);
    if (!out.text.trim()) return null;
  }
  if (a.type === 'json') {
    out.input = str(a.input, 20000) || '{{previous}}';
    out.path = str(a.path, 200).trim();
  }
  if (a.type === 'datetime') {
    out.op = ['format', 'add'].includes(a.op) ? a.op : 'format';
    out.amount = Math.max(-3650, Math.min(3650, Math.round(Number(a.amount) || 0)));
    out.unit = ['minutes', 'hours', 'days', 'weeks', 'months'].includes(a.unit) ? a.unit : 'days';
    out.style = ['date', 'long', 'time', 'iso', 'weekday', 'relative'].includes(a.style) ? a.style : 'long';
  }
  if (a.type === 'choose') {
    out.list = str(a.list, 10000);
    if (!out.list.trim()) return null;
  }
  if (a.type === 'file') {
    out.name = str(a.name, 120).replace(/[\\/:*?"<>|]+/g, '-') || 'Automation output {{today}}.md';
    out.folder = str(a.folder, 200).replace(/\.\.+/g, '') || '/Home/Automations';
    out.content = str(a.content, 50000) || '{{previous}}';
    out.mode = a.mode === 'append' ? 'append' : 'replace';
  }
  if (a.type === 'reminder') {
    out.text = str(a.text, 300) || '{{previous}}';
    out.minutes = Math.max(1, Math.min(7 * 24 * 60, Math.round(Number(a.minutes) || 30)));
  }
  return out;
}

function sanitize(a) {
  if (!a || typeof a !== 'object') return null;
  let trigger;
  try { trigger = normalizeTrigger(a.trigger); } catch { trigger = a.trigger?.type ? { ...a.trigger } : { type: 'manual' }; }

  return {
    id: str(a.id, 60),
    name: str(a.name, 120) || 'Untitled automation',
    description: str(a.description, 240) || '',
    icon: AUTOMATION_ICONS.includes(a.icon) ? a.icon : 'bolt',
    color: AUTOMATION_COLORS.includes(a.color) ? a.color : 'indigo',
    tags: Array.isArray(a.tags) ? a.tags.map(t => str(t, 30)).filter(Boolean).slice(0, 5) : [],
    enabled: a.enabled !== false,
    trigger,
    actions: (Array.isArray(a.actions) ? a.actions : []).map(sanitizeAction).filter(Boolean).slice(0, MAX_ACTIONS),
    createdAt: Number(a.createdAt) || Date.now(),
    lastRun: Number(a.lastRun) || null,
    lastDue: Number(a.lastDue) || null,
    runs: Math.max(0, Number(a.runs) || 0),
    running: false,
    log: Array.isArray(a.log) ? a.log.slice(0, MAX_LOG) : [],
  };
}

/** A draft from the editor, cleaned the way a saved automation is (for Test before Save). */
export function sanitizeRecipe(draft = {}) {
  const auto = sanitize({ id: 'draft', ...draft });
  return auto;
}

function check(auto) {
  if (!auto.actions.length) throw new Error('Add at least one action.');
  if (auto.actions.some(a => a.type === 'assistant') && auto.trigger.type === 'cron') {
    const [a, b] = nextRuns(parseCron(auto.trigger.cron), new Date(), 2);
    if (a && b && b - a < MIN_ASSISTANT_INTERVAL_MS) throw new Error('Automations that ask the Assistant can run at most once an hour, to protect your message quota.');
  }
}

const newId = () => `auto_${globalThis.crypto?.randomUUID?.().slice(0, 12) || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`}`;

export function createAutomation({ name, description, icon, color, tags, trigger, actions, enabled = true } = {}) {
  const list = loadAutomations();
  if (list.length >= MAX_AUTOMATIONS) throw new Error(`You can keep up to ${MAX_AUTOMATIONS} automations. Delete one first.`);
  const auto = sanitize({
    id: newId(),
    name,
    description,
    icon,
    color,
    tags,
    enabled,
    trigger: normalizeTrigger(trigger),
    actions,
    createdAt: Date.now(),
  });
  check(auto);
  auto.lastDue = Date.now();
  save([auto, ...list]);
  return auto;
}

export function updateAutomation(id, changes = {}) {
  const list = loadAutomations();
  const i = list.findIndex(a => a.id === id);
  if (i < 0) throw new Error('That automation no longer exists.');
  const merged = { ...list[i], ...changes, id };
  if (changes.trigger) { merged.trigger = normalizeTrigger(changes.trigger); merged.lastDue = Date.now(); }
  const auto = sanitize(merged);
  check(auto);
  if (changes.enabled === true && !list[i].enabled) auto.lastDue = Date.now();
  list[i] = auto;
  save(list);
  return auto;
}

export function deleteAutomation(id) {
  const list = loadAutomations();
  const next = list.filter(a => a.id !== id);
  save(next);
  return next.length !== list.length;
}

export function duplicateAutomation(id) {
  const list = loadAutomations();
  const source = list.find(a => a.id === id);
  if (!source) throw new Error('That automation no longer exists.');
  return createAutomation({
    name: `${source.name} (Copy)`,
    description: source.description,
    icon: source.icon,
    color: source.color,
    tags: source.tags ? [...source.tags] : [],
    trigger: { ...source.trigger },
    actions: source.actions.map(a => ({ ...a })),
    enabled: source.enabled,
  });
}

export function findAutomation(ref) {
  const q = String(ref || '').trim().toLowerCase();
  if (!q) return null;
  const list = loadAutomations();
  return list.find(a => a.id === ref) || list.find(a => a.name.toLowerCase() === q) || list.find(a => a.name.toLowerCase().includes(q)) || null;
}

/* ---------------- running ---------------- */

const textOf = (result) => {
  if (result == null) return '';
  if (typeof result === 'string') return result;
  return String(result.text ?? result.output ?? result.content ?? result.result ?? result.message ?? '');
};

export function evaluateMath(expr) {
  const str = String(expr || '').trim();
  if (!str) throw new Error('Empty calculation expression.');

  const tokens = [];
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < str.length && /[0-9.]/.test(str[i])) {
        numStr += str[i++];
      }
      if (i < str.length && (str[i] === 'e' || str[i] === 'E')) {
        let expStr = str[i++];
        if (i < str.length && (str[i] === '+' || str[i] === '-')) {
          expStr += str[i++];
        }
        while (i < str.length && /[0-9]/.test(str[i])) {
          expStr += str[i++];
        }
        numStr += expStr;
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number "${numStr}".`);
      tokens.push({ type: 'num', val });
      continue;
    }
    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in calculation.`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = (expected) => {
    const tok = tokens[pos];
    if (expected && (!tok || tok.val !== expected)) {
      throw new Error(`Expected "${expected}"`);
    }
    pos++;
    return tok;
  };

  function parseExpression() {
    return parseAdditive();
  }

  function parseAdditive() {
    let left = parseMultiplicative();
    while (pos < tokens.length && (peek()?.val === '+' || peek()?.val === '-')) {
      const op = consume().val;
      const right = parseMultiplicative();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMultiplicative() {
    let left = parsePower();
    while (pos < tokens.length && (peek()?.val === '*' || peek()?.val === '/' || peek()?.val === '%')) {
      const op = consume().val;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero.');
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parsePower() {
    let left = parseUnary();
    if (pos < tokens.length && peek()?.val === '^') {
      consume('^');
      const right = parsePower();
      left = Math.pow(left, right);
    }
    return left;
  }

  function parseUnary() {
    if (pos < tokens.length && (peek()?.val === '+' || peek()?.val === '-')) {
      const op = consume().val;
      const factor = parseUnary();
      return op === '-' ? -factor : factor;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');
    if (tok.type === 'num') {
      consume();
      return tok.val;
    }
    if (tok.val === '(') {
      consume('(');
      const val = parseExpression();
      consume(')');
      return val;
    }
    throw new Error(`Unexpected token "${tok.val}".`);
  }

  const result = parseExpression();
  if (pos < tokens.length) throw new Error(`Unexpected extra token "${peek().val}".`);
  if (!Number.isFinite(result)) throw new Error('Calculation did not produce a finite number.');
  return result;
}

const defaultRunners = {
  async notify(action, previous, auto, ctx) {
    const { NotificationEngine } = await import('./notifications.js');
    const message = fill(action.message, previous, ctx) || previous || 'Done.';
    await NotificationEngine.addNotification(fill(action.title, previous, ctx) || auto.name, message.slice(0, 600), 'automation', '#automations', null, { automationId: auto.id, response: message, automationName: auto.name });
    return message;
  },
  async assistant(action, previous, auto, ctx) {
    const { generateIntelligentResponse } = await import('./ai-provider.js');
    const res = await generateIntelligentResponse(fill(action.prompt, previous, ctx), { mode: 'fast', maxSteps: 4 });
    return textOf(res).trim();
  },
  async tool(action, previous, auto, ctx) {
    const { executeExtraTool } = await import('./assistant/extra-tools.js');
    const res = await executeExtraTool('run_toolbox_tool', { tool_id: action.toolId, input: fill(action.input, previous, ctx) || previous, options: action.options }, {});
    if (res?.status === 'error' || res?.success === false) throw new Error(res.message || res.error || 'The tool failed.');
    return textOf(res);
  },
  async note(action, previous, auto, ctx) {
    const title = fill(action.title, previous, ctx) || 'Automation note';
    const content = fill(action.content, previous, ctx) || previous || '';
    if (action.mode === 'append') {
      const STORAGE_KEY = 'toolbox_notes_v1';
      let notes = [];
      try { notes = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch {}
      const target = notes.find(n => n.title.toLowerCase() === title.toLowerCase());
      if (target) {
        target.body = (target.body ? target.body + '\n\n' : '') + content;
        target.updatedAt = Date.now();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
        try { window.dispatchEvent(new CustomEvent('toolbox:notes-changed', { detail: { id: target.id } })); } catch {}
        return content;
      }
    }
    const { executeAssistantTool } = await import('./assistant-tools.js');
    const res = await executeAssistantTool('create_note', { title, content }, {});
    if (res?.status === 'error') throw new Error(res.message || 'Could not save the note.');
    return previous;
  },
  async open(action, previous, auto, ctx) {
    const { NotificationEngine } = await import('./notifications.js');
    const safeToolId = String(action.toolId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeToolId) throw new Error('Valid tool id is required.');
    await NotificationEngine.addNotification(auto.name, fill(action.message, previous, ctx) || `Tap to open ${safeToolId}.`, 'automation', `#${safeToolId}`, null, { automationId: auto.id });
    return previous;
  },
  async mind(action, previous, auto, ctx) {
    const { upsertMindEntity, withMindWrite } = await import('./mind-store.js');
    const name = fill(action.name, previous, ctx) || 'Thought from Automation';
    const content = fill(action.content, previous, ctx) || previous;
    if (/\b(password|passcode|pin|cvv|card number|account number|bvn|nin)\b|\b\d{10,19}\b/i.test(`${name} ${content}`)) {
      throw new Error('Sensitive secrets cannot be stored in Mind.');
    }
    const entity = await withMindWrite(() => upsertMindEntity({
      name,
      type: action.mindType || 'Idea',
      memoryType: action.memoryType || 'explicit',
      content,
    }));
    return `Saved to Mind: ${entity.name}`;
  },
  async calendar(action, previous, auto, ctx) {
    if (action.calAction === 'today') {
      const { getEventsForDate } = await import('./calendar-store.js');
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      const events = getEventsForDate(todayStr);
      if (!events.length) return 'No events scheduled for today.';
      return events.map(e => `• ${e.startTime || 'All day'}: ${e.title}`).join('\n');
    }
    const { addEvent } = await import('./calendar-store.js');
    const title = fill(action.title, previous, ctx) || 'New Event';
    const date = fill(action.date, previous, ctx) || new Date().toISOString().slice(0, 10);
    const time = fill(action.time, previous, ctx) || '09:00';
    const evt = addEvent({
      title,
      date,
      startTime: time,
      durationMinutes: Number(action.duration) || 30,
      category: 'work',
    });
    return `Created event "${evt.title}" on ${evt.date} at ${evt.startTime}`;
  },
  async clipboard(action, previous, auto, ctx) {
    if (action.clipAction === 'read') {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
          const txt = await navigator.clipboard.readText();
          return txt || '';
        }
      } catch {}
      return ctx?.clipboard || previous;
    }
    const val = fill(action.text, previous, ctx) || previous;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(val);
      }
    } catch {}
    return val;
  },
  async fetch(action, previous, auto, ctx) {
    const url = fill(action.url, previous, ctx).trim();
    if (!url) throw new Error('URL is required for web request.');
    if (!/^https?:\/\//i.test(url)) throw new Error('Only HTTP and HTTPS URLs are allowed.');
    const method = action.method === 'POST' ? 'POST' : 'GET';
    const headers = { ...action.headers };
    let body = undefined;
    if (method === 'POST' && action.body) {
      body = fill(action.body, previous, ctx);
      if (!headers['Content-Type'] && (body.startsWith('{') || body.startsWith('['))) {
        headers['Content-Type'] = 'application/json';
      }
    }
    const res = await fetch(url, { method, headers, body });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      return typeof data === 'object' ? JSON.stringify(data, null, 2) : text;
    } catch {
      return text;
    }
  },
  async transform(action, previous, auto, ctx) {
    const input = fill(action.input, previous, ctx) || previous;
    switch (action.op) {
      case 'uppercase': return input.toUpperCase();
      case 'lowercase': return input.toLowerCase();
      case 'titlecase': return input.toLowerCase().replace(/(^|[\s([{"'-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
      case 'sentencecase': return input.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
      case 'words': return String((input.match(/\S+/g) || []).length);
      case 'lines': return String(input ? input.split(/\r?\n/).length : 0);
      case 'first_line': return input.split(/\r?\n/).find(l => l.trim()) || '';
      case 'strip_html': return input.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
      case 'truncate': { const n = action.limit || 280; return input.length > n ? `${input.slice(0, n).replace(/\s+\S*$/, '')}…` : input; }
      case 'trim': return input.trim();
      case 'slug': return input.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      case 'length': return String(input.length);
      case 'replace': {
        const find = fill(action.find, previous, ctx);
        const rep = fill(action.replaceWith, previous, ctx);
        if (!find) return input;
        return input.split(find).join(rep);
      }
      default: return input;
    }
  },
  async calc(action, previous, auto, ctx) {
    const expr = fill(action.expression, previous, ctx);
    const res = evaluateMath(expr);
    return String(res);
  },
  async variable(action, previous, auto, ctx) {
    const name = action.varName || 'var';
    const val = fill(action.value, previous, ctx) || previous;
    if (ctx && typeof ctx === 'object' && ctx.vars) {
      ctx.vars[name] = val;
    }
    return val;
  },
  async condition(action, previous, auto, ctx) {
    const left = String(fill(action.left, previous, ctx));
    const right = String(fill(action.right, previous, ctx));
    let match = false;
    switch (action.op) {
      case 'contains': match = left.toLowerCase().includes(right.toLowerCase()); break;
      case 'not_contains': match = !left.toLowerCase().includes(right.toLowerCase()); break;
      case 'equals': match = left.trim().toLowerCase() === right.trim().toLowerCase(); break;
      case 'not_equals': match = left.trim().toLowerCase() !== right.trim().toLowerCase(); break;
      case 'starts': match = left.trim().toLowerCase().startsWith(right.trim().toLowerCase()); break;
      case 'ends': match = left.trim().toLowerCase().endsWith(right.trim().toLowerCase()); break;
      case 'greater': match = Number(left) > Number(right); break;
      case 'less': match = Number(left) < Number(right); break;
      case 'empty': match = !left.trim(); break;
      case 'not_empty': match = !!left.trim(); break;
    }
    return match ? left : (action.ifFalse === 'stop' ? '__STOP__' : '__SKIP__');
  },
  async delay(action) {
    const sec = Math.min(30, Math.max(1, Number(action.seconds) || 1));
    await new Promise(r => setTimeout(r, sec * 1000));
    return `Waited ${sec}s`;
  },
  async speak(action, previous, auto, ctx) {
    const text = fill(action.text, previous, ctx) || previous;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && text) {
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text.slice(0, 500));
        window.speechSynthesis.speak(utt);
      } catch {}
    }
    return text;
  },
  async sound(action, previous) {
    playChime(action.chime || 'bell');
    return previous;
  },
  async compose(action, previous, auto, ctx) {
    return fill(action.text, previous, ctx);
  },
  async json(action, previous, auto, ctx) {
    const raw = fill(action.input, previous, ctx) || previous;
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error('The input is not JSON. Put this step after a web request that returns JSON.'); }
    const value = pickPath(data, action.path);
    if (value === undefined) throw new Error(`Nothing at "${action.path}" in that JSON.`);
    return typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : String(value);
  },
  async datetime(action, previous, auto, ctx) {
    const base = new Date(ctx?.now || Date.now());
    const d = shiftDate(base, action.op === 'add' ? action.amount : 0, action.unit);
    return formatDate(d, action.style, base);
  },
  async choose(action, previous, auto, ctx) {
    const items = fill(action.list, previous, ctx).split(/\r?\n|\s*\|\s*/).map(x => x.trim()).filter(Boolean);
    if (!items.length) throw new Error('The list is empty.');
    return items[Math.floor(Math.random() * items.length)];
  },
  async file(action, previous, auto, ctx) {
    const { fs } = await import('./filesystem.js');
    const folder = (`/${fill(action.folder, previous, ctx)}`).replace(/\/+/g, '/').replace(/\/$/, '') || '/Home';
    const name = fill(action.name, previous, ctx).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Automation output.md';
    const path = `${folder}/${name}`;
    let content = fill(action.content, previous, ctx) || previous || '';
    if (action.mode === 'append') {
      let before = '';
      try { before = await fs.readFile(path, { encoding: 'utf8' }) || ''; } catch { before = ''; }
      if (before) content = `${before.replace(/\s+$/, '')}\n\n${content}`;
    }
    await fs.writeFile(path, content);
    try { window.dispatchEvent(new CustomEvent('toolbox:files-changed', { detail: { path } })); } catch { /* no window */ }
    return previous || `Saved ${path}`;
  },
  async reminder(action, previous, auto, ctx) {
    const { addReminder } = await import('./reminders.js');
    const text = (fill(action.text, previous, ctx) || previous || auto.name).slice(0, 200);
    const r = addReminder({ text, at: new Date(Date.now() + action.minutes * 60_000).toISOString() });
    return `Reminder set for ${new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}: ${text}`;
  },
};

/** "data.items[0].name" or "items.0.name" → the value there. */
export function pickPath(data, path) {
  const parts = String(path || '').replace(/\[(\d+)\]/g, '.$1').split('.').map(p => p.trim()).filter(Boolean);
  let cur = data;
  for (const p of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur) && p === 'length') { cur = cur.length; continue; }
    if (Array.isArray(cur) && p === 'last') { cur = cur[cur.length - 1]; continue; }
    if (!Object.prototype.hasOwnProperty.call(Object(cur), p)) return undefined;
    cur = cur[p];
  }
  return cur;
}

function shiftDate(d, amount, unit) {
  const x = new Date(d);
  if (!amount) return x;
  if (unit === 'minutes') x.setMinutes(x.getMinutes() + amount);
  else if (unit === 'hours') x.setHours(x.getHours() + amount);
  else if (unit === 'weeks') x.setDate(x.getDate() + amount * 7);
  else if (unit === 'months') x.setMonth(x.getMonth() + amount);
  else x.setDate(x.getDate() + amount);
  return x;
}

function formatDate(d, style, base = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  switch (style) {
    case 'iso': return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    case 'time': return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    case 'weekday': return d.toLocaleDateString(undefined, { weekday: 'long' });
    case 'date': return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    case 'relative': {
      const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(base.getFullYear(), base.getMonth(), base.getDate())) / 86_400_000);
      try { return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(days, 'day'); } catch { return `${days} days`; }
    }
    default: return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
}

let runners = defaultRunners;
export function setActionRunners(overrides) { runners = overrides ? { ...defaultRunners, ...overrides } : defaultRunners; }

const inFlight = new Set();

const usesClipboard = (actions) => actions.some(a => a.type === 'clipboard' && a.clipAction === 'read') || JSON.stringify(actions).includes('{{clipboard}}');

/**
 * Runs a recipe's steps in order and returns the log entry. Used for saved automations and
 * for "Test" on an unsaved draft in the editor.
 */
export async function runRecipe(auto, { reason = 'manual', now = Date.now(), onStepStart = null, onStepComplete = null, signal } = {}) {
  const entry = { at: now, reason, ok: true, steps: [] };
  const context = { previous: '', vars: {}, clipboard: '' };
  // Read the clipboard only when a step uses it: reading it prompts in some browsers, and a
  // scheduled run in a background tab cannot read it at all.
  if (usesClipboard(auto.actions || [])) {
    try { if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) context.clipboard = await navigator.clipboard.readText().catch(() => ''); } catch { /* not allowed */ }
  }
  let previous = '';
  const actions = auto.actions || [];
  for (let idx = 0; idx < actions.length; idx++) {
    if (signal?.aborted) { entry.ok = false; entry.steps.push({ type: actions[idx].type, ok: false, ms: 0, error: 'Stopped' }); break; }
    const action = actions[idx];
    if (action.disabled) {
      entry.steps.push({ type: action.type, ok: true, skipped: true, ms: 0, output: 'Step turned off' });
      onStepComplete?.(idx, action, { ok: true, skipped: true, ms: 0, output: 'Step turned off' });
      continue;
    }
    onStepStart?.(idx, action);
    const started = Date.now();
    try {
      const out = await runners[action.type](action, previous, auto, context);
      if (out === '__STOP__') {
        const r = { ok: true, ms: Date.now() - started, output: 'Condition not met: stopped here' };
        entry.steps.push({ type: action.type, ...r });
        onStepComplete?.(idx, action, r);
        for (let k = idx + 1; k < actions.length; k++) { entry.steps.push({ type: actions[k].type, ok: true, skipped: true, ms: 0, output: 'Not run' }); onStepComplete?.(k, actions[k], { ok: true, skipped: true, ms: 0, output: 'Not run' }); }
        break;
      }
      if (out === '__SKIP__') {
        const r = { ok: true, ms: Date.now() - started, output: 'Condition not met: skipped the next step' };
        entry.steps.push({ type: action.type, ...r });
        onStepComplete?.(idx, action, r);
        if (idx + 1 < actions.length) {
          idx++;
          entry.steps.push({ type: actions[idx].type, ok: true, skipped: true, ms: 0, output: 'Skipped by the condition' });
          onStepComplete?.(idx, actions[idx], { ok: true, skipped: true, ms: 0, output: 'Skipped by the condition' });
        }
        continue;
      }
      previous = typeof out === 'string' ? out : textOf(out);
      context.previous = previous;
      const r = { ok: true, ms: Date.now() - started, output: previous.slice(0, 600) };
      entry.steps.push({ type: action.type, ...r });
      onStepComplete?.(idx, action, r);
    } catch (err) {
      entry.ok = false;
      const r = { ok: false, ms: Date.now() - started, error: String(err?.message || err).slice(0, 300) };
      entry.steps.push({ type: action.type, ...r });
      onStepComplete?.(idx, action, r);
      break;
    }
  }
  entry.output = previous;
  entry.summary = entry.ok ? (previous.slice(0, 200) || 'Done.') : `Stopped at step ${entry.steps.length}: ${entry.steps.at(-1)?.error || 'Failed'}`;
  return entry;
}

/** Runs one automation now. Resolves to its log entry. */
export async function runAutomation(id, { reason = 'manual', now = Date.now(), onStepStart = null, onStepComplete = null, signal } = {}) {
  const auto = loadAutomations().find(a => a.id === id);
  if (!auto) throw new Error('That automation no longer exists.');
  if (inFlight.has(id)) return { at: now, ok: false, reason, summary: 'Already running.' };
  inFlight.add(id);
  try { window.dispatchEvent(new CustomEvent('toolbox:automation-run', { detail: { id, state: 'start' } })); } catch { /* no window */ }
  let entry;
  try { entry = await runRecipe(auto, { reason, now, onStepStart, onStepComplete, signal }); }
  finally { inFlight.delete(id); }

  const list = loadAutomations();
  const i = list.findIndex(a => a.id === id);
  if (i >= 0) {
    list[i].lastRun = now;
    list[i].runs = (list[i].runs || 0) + 1;
    list[i].log = [entry, ...(list[i].log || [])].slice(0, MAX_LOG);
    if (list[i].trigger.type === 'once') list[i].enabled = false;
    save(list);
  }
  try { window.dispatchEvent(new CustomEvent('toolbox:automation-run', { detail: { id, state: 'end', ok: entry.ok } })); } catch { /* no window */ }

  if (!entry.ok) {
    try {
      const { NotificationEngine } = await import('./notifications.js');
      await NotificationEngine.addNotification(`Automation failed: ${auto.name}`, entry.summary, 'error', '#automations', null, { automationId: id });
    } catch { /* log preserved */ }
  }
  return entry;
}

export const isRunning = (id) => inFlight.has(id);

export async function runDue({ now = Date.now(), opening = false, returnedAfter = 0 } = {}) {
  const list = loadAutomations();
  const due = [];
  let changed = false;
  for (const auto of list) {
    if (!auto.enabled || !auto.actions.length) continue;
    const t = auto.trigger;
    if (t.type === 'manual') continue;
    if (t.type === 'return') {
      if (returnedAfter >= (t.awayMinutes || 60) * 60_000 && (!auto.lastRun || now - auto.lastRun > 5 * 60_000)) due.push({ auto, reason: 'came back' });
      continue;
    }
    // A one-off missed by more than a day is not run late; it is switched off.
    if (t.type === 'once' && !auto.lastRun && now - t.at > CATCH_UP_MS) { auto.enabled = false; changed = true; continue; }
    if (t.type === 'app-open') {
      const gap = auto.actions.some(a => a.type === 'assistant') ? MIN_ASSISTANT_INTERVAL_MS : 10 * 60_000;
      if (opening && (!auto.lastRun || now - auto.lastRun > gap)) due.push({ auto, reason: 'opened' });
      continue;
    }
    const from = auto.lastDue || auto.createdAt || now;
    const next = t.type === 'once' ? (auto.lastRun ? null : t.at) : nextRunOf(auto, from - 1);
    if (next == null || next > now) continue;
    auto.lastDue = now;
    if (now - next > CATCH_UP_MS) continue;
    due.push({ auto, reason: now - next > 90_000 ? 'caught up' : 'scheduled' });
  }
  if (due.length || changed) save(list);
  const results = [];
  for (const { auto, reason } of due) {
    try { results.push(await runAutomation(auto.id, { reason, now })); } catch { /* deleted */ }
  }
  return results;
}

// Only one open Toolbox tab runs automations: with two tabs open, a 7:00 briefing would
// otherwise arrive twice. Web Locks hand the job to another tab when this one closes.
function asLeader(fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('toolbox-automations', { ifAvailable: true }, (lock) => (lock ? fn() : null));
  }
  return fn();
}

let clock = null;
export function startAutomationClock() {
  if (clock || typeof window === 'undefined') return;
  const tick = (opts = {}) => asLeader(() => runDue(opts)).catch(() => {});
  clock = setInterval(() => tick(), 30_000);
  let hiddenAt = document.hidden ? Date.now() : 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    tick({ returnedAfter: away });
  });
  setTimeout(() => tick({ opening: true }), 4000);
}

/* ---------------- curated gallery starter shortcuts ---------------- */

export const TEMPLATES = [
  {
    name: 'Morning Executive Briefing',
    description: 'Get today’s calendar events, synthesize top priorities, speak summary aloud, and save a briefing note.',
    icon: 'sun',
    color: 'amber',
    tags: ['Daily', 'Productivity'],
    trigger: { type: 'cron', cron: '0 7 * * 1-5' },
    actions: [
      { type: 'calendar', calAction: 'today' },
      { type: 'assistant', prompt: 'Here is today\'s schedule:\n{{previous}}\nGive me a crisp 3-bullet morning briefing with key focus areas and preparation tips. Keep it under 100 words.' },
      { type: 'speak', text: 'Good morning. Here is your daily briefing: {{previous}}' },
      { type: 'note', title: 'Daily Briefing ({{today}})', content: '## Schedule\n{{previous}}', mode: 'create' },
      { type: 'notify', title: 'Morning briefing ready', message: '{{previous}}' },
    ],
  },
  {
    name: 'Smart Clipboard Purifier & Word Count',
    description: 'Cleans whitespace from clipboard text, runs word counter statistics, and copies result back.',
    icon: 'clipboard',
    color: 'blue',
    tags: ['Writing', 'Utilities'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'clipboard', clipAction: 'read' },
      { type: 'transform', op: 'trim', input: '{{previous}}' },
      { type: 'tool', toolId: 'word-counter', input: '{{previous}}' },
      { type: 'notify', title: 'Clipboard stats', message: '{{previous}}' },
      { type: 'sound', chime: 'ping' },
    ],
  },
  {
    name: 'Evening Mind Palace Reflection',
    description: 'Asks the Assistant for a thoughtful daily reflection question and records your reflection as an episodic memory.',
    icon: 'brain',
    color: 'purple',
    tags: ['Mind', 'Daily'],
    trigger: { type: 'cron', cron: '0 21 * * *' },
    actions: [
      { type: 'assistant', prompt: 'Give me one concise, thoughtful reflection question for tonight based on growth, creativity, or gratitude. Just the single question.' },
      { type: 'mind', name: 'Evening Reflection ({{today}})', content: 'Prompt: {{previous}}', mindType: 'Memory', memoryType: 'episodic' },
      { type: 'notify', title: 'Time for evening reflection', message: '{{previous}}' },
    ],
  },
  {
    name: 'Hourly Hydration & Posture Chime',
    description: 'Plays a gentle bell chime and prompts a 60-second stretch and water break every 2 hours.',
    icon: 'bell',
    color: 'cyan',
    tags: ['Wellbeing'],
    trigger: { type: 'cron', cron: '0 9-17/2 * * 1-5' },
    actions: [
      { type: 'sound', chime: 'bell' },
      { type: 'notify', title: 'Hydration & Posture', message: 'Time for a fresh glass of water and a quick stretch.' },
    ],
  },
  {
    name: 'Daily Standup Note Starter',
    description: 'Creates a clean markdown daily standup note in Notes with Done, Blocked, and Up Next sections.',
    icon: 'note',
    color: 'emerald',
    tags: ['Work', 'Productivity'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'note', title: 'Daily Standup — {{today}}', content: '### Done Yesterday\n- \n\n### Today\n- \n\n### Blockers\n- None', mode: 'create' },
      { type: 'sound', chime: 'success' },
      { type: 'notify', title: 'Standup note created', message: 'Daily note ready in Notes.' },
    ],
  },
  {
    name: 'Quick Math Evaluator',
    description: 'Evaluates an arithmetic expression, plays a confirmation sound, and stores the answer in clipboard.',
    icon: 'bolt',
    color: 'indigo',
    tags: ['Utilities'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'clipboard', clipAction: 'read' },
      { type: 'calc', expression: '{{previous}}' },
      { type: 'clipboard', clipAction: 'copy', text: '{{previous}}' },
      { type: 'sound', chime: 'ping' },
      { type: 'notify', title: 'Calculation result', message: 'Result: {{previous}} (copied to clipboard)' },
    ],
  },
  {
    name: 'Case Converter to Title Case',
    description: 'Reads clipboard text, transforms it to Title Case, and saves it back to clipboard.',
    icon: 'sparkles',
    color: 'rose',
    tags: ['Writing'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'clipboard', clipAction: 'read' },
      { type: 'transform', op: 'titlecase', input: '{{previous}}' },
      { type: 'clipboard', clipAction: 'copy', text: '{{previous}}' },
      { type: 'sound', chime: 'ping' },
      { type: 'notify', title: 'Title Case applied', message: '{{previous}}' },
    ],
  },
  {
    name: 'Open Calendar Each Morning',
    description: 'Sends a reminder when your day begins that opens the Calendar tool in one tap.',
    icon: 'calendar',
    color: 'slate',
    tags: ['Daily'],
    trigger: { type: 'cron', cron: '30 8 * * 1-5' },
    actions: [
      { type: 'open', toolId: 'calendar', message: 'Tap to see today’s calendar schedule.' },
    ],
  },
  {
    name: 'Weekly review file',
    description: 'Every Friday evening, asks the Assistant for a short weekly-review prompt and adds it to a running Weekly review document in Files.',
    icon: 'note',
    color: 'emerald',
    tags: ['Productivity', 'Files'],
    trigger: { type: 'cron', cron: '0 18 * * 5' },
    actions: [
      { type: 'datetime', op: 'format', style: 'long' },
      { type: 'variable', varName: 'day', value: '{{previous}}' },
      { type: 'assistant', prompt: 'Give me three short questions for a weekly review: what went well, what to change, what matters next week. Just the questions.' },
      { type: 'file', folder: '/Home/Automations', name: 'Weekly review.md', mode: 'append', content: '## {{vars.day}}\n\n{{previous}}' },
      { type: 'notify', title: 'Weekly review', message: 'Added this week’s questions to Weekly review.md in Files.' },
    ],
  },
  {
    name: 'Welcome back',
    description: 'When you come back after a couple of hours away, shows what is left on today’s calendar.',
    icon: 'sun',
    color: 'cyan',
    tags: ['Daily'],
    trigger: { type: 'return', awayMinutes: 120 },
    actions: [
      { type: 'calendar', calAction: 'today' },
      { type: 'condition', left: '{{previous}}', op: 'not_contains', right: 'No events', ifFalse: 'stop' },
      { type: 'notify', title: 'Welcome back: still on today', message: '{{previous}}' },
    ],
  },
  {
    name: 'Bitcoin price check',
    description: 'Fetches the current Bitcoin price in US dollars from a public API and notifies you.',
    icon: 'globe',
    color: 'amber',
    tags: ['Web', 'Utilities'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'fetch', url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot', method: 'GET' },
      { type: 'json', path: 'data.amount' },
      { type: 'notify', title: 'Bitcoin now', message: 'US$ {{previous}}' },
    ],
  },
  {
    name: 'Decide for me',
    description: 'Picks one option at random from your list and reads it out.',
    icon: 'sparkles',
    color: 'rose',
    tags: ['Utilities'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'choose', list: 'Jollof rice\nPounded yam and egusi\nSuya\nFried rice and chicken\nAmala and ewedu' },
      { type: 'speak', text: 'Let’s go with {{previous}}.' },
      { type: 'notify', title: 'Decided', message: '{{previous}}' },
    ],
  },
  {
    name: 'Deep-work timer',
    description: 'Starts a 50-minute focus block: a chime now and a reminder when it ends.',
    icon: 'clock',
    color: 'indigo',
    tags: ['Productivity', 'Wellbeing'],
    trigger: { type: 'manual' },
    actions: [
      { type: 'sound', chime: 'success' },
      { type: 'reminder', text: 'Focus block done: take a 10-minute break.', minutes: 50 },
      { type: 'notify', title: 'Focus block started', message: '{{previous}}' },
    ],
  },
];
