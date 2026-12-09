// Template whitespace is removed only from output wells touched by a render.
// Streaming messages, playback clocks and unrelated controls do not rescan a tool.
const SELECTOR = '.tool-output';

function clean(el) {
  if (el.firstElementChild) for (const node of [...el.childNodes]) {
    if (node.nodeType === 3 && !node.nodeValue.trim()) node.remove();
  }
  let first = el.firstChild, last = el.lastChild;
  while (first?.nodeType === 3 && !first.nodeValue.trim()) { first.remove(); first = el.firstChild; }
  while (last?.nodeType === 3 && !last.nodeValue.trim()) { last.remove(); last = el.lastChild; }
  for (const [node, pattern] of [[first, /^\s*\n\s*/], [last, /\s*\n\s*$/]]) {
    if (node?.nodeType !== 3) continue;
    const next = node.nodeValue.replace(pattern, '');
    if (node.nodeValue !== next) node.nodeValue = next;
  }
}

export function observeToolOutputs(root) {
  root.querySelectorAll(SELECTOR).forEach(clean);
  const observer = new MutationObserver(records => {
    const wells = new Set();
    const add = node => {
      if (node.nodeType !== 1 || !root.contains(node)) return;
      if (node.matches(SELECTOR)) wells.add(node);
      node.querySelectorAll(SELECTOR).forEach(el => wells.add(el));
    };
    for (const record of records) {
      const well = record.target.closest?.(SELECTOR);
      if (well && root.contains(well)) wells.add(well);
      record.addedNodes.forEach(add);
    }
    wells.forEach(clean);
  });
  observer.observe(root, { childList: true, subtree: true });
  return observer;
}
