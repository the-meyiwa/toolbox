const duration = 420;
let transition = null;
let pendingRevision = 0;
const mobileMotion = () => matchMedia('(max-width: 768px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const rect = element => element?.getBoundingClientRect();
const inset = box => `inset(${Math.max(0,box.top)}px ${Math.max(0,innerWidth-box.right)}px ${Math.max(0,innerHeight-box.bottom)}px ${Math.max(0,box.left)}px round 20px)`;

/** Shared surface/content transition, with a geometry-based fallback for older browsers. */
export function morphPlayer(change, { closing = false } = {}) {
  if (!mobileMotion()) { change(); return; }
  if(transition){
    const current=transition,revision=++pendingRevision;
    current.finished.catch(()=>{}).then(()=>{ if(transition===current)transition=null;if(revision===pendingRevision)morphPlayer(change,{closing}); });
    return;
  }
  const mini = document.querySelector('.music-dock-bar:not([hidden])');
  const box = rect(mini);
  if (!box?.width) { change(); return; }
  if (typeof document.startViewTransition === 'function') {
    let changed = false;
    const update = () => { if (!changed) { changed = true; change(); } };
    try {
      document.documentElement.dataset.musicPlayerMorph=closing?'close':'open';
      transition = document.startViewTransition(update);
      const current=transition;
      transition.ready.catch(() => {});
      transition.finished.catch(() => {}).finally(()=>{if(transition===current){transition=null;delete document.documentElement.dataset.musicPlayerMorph;}});
    } catch { update(); }
    return;
  }
  const pairs = [
    ['.music-dock-art', '.music-full-stage'],
    ['[data-title]', '[data-full-title]'],
    ['.music-dock-controls', '.music-full-controls'],
  ].map(([from, to]) => ({ from: rect(mini.querySelector(from)), to }));
  if (!closing) change();
  const full = document.querySelector('.music-full-player');
  if (!full?.animate) { if (closing) change(); return; }
  const frames = [{ clipPath: inset(box) }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }];
  const animations = [full.animate(closing ? [...frames].reverse() : frames, { duration, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' })];
  for (const pair of pairs) {
    const element = full.querySelector(pair.to), target = rect(element), source = pair.from;
    if (!element?.animate || !source?.width || !source.height || !target?.width) continue;
    const from = { transformOrigin: '0 0', transform: `translate(${source.left-target.left}px,${source.top-target.top}px) scale(${source.width/target.width},${source.height/target.height})` };
    const to = { transformOrigin: '0 0', transform: 'none' };
    animations.push(element.animate(closing ? [to, from] : [from, to], { duration, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }));
  }
  const current=transition={finished:Promise.allSettled(animations.map(animation => animation.finished))};
  current.finished.then(() => {
    animations.forEach(animation => animation.cancel());
    if(transition===current)transition=null;
    if (closing) change();
  });
}
