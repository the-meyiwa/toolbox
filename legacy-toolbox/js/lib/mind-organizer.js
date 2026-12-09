/* ============================================================
   TOOLBOX — Filing things in Mind

   When the Assistant learns something about you ("my favourite song
   is Danse Macabre"), it should not drop it in a pile. It looks at
   how Mind is already arranged and files the thing there:

     1. Is there a room that already holds this kind of thing, or is
        named for it ("Songs", "Music", "Favourites")? Use it.
     2. If not, make the room this sort of thing belongs in ("Music"
        for songs, "Food & drink" for dishes) and file it there.
     3. Favourites also get a "Favorites" room that fills itself from
        everything marked favourite.

   `inspectMind` is what the Assistant reads first; `fileInMind` does
   the filing and says what it did, so the answer can be honest
   ("Saved Danse Macabre under Songs in Music"). Nothing is deleted
   and nothing moves: an existing thing keeps the rooms it is in.
   ============================================================ */

import { readMind, upsertMindEntity, addMindRoom, addMindMembership, addMindSource, roomEntities, mindKinds, defineMindKind } from './mind-store.js';
import { resolveKind, canonicalKind, kindInfo, canonicalKey } from './mind-kinds.js';

const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const stem = (w) => w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
const words = (s) => slug(s).split(' ').filter(Boolean).map(stem);
const FAVORITES = 'Favorites';
const isFavRoom = (r) => /^fav(?:ou?rites?)?$/.test(slug(r.name)) || /\bfavou?rites?\b/.test(slug(r.name));

/* ---------------- looking before filing ---------------- */

/**
 * How Mind is arranged right now, for the Assistant to read before it files anything.
 * Every room with how many things it holds, which kinds they are and a few names.
 */
export function inspectMind(graph = readMind()) {
  const rooms = graph.rooms.map(room => {
    const things = roomEntities(graph, room).filter(e => e.type !== 'Desk');
    const kinds = {};
    for (const e of things) kinds[e.type] = (kinds[e.type] || 0) + 1;
    return { id: room.id, name: room.name, smart: room.mode === 'smart', rule: room.mode === 'smart' ? room.rule : undefined, count: things.length, kinds, examples: things.slice(0, 4).map(e => e.name) };
  });
  const kinds = {};
  for (const e of graph.entities) if (e.status === 'active' && e.type !== 'Desk') kinds[e.type] = (kinds[e.type] || 0) + 1;
  return { rooms, kinds, yourKinds: mindKinds(graph).map(k => ({ name: k.name, properties: k.properties })), total: Object.values(kinds).reduce((a, b) => a + b, 0) };
}

/** A room that already suits this kind of thing, with why; null when Mind has no place for it yet. */
export function findRoomFor(graph, kind, hint = '') {
  const info = kindInfo(kind, mindKinds(graph));
  const names = new Set([info.name, ...info.synonyms.slice(0, 6), info.room, info.domainName, hint].filter(Boolean).flatMap(n => [slug(n), words(n).join(' ')]));
  const kindWords = new Set(words(info.name));
  let best = null;
  for (const room of graph.rooms) {
    if (room.mode !== 'manual' || isFavRoom(room)) continue;
    const here = roomEntities(graph, room).filter(e => e.type !== 'Desk');
    let score = 0, why = '';
    const same = here.filter(e => slug(e.type) === slug(info.name)).length;
    if (same) { score = 100 + Math.min(same, 20); why = `already holds ${same} ${info.name.toLowerCase()}${same > 1 ? 's' : ''}`; }
    const rw = words(room.name), rs = rw.join(' ');
    if (hint && slug(room.name) === slug(hint)) { score = Math.max(score, 120); why = why || 'you named it'; }
    else if (names.has(slug(room.name)) || names.has(rs)) { score = Math.max(score, 80); why = why || `named for this (${room.name})`; }
    else if (rw.some(w => kindWords.has(w)) && rw.length <= 3) { score = Math.max(score, 60); why = why || `its name fits (${room.name})`; }
    else if (here.length) {
      // a room full of the same part of life: songs, albums and bands share "Music"
      const dom = here.filter(e => resolveKind(e.type)?.domain === info.domain).length;
      if (dom && dom >= here.length / 2) { score = Math.max(score, 55 + Math.min(dom, 10)); why = why || `holds other ${info.domainName.toLowerCase()} things`; }
    }
    if (score && (!best || score > best.score)) best = { room, score, why };
  }
  return best && best.score >= 55 ? best : null;
}

/* ---------------- reading a sentence ---------------- */

const SECRET = /\b(password|passcode|pin|cvv|card number|account number|bvn|nin)\b|\b\d{10,19}\b/i;
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’.!?,;]+$/g, '').trim();

/**
 * A plain sentence → a thing to file, when it states a preference or a fact with a clear subject:
 *   "My favourite song is Danse Macabre"   → Song "Danse Macabre", favourite
 *   "I love jollof rice"                   → Dish "jollof rice"? (no: needs a known kind, else stays a Memory)
 *   "My dog's name is Rex"                 → Pet "Rex"
 * Anything it is not sure about returns null and is kept as a plain memory.
 */
export function readFact(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 240) return null;
  let m = /^(?:my|our)\s+(?:all[- ]time\s+|current\s+|top\s+|number one\s+|#1\s+)?(?:favou?rite|fav)\s+([a-z][a-z' -]{1,34}?)\s+(?:is|are|was|would be|has to be)\s+(.{2,100})$/i.exec(t);
  if (m) return { kind: canonicalKind(m[1]), name: tidy(m[2]), favorite: true, content: t };
  m = /^(?:i\s+(?:really\s+)?(?:love|like|enjoy|prefer|adore)\s+(?:listening to|watching|reading|playing|eating|drinking)?\s*)(.{2,80})$/i.exec(t);
  if (m) { const name = tidy(m[1]); return { kind: '', name, preference: true, content: t }; }
  m = /^(?:my|our)\s+([a-z][a-z' -]{1,30}?)(?:'s)?\s+name\s+is\s+(.{2,60})$/i.exec(t);
  if (m && resolveKind(m[1])) return { kind: canonicalKind(m[1]), name: tidy(m[2]), content: t };
  m = /^(?:my|our)\s+([a-z][a-z' -]{1,30}?)\s+(?:is|are)\s+(?:a|an|the)?\s*(.{2,80})$/i.exec(t);
  if (m && resolveKind(m[1]) && !/^(?:favou?rite|fav)\b/i.test(m[1])) return { kind: canonicalKind(m[1]), name: tidy(m[2]), content: t };
  return null;
}

/* ---------------- filing ---------------- */

function ensureRoom(graph, kind, hint) {
  // An explicitly requested destination takes precedence over inferred matches.
  if (hint) {
    const named = graph.rooms.find(r => r.mode === 'manual' && slug(r.name) === slug(hint));
    return { room: named || addMindRoom(hint), created: !named, why: 'you named it' };
  }
  const found = findRoomFor(graph, kind, hint);
  if (found) return { room: found.room, created: false, why: found.why };
  const info = kindInfo(kind, mindKinds(graph));
  const name = hint || (info.custom ? info.name + 's' : info.room);
  const same = graph.rooms.find(r => r.mode === 'manual' && slug(r.name) === slug(name));
  if (same) return { room: same, created: false, why: 'it fits' };
  return { room: addMindRoom(name), created: true, why: hint ? 'you asked for it' : `where ${info.domainName.toLowerCase()} things go` };
}

function ensureFavoritesRoom() {
  const graph = readMind();
  const own = graph.rooms.find(isFavRoom);
  if (own) return { room: own, created: false };
  return { room: addMindRoom(FAVORITES, { mode: 'smart', rule: { property: 'favorite', value: true } }), created: true };
}

/**
 * Files one thing in Mind where it belongs and reports what happened.
 *   name         what it is called ("Danse Macabre")
 *   kind         what kind of thing ("Song"); anything is allowed, unknown kinds become the person's own
 *   room         a room the person named (used or created)
 *   favorite     mark as a favourite (also shows in the Favorites room)
 *   content      a sentence of context
 *   properties   extra facts ({ artist: 'Saint-Saëns' }), tidied to the kind's usual names
 *   source       { kind, ref } for provenance
 */
export function fileInMind(input = {}) {
  const name = tidy(input.name).slice(0, 120);
  if (!name) throw new Error('Name the thing to remember.');
  if (SECRET.test(`${name} ${input.content || ''}`)) throw new Error('Sensitive secrets cannot be stored in Mind.');
  const graph = readMind();
  const asked = tidy(input.kind || input.type);
  const prior = input.entityId ? graph.entities.find(e => e.id === input.entityId) : null;
  const kind = canonicalKind(asked) || prior?.type || 'Memory';
  const info = kindInfo(kind, mindKinds(graph));
  const custom = !resolveKind(kind) && !mindKinds(graph).some(k => slug(k.name) === slug(kind)) && kind !== 'Memory';

  const props = {};
  for (const [k, v] of Object.entries(input.properties && typeof input.properties === 'object' ? input.properties : {})) {
    if (v == null || v === '') continue;
    props[canonicalKey(k) === slug(k) ? String(k).trim() : canonicalKey(k)] = typeof v === 'object' ? JSON.stringify(v) : v;
  }
  if (input.favorite) props.favorite = true;
  if (custom && !input.dryRun) defineMindKind(kind, Object.keys(props).filter(k => k !== 'favorite'), tidy(input.room));
  const source = addMindSource({ kind: input.source?.kind || 'assistant', ref: input.source?.ref || '', excerpt: '' });
  const entity = upsertMindEntity({
    id: input.entityId, name, type: kind, content: input.content, properties: props,
    memoryType: input.memoryType || 'learned', confidence: input.confidence, importance: input.importance ?? (input.favorite ? .8 : undefined), sourceIds: [source.id],
  });

  const moves = [];
  const fresh = readMind();
  const placed = fresh.memberships.filter(m => m.entityId === entity.id).map(m => fresh.rooms.find(r => r.id === m.roomId)).filter(Boolean);
  const wanted = tidy(input.room);
  if (!placed.length || wanted) {
    const hit = ensureRoom(fresh, kind, wanted);
    if (!placed.some(r => r.id === hit.room.id)) addMindMembership(hit.room.id, entity.id);
    moves.push({ room: hit.room.name, created: hit.created, why: hit.why });
  }
  let fav = null;
  if (props.favorite === true) { fav = ensureFavoritesRoom(); moves.push({ room: fav.room.name, created: fav.created, why: 'marked as a favourite', automatic: true }); }

  const primary = moves[0] || { room: placed[0]?.name || 'Mind', created: false, why: 'already filed' };
  const missing = info.properties.filter(p => !Object.keys(props).some(k => slug(k) === slug(p) || canonicalKey(k) === canonicalKey(p))).slice(0, 4);
  return {
    entity: readMind().entities.find(e => e.id === entity.id), kind, room: primary.room, rooms: moves,
    createdRoom: moves.some(m => m.created && !m.automatic) ? primary.room : null, customKind: custom || undefined,
    couldAdd: missing.length ? missing : undefined,
    message: `${name} saved as ${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind.toLowerCase()} in ${primary.room}${primary.created ? ' (new room)' : ''}${fav ? `, and in ${fav.room.name}` : ''}.`,
  };
}
