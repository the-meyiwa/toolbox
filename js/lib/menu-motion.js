// Menus leave with a quick fade: opacity only, nothing moves.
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
  const animation = menu.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 70, easing: 'linear', fill: 'forwards' });
  animation.finished.catch(() => {}).finally(() => menu.remove());
}
