/* Layout contracts live beside the tool registry, independently of viewport size. */
export const LONG_CONTENT_TOOL_IDS = new Set([
  'wiki', 'dictionary', 'bible', 'quran',
  'case-digest', 'case-comparator', 'legal-document-analyzer', 'legal-research', 'legal-pdf',
  'document-analyzer', 'periodic-table', 'compound-database', 'diseases-database',
  'cap-table', 'amortization-schedule', 'depreciation-calculator', 'invoice-generator',
  'payroll-cost', 'timesheet', 'pto-accrual', 'unit-economics', 'runway-calculator',
  'subscription-analyzer', 'financial-analyzer', 'concrete-estimator', 'beam-calculator',
  'stoichiometry-calculator', 'chemical-equation-balancer', 'math-utility', 'chess', 'tech-device-comparisons',
  'cosmetics-database', 'mind', 'sudoku',
]);

/* Tools that bring their own full-screen chrome: no panel around them. */
export const BARE_TOOL_IDS = new Set([
  'beat-maker','composition-studio','instruments','audio-analysis','ear-training',
  'video-editor', 'books-library', 'sudoku',
  'assistant', 'code-playground', 'container-planner', 'mail', 'messaging', 'calendar',
  'notes', 'browser', 'automobile-guide', 'anatomy-explorer', 'interactive-map', 'music', '3d-lab', 'mind', 'study', 'code-tutor',
]);
/* Tools that need the whole width of the window. */
export const WIDE_TOOL_IDS = new Set([
  ...BARE_TOOL_IDS,
  'flowchart', 'architecture-editor', 'uml-diagram', 'logic-lab', 'algorithm-lab', 'pdf-editor',
  'watermark-remover', 'math-utility', 'periodic-table', 'data-bot', 'financial-analyzer', 'wiki',
  'video-player', 'file-drop', 'compound-database', 'diseases-database', 'calculator', 'case-digest',
  'case-comparator', 'legal-research', 'text-diff', 'tech-device-comparisons', 'sound-effects', 'chess',
  'scribe', 'ledger', 'podium', 'cosmetics-database', 'toolbox-admin',
]);
/* Tools whose content should stretch to fill the panel's height. */
export const FILL_TOOL_IDS = new Set([
  'video-editor',
  'flowchart', 'architecture-editor', 'uml-diagram', 'logic-lab', 'algorithm-lab', 'pdf-editor',
  'watermark-remover', 'data-bot', 'video-player', 'calculator', 'timer',
  'assistant', 'container-planner', 'scribe', 'ledger', 'podium', '3d-lab', 'study', 'code-tutor',
]);


const INTERNAL_SCROLL_TOOLS = new Set(['assistant', 'notes', 'code-playground', 'video-editor', 'books-library', 'sudoku']);
export function toolScrollOwner(id) { return INTERNAL_SCROLL_TOOLS.has(id) ? 'tool' : 'shell'; }
