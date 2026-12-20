/* ============================================================
   Metronome & Tempo Delay Workbench — visual/audio beat click
   plus BPM-to-millisecond delay & LFO time table.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import metronomePanel from '../lib/panels/music/metronome-panel.js';
import tempoDelayPanel from '../lib/panels/music/tempo-delay-panel.js';

export default makeTabShell({
  id: 'metronome',
  label: 'Metronome & Tempo Delay',
  tabs: [
    { id: 'metronome', label: 'Metronome', module: metronomePanel },
    { id: 'delay', label: 'Tempo Delay', module: tempoDelayPanel },
  ],
  aliasModes: {
    delay: { tab: 'delay' },
  },
});
