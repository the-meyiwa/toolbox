// Compatible polygons interpolate directly between Play and Pause, retaining one icon node.
export function paintPlaybackGlyph(button, playing, size = 18) {
  let glyph = button.querySelector('.music-play-glyph');
  if (!glyph) {
    button.innerHTML = `<span class="music-play-glyph" aria-hidden="true" style="--glyph-size:${size}px"><i></i><i></i></span>`;
    glyph = button.firstElementChild;
  }
  glyph.dataset.playing = String(Boolean(playing));
}
const animations = new WeakMap();
export function animateTransportGlyph(button, direction) {
  const glyph = button?.querySelector('svg');
  if (!glyph || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  animations.get(button)?.cancel();
  const animation = glyph.animate([
    { transform: 'translate3d(0,0,0)', opacity: 1 },
    { transform: `translate3d(${direction * 4}px,0,0)`, opacity: 0, offset: .45 },
    { transform: `translate3d(${-direction * 4}px,0,0)`, opacity: 0, offset: .55 },
    { transform: 'translate3d(0,0,0)', opacity: 1 },
  ], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  animations.set(button, animation);
  animation.finished.then(() => { if (animations.get(button) === animation) animations.delete(button); }, () => {});
}
