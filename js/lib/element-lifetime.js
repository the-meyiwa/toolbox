// One observer releases element-owned external resources after actual removal.
// Moving a node within the document (player docking, morphing) retains its resources.
const owners = new WeakMap();
let observer = null, count = 0;
function dispose(node) {
  const callbacks = owners.get(node);
  if (!callbacks || node.isConnected) return;
  owners.delete(node); node.removeAttribute('data-tb-resource'); count--;
  for (const callback of callbacks) { try { callback(); } catch { /* release the other resources too */ } }
  callbacks.clear();
}
export function ownElementResource(element, release) {
  let callbacks = owners.get(element);
  if (!callbacks) { callbacks = new Set(); owners.set(element, callbacks); element.setAttribute('data-tb-resource', ''); count++; }
  callbacks.add(release);
  if (!observer && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.removedNodes) {
        if (node.nodeType !== 1 || node.isConnected) continue;
        dispose(node);
        node.querySelectorAll('[data-tb-resource]').forEach(dispose);
      }
      if (!count) { observer.disconnect(); observer = null; }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  return () => { if (callbacks.delete(release)) release(); };
}
