/* ============================================================
   TOOLBOX — Newsletters from the owner

   The owner writes one from Toolbox Admin → Newsletter. For five
   days it is live: anyone who opens Toolbox in that time finds it in
   their notifications. It arrives once; clearing it is final. Someone
   who does not open Toolbox within the five days never gets it.

   The database decides what is live (supabase/admin.sql: row-level
   security shows only unexpired, unwithdrawn newsletters), and this
   checks again here before delivering.
   ============================================================ */

import { getCurrentUser, getSupabaseConfig } from './supabase.js';
import { NotificationEngine } from './notifications.js';

const CHECK_EVERY = 30 * 60_000;
const SEEN_KEY = () => `toolbox_broadcasts_delivered_${getCurrentUser()?.id || 'anonymous'}`;
let lastCheck = 0;
let running = null;

const delivered = () => { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY()) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const remember = (ids) => { try { localStorage.setItem(SEEN_KEY(), JSON.stringify([...new Set([...delivered(), ...ids])].slice(-200))); } catch { /* storage blocked */ } };

/** Live newsletters, newest first (what the database lets this visitor read). */
export async function fetchLiveBroadcasts({ fetchImpl = globalThis.fetch } = {}) {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey || typeof fetchImpl !== 'function') return [];
  const user = getCurrentUser();
  const res = await fetchImpl(`${url}/rest/v1/toolbox_broadcasts?select=id,title,body,link,created_at,expires_at&order=created_at.desc&limit=10`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${user?.token || anonKey}` },
  });
  if (!res.ok) return [];
  const rows = await res.json().catch(() => []);
  const now = Date.now();
  return (Array.isArray(rows) ? rows : []).filter(r => r?.id && r.title && new Date(r.expires_at).getTime() > now);
}

/** Puts any live newsletter this visitor has not had yet into their notifications. */
export async function checkBroadcasts({ force = false, fetchImpl } = {}) {
  if (running) return running;
  if (!force && Date.now() - lastCheck < 60_000) return [];
  lastCheck = Date.now();
  running = (async () => {
    let rows = [];
    try { rows = await fetchLiveBroadcasts({ fetchImpl }); } catch { rows = []; }
    const had = new Set(delivered());
    const fresh = rows.filter(r => !had.has(r.id)).reverse();   // oldest first, so the newest ends on top
    for (const r of fresh) {
      await NotificationEngine.addNotification(r.title, r.body, 'newsletter', r.link || null, `broadcast:${r.id}`, { broadcastId: r.id, sentAt: r.created_at });
    }
    if (fresh.length) {
      remember(fresh.map(r => r.id));
      markSeen(fresh.map(r => r.id), fetchImpl);
    }
    return fresh;
  })().finally(() => { running = null; });
  return running;
}

function markSeen(ids, fetchImpl = globalThis.fetch) {
  const user = getCurrentUser();
  const { url, anonKey } = getSupabaseConfig();
  if (!user?.token || !url || typeof fetchImpl !== 'function') return;
  for (const id of ids) {
    fetchImpl(`${url}/rest/v1/rpc/mark_broadcast_seen`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ p_id: id }),
    }).catch(() => {});
  }
}

/** Checks when Toolbox opens, when someone signs in, when the tab comes back, and every half hour. */
export function startBroadcasts() {
  if (typeof window === 'undefined') return () => {};
  const soon = (force) => setTimeout(() => checkBroadcasts({ force }), force ? 400 : 2500);
  soon(true);
  const onAuth = () => soon(true);
  const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 10 * 60_000) checkBroadcasts(); };
  window.addEventListener('toolbox:authchange', onAuth);
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(() => checkBroadcasts(), CHECK_EVERY);
  return () => { window.removeEventListener('toolbox:authchange', onAuth); document.removeEventListener('visibilitychange', onVisible); clearInterval(timer); };
}
