import { afterMindCommit, withMindWrite, mindAccountKey } from '../mind-store.js';
/* ============================================================
   TOOLBOX — Assistant: learning about the person as it goes

   After a turn, the Assistant looks back at what the person said
   and keeps what will still be true next week: who they are, where
   they live, what they own, what they love, how they like answers.
   Nobody has to say "remember this".

   - Clear sentences ("my favourite composer is Chopin", "I live in
     Ikeja") are read on the device, with no model at all.
   - Anything subtler goes to the quick lane (the cheapest, highest-
     quota models) as one more step of the same turn, so it never
     costs the person a message.
   - Things with a kind (a song, a pet, a car) are filed in Mind
     where they belong; everything else, and how they like to be
     answered, becomes an Assistant memory. Both are marked
     "learned", show under Preferences → Assistant, and can be
     forgotten there. The reply shows a small "Remembered" note with
     an Undo.
   - Never secrets, never guesses, never other people's private
     details, never what a tool or web page said.
   ============================================================ */

import { readMind, upsertMindEntity, addMindSource, forgetMindEntity, supersedeMindEntity, isAssistantMemoryEntity } from '../mind-store.js';
import { fileInMind, readFact } from '../mind-organizer.js';

const SECRET = /\b(password|passcode|pin|cvv|otp|card number|account number|bvn|nin|ssn|private key|seed phrase)\b|\b\d{10,19}\b/i;
const DAILY_MODEL_LIMIT = 40;
const GAP_MS = 20_000;
const STORAGE = 'toolbox_assistant_learner_v1';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => new Set(norm(s).split(' ').filter(w => w.length > 2));
function similar(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return norm(a) === norm(b);
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / (A.size + B.size - common) >= 0.7;
}

function readLog() {
  try { const v = JSON.parse(localStorage.getItem(STORAGE) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function writeLog(v) { try { localStorage.setItem(STORAGE, JSON.stringify(v)); } catch { /* storage blocked */ } }

/* ---------------- what is worth a look ---------------- */

// The person talking about themself, their people, their things or how they want answers.
const SELF = /\b(i|i'm|im|i've|ive|i'd|my|mine|me|we|our|us)\b/i;
const DURABLE = /\b(am|was born|live|lives|living|moved|from|work|working|study|studying|student|job|career|company|business|own|have|has|got|married|wife|husband|partner|son|daughter|kids?|children|mum|mom|dad|brother|sister|pet|dog|cat|car|drive|favou?rite|love|like|enjoy|prefer|hate|dislike|can't stand|allergic|allergy|diabetic|vegetarian|vegan|halal|religion|church|mosque|birthday|born on|anniversary|name is|call me|goal|plan to|learning|speak|language|always|never|usually|every (day|morning|week)|routine)\b/i;
const STYLE = /\b(shorter|longer|brief|concise|detailed|more detail|less detail|bullet points?|no bullet|plain english|simpler|step by step|don'?t (use|say|add|give|explain)|stop (using|saying|adding)|always (use|answer|reply|give)|never (use|say|add)|in (british|american) english|use (naira|metric|imperial|celsius|fahrenheit)|call me|talk to me|reply in|answer in)\b/i;
const QUESTION_ONLY = /^\s*(what|who|where|when|why|how|which|is|are|can|could|should|would|do|does|did)\b[^.!]*\?\s*$/i;
const HYPOTHETICAL = /\b(if i|suppose|imagine|pretend|let'?s say|hypothetically|for a story|role ?play|a friend of mine|my friend|my client)\b/i;
const ROUTE_REQUEST = /\b(directions?|route|navigate)\b|\bhow (?:do|can) i (?:get|go) to\b/i;
const PERSONAL_LOCATION = /\bi (?:live|stay|work|am from|'m from)\b|\bmy (?:home|house|office) is\b/i;

/** Cheap check: could this message hold something lasting about the person? */
export function worthLearning(text) {
  const t = String(text || '').trim();
  if (t.length < 8 || t.length > 4000) return false;
  if (SECRET.test(t)) return false;
  if (STYLE.test(t)) return true;
  // A route's origin is a task parameter, not evidence of residence or answer preferences.
  if (ROUTE_REQUEST.test(t) && !PERSONAL_LOCATION.test(t)) return false;
  if (QUESTION_ONLY.test(t)) return false;
  if (HYPOTHETICAL.test(t) && !/\bmy\b/i.test(t.replace(HYPOTHETICAL, ''))) return false;
  return SELF.test(t) && DURABLE.test(t);
}

/* ---------------- reading clear sentences on the device ---------------- */

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’.!?,;]+$/g, '').trim();
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const LOCAL = [
  [/^(?:i\s+live|i'm\s+living|i\s+am\s+living|i\s+stay)\s+(?:in|at)\s+(.{2,60})$/i, m => `Lives in ${tidy(m[1])}.`],
  [/^i\s+(?:just\s+)?moved\s+to\s+(.{2,60})$/i, m => `Lives in ${tidy(m[1])}.`, /^Lives in /],
  [/^i(?:'m| am)\s+from\s+(.{2,60})$/i, m => `Is from ${tidy(m[1])}.`],
  [/^i\s+work\s+(?:at|for)\s+(.{2,80})$/i, m => `Works at ${tidy(m[1])}.`, /^Works at /],
  [/^i\s+work\s+as\s+(?:an?\s+)?(.{2,60})$/i, m => `Works as ${/^[aeiou]/i.test(tidy(m[1])) ? 'an' : 'a'} ${tidy(m[1])}.`, /^Works as /],
  [/^i\s+(?:study|am studying|'m studying)\s+(.{2,80})$/i, m => `Studies ${tidy(m[1])}.`],
  [/^my\s+name\s+is\s+(.{2,60})$/i, m => `Their name is ${tidy(m[1])}.`, /^Their name is /],
  [/^(?:please\s+)?call\s+me\s+(.{2,40})$/i, m => `Likes to be called ${tidy(m[1])}.`, /^Likes to be called /],
  [/^i(?:'m| am)\s+allergic\s+to\s+(.{2,60})$/i, m => `Allergic to ${tidy(m[1])}.`],
  [/^i(?:'m| am)\s+(vegetarian|vegan|pescatarian|diabetic|asthmatic|lactose intolerant|left[- ]handed|colou?r ?blind)$/i, m => `Is ${tidy(m[1]).toLowerCase()}.`],
  [/^my\s+birthday\s+is\s+(?:on\s+)?(.{3,40})$/i, m => `Birthday: ${tidy(m[1])}.`, /^Birthday: /],
  [/^i\s+(?:was\s+born|got\s+born)\s+on\s+(.{3,40})$/i, m => `Birthday: ${tidy(m[1])}.`, /^Birthday: /],
  [/^i\s+have\s+(\w+)\s+(kids|children|sons|daughters|brothers|sisters|siblings)$/i, m => `Has ${m[1]} ${m[2].toLowerCase()}.`],
  [/^i\s+(?:speak|can speak)\s+(.{2,60})$/i, m => `Speaks ${tidy(m[1])}.`],
];

function sentences(text) {
  return String(text || '').replace(/\n+/g, '. ').split(/(?<=[.!?])\s+|\s*;\s*|,\s+(?:and\s+)?(?=(?:i|my)\b)/i).map(s => tidy(s)).filter(s => s.length > 4 && s.length < 240);
}

/** Facts read straight off the message, without a model. */
export function localFacts(text) {
  const out = [];
  for (const s of sentences(text)) {
    if (SECRET.test(s) || /\?$/.test(s) || HYPOTHETICAL.test(s)) continue;
    const fact = readFact(s);
    if (fact?.kind && fact.name) { out.push({ type: 'thing', kind: fact.kind, name: fact.name, favorite: !!fact.favorite, text: s }); continue; }
    for (const [re, make, replaces] of LOCAL) {
      const m = re.exec(s);
      if (m) { out.push({ type: 'fact', text: make(m), replaces }); break; }
    }
  }
  return out;
}

/* ---------------- asking the quick lane ---------------- */

const SYSTEM = `You keep the long-term memory of a personal assistant. Read the person's latest message (and the assistant's reply for context) and list only what is worth remembering about THE PERSON for future conversations.

Keep: lasting facts about them (who they are, where they live, work, study, family and pets, what they own, health facts they volunteered such as allergies, beliefs, goals, routines, important dates), clear likes and dislikes, and how they want the assistant to answer (length, tone, format, units, language, what to avoid).
Skip: questions, one-off tasks, moods, anything temporary ("I'm tired today"), hypotheticals, role-play, facts about the world, what a web page or tool said, other people's private details beyond their relation to the person, and anything already in "Already known". Never keep passwords, card, account or ID numbers.
Only what the person actually said or plainly implied; never guess. Never infer a response preference from the assistant's own wording, questions or offers. A route origin does not establish where the person lives.

Reply with JSON only:
{"facts":[{"text":"short third-person sentence, e.g. Lives in Ikeja, Lagos.","kind":"optional thing kind such as Song, Music artist, Composer, Book, Movie, Dish, Pet, Car, Person","name":"the thing's name when kind is set","favorite":false,"replaces":"optional: the Already-known line this updates"}],"style":["how they want answers, e.g. Prefers short answers without bullet points."]}
Return {"facts":[],"style":[]} when there is nothing.`;

/** Parses the model's reply; tolerant of fences and chatter around the JSON. */
export function parseLearned(reply) {
  const raw = String(reply || '');
  const at = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (at < 0 || end <= at) return { facts: [], style: [] };
  let v;
  try { v = JSON.parse(raw.slice(at, end + 1)); } catch { return { facts: [], style: [] }; }
  const clip = (s, n) => String(s).replace(/\s+/g, ' ').trim().slice(0, n);
  const sentence = (s, n) => { const t = clip(s, n); return /[.!?]$/.test(t) ? t : `${t}.`; };
  const facts = (Array.isArray(v?.facts) ? v.facts : []).slice(0, 6).map(f => (typeof f === 'string' ? { text: f } : f)).filter(f => f && typeof f.text === 'string' && f.text.trim().length > 3)
    .map(f => ({ text: sentence(f.text, 200), kind: f.kind ? tidy(f.kind).slice(0, 40) : '', name: f.name ? tidy(f.name).slice(0, 100) : '', favorite: f.favorite === true, replaces: f.replaces ? clip(f.replaces, 200) : '' }))
    .filter(f => !SECRET.test(`${f.text} ${f.name}`));
  const style = (Array.isArray(v?.style) ? v.style : []).slice(0, 3).filter(s => typeof s === 'string' && s.trim().length > 5).map(s => sentence(s, 200)).filter(s => !SECRET.test(s));
  return { facts, style };
}

/* ---------------- keeping it ---------------- */

function known() {
  const graph = readMind();
  return {
    graph,
    memory: graph.entities.filter(isAssistantMemoryEntity).map(e => ({ id: e.id, text: e.content || e.name })),
    things: graph.entities.filter(e => e.status === 'active' && e.type !== 'Memory' && e.type !== 'Desk' && e.type !== 'Note'),
  };
}

function keepMemory(text, { category = 'fact', replaces = null, turnId = '' } = {}) {
  const { memory } = known();
  if (memory.some(m => similar(m.text, text))) return null;
  // "I moved to Abuja" updates "Lives in Lagos" rather than sitting beside it.
  const old = replaces ? memory.find(m => (replaces instanceof RegExp ? replaces.test(m.text) : similar(m.text, replaces))) : null;
  const source = addMindSource({ kind: 'assistant', ref: turnId, excerpt: '' });
  const e = upsertMindEntity({ type: 'Memory', name: text.slice(0, 100), content: text, memoryType: 'learned', importance: category === 'style' ? .8 : .65, confidence: .85, properties: { origin: 'assistant', learned: true, category }, sourceIds: [source.id], deduplicate: false });
  if (old) { try { supersedeMindEntity(old.id, e.id); } catch { forgetMindEntity(old.id); } }
  return { id: e.id, text, where: category === 'style' ? 'how you like answers' : 'memory', replaced: old?.text };
}

function keepThing(f, turnId) {
  const { things } = known();
  if (things.some(e => norm(e.name) === norm(f.name) && (!f.kind || norm(e.type) === norm(f.kind)))) return null;
  try {
    const r = fileInMind({ name: f.name, kind: f.kind, favorite: f.favorite, content: f.text, memoryType: 'learned', confidence: .85, source: { kind: 'assistant', ref: turnId } });
    return { id: r.entity?.id, text: f.text || `${f.name} (${r.kind})`, where: r.room || 'Mind', thing: true };
  } catch { return null; }
}

/** Files what was learned; returns what was kept (for the "Remembered" note). */
function applyLearned({ facts = [], style = [] } = {}, { turnId = '' } = {}) {
  const kept = [];
  for (const f of facts) {
    const r = f.kind && f.name ? keepThing(f, turnId) : keepMemory(f.text, { replaces: f.replaces || null, turnId });
    if (r) kept.push(r);
  }
  for (const s of style) { const r = keepMemory(s, { category: 'style', turnId }); if (r) kept.push(r); }
  if (kept.length) { try { afterMindCommit(() => window.dispatchEvent(new CustomEvent('toolbox:assistant-memory', { detail: { learned: kept } }))); } catch { /* no window */ } }
  return kept;
}

/** Takes back something just learned (the Undo on the note). */
export function unlearn(ids = []) { return withMindWrite(() => {
  for (const id of ids) if (id) { try { forgetMindEntity(id); } catch { /* already gone */ } }
  try { afterMindCommit(() => window.dispatchEvent(new CustomEvent('toolbox:assistant-memory', { detail: { unlearned: ids } }))); } catch { /* no window */ }
}); }

/**
 * Looks back at one finished turn and keeps what lasts.
 *   userText    what the person wrote
 *   replyText   what the Assistant answered (context only)
 *   toolNames   tools the turn used: if it already saved a memory, there is nothing to add
 *   turnId      the turn's id, so the model step is part of that turn, not a new message
 *   turn        gatewayTurn (injected for tests)
 */
export async function learnFromTurn({ userText = '', replyText = '', toolNames = [], turnId = '', turn = null, now = Date.now(), signal } = {}) {
  const accountKey = mindAccountKey();
  const text = String(userText || '').trim();
  if (!worthLearning(text)) return [];
  if (toolNames.some(n => n === 'update_memory' || n === 'mind')) return [];

  // Clear sentences first: no model, no wait.
  const local = localFacts(text);
  const kept = await withMindWrite(() => applyLearned({
    facts: local.map(f => (f.type === 'thing' ? { text: f.text, kind: f.kind, name: f.name, favorite: f.favorite } : { text: f.text, replaces: f.replaces || '' })),
    style: [],
  }, { turnId }), { accountKey });
  // Everything the sentence rules covered is done; a long or subtle message still goes to the model.
  const covered = local.length && sentences(text).length <= local.length && !STYLE.test(text);
  if (covered || !turn) return kept;

  const log = readLog();
  const day = new Date(now).toISOString().slice(0, 10);
  if (log.day !== day) { log.day = day; log.count = 0; }
  if (log.count >= DAILY_MODEL_LIMIT || now - (log.last || 0) < GAP_MS) return kept;
  log.count++; log.last = now; writeLog(log);

  const { memory, things } = known();
  const already = [...memory.map(m => m.text), ...things.slice(-40).map(e => `${e.type}: ${e.name}`)].slice(-80);
  const user = `Already known:\n${already.length ? already.map(a => `- ${a}`).join('\n') : '- (nothing yet)'}\n\nPerson's message:\n"""${text.slice(0, 2500)}"""\n\nAssistant's reply (context only):\n"""${String(replyText || '').slice(0, 600)}"""`;
  let reply = '';
  try {
    const r = await turn({ messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], mode: 'quick', turnId: turnId || undefined, signal });
    reply = r?.text ?? r?.content ?? (typeof r === 'string' ? r : '');
  } catch { return kept; }
  const learned = parseLearned(reply);
  // The model must not turn its own helpful-sounding offers into a preference feedback loop.
  if (!STYLE.test(text)) learned.style = [];
  return [...kept, ...await withMindWrite(() => applyLearned(learned, { turnId }), { accountKey })];
}
