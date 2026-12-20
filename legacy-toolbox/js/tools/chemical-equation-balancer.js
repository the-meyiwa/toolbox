/* ============================================================
   Chemistry Reaction & Stoichiometry Workbench — Balance chemical
   equations and calculate limiting reactants & product yields.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import balancerPanel from '../lib/panels/chemistry/balancer-panel.js';
import stoichiometryPanel from '../lib/panels/chemistry/stoichiometry-panel.js';

export default makeTabShell({
  id: 'chemical-equation-balancer',
  label: 'Chemical Equations & Stoichiometry',
  tabs: [
    { id: 'balance', label: 'Balance Equation', module: balancerPanel },
    { id: 'stoichiometry', label: 'Stoichiometry', module: stoichiometryPanel },
  ],
  aliasModes: {
    stoichiometry: { tab: 'stoichiometry' },
  },
});
