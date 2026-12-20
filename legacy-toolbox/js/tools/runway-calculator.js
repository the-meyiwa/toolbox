/* ============================================================
   Startup Modeling Hub — Runway & Burn, Cap Table & Dilution,
   and SaaS Unit Economics (CAC/LTV/Payback).
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import runwayPanel from '../lib/panels/business/runway-panel.js';
import capTablePanel from '../lib/panels/business/cap-table-panel.js';
import unitEconomicsPanel from '../lib/panels/business/unit-economics-panel.js';

export default makeTabShell({
  id: 'runway-calculator',
  label: 'Startup & Runway',
  tabs: [
    { id: 'runway', label: 'Runway', module: runwayPanel },
    { id: 'cap-table', label: 'Cap Table', module: capTablePanel },
    { id: 'unit-economics', label: 'Unit Economics', module: unitEconomicsPanel },
  ],
  aliasModes: {
    'cap-table': { tab: 'cap-table' },
    'unit-economics': { tab: 'unit-economics' },
  },
});
