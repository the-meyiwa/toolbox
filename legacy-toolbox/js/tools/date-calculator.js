/* ============================================================
   Date & Time Workbench — date math, durations & Discord timestamps,
   business day calculator, and Unix epoch / timezone converter.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import dateOpsPanel from '../lib/panels/numbers/date-ops-panel.js';
import businessDaysPanel from '../lib/panels/numbers/business-days-panel.js';
import timestampPanel from '../lib/panels/numbers/timestamp-panel.js';

export default makeTabShell({
  id: 'date-calculator',
  label: 'Dates & Timestamps',
  tabs: [
    { id: 'dates', label: 'Dates & Durations', module: dateOpsPanel },
    { id: 'workdays', label: 'Business Days', module: businessDaysPanel },
    { id: 'timestamp', label: 'Unix Timestamps', module: timestampPanel },
  ],
  aliasModes: {
    workdays: { tab: 'workdays' },
    'business-days': { tab: 'workdays' },
    timestamp: { tab: 'timestamp' },
  },
  pickTab(a) {
    const t = a?.text?.trim();
    if (t && /^-?\d{10,13}$/.test(t)) return 'timestamp';
    return null;
  },
});
