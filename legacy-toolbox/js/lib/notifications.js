import { getCurrentUser } from './supabase.js';
import { getSettings, updateSettings } from './settings.js';
import {prepareWebPush,enableWebPush,disableWebPush,webPushEnabled,reconcileWebPush,sendWebPushTest} from './web-push.js';

const memory = new Map();
const keyForUser = () => `toolbox_notifications_${getCurrentUser()?.id || 'anonymous'}`;
export function safeNotificationLink(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('#')) return value;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function read(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(data) ? data.filter(n => n && typeof n.id === 'string' && typeof n.title === 'string').slice(0, 200) : [];
  } catch { return memory.get(key) || []; }
}
function write(key, items) {
  const limited = items.slice(0, 200);
  memory.set(key, limited);
  try { localStorage.setItem(key, JSON.stringify(limited)); } catch { /* Session fallback when storage is unavailable. */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('toolbox:notifications-updated'));
}
let soundContext;
export function prepareNotificationSound() {
  try {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    soundContext ||= new Audio();
    void soundContext.resume().catch(() => {});
  } catch { /* Sound is optional. */ }
}
/** Plays the chosen notification sound (Settings → Notifications). `id` previews another. */
export async function chime(id) {
  const { playNotificationSound } = await import('./notification-sounds.js');
  if (soundContext?.state !== 'running') prepareNotificationSound();
  await playNotificationSound(soundContext, id || getSettings().notificationSoundName || 'chime');
}
/* ---------------- delivery ----------------
   The bell list is written first; then, depending on settings and whether the page is in view:
   - in view: a toast (and the chime);
   - hidden or in another window: a system notification. Mobile browsers (Chrome on Android)
     only allow those through a service worker, so it is shown with
     registration.showNotification, falling back to new Notification on desktop browsers
     without one. Clicking it focuses Toolbox on the notification's link (handled in the
     service worker, pg-sw.js, which is the one service worker for this origin). */

const SW_URL = '/pg-sw.js';
let swPromise = null;
export function registration() {
  if (swPromise) return swPromise;
  swPromise = (async () => {
    try {
      const sw = globalThis.navigator?.serviceWorker;
      if (!sw || !globalThis.isSecureContext) return null;
      const existing = await sw.getRegistration('/');
      const reg=existing || await sw.register(SW_URL, { scope: '/' });
      if(reg.active) return reg;
      // register() can resolve before activation; iOS cannot subscribe or show alerts yet.
      let activationTimeout;
      try { return await Promise.race([sw.ready,new Promise(resolve=>{activationTimeout=setTimeout(()=>resolve(null),15000);})]); }
      finally { clearTimeout(activationTimeout); }
    } catch { return null; }
  })();
  return swPromise.then(reg=>{if(!reg)swPromise=null;return reg;});
}

const pageInView = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());

async function systemAlert(notification, markRead) {
  if (globalThis.Notification?.permission !== 'granted') return false;
  const options = {
    body: notification.message,
    tag: notification.sourceId || notification.id,
    icon: '/logo.png',
    badge: '/logo.png',
    data: { link: notification.link, id: notification.id },
    renotify: Boolean(notification.sourceId),
  };
  const reg = await registration();
  if (reg?.showNotification) {
    try { await reg.showNotification(notification.title, options); return true; } catch { /* fall through */ }
  }
  try {
    const alert = new Notification(notification.title, options);
    alert.onclick = () => { window.focus(); if (notification.type === 'automation' && notification.link === '#automations') import('./automation-response.js').then(m => m.openAutomationResponse(notification)); else if (notification.link?.startsWith('#')) window.location.hash = notification.link; void markRead(notification.id); alert.close(); };
    return true;
  } catch { return false; }   // e.g. Android Chrome without a service worker
}

/* One banner at a time. A single notification shows itself; when more arrive while the banner is
   up, the same banner becomes "You have N notifications" (tapping it opens the bell). Each arrival
   restarts its timer, so a burst never stacks up on screen. */
let current = null;   // { el, items, timer }
const BANNER_MS = 5500;

function bannerText(items) {
  if (items.length === 1) {
    const n = items[0];
    return [n.title, n.message].filter(Boolean).join(': ').slice(0, 180);
  }
  return `You have ${items.length} notifications`;
}

function closeBanner() {
  const b = current;
  if (!b) return;
  current = null;
  clearTimeout(b.timer);
  b.el.classList.add('is-leaving');
  setTimeout(() => b.el.remove(), 200);
}

export function showNotificationBanner(notification) {
  if (typeof document === 'undefined') return;
  if (current && !current.el.isConnected) current = null;
  if (!current) {
    let host = document.getElementById('toolbox-toast-container');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toolbox-toast-container';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toolbox-toast toolbox-toast-info toolbox-toast-notification';
    el.innerHTML = '<svg class="toolbox-toast-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span></span>';
    el.style.cursor = 'pointer';
    host.appendChild(el);
    current = { el, items: [], timer: null };
    el.addEventListener('click', () => {
      const items = current?.el === el ? current.items : [];
      closeBanner();
      const one = items.length === 1 ? items[0] : null;
      if (one?.type === 'automation' && one.link === '#automations') {
        void NotificationEngine.markAsRead(one.id);
        import('./automation-response.js').then(m => m.openAutomationResponse(one));
        return;
      }
      const link = one && safeNotificationLink(one.link);
      if (link?.startsWith('#')) { window.location.hash = link; void NotificationEngine.markAsRead(one.id); }
      else document.getElementById('header-notif-btn')?.click();
    });
  }
  const b = current;
  if (!b.items.some(x => x.id === notification.id)) b.items.push(notification);
  const span = b.el.querySelector('span');
  const next = bannerText(b.items);
  if (span.textContent && span.textContent !== next) span.animate?.([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  span.textContent = next;
  b.el.classList.toggle('toolbox-toast-error', b.items.length === 1 && notification.type === 'error');
  clearTimeout(b.timer);
  b.timer = setTimeout(closeBanner, BANNER_MS);
}

function updateAppBadge() {
  try {
    const n = read(keyForUser()).filter(x => !x.read).length;
    if (n) void globalThis.navigator?.setAppBadge?.(n)?.catch?.(() => {});
    else void globalThis.navigator?.clearAppBadge?.()?.catch?.(() => {});
  } catch { /* optional */ }
}

function deliver(notification, markRead) {
  const settings = getSettings();
  if (settings.notificationSound) void chime();
  updateAppBadge();
  if (typeof document === 'undefined') return;
  if (pageInView()) {
    if (notification.type !== 'message' || !String(globalThis.location?.hash || '').startsWith('#messaging')) showNotificationBanner(notification);
    return;
  }
  if (settings.notificationsPush) void (async()=>{
    // Messages have server delivery when subscribed; avoid a second local system alert.
    if(notification.type==='message' && await webPushEnabled(registration)) return;
    await systemAlert(notification,markRead);
  })();
}

// Browsers only let sound start after a gesture: unlock the chime on the first tap or key press.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const unlock = () => { if (getSettings().notificationSound) prepareNotificationSound(); };
  window.addEventListener('pointerdown', unlock, { once: true, capture: true });
  window.addEventListener('keydown', unlock, { once: true, capture: true });
  window.addEventListener('toolbox:notifications-updated', updateAppBadge);
  // A tapped system notification (from the service worker) opens its link here.
  globalThis.navigator?.serviceWorker?.addEventListener?.('message', async (event) => {
    const msg = event.data || {};
    if (msg.type !== 'toolbox-open') return;
    const notification = typeof msg.id === 'string' ? (await NotificationEngine.getNotifications()).find(n => n.id === msg.id) : null;
    if (notification?.type === 'automation' && notification.link === '#automations') {
      await NotificationEngine.markAsRead(notification.id);
      const { openAutomationResponse } = await import('./automation-response.js');
      openAutomationResponse(notification);
      return;
    }
    const link = safeNotificationLink(msg.link);
    if (link?.startsWith('#')) window.location.hash = link;
    if (typeof msg.id === 'string') void NotificationEngine.markAsRead(msg.id);
  });
  // Permission already granted on an earlier visit: make sure the worker is there to show alerts.
  if (globalThis.Notification?.permission === 'granted' && getSettings().notificationsPush) setTimeout(() => { void reconcileWebPush(registration).catch(()=>{}); }, 3000);
  window.addEventListener('toolbox:authchange',()=>{void reconcileWebPush(registration).catch(()=>{});});
}

export class NotificationEngine {
  static async getNotifications() { return read(keyForUser()); }
  static async saveNotifications(items) { write(keyForUser(), items); }
  static async addNotification(title, message, type = 'info', link = null, sourceId = null, data = null) {
    if (getSettings().notificationsEnabled === false) return null;
    // No awaits between reading and writing: simultaneous incoming messages cannot overwrite each other.
    const key = keyForUser(); const items = read(key);
    if (sourceId && items.some(n => n.sourceId === sourceId)) return null;
    const notification = { id: `ntf_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`,
      title: String(title), message: String(message), type, link: safeNotificationLink(link), sourceId,
      data: data && typeof data === 'object' ? data : null,
      date: new Date().toISOString(), read: false };
    write(key, [notification, ...items]);
    deliver(notification, (id) => this.markAsRead(id));
    return notification;
  }
  static async enableBrowserNotifications() {
    if(!globalThis.Notification?.requestPermission)return 'unsupported';
    prepareNotificationSound();
    return enableWebPush();
  }
  static prepareBrowserNotifications(){return prepareWebPush(registration);}
  static disableBrowserNotifications(){return disableWebPush(registration);}
  static browserNotificationsEnabled(){return webPushEnabled(registration);}
  /** Sends a sample through every enabled channel, so the person can see their settings work. */
  static async sendTest() {
    if(await webPushEnabled(registration)) return sendWebPushTest();
    return this.addNotification('Notifications are on', 'This is how Toolbox alerts will look.', 'info', null, `test-${Date.now()}`);
  }
  static async markAsRead(id) {
    const key = keyForUser(); write(key, read(key).map(n => n.id === id ? { ...n, read: true } : n));
  }
  static async markAllAsRead() { const key = keyForUser(); write(key, read(key).map(n => ({ ...n, read: true }))); }
  static async clearWhere(predicate) { const key = keyForUser(); write(key, read(key).filter(n => !predicate(n))); }
  static async clearConversation(conversationId) { return this.clearWhere(n => n.data?.conversationId === conversationId); }
  static async clearAll() { write(keyForUser(), []); }
  static async getUnreadCount() { return read(keyForUser()).filter(n => !n.read).length; }
}
