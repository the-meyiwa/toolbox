/* ============================================================
   Electrical Workbench — Ohm's Law & Power, Resistor Colour
   Code Decoder, and Voltage Drop Calculator.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import ohmsPanel from '../lib/panels/electronics/ohms-law-panel.js';
import resistorPanel from '../lib/panels/electronics/resistor-panel.js';
import voltageDropPanel from '../lib/panels/electronics/voltage-drop-panel.js';

export default makeTabShell({
  id: 'ohms-law',
  label: "Ohm's Law & Electronics",
  tabs: [
    { id: 'ohms', label: "Ohm's Law", module: ohmsPanel },
    { id: 'resistor', label: 'Resistor Code', module: resistorPanel },
    { id: 'voltage-drop', label: 'Voltage Drop', module: voltageDropPanel },
  ],
  aliasModes: {
    resistor: { tab: 'resistor' },
    'voltage-drop': { tab: 'voltage-drop' },
  },
});
