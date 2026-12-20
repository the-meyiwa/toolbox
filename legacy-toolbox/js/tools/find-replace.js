/* ============================================================
   Find & Replace + Extract — combined find/replace and structured
   entity extraction (emails, URLs, phones, IPs, dates, amounts).
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import replacePanel from '../lib/panels/text/find-replace-panel.js';
import extractPanel from '../lib/panels/text/text-extractor-panel.js';

export default makeTabShell({
  id: 'find-replace',
  label: 'Find & Replace',
  tabs: [
    { id: 'replace', label: 'Find & Replace', module: replacePanel },
    { id: 'extract', label: 'Extract', module: extractPanel },
  ],
  aliasModes: {
    literal: { tab: 'replace', mode: 'literal' },
    extract: { tab: 'extract' },
  },
  describe() {
    const rep = replacePanel.describe();
    const ext = extractPanel.describe();
    return {
      kind: 'text',
      execution: 'local',
      input: rep.input || 'Input text',
      modes: [
        ...(rep.modes || []),
        { id: 'extract', label: 'Extract (emails, URLs, phones, IPs, dates, amounts)' },
      ],
      options: [
        ...(rep.options || []),
        ...(ext.options || []),
      ],
    };
  },
  runHeadless(input, options = {}) {
    const opts = { ...(options || {}) };
    const mode = opts.mode;
    if (opts.tab === 'extract' || mode === 'extract' || (!mode && opts.kind !== undefined && opts.find === undefined)) {
      const nextOpts = { ...opts };
      delete nextOpts.tab;
      delete nextOpts.mode;
      return extractPanel.runHeadless(input, nextOpts);
    }
    if (!mode || mode === 'literal' || opts.tab === 'replace') {
      const nextOpts = { ...opts, mode: 'literal' };
      delete nextOpts.tab;
      return replacePanel.runHeadless(input, nextOpts);
    }
    throw new Error('Choose a supported mode.');
  },
});
