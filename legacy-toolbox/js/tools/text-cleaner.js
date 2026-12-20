/* ============================================================
   Text Cleaner — Invisible character & Unicode sanitizer plus
   per-character inspection (combines text-cleaner & hidden-characters).
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import cleanPanel from '../lib/panels/text/text-cleaner-panel.js';
import hiddenPanel from '../lib/panels/text/hidden-characters-panel.js';

export default makeTabShell({
  id: 'text-cleaner',
  label: 'Text Cleaner',
  tabs: [
    { id: 'clean', label: 'Clean Text', module: cleanPanel },
    { id: 'hidden', label: 'Hidden & Unicode', module: hiddenPanel },
  ],
  aliasModes: {
    find: { tab: 'hidden', mode: 'find' },
    inspect: { tab: 'hidden', mode: 'inspect' },
    hidden: { tab: 'hidden', mode: 'find' },
  },
});
