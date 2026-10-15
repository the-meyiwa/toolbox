import { encodeImage } from './image-codec.js';
let worker=null,id=0,idle=0;
const jobs=new Map(),cache=new WeakMap();
const abortError=()=>new DOMException('Attachment cancelled.','AbortError');
function stopWorker(){worker?.terminate();worker=null;clearTimeout(idle);}
function fallback(blob,signal){
  return encodeImage(blob,{signal,canvas:(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;},decode:async(source,options)=>{
    if(typeof createImageBitmap==='function')try{return await createImageBitmap(source,options);}catch{/* SVG and older Safari can use the same single-decode canvas path. */}
    const url=URL.createObjectURL(source);try{return await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('This image could not be opened.'));image.src=url;});}finally{URL.revokeObjectURL(url);}
  }});
}
function inWorker(blob,signal){
  if(signal?.aborted)return Promise.reject(abortError());
  if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||blob.type==='image/svg+xml')return fallback(blob,signal);
  clearTimeout(idle);
  if(!worker){
    try { worker=new Worker(new URL('./image-worker.js',import.meta.url),{type:'module'}); } catch { return fallback(blob,signal); }
    worker.onmessage=({data})=>{const job=jobs.get(data.id);if(!job)return;jobs.delete(data.id);job.off();data.unsupported?job.fallback().then(job.resolve,job.reject):data.error?job.reject(Error(data.error)):job.resolve(data.result);if(!jobs.size)idle=setTimeout(stopWorker,15000);};
    worker.onerror=()=>{const pending=[...jobs.values()];jobs.clear();stopWorker();for(const job of pending){job.off();job.fallback().then(job.resolve,job.reject);}};
  }
  const key=++id;
  return new Promise((resolve,reject)=>{
    const abort=()=>{const job=jobs.get(key);if(!job)return;jobs.delete(key);job.off();reject(abortError());if(!jobs.size)stopWorker();};
    const timer=setTimeout(()=>{if(!jobs.has(key))return;const pending=[...jobs.values()];jobs.clear();stopWorker();for(const job of pending){job.off();job.reject(Error('Image preparation took too long. Choose a smaller image and try again.'));}},30000);
    jobs.set(key,{resolve,reject,fallback:()=>fallback(blob,signal),off:()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);}});signal?.addEventListener('abort',abort,{once:true});worker.postMessage({id:key,blob});
  });
}
export function blobDataUrl(blob,signal){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(abortError());return;}
    const reader=new FileReader(),abort=()=>reader.abort(),off=()=>signal?.removeEventListener('abort',abort);
    signal?.addEventListener('abort',abort,{once:true});reader.onload=()=>{off();resolve(String(reader.result));};reader.onerror=()=>{off();reject(reader.error||Error('The image could not be read.'));};reader.onabort=()=>{off();reject(abortError());};reader.readAsDataURL(blob);
  });
}
export async function prepareAssistantImage(blob,{signal}={}){
  if(signal?.aborted)throw abortError();
  // Reusing the same selected File shares a single decode. The cache does not retain files.
  let job=cache.get(blob);
  if(!job){job=inWorker(blob,signal).then(async result=>{const [dataUrl,thumb]=await Promise.all([blobDataUrl(result.blob,signal),result.thumb?blobDataUrl(result.thumb,signal):null]);return{type:result.blob.type,size:result.blob.size,base64:dataUrl.slice(dataUrl.indexOf(',')+1),thumb,width:result.width,height:result.height,detail:'auto'};});cache.set(blob,job);job.catch(()=>cache.delete(blob));}
  const result=await job;if(signal?.aborted)throw abortError();return result;
}
