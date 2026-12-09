/* ============================================================
   TOOLBOX — Mind: select, drag, drop, and menus that suggest

   - Select: Ctrl/⌘- or Shift-click a card, drag a box over cards,
     or choose Select from a card's menu (phones). While anything is
     selected, a tap toggles a card instead of opening it.
   - The selection bar moves, re-kinds, connects, favourites or
     deletes everything selected at once.
   - Drag a card (or the selection) onto a room, a desk, or another
     thing: it moves there, goes on the desk, or gets connected. A
     dock of rooms appears while dragging, so any room is a target.
   - Right-click (long-press) suggests the likely next step first:
     the room it belongs in, the kind it probably is, the things it
     probably relates to, then everything else.
   ============================================================ */

import {
  withMindWrite, mindAccountKey, readMind, addMindRoom, addMindMembership, removeMindMembership, relateMindEntities, upsertMindEntity, forgetMindEntity, recallMind,
} from '../lib/mind-store.js';
import { findRoomFor } from '../lib/mind-organizer.js';
import { kindInfo, resolveKind } from '../lib/mind-kinds.js';
import { localSuggestions, applySuggestion, carryOver } from '../lib/mind-tidy.js';
import { openContextMenu } from '../lib/context-menu.js';
import { showDialog } from '../lib/dialog.js';
import { showToast } from '../utils.js';
import { icon } from '../lib/icons.js';

const CARD = '.mind-object[data-open-entity]';
const DRAG_TYPE = 'application/x-toolbox-mind';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------------- actions ---------------- */

/** Puts things in a room; from the room being viewed it is a move (they leave it). */
export function moveToRoom(ids, roomId, fromRoomId = null) {
  const graph = readMind(), room = graph.rooms.find(r => r.id === roomId);
  if (!room) throw new Error('That room no longer exists.');
  if (room.mode !== 'manual') throw new Error(`${room.name} fills itself; things can't be placed in it.`);
  let n = 0;
  for (const id of ids) {
    if (!graph.entities.some(e => e.id === id && e.status === 'active')) continue;
    addMindMembership(roomId, id);
    if (fromRoomId && fromRoomId !== roomId) removeMindMembership(fromRoomId, id);
    n++;
  }
  return `${plural(n, 'thing')} ${fromRoomId && fromRoomId !== roomId ? 'moved' : 'added'} to ${room.name}.`;
}

export function putOnDesk(ids, deskId) {
  const graph = readMind(), desk = graph.entities.find(e => e.id === deskId && e.type === 'Desk');
  if (!desk) throw new Error('That desk no longer exists.');
  const roomId = graph.memberships.find(m => m.entityId === deskId)?.roomId;
  let n = 0;
  for (const id of ids) {
    if (id === deskId) continue;
    if (roomId) { try { addMindMembership(roomId, id, deskId); } catch { /* smart room */ } }
    relateMindEntities(deskId, id, 'contains');
    n++;
  }
  return `${plural(n, 'thing')} put on ${desk.name}.`;
}

export function connectTo(ids, targetId) {
  const graph = readMind(), target = graph.entities.find(e => e.id === targetId);
  let n = 0;
  for (const id of ids) if (id !== targetId) { relateMindEntities(id, targetId); n++; }
  return `${plural(n, 'thing')} connected to ${target?.name || 'it'}.`;
}

/** Connects a handful of things to each other; a long list is chained in order instead. */
export function connectTogether(ids) {
  const list = [...ids];
  if (list.length < 2) throw new Error('Select two or more things to connect.');
  if (list.length <= 6) { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) relateMindEntities(list[i], list[j]); }
  else for (let i = 1; i < list.length; i++) relateMindEntities(list[i - 1], list[i]);
  return `Connected ${list.length} things.`;
}

export function setKind(ids, kind) {
  const graph = readMind();
  for (const id of ids) { const e = graph.entities.find(x => x.id === id); if (e) upsertMindEntity({ id, name: e.name, type: kind }); }
  return `${plural(ids.length, 'thing')} now ${kind}.`;
}

export function setFavorite(ids, on = true) {
  const graph = readMind();
  for (const id of ids) { const e = graph.entities.find(x => x.id === id); if (e) upsertMindEntity({ id, name: e.name, properties: { favorite: on } }); }
  return on ? `${plural(ids.length, 'thing')} added to Favorites.` : 'Removed from Favorites.';
}

/** The likely next steps for one thing, best first. */
export function suggestionsFor(graph, entity, { roomId = null, scope = null } = {}) {
  const out = [];
  const roomsOf = new Set(graph.memberships.filter(m => m.entityId === entity.id).map(m => m.roomId));
  // The room it belongs in.
  if (entity.type !== 'Desk') {
    // Judge rooms without this thing in them: otherwise the room it sits in "already holds one".
    const without = { ...graph, entities: graph.entities.filter(e => e.id !== entity.id), memberships: graph.memberships.filter(m => m.entityId !== entity.id) };
    const fit = findRoomFor(without, entity.type);
    if (fit && !roomsOf.has(fit.room.id) && fit.room.mode === 'manual') {
      out.push({ kind: 'room', label: `${roomId ? 'Move' : 'Add'} to ${fit.room.name}`, hint: fit.why, roomId: fit.room.id });
    } else if (!fit && !roomsOf.size && resolveKind(entity.type)) {
      const name = kindInfo(entity.type).room;
      if (name) out.push({ kind: 'new-room', label: `Make a room: ${name}`, hint: `for ${entity.type.toLowerCase()} things`, name });
    }
  }
  // What the organiser would change about it here.
  if (scope) {
    try {
      for (const s of localSuggestions(graph, scope)) {
        if ((s.action?.items || []).includes(entity.id)) out.push({ kind: 'tidy', label: s.title, hint: s.detail || '', suggestion: s, scope });
      }
    } catch { /* no suggestions here */ }
  }
  // Things it probably relates to (similar names, same kind, shared words), not yet connected.
  const linked = new Set(graph.relationships.filter(r => r.status === 'active' && (r.from === entity.id || r.to === entity.id)).flatMap(r => [r.from, r.to]));
  try {
    const near = recallMind(`${entity.name} ${entity.type} ${String(entity.content || '').slice(0, 80)}`, 8)
      .filter(e => e.id !== entity.id && !linked.has(e.id) && e.type !== 'Desk' && e.status === 'active').slice(0, 2);
    for (const e of near) out.push({ kind: 'connect', label: `Connect to ${e.name}`, hint: e.type, targetId: e.id });
  } catch { /* recall unavailable */ }
  if (!entity.properties?.favorite) out.push({ kind: 'favorite', label: 'Add to Favorites' });
  return out.slice(0, 5);
}

/* ---------------- the installer ---------------- */

export function installMindInteractions(tool) {
  const accountKey = mindAccountKey();
  const root = tool.container;
  const sel = new Set();
  tool.selected = sel;
  let anchorId = null;

  const cards = () => [...tool.el.scene.querySelectorAll(CARD)];
  const viewRoom = () => (tool.view === 'space' && tool.roomId && !tool.focusId ? tool.roomId : null);
  const deskId = () => { const g = readMind(); const e = tool.focusId && g.entities.find(x => x.id === tool.focusId); return e?.type === 'Desk' ? e.id : null; };
  const scope = () => (deskId() ? { kind: 'desk', id: deskId() } : viewRoom() ? { kind: 'room', id: viewRoom() } : null);
  const redraw = (msg) => { if (msg) showToast(msg, 'success', 2600); tool.draw('update'); };
  const run = async (fn) => { try { redraw(await withMindWrite(fn, { accountKey })); } catch (err) { showToast(err.message, 'error', 4000); } };

  /* ----- selection ----- */
  function paint() {
    for (const c of cards()) {
      c.classList.toggle('is-selected', sel.has(c.dataset.openEntity));
      c.setAttribute('aria-pressed', sel.size ? String(sel.has(c.dataset.openEntity)) : 'false');
      if (!c.draggable && matchMedia('(pointer: fine)').matches) c.draggable = true;
    }
    tool.el.scene.classList.toggle('is-selecting', sel.size > 0);
    paintBar();
  }
  function toggle(id, on = !sel.has(id)) { if (on) sel.add(id); else sel.delete(id); anchorId = id; paint(); }
  function clear() { if (!sel.size) return; sel.clear(); anchorId = null; paint(); }
  tool.selectThing = (id) => toggle(id, true);

  // Redraws keep the selection on the same page and drop it on a new one.
  const draw = tool.draw.bind(tool);
  tool.draw = async (...args) => {
    const key = tool.lastKey;
    await draw(...args);
    if (tool.lastKey !== key) { sel.clear(); anchorId = null; }
    // Only what is still on this page stays selected (moved out, deleted, filtered away: dropped).
    const shown = new Set(cards().map(c => c.dataset.openEntity));
    for (const id of [...sel]) if (!shown.has(id)) sel.delete(id);
    paint();
  };

  let swallowClick = false;
  const onClickCapture = (e) => {
    // The click that ends a box selection neither clears it nor opens a card.
    if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); return; }
    const card = e.target.closest(CARD);
    if (!card || !tool.el.scene.contains(card)) { if (sel.size && !e.target.closest('.mind-selbar, .finder-context-menu, button, a, input')) clear(); return; }
    const id = card.dataset.openEntity;
    if (e.shiftKey && anchorId) {
      e.preventDefault(); e.stopPropagation();
      const list = cards(), a = list.findIndex(c => c.dataset.openEntity === anchorId), b = list.indexOf(card);
      if (a >= 0 && b >= 0) for (const c of list.slice(Math.min(a, b), Math.max(a, b) + 1)) sel.add(c.dataset.openEntity);
      paint();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey || sel.size) { e.preventDefault(); e.stopPropagation(); toggle(id); }
  };

  /* ----- box selection ----- */
  let box = null;
  const onDown = (e) => {
    if (e.button !== 0 || e.pointerType !== 'mouse') return;
    // Anywhere in Mind outside a control starts a box: the gaps between cards and the margins around them.
    if (!root.contains(e.target) || e.target.closest('button, a, input, textarea, select, label, .mind-map-field, [contenteditable="true"], .mind-capture, .mind-bar, .mind-path, .mind-selbar, .mind-sheet-wrap')) return;
    if (!tool.el.scene.querySelector(CARD)) return;
    box = { x: e.clientX, y: e.clientY, add: e.metaKey || e.ctrlKey || e.shiftKey, base: new Set(sel), el: null };
  };
  const onMove = (e) => {
    if (!box) return;
    const dx = e.clientX - box.x, dy = e.clientY - box.y;
    if (!box.el) {
      if (Math.hypot(dx, dy) < 6) return;
      box.el = document.createElement('div');
      box.el.className = 'mind-marquee';
      document.body.appendChild(box.el);
      document.body.classList.add('mind-boxing');
    }
    const l = Math.min(e.clientX, box.x), t = Math.min(e.clientY, box.y), w = Math.abs(dx), h = Math.abs(dy);
    Object.assign(box.el.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
    sel.clear();
    if (box.add) box.base.forEach(id => sel.add(id));
    for (const c of cards()) {
      const r = c.getBoundingClientRect();
      if (r.right > l && r.left < l + w && r.bottom > t && r.top < t + h) sel.add(c.dataset.openEntity);
    }
    paint();
  };
  const onUp = () => {
    if (!box) return;
    const dragged = !!box.el;
    box.el?.remove(); box = null;
    document.body.classList.remove('mind-boxing');
    // The click that ends a box selection must not clear it or open a card.
    if (dragged) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 300); }
  };

  /* ----- selection bar ----- */
  const bar = document.createElement('div');
  bar.className = 'mind-selbar';
  bar.hidden = true;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Selected things');
  root.querySelector('.mind').appendChild(bar);
  function paintBar() {
    if (!sel.size) { bar.classList.remove('is-in'); setTimeout(() => { if (!sel.size) bar.hidden = true; }, 200); return; }
    const from = viewRoom();
    bar.hidden = false;
    bar.innerHTML = `<strong>${sel.size} selected</strong>
      <button type="button" data-sel="move">${from ? 'Move to…' : 'Add to room…'}</button>
      <button type="button" data-sel="kind">Kind…</button>
      ${sel.size > 1 ? '<button type="button" data-sel="connect">Connect them</button>' : ''}
      <button type="button" data-sel="fav">Favourite</button>
      <button type="button" data-sel="delete" class="is-danger">Delete</button>
      <button type="button" data-sel="clear" class="mind-selbar-x" aria-label="Clear selection">${icon('x', { size: 15 })}</button>`;
    requestAnimationFrame(() => bar.classList.add('is-in'));
  }
  function roomItems(ids, from) {
    const g = readMind();
    const rooms = g.rooms.filter(r => r.mode === 'manual' && r.id !== from);
    return [
      ...rooms.map(r => ({ label: r.name, action: () => run(() => moveToRoom(ids, r.id, from)) })),
      ...(rooms.length ? [{ separator: true }] : []),
      { label: 'New room…', action: async () => {
        const name = await showDialog({ type: 'prompt', title: 'New room', confirmText: 'Create' });
        if (name?.trim()) run(() => moveToRoom(ids, addMindRoom(name.trim()).id, from));
      } },
    ];
  }
  function kindItems(ids) {
    const g = readMind();
    const kinds = [...new Set(g.entities.filter(e => e.status === 'active' && e.type !== 'Desk').map(e => e.type))].sort().slice(0, 14);
    return [
      ...kinds.map(k => ({ label: k, action: () => run(() => setKind(ids, k)) })),
      ...(kinds.length ? [{ separator: true }] : []),
      { label: 'Another kind…', action: async () => {
        const k = await showDialog({ type: 'prompt', title: 'Change kind', message: 'Any kind: Song, Music artist, Recipe, Client…', confirmText: 'Change' });
        if (k?.trim()) run(() => setKind(ids, k.trim()));
      } },
    ];
  }
  async function removeMany(ids) {
    const yes = await showDialog({ type: 'confirm', destructive: true, title: `Delete ${plural(ids.length, 'thing')}?`, message: 'They leave Mind with their connections. This cannot be undone.', confirmText: 'Delete' });
    if (!yes) return;
    await withMindWrite(() => ids.forEach(id => forgetMindEntity(id)), { accountKey });
    sel.clear();
    redraw(`Deleted ${plural(ids.length, 'thing')}.`);
  }
  const at = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top - 4 }; };
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel]'); if (!b) return;
    const ids = [...sel], from = viewRoom();
    const p = at(b);
    switch (b.dataset.sel) {
      case 'move': openContextMenu({ x: p.x, y: p.y, title: from ? 'Move to' : 'Add to room', items: roomItems(ids, from) }); break;
      case 'kind': openContextMenu({ x: p.x, y: p.y, title: 'Change kind', items: kindItems(ids) }); break;
      case 'connect': run(() => connectTogether(ids)); break;
      case 'fav': run(() => setFavorite(ids, true)); break;
      case 'delete': removeMany(ids); break;
      case 'clear': clear(); break;
      default: break;
    }
  });

  /* ----- drag and drop ----- */
  let dock = null, dragIds = [];
  const onDragStart = (e) => {
    const card = e.target.closest?.(CARD);
    if (!card) return;
    const id = card.dataset.openEntity;
    dragIds = sel.has(id) ? [...sel] : [id];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragIds));
    e.dataTransfer.setData('text/plain', dragIds.map(x => readMind().entities.find(en => en.id === x)?.name).filter(Boolean).join(', '));
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('is-dragging');
    if (dragIds.length > 1) {
      const ghost = document.createElement('div');
      ghost.className = 'mind-drag-ghost';
      ghost.textContent = `${dragIds.length} things`;
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 20, 16);
      setTimeout(() => ghost.remove(), 0);
    }
    showDock();
  };
  function showDock() {
    const g = readMind(), from = viewRoom();
    const rooms = g.rooms.filter(r => r.mode === 'manual' && r.id !== from).slice(0, 8);
    dock = document.createElement('div');
    dock.className = 'mind-dropdock';
    dock.innerHTML = `<span>${from ? 'Move to' : 'Drop on a room'}</span>${rooms.map(r => `<div class="mind-drop-room" data-drop-room="${r.id}">${r.name.replace(/[<>&]/g, '')}</div>`).join('')}<div class="mind-drop-room is-new" data-drop-new>New room…</div>`;
    root.querySelector('.mind').appendChild(dock);
    requestAnimationFrame(() => dock?.classList.add('is-in'));
  }
  function endDrag() {
    dragIds = [];
    root.querySelectorAll('.is-dragging, .is-drop-target').forEach(el => el.classList.remove('is-dragging', 'is-drop-target'));
    const d = dock; dock = null;
    if (d) { d.classList.remove('is-in'); setTimeout(() => d.remove(), 200); }
  }
  const targetOf = (el) => el.closest?.('[data-drop-room], [data-drop-new], [data-open-room], .mind-object[data-open-entity]');
  const onDragOver = (e) => {
    if (!e.dataTransfer?.types?.includes(DRAG_TYPE)) return;
    const t = targetOf(e.target);
    if (!t || (t.dataset.openEntity && dragIds.includes(t.dataset.openEntity))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    root.querySelectorAll('.is-drop-target').forEach(el => el !== t && el.classList.remove('is-drop-target'));
    t.classList.add('is-drop-target');
  };
  const onDragLeave = (e) => { const t = targetOf(e.target); if (t && !t.contains(e.relatedTarget)) t.classList.remove('is-drop-target'); };
  const onDrop = async (e) => {
    if (!e.dataTransfer?.types?.includes(DRAG_TYPE)) return;
    const t = targetOf(e.target); if (!t) return;
    e.preventDefault();
    let ids = [];
    try { ids = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)); } catch { ids = dragIds; }
    const from = viewRoom();
    endDrag();
    if (t.dataset.dropNew !== undefined) {
      const name = await showDialog({ type: 'prompt', title: 'New room', confirmText: 'Create' });
      if (name?.trim()) run(() => moveToRoom(ids, addMindRoom(name.trim()).id, from));
      return;
    }
    const roomId = t.dataset.dropRoom || t.dataset.openRoom;
    if (roomId) { run(() => moveToRoom(ids, roomId, from)); return; }
    const targetId = t.dataset.openEntity;
    const target = readMind().entities.find(x => x.id === targetId);
    if (!target) return;
    if (target.type === 'Desk') run(() => putOnDesk(ids, targetId));
    else run(() => connectTo(ids, targetId));
  };

  const onKey = (e) => {
    if (e.key === 'Escape' && sel.size) { e.stopPropagation(); clear(); }
    if ((e.key === 'a' || e.key === 'A') && (e.metaKey || e.ctrlKey) && !e.target.closest('input, textarea, [contenteditable="true"]') && cards().length) {
      e.preventDefault(); cards().forEach(c => sel.add(c.dataset.openEntity)); paint();
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size && !e.target.closest('input, textarea, [contenteditable="true"]')) { e.preventDefault(); removeMany([...sel]); }
  };

  root.addEventListener('click', onClickCapture, true);
  // Capture phase: other handlers on the page (text selection, pointer light) must not hide these.
  root.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  root.addEventListener('dragstart', onDragStart);
  root.addEventListener('dragend', endDrag);
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('dragleave', onDragLeave);
  root.addEventListener('drop', onDrop);
  root.addEventListener('keydown', onKey, true);

  /* ----- the menus' extra items ----- */
  tool.menuExtras = (entityId) => {
    const graph = readMind(), entity = graph.entities.find(e => e.id === entityId);
    if (!entity) return { suggested: [], more: [] };
    const from = viewRoom(), sc = scope();
    // A right-click on part of a multiple selection acts on all of it.
    if (sel.size > 1 && sel.has(entityId)) {
      const ids = [...sel];
      return {
        bulk: [
          { heading: `${ids.length} selected` },
          { label: from ? 'Move to' : 'Add to room', children: roomItems(ids, from) },
          { label: 'Change kind', children: kindItems(ids) },
          { label: 'Connect them', action: () => run(() => connectTogether(ids)) },
          { label: 'Add to Favorites', action: () => run(() => setFavorite(ids, true)) },
          { separator: true },
          { label: `Delete ${ids.length} things`, destructive: true, action: () => removeMany(ids) },
        ],
      };
    }
    const suggested = suggestionsFor(graph, entity, { roomId: from, scope: sc }).map(s => ({
      label: s.label, hint: s.hint ? `${s.label}: ${s.hint}` : s.label,
      action: () => {
        if (s.kind === 'room') run(() => moveToRoom([entityId], s.roomId, from));
        else if (s.kind === 'new-room') run(() => moveToRoom([entityId], addMindRoom(s.name).id, from));
        else if (s.kind === 'tidy') run(() => { const before = readMind(); const said = applySuggestion(s.suggestion, s.scope); carryOver(before, s.scope, s.suggestion.id); return said; });
        else if (s.kind === 'connect') run(() => connectTo([entityId], s.targetId));
        else if (s.kind === 'favorite') run(() => setFavorite([entityId], true));
      },
    }));
    const more = [
      { label: from ? 'Move to' : 'Add to room', children: roomItems([entityId], from) },
      { label: 'Change kind', children: kindItems([entityId]) },
      { label: sel.has(entityId) ? 'Deselect' : 'Select', action: () => toggle(entityId) },
    ];
    return { suggested, more };
  };
  tool.roomMenuExtras = (roomId) => {
    const graph = readMind();
    try {
      const sc = { kind: 'room', id: roomId };
      return (tool.tidyList ? tool.tidyList(graph, sc) : localSuggestions(graph, sc)).slice(0, 3).map(s => ({
        label: s.title, hint: s.detail || s.title,
        action: () => run(() => { const before = readMind(); const said = applySuggestion(s, sc); carryOver(before, sc, s.id); return said; }),
      }));
    } catch { return []; }
  };

  return () => {
    root.removeEventListener('click', onClickCapture, true);
    root.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    root.removeEventListener('dragstart', onDragStart);
    root.removeEventListener('dragend', endDrag);
    root.removeEventListener('dragover', onDragOver);
    root.removeEventListener('dragleave', onDragLeave);
    root.removeEventListener('drop', onDrop);
    root.removeEventListener('keydown', onKey, true);
    bar.remove(); dock?.remove(); box?.el?.remove();
    document.body.classList.remove('mind-boxing');
  };
}
