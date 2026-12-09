import { encodeImage } from './image-codec.js';
let chain=Promise.resolve();
self.onmessage=({data})=>{
  if(typeof createImageBitmap!=='function'||typeof OffscreenCanvas!=='function'){self.postMessage({id:data.id,unsupported:true});return;}
  chain=chain.catch(()=>{}).then(async()=>{try{const result=await encodeImage(data.blob,{canvas:(w,h)=>new OffscreenCanvas(w,h),decode:(blob,options)=>createImageBitmap(blob,options)});self.postMessage({id:data.id,result});}catch(error){self.postMessage({id:data.id,error:error.message});}});
};
