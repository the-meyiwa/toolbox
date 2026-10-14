// One measured mobile entrance, shared by pages and tool workspaces.
const running = new WeakMap();
export const mobileMotionEnabled = () => typeof Element.prototype.animate==='function' && matchMedia('(max-width: 768px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
export function arriveMobilePage(view, { direction=0, content=false } = {}) {
  if(!view?.isConnected||!mobileMotionEnabled()) return;
  const prior=running.get(view),style=prior?getComputedStyle(view):null;
  const from=style?{opacity:style.opacity,transform:style.transform}:{opacity:0,transform:direction?`translateX(${direction*36}px)`:content?'translateY(8px)':'translateY(12px) scale(.99)'};
  prior?.cancel();
  const animation=view.animate([from,{opacity:1,transform:'none'}],{duration:content?260:420,easing:'cubic-bezier(.2,.8,.2,1)',fill:'both'});
  running.set(view,animation);view.dataset.mobileEntering='true';
  animation.finished.then(()=>{
    if(running.get(view)!==animation)return;
    // Remove the animation only after its final frame equals the real layout.
    animation.cancel();running.delete(view);delete view.dataset.mobileEntering;
  },()=>{if(running.get(view)===animation){running.delete(view);delete view.dataset.mobileEntering;}});
  return animation;
}
