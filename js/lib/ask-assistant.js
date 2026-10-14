/* ============================================================
   "Ask Assistant": hand a file (and an optional question) to the
   Assistant pop-up. The Assistant attaches it to a fresh message and
   leaves the question in the composer for the person to send.
   ============================================================ */

import { openAssistant } from './assistant-popup.js';
import { icon } from './icons.js';

/**
 * @param {{ name: string, blob?: Blob, text?: string, type?: string, prompt?: string }} item
 */
export function askAssistant({ name, blob, text, type, prompt = '' }) {
  const body = blob || new Blob([text ?? ''], { type: type || 'text/plain' });
  const file = new File([body], name || 'file', { type: type || body.type || 'application/octet-stream' });
  // Opens over the current page; signed out, the pop-up shows the sign-in screen.
  openAssistant({ artifact: { from: 'ask-assistant', name: file.name, file, prompt } });
}

export const ASK_ICON = icon('assistant', { size: 16 });
