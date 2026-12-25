import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleAssistantShortcut } from '@shell/assistant-shortcut';

describe('shared Ctrl/Cmd+K assistant shortcut', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ignores keys without the Ctrl/Cmd modifier', () => {
    const event = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true });
    expect(handleAssistantShortcut(event, null)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('routes Ctrl+K on a notes surface to the notes assistant', () => {
    const notes = document.createElement('div');
    notes.className = 'nt';
    document.body.appendChild(notes);

    const listener = vi.fn();
    window.addEventListener('toolbox:notes-ask-assistant', listener);
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });

    expect(handleAssistantShortcut(event, notes)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);

    window.removeEventListener('toolbox:notes-ask-assistant', listener);
  });

  it('gives an open playground assistant panel priority with Shift mode', () => {
    const panel = document.createElement('div');
    panel.id = 'cpg-assistant-panel';
    document.body.appendChild(panel);

    const listener = vi.fn();
    window.addEventListener('toolbox:playground-assistant', listener);
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });

    expect(handleAssistantShortcut(event, null)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    const detail = listener.mock.calls[0]?.[0]?.detail as { mode?: string } | undefined;
    expect(detail?.mode).toBe('ask');

    window.removeEventListener('toolbox:playground-assistant', listener);
  });

  it('focuses the Assistant tab composer instead of the mini Assistant when that tab is active', () => {
    const composer = document.createElement('textarea');
    composer.className = 'tb-ast-input';
    document.body.appendChild(composer);

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
    expect(handleAssistantShortcut(event, null, { assistantTabActive: true })).toBe(true);
    expect(document.activeElement).toBe(composer);
  });
});
