import {
  foldService,
  indentUnit,
  LanguageSupport,
  StreamLanguage,
  type StringStream,
} from '@codemirror/language';
import { KEYWORDS } from '../lang-core/lexer';

interface LoomStreamState {
  commentDepth: number;
  inString: boolean;
  interpBraces: number[];
  afterFnOrType: 'fn' | 'type' | null;
}

const CONTROL_KEYWORDS = new Set([
  'if',
  'else',
  'match',
  'for',
  'in',
  'while',
  'return',
  'defer',
  'await',
  'with',
]);

const MODIFIER_KEYWORDS = new Set(['pub', 'async', 'worker', 'use', 'as']);
const DECL_KEYWORDS = new Set(['fn', 'let', 'var', 'record', 'choice', 'trait', 'implement']);
const BOOL_KEYWORDS = new Set(['true', 'false']);
const VARIANT_KEYWORDS = new Set(['Ok', 'Err', 'Some', 'None']);
const BUILTIN_TYPES = new Set([
  'Int',
  'Float',
  'Text',
  'Bool',
  'Bytes',
  'Void',
  'List',
  'MutList',
  'Map',
  'MutMap',
  'Set',
  'MutSet',
  'Option',
  'Result',
  'Task',
  'Error',
  'AnyValue',
]);

function tokenString(stream: StringStream, state: LoomStreamState): string | null {
  if (stream.peek() === '"') {
    stream.next();
    state.inString = false;
    return 'string';
  }
  if (stream.match('${')) {
    state.inString = false;
    state.interpBraces.push(0);
    return 'bracket';
  }
  if (stream.peek() === '\\') {
    stream.next();
    const esc = stream.next();
    if (esc && ['n', 'r', 't', '"', '\\', '$'].includes(esc)) {
      return 'escape';
    }
    return 'invalid';
  }
  while (!stream.eol()) {
    const ch = stream.peek();
    if (ch === '"' || ch === '\\') break;
    if (ch === '$' && stream.string[stream.pos + 1] === '{') break;
    stream.next();
  }
  return 'string';
}

export const loomStreamLanguage = StreamLanguage.define<LoomStreamState>({
  name: 'loom',
  startState: (): LoomStreamState => ({
    commentDepth: 0,
    inString: false,
    interpBraces: [],
    afterFnOrType: null,
  }),
  copyState: (s): LoomStreamState => ({
    commentDepth: s.commentDepth,
    inString: s.inString,
    interpBraces: [...s.interpBraces],
    afterFnOrType: s.afterFnOrType,
  }),
  token(stream, state): string | null {
    // 1. Nested block comments /* ... */
    if (state.commentDepth > 0) {
      while (!stream.eol()) {
        if (stream.match('/*')) {
          state.commentDepth++;
        } else if (stream.match('*/')) {
          state.commentDepth--;
          if (state.commentDepth === 0) break;
        } else {
          stream.next();
        }
      }
      return 'comment';
    }

    // 2. Inside string literal (or resumed after `${expr}`)
    if (state.inString) {
      return tokenString(stream, state);
    }

    if (stream.eatSpace()) return null;

    // 3. Comments
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.commentDepth = 1;
      return 'comment';
    }

    // 4. String start
    if (stream.peek() === '"') {
      stream.next();
      state.inString = true;
      return 'string';
    }

    // 5. Map literal `#{`
    if (stream.match('#{')) {
      if (state.interpBraces.length > 0) {
        state.interpBraces[state.interpBraces.length - 1]!++;
      }
      return 'bracket';
    }

    // 6. Braces (track interpolation closure)
    const ch = stream.peek();
    if (ch === '{') {
      stream.next();
      if (state.interpBraces.length > 0) {
        state.interpBraces[state.interpBraces.length - 1]!++;
      }
      return 'brace';
    }
    if (ch === '}') {
      stream.next();
      if (state.interpBraces.length > 0) {
        const top = state.interpBraces[state.interpBraces.length - 1]!;
        if (top === 0) {
          state.interpBraces.pop();
          state.inString = true;
          return 'bracket';
        }
        state.interpBraces[state.interpBraces.length - 1] = top - 1;
      }
      return 'brace';
    }

    // 7. Numbers (Float and Int)
    if (stream.match(/^\d+\.\d+(?:[eE][+-]?\d+)?/)) return 'number';
    if (stream.match(/^\d+/)) return 'number';

    // 8. Multi-char & single-char operators
    if (stream.match(/^(?:->|=>|\?\?|==|!=|<=|>=|&&|\|\|)/)) return 'operator';
    if (stream.match(/^[+\-*/%<>!=?]/)) return 'operator';

    // 9. Punctuation & brackets
    if (stream.match(/^[()[\]]/)) return 'bracket';
    if (stream.match(/^[,:.;]/)) return 'punctuation';

    // 10. Identifiers, keywords, types, constructors
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      const word = stream.current();
      const prevHint = state.afterFnOrType;
      state.afterFnOrType = null;

      if (prevHint === 'fn') return 'def';
      if (prevHint === 'type') return 'typeName';

      // Contextual metadata block headers `app {` / `project {`
      if ((word === 'app' || word === 'project') && /^\s*\{/.test(stream.string.slice(stream.pos))) {
        return 'keyword';
      }
      if (BOOL_KEYWORDS.has(word)) return 'bool';
      if (VARIANT_KEYWORDS.has(word)) return 'atom';
      if (CONTROL_KEYWORDS.has(word)) return 'keyword';
      if (MODIFIER_KEYWORDS.has(word)) return 'modifier';
      if (DECL_KEYWORDS.has(word)) {
        if (word === 'fn') state.afterFnOrType = 'fn';
        else if (word === 'record' || word === 'choice' || word === 'trait') state.afterFnOrType = 'type';
        return 'keyword';
      }
      if (KEYWORDS.has(word)) return 'keyword';
      if (BUILTIN_TYPES.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) return 'typeName';

      // Function call lookahead `foo(`
      if (/^\s*\(/.test(stream.string.slice(stream.pos))) {
        return 'variableName.function';
      }
      return 'variableName';
    }

    // 11. Invalid / unexpected character
    stream.next();
    return 'invalid';
  },
  indent(state, textAfter) {
    if (state.commentDepth > 0 || state.inString) return null;
    const trimmed = textAfter.trim();
    if (/^[}\])]/.test(trimmed)) return 0;
    return null;
  },
  languageData: {
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
    closeBrackets: { brackets: ['(', '[', '{', '"'] },
    indentOnInput: /^\s*[}\])]$/,
  },
});

/**
 * Brace-aware code folding for Loom blocks (`fn`, `record`, `choice`, `trait`, `implement`, `match`, `project`, `app`).
 */
export const loomFoldService = foldService.of((state, lineStart, lineEnd) => {
  const lineText = state.doc.sliceString(lineStart, lineEnd);
  const openIdx = lineText.lastIndexOf('{');
  if (openIdx < 0) return null;
  const from = lineStart + openIdx + 1;

  let depth = 1;
  let pos = from;
  const maxPos = state.doc.length;
  let inStr = false;
  while (pos < maxPos && depth > 0) {
    const ch = state.doc.sliceString(pos, pos + 1);
    if (ch === '\\' && inStr) {
      pos += 2;
      continue;
    }
    if (ch === '"') inStr = !inStr;
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0) {
      const endLine = state.doc.lineAt(pos);
      if (endLine.from <= lineEnd) return null;
      return { from, to: pos };
    }
    pos++;
  }
  return null;
});

/**
 * Complete native CodeMirror 6 LanguageSupport for `.loom` files.
 */
export function loomLanguage(): LanguageSupport {
  return new LanguageSupport(loomStreamLanguage, [loomFoldService, indentUnit.of('  ')]);
}
