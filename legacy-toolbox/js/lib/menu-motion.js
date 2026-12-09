// One compositor animation owns the exit; keep its last frame until removal.
const closing = new WeakSet();

export function removeMenu(menu) {
  if (!menu || closing.has(menu)) return;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced || typeof menu.animate !== 'function') { menu.remove(); return; }
  closing.add(menu);
  menu.style.pointerEvents = 'none';
  menu.setAttribute('aria-hidden', 'true');
  menu.inert = true;
  // Release the ID immediately so reopening cannot select the departing menu.
  menu.removeAttribute('id');
  const mobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const from = typeof getComputedStyle === 'function' ? getComputedStyle(menu) : { opacity: 1, transform: 'none' };
  const animation = menu.animate([{ opacity: from.opacity, transform: from.transform }, { opacity: 0, transform: mobile ? 'translate3d(0,24px,0)' : from.transform }], { duration: mobile ? 240 : 120, easing: 'cubic-bezier(.32,0,.67,0)', fill: 'forwards' });
  animation.finished.catch(() => {}).finally(() => menu.remove());
}
