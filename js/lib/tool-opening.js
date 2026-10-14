const enabled = () => typeof Element.prototype.animate==='function' && matchMedia('(max-width: 768px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Expand one cheap surface; never snapshot or clone the whole tools catalogue. */
export async function openToolSurface(source, viewport, change, title = '') {
  const box=source?.getBoundingClientRect();
  if(!enabled()||!box?.width||!box.height){change();return ()=>{};}
  const sourceTitle=source.querySelector('.tool-card-name'),titleBox=sourceTitle?.getBoundingClientRect();
  const surface=document.createElement('div'),label=document.createElement('div');
  surface.className='tool-opening-surface';surface.dataset.moving='true';
  label.className='tool-opening-label';label.textContent=title||sourceTitle?.textContent||'';
  label.inert=true;
  for(const element of [surface,label]){element.setAttribute('aria-hidden','true');document.body.appendChild(element);}
  const sx=box.width/innerWidth,sy=box.height/innerHeight;
  const options={duration:380,easing:'cubic-bezier(.2,.8,.2,1)',fill:'both'};
  const animation=surface.animate([
    {transform:`translate(${box.left}px,${box.top}px) scale(${sx},${sy})`,borderRadius:`${14/sx}px / ${14/sy}px`},
    {transform:'none',borderRadius:'0px'},
  ],options);
  const textAnimation=label.animate([
    {transform:titleBox?`translate(${titleBox.left-48}px,${titleBox.top-16}px) scale(.82)`:'translateY(8px)',opacity:titleBox?1:0},
    {transform:'none',opacity:1},
  ],options);
  await animation.finished.catch(()=>{});
  surface.dataset.moving='false';
  change();
  let finished=false;
  const finish=()=>{
    if(finished)return;finished=true;
    animation.cancel();textAnimation.cancel();
    surface.style.transform='none';label.style.transform='none';
    surface.style.pointerEvents='none';
    const fade=surface.animate([{opacity:1},{opacity:0}],{duration:100,easing:'ease-out'});
    label.animate([{opacity:1},{opacity:0}],{duration:100,easing:'ease-out'});
    fade.finished.then(()=>{surface.remove();label.remove();},()=>{surface.remove();label.remove();});
  };
  // Reveal the real loading shell and its Back button as soon as the window opens.
  finish();return finish;
}
