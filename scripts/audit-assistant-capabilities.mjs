// Read-only inventory: import every registered module, never render a UI or
// call UI describe() methods that may read a user's workspace.
import fs from 'node:fs/promises';
import { setupDOMEnvironment } from '../tests/helpers/dom-env.js';
import { SPECIALIST_ROUTES } from '../js/lib/assistant/capability-routes.js';
setupDOMEnvironment();
const { TOOLS } = await import('../js/registry/index.js');
const rows=[];
for (const tool of TOOLS) {
  const instance=(await import(`../js/tools/${tool.id}.js`)).default;
  const description=instance.runHeadless ? await instance.describe?.() : null;
  rows.push({id:tool.id,category:tool.category,execution:instance.runHeadless?'headless':'interface',
    kind:description?.kind,modes:description?.modes?.map(m=>m.id),specialistTools:SPECIALIST_ROUTES[tool.id]||[]});
}
const headless=rows.filter(r=>r.execution==='headless').length;
const specialist=rows.filter(r=>r.execution!=='headless'&&r.specialistTools.length).length;
const header=`# Assistant execution audit — 2026-10-15

All ${rows.length} registered tools were imported and their explicit execution contracts inspected. ${headless} support headless execution; ${specialist} additional interfaces have existing specialist/action routes. Remaining interfaces must be opened for interactive work; they are not falsely reported as executed.

## Implemented improvements

- Added DOM-free execution to case conversion, literal replacement, slug generation, line comparison, Base64, URL encoding, hashing and UUID generation. Reuses existing transformation functions; Unicode Base64 no longer overflows the argument stack on large input.
- Explicit single-operation prompts such as “base64 encode: …”, “format json: …” and “count words: …” run locally with zero provider calls. Existing arithmetic, units, percentages, VAT and clock answers remain local. Ambiguous prompts, files and multi-step requests retain normal planning.
- Discovery returns real executable modes/options and existing specialist routes in one call. Only requested matches are lazily imported, two at a time. It does not read UI workspaces.
- Removed hidden singleton rendering as an execution fallback: reading an unchanged artifact is not proof of conversion and could destroy an open tool's state.
- Local-first guidance covers calculators, structured extraction before OCR, metadata search before body reads, exact references, action batches, and public retrieval before Chromium (except explicit Use Browser).
- Known independent calculations may run concurrently; unknown tools and mutations remain ordering barriers.
- Ordinary image OCR prose does not trigger vision merely because it contains “then”. Explicit recognition and stronger flowchart node/arrow evidence retain vision routing.

## Route selection and limits

Text/developer work uses the shared local engines below. Business, maths, chemistry, music theory, reference databases and engineering have specialist tools; use their exact schemas rather than asking a model to approximate their output. Documents, CSV analysis, charts and Files use verified resource actions, selected sections and structured parsers. Image/PDF/archive/audio/video tools use their existing local processors where supported; embedded text precedes OCR. Browser, mail and Messages require network/service access; explicit browser selection still uses Chromium. Playground, Study, legal analysis and novel writing/reasoning may need a model. Timeline/3D/music editors, instruments, games, admin and publication interfaces retain interactive controls; only declared specialist operations are automated.

Headless describes an execution interface, not a promise of zero network access: some format engines load vendor modules or fonts, and OCR can download language packs. Specialist calls may fetch current data or invoke a model where their own contract requires it. These hints never bypass permissions, approvals, source-version checks, budget guards or verified saving. Local output generation itself uses no model credits; planning around it can still consume credits. No assumed percentage cost saving is claimed without production usage measurements.

## Complete inventory

| Tool | Category | Direct execution | Other existing Assistant route |
| --- | --- | --- | --- |
`;
const table=rows.map(r=>`| ${r.id} | ${r.category} | ${r.execution}${r.modes?.length?' ('+r.modes.join(', ')+')':''} | ${r.specialistTools.join(', ')||'—'} |`).join('\n');
await fs.writeFile('docs/assistant-capabilities-2026-10-15.json',JSON.stringify(rows,null,2)+'\n');
await fs.writeFile('docs/assistant-cost-audit-2026-10-15.md',header+table+'\n');
console.log(JSON.stringify({total:rows.length,headless,specialist,interactive:rows.length-headless-specialist}));
process.exit(0);
