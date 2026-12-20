/* ============================================================
   Colour Workbench — Convert Formats, Palette Generator,
   WCAG Contrast Checker, and Colour Blindness Simulator.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import convertPanel from '../lib/panels/design/convert-panel.js';
import palettePanel from '../lib/panels/design/palette-panel.js';
import contrastPanel from '../lib/panels/design/contrast-panel.js';
import blindnessPanel from '../lib/panels/design/blindness-panel.js';

export default makeTabShell({
  id: 'color-converter',
  label: 'Colour Workbench',
  tabs: [
    { id: 'convert', label: 'Convert', module: convertPanel },
    { id: 'palette', label: 'Palette', module: palettePanel },
    { id: 'contrast', label: 'Contrast', module: contrastPanel },
    { id: 'blindness', label: 'Blindness', module: blindnessPanel },
  ],
  aliasModes: {
    palette: { tab: 'palette' },
    contrast: { tab: 'contrast' },
    blindness: { tab: 'blindness' },
  },
  pickTab: (a) => (a?.kind === 'image' ? 'blindness' : null),
});
