/**
 * Context-aware Ctrl/Cmd+K assistant shortcut, shared by StandardShell and
 * DesktopShell so the two environments cannot drift apart.
 *
 * Mirrors legacy Toolbox: an open playground assistant panel takes it first,
 * then inline notes/messages assistants, then the Assistant tab composer
 * (Standard shell), and otherwise the global mini Assistant.
 */

interface MiniAssistantModule {
  toggleMini: (options?: Record<string, unknown>) => Promise<unknown>;
}

let miniModule: Promise<MiniAssistantModule> | null = null;

/** Loads the mini Assistant wrapper once and reuses the module afterwards. */
export function loadMiniAssistant(): Promise<MiniAssistantModule> {
  if (!miniModule) {
    miniModule = import('../../legacy-toolbox/js/lib/assistant-mini.js')
      .then((m) => ({ toggleMini: m.toggleMini }))
      .catch((err) => {
        // Allow a later press to retry instead of caching the failure.
        miniModule = null;
        throw err;
      });
  }
  return miniModule;
}

/**
 * Warms the mini Assistant chunk during idle time so the first Ctrl/Cmd+K
 * opens instantly instead of waiting on a cold dynamic import.
 */
export function preloadMiniAssistant(): void {
  void loadMiniAssistant().catch(() => {});
}

export interface AssistantShortcutOptions {
  /** True when the Standard shell's Assistant tab is the active surface. */
  assistantTabActive?: boolean;
}

/**
 * Handles Ctrl/Cmd+K (and its Shift variants). Returns true when the event
 * was consumed, so callers can simply return early on a true result.
 */
export function handleAssistantShortcut(
  event: KeyboardEvent,
  target: HTMLElement | null,
  options: AssistantShortcutOptions = {},
): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'k') {
    return false;
  }
  if (document.querySelector('#cpg-assistant-panel')) {
    event.preventDefault();
    window.dispatchEvent(
      new CustomEvent('toolbox:playground-assistant', {
        detail: { mode: event.shiftKey ? 'ask' : 'agent' },
      }),
    );
    return true;
  }
  if (!event.shiftKey && target?.closest?.('.nt')) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('toolbox:notes-ask-assistant'));
    return true;
  }
  if (!event.shiftKey && target?.closest?.('.msg')) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('toolbox:messages-ask-assistant'));
    return true;
  }
  event.preventDefault();
  if (options.assistantTabActive) {
    document
      .querySelector<HTMLTextAreaElement>('.tb-ast-input, .ast-composer textarea, textarea[aria-label*="Assistant" i]')
      ?.focus();
    return true;
  }
  void loadMiniAssistant()
    .then((m) => m.toggleMini())
    .catch(() => {});
  return true;
}
