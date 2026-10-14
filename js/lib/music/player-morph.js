const duration = 460;
const easing = 'cubic-bezier(.2,.8,.2,1)';
let transition = null;
let pendingRevision = 0;
const mobileMotion = () => matchMedia('(max-width: 768px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const rect = element => element?.getBoundingClientRect();

/** Move independent surface/content layers without snapshotting the whole page. */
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
  const pairs = [
    ['.music-dock-art', '.music-full-stage'],
    ['[data-title]', '.music-full-song'],
    ['.music-dock-controls', '.music-full-controls'],
  ].map(([from, to]) => ({ from: rect(mini.querySelector(from)), to }));
  const palette = getComputedStyle(mini);
  if (!closing) change();
  const full = document.querySelector('.music-full-player');
  if (!full?.animate) { if (closing) change(); return; }
  const surface = document.createElement('div');
  surface.className = 'music-player-morph-surface'; surface.inert = true;
  surface.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) {
    const color = palette.getPropertyValue('--music-art-' + i);
    if (color) { surface.style.setProperty('--music-art-' + i, color); full.style.setProperty('--music-art-' + i, color); }
  }
  document.body.appendChild(surface);
  full.classList.add('is-morphing');
  document.documentElement.dataset.musicPlayerMorph = closing ? 'close' : 'open';
  const sx = box.width / innerWidth, sy = box.height / innerHeight;
  const small = { transform: `translate3d(${box.left}px,${box.top}px,0) scale(${sx},${sy})`, borderRadius: `${20/sx}px / ${20/sy}px` };
  const large = { transform: 'translate3d(0,0,0) scale(1,1)', borderRadius: '0px' };
  const options = { duration, easing, fill: 'both' };
  const animations = [surface.animate(closing ? [large, small] : [small, large], options)];
  const moving = new Set();
  for (const pair of pairs) {
    const element = full.querySelector(pair.to), target = rect(element), source = pair.from;
    if (!element?.animate || !source?.width || !source.height || !target?.width) continue;
    moving.add(element); element.style.transformOrigin = '0 0';
    const from = { transform: `translate3d(${source.left-target.left}px,${source.top-target.top}px,0) scale(${source.width/target.width},${source.height/target.height})`, opacity: .65 };
    const to = { transform: 'translate3d(0,0,0) scale(1,1)', opacity: 1 };
    animations.push(element.animate(closing ? [to, from] : [from, to], options));
  }
  for (const element of full.querySelectorAll('.music-full-content > *, .music-full-title .music-library-pill, .music-full-rave')) {
    if (moving.has(element) || element.querySelector('.music-full-song') && moving.has(element.querySelector('.music-full-song'))) continue;
    const frames = [{ opacity: 0 }, { opacity: 1 }];
    animations.push(element.animate(closing ? [...frames].reverse() : frames,
      { duration: closing ? 200 : 280, delay: closing ? 0 : 120, easing, fill: 'both' }));
  }
  const current=transition={finished:Promise.allSettled(animations.map(animation => animation.finished))};
  current.finished.then(() => {
    if (closing) change();
    full.classList.remove('is-morphing');
    animations.forEach(animation => animation.cancel());
    for (const element of moving) element.style.removeProperty('transform-origin');
    surface.remove();
    if(transition===current){transition=null;delete document.documentElement.dataset.musicPlayerMorph;}
  });
}
