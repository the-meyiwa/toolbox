/* Layout contracts live beside the tool registry, independently of viewport size. */
export const LONG_CONTENT_TOOL_IDS = new Set([
  'wiki', 'dictionary', 'bible', 'quran',
  'legal-workbench',
  'periodic-table', 'compound-database',
  'amortization-schedule', 'invoice-generator',
  'payroll-cost', 'runway-calculator',
  'concrete-estimator', 'chemical-equation-balancer',
  'math-utility', 'chess', 'tech-device-comparisons',
  'cosmetics-database', 'mind', 'sudoku',
]);

/* Tools that bring their own full-screen chrome: no panel around them. */
export const BARE_TOOL_IDS = new Set([
  'composition-studio',
  'video-editor', 'books-library', 'sudoku',
  'assistant', 'code-playground', 'container-planner', 'mail', 'messaging', 'calendar',
  'notes', 'browser', 'automobile-guide', 'anatomy-explorer', 'interactive-map', 'music', '3d-lab', 'mind', 'study', 'code-tutor',
]);
/* Tools that need the whole width of the window. */
export const WIDE_TOOL_IDS = new Set([
  ...BARE_TOOL_IDS,
  'flowchart', 'architecture-editor', 'uml-diagram', 'logic-lab', 'algorithm-lab', 'pdf-editor',
  'watermark-remover', 'math-utility', 'periodic-table', 'data-bot', 'wiki',
  'file-drop', 'compound-database', 'calculator', 'legal-workbench',
  'text-diff', 'tech-device-comparisons', 'chess',
  'scribe', 'ledger', 'podium', 'cosmetics-database', 'toolbox-admin', 'modules',
]);
/* Tools whose content should stretch to fill the panel's height. */
export const FILL_TOOL_IDS = new Set([
  'video-editor',
  'flowchart', 'architecture-editor', 'uml-diagram', 'logic-lab', 'algorithm-lab', 'pdf-editor',
  'watermark-remover', 'data-bot', 'calculator', 'timer',
  'assistant', 'container-planner', 'scribe', 'ledger', 'podium', '3d-lab', 'study', 'code-tutor',
]);


const INTERNAL_SCROLL_TOOLS = new Set(['assistant', 'notes', 'code-playground', 'video-editor', 'books-library', 'sudoku']);
export function toolScrollOwner(id) { return INTERNAL_SCROLL_TOOLS.has(id) ? 'tool' : 'shell'; }
