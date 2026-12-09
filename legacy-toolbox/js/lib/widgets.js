/* ============================================================
   Home widgets: what can be shown on Home, which ones the person
   chose, and what size each one is.

   A widget is a small, read-only glance at something a tool owns
   (Notes, Calendar, Mind, recent work). It never keeps its own copy
   of that data: `read()` asks the owning store each time and returns a
   plain result ({ rows, groups, empty }); js/lib/home-widgets-ui.js
   draws it. The chosen widgets, their order and their sizes live in
   the `homeWidgets` setting, so they follow the same persistence as
   every other preference.

   Sizes are the iOS ones: 1x1, 2x1, 2x2 cells. How many widgets and
   cells a screen takes depends on its width (phone / tablet /
   desktop), because Home should never scroll to show them.

   To add a widget, add one entry to WIDGETS. Nothing else changes.
   ============================================================ */

import { getSetting, updateSettings } from './settings.js';
import { readNotes } from './notes-store.js';
import { getEventsInRange } from './calendar-store.js';
import { readMind } from './mind-store.js';
import { recent } from './recent.js';
import { BY_ID } from '../registry/index.js';

/** The sizes a widget can be. Same names as iOS. */
export const SIZES = ['1x1', '2x1', '2x2'];
export const DEFAULT_SIZE = '1x1';

/** Cells a size takes in the grid. */
export const cells = (size) => {
  if (size === '2x2') return 4;
  if (size === '2x1') return 2;
  return 1;
};

const counts = { phone: 3, tablet: 6, desktop: 8 };
const budgets = { phone: 4, tablet: 10, desktop: 18 };

/** Which screen this is. Phone by default, so a first paint is never huge. */
export function breakpoint() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'desktop';
  if (window.matchMedia('(min-width: 1024px)').matches) return 'desktop';
  if (window.matchMedia('(min-width: 640px)').matches) return 'tablet';
  return 'phone';
}

/** Most widgets this screen shows at once. */
export const maxWidgets = (bp = breakpoint()) => counts[bp] ?? counts.phone;
/** Most cells this screen gives widgets, so the grid cannot outgrow the fold. */
export const cellBudget = (bp = breakpoint()) => budgets[bp] ?? budgets.phone;

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function whenLabel(event, today) {
  const t = dayKey(today);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const day = event.date === t ? 'Today' : event.date === dayKey(tomorrow)
    ? 'Tomorrow'
    : new Date(`${event.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return event.startTime ? `${day}, ${event.startTime}` : day;
}

function ago(stamp) {
  if (!stamp) return '';
  const mins = Math.max(0, Math.round((Date.now() - stamp) / 60000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.round(hrs / 24);
  return days < 7 ? `${days}d` : new Date(stamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Facts Mind holds that came from something the person actually said. */
function provableFacts(graph) {
  const sources = new Map((graph.sources || []).map((s) => [s.id, s]));
  const seen = new Set();
  return (graph.entities || [])
    .filter((e) => e.status === 'active' && e.type !== 'Desk' && e.type !== 'Note')
    .map((e) => {
      const cited = (e.sourceIds || []).map((id) => sources.get(id)).filter(Boolean);
      const said = cited.find((s) => s.kind === 'message' || s.kind === 'chat' || s.kind === 'assistant') || cited[0] || null;
      const explicit = e.memoryType === 'explicit' || e.properties?.origin === 'user';
      // No citation and no explicit memory: it was inferred, so it does not belong on Home.
      if (!said && !explicit) return null;
      const key = String(e.name || '').toLowerCase().replace(/s+/g, ' ').trim();
      if (!key || seen.has(key)) return null;
      seen.add(key);
      return {
        label: e.name,
        meta: e.type || 'Memory',
        quote: said?.excerpt ? said.excerpt.slice(0, 140) : (e.content || '').slice(0, 140),
        when: ago(e.updatedAt || e.createdAt),
        toolId: 'mind',
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.when > a.when ? -1 : 1));
}

/** @type {{ id: string, title: string, toolId: string, sizes: string[], events: string[], read: () => { rows: any[], groups?: {label: string, count: number}[], empty: string } }[]} */
export const WIDGETS = [
  {
    id: 'notes',
    title: 'Notes',
    toolId: 'notes',
    sizes: SIZES,
    events: ['toolbox:notes-changed', 'storage'],
    read() {
      let notes = [];
      try { notes = readNotes(); } catch { /* An unreadable Notebook shows as empty here; Notes explains why. */ }
      const rows = notes
        .filter((n) => !n.trashed && (String(n.title || '').trim() || String(n.body || '').trim()))
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 6)
        .map((n) => ({
          label: String(n.title || '').trim() || String(n.body || '').trim().split(/\r?\n/)[0].slice(0, 60),
          meta: n.pinned ? 'Pinned' : ago(n.updatedAt),
        }));
      return { rows, empty: 'No notes yet.' };
    },
  },
  {
    id: 'upcoming',
    title: 'Coming up',
    toolId: 'calendar',
    sizes: SIZES,
    events: ['toolbox:calendarchange', 'storage'],
    read() {
      const today = new Date();
      const end = new Date(today); end.setDate(today.getDate() + 7);
      let found = [];
      try { found = getEventsInRange(dayKey(today), dayKey(end)); } catch { /* Calendar explains its own errors. */ }
      const rows = found.slice(0, 6).map((e) => ({ label: e.title, meta: whenLabel(e, today) }));
      return { rows, empty: 'Nothing in the next 7 days.' };
    },
  },
  {
    id: 'mind',
    title: 'Mind',
    toolId: 'mind',
    sizes: SIZES,
    events: ['toolbox:mindchange', 'storage'],
    read() {
      let graph = { entities: [], sources: [] };
      try { graph = readMind() || graph; } catch { /* Mind explains its own errors; Home shows nothing rather than guesses. */ }
      const rows = provableFacts(graph);
      const byType = new Map();
      for (const r of rows) byType.set(r.meta, (byType.get(r.meta) || 0) + 1);
      const groups = [...byType.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([label, count]) => ({ label, count }));
      return { rows, groups, total: rows.length, empty: 'Nothing yet. What you tell me lands here, with the message it came from.' };
    },
  },
  {
    id: 'recent-work',
    title: 'Recent work',
    toolId: '',
    sizes: SIZES,
    events: ['toolbox:recent'],
    read() {
      const rows = recent().slice(0, 6).map((r) => ({
        label: r.name || 'Untitled',
        meta: BY_ID.get(r.from)?.name || ago(r.at),
        toolId: BY_ID.has(r.from) ? r.from : '',
      }));
      return { rows, empty: 'Files you make in this visit appear here.' };
    },
  },
];

const byId = new Map(WIDGETS.map((w) => [w.id, w]));
export const getWidget = (id) => byId.get(id) || null;
export const sizesFor = (id) => getWidget(id)?.sizes || [DEFAULT_SIZE];

/**
 * The saved layout as entries. Older saves were a list of ids, so a
 * string becomes { id, size: default } and nothing is lost on upgrade.
 */
export function widgetEntries() {
  const saved = getSetting('homeWidgets');
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(saved) ? saved : []) {
    const id = typeof item === 'string' ? item : item?.id;
    const widget = byId.get(id);
    if (!widget || seen.has(id)) continue;
    seen.add(id);
    const size = typeof item === 'object' && widget.sizes.includes(item.size) ? item.size : DEFAULT_SIZE;
    out.push({ id, size });
  }
  const room = maxWidgets();
  const budget = cellBudget();
  const kept = [];
  let used = 0;
  for (const entry of out) {
    if (kept.length >= room || used + cells(entry.size) > budget) break;
    kept.push(entry);
    used += cells(entry.size);
  }
  return kept;
}

/** The chosen widget ids, in order, for anything that only needs the list. */
export const widgetLayout = () => widgetEntries().map((e) => e.id);

/** Widget ids saved but not shown on this screen, because it ran out of room. */
export function overflowCount() {
  const saved = getSetting('homeWidgets');
  const total = [...new Set((Array.isArray(saved) ? saved : []).map((i) => (typeof i === 'string' ? i : i?.id)).filter((id) => byId.has(id)))];
  return Math.max(0, total.length - widgetEntries().length);
}

export const availableWidgets = () => WIDGETS.filter((w) => !widgetLayout().includes(w.id));

/** Cells already taken by the widgets on screen. */
export const usedCells = () => widgetEntries().reduce((n, e) => n + cells(e.size), 0);

const save = (entries) => {
  const list = entries.map(({ id, size }) => ({ id, size: byId.get(id)?.sizes.includes(size) ? size : DEFAULT_SIZE }));
  updateSettings({ homeWidgets: list });
  return list;
};

export function addWidget(id, size = DEFAULT_SIZE) {
  const entries = widgetEntries();
  if (!byId.has(id) || entries.some((e) => e.id === id)) return entries;
  if (entries.length >= maxWidgets()) return entries;
  const next = ['1x1', '2x1', '2x2'].includes(size) && byId.get(id).sizes.includes(size) ? size : DEFAULT_SIZE;
  if (usedCells() + cells(next) > cellBudget()) return entries;
  save([...entries, { id, size: next }]);
  return widgetEntries();
}

export function removeWidget(id) {
  save(widgetEntries().filter((x) => x.id !== id));
  return widgetEntries();
}

/** Move one place earlier (-1) or later (+1). */
export function moveWidget(id, step) {
  const entries = widgetEntries();
  const i = entries.findIndex((e) => e.id === id), j = i + step;
  if (i < 0 || j < 0 || j >= entries.length) return entries.map((e) => e.id);
  [entries[i], entries[j]] = [entries[j], entries[i]];
  save(entries);
  return entries.map((e) => e.id);
}

/** Resize one widget. Refused (false) when this screen has no room for it. */
export function resizeWidget(id, size) {
  const entries = widgetEntries();
  const entry = entries.find((e) => e.id === id);
  if (!entry || !byId.get(id).sizes.includes(size) || !SIZES.includes(size)) return false;
  const delta = cells(size) - cells(entry.size);
  if (delta > 0 && usedCells() + delta > cellBudget()) return false;
  entry.size = size;
  save(entries);
  return true;
}

export const sizeOf = (id) => widgetEntries().find((e) => e.id === id)?.size || DEFAULT_SIZE;
