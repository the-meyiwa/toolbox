import { renderMarkdown, handleMarkdownClick } from './assistant/markdown.js';
import { icon } from './icons.js';
import { installSheetDismiss } from './sheet-dismiss.js';

export function openAutomationResponse(notification) {
  document.querySelector('.automation-response')?.close();
  const dialog = document.createElement('dialog');
  dialog.className = 'automation-response';
  dialog.setAttribute('aria-labelledby', 'automation-response-title');
  dialog.innerHTML = `<header><div><h2 id="automation-response-title"></h2><p class="automation-response-meta"></p></div><button type="button" class="btn-icon" aria-label="Close automation response">${icon('x')}</button></header><div class="automation-response-body"></div>`;
  dialog.querySelector('h2').textContent = notification.title;
  dialog.querySelector('.automation-response-meta').textContent = notification.data?.automationName || 'Automation response';
  const body = dialog.querySelector('.automation-response-body');
  body.innerHTML = renderMarkdown(notification.data?.response || notification.message || '').html;
  if (!notification.data?.response) {
    const note = document.createElement('p');
    note.className = 'automation-response-note';
    note.textContent = 'This older notification retained only a preview. Future runs retain the full response.';
    body.prepend(note);
  }
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('[aria-label="Close automation response"]')) dialog.close();
    else handleMarkdownClick(event);
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  const offSwipe = installSheetDismiss(dialog, { handles: 'header', dismiss: () => dialog.close() });
  dialog.addEventListener('close', offSwipe, { once: true });
}
