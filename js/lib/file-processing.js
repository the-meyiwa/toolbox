import { hasFlowchartSignals } from './flowchart-signals.js';
import { getCurrentUser } from './supabase.js';
import { toolsAccepting } from '../registry/index.js';
import { kindOf } from './interop.js';
import { imageContextResult, flowchartNodes } from './image-context-schema.js';

const owner = () => getCurrentUser()?.id || 'anonymous';
const sourceKey = ref => `${owner()}:${ref.sourceId || ref.key || ref.path || ref.id || ref.name}:${ref.version || ref.contentVersion || ref._processingRevision || ref.date || ''}:${ref.size || ref.blob?.size || 0}`;
const cache = new Map(), queued = new Map();
const sourceIndexes = new Map();
const tails={light:Promise.resolve(),heavy:Promise.resolve()};
let database;
function db() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return database ||= new Promise(resolve => {
    const request = indexedDB.open('toolbox_file_processing_v1',2);
    request.onupgradeneeded=()=>{
      const store=request.result.objectStoreNames.contains('results')?request.transaction.objectStore('results'):request.result.createObjectStore('results');
      if(!store.indexNames.contains('ownerType'))store.createIndex('ownerType',['owner','recordType']);
    };
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null);
  });
}
async function stored(key, value) {
  const database = await db(); if (!database) return null;
  return new Promise(resolve => {
    const tx=database.transaction('results',value?'readwrite':'readonly'), store=tx.objectStore('results');
    const request=value?store.put(value,key):store.get(key);
    let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>resolve(null);tx.onabort=()=>resolve(null);
  });
}
export const isImageFile = ref => /^image\//.test(ref.type || ref.mimeType || ref.blob?.type || '') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(ref.name || '');
const yieldTask = () => new Promise(resolve => setTimeout(resolve,16));
export function cachedFileMetadata(ref) { return cache.get(sourceKey(ref)); }
export function queueFileProcessing(ref) {
  if (typeof window === 'undefined' || typeof document === 'undefined' || document.defaultView !== window || !ref || ref.isDirectory || ref.from === 'file-processing') return;
  const key=sourceKey(ref);if(queued.has(key)||cache.has(key))return;
  const account=owner();
  const lane=isImageFile(ref)||/\.pdf$/i.test(ref.name||'')?'heavy':'light';
  const work=tails[lane].then(async()=>{await yieldTask();if(owner()!==account)return;return processFile(ref);}).catch(()=>{}).finally(()=>queued.delete(key));
  queued.set(key,work);tails[lane]=work;
}
export async function imageCanvas(blob) {
  if (blob.size>20*1024*1024) throw new Error('This image exceeds the 20 MB processing limit.');
  const bitmap=await createImageBitmap(blob);
  try {
    if(bitmap.width*bitmap.height>80_000_000)throw new Error('This image is too large to decode safely.');
    const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    return {canvas,width:bitmap.width,height:bitmap.height};
  }finally{bitmap.close();}
}
async function ocr(canvas) {
  const {createWorker}=await import('tesseract.js');let worker;
  let timedOut=false, rejectTimeout;
  const timeout=new Promise((_resolve,reject)=>{rejectTimeout=reject;});
  const timer=setTimeout(()=>{timedOut=true;worker?.terminate().catch(()=>{});rejectTimeout(new Error('Local OCR timed out.'));},45000);
  const work=(async()=>{worker=await createWorker('eng',1);if(timedOut){await worker.terminate();throw new Error('Local OCR timed out.');}const {data}=await worker.recognize(canvas);return{text:data.text.slice(0,50000),confidence:data.confidence};})();
  try {return await Promise.race([work,timeout]);}
  finally{clearTimeout(timer);await worker?.terminate().catch(()=>{});}
}
async function recognize(canvas, account) {
  let image=canvas.toDataURL('image/png');if(image.length>3_000_000)image=canvas.toDataURL('image/jpeg',.85);
  const {authHeader}=await import('./model-gateway.js');
  const headers=await authHeader();if(owner()!==account)throw new Error('Your account changed during file processing.');
  const response=await fetch('/api/assistant/v2/image-context',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({image}),signal:AbortSignal.timeout(45000)});
  const data=await response.json();if(!response.ok)throw new Error(data.error || 'Image recognition is unavailable.');
  return imageContextResult(data);
}
async function extract(blob, ref) {
  const {extractFileText}=await import('./file-text.js');
  return extractFileText({name:ref.name,kind:kindOf(ref.name,ref.type || blob.type),blob},{limit:50000,pageCount:8,rowCount:250,allSheets:true});
}
async function mediaMetadata(blob, kind) {
  return new Promise(resolve=>{
    const media=document.createElement(kind==='video'?'video':'audio'),url=URL.createObjectURL(blob);
    let timer;const finish=value=>{clearTimeout(timer);media.removeAttribute('src');media.load();URL.revokeObjectURL(url);resolve(value);};
    media.preload='metadata';media.onloadedmetadata=()=>finish({duration:Number.isFinite(media.duration)?media.duration:null,...(kind==='video'?{width:media.videoWidth,height:media.videoHeight}:{})});
    media.onerror=()=>finish({warning:'This media format needs a specialist decoder.'});timer=setTimeout(()=>finish({warning:'Media metadata timed out.'}),8000);media.src=url;
  });
}
export async function processFile(ref, {forceVision=false}={}) {
  const key=sourceKey(ref), account=owner(), prior=cachedFileMetadata(ref);
  if ((ref.fileOwner || ref.onlineOwner) && (ref.fileOwner || ref.onlineOwner) !== account) throw new Error('This file belongs to another account.');
  if(prior&&(!forceVision||prior.imageContext?.kind==='flowchart'))return prior;
  const metadata={schemaVersion:1,status:'processing',name:ref.name||'File',mimeType:ref.type||ref.mimeType||ref.blob?.type||'',size:ref.size||ref.blob?.size||0,kind:kindOf(ref.name,ref.type||ref.mimeType||''),tools:[],text:'',methods:[],processedAt:Date.now()};
  metadata.tools=toolsAccepting(metadata.kind).map(tool=>tool.id);
  const {blobOf}=await import('./file-surface.js');
  const loadBody=async()=>{
    if(ref.path && (ref.version||ref.contentVersion)){const {fs}=await import('./filesystem.js');return fs.readFile(ref.path,{encoding:'blob',storage:ref.storage||'offline',expectedVersion:ref.version||ref.contentVersion});}
    return blobOf(ref);
  };
  const streamingMedia = ref.storage === 'online' && ref.storageUrl && !ref.packed && ['audio','video'].includes(metadata.kind);
  const blob=ref.size>20*1024*1024 || streamingMedia ? null : await loadBody();
  if(owner()!==account)throw new Error('Your account changed during file processing.');
  metadata.size=blob?.size ?? ref.size;metadata.mimeType ||= blob?.type || '';
  const hash=blob&&blob.size<=20*1024*1024?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join(''):null;
  const contentKey=hash?`${account}:content:${metadata.kind}:${hash}`:null;
  const saved=contentKey?await stored(contentKey):null;
  if(saved?.schemaVersion===1&&(!forceVision||saved.imageContext?.kind==='flowchart'))Object.assign(metadata,saved,{name:metadata.name,tools:metadata.tools});
  else {
    metadata.hash=hash;metadata.methods.push('file-metadata');
    if(hash)metadata.methods.push('sha256');
    try {
      if(!blob||blob.size>20*1024*1024){metadata.status='deferred';metadata.warning=streamingMedia ? 'Media content is streamed on demand. Metadata and tool associations are available.' : 'Content processing is limited to 20 MB. Metadata and tool associations are available.';}
      else if(isImageFile(ref)) {
        const {canvas,width,height}=await imageCanvas(blob);metadata.width=width;metadata.height=height;
        try {
          try {const result=await ocr(canvas);metadata.text=result.text;metadata.ocrConfidence=result.confidence;metadata.methods.push('local-ocr');}
          catch {metadata.warning='Local OCR could not finish. Retry processing when language data is available.';}
          if(owner()!==account)throw new Error('Your account changed during file processing.');
          // Spend free-model quota only on likely logic diagrams, or explicit recognition.
          if(getCurrentUser()&&(forceVision||hasFlowchartSignals(metadata.text))) {
            try {metadata.imageContext=await recognize(canvas,account);metadata.methods.push('free-vision');}
            catch(error){metadata.visionError=error.message;}
          }
        }finally{canvas.width=canvas.height=0;}
      } else if(['audio','video'].includes(metadata.kind)) {
        Object.assign(metadata,await mediaMetadata(blob,metadata.kind));metadata.methods.push('media-decoder');
        if(metadata.kind==='audio'){const {detectAudio}=await import('./music/engine/analysis.js');metadata.audioValidated=await detectAudio(blob)&&metadata.duration>0;metadata.methods.push('audio-signature');}
      } else if(metadata.kind==='music-project') {
        const {parseProject}=await import('./music/engine/model.js');const p=parseProject(await blob.text());metadata.details={projectId:p.id,format:p.format,version:p.version,tempo:p.tempoMap[0].bpm,meter:`${p.meters[0].numerator}/${p.meters[0].denominator}`,tracks:p.tracks.length,notes:p.tracks.reduce((sum,t)=>sum+t.clips.reduce((sum,c)=>sum+c.notes.length,0),0)};metadata.text=[p.name,...p.tracks.map(t=>t.name)].join(' ');metadata.methods.push('music-project-parser');
      } else if(metadata.kind==='midi') {
        const {importMidi}=await import('./music/engine/midi.js');const p=importMidi(await blob.arrayBuffer());metadata.details={tempo:p.tempoMap[0].bpm,tracks:p.tracks.length};metadata.text=p.tracks.map(t=>t.name).join(' ');metadata.methods.push('midi-parser');
      } else {
        const result=await extract(blob,ref);metadata.methods.push('format-parser');metadata.text=result.text||'';
        metadata.partial=!!(result.truncated||result.needsSelection);metadata.unsupported=!!result.unsupported;
        metadata.details=Object.fromEntries(Object.entries(result).filter(([k])=>!['text','sections'].includes(k)));
        if(result.format==='pdf'&&!metadata.text){
          const {ocrPdf}=await import('./pdf/ops.js');const count=Math.min(3,result.totalPages||1);
          const {text}=await ocrPdf(new Uint8Array(await blob.arrayBuffer()),{pages:`1-${count}`,dpi:150},{signal:AbortSignal.timeout(60000)});
          metadata.text=text.slice(0,50000);metadata.partial=count<(result.totalPages||1);metadata.methods.push('local-ocr');
        }
        if(/\.json$/i.test(ref.name||''))try{const parsed=JSON.parse(metadata.text);if(Array.isArray(parsed.nodes))metadata.imageContext={kind:'flowchart',nodes:flowchartNodes(parsed.nodes),confidence:1};}catch{}
      }
      if(metadata.status==='processing')metadata.status='ready';
    } catch(error){metadata.status='partial';metadata.warning=error.message;}
    if(owner()!==account)throw new Error('Your account changed during file processing.');
    if(contentKey)await stored(contentKey,{...metadata,owner:account,recordType:'content'});
  }
  if(owner()!==account)throw new Error('Your account changed during file processing.');
  metadata.tools=[...new Set([...metadata.tools,...(metadata.imageContext?.kind==='flowchart'?['flowchart','code-playground']:[])])];
  if(ref.path){const {fs}=await import('./filesystem.js');const applied=await fs.attachProcessedMetadata(ref.path,metadata,{storage:ref.storage||'offline',version:ref.version||ref.contentVersion,owner:account});if(!applied)throw new Error('This file changed during processing. Its new contents were left intact.');}
  cache.set(key,metadata);while(cache.size>500)cache.delete(cache.keys().next().value);
  ref.metadata=metadata;
  if(!ref.path && ['mail','messaging'].includes(ref.from)) {
    const stableKey=`${account}:${ref.sourceId||ref.key||ref.id||ref.name}`;
    const entry={owner:account,recordType:'source',key:stableKey,name:ref.name,from:ref.from,text:metadata.text.slice(0,20000),kind:metadata.kind};
    await stored(`${account}:source:${stableKey}`,entry);
    (await sourceIndex(account)).set(stableKey,entry);
  }
  window.dispatchEvent(new CustomEvent('toolbox:fileprocessed',{detail:{key,name:ref.name,metadata}}));
  return metadata;
}
async function sourceIndex(account) {
  if(!sourceIndexes.has(account))sourceIndexes.set(account,(async()=>{
    const database=await db();if(!database)return new Map();
    const entries=await new Promise(resolve=>{const tx=database.transaction('results','readonly'),request=tx.objectStore('results').index('ownerType').getAll([account,'source']);request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve([]);});
    return new Map(entries.map(entry=>[entry.key,entry]));
  })());
  return sourceIndexes.get(account);
}
export async function searchProcessedAttachments(query) {
  const account=owner(), index=await sourceIndex(account), words=query.toLowerCase().trim().split(/\s+/);
  if(owner()!==account||!query.trim())return [];
  return [...index.values()].filter(entry=>words.every(word=>`${entry.name} ${entry.text}`.toLowerCase().includes(word))).slice(0,8);
}
export function flowchartMenuItems(ref) {
  if(!isImageFile(ref)&&!/\.json$/i.test(ref.name||''))return [];
  const known=ref.metadata||cachedFileMetadata(ref);
  if(known?.imageContext?.kind==='other')return [];
  const convert=async(language='python')=>{
    const {showToast}=await import('../utils.js');
    try {
      showToast('Reading flowchart…');
      const {blobOf}=await import('./file-surface.js');
      const {previewReference}=await import('./actions/resources.js');
      let source;
      if(ref.path){const {fs}=await import('./filesystem.js');const {fileReference}=await import('./actions/resources.js');const record=await fs.stat(ref.path,{storage:ref.storage||'offline'});if(!record)throw new Error('This file is no longer available.');source=fileReference(record);if((ref.version||ref.contentVersion)&&source.version!==(ref.version||ref.contentVersion))throw new Error('This file changed. Select its latest version.');}
      else source=await previewReference({name:ref.name,kind:kindOf(ref.name,ref.type||''),blob:await blobOf(ref),from:ref.from});
      await import('./actions/image-context.js');const {actions}=await import('./actions/workspace.js');
      const result=await actions.execute('images.flowchart_to_code',{source,language});
      if(!result.success)throw new Error(result.message);
      const {readResource}=await import('./actions/resources.js');const file=await readResource(result.artifactRef);
      const {openFileViewer}=await import('./file-viewer.js');await openFileViewer({...file,from:'file-processing'});
    }catch(error){showToast(error.message,'error');}
  };
  return [{label:known?.imageContext?.kind==='flowchart'?'Convert flowchart to code':'Recognize flowchart',action:()=>convert(),...(known?.imageContext?.kind==='flowchart'?{children:['python','javascript','java','c','csharp','vb','pseudocode'].map(language=>({label:({c:'C',csharp:'C#',vb:'Visual Basic'})[language]||language[0].toUpperCase()+language.slice(1),action:()=>convert(language)}))}:{})}];
}
