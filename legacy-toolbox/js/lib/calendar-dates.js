// Shared date recognition: no observers, requests, or writes while someone types.
export const TOOLBOX_BIRTHDAY = Object.freeze({
  id: 'toolbox-madselkie-birthday', title: "madselkie's birthday", date: '2007-10-26',
  isAllDay: true, startTime: '', endTime: '', category: 'personal', recurrence: 'yearly',
  description: 'madselkie, the founder of Toolbox, was born on 26 October 2007.', source: 'toolbox',
});
export const isToolboxBirthday = (now = new Date()) => now.getMonth() === 9 && now.getDate() === 26;
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthPattern = months.map(m => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join('|');
const datePattern = new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|(?:${monthPattern})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${monthPattern})(?:,?\\s+\\d{4})?|\\d{1,2}[/-]\\d{1,2}[/-]\\d{4}|today|tomorrow)(?=\\b|T\\d{2}:)`, 'gi');
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function datesInText(text, now = new Date()) {
  const results = [];
  for (const match of String(text || '').slice(0, 50000).matchAll(datePattern)) {
    const raw = match[0].toLowerCase();
    let date;
    if (/^(today|tomorrow)$/.test(raw)) { date = new Date(now); if (raw === 'tomorrow') date.setDate(date.getDate() + 1); }
    else {
      let y, m, d;
      if (/^\d{4}-/.test(raw)) [y, m, d] = raw.split('-').map(Number);
      else if (/^\d{1,2}[/-]/.test(raw)) {
        const parts = raw.split(/[/-]/).map(Number);
        y = parts[2];
        if (parts[0] > 12 || parts[0] === parts[1]) [d, m] = parts;
        else if (parts[1] > 12) [m, d] = parts;
        else continue; // Ambiguous numeric dates need the person's choice.
      }
      else {
        const words = raw.replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/\bof\b|[,.]/g, '').trim().split(/\s+/);
        m = months.findIndex(month => words.some(word => word === month || word === month.slice(0, 3))) + 1;
        const numbers = words.filter(w => /^\d+$/.test(w)).map(Number);
        d = numbers[0]; y = numbers[1] || now.getFullYear();
      }
      date = new Date(y, m - 1, d);
      if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) continue;
    }
    const dateKey = key(date);
    if (!results.some(r => r.date === dateKey)) results.push({ date: dateKey, text: match[0], index: match.index });
  }
  return results;
}
export function mindCalendarEvents(graph, now = new Date()) {
  const result = [];
  for (const entity of graph?.entities || []) {
    if (entity.status !== 'active' || entity.type === 'Desk') continue;
    const props = entity.properties || {};
    const normalized = Object.fromEntries(Object.entries(props).map(([name,value]) => [name.toLowerCase().replace(/[\s_-]/g,''),value]));
    const birthDate = normalized.birthday || normalized.birthdate || normalized.dateofbirth || normalized.dob;
    const birthday = /birthday|birth date|date of birth|born (?:on|in)/i.test(`${entity.type} ${entity.name} ${entity.content}`) || !!birthDate;
    const yearly = birthday || /anniversary/i.test(`${entity.type} ${entity.name}`);
    const explicit = birthDate || normalized.date || normalized.duedate || normalized.due || normalized.eventdate || normalized.startdate || normalized.when || normalized.anniversary;
    // Relative dates are anchored to when the memory was recorded, never to each read.
    const anchor = new Date(entity.updatedAt || entity.createdAt || now);
    const dates = datesInText(explicit || `${entity.name}\n${entity.content || ''}`, anchor);
    for (let index = 0; index < dates.length; index++) {
      const { date } = dates[index];
      result.push({ id: `mind:${encodeURIComponent(entity.id)}:${index}`, mindEntityId: entity.id, source: 'mind',
        title: birthday && !/birthday/i.test(entity.name) ? `${entity.name}'s birthday` : entity.name,
        date, isAllDay: true, startTime: '', endTime: '', recurrence: yearly ? 'yearly' : 'none',
        category: 'personal', description: entity.content || '', createdAt: entity.createdAt, updatedAt: entity.updatedAt });
    }
  }
  return result;
}
