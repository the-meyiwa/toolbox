import { TOOLS, BY_ID, canUseTool, CATEGORY_LABELS } from '../../registry/index.js';
import { search } from '../search.js';
import { actions } from './workspace.js';
import { ActionError } from './runtime.js';
import { referenceSchema, readResource, previewResult } from './resources.js';
import { SPECIALIST_ROUTES } from '../assistant/capability-routes.js';

export function capabilityCatalog({ query = '', scope, limit = 8 } = {}) {
  const visible = TOOLS.filter(tool => !tool.hidden && canUseTool(tool));
  const matched = query ? search(query, visible, { labels: CATEGORY_LABELS }).results.map(result => result.tool).slice(0, limit) : [];
  const available = actions.discover({ scope });
  const registered = query ? search(query, available.map(action => ({ id:action.name, name:action.name.replace(/\./g,' '), description:action.description, keywords:action.name.split('.'), category:action.domain, action })), {labels:CATEGORY_LABELS}).results.slice(0,limit).map(result=>result.tool.action) : available;
  return { actions: query && !registered.length ? actions.discover({ scope }).filter(action => action.domain === 'toolbox') : registered,
    tools: matched.map(tool => ({ id: tool.id, name: tool.name, description: tool.description, accepts: tool.accepts || [], produces: tool.produces || [], inspectWith: 'toolbox.describe' })),
    categories: !query && !scope ? Object.entries(CATEGORY_LABELS).map(([id, label]) => ({ id, label, count: visible.filter(tool => tool.category === id).length })) : undefined,
    message: 'Inspect a tool to learn its actual executable capabilities. Opening a tool does not mean its work is completed.' };
}
export async function inspectTool(id) {
  const tool = BY_ID.get(id);
  if (!tool || tool.hidden || !canUseTool(tool)) throw new ActionError('forbidden', 'This tool is not available.');
  const modules = typeof import.meta.glob === 'function' ? import.meta.glob('../../tools/*.js') : {};
  const loader = modules[`../../tools/${id}.js`];
  const instance = (loader ? await loader() : await import(`../../tools/${id}.js`)).default;
  return { tool, instance, description: instance?.describe?.() || null };
}
// Enrich only explicit headless contracts. UI describe() methods can read a live
// workspace; discovery must not open it or execute a stateful inspection.
export async function discoverCapabilities(input = {}) {
  const catalog = capabilityCatalog(input);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(2, catalog.tools.length) }, async () => {
    while (cursor < catalog.tools.length) {
      const result = catalog.tools[cursor++];
      try {
        const tool = BY_ID.get(result.id);
        if (!canUseTool(tool)) continue;
        const modules = typeof import.meta.glob === 'function' ? import.meta.glob('../../tools/*.js') : {};
        const loader = modules[`../../tools/${tool.id}.js`];
        const instance = (loader ? await loader() : await import(`../../tools/${tool.id}.js`)).default;
        if (!canUseTool(tool)) { result.execution = 'unavailable'; continue; }
        result.execution = instance?.runHeadless ? 'headless' : 'interface';
        if (SPECIALIST_ROUTES[tool.id]) result.specialistTools = SPECIALIST_ROUTES[tool.id];
        if (instance?.runHeadless) result.capabilities = await instance.describe?.();
      } catch { result.execution = 'inspect-required'; }
    }
  }));
  catalog.message = 'Prefer existing local tools and structured actions to model-generated calculations or transformations. Headless capabilities include the modes/options needed to run immediately. Interface tools only open; they do not execute here.';
  return catalog;
}
const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const toolId = { type: 'string', minLength: 1, maxLength: 100 };
actions.register({ name: 'toolbox.receive', domain: 'toolbox', concurrent: true, description: 'Open a compatible tool with the exact selected resource and wait until it accepts the input. This does not claim a conversion or save completed.', inputSchema: schema({ tool_id: toolId, source: referenceSchema }, ['tool_id','source']), effects: ['opens:interface'], execute: async ({tool_id,source}) => {
  await inspectTool(tool_id);
  const item=await readResource(source);
  const {transferIntoTool}=await import('../interop.js');
  const receipt=await transferIntoTool(tool_id,item);
  return {...receipt,source};
}, verify: (_input,output)=>({passed:output.accepted===true,method:'destination-acceptance',resource:output.source}) });
actions.register({ name: 'toolbox.describe', domain: 'toolbox', description: 'Inspect any Toolbox tool before running it. Returns its actual modes, options, file requirements, and whether it supports execution inside Assistant or only opening its interface.', inputSchema: schema({ tool_id: toolId }, ['tool_id']), effects: ['reads:catalog'], execute: async ({ tool_id }) => { const { tool, instance, description } = await inspectTool(tool_id); return { toolId: tool.id, title: tool.name, description, execution: instance?.runHeadless ? 'headless' : 'interface', actions: instance?.runHeadless ? ['toolbox.run', 'toolbox.open'] : ['toolbox.open'] }; }, verify: () => ({ passed: true }) });
actions.register({ name: 'toolbox.open', domain: 'toolbox', description: 'Open a Toolbox tool when the person wants its interface. This does not execute a job or claim it completed.', inputSchema: schema({ tool_id: toolId }, ['tool_id']), effects: ['opens:interface'], execute: async ({ tool_id }) => { const { tool } = await inspectTool(tool_id); window.location.hash = `#${tool.id}`; return { openedToolId: tool.id, message: `Opened ${tool.name}.` }; }, verify: (_input, result) => ({ passed: window.location.hash === `#${result.openedToolId}`, method: 'navigation' }) });
actions.register({ name: 'toolbox.run', domain: 'toolbox', description: 'Run a Toolbox tool using its inspected modes/options and explicitly selected sources. Creates a preview; saving is a separate action. Refuses to substitute another recent file or silently open the interface.', inputSchema: schema({ tool_id: toolId, input: { type: 'string', maxLength: 1000000 }, options: { type: 'object' }, sources: { type: 'array', maxItems: 20, items: referenceSchema } }, ['tool_id']), effects: ['creates:preview'], execute: async (input, options) => {
  const { instance, description } = await inspectTool(input.tool_id);
  if (!instance?.runHeadless) throw new ActionError('interface_required', 'This tool needs its interface. Use the open action.');
  const supplied = input.options || {};
  const mode = description?.modes?.find(mode => mode.id === (supplied.mode || description.modes[0]?.id));
  if (description?.kind === 'text' && !mode) throw new ActionError('invalid_input', 'Choose a mode returned by tool inspection.');
  const fields = description?.options || mode?.options || [];
  for (const [key, value] of Object.entries(supplied)) {
    if (key === 'mode') continue;
    const field = fields.find(field => field.key === key);
    if (!field || (field.options && !field.options.includes(value)) || (['number','range'].includes(field.type) && (typeof value !== 'number' || !Number.isFinite(value) || value < (field.min ?? -Infinity) || value > (field.max ?? Infinity))) || (field.type === 'checkbox' && typeof value !== 'boolean')) throw new ActionError('invalid_input', `Unsupported option: ${key}. Inspect the tool first.`);
  }
  const items = await Promise.all((input.sources || []).map(readResource));
  if (description?.kind === 'files' && (items.length < (description.minFiles || 1) || items.length > (description.maxFiles || 1))) throw new ActionError('invalid_input', 'Select the required files explicitly; inspect this tool for its file limits.');
  const text = input.input ?? (description?.kind === 'text' && items.length === 1 ? await items[0].blob.text() : '');
  const { runTool } = await import('../assistant/extra-tools.js');
  const result = await runTool({ tool_id: input.tool_id, input: text, options: supplied }, { headlessOnly: true, workItems: items, actionContext: options });
  if (result.status !== 'success') throw new ActionError('tool_failed', result.message || 'The tool could not complete this job.');
  return previewResult(result, input.tool_id);
}, verify: async (_input, output) => ({ passed: !output.openedToolId && !!(output.artifactRef || output.resultText != null), method: 'output', resource: output.artifactRef || null }) });
