/** Hide desktop keyboard annotations while retaining accessible action names. */
export function withoutShortcutHint(text) {
  return String(text).replace(/\s*\([^)]*(?:Ctrl|Cmd|⌘|⌃|Shift\+|Alt\+)[^)]*\)/gi, '').replace(/\s*\((?:Esc(?:ape)?|Enter|Return|Space|Backspace|Del(?:ete)?|F\d{1,2})\)/gi, '').replace(/\s*\b(?:Ctrl|Cmd|Control|Command)(?:\s*[+/]\s*(?:Shift|Alt|Cmd))?\s*\+\s*\S+/gi, '').trim();
}
export function installMobileShortcutHints() {
  const media = matchMedia('(max-width: 768px)');
  const originals = new Map();
  let queued = false;
  const paint = () => {
    queued = false;
    if (!media.matches) {
      for (const [element, attrs] of originals) for (const [name, value] of attrs) element.setAttribute(name, value);
      originals.clear();
      return;
    }
    for (const element of document.querySelectorAll('[title],[aria-label],input[placeholder],textarea[placeholder]')) {
      for (const name of ['title','aria-label','placeholder']) {
        const value = element.getAttribute(name);
        if (!value) continue;
        const clean = withoutShortcutHint(value);
        if (clean === value) continue;
        if (!originals.has(element)) originals.set(element, new Map());
        originals.get(element).set(name, value);
        element.setAttribute(name, clean);
      }
    }
    for (const element of originals.keys()) if (!element.isConnected) originals.delete(element);
  };
  const schedule = () => { if (!queued) { queued = true; queueMicrotask(paint); } };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title','aria-label','placeholder'] });
  media.addEventListener('change', schedule);
  paint();
  return () => { observer.disconnect(); media.removeEventListener('change', schedule); };
}
