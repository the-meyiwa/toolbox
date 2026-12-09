// Bounded, transparent models; no executable formula or script comes from the model.
export function lensResult(objectDistance,focalLength,screen=25){
 if(![objectDistance,focalLength,screen].every(Number.isFinite)||objectDistance<=focalLength||focalLength<=0)throw Error('Use an object beyond the focal length.');
 const imageDistance=1/(1/focalLength-1/objectDistance);
 return {imageDistance,position:Math.abs(imageDistance-screen)<.35?'on the screen':imageDistance>screen?'behind the screen':'in front of the screen'};
}
export function diffusionStep(particles,mobility,random=Math.random){
 const reflect=(value,lo,hi)=>{const span=hi-lo,t=((value-lo)%(2*span)+2*span)%(2*span);return lo+(t<=span?t:2*span-t);};
 return particles.map(p=>({x:reflect(p.x+(random()-.5)*mobility,.02,.98),y:reflect(p.y+(random()-.5)*mobility,.04,.96)}));
}
export function mountSimulation(host,model,state={}){
 let timer=null,dead=false;const abort=new AbortController();
 if(model==='lens-focus'){
  host.innerHTML='<div data-scene></div><label>Object distance (model units)<input type="range" data-object min="40" max="140" value="100"></label><label>Focal length (model units)<input type="range" data-focus min="12" max="28" step="0.5" value="20"></label><p data-result role="status"></p><p class="st-muted">Ideal thin-lens model. The ray diagram rescales as the object moves. A real eye has several refracting surfaces and a fixed retina; these are arbitrary model units, not clinical eye measurements.</p>';
  const object=host.querySelector('[data-object]'),focus=host.querySelector('[data-focus]');object.value=state.object||100;focus.value=state.focus||20;
  const paint=()=>{state.object=Number(object.value);state.focus=Number(focus.value);const result=lensResult(state.object,state.focus),scale=290/state.object,x=330+result.imageDistance*scale,imageY=165+85*result.imageDistance/state.object,screenX=330+25*scale;host.querySelector('[data-result]').textContent=`Image distance ${result.imageDistance.toFixed(1)} model units: focus falls ${result.position}.`;
   host.querySelector('[data-scene]').innerHTML=`<svg viewBox="0 0 700 330" role="img" aria-label="Rays refract through an ideal lens and meet ${result.position}"><rect width="700" height="330" fill="#fff"/><path d="M20 165 H680" stroke="#bbb"/><ellipse cx="330" cy="165" rx="18" ry="110" fill="#d8e7eb" stroke="#50707b" stroke-width="3"/><path d="M40 80 H330 L${x} ${imageY} M40 80 L330 165 L${x} ${imageY}" stroke="#937a3a" stroke-width="3" fill="none"/><path d="M${screenX} 40 V290" stroke="#555" stroke-width="3" stroke-dasharray="6 5"/><text x="270" y="315" font-size="22" fill="#222">Lens</text><text x="${screenX-35}" y="25" font-size="22" fill="#222">Screen</text></svg>`;};host.addEventListener('input',paint,{signal:abort.signal});paint();
 }else{
  host.innerHTML='<canvas width="640" height="300" role="img" aria-label="Random particles spreading from one side of a container"></canvas><div class="st-visual-controls"><button type="button" class="st-btn" data-play>Play</button><button type="button" class="st-btn" data-reset>Reset</button></div><label>Particle mobility<input type="range" data-mobility min="1" max="5" value="2"></label><p data-result role="status"></p><p class="st-muted">A simplified two-dimensional random-walk model in a closed container. Particles move randomly; they do not aim for empty space. It omits collisions and cannot predict a real diffusion rate.</p>';
  const canvas=host.querySelector('canvas'),ctx=canvas.getContext('2d');let particles=state.particles||Array.from({length:80},(_,i)=>({x:.05+(i%10)*.024,y:.08+Math.floor(i/10)*.11}));
  const paint=()=>{if(dead)return;ctx.clearRect(0,0,640,300);ctx.fillStyle='#fff';ctx.fillRect(0,0,640,300);ctx.strokeStyle='#555';ctx.strokeRect(1,1,638,298);ctx.fillStyle='#425b67';for(const p of particles){ctx.beginPath();ctx.arc(p.x*640,p.y*300,4,0,Math.PI*2);ctx.fill();}host.querySelector('[data-result]').textContent=`${particles.filter(p=>p.x<.5).length} particles in the left half, ${particles.filter(p=>p.x>=.5).length} in the right half.`;state.particles=particles;};
  const stop=()=>{clearInterval(timer);timer=null;host.querySelector('[data-play]').textContent='Play';};
  host.querySelector('[data-play]').addEventListener('click',()=>{if(timer){stop();return;}host.querySelector('[data-play]').textContent='Pause';timer=setInterval(()=>{if(document.hidden||!host.isConnected){stop();return;}particles=diffusionStep(particles,Number(host.querySelector('[data-mobility]').value)*.02);paint();},80);},{signal:abort.signal});
  host.querySelector('[data-reset]').addEventListener('click',()=>{stop();particles=Array.from({length:80},(_,i)=>({x:.05+(i%10)*.024,y:.08+Math.floor(i/10)*.11}));paint();},{signal:abort.signal});document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},{signal:abort.signal});paint();
 }
 return ()=>{dead=true;clearInterval(timer);abort.abort();};
}
