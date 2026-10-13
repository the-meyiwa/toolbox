import { actions } from './workspace.js';
import { ActionError } from './runtime.js';
import { fs, normalizePath } from '../filesystem.js';
import { fileVersion, canReadFile } from '../file-identity.js';
import { fileReference, referenceSchema, readResource, previewReference, resourceOwner } from './resources.js';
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
  const item = result.id ? await fs.statById(result.id, { storage: result.artifactRef.storage }) : await fs.stat(result.path, {storage:result.artifactRef.storage});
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
  return output(await fs.writeFile(item.path, input.content, { storage: before.storage, mimeType: input.mimeType || item.mimeType, expectedVersion:before.version }));
}, verify });
actions.register({ name: 'files.save_preview', domain: 'files', description: 'Save a generated preview to Files only when the person asks to save it or uses Save to Files. A preview is not saved automatically.', inputSchema: schema({ path: pathSchema, storage: storageSchema, source: referenceSchema }, ['path', 'source']), effects: ['writes:files'], prepare: async input => { if (await fs.stat(pathOf(input), location(input))) fail('conflict', 'A file already exists here. Choose another name.'); }, execute: async input => { const item = await readResource(input.source); return output(await fs.writeFile(pathOf(input), item.blob, { ...location(input), mimeType: item.blob.type, sourcePreviewId:input.source.id })); }, verify });

async function selectedRecord(source) {
  const owner = resourceOwner();
  if (source.kind !== 'file' || source.owner !== owner) fail('forbidden', 'Select a file from your account.');
  const item = source.id ? await fs.statById(source.id, {storage:source.storage || 'offline'}) : await fs.stat(source.path, {storage:source.storage || 'offline'});
  if (!item) fail('not_found', 'That item was not found.');
  if (resourceOwner() !== owner || !canReadFile(item, owner)) fail('forbidden', 'This work belongs to another account.');
  if (!source.version || fileVersion(item) !== source.version) fail('conflict', 'This item changed. Select its current version first.');
  return item;
}
async function prepareChange(input, options) {
  if (!options.expectedVersion) fail('invalid_input', 'Read the item first and supply expectedVersion.');
  const item = await selectedRecord(input.source);
  return {version:fileVersion(item), path:item.path, storage:item.storage || 'offline', owner:resourceOwner()};
}
async function currentRecord(input, before) {
  const item = await selectedRecord(input.source);
  if (item.path !== before.path || resourceOwner() !== before.owner) fail('conflict', 'This item moved. Select it again.');
  return item;
}
const summary = item => ({name:item.name,path:item.path,directory:!!item.isDirectory,size:item.size,matchedContent:!!item.matchedContent,artifactRef:fileReference(item)});
actions.register({name:'files.search',domain:'files',description:'Search file names, paths and available extracted text, OCR and content indexes. Returns exact source references for reading or organizing work.',inputSchema:schema({query:{type:'string',minLength:1,maxLength:200},path:pathSchema},['query']),effects:['reads:files'],execute:async input=>{
  let onlineError=null;try{await fs.list('/Online',{storage:'online'});}catch{onlineError='Online files could not be checked.';}
  return {files:(await fs.search(input.query,input.path || '/')).slice(0,50).map(summary),onlineError};
},verify:()=>({passed:true})});
actions.register({name:'files.create_folder',domain:'files',description:'Create a folder in Files.',inputSchema:schema({path:pathSchema,storage:storageSchema},['path']),effects:['writes:files'],execute:async input=>{const item=await fs.mkdir(pathOf(input),location(input));return {path:item.path,artifactRef:fileReference(item),message:`Created “${item.name}”.`};},verify:async(_input,result)=>({passed:!!(await fs.stat(result.path,{storage:result.artifactRef.storage}))?.isDirectory})});
for (const name of ['rename','move','copy']) actions.register({name:`files.${name}`,domain:'files',description:`${name==='copy'?'Copy':name==='move'?'Move':'Rename'} a selected file or folder to an exact destination path. Refuses overwrites and stale sources. Moving between Online and Offline verifies the saved copy before removing the source.`,inputSchema:schema({source:referenceSchema,path:pathSchema,storage:storageSchema},['source','path']),effects:['writes:files'],prepare:prepareChange,execute:async(input,{before})=>{
  const item=await currentRecord(input,before), destination=pathOf(input), target=location(input);
  if(await fs.stat(destination,target))fail('conflict','An item already exists at this destination.');
  if(item.isDirectory && target.storage!==before.storage)fail('invalid_input','Transfer the files inside this folder individually, then organize them in the destination.');
  if(name==='copy' || target.storage!==before.storage){
    if(item.isDirectory)return output(await fs.copy(item.path,destination,{expectedVersion:before.version}));
    const source=await readResource(input.source);
    await currentRecord(input,before);
    const saved=await fs.writeFile(destination,source.blob,{...target,mimeType:item.mimeType,...(name!=='copy'?{identity:item.id,contentVersion:before.version}:{})});
    const checked=await verify({},output(saved));
    if(!checked.passed)fail('verification_failed','The destination save could not be verified. The source was kept.');
    if(name!=='copy')await fs.delete(item.path,{expectedVersion:before.version,owner:before.owner});
    return {...output(saved),message:`${name==='copy'?'Copied':'Moved'} “${saved.name}”.`};
  }
  const saved=await fs.rename(item.path,destination,{expectedVersion:before.version,owner:before.owner});
  return {...output(saved),message:`${name==='rename'?'Renamed':'Moved'} “${saved.name}”.`};
},verify:async(input,result)=>result.artifactRef && result.id?verify(input,result):{passed:!!(await fs.stat(result.path))}});
actions.register({name:'files.delete',domain:'files',description:'Permanently delete the selected file or folder and its contents after confirmation.',inputSchema:schema({source:referenceSchema},['source']),effects:['writes:files'],review:true,prepare:prepareChange,execute:async(input,{before})=>{const item=await currentRecord(input,before);if(!await fs.delete(item.path,{expectedVersion:before.version,owner:before.owner}))fail('not_found','That item was not found.');return {path:item.path,message:`Deleted “${item.name}”.`};},verify:async(_input,result)=>({passed:!(await fs.stat(result.path))})});
