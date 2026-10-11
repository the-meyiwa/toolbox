// Opaque identifiers, not ordinary prose, links, dates or programming syntax.
export function codeStrings(text) {
  return [...String(text || '').matchAll(/\b[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*\b/g)].filter(({0: value, index}) => {
    if (value.length < 10 || value.length > 160) return false;
    const source = String(text); const before = source.slice(Math.max(0, index - 8), index);
    if (/[\/@.:]$/.test(before) || /^\d/.test(value) || !/[a-z]/i.test(value)) return false;
    const changes = (value.match(/(?=[a-z][A-Z]|[A-Z][a-z])/g) || []).length;
    return changes >= 4 || (/[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value)) ||
      (value.length >= 14 && /[-_]/.test(value) && /(?:^|[-_])[bcdfghjklmnpqrstvwxyz]{4}/i.test(value));
  }).map(m => ({ text: m[0], index: m.index }));
}
const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function codeStringHtml(text) {
  let out = '', at = 0;
  for (const match of codeStrings(text)) { out += escape(String(text).slice(at, match.index)) + `<code class="tb-code-string" title="Copy code">${escape(match.text)}</code>`; at = match.index + match.text.length; }
  return out + escape(String(text || '').slice(at));
}
// Native fields keep their selection, undo and form value. The mirror only paints.
export function mirrorCodeField(field) {
  if (field.dataset.codeMirror) return;
  field.dataset.codeMirror = 'true';
  const doc = field.ownerDocument; const wrap = doc.createElement('div'); wrap.className = 'tb-code-field';
  field.before(wrap); wrap.append(field);
  const mirror = doc.createElement('div'); mirror.className = 'tb-code-mirror'; mirror.setAttribute('aria-hidden','true'); wrap.prepend(mirror);
  const paint = () => { const style = getComputedStyle(field); for (const prop of ['font','lineHeight','letterSpacing','padding','borderWidth','borderStyle','boxSizing','textAlign']) mirror.style[prop] = style[prop]; mirror.innerHTML = codeStringHtml(field.value) + '\n'; mirror.scrollTop = field.scrollTop; };
  field.addEventListener('input', paint); field.addEventListener('scroll', () => mirror.scrollTop = field.scrollTop); paint();
}
// Run at a word boundary in rich editors. Preserve the caret and original characters.
export function styleCodeStrings(root) {
  const doc = root.ownerDocument; const selection = doc.getSelection();
  const code = selection?.anchorNode?.parentElement?.closest('code.tb-code-string');
  if (code && root.contains(code) && selection.isCollapsed && /\s$/.test(code.textContent)) {
    const whitespace = code.textContent.match(/\s+$/)[0]; code.textContent = code.textContent.slice(0,-whitespace.length);
    const tail = doc.createTextNode(whitespace); code.after(tail);
    const range = doc.createRange(); range.setStart(tail,tail.length); range.collapse(true); selection.removeAllRanges(); selection.addRange(range);
  }
  const caret = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const walker = doc.createTreeWalker(root, 4); const nodes = []; let node;
  while ((node = walker.nextNode())) if (!node.parentElement.closest('code, pre, a, button, [data-note-assistant]')) nodes.push(node);
  for (const node of nodes) {
    const matches = codeStrings(node.data); if (!matches.length) continue;
    const fragment = doc.createDocumentFragment(); let at = 0, caretNode, caretOffset;
    const parts = [];
    for (const match of matches) {
      parts.push({ start: at, end: match.index, node: doc.createTextNode(node.data.slice(at, match.index)) });
      const code = doc.createElement('code'); code.className = 'tb-code-string'; code.title = 'Copy code'; code.textContent = match.text;
      parts.push({ start: match.index, end: match.index + match.text.length, node: code }); at = match.index + match.text.length;
    }
    parts.push({ start: at, end: node.length, node: doc.createTextNode(node.data.slice(at)) });
    for (const part of parts) {
      fragment.append(part.node);
      if (caret?.collapsed && caret.startContainer === node && caret.startOffset >= part.start && caret.startOffset <= part.end) { caretNode = part.node.nodeType === 3 ? part.node : part.node.firstChild; caretOffset = caret.startOffset - part.start; }
    }
    node.replaceWith(fragment);
    if (caretNode) { caret.setStart(caretNode, caretOffset); caret.collapse(true); selection.removeAllRanges(); selection.addRange(caret); }
  }
}
