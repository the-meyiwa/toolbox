import type { Diagnostic, SourceSpan } from './diagnostics';

export type TokenKind =
  | 'ident'
  | 'int'
  | 'float'
  | 'text'
  | 'keyword'
  | 'op'
  | 'punct'
  | 'newline'
  | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  span: SourceSpan;
}

const KEYWORDS = new Set([
  'app',
  'use',
  'pub',
  'let',
  'var',
  'fn',
  'async',
  'record',
  'if',
  'else',
  'for',
  'in',
  'while',
  'return',
  'match',
  'await',
  'true',
  'false',
  'Ok',
  'Err',
  'Some',
  'None',
]);

const TWO_CHAR_OPS = new Set(['->', '=>', '??', '==', '!=', '<=', '>=', '&&', '||']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '%', '=', '!', '<', '>', '?']);
const PUNCT = new Set(['(', ')', '{', '}', '[', ']', ',', ':', '.', ';']);

export function lex(source: string, file = 'main.loom'): { tokens: Token[]; diagnostics: Diagnostic[] } {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const makeSpan = (start: number, end: number, startLine: number, startCol: number): SourceSpan => ({
    file,
    start,
    end,
    line: startLine,
    col: startCol,
  });

  while (i < source.length) {
    const ch = source[i]!;

    // Whitespace (non-newline)
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }

    // Newline
    if (ch === '\n') {
      tokens.push({ kind: 'newline', value: '\n', span: makeSpan(i, i + 1, line, col) });
      i++;
      line++;
      col = 1;
      continue;
    }

    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') {
        i++;
        col++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      const sLine = line;
      const sCol = col;
      i += 2;
      col += 2;
      let closed = false;
      while (i < source.length) {
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          col += 2;
          closed = true;
          break;
        }
        if (source[i] === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      if (!closed) {
        diagnostics.push({
          code: 'E002',
          severity: 'error',
          message: 'Unterminated block comment.',
          span: makeSpan(start, i, sLine, sCol),
          hint: 'Close the comment with `*/`.',
        });
      }
      continue;
    }

    // String literal
    if (ch === '"') {
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      col++;
      let text = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i]!;
        if (c === '"') {
          i++;
          col++;
          closed = true;
          break;
        }
        if (c === '\\' && i + 1 < source.length) {
          const next = source[i + 1]!;
          if (next === 'n') text += '\n';
          else if (next === 't') text += '\t';
          else if (next === '"') text += '"';
          else if (next === '\\') text += '\\';
          else if (next === '{') text += '\\{';
          else text += next;
          i += 2;
          col += 2;
          continue;
        }
        if (c === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        text += c;
        i++;
      }
      if (!closed) {
        diagnostics.push({
          code: 'E003',
          severity: 'error',
          message: 'Unterminated text literal.',
          span: makeSpan(start, i, sLine, sCol),
          hint: 'Add a closing `"` quote.',
        });
      }
      tokens.push({ kind: 'text', value: text, span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      const sCol = col;
      let isFloat = false;
      while (i < source.length && /[0-9_]/.test(source[i]!)) {
        i++;
        col++;
      }
      if (source[i] === '.' && /[0-9]/.test(source[i + 1] || '')) {
        isFloat = true;
        i++;
        col++;
        while (i < source.length && /[0-9_]/.test(source[i]!)) {
          i++;
          col++;
        }
      }
      const raw = source.slice(start, i).replace(/_/g, '');
      tokens.push({
        kind: isFloat ? 'float' : 'int',
        value: raw,
        span: makeSpan(start, i, line, sCol),
      });
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      const sCol = col;
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i]!)) {
        i++;
        col++;
      }
      const word = source.slice(start, i);
      tokens.push({
        kind: KEYWORDS.has(word) ? 'keyword' : 'ident',
        value: word,
        span: makeSpan(start, i, line, sCol),
      });
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ kind: 'op', value: two, span: makeSpan(i, i + 2, line, col) });
      i += 2;
      col += 2;
      continue;
    }

    // Single-character operators
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: 'op', value: ch, span: makeSpan(i, i + 1, line, col) });
      i++;
      col++;
      continue;
    }

    // Punctuation
    if (PUNCT.has(ch)) {
      tokens.push({ kind: 'punct', value: ch, span: makeSpan(i, i + 1, line, col) });
      i++;
      col++;
      continue;
    }

    diagnostics.push({
      code: 'E001',
      severity: 'error',
      message: `Unexpected character "${ch}".`,
      span: makeSpan(i, i + 1, line, col),
      hint: 'Remove or escape this character.',
    });
    i++;
    col++;
  }

  tokens.push({ kind: 'eof', value: '', span: makeSpan(i, i, line, col) });
  return { tokens, diagnostics };
}
