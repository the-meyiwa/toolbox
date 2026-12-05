/* ============================================================
   Legal Workbench — Case Digest, Judgment Comparator, Contract &
   Tenancy Review, Research Planner, and Court Bundle & Stamping.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import caseDigestPanel from '../lib/legal/panels/case-digest-panel.js';
import caseComparatorPanel from '../lib/legal/panels/case-comparator-panel.js';
import contractAnalyzerPanel from '../lib/legal/panels/contract-analyzer-panel.js';
import legalResearchPanel from '../lib/legal/panels/legal-research-panel.js';
import legalPdfPanel from '../lib/legal/panels/legal-pdf-panel.js';

export default makeTabShell({
  id: 'legal-workbench',
  label: 'Legal Workbench',
  tabs: [
    { id: 'digest', label: 'Case Digest', module: caseDigestPanel },
    { id: 'compare', label: 'Compare Cases', module: caseComparatorPanel },
    { id: 'contract', label: 'Contract Review', module: contractAnalyzerPanel },
    { id: 'research', label: 'Research Plan', module: legalResearchPanel },
    { id: 'bundle', label: 'Court Bundle', module: legalPdfPanel },
  ],
  aliasModes: {
    digest: { tab: 'digest' },
    compare: { tab: 'compare' },
    contract: { tab: 'contract' },
    research: { tab: 'research' },
    bundle: { tab: 'bundle' },
  },
  pickTab: (a) => (a?.kind === 'pdf' || a?.kind === 'image' ? 'bundle' : 'digest'),
});
