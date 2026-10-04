/* ============================================================
   Toolbox — link previews (GET /api/link-preview?url=…)

   Reads a public page's title, description, image and site name
   (Open Graph / Twitter tags, then <title> and the meta description)
   for the preview cards in Messages. Pages are fetched with the same
   DNS-pinned, public-only fetch as everything else (no private
   addresses), only the first 512 KB is read, and answers are cached.
   ============================================================ */

import { fetchPublicUrl } from './server-security.js';

const cache = new Map();   // url → { at, data }
const TTL = 6 * 3600_000;

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, ' ').trim();

/** Reads preview fields from a page's HTML (pure, for tests). */
export function previewFromHtml(html, pageUrl) {
  const head = String(html || '').slice(0, 200_000);
  const meta = (names) => {
    for (const name of names) {
      const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
      const tag = head.match(re)?.[0];
      const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
      if (content) return decode(content);
    }
    return '';
  };
  const abs = (u) => { try { const x = new URL(u, pageUrl); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
  let host = '';
  try { host = new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { /* not a URL */ }
  const title = meta(['og:title', 'twitter:title']) || decode(head.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1]);
  const image = meta(['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);
  const icon = head.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/i)?.[0]?.match(/href=["']([^"']+)["']/i)?.[1];
  return {
    url: pageUrl,
    title: title.slice(0, 200),
    description: (meta(['og:description', 'twitter:description', 'description'])).slice(0, 300),
    image: image ? abs(image) : '',
    site: (meta(['og:site_name']) || host).slice(0, 80),
    icon: icon ? abs(icon) : '',
  };
}

export async function linkPreview(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl || '')); } catch { throw Object.assign(new Error('That is not a web address.'), { status: 400 }); }
  if (!/^https?:$/.test(url.protocol)) throw Object.assign(new Error('Only web pages have previews.'), { status: 400 });
  const key = url.href;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const res = await fetchPublicUrl(key, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ToolboxLinkPreview/1.0; +https://toolbox.app)', Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-GB,en;q=0.8' },
    maxBytes: 4 * 1024 * 1024, timeoutMs: 8000,
  });
  const type = res.headers.get('content-type') || '';
  let data;
  if (/^image\//i.test(type)) data = { url: res.url, title: '', description: '', image: res.url, site: new URL(res.url).hostname.replace(/^www\./, ''), icon: '' };
  else if (/html|xml/i.test(type) || !type) data = previewFromHtml((await res.text()).slice(0, 512 * 1024), res.url || key);
  else data = { url: res.url || key, title: decodeURIComponent(new URL(res.url || key).pathname.split('/').pop() || ''), description: type.split(';')[0], image: '', site: new URL(res.url || key).hostname.replace(/^www\./, ''), icon: '' };
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return data;
}
