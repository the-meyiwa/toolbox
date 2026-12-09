import { renderLessonMessage, lessonDrawing, visualSpec } from './lesson-visuals.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export class LessonVisuals{
 constructor(root,{resolve,ask,states=new Map(),generateImage=null,loadImage=null}){
  this.root=root;this.options={resolve,ask,states,generateImage,loadImage};this.resolve=resolve;this.ask=ask;this.states=states;this.generateImage=generateImage;this.loadImage=loadImage;this.abort=new AbortController();this.cleanups=[];this.dialogs=new Set();
  root.addEventListener('click',e=>{if(e.target.closest('dialog')&&this.root!==e.target.closest('dialog'))return;const part=e.target.closest('[data-part]');const control=e.target.closest('[data-visual-action]');if(part)this.part(part.closest('[data-study-visual]'),part.dataset.part);else if(control)void this.action(control).catch(error=>this.error(control.closest('[data-study-visual]'),error));},{signal:this.abort.signal});
  this.mount(root);
 }
 data(figure){return this.resolve(figure?.dataset.message,Number(figure?.dataset.block));}
 state(figure){const key=`${figure.dataset.message}:${figure.dataset.block}`;if(!this.states.has(key)){if(this.states.size>=50)this.states.delete(this.states.keys().next().value);this.states.set(key,{});}return this.states.get(key);}
 error(figure,error){const mount=figure?.querySelector('[data-visual-runtime]');if(mount){mount.textContent=error.name==='AbortError'?'':error.message||'This view is unavailable. The lesson is still saved.';mount.setAttribute('role','status');}}
 part(figure,id){const data=this.data(figure),part=visualSpec(data?.block||{}).parts?.find(p=>p.id===id);if(!part)return;this.state(figure).part=id;for(const shape of figure.querySelectorAll('[data-part]'))shape.classList.toggle('is-selected',shape.dataset.part===id);for(const b of figure.querySelectorAll('[data-part-id]'))b.setAttribute('aria-pressed',String(b.dataset.partId===id));const details=figure.querySelector('.st-visual-parts');details.open=true;details.querySelector('[data-part-description]').textContent=`${part.label}: ${part.description}`;}
 mount(root){for(const figure of root.querySelectorAll('[data-study-visual]')){const data=this.data(figure);if(!data)continue;const block=data.block,state=this.state(figure),expanded=!!figure.closest('dialog');
   if(state.part)this.part(figure,state.part);
   if(state.zoom&&expanded){const drawing=figure.querySelector('.st-lesson-drawing');if(drawing){drawing.style.width=`${state.zoom*100}%`;drawing.style.maxWidth='none';}}
   if(block.type==='process')this.process(figure,block,state);
   if(block.type==='chart'){
    const start=async()=>{if(this.abort.signal.aborted||!figure.isConnected)return;try{const {mountPlot}=await import('../mathx/plot-view.js');if(this.abort.signal.aborted||!figure.isConnected)return;const spec=block.style==='bars'?{type:'bars',pts:block.series[0].pts}:{type:'points',series:block.series};const cleanup=mountPlot(figure.querySelector('[data-visual-runtime]'),spec);this.cleanups.push(cleanup);}catch(error){this.error(figure,error);}};
    if(typeof IntersectionObserver==='undefined')void start();else{const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void start();}},{rootMargin:'100px'});observer.observe(figure);this.cleanups.push(()=>observer.disconnect());}
   }
   if(expanded&&block.type==='simulation')void import('./visual-simulations.js').then(({mountSimulation})=>{if(this.abort.signal.aborted||!figure.isConnected)return;this.cleanups.push(mountSimulation(figure.querySelector('[data-visual-runtime]'),block.model,state));}).catch(error=>this.error(figure,error));
   if(expanded&&block.type==='model3d'){
    const mount=figure.querySelector('[data-visual-runtime]');mount.classList.add('st-visual-3d');mount.textContent='Loading 3D view…';
    void import('./visual-3d.js').then(async({mountLesson3D})=>{if(this.abort.signal.aborted||!figure.isConnected)return;mount.textContent='';const cleanup=await mountLesson3D(mount,block,this.abort.signal);if(this.abort.signal.aborted||!figure.isConnected)cleanup();else this.cleanups.push(cleanup);}).catch(error=>this.error(figure,error));
   }
   if(block.type==='generated-image'){const mount=figure.querySelector('[data-visual-runtime]');mount.innerHTML='<button type="button" class="st-btn" data-visual-action="generate-image">Create educational image</button><p data-image-status role="status"></p>';if(this.loadImage)void this.loadImage(data).then(image=>{if(image&&!this.abort.signal.aborted&&figure.isConnected){const img=document.createElement('img');img.src=image;img.alt=block.description;img.className='st-generated-lesson-image';img.loading='lazy';img.decoding='async';const zoom=document.createElement('div');zoom.className='st-visual-zoom';zoom.append(img);mount.replaceChildren(zoom);}}).catch(error=>this.error(figure,error));}
  }}
 process(figure,block,state){const mount=figure.querySelector('[data-visual-runtime]');mount.innerHTML=`<div class="st-visual-controls"><button type="button" class="st-btn" data-process-play>Play process</button><label>Step <input type="range" min="0" max="${block.frames.length-1}" value="${state.frame||0}" data-process-step></label></div><p data-process-label role="status"></p>`;let timer=null;const slider=mount.querySelector('input'),button=mount.querySelector('button');
  const paint=()=>{const frame=block.frames[Number(slider.value)];state.frame=Number(slider.value);const drawing=figure.querySelector('.st-lesson-drawing');if(drawing){drawing.innerHTML=lessonDrawing(frame.svg);drawing.setAttribute('aria-label',frame.description);}mount.querySelector('[data-process-label]').textContent=`${Number(slider.value)+1}/${block.frames.length} · ${frame.label}: ${frame.description}`;};
  const stop=()=>{clearInterval(timer);timer=null;button.textContent='Play process';};slider.addEventListener('input',()=>{stop();paint();},{signal:this.abort.signal});button.addEventListener('click',()=>{if(timer){stop();return;}if(Number(slider.value)===block.frames.length-1)slider.value=0;paint();button.textContent='Pause';timer=setInterval(()=>{if(document.hidden||!figure.isConnected){stop();return;}slider.value=Number(slider.value)+1;paint();if(Number(slider.value)===block.frames.length-1)stop();},1400);},{signal:this.abort.signal});document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},{signal:this.abort.signal});this.cleanups.push(stop);paint();
 }
 async action(button){const action=button.dataset.visualAction,figure=button.closest('[data-study-visual]');
  if(action==='close'){const dialog=button.closest('dialog');dialog.close();return;}
  if(action==='ask'){const dialog=button.closest('dialog'),id=dialog.dataset.message;dialog.close();this.ask(id);return;}
  if(action==='part'){this.part(figure,button.dataset.partId);return;}
  if(action==='generate-image'){
   const status=figure.querySelector('[data-image-status]');button.disabled=true;try{if(!this.generateImage)throw Error('Image generation is not configured. You can continue with the lesson’s structured visual tools.');await this.generateImage(this.data(figure),figure,this.abort.signal);}catch(error){status.textContent=error.message;}finally{button.disabled=false;}return;
  }
  if(action.startsWith('zoom-')){const drawing=figure.querySelector('.st-lesson-drawing,.st-generated-lesson-image'),state=this.state(figure);if(!drawing)return;state.zoom=Math.max(1,Math.min(4,(state.zoom||1)+(action==='zoom-in'?.5:-.5)));drawing.style.width=`${state.zoom*100}%`;drawing.style.maxWidth='none';}
 }
 open(message,index){const data=this.resolve(message,index);if(!data)return;const dialog=document.createElement('dialog');dialog.className='st-lesson-visual-dialog st-visual-surface';dialog.dataset.message=message;dialog.setAttribute('aria-label',data.block.title||'Explore lesson visual');
  const event={id:message,body:{lessonBlocks:[data.block]}};
  dialog.innerHTML=`<header><button type="button" class="st-btn" data-visual-action="close">Back to lesson</button><button type="button" class="st-btn" data-visual-action="ask">Ask about this</button></header><div class="st-visual-surface-content">${renderLessonMessage(event,{interactive:false,expanded:true})}</div>`;
  // The cloned block keeps its original conversation index for lookups and saved inspection state.
  dialog.querySelector('[data-study-visual]').dataset.block=index;this.root.append(dialog);this.dialogs.add(dialog);dialog.showModal();const viewer=new LessonVisuals(dialog,this.options);
  dialog.addEventListener('close',()=>{viewer.destroy();this.dialogs.delete(dialog);dialog.remove();},{once:true});
 }
 destroy(){this.abort.abort();for(const cleanup of this.cleanups)try{cleanup();}catch{}this.cleanups=[];for(const dialog of this.dialogs){dialog.close();dialog.remove();}this.dialogs.clear();}
}
