let draft = null;
export function takeCalendarDraft() { const value = draft; draft = null; return value; }
export function requestCalendarDraft(value) {
  draft = { ...value };
  if (location.hash === '#calendar') window.dispatchEvent(new Event('toolbox:calendar-draft'));
  else location.hash = '#calendar';
}
if (typeof window !== 'undefined') window.addEventListener('toolbox:authchange', () => { draft = null; });
