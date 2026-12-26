import type { Diagnostic, SourceSpan } from './diagnostics';

export type TokenKind =
  | 'ident'
  | 'int'
  | 'float'
  | 'text'
  | 'template_start' // text chunk before `${`
  | 'template_mid'   // text chunk between `}` and next `${`
  | 'template_end'   // text chunk between `}` and closing `"`
  | 'interp_start'   // `${`
  | 'interp_end'     // closing `}` of `${...}`
  | 'keyword'
  | 'op'
  | 'punct'
  | 'map_start'      // `#{`
  | 'newline'
  | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  span: SourceSpan;
}

export const KEYWORDS = new Set([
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

interface InterpFrame {
  braceDepth: number;
}

export function lex(source: string, file = 'main.loom'): { tokens: Token[]; diagnostics: Diagnostic[] } {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const interpStack: InterpFrame[] = [];

  const makeSpan = (
    start: number,
    end: number,
    startLine: number,
    startCol: number,
    endLine = line,
    endCol = col,
  ): SourceSpan => ({
    file,
    start,
    end,
    line: startLine,
    col: startCol,
    endLine,
    endCol,
  });

  const scanStringChunk = (isContinuation: boolean) => {
    const chunkStart = i;
    const startLine = line;
    const startCol = col;
    if (!isContinuation) {
      i++; // consume opening `"`
      col++;
    }
    let text = '';
    while (i < source.length) {
      const c = source[i]!;
      if (c === '"') {
        i++;
        col++;
        tokens.push({
          kind: isContinuation ? 'template_end' : 'text',
          value: text,
          span: makeSpan(chunkStart, i, startLine, startCol),
        });
        return;
      }
      if (c === '$' && source[i + 1] === '{') {
        tokens.push({
          kind: isContinuation ? 'template_mid' : 'template_start',
          value: text,
          span: makeSpan(chunkStart, i, startLine, startCol),
        });
        const interpStart = i;
        const iLine = line;
        const iCol = col;
        i += 2;
        col += 2;
        tokens.push({
          kind: 'interp_start',
          value: '${',
          span: makeSpan(interpStart, i, iLine, iCol),
        });
        interpStack.push({ braceDepth: 0 });
        return;
      }
      if (c === '\\' && i + 1 < source.length) {
        const next = source[i + 1]!;
        if (next === 'n') text += '\n';
        else if (next === 'r') text += '\r';
        else if (next === 't') text += '\t';
        else if (next === '"') text += '"';
        else if (next === '\\') text += '\\';
        else if (next === '$') text += '$';
        else {
          diagnostics.push({
            code: 'E004',
            severity: 'error',
            message: `Unknown escape sequence "\\${next}".`,
            span: makeSpan(i, i + 2, line, col, line, col + 2),
            hint: 'Valid escapes are \\n, \\r, \\t, \\", \\\\, and \\$.',
          });
          text += next;
        }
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

    diagnostics.push({
      code: 'E003',
      severity: 'error',
      message: 'Unterminated text literal.',
      span: makeSpan(chunkStart, i, startLine, startCol),
      hint: 'Add a closing `"` quote.',
    });
    tokens.push({
      kind: isContinuation ? 'template_end' : 'text',
      value: text,
      span: makeSpan(chunkStart, i, startLine, startCol),
    });
  };

  while (i < source.length) {
    const ch = source[i]!;

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }

    // Newline
    if (ch === '\n') {
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      line++;
      col = 1;
      tokens.push({ kind: 'newline', value: '\n', span: makeSpan(start, i, sLine, sCol, sLine, sCol + 1) });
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

    // Block comment (supports nesting)
    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      const sLine = line;
      const sCol = col;
      i += 2;
      col += 2;
      let depth = 1;
      while (i < source.length && depth > 0) {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth++;
          i += 2;
          col += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth--;
          i += 2;
          col += 2;
        } else {
          if (source[i] === '\n') {
            line++;
            col = 1;
          } else {
            col++;
          }
          i++;
        }
      }
      if (depth > 0) {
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

    // Map literal opener `#{`
    if (ch === '#' && source[i + 1] === '{') {
      const start = i;
      const sLine = line;
      const sCol = col;
      i += 2;
      col += 2;
      if (interpStack.length > 0) {
        interpStack[interpStack.length - 1]!.braceDepth++;
      }
      tokens.push({ kind: 'map_start', value: '#{', span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    // String / interpolated template literal
    if (ch === '"') {
      scanStringChunk(false);
      continue;
    }

    // Track `{` and `}` inside `${...}` interpolation
    if (ch === '{' && interpStack.length > 0) {
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      col++;
      interpStack[interpStack.length - 1]!.braceDepth++;
      tokens.push({ kind: 'punct', value: '{', span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    if (ch === '}' && interpStack.length > 0) {
      const frame = interpStack[interpStack.length - 1]!;
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      col++;
      if (frame.braceDepth === 0) {
        interpStack.pop();
        tokens.push({ kind: 'interp_end', value: '}', span: makeSpan(start, i, sLine, sCol) });
        scanStringChunk(true);
        continue;
      }
      frame.braceDepth--;
      tokens.push({ kind: 'punct', value: '}', span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    // Numbers (Int / Float)
    if (/[0-9]/.test(ch)) {
      const start = i;
      const sLine = line;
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
        span: makeSpan(start, i, sLine, sCol),
      });
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      const sLine = line;
      const sCol = col;
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i]!)) {
        i++;
        col++;
      }
      const word = source.slice(start, i);
      tokens.push({
        kind: KEYWORDS.has(word) ? 'keyword' : 'ident',
        value: word,
        span: makeSpan(start, i, sLine, sCol),
      });
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      const start = i;
      const sLine = line;
      const sCol = col;
      i += 2;
      col += 2;
      tokens.push({ kind: 'op', value: two, span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    // Single-character operators
    if (ONE_CHAR_OPS.has(ch)) {
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      col++;
      tokens.push({ kind: 'op', value: ch, span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    // Punctuation
    if (PUNCT.has(ch)) {
      const start = i;
      const sLine = line;
      const sCol = col;
      i++;
      col++;
      tokens.push({ kind: 'punct', value: ch, span: makeSpan(start, i, sLine, sCol) });
      continue;
    }

    diagnostics.push({
      code: 'E001',
      severity: 'error',
      message: `Unexpected character "${ch}".`,
      span: makeSpan(i, i + 1, line, col, line, col + 1),
      hint: 'Remove or escape this character.',
    });
    i++;
    col++;
  }

  tokens.push({ kind: 'eof', value: '', span: makeSpan(i, i, line, col) });
  return { tokens, diagnostics };
}
