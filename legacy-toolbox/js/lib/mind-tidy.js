/* ============================================================
   TOOLBOX — Tidy suggestions for Mind

   Every room, desk and thing has a suggestions button in its banner.
   It offers ways to organise what is there:

     "Change 4 Artists to Music artist"
     "Move 3 movies to a room called Movies"
     "Gather 6 songs on a desk called Songs"
     "Rename this room to Music"
     "Merge the two Danse Macabre"

   Two sources:
     - local rules (instant, free, always there), and
     - a small, fast model (the gateway's quick lane: Groq's gpt-oss-20b
       first, then Gemini Flash-Lite — capable enough for this, with the
       most generous free allowances) asked only when the panel opens,
       and cached until what it looked at changes.

   Every suggestion is one plain action this file knows how to apply,
   and is checked against the graph before it is shown or applied, so a
   model can never name something that is not there.
   ============================================================ */

import { readMind, writeMind, roomEntities, mindKinds } from './mind-store.js';
import { resolveKind, canonicalKind, kindInfo, KINDS, DOMAINS } from './mind-kinds.js';

const CACHE = 'toolbox_mind_tidy_v1';
const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const uid = () => globalThis.crypto?.randomUUID?.() || 'mind-' + Math.random().toString(36).slice(2);
const plural = (n, word) => `${n} ${n === 1 ? word : pluralWord(word)}`;
export function pluralWord(word) {
  const w = String(word || '');
  if (/[^aeiou]y$/i.test(w)) return w.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(w)) return w + 'es';
  return w + 's';
}
const lower = (s) => String(s || '').toLowerCase();
const GENERIC_ROOM = /^(new room|room|untitled|misc|miscellaneous|stuff|things|other|others|random|general|inbox|unsorted|my room|room \d+)$/i;
const BROAD = new Set(['artist', 'media', 'custom', 'note', 'memory', 'idea', 'place', 'person', 'technology', 'project']);

/* ---------------- what a scope is ---------------- */

/** The things a suggestion can look at: a room (top level), a desk (what it holds) or one thing. */
export function scopeOf(graph, scope) {
  if (scope.kind === 'room') {
    const room = graph.rooms.find(r => r.id === scope.id);
    if (!room) return null;
    const items = roomEntities(graph, room).filter(e => e.type !== 'Desk');
    const desks = room.mode === 'manual' ? roomEntities(graph, room).filter(e => e.type === 'Desk') : [];
    return { ...scope, room, title: room.name, items, desks, manual: room.mode === 'manual' };
  }
  if (scope.kind === 'desk') {
    const desk = graph.entities.find(e => e.id === scope.id && e.type === 'Desk');
    if (!desk) return null;
    const items = graph.relationships.filter(r => r.status === 'active' && r.type === 'contains' && r.from === desk.id)
      .map(r => graph.entities.find(e => e.id === r.to)).filter(e => e?.status === 'active');
    const roomId = graph.memberships.find(m => m.entityId === desk.id)?.roomId;
    return { ...scope, desk, title: desk.name, items, room: graph.rooms.find(r => r.id === roomId) || null, manual: true };
  }
  const thing = graph.entities.find(e => e.id === scope.id && e.status === 'active');
  if (!thing) return null;
  const rooms = graph.rooms.filter(r => roomEntities(graph, r).some(e => e.id === thing.id));
  return { ...scope, thing, title: thing.name, items: [thing], rooms, manual: true };
}

/** A fingerprint of what a scope looks like; suggestions are kept until it changes. */
export function scopeHash(graph, scope) {
  const s = scopeOf(graph, scope);
  if (!s) return '';
  const rooms = graph.rooms.map(r => r.name).sort().join('|');
  const body = s.items.map(e => `${e.id}:${e.type}:${e.name}`).sort().join('|') + '#' + (s.title || '') + '#' + rooms + '#' + (s.rooms || []).map(r => r.id).join(',');
  let h = 0; for (let i = 0; i < body.length; i++) h = (h * 31 + body.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/* ---------------- local rules ---------------- */

const domainOf = (type) => resolveKind(type)?.domain || null;
function dominant(items) {
  const n = {};
  // broad kinds (Artist, Person, Note…) say little about what a room is for
  for (const e of items) { const d = domainOf(e.type); if (d && !BROAD.has(lower(e.type))) n[d] = (n[d] || 0) + 1; }
  const ranked = Object.entries(n).sort((a, b) => b[1] - a[1]);
  const [d, c] = ranked[0] || [];
  if (!d || c < 2 || (ranked[1] && ranked[1][1] === c)) return null;
  return { domain: d, count: c, share: c / Math.max(1, items.length) };
}
/** A narrower kind for a broad one in a part of life: "Artist" among music → "Music artist". */
function narrower(type, domain) {
  if (!domain || !BROAD.has(lower(type))) return null;
  const word = slug(type);
  const pool = KINDS.filter(k => k.domain === domain && !k.hidden && lower(k.name) !== lower(type));
  return pool.find(k => slug(k.name).split(' ').includes(word)) || pool.find(k => k.synonyms.some(s => slug(s) === word)) || null;
}
const domainName = (id) => DOMAINS.find(d => d.id === id)?.name || '';

/** Suggestions from simple rules about what is in the scope. Fast, free and always available. */
export function localSuggestions(graph, scope) {
  const s = scopeOf(graph, scope);
  if (!s) return [];
  const out = [];
  const items = s.items;
  const dom = dominant(items);

  // 1. Broad kinds in a room that is clearly about one part of life.
  if (dom && items.length >= 2) {
    const groups = new Map();
    for (const e of items) {
      const better = narrower(e.type, dom.domain);
      if (better) { const g = groups.get(better.name) || []; g.push(e); groups.set(better.name, g); }
    }
    for (const [to, list] of groups) out.push({ action: { type: 'retype', items: list.map(e => e.id), to }, title: list.length === 1 ? `Make ${list[0].name} a ${lower(to)}` : `Change ${plural(list.length, list[0].type)} to ${pluralWord(to)}`, detail: `They sit with other ${kindInfo(to).domainName.toLowerCase()} things.` });
  }

  if (scope.kind === 'room' || scope.kind === 'desk') {
    // 2. A cluster that belongs somewhere else.
    if (items.length >= 4 && dom) {
      const byKind = new Map();
      for (const e of items) { const k = resolveKind(e.type); if (!k || k.domain === dom.domain || BROAD.has(lower(e.type)) || narrower(e.type, dom.domain)) continue; const g = byKind.get(k.name) || []; g.push(e); byKind.set(k.name, g); }
      for (const [kind, list] of byKind) if (list.length >= 2 && list.length <= items.length / 2) {
        const target = pluralWord(kind);
        const existing = graph.rooms.find(r => r.mode === 'manual' && r.id !== s.room?.id && (slug(r.name) === slug(target) || slug(r.name) === slug(kindInfo(kind).room)));
        const name = existing?.name || target;
        out.push({ action: { type: 'move', items: list.map(e => e.id), room: name }, title: `Move ${plural(list.length, lower(kind))} to ${existing ? name : `a room called ${name}`}`, detail: `${s.title} is mostly ${domainName(dom.domain).toLowerCase()}.` });
      }
    }
    // 3. Many of one kind in a busy room: a desk keeps them together.
    if (scope.kind === 'room' && s.manual && items.length >= 8) {
      const byType = new Map();
      for (const e of items) byType.set(e.type, [...(byType.get(e.type) || []), e]);
      const onDesks = new Set(graph.memberships.filter(m => m.roomId === s.room.id && m.parentId).map(m => m.entityId));
      for (const [type, list] of byType) {
        const loose = list.filter(e => !onDesks.has(e.id));
        if (loose.length >= 4 && byType.size > 1) out.push({ action: { type: 'group', items: loose.map(e => e.id), name: pluralWord(type) }, title: `Gather ${plural(loose.length, lower(type))} on a desk`, detail: `A desk called ${pluralWord(type)} keeps them together inside ${s.title}.` });
      }
    }
    // 4. A room with a name that says nothing.
    if (scope.kind === 'room' && s.manual && GENERIC_ROOM.test(s.room.name.trim()) && dom && dom.share >= .6) {
      const name = kindInfo(items.find(e => domainOf(e.type) === dom.domain).type).room;
      if (name && !graph.rooms.some(r => slug(r.name) === slug(name))) out.push({ action: { type: 'rename_room', room: s.room.id, name }, title: `Rename this room to ${name}`, detail: `Most of what is here is ${name.toLowerCase()}.` });
    }
  }

  // 5. The same thing twice.
  const seen = new Map();
  for (const e of items) { const k = slug(e.name); seen.set(k, [...(seen.get(k) || []), e]); }
  for (const list of seen.values()) if (list.length > 1) out.push({ action: { type: 'merge', items: list.map(e => e.id) }, title: `Merge the ${list.length} “${list[0].name}”`, detail: 'Keeps one, with everything the others knew.' });

  // 6. A thing that lives nowhere.
  if (scope.kind === 'thing' && !s.rooms.length && s.thing.type !== 'Desk') {
    const info = kindInfo(s.thing.type, mindKinds(graph));
    const fit = graph.rooms.find(r => r.mode === 'manual' && (slug(r.name) === slug(info.room) || roomEntities(graph, r).some(e => e.type === s.thing.type && e.id !== s.thing.id)));
    const name = fit?.name || info.room;
    if (name) out.push({ action: { type: 'move', items: [s.thing.id], room: name, keep: true }, title: `File it in ${name}`, detail: fit ? `${name} already holds things like it.` : `A new room for ${info.domainName.toLowerCase()}.` });
  }
  return finish(graph, scope, out, 'rules');
}

/* ---------------- the model ---------------- */

const SYSTEM = `You organise a person's personal knowledge base ("Mind"). It has rooms (areas of life), desks (groups inside a room) and things (each with a kind such as Song, Music artist, Movie, Dish, Person).
Look at the scope you are given and suggest at most 5 changes that make it clearly better organised. Only suggest what is genuinely useful; an empty list is fine.
Allowed actions (use item numbers from the list you are given):
- {"type":"retype","items":[1,2],"to":"Music artist"}   give things a more accurate kind
- {"type":"move","items":[3,4],"room":"Movies"}        move things to another room (existing or new); they leave this room
- {"type":"group","items":[5,6,7],"name":"Classical"}  gather things on a desk inside this room
- {"type":"rename_room","name":"Music"}                rename the room being looked at
- {"type":"merge","items":[8,9]}                        the same thing entered twice
Use precise kinds ("Music artist" for singers and bands' members, "Visual artist" for painters, "Movie", "TV show", "Book", "Dish", "Restaurant"…).
Reply with JSON only: {"suggestions":[{"title":"Change 3 artists to Music artists","detail":"short reason","action":{...}}]}`;

function describe(graph, s) {
  const lines = s.items.slice(0, 80).map((e, i) => {
    const props = Object.entries(e.properties || {}).filter(([k]) => k !== 'origin').slice(0, 3).map(([k, v]) => `${k}=${String(v).slice(0, 30)}`).join(', ');
    return `${i + 1}. ${e.name} [${e.type}]${props ? ` (${props})` : ''}${e.content ? ` — ${String(e.content).replace(/\s+/g, ' ').slice(0, 70)}` : ''}`;
  });
  const where = s.kind === 'room' ? `Room "${s.title}"${s.manual ? '' : ' (smart room: fills itself by a rule; do not move things out of it)'}` : s.kind === 'desk' ? `Desk "${s.title}"${s.room ? ` in room "${s.room.name}"` : ''}` : `Thing "${s.title}" [${s.thing.type}], in rooms: ${s.rooms.map(r => r.name).join(', ') || 'none'}`;
  const rooms = graph.rooms.map(r => `${r.name}${r.mode === 'smart' ? ' (smart)' : ''}`).join(', ') || 'none';
  return `${where}\nOther rooms: ${rooms}\n${s.desks?.length ? `Desks here: ${s.desks.map(d => d.name).join(', ')}\n` : ''}Items:\n${lines.join('\n') || '(empty)'}`;
}

/** Pulls the first JSON object out of a model reply. */
export function parseReply(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const start = t.indexOf('{');
  if (start < 0) return [];
  for (let end = t.lastIndexOf('}'); end > start; end = t.lastIndexOf('}', end - 1)) {
    try { const v = JSON.parse(t.slice(start, end + 1)); return Array.isArray(v?.suggestions) ? v.suggestions : []; } catch { /* try a shorter span */ }
  }
  return [];
}

/** Model suggestions, numbered items mapped back to ids. `turn` is the gateway call (injected for tests). */
export async function modelSuggestions(graph, scope, { turn, signal } = {}) {
  const s = scopeOf(graph, scope);
  if (!s || !s.items.length || !turn) return [];
  const reply = await turn({ messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: describe(graph, s) }], mode: 'quick', signal });
  const raw = parseReply(reply?.text);
  const list = s.items.slice(0, 80);
  const out = [];
  for (const r of raw.slice(0, 6)) {
    const a = r?.action;
    if (!a || typeof a !== 'object') continue;
    const ids = (Array.isArray(a.items) ? a.items : []).map(n => list[Number(n) - 1]?.id).filter(Boolean);
    const action = { type: String(a.type || ''), items: [...new Set(ids)] };
    if (a.to) action.to = canonicalKind(String(a.to)).slice(0, 60);
    if (a.room) action.room = String(a.room).trim().slice(0, 60);
    if (a.name) action.name = String(a.name).trim().slice(0, 60);
    if (action.type === 'rename_room' && s.kind === 'room') action.room = s.room.id;
    if (scope.kind === 'thing' && !action.items.length && ['retype', 'move'].includes(action.type)) action.items = [s.thing.id];
    if (scope.kind === 'thing' && action.type === 'move') action.keep = true;
    out.push({ action, title: String(r.title || '').trim().slice(0, 90), detail: String(r.detail || '').trim().slice(0, 160) });
  }
  return finish(graph, scope, out, 'model');
}

/* ---------------- checking ---------------- */

/** Is the action still possible on this graph, and does it change anything? */
export function validAction(graph, a, scope) {
  if (!a || typeof a !== 'object') return false;
  const live = (id) => graph.entities.some(e => e.id === id && e.status === 'active' && e.type !== 'Desk');
  const items = Array.isArray(a.items) ? a.items : [];
  switch (a.type) {
    case 'retype': return !!a.to && items.length > 0 && items.every(live) && items.some(id => graph.entities.find(e => e.id === id).type !== a.to);
    case 'move': {
      if (!a.room || !items.length || !items.every(live)) return false;
      const target = graph.rooms.find(r => slug(r.name) === slug(a.room));
      if (target?.mode === 'smart') return false;
      if (scope?.kind === 'room') { const here = graph.rooms.find(r => r.id === scope.id); if (here?.mode !== 'manual' || (target && target.id === here.id)) return false; }
      return !target || items.some(id => !graph.memberships.some(m => m.roomId === target.id && m.entityId === id));
    }
    case 'group': return scope?.kind === 'room' && !!a.name && items.length >= 2 && items.every(live) && graph.rooms.find(r => r.id === scope.id)?.mode === 'manual';
    case 'rename_room': { const room = graph.rooms.find(r => r.id === a.room); return !!room && !!a.name && slug(a.name) !== slug(room.name); }
    case 'merge': return items.length >= 2 && items.every(live);
    default: return false;
  }
}

function finish(graph, scope, list, from) {
  const seen = new Set();
  const out = [];
  for (const s of list) {
    if (!s.title || !validAction(graph, s.action, scope)) continue;
    const key = `${s.action.type}:${[...(s.action.items || [])].sort().join(',')}:${lower(s.action.to || s.action.room || s.action.name || '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...s, id: key, from });
  }
  return out;
}

/* ---------------- applying ---------------- */

/** Applies one suggestion. Returns a short sentence saying what changed. */
export function applySuggestion(suggestion, scope) {
  const graph = readMind();
  const a = suggestion?.action;
  if (!validAction(graph, a, scope)) throw new Error('This suggestion no longer fits what is in Mind.');
  const stamp = Date.now();
  const byId = (id) => graph.entities.find(e => e.id === id);
  const items = (a.items || []).map(byId).filter(Boolean);
  let said = '';
  if (a.type === 'retype') {
    for (const e of items) { e.type = a.to; e.updatedAt = stamp; }
    said = `${plural(items.length, 'thing')} now ${items.length === 1 ? 'is a' : 'are'} ${items.length === 1 ? lower(a.to) : pluralWord(lower(a.to))}.`;
  }
  if (a.type === 'move') {
    let room = graph.rooms.find(r => slug(r.name) === slug(a.room));
    if (!room) { room = { id: uid(), name: a.room, mode: 'manual', rule: null, createdAt: stamp, updatedAt: stamp }; graph.rooms.push(room); }
    const from = scope?.kind === 'room' ? scope.id : scope?.kind === 'desk' ? graph.memberships.find(m => m.entityId === scope.id)?.roomId : null;
    for (const e of items) {
      if (!a.keep && from) {
        graph.memberships = graph.memberships.filter(m => !(m.roomId === from && m.entityId === e.id));
        // off any desk in the room it left
        const desks = new Set(graph.memberships.filter(m => m.roomId === from).map(m => m.entityId));
        for (const r of graph.relationships) if (r.status === 'active' && r.type === 'contains' && r.to === e.id && desks.has(r.from)) { r.status = 'removed'; r.updatedAt = stamp; }
      }
      if (!graph.memberships.some(m => m.roomId === room.id && m.entityId === e.id)) graph.memberships.push({ id: uid(), roomId: room.id, entityId: e.id, parentId: null, createdAt: stamp });
    }
    said = `Moved ${plural(items.length, 'thing')} to ${room.name}.`;
  }
  if (a.type === 'group') {
    const room = graph.rooms.find(r => r.id === scope.id);
    let desk = graph.entities.find(e => e.status === 'active' && e.type === 'Desk' && slug(e.name) === slug(a.name) && graph.memberships.some(m => m.roomId === room.id && m.entityId === e.id));
    if (!desk) {
      desk = { id: uid(), type: 'Desk', name: a.name, content: '', properties: {}, createdAt: stamp, updatedAt: stamp, confidence: 1, importance: .5, access: 'private', memoryType: 'explicit', status: 'active', sourceIds: [] };
      graph.entities.push(desk);
      graph.memberships.push({ id: uid(), roomId: room.id, entityId: desk.id, parentId: null, createdAt: stamp });
    }
    for (const e of items) {
      graph.memberships = graph.memberships.filter(m => !(m.roomId === room.id && m.entityId === e.id));
      graph.memberships.push({ id: uid(), roomId: room.id, entityId: e.id, parentId: desk.id, createdAt: stamp });
      if (!graph.relationships.some(r => r.status === 'active' && r.type === 'contains' && r.from === desk.id && r.to === e.id)) graph.relationships.push({ id: uid(), from: desk.id, to: e.id, type: 'contains', properties: {}, confidence: 1, importance: .5, status: 'active', sourceIds: [], createdAt: stamp, updatedAt: stamp });
    }
    said = `Gathered ${plural(items.length, 'thing')} on ${desk.name}.`;
  }
  if (a.type === 'rename_room') {
    const room = graph.rooms.find(r => r.id === a.room);
    room.name = a.name; room.updatedAt = stamp;
    said = `Renamed the room to ${a.name}.`;
  }
  if (a.type === 'merge') {
    // keep the one with the most in it; the rest pass on what they knew and are marked replaced
    const [keep, ...rest] = [...items].sort((x, y) => (String(y.content || '').length + Object.keys(y.properties || {}).length * 20) - (String(x.content || '').length + Object.keys(x.properties || {}).length * 20));
    for (const e of rest) {
      if (e.content && !String(keep.content || '').includes(e.content)) keep.content = [keep.content, e.content].filter(Boolean).join('\n\n');
      keep.properties = { ...e.properties, ...keep.properties };
      keep.sourceIds = [...new Set([...(keep.sourceIds || []), ...(e.sourceIds || [])])];
      for (const m of graph.memberships) if (m.entityId === e.id && !graph.memberships.some(x => x.roomId === m.roomId && x.entityId === keep.id)) m.entityId = keep.id;
      graph.memberships = graph.memberships.filter(m => m.entityId !== e.id);
      for (const r of graph.relationships) { if (r.from === e.id) r.from = keep.id; if (r.to === e.id) r.to = keep.id; }
      graph.relationships = graph.relationships.filter(r => r.from !== r.to);
      e.status = 'superseded'; e.supersededBy = keep.id; e.updatedAt = stamp;
    }
    keep.updatedAt = stamp;
    said = `Merged into one ${keep.name}.`;
  }
  writeMind(graph);
  return said;
}

/* ---------------- cache ---------------- */

const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || '{}') || {}; } catch { return {}; } };
const keyOf = (scope) => `${scope.kind}:${scope.id}`;
export function cachedModel(graph, scope) {
  const c = readCache()[keyOf(scope)];
  if (!c || c.hash !== scopeHash(graph, scope)) return null;
  return finish(graph, scope, c.items || [], 'model').filter(s => !(c.dismissed || []).includes(s.id));
}
export function storeModel(graph, scope, items) {
  const all = readCache();
  const prev = all[keyOf(scope)];
  all[keyOf(scope)] = { hash: scopeHash(graph, scope), at: Date.now(), items: items.map(({ action, title, detail }) => ({ action, title, detail })), dismissed: prev?.hash === scopeHash(graph, scope) ? prev.dismissed || [] : [] };
  // keep the 60 most recent scopes
  const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
  for (const k of keys.slice(60)) delete all[k];
  try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch { /* cache only */ }
}
/**
 * After one suggestion is applied the room's contents change, which used to throw the rest of
 * the Assistant's suggestions away (and ask again). The others carry over to the new contents;
 * any that no longer fit drop out when they are next read.
 */
export function carryOver(before, scope, appliedId) {
  const all = readCache(), k = keyOf(scope), c = all[k];
  if (!c || c.hash !== scopeHash(before, scope)) return;
  c.items = (c.items || []).filter(it => finish(before, scope, [it], 'model')[0]?.id !== appliedId);
  c.hash = scopeHash(readMind(), scope);
  c.at = Date.now();
  try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch { /* cache only */ }
}

export function dismissSuggestion(scope, id) {
  const all = readCache(), k = keyOf(scope);
  all[k] = all[k] || { hash: '', items: [], dismissed: [] };
  all[k].dismissed = [...new Set([...(all[k].dismissed || []), id])].slice(-50);
  all[k].dismissedRules = [...new Set([...(all[k].dismissedRules || []), id])].slice(-50);
  try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch { /* cache only */ }
}
export const dismissedRules = (scope) => readCache()[keyOf(scope)]?.dismissedRules || [];
