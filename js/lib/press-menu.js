/* One lifecycle for a held item: movement, scrolling, extra fingers and
   cancellation relinquish the gesture; release never also activates it. */
export const PRESS_MENU_TARGETS = '[data-context-target], [data-canvas="true"], [data-tb-file], [data-long-press], [data-tool], a[href^="#"], .ast-conv, .nt-item, .mind-object, [data-map-focus], .mind-link-row, .msx-row[data-msg], .cpg-tree-row, .cal-ev, .cal-block, .finder-context-menu, .fv-dock, .music-dock';
export const NATIVE_EDITING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, .monaco-editor, [data-native-selection]';

export function installPressMenu(root, { resolve, open, delay = 480, onActive = () => {}, fallback = false }) {
  let timer, press, consumed = null, consumeUntil = 0;
  const cancel = () => { clearTimeout(timer); timer = null; if (press) onActive(press.target, false); press = null; };
  const start = e => {
    cancel();
    consumed = null;
    if (e.touches.length !== 1 || e.target.closest?.(NATIVE_EDITING) || (fallback && e.toolboxPressHandled)) return;
    const target = resolve(e.target);
    if (!target) return;
    e.toolboxPressHandled = true;
    const t = e.touches[0];
    press = { target, x: t.clientX, y: t.clientY, fired: false };
    onActive(target, true);
    timer = setTimeout(() => {
      const current = press;
      if (!current || !current.target.isConnected) return cancel();
      current.fired = true;
      onActive(current.target, false);
      if (open(current.target, current.x, current.y) === false) { current.fired = false; return; }
      consumed = current.target; consumeUntil = performance.now() + 1500;
    }, delay);
  };
  const move = e => {
    const t = e.touches[0];
    if (press && (e.touches.length !== 1 || !t || Math.hypot(t.clientX - press.x, t.clientY - press.y) > 10) && !press.fired) cancel();
  };
  // A sheet takes pointer capture and prevents native touch scrolling once it
  // starts dragging. Cancel its held-menu timer on that pointer path too;
  // waiting only for touchmove can open a menu after the drag was cancelled.
  const pointerMove = e => {
    if (press && e.pointerType === 'touch' && (e.target.closest?.('[data-sheet-dragging]') || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10)) cancel();
  };
  const end = e => { const fired = press?.fired; cancel(); if (fired) { consumeUntil = performance.now() + 350; if (e.cancelable) e.preventDefault(); } };
  const click = e => {
    if (!consumed || performance.now() > consumeUntil) return;
    const target = consumed; consumed = null;
    if (target === e.target || target.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const scroll = () => { if (!press?.fired) cancel(); };
  const cancelled = () => { cancel(); consumed = null; };
  root.addEventListener('touchstart', start, { passive: true });
  root.addEventListener('touchmove', move, { passive: true });
  root.addEventListener('pointermove', pointerMove, { passive: true });
  root.addEventListener('touchend', end, { passive: false });
  root.addEventListener('touchcancel', cancelled, { passive: true });
  root.addEventListener('click', click, true);
  root.addEventListener('scroll', scroll, true);
  return () => {
    cancel(); consumed = null;
    root.removeEventListener('touchstart', start);
    root.removeEventListener('touchmove', move);
    root.removeEventListener('pointermove', pointerMove);
    root.removeEventListener('touchend', end);
    root.removeEventListener('touchcancel', cancelled);
    root.removeEventListener('click', click, true);
    root.removeEventListener('scroll', scroll, true);
  };
}
