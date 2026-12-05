/* ============================================================
   Pricing, VAT & Break-Even — Gross Margin & Markup, VAT / Sales
   Tax Calculator, and Break-Even Analysis.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import marginPanel from '../lib/panels/business/margin-panel.js';
import vatPanel from '../lib/panels/business/vat-panel.js';
import breakEvenPanel from '../lib/panels/business/break-even-panel.js';

export default makeTabShell({
  id: 'margin-markup',
  label: 'Margin, VAT & Break-Even',
  tabs: [
    { id: 'margin', label: 'Margin & Markup', module: marginPanel },
    { id: 'vat', label: 'VAT / Tax', module: vatPanel },
    { id: 'break-even', label: 'Break-Even', module: breakEvenPanel },
  ],
  aliasModes: {
    vat: { tab: 'vat' },
    'break-even': { tab: 'break-even' },
  },
});
