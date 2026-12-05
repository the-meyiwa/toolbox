/* ============================================================
   Compensation & Payroll Hub — True Employer Payroll Cost,
   Salary/Hourly/Annual Converter, and PTO Accrual Planner.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import payrollPanel from '../lib/panels/business/payroll-panel.js';
import salaryPanel from '../lib/panels/business/salary-panel.js';
import ptoPanel from '../lib/panels/business/pto-panel.js';

export default makeTabShell({
  id: 'payroll-cost',
  label: 'Payroll & Salary',
  tabs: [
    { id: 'payroll', label: 'Employer Cost', module: payrollPanel },
    { id: 'salary', label: 'Salary Converter', module: salaryPanel },
    { id: 'pto', label: 'PTO Accrual', module: ptoPanel },
  ],
  aliasModes: {
    salary: { tab: 'salary' },
    pto: { tab: 'pto' },
  },
});
