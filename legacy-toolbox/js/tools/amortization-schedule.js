/* ============================================================
   Loans, Interest & Investment — Amortization Schedule, Compound
   Interest, NPV/IRR Capital Budgeting, and Asset Depreciation.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import loanPanel from '../lib/panels/business/loan-panel.js';
import compoundPanel from '../lib/panels/business/compound-panel.js';
import npvPanel from '../lib/panels/business/npv-panel.js';
import depreciationPanel from '../lib/panels/business/depreciation-panel.js';

export default makeTabShell({
  id: 'amortization-schedule',
  label: 'Loans & Interest',
  tabs: [
    { id: 'loan', label: 'Amortization', module: loanPanel },
    { id: 'compound', label: 'Compound Interest', module: compoundPanel },
    { id: 'npv', label: 'NPV / IRR', module: npvPanel },
    { id: 'depreciation', label: 'Depreciation', module: depreciationPanel },
  ],
  aliasModes: {
    compound: { tab: 'compound' },
    npv: { tab: 'npv' },
    depreciation: { tab: 'depreciation' },
  },
});
