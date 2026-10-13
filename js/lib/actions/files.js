import { actions } from './workspace.js';
import { ActionError } from './runtime.js';
import { fs, normalizePath } from '../filesystem.js';
import { fileVersion } from '../file-identity.js';
import { fileReference, referenceSchema, readResource, previewReference } from './resources.js';
import { extractFileText } from '../file-text.js';

const pathSchema = { type: 'string', minLength: 2, maxLength: 1000 };
const storageSchema = { type: 'string', enum: ['offline', 'online'] };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const fail = (code, message) => { throw new ActionError(code, message); };
const pathOf = input => {
  if (!input.path?.startsWith('/') || /[\\\0]/.test(input.path) || input.path.split('/').some(part => part === '.' || part === '..')) fail('invalid_input', 'Choose an absolute Files path without parent traversal.');
  return normalizePath(input.path);
};
const location = input => {
  const online = input.path === '/Online' || input.path?.startsWith('/Online/');
  const storage = input.storage || (online ? 'online' : 'offline');
  if ((storage === 'online') !== !!online) fail('invalid_input', 'Online files use the Online folder. Choose a matching location.');
  return { storage };
};
const output = record => ({ type: 'file-saved', renderer: 'file-saved', id: record.id, name: record.name, path: record.path, size: record.size, mimeType: record.mimeType, artifactRef: fileReference(record), message: `Saved “${record.name}” to Files.` });
const verify = async (_input, result) => {
  const item = await fs.statById(result.id, { storage: result.artifactRef.storage });
  return { passed: !!item && fileVersion(item) === result.artifactRef.version && (item.storage !== 'online' || item.syncStatus === 'synced'), resource: { type: 'file', id: item?.id, version: item ? fileVersion(item) : null } };
};
const fields = { path: pathSchema, storage: storageSchema, content: { type: 'string', maxLength: 1000000 }, mimeType: { type: 'string', maxLength: 150 } };
actions.register({ name: 'files.list', domain: 'files', description: 'List existing files in a folder, including online files without uploading anything. Returns exact versioned references and available processing metadata.', inputSchema: schema({ path: pathSchema, storage: storageSchema }), effects: ['reads:files'], execute: async input => ({ files: (await fs.list(input.path || '/Home', location(input))).map(item => ({ name: item.name, path: item.path, directory: item.isDirectory, size: item.size, ...(item.processedMetadata?{processing:{status:item.processedMetadata.status,partial:item.processedMetadata.partial,tools:item.processedMetadata.tools,methods:item.processedMetadata.methods}}:{}), artifactRef: fileReference(item) })) }), verify: () => ({ passed: true }) });
const readingFields={offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100000},page:{type:'integer',minimum:1},pageCount:{type:'integer',minimum:1,maximum:10},sheet:{type:'string',maxLength:255},row:{type:'integer',minimum:1},rowCount:{type:'integer',minimum:1,maximum:500}};
actions.register({ name: 'files.read', domain: 'files', description: 'Read text, Word, PDF or spreadsheet content by stable file reference. Returns page/sheet/line locations, explicit partial-reading notices and continuation fields. Choose a sheet for multi-sheet workbooks. textRef chains the extracted portion to another action.', inputSchema: schema({ source: referenceSchema, ...readingFields }, ['source']), effects: ['reads:files'], execute: async ({ source, ...options }) => {
  const item=await readResource(source), extracted=await extractFileText(item,options);
  const textRef=extracted.text?await previewReference({name:`${item.name}.extracted.txt`,kind:'text',text:extracted.text,from:'files.read'}):undefined;
  return { name:item.name,kind:item.kind,size:item.blob.size,...extracted,artifactRef:item.record?fileReference(item.record):source,textRef };
}, verify: () => ({ passed: true }) });
actions.register({name:'files.sync',domain:'files',description:'Retry a pending or failed online save without changing the file content. Conflicts require review and are never overwritten automatically.',inputSchema:schema({source:referenceSchema},['source']),effects:['writes:files'],execute:async({source})=>{await readResource(source);const item=await fs.statById(source.id,{storage:'online'});if(!item) fail('not_found','That online file was not found.');return output(await fs.retryOnline(item.path));},verify});
actions.register({ name: 'files.create', domain: 'files', description: 'Save a new text file to Files when requested. Refuses to overwrite an existing file.', inputSchema: schema(fields, ['path', 'content']), effects: ['writes:files'], prepare: async input => { const item = await fs.stat(pathOf(input), location(input)); if (item) fail('conflict', 'A file already exists here. Read it before editing, or choose another name.'); }, execute: async input => output(await fs.writeFile(pathOf(input), input.content, { ...location(input), mimeType: input.mimeType })), verify });
actions.register({ name: 'files.update', domain: 'files', description: 'Update a text file by its stable source reference and previously read expectedVersion. Refuses stale edits.', inputSchema: schema({ ...fields, source: referenceSchema }, ['content']), effects: ['writes:files'], prepare: async (input, options) => {
  if (!options.expectedVersion) fail('invalid_input', 'Read the file first and supply expectedVersion.');
  const selected = input.source ? await readResource(input.source) : null;
  const item = selected ? selected.record : await fs.stat(pathOf(input), location(input));
  if (!item || item.isDirectory) fail('not_found', 'That file was not found.');
  return { version: fileVersion(item), id: item.id, path: item.path, storage: item.storage || 'offline' };
}, execute: async (input, { before }) => {
  const item = await fs.statById(before.id, { storage: before.storage });
  if (!item || fileVersion(item) !== before.version) fail('conflict', 'This file changed. Read it again before editing.');
  return output(await fs.writeFile(item.path, input.content, { storage: before.storage, mimeType: input.mimeType || item.mimeType }));
}, verify });
actions.register({ name: 'files.save_preview', domain: 'files', description: 'Save a generated preview to Files only when the person asks to save it or uses Save to Files. A preview is not saved automatically.', inputSchema: schema({ path: pathSchema, storage: storageSchema, source: referenceSchema }, ['path', 'source']), effects: ['writes:files'], prepare: async input => { if (await fs.stat(pathOf(input), location(input))) fail('conflict', 'A file already exists here. Choose another name.'); }, execute: async input => { const item = await readResource(input.source); return output(await fs.writeFile(pathOf(input), item.blob, { ...location(input), mimeType: item.blob.type, sourcePreviewId:input.source.id })); }, verify });
