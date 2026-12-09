import { shouldInvokeAssistant } from './text-action-policy.js';
import { installMobileShortcutHints } from './mobile-shortcut-hints.js';

/* Assistant and Preferences keyboard shortcuts:
   Ctrl/Cmd+K  everywhere, the small Assistant box over the page, knowing what is open
               (js/lib/assistant-mini.js); pressed again, it closes. Its "Continue in chat"
               opens the full Assistant. On the Assistant page itself it only puts the caret
               in the composer that is already there. Not in Messages, which has the Assistant in the chat:
               there it starts an @assistant question.
   Ctrl/Cmd+Shift+K resumes the last chat with current context; Playground opens Chat mode.
   Ctrl/Cmd+/ opens Preferences. Playground Ctrl/Cmd+K opens its Agent panel.
   Alt+X       the older shortcut, where no editor or dialog wants the key. */
export function installAssistantShortcut() {
  if (window.__toolboxAssistantShortcut) return;
  window.__toolboxAssistantShortcut = true;
  installMobileShortcutHints();
  preloadWhenIdle();
  // Capture: Ctrl/Cmd+K is Toolbox's before any tool's.
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat || event.isComposing) return;
    if (event.code === 'Slash' || event.key === '/') {
      event.preventDefault(); event.stopImmediatePropagation();
      import('./settings-ui.js').then(m => m.openSettings());
      return;
    }
    if (event.code !== 'KeyK' && String(event.key).toLowerCase() !== 'k') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.shiftKey && document.activeElement?.closest('.nt')) { window.dispatchEvent(new CustomEvent('toolbox:notes-ask-assistant')); return; }
    if (document.querySelector('#cpg-assistant-panel')) {
      window.dispatchEvent(new CustomEvent('toolbox:playground-assistant', { detail: { mode: event.shiftKey ? 'ask' : 'agent' } }));
      return;
    }
    // Messages has the Assistant in the chat itself (@assistant): there the shortcut starts
    // a question to it in the chat instead of opening the pop-up.
    if (!event.shiftKey && /^#messaging(?:[/?]|$)/.test(location.hash || '')) {
      window.dispatchEvent(new CustomEvent('toolbox:messages-ask-assistant'));
      return;
    }
    if (!event.shiftKey && (document.activeElement?.closest('.nt') || /^#notes(?:[/?]|$)/.test(location.hash || ''))) {
      window.dispatchEvent(new CustomEvent('toolbox:notes-ask-assistant')); return;
    }
    // The Assistant page already has the full composer on screen. There the shortcut
    // belongs in that textarea, not in a second, smaller copy of the same conversation.
    if (!event.shiftKey && focusAssistantPageComposer()) return;
    toggleWithContext(event.shiftKey);
  }, true);
  // Bubble at window: editors and other tools have first refusal.
  window.addEventListener('keydown', (event) => {
    const blockedOverlay = !!document.querySelector('.custom-dialog-backdrop, .settings-overlay:not([hidden]), #toolbox-context-menu, .sv-modal-backdrop, [aria-modal="true"]:not([hidden])');
    if (!shouldInvokeAssistant(event, { activeElement: document.activeElement, hash: location.hash, blockedOverlay })) return;
    event.preventDefault();
    import('./assistant-popup.js').then(m => m.toggleAssistant());
  });
}

/* On the Assistant page the composer is already on screen, so the shortcut's whole job is to
   put the caret in it. Opening the small pop-up there would stack a second, smaller copy of the
   same conversation on top of itself, which is what it looked like it was doing. True means it
   focused the page composer and the caller should stop. */
function focusAssistantPageComposer() {
  if (document.body?.dataset?.toolId !== 'assistant') return false;
  const inputs = document.querySelectorAll('.ast:not(.is-compact) .ast-input');
  for (const input of inputs) {
    if (input.closest('.asp')) continue;           // the small pop-up, if one is open over the page
    if (input.disabled || input.readOnly || !input.getClientRects().length) continue;
    // A pop-up over the page is exactly the redundant thing being removed: close it, type here.
    if (document.body.classList.contains('has-assistant-popup')) {
      import('./assistant-popup.js').then(m => m.closeAssistant?.()).catch(() => {});
    }
    input.focus();
    const end = input.value.length;
    try { input.setSelectionRange(end, end); } catch { /* not a text selection */ }
    return true;
  }
  return false;
}

/* The Assistant is a large module. For someone signed in, fetch it (and wake the gateway's
   connection) while the browser is idle, so Ctrl/Cmd+K and the first message open at once. */
function preloadWhenIdle() {
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 2500));
  idle(async () => {
    try {
      const { getCurrentUser } = await import('./supabase.js');
      if (!getCurrentUser()) return;
      import('../tools/assistant.js').catch(() => {});
      import('./model-gateway.js').then(m => m.warmGateway()).catch(() => {});
    } catch { /* offline: it loads on first use */ }
  }, { timeout: 6000 });
}

let opening = false;
async function toggleWithContext(resumeLast = false) {
  if (opening) return;
  opening = true;
  try {
    // In the file viewer: its own small box, which knows the open file.
    const viewer = await import('./file-viewer.js');
    if (!resumeLast && viewer.isViewerOpen()) { viewer.askInViewer(); return; }
    const popup = await import('./assistant-popup.js');
    if (resumeLast) {
      // Ctrl/Cmd+Shift+K: back into the last chat, in the full Assistant.
      import('../tools/assistant.js').catch(() => {});
      import('./model-gateway.js').then(m => m.warmGateway()).catch(() => {});
      const { collectContext } = await import('./assistant-context.js');
      const context = await collectContext().catch(() => null);
      await popup.openFullAssistant({ context, send: false, forcePopup: true, resumeLast: true });
      return;
    }
    // Everywhere else: the small box over the page (the full chat is one "Continue in chat" away).
    if (popup.isAssistantOpen()) { popup.closeAssistant(); return; }
    import('./model-gateway.js').then(m => m.warmGateway()).catch(() => {});
    const { toggleMini } = await import('./assistant-mini.js');
    await toggleMini();
  } finally {
    opening = false;
  }
}
