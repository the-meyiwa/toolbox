import { pushBack } from './back-stack.js';
import { viewportBounds } from './viewport.js';
import { installSheetDismiss } from './sheet-dismiss.js';
/* ============================================================
   TOOLBOX — Accessible Custom Dialog System
   Replaces browser-native alert(), confirm(), and prompt()
   with fully themed, keyboard accessible modal dialogs.
   ============================================================ */

let activeDialog = null;

/**
 * Core dialog display function
 * @param {Object} options
 * @param {string} [options.title] - Dialog header title
 * @param {string} options.message - Body message/prompt
 * @param {'alert'|'confirm'|'prompt'} [options.type='alert'] - Type of dialog
 * @param {string} [options.confirmText] - Label for primary button
 * @param {string} [options.cancelText] - Label for cancel button
 * @param {boolean} [options.destructive=false] - If true, highlights confirm as danger action
 * @param {string} [options.defaultValue=''] - Default value for prompt input
 * @param {string} [options.placeholder=''] - Placeholder for prompt input
 * @returns {Promise<boolean|string|null>}
 */
export function showDialog(options = {}) {
  const {
    title = (options.type === 'confirm' ? 'Confirm Action' : (options.type === 'prompt' ? 'Input Required' : 'Toolbox')),
    message = '',
    type = 'alert',
    confirmText = (type === 'confirm' ? (options.destructive ? 'Delete' : 'Confirm') : (type === 'prompt' ? 'OK' : 'OK')),
    cancelText = 'Cancel',
    destructive = false,
    defaultValue = '',
    placeholder = '',
    multiline = false,
    choices = null
  } = options;

  if (activeDialog) {
    activeDialog.close(null);
  }

  const returnFocus = document.activeElement;

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'custom-dialog-backdrop';
    backdrop.setAttribute('role', 'presentation');

    const dialogId = 'tb-dialog-' + Date.now();
    const titleId = dialogId + '-title';
    const descId = dialogId + '-desc';

    backdrop.innerHTML = `
      <div class="custom-dialog-window ${destructive ? 'is-destructive' : ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" aria-describedby="${descId}">
        <div class="custom-dialog-header">
          <h3 id="${titleId}" class="custom-dialog-title">${escapeHtml(title)}</h3>
        </div>
        <div id="${descId}" class="custom-dialog-body">
          <p class="custom-dialog-message">${escapeHtml(message)}</p>
          ${type === 'choose' ? `
            <div class="custom-dialog-choices" role="group">
              ${choices.map((c) => `<button type="button" class="custom-dialog-choice" data-choice="${escapeHtml(c.id)}">${c.icon || ''}<span><strong>${escapeHtml(c.label)}</strong>${c.hint ? `<small>${escapeHtml(c.hint)}</small>` : ''}</span></button>`).join('')}
            </div>
          ` : ''}
          ${type === 'prompt' ? `
            <div class="custom-dialog-input-wrap">
              ${choices ? `<select class="custom-dialog-input tool-input" aria-label="${escapeHtml(title)}">${choices.map(choice => `<option value="${escapeHtml(choice.value)}" ${choice.value === defaultValue ? 'selected' : ''}>${escapeHtml(choice.label)}</option>`).join('')}</select>` : multiline ? `<textarea class="custom-dialog-input tool-input" rows="8" placeholder="${escapeHtml(placeholder)}">${escapeHtml(defaultValue)}</textarea>` : `<input type="text" class="custom-dialog-input tool-input" value="${escapeHtml(defaultValue)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false">`}
            </div>
          ` : ''}
        </div>
        <div class="custom-dialog-footer">
          ${type !== 'alert' ? `
            <button type="button" class="btn btn-secondary custom-dialog-btn custom-dialog-cancel">${escapeHtml(cancelText)}</button>
          ` : ''}
          ${type === 'choose' ? '' : `<button type="button" class="btn ${destructive ? 'btn-danger' : 'btn-primary'} custom-dialog-btn custom-dialog-confirm">${escapeHtml(confirmText)}</button>`}
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const dialogWindow = backdrop.querySelector('.custom-dialog-window');
    const inputEl = backdrop.querySelector('.custom-dialog-input');
    const confirmBtn = backdrop.querySelector('.custom-dialog-confirm');
    const cancelBtn = backdrop.querySelector('.custom-dialog-cancel');
    const viewport = window.visualViewport;
    const fitViewport = () => { const bounds = viewportBounds(); backdrop.style.top = `${bounds.top}px`; backdrop.style.height = `${bounds.height}px`; };
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);

    // Trigger open animation
    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
    });

    let offBack = null;
    let settled = false;
    const close = (result) => {
      if (settled) return;
      settled = true;
      offBack?.(); offBack = null;
      window.removeEventListener('keydown', onKeyDown, true);
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      backdrop.classList.remove('is-open');
      backdrop.classList.add('is-closing');
      setTimeout(() => {
        backdrop.remove();
        if (activeDialog?.backdrop === backdrop) {
          activeDialog = null;
        }
        if (!activeDialog && returnFocus?.isConnected && typeof returnFocus.focus === 'function') {
          try { returnFocus.focus({ preventScroll: true }); } catch {}
        }
        resolve(result);
      }, 160);
    };

    activeDialog = { backdrop, close };
    const offSwipe = installSheetDismiss(dialogWindow, { handles: '.custom-dialog-header', dismiss: () => close(type === 'prompt' || type === 'choose' ? null : type === 'alert' ? true : false) });
    new MutationObserver((_, observer) => { if (!backdrop.isConnected) { offSwipe(); observer.disconnect(); } }).observe(document.body, { childList: true });
    // Back (the phone's button or gesture) answers the dialog the way Escape does: Cancel.
    offBack = pushBack(() => { offBack = null; close(type === 'prompt' || type === 'choose' ? null : type === 'alert' ? true : false); });

    // Focus management
    if (type === 'prompt' && inputEl) {
      inputEl.focus();
      inputEl.select?.();
    } else if (type === 'choose') {
      backdrop.querySelector('.custom-dialog-choice')?.focus();
    } else if (destructive && cancelBtn) {
      cancelBtn.focus(); // Default to cancel for destructive actions
    } else if (confirmBtn) {
      confirmBtn.focus();
    }

    // Keyboard handlers (Escape, Enter, Tab focus trap)
    const onKeyDown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(type === 'prompt' || type === 'choose' ? null : false);
        return;
      }

      if (type === 'choose' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const list = [...backdrop.querySelectorAll('.custom-dialog-choice')];
        const at = list.indexOf(document.activeElement);
        e.preventDefault();
        list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
        return;
      }

      if (e.key === 'Enter') {
        if (e.target && e.target.tagName === 'TEXTAREA') return;
        // A focused button owns Enter, including Cancel in destructive dialogs.
        const button = e.target?.closest?.('button');
        if (button && dialogWindow.contains(button)) {
          e.preventDefault();
          e.stopPropagation();
          button.click();
          return;
        }
        // A choice answers with itself; Enter elsewhere (Cancel) is left to the button.
        if (type === 'choose') return;
        e.preventDefault();
        e.stopPropagation();
        if (type === 'prompt') {
          close(inputEl ? inputEl.value : '');
        } else {
          close(true);
        }
        return;
      }

      if (e.key === 'Tab') {
        const focusable = dialogWindow.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    // Button click handlers
    confirmBtn?.addEventListener('click', () => {
      if (type === 'prompt') {
        close(inputEl ? inputEl.value : '');
      } else {
        close(true);
      }
    });

    backdrop.querySelectorAll('.custom-dialog-choice').forEach((btn) => btn.addEventListener('click', () => close(btn.dataset.choice)));

    cancelBtn?.addEventListener('click', () => {
      close(type === 'prompt' || type === 'choose' ? null : false);
    });

    // Backdrop click dismisses non-destructive
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        close(type === 'prompt' || type === 'choose' ? null : false);
      }
    });
  });
}

/** Asks which of several things to do; resolves with the chosen id, or null for Cancel. */
export function tbChoose(message, { title = 'Toolbox', choices = [], cancelText = 'Cancel' } = {}) {
  return showDialog({ title, message, type: 'choose', choices, cancelText });
}

export function tbAlert(message, title = 'Toolbox') {
  return showDialog({ title, message, type: 'alert' });
}

export function tbConfirm(message, options = {}) {
  const {
    title = 'Confirm Action',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    destructive = false
  } = (typeof options === 'string' ? { title: options } : options);

  return showDialog({
    title,
    message,
    type: 'confirm',
    confirmText,
    cancelText,
    destructive
  });
}

export function tbPrompt(message, defaultValue = '', options = {}) {
  const {
    title = 'Input Required',
    confirmText = 'OK',
    cancelText = 'Cancel',
    placeholder = ''
  } = (typeof options === 'string' ? { title: options } : options);

  return showDialog({
    title,
    message,
    type: 'prompt',
    defaultValue,
    placeholder,
    confirmText,
    cancelText
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Global exposure & fallback override
if (typeof window !== 'undefined') {
  window.tbAlert = tbAlert;
  window.tbConfirm = tbConfirm;
  window.tbPrompt = tbPrompt;
  window.showToolboxDialog = showDialog;

  // Safe window.alert override to native styled alert
  window.alert = (msg) => {
    tbAlert(String(msg));
  };
}
