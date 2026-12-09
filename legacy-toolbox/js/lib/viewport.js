/* Shared bounds for floating UI and the keyboard-sized mobile workspace.
   Pinch zoom keeps the document layout; only the on-screen keyboard shrinks it. */
export function viewportBounds(win = window) {
  const v = win.visualViewport;
  return { left: v?.offsetLeft || 0, top: v?.offsetTop || 0, width: v?.width || win.innerWidth, height: v?.height || win.innerHeight };
}

export function installViewportSize() {
  const root = document.documentElement;
  let frame = null, keyboardOpen = false, rootPosition = null;
  const properties = new Map();
  const property = (name, value) => { if (properties.get(name) === value) return; properties.set(name, value); value == null ? root.style.removeProperty(name) : root.style.setProperty(name, value); };
  const paint = () => {
    frame = null;
    const viewport = window.visualViewport;
    const editing = document.activeElement?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])');
    const unzoomed = !!viewport && Math.abs(viewport.scale - 1) < .05;
    const layoutHeight = Math.max(window.innerHeight, root.clientHeight || 0);
    // Retain the keyboard geometry through blur until the visible viewport actually returns.
    // Pinch zoom never becomes a keyboard-sized app layout.
    const keyboard = !!viewport && unzoomed && (!!editing || keyboardOpen) && layoutHeight - viewport.height > Math.max(100, layoutHeight * .18);
    property('--app-height', keyboard ? `${Math.round(viewport.height)}px` : null);
    property('--app-top', keyboard ? `${Math.max(0, Math.round(viewport.offsetTop || 0))}px` : null);
    property('--keyboard-inset', keyboard ? `${Math.max(0, Math.round(layoutHeight - viewport.height - (viewport.offsetTop || 0)))}px` : null);
    root.classList.toggle('tb-keyboard-open', keyboard);
    if (keyboardOpen && !keyboard && unzoomed && !editing && rootPosition && document.body.classList.contains('in-tool')) {
      window.scrollTo({ left: rootPosition.x, top: rootPosition.y, behavior: 'instant' });
      rootPosition = null;
    }
    keyboardOpen = keyboard;
  };
  const schedule = () => { if (frame == null) frame = requestAnimationFrame(paint); };
  const focus = event => { if (event.target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])') && !keyboardOpen && !rootPosition) rootPosition = { x: window.scrollX, y: window.scrollY }; schedule(); };
  document.addEventListener('focusin', focus, { passive: true });
  const events = [[window, 'resize'], [window, 'orientationchange'], [window, 'pageshow'], [window.visualViewport, 'resize'], [window.visualViewport, 'scroll'], [document, 'focusout']];
  events.forEach(([target, type]) => target?.addEventListener(type, schedule, { passive: true }));
  paint();
  return () => { document.removeEventListener('focusin', focus); events.forEach(([target, type]) => target?.removeEventListener(type, schedule)); if (frame != null) cancelAnimationFrame(frame); for (const name of properties.keys()) root.style.removeProperty(name); properties.clear(); rootPosition = null; root.classList.remove('tb-keyboard-open'); };
}
