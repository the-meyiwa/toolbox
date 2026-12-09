import { imageSize } from './assistant/image-codec.js';
// Small previews, two decoders at a time; no full-size image blobs retained by the gallery.
async function thumbnail(blob) {
  let bitmap,url,image;
  try {
    const dimensions=imageSize(new Uint8Array(await blob.slice(0,128*1024).arrayBuffer()));
    if(dimensions&&dimensions.width*dimensions.height>100000000)return null;
    const k=dimensions?Math.min(1,256/Math.max(dimensions.width,dimensions.height)):1;
    if(typeof createImageBitmap==='function')image=bitmap=await createImageBitmap(blob,dimensions?{resizeWidth:Math.max(1,Math.round(dimensions.width*k)),resizeHeight:Math.max(1,Math.round(dimensions.height*k)),resizeQuality:'medium'}:{});
    else{url=URL.createObjectURL(blob);image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Image unavailable'));img.src=url;});}
    const scale=Math.min(1,256/Math.max(image.width,image.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.8));canvas.width=canvas.height=0;return result;
  }finally{bitmap?.close();if(url)URL.revokeObjectURL(url);}
}
export function createThumbnailPool({render=thumbnail,limit=96,concurrency=2}={}) {
  const cache=new Map(),pending=new Map(),queue=[];let active=0,disposed=false;
  const drain=()=>{
    while(!disposed&&active<concurrency&&queue.length){
      const job=queue.shift();
      if(![...job.targets].some(target=>target.isConnected)){pending.delete(job.key);job.resolve(null);continue;}
      active++;
      Promise.resolve().then(job.read).then(blob=>disposed||!blob?null:render(blob)).then(blob=>{
        if(disposed||!blob||![...job.targets].some(target=>target.isConnected))return null;
        const url=URL.createObjectURL(blob);cache.set(job.key,url);
        while(cache.size>limit){const key=cache.keys().next().value;URL.revokeObjectURL(cache.get(key));cache.delete(key);}
        return url;
      }).catch(()=>null).then(job.resolve).finally(()=>{active--;pending.delete(job.key);job.targets.clear();drain();});
    }
  };
  return {
    load(key,read,target){
      if(disposed)return Promise.resolve(null);
      if(cache.has(key)){const url=cache.get(key);cache.delete(key);cache.set(key,url);return Promise.resolve(url);}
      let job=pending.get(key);
      if(!job){job={key,read,targets:new Set()};job.promise=new Promise(resolve=>job.resolve=resolve);pending.set(key,job);queue.push(job);}
      job.targets.add(target);drain();return job.promise;
    },
    dispose(){disposed=true;for(const job of queue.splice(0)){job.resolve(null);job.targets.clear();}pending.clear();for(const url of cache.values())URL.revokeObjectURL(url);cache.clear();},
    stats:()=>({active,pending:pending.size,cached:cache.size}),
  };
}
