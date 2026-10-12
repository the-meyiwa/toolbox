/* Shared bounds for floating UI and the keyboard-sized mobile workspace.
   Pinch zoom keeps the document layout; only the on-screen keyboard shrinks it. */
export function viewportBounds(win = window) {
  const v = win.visualViewport;
  return { left: v?.offsetLeft || 0, top: v?.offsetTop || 0, width: v?.width || win.innerWidth, height: v?.height || win.innerHeight };
}

export function installViewportSize() {
  const root = document.documentElement;
  let frame = null;
  const paint = () => {
    frame = null;
    const viewport = window.visualViewport;
    const editing = document.activeElement?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])');
    const keyboard = !!editing && !!viewport && Math.abs(viewport.scale - 1) < .05 && window.innerHeight - viewport.height > 80;
    if (keyboard) root.style.setProperty('--app-height', `${Math.round(viewport.height)}px`);
    else root.style.removeProperty('--app-height');
    root.classList.toggle('tb-keyboard-open', keyboard);
  };
  const schedule = () => { if (frame == null) frame = requestAnimationFrame(paint); };
  const events = [[window, 'resize'], [window.visualViewport, 'resize'], [window.visualViewport, 'scroll'], [document, 'focusin'], [document, 'focusout']];
  events.forEach(([target, type]) => target?.addEventListener(type, schedule, { passive: true }));
  paint();
  return () => { events.forEach(([target, type]) => target?.removeEventListener(type, schedule)); if (frame != null) cancelAnimationFrame(frame); root.style.removeProperty('--app-height'); root.classList.remove('tb-keyboard-open'); };
}
