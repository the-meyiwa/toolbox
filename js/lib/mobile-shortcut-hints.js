/** Hide desktop keyboard annotations while retaining accessible action names. */
export function withoutShortcutHint(text) {
  return String(text).replace(/\s*\([^)]*(?:Ctrl|Cmd|⌘|⌃|Shift\+|Alt\+)[^)]*\)/gi, '').replace(/\s*\((?:Esc(?:ape)?|Enter|Return|Space|Backspace|Del(?:ete)?|F\d{1,2})\)/gi, '').replace(/\s*\b(?:Ctrl|Cmd|Control|Command)(?:\s*[+/]\s*(?:Shift|Alt|Cmd))?\s*\+\s*\S+/gi, '').trim();
}
export function installMobileShortcutHints() {
  const media = matchMedia('(max-width: 768px)');
  const originals = new Map();
  const pending = new Set();
  const selector = '[title],[aria-label],input[placeholder],textarea[placeholder]';
  let queued = false;
  let disposed = false;
  const collect = root => {
    if (root.nodeType !== 1 && root !== document) return;
    if (root.matches?.(selector)) pending.add(root);
    root.querySelectorAll(selector).forEach(element => pending.add(element));
  };
  const paint = () => {
    queued = false;
    if (disposed) return;
    if (!media.matches) {
      for (const [element, attrs] of originals) for (const [name, value] of attrs) element.setAttribute(name, value);
      originals.clear();
      pending.clear();
      return;
    }
    for (const element of pending) {
      if (!element.isConnected) continue;
      for (const name of ['title','aria-label','placeholder']) {
        const value = element.getAttribute(name);
        if (!value) { originals.get(element)?.delete(name); continue; }
        const clean = withoutShortcutHint(value);
        if (clean === value) {
          const original = originals.get(element)?.get(name);
          if (original && withoutShortcutHint(original) !== value) originals.get(element).delete(name);
          continue;
        }
        if (!originals.has(element)) originals.set(element, new Map());
        originals.get(element).set(name, value);
        element.setAttribute(name, clean);
      }
    }
    pending.clear();
    for (const element of originals.keys()) if (!element.isConnected) originals.delete(element);
  };
  const schedule = () => { if (!queued) { queued = true; queueMicrotask(paint); } };
  const observer = new MutationObserver(records => {
    if (!media.matches) return;
    for (const record of records) {
      if (record.type === 'attributes') pending.add(record.target);
      else for (const node of record.addedNodes) collect(node);
    }
    if (pending.size) schedule();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title','aria-label','placeholder'] });
  const changed = () => { if (media.matches) collect(document); schedule(); };
  media.addEventListener('change', changed);
  collect(document);
  paint();
  return () => { disposed = true; pending.clear(); originals.clear(); observer.disconnect(); media.removeEventListener('change', changed); };
}
