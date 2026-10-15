/* Messages — link previews (title, description, image) for the first link in a message.
   Asked of the Toolbox server (server-link-preview.js), cached for the session. */

import { authHeader } from '../model-gateway.js';

const cache = new Map();   // href → Promise<preview|null>
const KEY = 'toolbox.messages.previews';
const remember = (href, promise) => { cache.delete(href); cache.set(href, promise); while (cache.size > 64) cache.delete(cache.keys().next().value); return promise; };

function stored() { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch { return {}; } }
function store(href, data) {
  try { const all = stored(); all[href] = data; const keys = Object.keys(all); if (keys.length > 200) delete all[keys[0]]; sessionStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ }
}

/** A preview for a link, or null when the page has none (or cannot be read). */
export function previewFor(href) {
  if (!href) return Promise.resolve(null);
  if (cache.has(href)) return remember(href, cache.get(href));
  const saved = stored()[href];
  if (saved !== undefined) return remember(href, Promise.resolve(saved));
  const p = (async () => {
    try {
      const res = await fetch(`/api/link-preview?url=${encodeURIComponent(href)}`, { headers: await authHeader() });
      const data = await res.json().catch(() => null);
      const ok = data?.success && (data.title || data.image || data.description) ? { url: data.url, title: data.title, description: data.description, image: data.image, site: data.site, icon: data.icon } : null;
      store(href, ok);
      return ok;
    } catch { return null; }
  })();
  return remember(href, p);
}
