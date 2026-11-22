/* ============================================================
   Home widgets: what can be shown on Home, and which ones the
   person chose.

   A widget is a small, read-only glance at something a tool owns
   (Notes, Calendar, recent work). It never keeps its own copy of
   that data: `read()` asks the owning store each time and returns a
   plain result ({ rows, empty }); js/lib/home-widgets-ui.js draws it.
   The chosen widgets and their order live in the `homeWidgets`
   setting, so they follow the same persistence as every other
   preference.

   To add a widget, add one entry to WIDGETS. Nothing else changes.
   ============================================================ */

import { getSetting, updateSettings } from './settings.js';
import { readNotes } from './notes-store.js';
import { getEventsInRange } from './calendar-store.js';
import { recent } from './recent.js';
import { BY_ID } from '../registry/index.js';

export const MAX_WIDGETS = 6;

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function whenLabel(event, today) {
  const t = dayKey(today);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const day = event.date === t ? 'Today' : event.date === dayKey(tomorrow)
    ? 'Tomorrow'
    : new Date(`${event.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return event.startTime ? `${day}, ${event.startTime}` : day;
}

/** @type {{ id: string, title: string, toolId: string, events: string[], read: () => { rows: { label: string, meta?: string }[], empty: string } }[]} */
export const WIDGETS = [
  {
    id: 'notes',
    title: 'Notes',
    toolId: 'notes',
    events: ['toolbox:notes-changed', 'storage'],
    read() {
      let notes = [];
      try { notes = readNotes(); } catch { /* An unreadable Notebook shows as empty here; Notes explains why. */ }
      const rows = notes
        .filter((n) => !n.trashed && (String(n.title || '').trim() || String(n.body || '').trim()))
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 4)
        .map((n) => ({
          label: String(n.title || '').trim() || String(n.body || '').trim().split('\n')[0].slice(0, 60),
          meta: n.pinned ? 'Pinned' : '',
        }));
      return { rows, empty: 'No notes yet.' };
    },
  },
  {
    id: 'upcoming',
    title: 'Coming up',
    toolId: 'calendar',
    events: ['toolbox:calendarchange', 'storage'],
    read() {
      const today = new Date();
      const end = new Date(today); end.setDate(today.getDate() + 7);
      let found = [];
      try { found = getEventsInRange(dayKey(today), dayKey(end)); } catch { /* Calendar explains its own errors. */ }
      const rows = found.slice(0, 4).map((e) => ({ label: e.title, meta: whenLabel(e, today) }));
      return { rows, empty: 'Nothing in the next 7 days.' };
    },
  },
  {
    id: 'recent-work',
    title: 'Recent work',
    toolId: '',
    events: ['toolbox:recent'],
    read() {
      const rows = recent().slice(0, 4).map((r) => ({
        label: r.name || 'Untitled',
        meta: BY_ID.get(r.from)?.name || '',
        toolId: BY_ID.has(r.from) ? r.from : '',
      }));
      return { rows, empty: 'Files you make in this visit appear here.' };
    },
  },
];

const byId = new Map(WIDGETS.map((w) => [w.id, w]));
export const getWidget = (id) => byId.get(id) || null;

/** The chosen widgets, in order, ignoring any that no longer exist. */
export function widgetLayout() {
  const saved = getSetting('homeWidgets');
  const ids = Array.isArray(saved) ? saved : [];
  return [...new Set(ids)].filter((id) => byId.has(id)).slice(0, MAX_WIDGETS);
}

export const availableWidgets = () => WIDGETS.filter((w) => !widgetLayout().includes(w.id));

const save = (ids) => { updateSettings({ homeWidgets: ids }); return ids; };

export function addWidget(id) {
  const ids = widgetLayout();
  if (!byId.has(id) || ids.includes(id) || ids.length >= MAX_WIDGETS) return ids;
  return save([...ids, id]);
}

export function removeWidget(id) {
  return save(widgetLayout().filter((x) => x !== id));
}

/** Move one place earlier (-1) or later (+1). */
export function moveWidget(id, step) {
  const ids = widgetLayout();
  const i = ids.indexOf(id), j = i + step;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return save(ids);
}
