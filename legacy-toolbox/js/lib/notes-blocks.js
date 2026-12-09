import { openContextMenu, closeContextMenu } from './context-menu.js';
import { styleCodeStrings } from './code-strings.js';
import { askNoteAssistant } from './notes-assistant.js';

export function installNoteBlocks({ body, runCommand, changed, currentNote, applyAnswer, notebookCommand }) {
  const listeners = []; const on = (host, event, fn) => { host.addEventListener(event, fn); listeners.push(() => host.removeEventListener(event, fn)); };
  let active = null, request = null;
  const dismiss = () => { request?.abort(); request = null; active?.remove(); active = null; };
  const observer = new MutationObserver(() => { if (active && !body.contains(active)) dismiss(); });
  observer.observe(body, { childList: true, subtree: true });
  const contains = () => body.contains(body.ownerDocument.getSelection()?.anchorNode);
  function mention({ detail } = {}) {
    if (body.contentEditable === 'false' || body.closest('[hidden]')) return;
    const focusedNote = document.activeElement?.closest('.nt');
    if (focusedNote && focusedNote !== body.closest('.nt')) return;
    const existing = active?.querySelector('.nt-assistant-query');
    if (existing && body.contains(existing)) {
      if (active.dataset.result != null) { delete active.dataset.result; active.querySelectorAll('button,.nt-assistant-draft').forEach(n => n.remove()); existing.contentEditable = 'true'; existing.textContent = ''; }
      existing.focus(); return;
    }
    const selection = getSelection(), hadCaret = selection.rangeCount && contains();
    let range = hadCaret ? selection.getRangeAt(0).cloneRange() : document.createRange();
    if (!hadCaret) { range.selectNodeContents(body); range.collapse(false); }
    body.focus();
    const code = selection.anchorNode?.parentElement?.closest('pre,summary') || selection.anchorNode?.parentElement?.closest('code');
    if (code && range.collapsed) { range.setStartAfter(code); range.collapse(true); }
    range.collapse(false);
    const wrapper = document.createElement('span'); wrapper.dataset.noteAssistant = ''; wrapper.contentEditable = 'false';
    const chip = document.createElement('span'); chip.className = 'nt-assistant-tag'; chip.contentEditable = 'false'; chip.textContent = '@assistant';
    const query = document.createElement('span'); query.className = 'nt-assistant-query'; query.contentEditable = 'true'; query.setAttribute('role', 'textbox'); query.setAttribute('aria-label', 'Ask Assistant in this note');
    query.textContent = detail?.text || ''; wrapper.append(chip, document.createTextNode(' '), query); range.insertNode(wrapper); active = wrapper;
    range.selectNodeContents(query); range.collapse(false); selection.removeAllRanges(); selection.addRange(range); query.focus(); changed();
  }
  on(window, 'toolbox:notes-ask-assistant', mention);
  on(body, 'focusout', () => { styleCodeStrings(body); });
  on(document, 'pointerdown', event => { if (active && !active.contains(event.target) && !request && !active.dataset.result) dismiss(); });
  on(body, 'focusout', event => { if (active?.contains(event.target)) queueMicrotask(() => { if (active && !active.contains(document.activeElement) && !request && !active.dataset.result) dismiss(); }); });
  on(body, 'keydown', event => {
    const query = event.target.closest('.nt-assistant-query');
    if (query && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); dismiss(); body.focus(); return; }
    if (query && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault(); event.stopImmediatePropagation(); const prompt = query.textContent.trim(); if (!prompt || request) return;
      const note = currentNote(), wrapper = active, controller = new AbortController(); request = controller;
      wrapper.querySelector('.nt-assistant-error')?.remove();
      query.contentEditable = 'false'; query.textContent = 'Thinking about your note…'; wrapper.setAttribute('aria-busy', 'true');
      askNoteAssistant(prompt, note, controller.signal).then(answer => {
        if (controller.signal.aborted || active !== wrapper || currentNote().id !== note.id) return;
        wrapper.dataset.result = ''; query.textContent = answer.message;
        if (answer.body != null && ['edit','create'].includes(answer.action)) {
          const preview = document.createElement('span'); preview.className = 'nt-assistant-draft'; preview.textContent = answer.body; wrapper.append(preview);
          const apply = document.createElement('button'); apply.type = 'button'; apply.textContent = answer.action === 'create' ? 'Create note' : 'Apply to note';
          answer.requestId = globalThis.crypto?.randomUUID?.() || `note-assistant-${Date.now()}`;
          apply.onclick = async () => { if (apply.disabled) return; apply.disabled = true; try { await applyAnswer(answer, note); dismiss(); } catch (error) { query.textContent = error.message; apply.disabled = false; } }; wrapper.append(apply);
        }
        const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Dismiss'; close.onclick = dismiss; wrapper.append(close);
      }).catch(error => {
        if (!controller.signal.aborted && active === wrapper) { query.contentEditable = 'true'; query.textContent = prompt; query.dataset.error = error.message; query.title = error.message; const message = document.createElement('span'); message.className = 'nt-assistant-error'; message.textContent = error.message; wrapper.querySelector('.nt-assistant-error')?.remove(); wrapper.append(message); }
      }).finally(() => { if (request === controller) request = null; wrapper.removeAttribute('aria-busy'); });
    }
  });
  const commands = [['Text','p'],['Heading 1','h1'],['Heading 2','h2'],['Heading 3','h3'],['Bulleted list','ul'],['Numbered list','ol'],['Checklist','check'],['Reminder','reminder'],['Progress Bar','progress'],['Quote','quote'],['Code block','pre'],['Divider','hr'],['Toggle section','toggle'],['Heading outline','outline'],['Assistant','assistant']];
  function command(cmd) {
    if (cmd === 'reminder' || cmd === 'progress') { notebookCommand?.(cmd); return; }
    if (cmd === 'assistant') return mention();
    if (cmd === 'outline') {
      const headings = [...body.querySelectorAll('h1,h2,h3')]; const rect = body.getBoundingClientRect();
      openContextMenu({ x: rect.left + 12, y: Math.max(60, rect.top), label: 'Heading outline', items: headings.length ? headings.map(h => ({ label: h.textContent || 'Untitled heading', action: () => { h.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}); } })) : [{ label: 'Add a heading to start an outline', disabled: true }] }); return;
    }
    if (cmd === 'toggle') {
      const selection = getSelection(); const block = selection.anchorNode?.parentElement?.closest('p,h1,h2,h3');
      const toggle = document.createElement('details'); toggle.open = true; const summary = document.createElement('summary'); summary.textContent = block?.textContent || 'Toggle section';
      const paragraph = document.createElement('p'); paragraph.innerHTML = '<br>'; toggle.append(summary, paragraph);
      if (block && body.contains(block)) block.replaceWith(toggle); else body.append(toggle);
      const range = document.createRange(); range.selectNodeContents(paragraph); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); body.focus(); changed(); return;
    }
    runCommand(cmd); changed();
  }
  on(body, 'input', event => {
    if (event.isComposing || event.target.closest('.nt-assistant-query')) return;
    const selection = getSelection(); const node = selection.anchorNode;
    if (node?.nodeType === 3 && !node.parentElement.closest('code,pre,[data-note-assistant]')) {
      const prefix = node.data.slice(0, selection.anchorOffset);
      const at = prefix.match(/(^|\s)@(\w*)$/);
      if (at && 'assistant'.startsWith(at[2].toLowerCase()) && at[2].toLowerCase() !== 'assistant') {
        const range = selection.getRangeAt(0).cloneRange(); range.setStart(node, selection.anchorOffset - at[2].length - 1);
        const rect = range.getBoundingClientRect(); closeContextMenu({ instant: true });
        openContextMenu({ x: rect.left, y: rect.bottom + 4, label: 'Mention', focusFirst: false, items: [{ label: 'Assistant', action: () => { body.focus(); selection.removeAllRanges(); selection.addRange(range); range.deleteContents(); mention(); } }] }); return;
      }
      if (document.getElementById('toolbox-context-menu')?.getAttribute('aria-label') === 'Mention') closeContextMenu({ instant: true });
      if (/(^|\s)@assistant$/.test(prefix)) {
        closeContextMenu({ instant: true }); const range = selection.getRangeAt(0); range.setStart(node, selection.anchorOffset - 10); range.deleteContents(); mention(); return;
      }
    }
    if (event.inputType === 'insertFromPaste' || /\s|[.,;!?]/.test(event.data || '')) { styleCodeStrings(body); changed(); }
    const block = node?.parentElement?.closest('p'); const text = block?.textContent || '';
    if (!/^\/[a-z0-9 ]*$/i.test(text) || block.parentElement !== body) return;
    const query = text.slice(1).toLowerCase(); const range = selection.getRangeAt(0).cloneRange(); const rect = block.getBoundingClientRect();
    const matches = commands.filter(([label]) => label.toLowerCase().includes(query)); if (!matches.length) { closeContextMenu(); return; }
    closeContextMenu({ instant: true });
    openContextMenu({ x: rect.left, y: rect.bottom + 4, label: 'Note blocks', focusFirst: false, items: matches.map(([label,cmd]) => ({ label, action: () => { body.focus(); selection.removeAllRanges(); selection.addRange(range); block.textContent = ''; range.selectNodeContents(block); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); command(cmd); } })) });
  });
  return { command, dispose: () => { dismiss(); observer.disconnect(); listeners.forEach(fn => fn()); } };
}
