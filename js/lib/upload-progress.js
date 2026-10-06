import {icon} from './icons.js';
// Progress comes from bytes read/transferred and completed files, never a timer.
const watchers=new WeakMap();
export function reportFileProgress(file,loaded,total){watchers.get(file)?.(loaded,total);}
export function readBlob(file,kind='arrayBuffer'){
  if(typeof FileReader==='undefined')return kind==='text'?file.text():file.arrayBuffer();
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onprogress=e=>reportFileProgress(file,e.loaded,e.total||file.size);r.onerror=()=>reject(r.error||new Error('Could not read file'));r.onabort=()=>reject(new DOMException('Cancelled','AbortError'));r.onload=()=>{reportFileProgress(file,file.size,file.size);resolve(r.result);};if(kind==='text')r.readAsText(file);else r.readAsArrayBuffer(file);});
}
export function uploadProgress(label,files=[]){
  if(typeof document==='undefined')return {start(){},processing(){},complete(){},fail(){},finish(){},update(){}};
  let stack=document.querySelector('.tb-upload-stack');if(!stack){stack=document.createElement('div');stack.className='tb-upload-stack';stack.setAttribute('aria-label','File transfers');document.body.appendChild(stack);}
  const card=document.createElement('section');card.className='tb-upload-progress';
  const title=document.createElement('strong');title.textContent=label;
  const detail=document.createElement('span');detail.className='tb-upload-detail';detail.setAttribute('role','status');
  const bar=document.createElement('progress');bar.max=Math.max(1,files.reduce((n,f)=>n+(f.size||1),0));bar.value=0;bar.setAttribute('aria-label',label);
  const close=document.createElement('button');close.type='button';close.innerHTML=icon('x');close.setAttribute('aria-label','Dismiss transfer progress');close.addEventListener('click',()=>card.remove());
  for(const child of [title,close,detail,bar])card.appendChild(child);stack.appendChild(card);
  let completed=0,count=0,failed=0,current=null;
  const update=(loaded,total)=>{if(total>0){bar.max=total;bar.value=Math.min(total,loaded);}else bar.removeAttribute('value');};
  const release=()=>{if(current)watchers.delete(current);current=null;};
  return {
    start(file){release();current=file;detail.textContent='Reading '+(file.name||'file');bar.max=Math.max(1,files.reduce((n,f)=>n+(f.size||1),0));bar.value=completed;watchers.set(file,(loaded,total)=>{bar.value=completed+Math.min(file.size||1,total?loaded/total*(file.size||1):0);if(loaded>=total&&total)this.processing('Processing '+(file.name||'file'));});},
    processing(text='Processing file'){detail.textContent=text;bar.removeAttribute('value');},
    update,
    complete(file){release();completed+=file.size||1;count++;bar.max=Math.max(1,files.reduce((n,f)=>n+(f.size||1),0));bar.value=completed;detail.textContent=count+' of '+files.length+' files added';},
    fail(){failed++;release();},
    finish(){release();bar.max=1;bar.value=failed?count/Math.max(1,files.length):1;card.dataset.state=failed?'error':'done';detail.textContent=failed?count+' added · '+failed+' failed':'Complete';setTimeout(()=>{card.remove();if(!stack.children.length)stack.remove();},failed?8000:2200);}
  };
}
