import { codeStringHtml } from '../code-strings.js';
/* ============================================================
   Messages — smart text

   Finds what people usually want to act on in a message: web links,
   email addresses and phone numbers (Nigerian and international
   formats), and @assistant. Each becomes a tappable chip with the
   right actions (open, call, copy…); everything else stays plain,
   escaped text. Code is found first (```fenced``` blocks, `inline`
   code, or a whole message that is plainly code) and shown as a
   highlighted block with a Copy button, never as links or numbers to
   call. Pure: no DOM, so it is unit-tested directly.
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

/* ---------------- code ---------------- */

const FENCE_RE = /```[ \t]*([\w+#.-]*)[ \t]*\n?([\s\S]*?)```/g;
const INLINE_RE = /`([^`\n]+)`/g;
const LANG_ALIAS = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', 'c++': 'cpp', cs: 'csharp', 'c#': 'csharp', rb: 'ruby', kt: 'kotlin', yml: 'yaml', md: 'markdown', htm: 'html', jsx: 'javascript', tsx: 'typescript' };

// Lines that only code looks like. Ordinary sentences rarely end in ; { } or start with these words.
const CODE_LINE = [
  /[;{}]\s*$/,
  /^\s*(?:\/\/|#include|#!|\/\*|\*\/|--\s)/,
  /^\s*(?:const|let|var|function|def|class|import|from|export|return|public|private|static|package|using|fn|func|struct|enum|interface|elif|while|for|if|switch|case|try|catch|async|await|println|print|console\.log|echo|SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\b.*[(){}\[\]=:;]/i,
  /^\s*<\/?[a-z][\w-]*(?:\s[^>]*)?>/i,
  /^\s*[\w.$\[\]"']+\s*(?:=|\+=|-=|=>|:=)\s*\S/,
  /^\s*(?:\$|>)\s*(?:npm|npx|yarn|pnpm|git|pip|python3?|node|cd|ls|mkdir|curl|sudo|docker|brew|apt)\b/,
  /^\s*(?:npm|npx|yarn|pnpm|git|pip3?|python3?|node|docker|brew|sudo|curl)\s+[\w-]/,
  /^\s*[\])}]+[;,)]*\s*$/,
  /^\s*(?:\w+\.)+\w+\(.*\)\s*;?\s*$/,
  /^ {2,}\S|^\t\S/,
];
const codeLine = (l) => CODE_LINE.some(re => re.test(l));

/** True when a message with no backticks is plainly code: most of its lines look like code. */
export function looksLikeCode(text) {
  const s = String(text ?? '').trim();
  if (!s || s.length > 20000 || s.includes("```")) return false;
  const lines = s.split('\n').filter(l => l.trim());
  if (lines.length === 1) {
    const l = lines[0];
    // One line must be unmistakable: a shell command, or a statement with brackets and an ending.
    return /^\s*(?:\$\s*)?(?:npm|npx|yarn|pnpm|git|pip3?|docker|brew|sudo|curl)\s+[\w-]+/.test(l)
      || (/[(\[{]/.test(l) && /[;{}]\s*$/.test(l) && !/[.!?]\s*$/.test(l))
      || /^\s*(?:SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)\b.+\b(?:FROM|VALUES|SET|WHERE|\()/i.test(l)
      || /^\s*(?:const|let|var|def|import|from|#include)\b\s*[\w{*<"']/.test(l) && /[=(;:<>]|\bimport\b/.test(l.slice(6));
  }
  const hits = lines.filter(codeLine).length;
  // Prose with a stray semicolon stays prose: most lines, and at least two, must be code.
  return hits >= 2 && hits / lines.length >= 0.6;
}

/** A best guess at the language, for the label and the keyword set. */
export function guessLanguage(code, hint = '') {
  const h = String(hint || '').toLowerCase();
  if (h) return LANG_ALIAS[h] || h;
  const s = String(code);
  if (/^\s*(?:\$\s*)?(?:npm|npx|yarn|pnpm|git|pip3?|docker|brew|sudo|curl|cd|ls|mkdir)\b/m.test(s) && !/[{};]\s*$/m.test(s)) return 'shell';
  if (/^\s*<(?:!doctype|html|div|span|body|head|p|a|ul|li|section|button)\b/im.test(s)) return 'html';
  if (/^\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\b/im.test(s)) return 'sql';
  if (/^\s*#include\b|\bstd::|\bcout\s*<</m.test(s)) return 'cpp';
  if (/^\s*(?:def |elif |from \w+ import |import \w+$)|:\s*$/m.test(s) && !/[{};]\s*$/m.test(s)) return 'python';
  if (/\bfunc \w+\(|\blet \w+:\s*\w+|\bvar \w+:\s*\w+|\bguard let\b/.test(s) && !/\bfunction\b/.test(s)) return 'swift';
  if (/\bpublic\s+(?:static\s+)?(?:void|class|int|String)\b|System\.out\.print/.test(s)) return 'java';
  if (/\binterface\s+\w+\s*{|:\s*(?:string|number|boolean)\b/.test(s)) return 'typescript';
  if (/\b(?:const|let|var|function)\b|=>|console\.log/.test(s)) return 'javascript';
  if (/^\s*[.#]?[\w-]+\s*{[^}]*:[^}]*}/m.test(s) || /^\s*[\w-]+\s*:\s*[^;]+;\s*$/m.test(s)) return 'css';
  if (/^\s*[{\[]/.test(s.trim()) && (() => { try { JSON.parse(s); return true; } catch { return false; } })()) return 'json';
  return '';
}

/** Splits text into prose and code: { type: 'prose'|'code'|'inline-code', value, lang? }. */
export function splitCode(text) {
  const s = String(text ?? '');
  if (looksLikeCode(s)) return [{ type: 'code', value: s.replace(/^\n+|\s+$/g, ''), lang: guessLanguage(s) }];
  const out = [];
  let at = 0;
  const prose = (value) => {
    let i = 0;
    INLINE_RE.lastIndex = 0;
    for (let m; (m = INLINE_RE.exec(value));) {
      if (m.index > i) out.push({ type: 'prose', value: value.slice(i, m.index) });
      out.push({ type: 'inline-code', value: m[1] });
      i = m.index + m[0].length;
    }
    if (i < value.length) out.push({ type: 'prose', value: value.slice(i) });
  };
  FENCE_RE.lastIndex = 0;
  for (let m; (m = FENCE_RE.exec(s));) {
    if (m.index > at) prose(s.slice(at, m.index));
    const body = m[2].replace(/^\n+|\s+$/g, '');
    if (body) out.push({ type: 'code', value: body, lang: guessLanguage(body, m[1]) });
    at = m.index + m[0].length;
  }
  if (at < s.length) prose(s.slice(at));
  return out;
}

const KEYWORDS = new Set(('abstract and as async await break case catch class const continue def default defer del delete do elif else enum except export extends false fileprivate final finally fn for foreach from func function get go guard if impl implements import in inout init instanceof interface internal is lambda let loop match mod module mut namespace new nil none not null or override package pass private protected pub public raise readonly return self set static struct super switch this throw throws trait true try type typeof undefined union unsafe use using var void where while with yield '
  + 'select from where insert into values update delete create table alter drop join left right inner outer on group by order having limit as distinct and or not null primary key references default').split(' '));
const TOKEN_RE = /(\/\/[^\n]*|#(?!include)[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?|0x[\da-f]+)\b|([A-Za-z_$][\w$]*)/gi;

/** Escaped, lightly highlighted HTML for a code block: keywords, strings, numbers and comments. */
export function highlightCode(code, lang = '') {
  const s = String(code ?? '');
  const hashComments = /^(?:python|shell|ruby|yaml|perl|r)$/.test(lang) || (!lang && /^\s*#(?!include)/m.test(s) && !/[{};]\s*$/m.test(s));
  const dashComments = lang === 'sql' || lang === 'lua' || lang === 'haskell';
  let out = '', at = 0;
  TOKEN_RE.lastIndex = 0;
  for (let m; (m = TOKEN_RE.exec(s));) {
    let [whole, comment, str, num, word] = m;
    if (comment && ((comment.startsWith('#') && !hashComments) || (comment.startsWith('--') && !dashComments))) {
      // Not a comment in this language (a CSS colour, a decrement…): only its first character is consumed.
      TOKEN_RE.lastIndex = m.index + 1;
      out += esc(s.slice(at, m.index + 1)); at = m.index + 1; continue;
    }
    out += esc(s.slice(at, m.index));
    if (comment) out += `<span class="tok-c">${esc(comment)}</span>`;
    else if (str) out += `<span class="tok-s">${esc(str)}</span>`;
    else if (num) out += `<span class="tok-n">${esc(num)}</span>`;
    else if (word && KEYWORDS.has(lang === 'sql' ? word.toLowerCase() : word)) out += `<span class="tok-k">${esc(word)}</span>`;
    else out += esc(whole);
    at = m.index + whole.length;
  }
  return out + esc(s.slice(at));
}

const LANG_LABEL = { javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', shell: 'Terminal', html: 'HTML', css: 'CSS', sql: 'SQL', cpp: 'C++', csharp: 'C#', java: 'Java', swift: 'Swift', json: 'JSON', ruby: 'Ruby', go: 'Go', rust: 'Rust', php: 'PHP', kotlin: 'Kotlin', yaml: 'YAML', markdown: 'Markdown', c: 'C' };
export const languageLabel = (lang) => LANG_LABEL[lang] || (lang ? lang[0].toUpperCase() + lang.slice(1) : 'Code');

/** The first web link in a message (what gets a preview card); links inside code do not count. */
export function firstLink(text) {
  for (const part of splitCode(text)) {
    if (part.type !== 'prose') continue;
    const link = tokenize(part.value).find(t => t.type === 'url');
    if (link) return link.href;
  }
  return null;
}

/** True when a message asks the Assistant (starts with or mentions @assistant / @ai). */
export const mentionsAssistant = (text) => { MENTION_RE.lastIndex = 0; return MENTION_RE.test(String(text || '')); };

const proseHtml = (text) => tokenize(text).map((t) => {
  if (t.type === 'text') return codeStringHtml(t.value).replace(/\n/g, '<br>');
  if (t.type === 'mention') return `<span class="msx-mention">${esc(t.value)}</span>`;
  return `<button type="button" class="msx-entity is-${t.type}" data-entity="${t.type}" data-value="${esc(t.value)}" data-href="${esc(t.href)}">${esc(t.value)}</button>`;
}).join('');

/** HTML for a message: escaped text with tappable chips, code blocks with a Copy button; line breaks kept. */
export function smartHtml(text) {
  return splitCode(text).map((part) => {
    if (part.type === 'inline-code') return `<code class="msx-inline-code">${esc(part.value)}</code>`;
    if (part.type === 'code') {
      return `<div class="msx-code" data-lang="${esc(part.lang)}"><div class="msx-code-head"><span>${esc(languageLabel(part.lang))}</span><button type="button" class="msx-code-copy" data-copy-code aria-label="Copy code">Copy</button></div><pre><code>${highlightCode(part.value, part.lang)}</code></pre></div>`;
    }
    // Blank lines around a block would double the block's own spacing.
    return proseHtml(part.value.replace(/^\n|\n$/g, ''));
  }).join('');
}
