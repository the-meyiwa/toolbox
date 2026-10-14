// Deliberate downward drags from a sheet's handle/header; content keeps native scrolling.
import { getSettings } from './settings.js';
const interactive = 'button,a,input,textarea,select,[contenteditable="true"],[role="slider"],[data-full-video]';
export function installSheetDismiss(surface, { handles, dismiss, signal, enabled = () => true } = {}) {
  const controller = new AbortController();
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  let drag = null, animation = null, frame = 0, closing = false;
  const reset = () => { surface.style.removeProperty('transform'); surface.style.removeProperty('opacity'); delete surface.dataset.sheetDragging; };
  const animateBack = () => {
    animation?.cancel();
    const from = { transform: surface.style.transform || 'none', opacity: surface.style.opacity || 1 };
    animation = surface.animate([from, { transform: 'none', opacity: 1 }], { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 240, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
    animation.finished.then(() => { animation?.cancel(); animation = null; reset(); }, () => {});
  };
  const paint = () => { frame = 0; if (!drag?.active) return; surface.style.transform = `translate3d(0,${drag.dy}px,0)`; surface.style.opacity = String(1 - Math.min(.3, drag.dy / Math.max(1, drag.height) * .4)); };
  surface.addEventListener('pointerdown', event => {
    if (closing || drag || event.pointerType !== 'touch' || !matchMedia('(max-width:768px)').matches || getSettings().swipeGestures === false || !enabled()) return;
    const handle = event.target.closest(handles);
    if (!handle || !surface.contains(handle) || event.target.closest(interactive)) return;
    if (document.documentElement.dataset.musicPlayerMorph || surface.getAnimations().some(a => a.playState === 'running')) return;
    animation?.cancel(); animation = null; reset();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), lastY: event.clientY, lastAt: performance.now(), dy: 0, velocity: 0, height: surface.getBoundingClientRect().height, active: false };
    surface.setPointerCapture(event.pointerId);
  }, { signal: controller.signal });
  surface.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dy = event.clientY - drag.y, dx = event.clientX - drag.x, now = performance.now();
    if (!drag.active) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) || dy < -12) { drag = null; return; }
      if (dy < 10 || dy < Math.abs(dx) * 1.2) return;
      drag.active = true; surface.dataset.sheetDragging = 'true';
    }
    event.preventDefault(); event.stopPropagation();
    drag.velocity = (event.clientY - drag.lastY) / Math.max(1, now - drag.lastAt);
    drag.lastY = event.clientY; drag.lastAt = now; drag.dy = Math.max(0, dy);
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
    const cleanupClick = () => { window.removeEventListener('click', stopClick, true); window.removeEventListener('pointerdown', cleanupClick, true); };
    window.addEventListener('click', stopClick, true); window.addEventListener('pointerdown', cleanupClick, true); setTimeout(cleanupClick, 400);
    const fling = performance.now() - gesture.lastAt < 100 && gesture.velocity > .65 && gesture.dy > 28;
    if (cancelled || gesture.dy < Math.min(120, Math.max(60, gesture.height * .18)) && !fling) { animateBack(); return; }
    closing = true;
    const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
    animation = surface.animate([{ transform: surface.style.transform, opacity: surface.style.opacity }, { transform: `translate3d(0,${innerHeight}px,0)`, opacity: 0 }], { duration: reduce ? 0 : 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'both' });
    animation.finished.then(() => {
      dismiss?.();
      // Retain the final frame until the owner's own close transition has finished.
      setTimeout(() => { animation?.cancel(); animation = null; closing = false; reset(); }, 300);
    }, () => { closing = false; reset(); });
  };
  surface.addEventListener('pointerup', event => end(event), { signal: controller.signal });
  surface.addEventListener('pointercancel', event => end(event, true), { signal: controller.signal });
  surface.addEventListener('lostpointercapture', event => end(event, true), { signal: controller.signal });
  controller.signal.addEventListener('abort', () => { cancelAnimationFrame(frame); animation?.cancel(); drag = null; reset(); }, { once: true });
  return () => controller.abort();
}
