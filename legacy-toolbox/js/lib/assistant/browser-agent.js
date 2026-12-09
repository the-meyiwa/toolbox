/* ============================================================
   TOOLBOX — the Assistant's live browser (client tools)

   A real Chromium runs on the Toolbox server (server-browser.js) and is
   driven over the Chrome DevTools Protocol. These tools are how the
   Assistant uses it, designed to spend as few model tokens as possible:

     browser_act         several steps in one call (search, open,
                         click, type, select, press, scroll, back);
                         the page comes back as compact text: a
                         numbered list of controls and the readable
                         text, never HTML and never an image
     browser_extract     prices, products, links, tables or the main
                         text, read on the server without a model
     browser_screenshot  an image of the screen for the model, only
                         when the layout or a picture matters

   The person always sees the browser (a screenshot, and the live
   stream while it is open) in the chat, and can take over.
   ============================================================ */

import { authHeader } from '../model-gateway.js';
import { getCurrentUser } from '../supabase.js';

const API = '/api/browser';
let session = null;          // { id }
let sessionOwner = null;
let lastResult = null;       // the newest card keeps the screenshot; earlier ones let it go

export const BROWSER_TOOL_DECLARATIONS = [
  {
    name: 'browser_act',
    description: 'Drive a real web browser (Chromium) for tasks that need a live page: shopping and price checks on store sites, clicking through results, typing into search boxes, filling forms, pages built by JavaScript. Send all the steps you can in ONE call; they run in order and stop at the first failure. You get back what happened and the page as text: title, URL, a numbered list of controls like [e12] button "Add to cart", and its readable text. Target controls by ref from the latest page (best) or by visible name. Start with {"do":"search","text":"…"} (cheaper and more reliable than typing into google.com) or {"do":"open","url":"…"} for a known site. To read prices, products or tables, call browser_extract instead of reading the page yourself. For plain articles, browse_web is cheaper.',
    parameters: {
      type: 'OBJECT',
      properties: {
        actions: {
          type: 'ARRAY',
          description: 'Steps in order, e.g. [{"do":"search","text":"MacBook Air M4 price Nigeria"},{"do":"click","text":"Jumia"}]',
          items: {
            type: 'OBJECT',
            properties: {
              do: { type: 'STRING', enum: ['open', 'search', 'click', 'type', 'select', 'press', 'scroll', 'back', 'wait'], description: 'open a URL; search the web; click a control; type into a field; select a dropdown option; press a key; scroll down/up; go back; wait' },
              url: { type: 'STRING', description: 'open: the address' },
              text: { type: 'STRING', description: 'search: the query. type: the text to enter. click: the visible name of what to click (if no ref). select: the option. scroll: "down", "up", "top" or "bottom".' },
              ref: { type: 'STRING', description: 'click/type/select: the element ref from the latest page, e.g. "e12"' },
              target: { type: 'STRING', description: 'type: the field\'s label or placeholder when there is no ref (leave out for the main search box)' },
              submit: { type: 'BOOLEAN', description: 'type: press Enter afterwards' },
              key: { type: 'STRING', description: 'press: Enter, Tab, Escape, ArrowDown, ArrowUp, PageDown, PageUp' },
              engine: { type: 'STRING', enum: ['duckduckgo', 'bing', 'google'], description: 'search: which engine (default duckduckgo)' },
            },
            required: ['do'],
          },
        },
        find: { type: 'STRING', description: 'Optional words: the page view lists the controls and text that mention them first, and stays shorter.' },
      },
      required: ['actions'],
    },
  },
  {
    name: 'browser_extract',
    description: 'Read data from the page open in the live browser without reading the whole page: "products" (names, prices, currency, links; from the site\'s structured data and its product cards), "links", "tables" or "text" (the main article). Filter with query; sort products by price.',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['products', 'links', 'tables', 'text'] },
        query: { type: 'STRING', description: 'Only rows mentioning these words, e.g. "macbook air m4"' },
        sort: { type: 'STRING', enum: ['price_asc', 'price_desc'], description: 'products: cheapest or dearest first' },
        limit: { type: 'NUMBER', description: 'Most rows to return (default 25)' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Look at the live browser\'s screen as an image. Costs many more tokens than the page text from browser_act: use it only when the layout, a picture or a chart matters, or when the text view is not enough.',
    parameters: { type: 'OBJECT', properties: {} },
  },
];

export const BROWSER_TOOL_NAMES = new Set(BROWSER_TOOL_DECLARATIONS.map(d => d.name));

async function call(path, body, method = 'POST') {
  const owner=getCurrentUser()?.id;
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  if(owner!==getCurrentUser()?.id)throw new Error('Your account changed. Open the browser again.');
  if (res.status === 410) { session = null; const e = new Error(data.error || 'The browser closed.'); e.gone = true; throw e; }
  if (!res.ok && !data.steps) throw new Error(data.error || `The browser could not do that (${res.status}).`);
  return data;
}

async function ensureSession() {
  const owner=getCurrentUser()?.id;
  if(sessionOwner!==owner){session=null;lastResult=null;sessionOwner=owner;}
  if (session) return session;
  const data = await call('/session', {});
  session = { id: data.id };
  return session;
}

/** The live browser session open now (the result card watches it). */
export const currentBrowserSession = () => sessionOwner===getCurrentUser()?.id?session:null;

export async function closeBrowser() {
  const s = currentBrowserSession();
  session = null;
  if (s) await fetch(`${API}/session?id=${encodeURIComponent(s.id)}`, { method: 'DELETE', headers: await authHeader() }).catch(() => {});
}

/** A result card for the person, and as little text as possible for the model. */
function card(extra) {
  if (lastResult && lastResult !== extra) { lastResult.image = null; lastResult.superseded = true; }
  lastResult = extra;
  return extra;
}

export async function executeBrowserTool(name, args = {}) {
  try {
    if(sessionOwner!==getCurrentUser()?.id){session=null;lastResult=null;sessionOwner=getCurrentUser()?.id;}
    if (name === 'browser_act') {
      const actions = (Array.isArray(args.actions) ? args.actions : [args.actions]).filter(Boolean);
      if (!actions.length) return { status: 'error', message: 'Give at least one action, e.g. {"do":"search","text":"…"}.' };
      let s = await ensureSession();
      let out;
      try {
        out = await call('/act', { id: s.id, actions, find: args.find || '' });
      } catch (e) {
        // The browser closed (idle too long): start again if the steps begin somewhere.
        if (!e.gone || !/^(open|search)$/.test(String(actions[0].do || ''))) throw e;
        s = await ensureSession();
        out = await call('/act', { id: s.id, actions, find: args.find || '' });
      }
      const did = (out.steps || []).map(st => st.did);
      return card({
        status: out.error ? 'error' : 'success',
        renderer: 'live-browser',
        sessionId: s.id,
        url: out.url, title: out.title,
        did,
        error: out.error || undefined,
        page: out.page ? (out.page.unchanged ? '(The page has not changed since you last saw it.)' : out.page.text) : undefined,
        image: out.image || null,
        message: out.error ? `Stopped at a step: ${out.error}` : undefined,
      });
    }

    if (name === 'browser_extract') {
      if (!session) return { status: 'error', message: 'Nothing is open in the browser yet: use browser_act first.' };
      const out = await call('/extract', { id: session.id, kind: args.kind, query: args.query, sort: args.sort, limit: args.limit });
      if (out.kind === 'products') {
        return {
          status: 'success', url: out.url, kind: 'products', found: out.found,
          rows: (out.rows || []).map(r => ({ title: r.title, price: r.price, currency: r.currency, url: r.url, ...(r.inStock === false ? { inStock: false } : {}) })),
          note: out.rows?.length ? undefined : 'No prices found on this page: open a results or product page, or try another site.',
        };
      }
      return { status: 'success', url: out.url, ...out };
    }

    if (name === 'browser_screenshot') {
      if (!session) return { status: 'error', message: 'Nothing is open in the browser yet: use browser_act first.' };
      const out = await call('/screenshot', { id: session.id, look: true });
      // The image goes to the model once, as a picture (ai-provider adds it after the tool results).
      return { status: 'success', url: out.url, title: out.title, message: 'Screenshot attached below.', modelImage: out.image };
    }
  } catch (e) {
    return { status: 'error', success: false, message: e.message || 'The browser could not do that.' };
  }
  return undefined;
}
