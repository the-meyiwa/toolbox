import { broadcastIconSvg } from './broadcast-icons.js';
import { installSheetDismiss } from './sheet-dismiss.js';
import { tbAlert } from './dialog.js';
/* ============================================================
   TOOLBOX — Header Dropdown Menu & Quick Action Hub
   Provides access to Themes, Browser Storage, Preferences, and Credits.
   ============================================================ */

const openSettings = (...args) => import('./settings-ui.js').then((m) => m.openSettings(...args));
const closeSettings = () => import('./settings-ui.js').then((m) => m.closeSettings());
import { openStorageModal } from './storage-ui.js';
import { getSettings, updateSettings, exportSettings, importSettings } from './settings.js';
import { getCurrentUser, syncProfileFromCloud } from './supabase.js';
import { avatarSrcOf } from './profile-pictures.js';
import { NotificationEngine, safeNotificationLink, prepareNotificationSound } from './notifications.js';
import { sendMessage } from './messaging-service.js';

let menuEl = null;
let isMenuOpen = false;
let prefModalEl = null;

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function createPreferencesModal() {
  if (prefModalEl) return prefModalEl;

  prefModalEl = document.createElement('div');
  prefModalEl.id = 'preferences-modal';
  prefModalEl.className = 'settings-modal-backdrop';
  prefModalEl.setAttribute('role', 'dialog');
  prefModalEl.setAttribute('aria-modal', 'true');
  prefModalEl.setAttribute('aria-labelledby', 'pref-modal-title');
  prefModalEl.style.display = 'none';

  prefModalEl.innerHTML = `
    <div class="settings-modal-window" style="max-width: 580px;">
      <div class="sheet-drag-handle" aria-hidden="true"></div>
      <div class="settings-modal-header">
        <div class="settings-title-wrap">
          <div class="settings-title-icon" style="background:var(--black); color:var(--white);">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          </div>
          <div>
            <h2 id="pref-modal-title" class="settings-modal-title">General Preferences</h2>
            <p class="settings-modal-subtitle">Configure workflow and editor preferences.</p>
          </div>
        </div>
        <button type="button" class="settings-modal-close" id="close-pref" aria-label="Close Preferences">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="settings-modal-body" id="pref-modal-body">
        <!-- Rendered dynamically -->
      </div>
    </div>
  `;

  document.body.appendChild(prefModalEl);

  prefModalEl.querySelector('#close-pref').addEventListener('click', closePreferencesModal);
  prefModalEl.addEventListener('click', (e) => {
    if (e.target === prefModalEl) closePreferencesModal();
  });

  return prefModalEl;
}

function renderPreferencesContent() {
  const body = prefModalEl.querySelector('#pref-modal-body');
  const current = getSettings();

  body.innerHTML = `
    <div class="pref-options-list">
      <!-- Auto Save -->
      <label class="pref-option-row">
        <div class="pref-option-info">
          <span class="pref-option-title">Auto-save completed work</span>
          <span class="pref-option-desc">Automatically keep converted or edited files in your browser's Saved tab.</span>
        </div>
        <input type="checkbox" id="pref-autosave" class="pref-switch" ${current.autoSave ? 'checked' : ''}>
      </label>

      <!-- Unit System -->
      <div class="pref-option-row">
        <div class="pref-option-info">
          <span class="pref-option-title">Default measurement system</span>
          <span class="pref-option-desc">Used for engineering, chemistry, and metric tools.</span>
        </div>
        <select class="tool-select pref-select" id="pref-units">
          <option value="metric" ${current.unitSystem === 'metric' ? 'selected' : ''}>Metric (m, kg, °C)</option>
          <option value="imperial" ${current.unitSystem === 'imperial' ? 'selected' : ''}>Imperial (ft, lbs, °F)</option>
        </select>
      </div>

      <!-- Code Editor Wrap -->
      <label class="pref-option-row">
        <div class="pref-option-info">
          <span class="pref-option-title">Code Editor word wrap</span>
          <span class="pref-option-desc">Wrap long code lines inside the Code Playground and text editors.</span>
        </div>
        <input type="checkbox" id="pref-wrap" class="pref-switch" ${current.editorWrap ? 'checked' : ''}>
      </label>

      <!-- Code Editor Font Size -->
      <div class="pref-option-row">
        <div class="pref-option-info">
          <span class="pref-option-title">Editor font size</span>
          <span class="pref-option-desc">Base typography scale for code text and gutters.</span>
        </div>
        <select class="tool-select pref-select" id="pref-fontsize">
          <option value="12" ${current.editorFontSize === 12 ? 'selected' : ''}>12px (Compact)</option>
          <option value="13" ${current.editorFontSize === 13 ? 'selected' : ''}>13px (Default)</option>
          <option value="14" ${current.editorFontSize === 14 ? 'selected' : ''}>14px (Comfortable)</option>
          <option value="16" ${current.editorFontSize === 16 ? 'selected' : ''}>16px (Large)</option>
        </select>
      </div>

      <!-- Audio Feedback -->
      <label class="pref-option-row">
        <div class="pref-option-info">
          <span class="pref-option-title">Audio feedback & metronome sounds</span>
          <span class="pref-option-desc">Enable Web Audio synth synthesis for music & timer tools.</span>
        </div>
        <input type="checkbox" id="pref-audio" class="pref-switch" ${current.hapticAudio ? 'checked' : ''}>
      </label>

    </div>

    <!-- Backup / Restore -->
    <div class="pref-backup-section">
      <h3 class="settings-section-title">Settings Backup & Sync</h3>
      <p class="settings-section-hint">Export your configurations to a JSON file or import onto another device.</p>
      <div class="pref-backup-buttons">
        <button type="button" class="btn btn-sm btn-secondary" id="pref-export-btn">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          Export Settings
        </button>
        <label class="btn btn-sm btn-secondary" style="cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
          Import Settings
          <input type="file" id="pref-import-file" accept=".json" style="display:none;">
        </label>
      </div>
    </div>
  `;

  // Attach dynamic setting listeners
  body.querySelector('#pref-autosave').addEventListener('change', (e) => {
    updateSettings({ autoSave: e.target.checked });
  });

  body.querySelector('#pref-units').addEventListener('change', (e) => {
    updateSettings({ unitSystem: e.target.value });
  });

  body.querySelector('#pref-wrap').addEventListener('change', (e) => {
    updateSettings({ editorWrap: e.target.checked });
  });

  body.querySelector('#pref-fontsize').addEventListener('change', (e) => {
    updateSettings({ editorFontSize: parseInt(e.target.value, 10) });
  });

  body.querySelector('#pref-audio').addEventListener('change', (e) => {
    updateSettings({ hapticAudio: e.target.checked });
  });

  body.querySelector('#pref-export-btn').addEventListener('click', () => {
    exportSettings();
  });

  body.querySelector('#pref-import-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const result = importSettings(evt.target.result);
        if (result.success) {
          tbAlert('Settings imported successfully!');
          renderPreferencesContent();
        } else {
          tbAlert('Failed to import settings: ' + result.error);
        }
      };
      reader.readAsText(file);
    }
  });
}

export function openPreferencesModal(section = null) {
  openSettings(section);
}

export function closePreferencesModal() {
  closeSettings();
}

export function toggleHeaderMenu() {
  if (!menuEl) return;
  isMenuOpen = !isMenuOpen;
  const btn = document.getElementById('header-menu-btn');

  if (isMenuOpen) {
    menuEl.classList.add('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'true');
  } else {
    menuEl.classList.remove('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

export function closeHeaderMenu() {
  if (!menuEl || !isMenuOpen) return;
  isMenuOpen = false;
  menuEl.classList.remove('is-open');
  const btn = document.getElementById('header-menu-btn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

export function installHeaderMenu() {
  const btn = document.getElementById('header-menu-btn');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSettings();
    });
  }

  // Setup Notification Center
  const notifBtn = document.getElementById('header-notif-btn');
  if (notifBtn) {
    notifBtn.setAttribute('aria-expanded', 'false');
    notifBtn.setAttribute('aria-controls', 'header-notif-panel');
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleNotificationPanel();
      if (getSettings().notificationSound) prepareNotificationSound();
    });
  }

  // Escape key handler
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (prefModalEl?.classList.contains('is-open')) closePreferencesModal();
      if (notifPanelEl?.classList.contains('is-open')) closeNotificationPanel();
    }
  });

  updateHeaderAvatar();
  updateNotificationBadge();
  window.addEventListener('toolbox:authchange', updateHeaderAvatar);
  // Keep the profile picture in step with the cloud: at start, after a sign-in
  // and whenever the app comes back to the foreground (another device may
  // have changed it).
  let syncedFor = getCurrentUser()?.id || null;
  setTimeout(() => syncProfileFromCloud({ force: true }), 1500);
  window.addEventListener('toolbox:authchange', (e) => {
    const id = e.detail?.user?.id || null;
    if (id && id !== syncedFor) { syncedFor = id; syncProfileFromCloud({ force: true }); }
    if (!id) syncedFor = null;
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncProfileFromCloud(); });
  window.addEventListener('focus', () => syncProfileFromCloud());
  const refreshNotifications = () => {
    updateNotificationBadge();
    if (notifPanelEl?.classList.contains('is-open')) renderNotificationPanel();
  };
  window.addEventListener('toolbox:notifications-updated', refreshNotifications);
  window.addEventListener('toolbox:authchange', refreshNotifications);
  window.addEventListener('toolbox:settingschange', refreshNotifications);
  window.addEventListener('storage', event => {
    if (!event.key || event.key.startsWith('toolbox_notifications_') || event.key === 'toolbox_supabase_session') refreshNotifications();
  });
}

let notifPanelEl = null;

async function updateNotificationBadge() {
  const badge = document.getElementById('header-notif-badge');
  if (!badge) return;
  const count = await NotificationEngine.getUnreadCount();
  document.getElementById('header-notif-btn')?.setAttribute('aria-label', count ? `Notifications, ${count} unread` : 'Notifications');

  if (count > 0) {
    badge.textContent = count > 9 ? '9+' : count;
    badge.style.display = 'flex';
  } else {
    badge.style.display = 'none';
  }
}

async function renderNotificationPanel() {
  if (!notifPanelEl) {
    notifPanelEl = document.createElement('div');
    notifPanelEl.id = 'header-notif-panel';
    notifPanelEl.setAttribute('role', 'region');
    notifPanelEl.setAttribute('aria-label', 'Notifications');
    notifPanelEl.className = 'header-dropdown-menu header-notif-panel';
    notifPanelEl.classList.add('notif-panel');
    notifPanelEl.style.cssText = 'top: calc(var(--header-h) - 2px); right: 16px; width: 384px; max-width: calc(100vw - 32px); max-height: min(560px, calc(100dvh - 88px));';
    document.body.appendChild(notifPanelEl);
    installSheetDismiss(notifPanelEl, { handles: '.notif-head', dismiss: closeNotificationPanel, enabled: () => notifPanelEl.classList.contains('is-open') });

    // Close on outside click
    document.addEventListener('click', (e) => {
      if (notifPanelEl.classList.contains('is-open') && !notifPanelEl.contains(e.target) && !document.getElementById('header-notif-btn').contains(e.target)) {
        closeNotificationPanel();
      }
    });
  }

  const all = await NotificationEngine.getNotifications();
  const unreadCount = all.filter(n => !n.read).length;
  if (notifFilter === 'unread' && !unreadCount) notifFilter = 'all';
  const notifications = notifFilter === 'unread' ? all.filter(n => !n.read) : all;
  const arriving = !notifPanelEl.classList.contains('is-open') || notifPanelEl.dataset.fresh === '1';

  let html = `
    <div class="notif-head">
      <div class="notif-head-title"><h3>Notifications</h3>${unreadCount ? `<span class="notif-count">${unreadCount}</span>` : ''}</div>
      <div class="notif-head-actions">
        ${unreadCount > 0 ? `<button type="button" class="notif-text-btn" id="notif-mark-read">Mark all read</button>` : ''}
        ${all.length ? `<button type="button" class="notif-text-btn" id="notif-clear-all">Clear</button>` : ''}
      </div>
    </div>
    ${all.length ? `<div class="notif-tabs" role="tablist" aria-label="Show">
      <button type="button" role="tab" class="notif-tab${notifFilter === 'all' ? ' is-on' : ''}" data-filter="all" aria-selected="${notifFilter === 'all'}">All</button>
      <button type="button" role="tab" class="notif-tab${notifFilter === 'unread' ? ' is-on' : ''}" data-filter="unread" aria-selected="${notifFilter === 'unread'}" ${unreadCount ? '' : 'disabled'}>Unread</button>
    </div>` : ''}
    <div class="notif-list${arriving ? ' is-arriving' : ''}" id="notif-list-container">
  `;

  if (notifications.length === 0) {
    html += `
      <div class="notif-empty">
        <span class="notif-empty-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg></span>
        <strong>You're all caught up</strong>
        <span>Reminders, messages and updates will show up here.</span>
      </div>`;
  } else {
    let group = null;
    notifications.forEach((n, i) => {
      const isUnread = !n.read;
      const g = dayGroup(n.date);
      if (g !== group) { html += `<p class="notif-group">${g}</p>`; group = g; }
      html += `
        <div class="notif-item${isUnread ? ' is-unread' : ''}" data-id="${escapeHtml(n.id)}" data-kind="${escapeHtml(n.type || 'info')}" role="button" tabindex="0" style="--i:${Math.min(i, 12)}" aria-label="${escapeHtml(`${isUnread ? 'Unread: ' : ''}${n.title}`)}">
          <span class="notif-icon" aria-hidden="true">${n.type === 'newsletter' && n.data?.icon ? broadcastIconSvg(n.data.icon, 16) : (NOTIF_ICONS[n.type] || NOTIF_ICONS.info)}</span>
          <span class="notif-body">
            <span class="notif-item-top">
              <span class="notif-item-title">${escapeHtml(n.title)}</span>
              <span class="notif-item-time" title="${escapeHtml(new Date(n.date).toLocaleString())}">${relativeTime(n.date)}</span>
            </span>
            <span class="notif-item-msg">${escapeHtml(n.message)}</span>
            ${n.type === 'message' && n.data?.conversationId ? `<button type="button" class="notif-reply-action" data-reply-id="${escapeHtml(n.id)}">Reply</button>` : ''}
            ${n.type === 'newsletter' && safeNotificationLink(n.link) ? `<button type="button" class="notif-reply-action notif-open-link" data-open-link="${escapeHtml(n.id)}">Open</button>` : ''}
          </span>
          <button type="button" class="notif-dismiss" data-dismiss="${escapeHtml(n.id)}" aria-label="Dismiss ${escapeHtml(n.title)}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>`;
    });
  }

  html += `</div><div class="notif-preferences-link"><button type="button" id="notif-open-preferences"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg><span>Notification preferences</span></button></div>`;
  delete notifPanelEl.dataset.fresh;
  notifPanelEl.innerHTML = html;
  notifPanelEl.querySelector('#notif-open-preferences')?.addEventListener('click', () => {
    closeNotificationPanel();
    openSettings('notifications');
  });

  const listContainer = notifPanelEl.querySelector('#notif-list-container');
  listContainer.addEventListener('click', async (e) => {
    if (e.target.closest('.notif-inline-reply')) return;
    const dismiss = e.target.closest('.notif-dismiss');
    if (dismiss) {
      e.stopPropagation();
      const id = dismiss.dataset.dismiss;
      await leave(dismiss.closest('.notif-item'));
      await NotificationEngine.clearWhere(n => n.id === id);
      renderNotificationPanel();
      return;
    }
    const replyAction = e.target.closest('.notif-reply-action');
    if (replyAction) {
      e.stopPropagation();
      const item = replyAction.closest('.notif-item');
      item.querySelector('.notif-inline-reply')?.remove();
      item.insertAdjacentHTML('beforeend', `<form class="notif-inline-reply"><input type="text" maxlength="2000" placeholder="Write a reply" aria-label="Reply to message"><button type="submit">Send</button></form>`);
      const form = item.querySelector('.notif-inline-reply');
      form.querySelector('input').focus();
      form.addEventListener('submit', async event => {
        event.preventDefault();event.stopPropagation();
        const notification = notifications.find(n => n.id === item.dataset.id);
        const input = form.querySelector('input');const value = input.value.trim();
        if (!value || !notification?.data?.conversationId) return;
        const submit = form.querySelector('button');submit.disabled = true;
        try {
          await sendMessage(notification.data.conversationId, value);
          await NotificationEngine.clearConversation(notification.data.conversationId);
          closeNotificationPanel();
          window.location.hash = `#messaging?conversation=${encodeURIComponent(notification.data.conversationId)}`;
        } catch (error) { submit.disabled = false; await tbAlert(error.message, 'Reply not sent'); }
      });
      return;
    }
    const openLink = e.target.closest('[data-open-link]');
    const item = e.target.closest('.notif-item');
    // A newsletter opens in place to be read in full; its link has its own button.
    if (item && !openLink && item.dataset.kind === 'newsletter') {
      const id = item.getAttribute('data-id');
      item.classList.toggle('is-expanded');
      item.classList.remove('is-unread');
      await NotificationEngine.markAsRead(id);
      return;
    }
    if (item) {
      const id = item.getAttribute('data-id');
      const targetNotif = notifications.find(n => n.id === id);
      await NotificationEngine.markAsRead(id);
      if (targetNotif?.type === 'automation' && targetNotif.link === '#automations') {
        closeNotificationPanel();
        const { openAutomationResponse } = await import('./automation-response.js');
        openAutomationResponse(targetNotif);
        return;
      }
      const link = safeNotificationLink(targetNotif?.link);
      if (link) {
        closeNotificationPanel();
        if (link.startsWith('#')) {
          window.location.hash = link;
        } else {
          window.location.href = link;
        }
      } else {
        renderNotificationPanel(); // Re-render to clear dot
      }
    }
  });

  const btnMark = notifPanelEl.querySelector('#notif-mark-read');
  if (btnMark) btnMark.addEventListener('click', async () => {
    await NotificationEngine.markAllAsRead();
    renderNotificationPanel();
  });

  const btnClear = notifPanelEl.querySelector('#notif-clear-all');
  if (btnClear) btnClear.addEventListener('click', async () => {
    // Everything sweeps away together, then the empty state settles in.
    const items = [...notifPanelEl.querySelectorAll('.notif-item')];
    await Promise.all(items.slice(0, 12).map((el, i) => leave(el, i * 18, { close: false })));
    await NotificationEngine.clearAll();
    renderNotificationPanel();
  });

  notifPanelEl.querySelectorAll('.notif-tab').forEach(tab => tab.addEventListener('click', () => {
    if (tab.disabled || tab.dataset.filter === notifFilter) return;
    notifFilter = tab.dataset.filter;
    notifPanelEl.dataset.fresh = '1';
    renderNotificationPanel();
  }));
}

/* ---------- notification center helpers ---------- */
let notifFilter = 'all';
const NOTIF_ICON = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const NOTIF_ICONS = {
  message: NOTIF_ICON('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  reminder: NOTIF_ICON('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3"/>'),
  automation: NOTIF_ICON('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  error: NOTIF_ICON('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.5h.01"/>'),
  success: NOTIF_ICON('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.8"/>'),
  space: NOTIF_ICON('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14.5 18.5a4 4 0 0 1 6.5-3"/>'),
  info: NOTIF_ICON('<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'),
  newsletter: NOTIF_ICON('<path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>'),
};
function relativeTime(date) {
  const t = new Date(date).getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return new Date(t).toLocaleDateString([], { weekday: 'short' });
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
function dayGroup(date) {
  const d = new Date(date); const today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : 'Earlier';
}
/** An item slides out, then its space closes up: the rows below glide up into it.
    Transform and opacity only; the one layout happens when the item is taken out. */
function leave(el, delay = 0, { close = true } = {}) {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !el.animate) return Promise.resolve();
  return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(28px)' }],
    { duration: 300, delay, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards', tempo: false })
    .finished.then(() => (close ? closeGap(el) : null)).catch(() => {});
}

function closeGap(el) {
  const list = el.closest('.notif-list');
  if (!list) { el.remove(); return null; }
  const rows = [...list.querySelectorAll('.notif-item, .notif-group')].filter(n => n !== el);
  const before = new Map(rows.map(n => [n, n.getBoundingClientRect().top]));
  // A day heading left with nothing under it goes too.
  const prev = el.previousElementSibling, next = el.nextElementSibling;
  el.remove();
  if (prev?.classList.contains('notif-group') && (!next || next.classList.contains('notif-group'))) prev.remove();
  const moves = rows.filter(n => n.isConnected).map(n => {
    const dy = before.get(n) - n.getBoundingClientRect().top;
    return Math.abs(dy) > 0.5 ? n.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)', tempo: false }).finished : null;
  }).filter(Boolean);
  return Promise.all(moves).catch(() => {});
}

function toggleNotificationPanel() {
  if (notifPanelEl && notifPanelEl.classList.contains('is-open')) {
    closeNotificationPanel();
  } else {
    renderNotificationPanel().then(() => {
      void notifPanelEl.offsetWidth;
      notifPanelEl.classList.add('is-open');
      document.getElementById('header-notif-btn')?.setAttribute('aria-expanded', 'true');
    });
  }
}

function closeNotificationPanel() {
  document.getElementById('header-notif-btn')?.setAttribute('aria-expanded', 'false');
  notifPanelEl?.classList.remove('is-open');
}

export function updateHeaderAvatar() {
  const btn = document.getElementById('header-menu-btn');
  if (!btn) return;
  const user = getCurrentUser();
  const src = user ? avatarSrcOf(user) : null;
  if (src) {
    // A picture that fails to load falls back to the icon rather than a broken image.
    btn.innerHTML = `<img src="${src.replace(/"/g, '&quot;')}" alt="" referrerpolicy="no-referrer">`;
    btn.querySelector('img').addEventListener('error', () => { btn.innerHTML = PERSON_ICON; }, { once: true });
    return;
  }

  btn.innerHTML = PERSON_ICON;
}
const PERSON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/></svg>';
