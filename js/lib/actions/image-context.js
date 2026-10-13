import { actions } from './workspace.js';
import { referenceSchema, readResource, previewReference } from './resources.js';
import { processFile } from '../file-processing.js';
import { generateCode, LANGUAGES } from '../flowchart.js';
import { ActionError } from './runtime.js';

actions.register({name:'files.process',domain:'files',concurrent:true,description:'Process an explicitly selected file on this device for metadata, searchable text/OCR and associated tools. Reports partial or unsupported extraction honestly. AI image structure recognition uses only the free route.',effects:['reads:source','writes:metadata'],inputSchema:{type:'object',properties:{source:referenceSchema},required:['source'],additionalProperties:false},execute:async({source})=>{
  const item=await readResource(source),record=item.record;
  const metadata=await processFile({...item,...(record?{path:record.path,storage:record.storage,version:source.version}:{}),key:source.id||source.path,from:'file-processing'});
  return {source,metadata,message:metadata.partial?'Partial text indexed; more content remains.':'File processing completed.'};
},verify:(_input,result)=>({passed:!!result.metadata?.schemaVersion,method:'metadata',resource:result.source})});

actions.register({name:'images.flowchart_to_code',domain:'images',description:'Recognize a flowchart image or structured flowchart JSON and convert its logic to a code preview. Does not execute or save code.',effects:['reads:source','creates:preview'],inputSchema:{type:'object',properties:{source:referenceSchema,language:{type:'string',enum:Object.keys(LANGUAGES)}},required:['source'],additionalProperties:false},execute:async({source,language='python'})=>{
  const item=await readResource(source);const metadata=await processFile({...item,key:source.id||source.path,from:'file-processing'},{forceVision:true});
  if(metadata.imageContext?.kind!=='flowchart')throw new ActionError('unrecognized',metadata.visionError||'No reliable program flowchart was recognized. Use a clearer diagram with readable labels.');
  const text=generateCode(metadata.imageContext.nodes,language),ext=({python:'py',javascript:'js',java:'java',c:'c',csharp:'cs',vb:'vb',pseudocode:'txt'})[language];
  const artifactRef=await previewReference({name:`${item.name.replace(/\.[^.]+$/,'')}.${ext}`,kind:'code',text,from:'flowchart'});
  return{artifactRef,language,confidence:metadata.imageContext.confidence,message:'Code preview created. Review image transcription before running it.'};
},verify:async(_input,result)=>({passed:!!(await readResource(result.artifactRef)).blob.size,method:'output',resource:result.artifactRef})});
