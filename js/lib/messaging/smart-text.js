/* ============================================================
   Messages — smart text

   Finds what people usually want to act on in a message: web links,
   email addresses and phone numbers (Nigerian and international
   formats), and @assistant. Each becomes a tappable chip with the
   right actions (open, call, copy…); everything else stays plain,
   escaped text. Pure: no DOM, so it is unit-tested directly.
   ============================================================ */

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:[a-z0-9][a-z0-9-]*\.)+(?:com|org|net|io|co|ng|dev|app|ai|edu|gov|uk|us|me|tv|info|biz|africa|shop|store|tech|online|site|xyz|blog|news)(?:\.[a-z]{2})?(?:\/[^\s<>"']*)?/gi;
const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
// +234 803 123 4567, 0803-123-4567, (0803) 123 4567, +1 (415) 555-0100, 07012345678…
const PHONE_RE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]?\d{2,4}){2,4}/g;
const MENTION_RE = /(^|\s)@(assistant|ai)\b/gi;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A phone number's digits for tel: links ("+2348031234567"), or null when it is not one. */
export function phoneDigits(raw) {
  const s = String(raw).trim();
  const digits = s.replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  // Not dates, times, sums or long ids: a phone has 7–15 digits and few separators of mixed kinds.
  if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(s) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(s)) return null;
  if (!s.startsWith('+') && !s.startsWith('0') && !s.startsWith('(') && digits.length < 10) return null;
  return (s.startsWith('+') ? '+' : '') + digits;
}

/** The href a link opens (adds https:// to bare domains). */
export function linkHref(raw) {
  const v = String(raw).replace(/[.,;:!?)\]}'"]+$/, '');
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Splits text into parts: { type: 'text'|'url'|'email'|'phone'|'mention', value, href? }. */
export function tokenize(text) {
  const s = String(text ?? '');
  const hits = [];
  const take = (re, type, fix) => {
    re.lastIndex = 0;
    for (let m; (m = re.exec(s));) {
      let value = m[0], start = m.index;
      if (type === 'mention') { start += m[1].length; value = value.slice(m[1].length); }
      if (type === 'url') value = value.replace(/[.,;:!?)\]}'"]+$/, '');
      const extra = fix?.(value);
      if (fix && !extra) continue;
      const end = start + value.length;
      if (hits.some(h => start < h.end && end > h.start)) continue;   // first kind wins
      hits.push({ start, end, type, value, ...(extra && extra !== true ? extra : {}) });
    }
  };
  take(EMAIL_RE, 'email', (v) => ({ href: `mailto:${v}` }));
  take(URL_RE, 'url', (v) => (v.includes('@') ? null : { href: linkHref(v) }));
  take(PHONE_RE, 'phone', (v) => { const d = phoneDigits(v); return d ? { href: `tel:${d}` } : null; });
  take(MENTION_RE, 'mention', () => true);
  hits.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const h of hits) {
    if (h.start > at) out.push({ type: 'text', value: s.slice(at, h.start) });
    out.push({ type: h.type, value: h.value, ...(h.href ? { href: h.href } : {}) });
    at = h.end;
  }
  if (at < s.length) out.push({ type: 'text', value: s.slice(at) });
  return out;
}

/** The first web link in a message (what gets a preview card). */
export function firstLink(text) {
  return tokenize(text).find(t => t.type === 'url')?.href || null;
}

/** True when a message asks the Assistant (starts with or mentions @assistant / @ai). */
export const mentionsAssistant = (text) => { MENTION_RE.lastIndex = 0; return MENTION_RE.test(String(text || '')); };

/** HTML for a message: escaped text with tappable chips; line breaks kept. */
export function smartHtml(text) {
  return tokenize(text).map((t) => {
    if (t.type === 'text') return esc(t.value).replace(/\n/g, '<br>');
    if (t.type === 'mention') return `<span class="msx-mention">${esc(t.value)}</span>`;
    return `<button type="button" class="msx-entity is-${t.type}" data-entity="${t.type}" data-value="${esc(t.value)}" data-href="${esc(t.href)}">${esc(t.value)}</button>`;
  }).join('');
}
