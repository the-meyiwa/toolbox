import { actions } from './workspace.js';
import './files.js';
import './catalog.js';
import './image-context.js';
import { referenceSchema, readResource, previewResult } from './resources.js';
import { ActionError } from './runtime.js';
import { extractFileText } from '../file-text.js';
import { ASSISTANT_TOOL_DECLARATIONS, executeAssistantTool } from '../assistant-tools.js';
import { KNOWLEDGE_TOOL_DECLARATIONS, executeKnowledgeTool } from '../assistant/knowledge-tools.js';

export const INTEGRATED_TOOLS = { generate_document: 'documents.create', csv_analyze_and_chart: 'data.analyze', visualize_data: 'data.chart', chart_data: 'data.chart', generate_csv: 'data.create_csv' };
function normalize(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, key === 'type' ? String(value).toLowerCase() : key === 'properties' ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, normalize(child)])) : key === 'items' ? normalize(value) : value]));
}
for (const [legacy, name] of Object.entries(INTEGRATED_TOOLS)) {
  if (actions.has(name)) continue;
  const declaration = [...ASSISTANT_TOOL_DECLARATIONS, ...KNOWLEDGE_TOOL_DECLARATIONS].find(item => item.name === legacy);
  if (!declaration) continue;
  const inputSchema = normalize(declaration.parameters);
  inputSchema.properties = { ...inputSchema.properties, source: referenceSchema, sourceSheet: {type:'string',maxLength:255} };
  inputSchema.additionalProperties = false;
  actions.register({ name, domain: name.split('.')[0], description: name === 'documents.create' ? 'Create a document, spreadsheet or presentation preview using Toolbox document exporters. The person chooses whether to save it. Use a source reference to reuse generated text or an existing text file.' : `${declaration.description} Returns a preview with a reference for chaining; saving to Files is separate.`, inputSchema, effects: ['creates:preview'],
    execute: async (input, options) => {
      const { source, sourceSheet, ...args } = input;
      let currentFile;
      if (source) {
        const item = await readResource(source);
        const extracted=await extractFileText(item,{sheet:sourceSheet,limit:100000,rowCount:500,pageCount:10});
        if(extracted.unsupported||extracted.truncated||extracted.needsSelection) throw new ActionError('invalid_input', 'Read a specific section with files.read and pass its textRef, or select a sheet using sourceSheet. The whole source was not read.');
        currentFile = { name: item.name, text: extracted.text, type:'text/plain' };
        if (name === 'documents.create') args.content ??= currentFile.text;
        if (name === 'data.create_csv') args.csvText ??= currentFile.text;
      }
      const context = { currentFile, taskState: {}, actionContext: options, sharedAction: true };
      if (name === 'data.analyze' && !args.csvData && !currentFile?.text) throw new ActionError('invalid_input', 'Select a dataset or provide CSV text for analysis.');
      const result = legacy === 'generate_document' ? await executeKnowledgeTool(legacy, args, context) : await executeAssistantTool(legacy, args, context);
      if (result?.status !== 'success') throw new ActionError('tool_failed', result?.message || 'The tool could not complete this job.');
      return previewResult(result, 'assistant');
    },
    verify: async (_input, output) => {
      const item = output.artifactRef ? await readResource(output.artifactRef) : null;
      return { passed: !!item && (output.type !== 'chart' || (output.datasets?.length > 0 && output.datasets.every(dataset => Array.isArray(dataset.data) && dataset.data.every(Number.isFinite)))), method: 'output', resource: output.artifactRef || null };
    },
  });
}
