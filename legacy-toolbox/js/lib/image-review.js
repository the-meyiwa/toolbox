import { getCurrentUser } from './supabase.js';
import { icon } from './icons.js';
import { reviewKey, readReview, writeReview } from './image-review-store.js';

/** Image markup and private comments inside the existing file viewer panel. */
export async function mountImageReview(host, { ref, blob, image, mode = 'annotate', onOutput }) {
  const owner = getCurrentUser()?.id || 'guest', key = await reviewKey(ref, blob);
  let review = readReview(localStorage, owner, key), stroke = null, frame = 0, alive = true;
  const lifetime = new AbortController(), { signal } = lifetime;
  const current = () => alive && (getCurrentUser()?.id || 'guest') === owner;
  host.innerHTML = `<div class="ir">
    <div class="ir-toolbar" role="group" aria-label="Image markup">
      <button type="button" class="btn btn-secondary" data-ir="pen" aria-pressed="${mode === 'annotate'}">${icon('pencil')}<span>Draw</span></button>
      <label class="ir-color">Ink<input type="color" value="#e5484d" aria-label="Ink color"></label>
      <button type="button" class="btn btn-ghost" data-ir="undo" aria-label="Undo last stroke">${icon('undo')}</button>
      <button type="button" class="btn btn-secondary" data-ir="export">${icon('download')}<span>Marked copy</span></button>
    </div>
    <div class="ir-picture"><img alt=""><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="Image drawing area"></svg></div>
    <p class="ir-note">Markup and comments stay on this device. Download a marked copy to share your drawing.</p>
    <section class="ir-comments" aria-label="Image comments"><h3>Comments</h3><ol></ol>
      <form><label>Add a comment<textarea rows="2" maxlength="2000" required aria-label="Image comment"></textarea></label><button class="btn btn-secondary" type="submit">Add comment</button></form>
      <button class="btn btn-ghost" type="button" data-ir="comments">Download comments</button>
    </section><p class="ir-status" role="status" aria-live="polite"></p>
  </div>`;
  const root = host.querySelector('.ir'), svg = root.querySelector('.ir-picture>svg'), preview = root.querySelector('img'), list = root.querySelector('ol'), status = root.querySelector('[role=status]'), pen = root.querySelector('[data-ir=pen]');
  preview.src = image.src; preview.alt = ref.name || 'Attached image';
  const persist = () => { if (!current()) return; try { writeReview(localStorage, owner, key, review); status.textContent = 'Saved on this device.'; } catch { status.textContent = 'Device storage is full. Download your changes to keep them.'; } };
  const paint = () => {
    if (!alive) return;
    svg.replaceChildren(...review.strokes.map(s => { const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); line.setAttribute('points', s.points.map(([x,y]) => `${x*1000},${y*1000}`).join(' ')); line.setAttribute('fill', 'none'); line.setAttribute('stroke', s.color); line.setAttribute('stroke-width', '3'); line.setAttribute('vector-effect', 'non-scaling-stroke'); line.setAttribute('stroke-linecap', 'round'); line.setAttribute('stroke-linejoin', 'round'); return line; }));
    root.querySelector('[data-ir=undo]').disabled = !review.strokes.length;
  };
  const paintComments = () => {
    list.replaceChildren(...review.comments.map((c, index) => { const item = document.createElement('li'), text = document.createElement('p'), remove = document.createElement('button'); text.textContent = c.text; remove.type = 'button'; remove.className = 'btn btn-ghost'; remove.dataset.comment = index; remove.setAttribute('aria-label', 'Delete comment'); remove.innerHTML = icon('x'); item.append(text, remove); return item; }));
    root.querySelector('[data-ir=comments]').hidden = !review.comments.length;
  };
  const setDrawing = value => { pen.setAttribute('aria-pressed', String(value)); svg.classList.toggle('is-drawing', value); };
  const point = e => { const r=svg.getBoundingClientRect(); return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]; };
  svg.addEventListener('pointerdown', e => {
    if (!current() || !svg.classList.contains('is-drawing') || e.button || stroke) return;
    e.preventDefault(); svg.setPointerCapture(e.pointerId);
    stroke = { pointer: e.pointerId, color: root.querySelector('input[type=color]').value, points: [point(e)] };
    review.strokes.push(stroke); if(review.strokes.length>80)review.strokes.shift(); paint();
  }, { signal });
  svg.addEventListener('pointermove', e => {
    if (!stroke || e.pointerId !== stroke.pointer) return;
    e.preventDefault(); const events = e.getCoalescedEvents?.() || [e];
    for (const sample of events) { if (stroke.points.length >= 512) stroke.points = stroke.points.filter((_,i)=>i%2===0); stroke.points.push(point(sample)); }
    if (!frame) frame=requestAnimationFrame(()=>{frame=0;paint();});
  }, { signal });
  const finish = e => { if (!stroke || e.pointerId !== stroke.pointer) return; stroke=null; if(frame)cancelAnimationFrame(frame);frame=0;paint();persist(); };
  svg.addEventListener('pointerup', finish, { signal }); svg.addEventListener('pointercancel', finish, { signal }); svg.addEventListener('lostpointercapture', finish, { signal });
  root.addEventListener('click', async e => {
    if (!current()) return;
    const remove = e.target.closest('[data-comment]');
    if (remove) { review.comments.splice(Number(remove.dataset.comment),1); paintComments(); persist(); return; }
    const action = e.target.closest('[data-ir]')?.dataset.ir;
    if(action==='pen')setDrawing(pen.getAttribute('aria-pressed')!=='true');
    if(action==='undo'){review.strokes.pop();paint();persist();}
    if(action==='comments')onOutput(new Blob([JSON.stringify({file:ref.name,comments:review.comments},null,2)],{type:'application/json'}), `${ref.name || 'image'}.comments.json`);
    if(action==='export') {
      const button=e.target.closest('button');button.disabled=true;
      const canvas=document.createElement('canvas');
      try {
        const scale=Math.min(1,4096/Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);ctx.lineWidth=3*canvas.width/Math.max(1,svg.clientWidth);ctx.lineCap=ctx.lineJoin='round';
        for(const s of review.strokes){ctx.strokeStyle=s.color;ctx.beginPath();s.points.forEach(([x,y],i)=>i?ctx.lineTo(x*canvas.width,y*canvas.height):ctx.moveTo(x*canvas.width,y*canvas.height));if(s.points.length===1){ctx.lineTo(s.points[0][0]*canvas.width+.01,s.points[0][1]*canvas.height);}ctx.stroke();}
        const result=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!result)throw Error('This image could not be exported.');
        if(current())onOutput(result,`${(ref.name||'image').replace(/\.[^.]+$/,'')}-marked.png`);
      }catch(error){if(current())status.textContent=error.message;}finally{canvas.width=canvas.height=0;button.disabled=false;}
    }
  }, { signal });
  root.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();if(!current())return;const input=root.querySelector('textarea'),text=input.value.trim();if(!text)return;
    review.comments.push({text,at:Date.now()});if(review.comments.length>40)review.comments.shift();input.value='';paintComments();persist();
  }, { signal });
  setDrawing(mode==='annotate');paint();paintComments();
  if(mode==='comment')requestAnimationFrame(()=>{if(current())root.querySelector('textarea').focus({preventScroll:true});});
  const destroy = () => { if(!alive)return; if(stroke)persist();alive=false;lifetime.abort();if(frame)cancelAnimationFrame(frame);host.replaceChildren(); };
  window.addEventListener('toolbox:authchange',()=>{if(!current())destroy();},{signal});
  return { destroy };
}
