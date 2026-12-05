/* ============================================================
   Text Transformer — ciphers (ROT13, ROT47, Caesar, Atbash),
   case conversion, URL slugs, reversing, repeating, truncating,
   censoring and palindrome checks.
   ============================================================ */

import { makeTextTool } from '../lib/kit/text-tool.js';
import * as X from '../lib/transforms/text-ops.js';

export const slugify = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]+/g, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');

const CASE_TRANSFORMS = {
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  title: (s) => s.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()),
  sentence: (s) => s.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (m) => m.toUpperCase()),
  camel: (s) => s.replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/[^a-zA-Z0-9]/g, ''),
  pascal: (s) => s.replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/[^a-zA-Z0-9]/g, ''),
  snake: (s) => s.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase().replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, ''),
  kebab: (s) => s.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/[\s_]+/g, '-').toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, ''),
  random: (s) => X.randomCase(s),
  alternate: (s) => X.alternateCase(s),
};

const LEGACY_CASE_MODES = {
  UPPER: 'upper',
  lower: 'lower',
  Title: 'title',
  Sentence: 'sentence',
  camelCase: 'camel',
  PascalCase: 'pascal',
  snake_case: 'snake',
  'kebab-case': 'kebab',
};

const tool = makeTextTool({
  id: 'text-transformer',
  produces: ['text'],
  sample: 'The quick brown fox jumps over the lazy dog.',
  modes: [
    { id: 'cipher', label: 'Cipher',
      fields: [{ key: 'kind', label: 'Cipher', type: 'select', options: [['rot13', 'ROT13'], ['rot47', 'ROT47'], ['caesar', 'Caesar shift'], ['atbash', 'Atbash']], value: 'rot13' },
        { key: 'shift', label: 'Shift', type: 'number', value: 3, show: (v) => v.kind === 'caesar' }, { key: 'decode', label: 'Decode', type: 'checkbox', value: false, show: (v) => v.kind === 'caesar' }],
      run: (i, v) => (v.kind === 'rot47' ? X.rot47(i) : v.kind === 'atbash' ? X.atbash(i) : X.rot(i, v.kind === 'rot13' ? 13 : (v.decode ? -1 : 1) * Number(v.shift || 0))) },
    { id: 'case', label: 'Case',
      fields: [{
        key: 'style',
        label: 'Style',
        type: 'select',
        options: [
          ['upper', 'UPPER'],
          ['lower', 'lower'],
          ['title', 'Title Case'],
          ['sentence', 'Sentence case'],
          ['camel', 'camelCase'],
          ['pascal', 'PascalCase'],
          ['snake', 'snake_case'],
          ['kebab', 'kebab-case'],
          ['random', 'rAnDoM'],
          ['alternate', 'aLtErNaTe'],
        ],
        value: 'upper',
      }],
      run: (i, v) => (CASE_TRANSFORMS[v.style] || CASE_TRANSFORMS.upper)(i) },
    { id: 'slug', label: 'Slug', run: (i) => slugify(i) },
    { id: 'reverse', label: 'Reverse', fields: [{ key: 'unit', label: 'Reverse', type: 'seg', options: [['chars', 'Characters'], ['words', 'Words'], ['lines', 'Lines']], value: 'chars' }], run: (i, v) => X.reverseText(i, v.unit) },
    { id: 'repeat', label: 'Repeat', fields: [{ key: 'times', label: 'Times', type: 'number', value: 3, min: 1, max: 10000 }, { key: 'sep', label: 'Separator (\\n = new line)', type: 'text', value: '\\n' }], run: (i, v) => X.repeatText(i, Number(v.times) || 1, v.sep) },
    { id: 'truncate', label: 'Truncate', fields: [{ key: 'max', label: 'Keep', type: 'number', value: 20, min: 1 }, { key: 'by', label: 'Count', type: 'seg', options: [['chars', 'Characters'], ['words', 'Words']], value: 'chars' }, { key: 'ellipsis', label: 'Ending', type: 'text', value: '…' }],
      run: (i, v) => i.split('\n').map((l) => X.truncateText(l, Number(v.max) || 1, { by: v.by, ellipsis: v.ellipsis })).join('\n') },
    { id: 'censor', label: 'Censor', fields: [{ key: 'words', label: 'Words to hide (comma or line separated)', type: 'textarea', value: 'fox, dog', wide: true }, { key: 'mask', label: 'Mask', type: 'text', value: '*' }, { key: 'keepFirst', label: 'Keep first letter', type: 'checkbox', value: false }],
      run: (i, v) => X.censor(i, v.words, { mask: v.mask || '*', keepFirst: v.keepFirst }) },
    { id: 'palindrome', label: 'Palindrome',
      run(i) {
        const lines = i.split('\n').filter((l) => l.trim());
        return { text: lines.map((l) => `${X.isPalindrome(l) ? '✓' : '✗'}  ${l}`).join('\n'), stats: [['palindromes', lines.filter(X.isPalindrome).length], ['lines', lines.length]] };
      } },
  ],
});

export default {
  ...tool,
  async runHeadless(input, options = {}) {
    if (options?.mode && LEGACY_CASE_MODES[options.mode]) {
      return tool.runHeadless(input, { ...options, mode: 'case', style: LEGACY_CASE_MODES[options.mode] });
    }
    return tool.runHeadless(input, options);
  },
};
