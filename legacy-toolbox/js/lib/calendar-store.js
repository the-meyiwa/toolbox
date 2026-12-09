/* ============================================================
   TOOLBOX — Calendar Store & iCalendar Engine
   Manages client-side event persistence, querying, recurrence,
   and standard .ics (iCalendar) import/export.
   ============================================================ */

import { readMind } from './mind-store.js';
import { mindCalendarEvents, TOOLBOX_BIRTHDAY } from './calendar-dates.js';
export const STORAGE_KEY_CALENDAR = 'toolbox_calendar_events_v1';

export const CATEGORIES = {
  work: { id: 'work', label: 'Work', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' },
  personal: { id: 'personal', label: 'Personal', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' },
  meeting: { id: 'meeting', label: 'Meeting', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.15)' },
  deadline: { id: 'deadline', label: 'Deadline', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)' },
  holiday: { id: 'holiday', label: 'Holiday', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)' },
  health: { id: 'health', label: 'Health', color: '#ec4899', bg: 'rgba(236, 72, 153, 0.15)' },
  family: { id: 'family', label: 'Family', color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.15)' },
};

function getSampleEvents() {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;

  return [
    {
      id: 'evt-welcome-1',
      title: 'Toolbox Calendar Launch',
      date: todayStr,
      startTime: '10:00',
      endTime: '11:00',
      isAllDay: false,
      category: 'work',
      description: 'Explore the new Calendar tool with scheduling, recurrence, and Assistant integration.',
      location: 'Toolbox App',
      recurrence: 'none',
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    {
      id: 'evt-welcome-2',
      title: 'Review Project Roadmap',
      date: todayStr,
      startTime: '14:30',
      endTime: '15:30',
      isAllDay: false,
      category: 'meeting',
      description: 'Discuss upcoming native cross-platform build plans and offline enhancements.',
      location: 'Virtual',
      recurrence: 'none',
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
  ];
}

/**
 * Load all stored calendar events from localStorage
 * @returns {Array<Object>}
 */
export function loadStoredEvents() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY_CALENDAR);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('[CalendarStore] Failed to load events:', err);
    return [];
  }
}

/** Combine personal events with live, account-scoped Mind dates and public Toolbox dates. */
export function loadEvents() {
  let mind = [];
  try { if (typeof localStorage !== 'undefined') mind = mindCalendarEvents(readMind()); } catch { /* Keep Calendar usable when Mind storage is unavailable. */ }
  return [...loadStoredEvents(), ...mind, { ...TOOLBOX_BIRTHDAY }];
}

/** Persist only Calendar-owned events; linked dates retain their original source of truth. */
export function saveEvents(events) {
  try {
    if (typeof localStorage === 'undefined') throw new Error('Calendar storage is unavailable.');
    localStorage.setItem(STORAGE_KEY_CALENDAR, JSON.stringify(events.filter(e => e.source !== 'mind' && e.source !== 'toolbox')));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('toolbox:calendarchange'));
  } catch (err) {
    console.error('[CalendarStore] Failed to save events:', err);
    throw err;
  }
}

const pad2 = (n) => String(n).padStart(2, '0');

/** "2026-10-01", "2026-10-01T09:00", "1 Oct 2026" → "2026-10-01"; throws on anything else. */
export function normalizeEventDate(value) {
  const s = String(value ?? '').trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let d = null;
  if (iso) d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  else if (s && !/^[-+]?\d+(\.\d+)?$/.test(s)) { const t = Date.parse(s); if (Number.isFinite(t)) d = new Date(t); }
  if (!d || Number.isNaN(d.getTime()) || (iso && (d.getMonth() !== Number(iso[2]) - 1 || d.getDate() !== Number(iso[3])))) {
    throw new Error(`"${s.slice(0, 40)}" is not a date. Use YYYY-MM-DD, e.g. 2026-10-01.`);
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "9:00", "09:00", "3pm", "3:30 PM", "15:30:00" → "HH:MM"; empty → fallback; throws on nonsense. */
export function normalizeEventTime(value, fallback = '09:00') {
  const s = String(value ?? '').trim().toLowerCase();
  if (!s) return fallback;
  const m = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/.exec(s);
  if (!m) throw new Error(`"${String(value).slice(0, 20)}" is not a time. Use HH:MM, e.g. 14:30.`);
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3] && (h < 1 || h > 12)) throw new Error(`"${String(value).slice(0, 20)}" is not a time. Use HH:MM, e.g. 14:30.`);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) throw new Error(`"${String(value).slice(0, 20)}" is not a time. Use HH:MM, e.g. 14:30.`);
  return `${pad2(h)}:${pad2(min)}`;
}

/**
 * Add a new event
 */
export function addEvent({
  title,
  date,
  startTime = '09:00',
  endTime = '10:00',
  category = 'personal',
  description = '',
  location = '',
  isAllDay = false,
  recurrence = 'none'
}) {
  if (!title || !String(title).trim()) {
    throw new Error('Event title is required.');
  }
  title = String(title);
  if (!date) {
    const now = new Date();
    date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  date = normalizeEventDate(date);
  if (!isAllDay) {
    startTime = normalizeEventTime(startTime, '09:00');
    endTime = normalizeEventTime(endTime, startTime);
    if (endTime <= startTime) throw new Error('Event end time must be after its start time.');
  }

  const events = loadEvents();
  const newEvent = {
    id: 'evt-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
    title: title.trim(),
    date: date.trim(),
    startTime: isAllDay ? '' : startTime,
    endTime: isAllDay ? '' : endTime,
    category: CATEGORIES[category] ? category : 'personal',
    description: (description || '').trim(),
    location: (location || '').trim(),
    isAllDay: Boolean(isAllDay),
    recurrence: ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(recurrence) ? recurrence : 'none',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  events.push(newEvent);
  saveEvents(events);
  return newEvent;
}

/**
 * Update an existing event by ID
 */
export function updateEvent(id, updates) {
  const events = loadStoredEvents();
  const idx = events.findIndex(e => e.id === id);
  if (idx === -1) return null;

  const existing = events[idx];
  const clean = { ...updates };
  if ('date' in clean && clean.date) clean.date = normalizeEventDate(clean.date);
  if ('startTime' in clean && clean.startTime) clean.startTime = normalizeEventTime(clean.startTime, existing.startTime || '09:00');
  if ('endTime' in clean && clean.endTime) clean.endTime = normalizeEventTime(clean.endTime, clean.startTime || existing.endTime || '10:00');
  delete clean.id;
  delete clean.createdAt;
  const updated = {
    ...existing,
    ...clean,
    updatedAt: Date.now()
  };
  if (!updated.isAllDay && updated.endTime <= updated.startTime) throw new Error('Event end time must be after its start time.');
  events[idx] = updated;
  saveEvents(events);
  return updated;
}

/**
 * Delete an event by ID
 */
export function deleteEvent(id) {
  let events = loadStoredEvents();
  const initialLen = events.length;
  events = events.filter(e => e.id !== id);
  saveEvents(events);
  return events.length < initialLen;
}

/**
 * Get all events for a given YYYY-MM-DD date string
 */
function occursOn(e, dateStr, targetDate) {
  if (e.date === dateStr) return true;
  if (!e.recurrence || e.recurrence === 'none') return false;
  const eventDate = new Date(e.date + 'T00:00:00');
  if (targetDate < eventDate) return false;
  if (e.recurrence === 'daily') return true;
  if (e.recurrence === 'weekly') return targetDate.getDay() === eventDate.getDay();
  if (e.recurrence === 'monthly') return targetDate.getDate() === eventDate.getDate();
  if (e.recurrence === 'yearly') return targetDate.getMonth() === eventDate.getMonth() && targetDate.getDate() === eventDate.getDate();
  return false;
}

function sortDayEvents(events) {
  return events.sort((a, b) => {
    if (a.isAllDay && !b.isAllDay) return -1;
    if (!a.isAllDay && b.isAllDay) return 1;
    return (a.startTime || '').localeCompare(b.startTime || '');
  });
}

export function getEventsForDate(dateStr) {
  const targetDate = new Date(dateStr + 'T00:00:00');
  return sortDayEvents(loadEvents().filter(e => occursOn(e, dateStr, targetDate)));
}

/**
 * Get events in a date range [startDateStr, endDateStr]
 */
export function getEventsInRange(startDateStr, endDateStr) {
  const startKey = normalizeEventDate(startDateStr);
  const endKey = normalizeEventDate(endDateStr);
  if (endKey < startKey) return [];
  const start = new Date(startKey + 'T00:00:00');
  const end = new Date(endKey + 'T00:00:00');
  const dayCount = Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000) + 1;
  if (dayCount > 3660) throw new Error('Choose a date range of ten years or less.');
  const results = [];
  const events = loadEvents();
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    for (const event of events) if (occursOn(event, day, d)) results.push(event.date === day ? event : { ...event, date: day, occurrenceDate: day });
  }

  return results.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''));
}

/**
 * Search events matching query
 */
export function searchEvents(query) {
  if (!query || !query.trim()) return loadEvents();
  const q = query.trim().toLowerCase();
  const events = loadEvents();
  return events.filter(e =>
    e.title.toLowerCase().includes(q) ||
    (e.description && e.description.toLowerCase().includes(q)) ||
    (e.location && e.location.toLowerCase().includes(q)) ||
    (e.category && e.category.toLowerCase().includes(q))
  );
}

/**
 * Export calendar events to standard iCalendar (.ics) format
 */
export function exportToICS(events) {
  const evts = events || loadEvents();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Toolbox//Calendar Tool//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];

  const pad = (n) => String(n).padStart(2, '0');

  for (const e of evts) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.id}@toolbox.app`);
    lines.push(`SUMMARY:${escapeICS(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeICS(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeICS(e.location)}`);

    const dateParts = e.date.split('-');
    const dt = `${dateParts[0]}${dateParts[1]}${dateParts[2]}`;

    if (e.isAllDay) {
      lines.push(`DTSTART;VALUE=DATE:${dt}`);
      const next = new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]) + 1);
      lines.push(`DTEND;VALUE=DATE:${next.getFullYear()}${pad(next.getMonth() + 1)}${pad(next.getDate())}`);
    } else {
      const sParts = (e.startTime || '09:00').split(':');
      const eParts = (e.endTime || '10:00').split(':');
      lines.push(`DTSTART:${dt}T${pad(sParts[0])}${pad(sParts[1])}00`);
      lines.push(`DTEND:${dt}T${pad(eParts[0])}${pad(eParts[1])}00`);
    }

    if (e.recurrence && e.recurrence !== 'none') {
      const freq = e.recurrence.toUpperCase();
      lines.push(`RRULE:FREQ=${freq}`);
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function escapeICS(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

function unescapeICS(str) {
  return String(str).replace(/\\([nN,;\\])/g, (_, c) => c.toLowerCase() === 'n' ? '\n' : c);
}

/**
 * Parse standard iCalendar (.ics) content into events
 */
export function importFromICS(icsContent) {
  const lines = String(icsContent).replace(/(?:\r\n|\n|\r)[ \t]/g, '').split(/\r\n|\n|\r/);
  const events = [];
  let inEvent = false;
  let current = null;

  for (let line of lines) {
    line = line.trim();
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {
        title: 'Imported Event',
        date: '',
        startTime: '09:00',
        endTime: '10:00',
        isAllDay: false,
        category: 'personal',
        description: '',
        location: '',
        recurrence: 'none'
      };
      continue;
    }
    if (line === 'END:VEVENT') {
      try { if (current?.date) { normalizeEventDate(current.date); events.push(current); } } catch { /* skip invalid imported date */ }
      inEvent = false;
      current = null;
      continue;
    }

    if (!inEvent || !current) continue;

    if (line.startsWith('SUMMARY:')) {
      current.title = unescapeICS(line.substring(8));
    } else if (line.startsWith('DESCRIPTION:')) {
      current.description = unescapeICS(line.substring(12));
    } else if (line.startsWith('LOCATION:')) {
      current.location = unescapeICS(line.substring(9));
    } else if (line.startsWith('UID:')) {
      current.externalUid = line.substring(4).slice(0, 500);
    } else if (line.startsWith('DTSTART')) {
      const val = line.split(':')[1] || '';
      if (val.length >= 8) {
        const y = val.substring(0, 4);
        const m = val.substring(4, 6);
        const d = val.substring(6, 8);
        current.date = `${y}-${m}-${d}`;
        if (val.includes('T') && val.length >= 13) {
          const t = val.split('T')[1];
          current.startTime = `${t.substring(0, 2)}:${t.substring(2, 4)}`;
        } else {
          current.isAllDay = true;
        }
      }
    } else if (line.startsWith('DTEND')) {
      const val = line.split(':')[1] || '';
      if (val.includes('T') && val.length >= 13) {
        const t = val.split('T')[1];
        current.endTime = `${t.substring(0, 2)}:${t.substring(2, 4)}`;
      }
    } else if (line.startsWith('RRULE:')) {
      if (line.includes('FREQ=DAILY')) current.recurrence = 'daily';
      else if (line.includes('FREQ=WEEKLY')) current.recurrence = 'weekly';
      else if (line.includes('FREQ=MONTHLY')) current.recurrence = 'monthly';
      else if (line.includes('FREQ=YEARLY')) current.recurrence = 'yearly';
    }
  }

  // Persist imported events
  let existing = loadEvents();
  const imported = [];
  for (const e of events) {
    if (e.externalUid && existing.some(saved => saved.externalUid === e.externalUid || `${saved.id}@toolbox.app` === e.externalUid)) continue;
    existing.push({
      id: 'evt-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
      ...e,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    imported.push(e);
  }
  saveEvents(existing);
  return imported;
}
