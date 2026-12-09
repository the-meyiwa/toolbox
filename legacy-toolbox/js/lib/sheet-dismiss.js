// Deliberate downward drags from a sheet's handle/header; content keeps native scrolling.
import { getSettings } from './settings.js';
const interactive = 'button,a,input,textarea,select,[contenteditable="true"],[role="slider"],[data-full-video]';
export function installSheetDismiss(surface, { handles, dismiss, signal, enabled = () => true, allowHandleLink = false, threshold, exitDistance, axes = 'y' } = {}) {
  const controller = new AbortController();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  let drag = null, animation = null, frame = 0, closing = false, settleTimer = 0, clickTimer = 0, cleanupClick = () => {};
  const reset = () => { surface.style.removeProperty('transform'); surface.style.removeProperty('opacity'); delete surface.dataset.sheetDragging; };
  const animateBack = () => {
    animation?.cancel();
    const from = { transform: surface.style.transform || 'none', opacity: surface.style.opacity || 1 };
    animation = surface.animate([from, { transform: 'none', opacity: 1 }], { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 240, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
    const current = animation;
    current.finished.then(() => { if (animation !== current) return; current.cancel(); animation = null; reset(); }, () => {});
  };
  const paint = () => { frame = 0; if (!drag?.active) return; surface.style.transform = drag.axis === 'x' ? `translate3d(${drag.dx}px,0,0)` : `translate3d(0,${drag.dy}px,0)`; surface.style.opacity = String(1 - Math.min(.3, (drag.axis === 'x' ? Math.abs(drag.dx)/Math.max(1,drag.width) : drag.dy/Math.max(1,drag.height)) * .4)); };
  surface.addEventListener('pointerdown', event => {
    if (closing || drag || event.pointerType !== 'touch' || !matchMedia('(max-width:768px)').matches || getSettings().swipeGestures === false || !enabled()) return;
    const handle = event.target.closest(handles);
    const control = event.target.closest(interactive);
    if (!handle || !surface.contains(handle) || control && !(allowHandleLink && control === handle && control.matches('a'))) return;
    if (document.documentElement.dataset.musicPlayerMorph || surface.getAnimations().some(a => a.playState === 'running')) return;
    animation?.cancel(); animation = null; reset();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), lastY: event.clientY, lastAt: performance.now(), dy: 0, dx: 0, axis:'y', velocity: 0, lastX:event.clientX, width:surface.getBoundingClientRect().width, height: surface.getBoundingClientRect().height, active: false };
  }, { signal: controller.signal });
  surface.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dy = event.clientY - drag.y, dx = event.clientX - drag.x, now = performance.now();
    if (!drag.active) {
      if (axes === 'both' && Math.abs(dx)>10 && Math.abs(dx)>Math.abs(dy)*1.2) drag.axis='x';
      else {
        if (Math.abs(dx)>12 && Math.abs(dx)>Math.abs(dy) || dy < -12) { drag=null; return; }
        if (dy<10 || dy<Math.abs(dx)*1.2) return;
      }
      drag.active=true; surface.dataset.sheetDragging='true';surface.setPointerCapture(event.pointerId);
    }
    event.preventDefault();event.stopPropagation();
    drag.velocity=(drag.axis==='x'?Math.abs(event.clientX-drag.lastX):event.clientY-drag.lastY)/Math.max(1,now-drag.lastAt);
    drag.lastX=event.clientX;drag.lastY=event.clientY;drag.lastAt=now;drag.dy=Math.max(0,dy);drag.dx=dx;
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: false, signal: controller.signal });
  const end = (event, cancelled = false) => {
    if (event.pointerId !== drag?.id) return;
    cancelAnimationFrame(frame); frame = 0; paint();
    const gesture = drag; drag = null;
    if (!gesture.active) return;
    event.preventDefault(); event.stopPropagation();
    // Consume only this release's compatibility click, not the next deliberate tap.
    const stopClick = e => { if (e.detail) { e.preventDefault(); e.stopImmediatePropagation(); } cleanupClick(); };
    cleanupClick();
    cleanupClick = () => { window.removeEventListener('click', stopClick, true); window.removeEventListener('pointerdown', cleanupClick, true); clearTimeout(clickTimer); };
    window.addEventListener('click', stopClick, true); window.addEventListener('pointerdown', cleanupClick, true); clickTimer = setTimeout(cleanupClick, 400);
    const travelled=gesture.axis==='x'?Math.abs(gesture.dx):gesture.dy;
    const fling = performance.now() - gesture.lastAt < 100 && gesture.velocity > .65 && travelled > 28;
    if (cancelled || travelled < (threshold ?? Math.min(120, Math.max(60, gesture.height * .18))) && !fling) { animateBack(); return; }
    closing = true;
    const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const distance = Math.max(travelled, exitDistance ? exitDistance(gesture) : innerHeight);
    animation = surface.animate([{ transform: surface.style.transform, opacity: surface.style.opacity }, { transform: gesture.axis==='x' ? `translate3d(${Math.sign(gesture.dx)*distance}px,0,0)` : `translate3d(0,${distance}px,0)`, opacity: 0 }], { duration: reduce ? 0 : 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'both' });
    animation.finished.then(async () => {
      try { if (await dismiss?.() === false) { closing = false; animateBack(); return; } }
      catch { closing = false; animateBack(); return; }
      if (controller.signal.aborted) return;
      // Retain the final frame until the owner's own close transition has finished.
      settleTimer = setTimeout(() => { animation?.cancel(); animation = null; closing = false; reset(); }, 300);
    }, () => { closing = false; reset(); });
  };
  surface.addEventListener('pointerup', event => end(event), { signal: controller.signal });
  surface.addEventListener('pointercancel', event => end(event, true), { signal: controller.signal });
  // Taking capture from the touched header/link emits a bubbling loss on that child.
  // That transfer is not cancellation of the surface's new drag.
  surface.addEventListener('lostpointercapture', event => { if (event.target === surface && !surface.hasPointerCapture(event.pointerId)) end(event, true); }, { signal: controller.signal });
  controller.signal.addEventListener('abort', () => { cancelAnimationFrame(frame); clearTimeout(settleTimer); if(!closing)cleanupClick(); animation?.cancel(); animation = null; drag = null; reset(); }, { once: true });
  return () => controller.abort();
}
