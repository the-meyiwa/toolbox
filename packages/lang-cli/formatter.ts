import type { Diagnostic } from '../lang-core/diagnostics';
import { lex, type Token } from '../lang-core/lexer';
import { parse } from '../lang-core/parser';

export interface FormatResult {
  ok: boolean;
  changed: boolean;
  formatted: string;
  diagnostics: Diagnostic[];
}

interface RawComment {
  start: number;
  end: number;
  line: number;
  endLine: number;
  text: string;
  isBlock: boolean;
}

/**
 * Extracts comments with exact byte offsets while respecting Loom string literals
 * (including `${expr}` interpolations) so comment delimiters inside strings are never touched.
 */
function extractComments(source: string): RawComment[] {
  const comments: RawComment[] = [];
  let i = 0;
  let line = 1;
  let inString = false;
  const interpDepthStack: number[] = [];

  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (inString) {
      if (ch === '\\') {
        if (next === '\n') line++;
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        inString = false;
        interpDepthStack.push(0);
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
        i++;
        continue;
      }
      if (ch === '\n') line++;
      i++;
      continue;
    }

    if (interpDepthStack.length > 0) {
      if (ch === '{') {
        interpDepthStack[interpDepthStack.length - 1]!++;
        i++;
        continue;
      }
      if (ch === '}') {
        if (interpDepthStack[interpDepthStack.length - 1] === 0) {
          interpDepthStack.pop();
          inString = true;
          i++;
          continue;
        }
        interpDepthStack[interpDepthStack.length - 1]!--;
        i++;
        continue;
      }
    }

    if (ch === '"') {
      inString = true;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      const start = i;
      const startLine = line;
      while (i < source.length && source[i] !== '\n') i++;
      comments.push({
        start,
        end: i,
        line: startLine,
        endLine: line,
        text: source.slice(start, i).trimEnd(),
        isBlock: false,
      });
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      const startLine = line;
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          if (source[i] === '\n') line++;
          i++;
        }
      }
      comments.push({
        start,
        end: i,
        line: startLine,
        endLine: line,
        text: source.slice(start, i),
        isBlock: true,
      });
      continue;
    }

    if (ch === '\n') line++;
    i++;
  }
  return comments;
}

const BINARY_SPACED_OPS = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '=',
  '->',
  '=>',
]);

const KEYWORD_SPACE_AFTER = new Set([
  'use',
  'as',
  'pub',
  'let',
  'var',
  'fn',
  'async',
  'worker',
  'record',
  'choice',
  'trait',
  'implement',
  'for',
  'in',
  'while',
  'if',
  'else',
  'match',
  'return',
  'defer',
  'with',
  'await',
]);

type FormatItem =
  | { kind: 'tok'; tok: Token; raw: string }
  | { kind: 'comment'; comment: RawComment };

function isUnaryMinusContext(prev: Token | null): boolean {
  if (!prev) return true;
  if (prev.kind === 'newline' || prev.kind === 'op' || prev.kind === 'interp_start' || prev.kind === 'map_start') {
    return true;
  }
  if (prev.kind === 'punct' && ['(', '[', '{', ',', ':', ';'].includes(prev.value)) {
    return true;
  }
  if (prev.kind === 'keyword' && ['return', 'in', 'if', 'while', 'else', 'match'].includes(prev.value)) {
    return true;
  }
  return false;
}

function isGenericAngle(tokens: Token[], idx: number): boolean {
  const cur = tokens[idx]!;
  if (cur.kind !== 'op' || (cur.value !== '<' && cur.value !== '>')) return false;
  if (cur.value === '<') {
    const prev = tokens[idx - 1];
    // Generic params/args follow an uppercase type name or `fn name`
    if (prev && prev.kind === 'ident') {
      if (/^[A-Z]/.test(prev.value)) return true;
      const prev2 = tokens[idx - 2];
      if (prev2 && prev2.kind === 'keyword' && ['fn', 'record', 'choice', 'trait'].includes(prev2.value)) {
        return true;
      }
    }
    return false;
  }
  // Closing `>`: look back on the same line for matching unmatched generic `<`
  let depth = 0;
  for (let j = idx - 1; j >= 0; j--) {
    const t = tokens[j]!;
    if (t.kind === 'newline' || (t.kind === 'punct' && (t.value === '{' || t.value === '}' || t.value === ';'))) {
      return false;
    }
    if (t.kind === 'op' && t.value === '>') depth++;
    if (t.kind === 'op' && t.value === '<') {
      if (depth === 0) return isGenericAngle(tokens, j);
      depth--;
    }
  }
  return false;
}

function isUsePathSlash(tokens: Token[], idx: number): boolean {
  const cur = tokens[idx]!;
  if (cur.kind !== 'op' || cur.value !== '/') return false;
  for (let j = idx - 1; j >= 0; j--) {
    const t = tokens[j]!;
    if (t.kind === 'newline') return false;
    if (t.kind === 'keyword' && t.value === 'use') return true;
    if (t.kind === 'keyword' && t.value === 'as') return false;
  }
  return false;
}

function needsSpaceBetween(
  prev: Token,
  curr: Token,
  tokens: Token[],
  prevIdx: number,
  currIdx: number,
): boolean {
  // Template string interpolation parts stay tightly joined to `${` and `}`
  if (
    prev.kind === 'template_start' ||
    prev.kind === 'template_mid' ||
    prev.kind === 'interp_start' ||
    curr.kind === 'interp_start' ||
    curr.kind === 'interp_end' ||
    curr.kind === 'template_mid' ||
    curr.kind === 'template_end'
  ) {
    return false;
  }

  // `#{` has a space inside `#{ a: 1 }` unless immediately closed `#{}`
  if (prev.kind === 'map_start') return !(curr.kind === 'punct' && curr.value === '}');

  // Preserve space after `use` before relative module paths (`use ./foo`, `use ../bar`)
  if (prev.kind === 'keyword' && prev.value === 'use' && curr.kind === 'punct' && curr.value === '.') {
    return true;
  }

  // Tight punctuation
  if (curr.kind === 'punct' && [',', ';', ':', '.', ')', ']'].includes(curr.value)) return false;
  if (prev.kind === 'punct' && ['(', '[', '.'].includes(prev.value)) return false;
  if (curr.kind === 'punct' && curr.value === '(') {
    if (prev.kind === 'keyword' && ['if', 'while', 'match', 'return', 'for', 'in', 'else'].includes(prev.value)) {
      return true;
    }
    return false;
  }
  if (curr.kind === 'punct' && curr.value === '[') {
    if (prev.kind === 'ident' || (prev.kind === 'punct' && [')', ']'].includes(prev.value))) return false;
    if (prev.kind === 'op' || prev.kind === 'keyword' || (prev.kind === 'punct' && [',', ':', '{'].includes(prev.value))) {
      return true;
    }
    return false;
  }
  if (curr.kind === 'punct' && curr.value === '{') return true;
  if (prev.kind === 'punct' && prev.value === '{') return !(curr.kind === 'punct' && curr.value === '}');
  if (curr.kind === 'punct' && curr.value === '}') {
    if (prev.kind === 'punct' && prev.value === '{') return false;
    return true;
  }
  if (prev.kind === 'punct' && [',', ':', ';'].includes(prev.value)) return true;

  // Path slashes in `use std/text` or `use ./models`
  if (isUsePathSlash(tokens, currIdx) || isUsePathSlash(tokens, prevIdx)) return false;

  // Generic `<...>`
  if (isGenericAngle(tokens, currIdx) || isGenericAngle(tokens, prevIdx)) {
    if (prev.kind === 'op' && prev.value === '>' && curr.kind === 'ident') return true;
    if (prev.kind === 'op' && prev.value === '>' && curr.kind === 'keyword') return true;
    return false;
  }

  // Unary `!`, postfix `?`, unary `-`
  if (curr.kind === 'op' && curr.value === '?') return false;
  if (prev.kind === 'op' && prev.value === '!') return false;
  if (prev.kind === 'op' && prev.value === '-' && isUnaryMinusContext(tokens[prevIdx - 1] ?? null)) {
    return false;
  }

  // Binary spaced operators (including `<` and `>` when not generic)
  if (curr.kind === 'op' && (BINARY_SPACED_OPS.has(curr.value) || curr.value === '<' || curr.value === '>')) {
    return true;
  }
  if (prev.kind === 'op' && (BINARY_SPACED_OPS.has(prev.value) || prev.value === '<' || prev.value === '>')) {
    return true;
  }

  // Keywords
  if (prev.kind === 'keyword' && KEYWORD_SPACE_AFTER.has(prev.value)) {
    if (prev.value === 'fn' && curr.kind === 'punct' && curr.value === '(') return false;
    return true;
  }
  if (curr.kind === 'keyword' && ['as', 'in', 'else', 'with', 'for'].includes(curr.value)) {
    return true;
  }

  if ((prev.kind === 'ident' || prev.kind === 'keyword') && (curr.kind === 'ident' || curr.kind === 'keyword')) {
    return true;
  }

  return false;
}

/**
 * Canonical, deterministic, idempotent Loom formatter backed by the real lexer and parser.
 * Never corrupts malformed syntax: if `parse()` reports errors, formatting aborts safely.
 */
export function formatLoomSource(source: string, file = 'main.loom'): FormatResult {
  const parsed = parse(source, file);
  const errors = parsed.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    return {
      ok: false,
      changed: false,
      formatted: source,
      diagnostics: parsed.diagnostics,
    };
  }

  const normalized = source.replace(/\r\n/g, '\n');
  const { tokens } = lex(normalized, file);
  const comments = extractComments(normalized);

  // Merge non-eof tokens and comments by original byte start offset
  const items: FormatItem[] = [];
  let tIdx = 0;
  let cIdx = 0;

  while (tIdx < tokens.length || cIdx < comments.length) {
    const tok = tokens[tIdx];
    const com = comments[cIdx];
    if (tok && tok.kind === 'eof') {
      tIdx++;
      continue;
    }
    if (tok && (!com || tok.span.start <= com.start)) {
      const raw = normalized.slice(tok.span.start, tok.span.end);
      items.push({ kind: 'tok', tok, raw });
      tIdx++;
    } else if (com) {
      items.push({ kind: 'comment', comment: com });
      cIdx++;
    }
  }

  // Group items into logical source lines (preserving intentional single blank lines)
  const rawLines: Array<{ items: FormatItem[]; hadBlankBefore: boolean }> = [];
  let curLine: FormatItem[] = [];
  let consecutiveNewlines = 0;

  for (const item of items) {
    if (item.kind === 'tok' && item.tok.kind === 'newline') {
      if (curLine.length > 0) {
        rawLines.push({ items: curLine, hadBlankBefore: consecutiveNewlines >= 2 });
        curLine = [];
        consecutiveNewlines = 1;
      } else {
        consecutiveNewlines++;
      }
    } else {
      curLine.push(item);
    }
  }
  if (curLine.length > 0) {
    rawLines.push({ items: curLine, hadBlankBefore: consecutiveNewlines >= 2 });
  }

  // Render each line with canonical indentation and token spacing
  const outLines: string[] = [];
  let indent = 0;

  const isOpener = (t: Token) =>
    t.kind === 'map_start' ||
    (t.kind === 'punct' && (t.value === '{' || t.value === '[' || t.value === '('));
  const isCloser = (t: Token) =>
    t.kind === 'punct' && (t.value === '}' || t.value === ']' || t.value === ')');

  for (let li = 0; li < rawLines.length; li++) {
    const entry = rawLines[li]!;
    if (li > 0 && entry.hadBlankBefore) {
      outLines.push('');
    }

    const lineToks = entry.items
      .filter((x): x is { kind: 'tok'; tok: Token; raw: string } => x.kind === 'tok')
      .map((x) => x.tok);

    // Count leading closers to dedent the line before printing
    let leadingClosers = 0;
    for (const t of lineToks) {
      if (isCloser(t)) leadingClosers++;
      else break;
    }
    const lineIndent = Math.max(0, indent - leadingClosers);

    // Format line contents
    let buf = '';
    let prevTok: Token | null = null;
    let prevTokIdx = -1;
    let tokCursor = 0;

    for (const item of entry.items) {
      if (item.kind === 'comment') {
        if (buf.length > 0 && !buf.endsWith(' ')) buf += ' ';
        buf += item.comment.text;
        continue;
      }
      const curr = item.tok;
      const currIdx = tokCursor++;
      if (prevTok && needsSpaceBetween(prevTok, curr, lineToks, prevTokIdx, currIdx)) {
        buf += ' ';
      }
      buf += item.raw;
      prevTok = curr;
      prevTokIdx = currIdx;
    }

    outLines.push(`${'  '.repeat(lineIndent)}${buf.trimEnd()}`);

    // Update net indent delta for subsequent lines
    let delta = 0;
    for (const t of lineToks) {
      if (isOpener(t)) delta++;
      else if (isCloser(t)) delta--;
    }
    indent = Math.max(0, indent + delta);
  }

  const formatted = outLines.length === 0 ? '' : `${outLines.join('\n').trimEnd()}\n`;

  // Safety verification: formatted output must remain 100% valid Loom syntax
  const recheck = parse(formatted, file);
  if (recheck.diagnostics.some((d) => d.severity === 'error')) {
    return {
      ok: false,
      changed: false,
      formatted: source,
      diagnostics: [
        {
          code: 'E599',
          severity: 'error',
          message: 'Internal formatter safety check failed; original file preserved untouched.',
          span: { file, start: 0, end: 0, line: 1, col: 1 },
        },
      ],
    };
  }

  return {
    ok: true,
    changed: formatted !== source,
    formatted,
    diagnostics: [],
  };
}
