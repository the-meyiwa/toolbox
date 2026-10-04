/* ============================================================
   TOOLBOX — the live browser card (Assistant results)

   What the Assistant's browser shows, in the chat: the page, its
   address and the steps taken. The newest card streams the real
   Chromium live (its screencast) while the browser is open, and
   "Take control" hands the page to the person: their clicks, scrolls,
   typing and keys go to the same browser. Earlier cards in the same
   answer fold down to one line so a long task does not fill the chat.
   ============================================================ */

import { authHeader } from '../model-gateway.js';
import { currentBrowserSession, closeBrowser } from './browser-agent.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = (p, s = 15) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 11.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L5 15.5a1.6 1.6 0 0 1 2.6-1.9L8 14"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  steps: '<path d="M4 6h16M4 12h10M4 18h7"/>',
};

let viewer = null;   // the one card streaming now: { card, abort }

function stopViewer() {
  if (!viewer) return;
  viewer.abort.abort();
  viewer.card.classList.remove('is-live');
  viewer = null;
}

/** Streams the browser into this card (Server-Sent Events over fetch, so it can carry sign-in). */
async function startViewer(card, id) {
  if (viewer?.card === card) return;
  stopViewer();
  const abort = new AbortController();
  viewer = { card, abort };
  const img = card.querySelector('.lb-shot');
  const urlEl = card.querySelector('.lb-url-text');
  try {
    const res = await fetch(`/api/browser/live?id=${encodeURIComponent(id)}`, { headers: await authHeader(), signal: abort.signal });
    if (!res.ok || !res.body) throw new Error('closed');
    card.classList.add('is-live');
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done || !card.isConnected) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = chunk.split('\n').find(l => l.startsWith('data: '));
        if (!line) continue;
        let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
        if (ev.type === 'frame' && img) { img.src = `data:image/jpeg;base64,${ev.data}`; img.hidden = false; }
        else if (ev.type === 'nav' && urlEl && ev.url) urlEl.textContent = ev.url;
        else if (ev.type === 'step') addStep(card, ev.did);
        else if (ev.type === 'closed') { ended(card); return; }
      }
    }
  } catch { /* aborted or closed */ }
  if (viewer?.card === card) { viewer = null; card.classList.remove('is-live'); }
}

function addStep(card, did) {
  const list = card.querySelector('.lb-steps');
  if (!list || !did) return;
  const li = document.createElement('li');
  li.textContent = did;
  list.appendChild(li);
  li.animate?.([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  card.querySelector('.lb-count').textContent = String(list.children.length);
}

function ended(card) {
  card.classList.remove('is-live', 'is-control');
  card.classList.add('is-ended');
  const pill = card.querySelector('.lb-status');
  if (pill) pill.textContent = 'Closed';
}

async function sendInput(id, body) {
  const res = await fetch('/api/browser/input', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ id, ...body }) });
  if (res.status === 410) throw Object.assign(new Error('closed'), { gone: true });
}

/** Your clicks, scrolls and keys go to the real browser while you hold the controls. */
function takeControl(card, id) {
  const stage = card.querySelector('.lb-stage');
  const keys = card.querySelector('.lb-keys');
  const fail = (e) => { if (e?.gone) ended(card); };
  // Inputs reach the browser in the order they happened (a click must land before the typing after it).
  let chain = Promise.resolve();
  const queue = (body) => { chain = chain.then(() => sendInput(id, body)).catch(fail); return chain; };
  let typed = '', typeT = null;
  const flushTyping = () => { clearTimeout(typeT); if (typed) { const text = typed; typed = ''; queue({ kind: 'type', text }); } };
  const rel = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const onClick = (e) => { e.preventDefault(); keys.focus({ preventScroll: true }); flushTyping(); queue({ kind: 'click', ...rel(e) }); ripple(stage, e); };
  let wheelAcc = 0, wheelT = null;
  const onWheel = (e) => {
    e.preventDefault();
    wheelAcc += e.deltaY;
    clearTimeout(wheelT);
    wheelT = setTimeout(() => { const dy = wheelAcc; wheelAcc = 0; queue({ kind: 'scroll', dy, ...rel(e) }); }, 60);
  };
  const SPECIAL = { Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', ArrowDown: 'ArrowDown', ArrowUp: 'ArrowUp', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', PageDown: 'PageDown', PageUp: 'PageUp' };
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); flushTyping(); queue({ kind: 'key', key: 'SelectAll' }); return; }
    if (SPECIAL[e.key]) { e.preventDefault(); flushTyping(); queue({ kind: 'key', key: SPECIAL[e.key] }); }
  };
  const onInput = () => { typed += keys.value; keys.value = ''; clearTimeout(typeT); typeT = setTimeout(flushTyping, 120); };
  stage.addEventListener('click', onClick);
  stage.addEventListener('wheel', onWheel, { passive: false });
  keys.addEventListener('keydown', onKey);
  keys.addEventListener('input', onInput);
  card.classList.add('is-control');
  keys.focus({ preventScroll: true });
  return () => {
    stage.removeEventListener('click', onClick);
    stage.removeEventListener('wheel', onWheel);
    keys.removeEventListener('keydown', onKey);
    keys.removeEventListener('input', onInput);
    card.classList.remove('is-control');
  };
}

function ripple(stage, e) {
  const r = stage.getBoundingClientRect();
  const dot = document.createElement('span');
  dot.className = 'lb-ripple';
  dot.style.left = `${e.clientX - r.left}px`;
  dot.style.top = `${e.clientY - r.top}px`;
  stage.appendChild(dot);
  setTimeout(() => dot.remove(), 600);
}

export class LiveBrowserRenderer {
  static id = 'live-browser';
  static name = 'Live browser';

  static canRender(result) {
    return (result?.renderer || result?.data?.renderer) === 'live-browser';
  }

  static render(result, container) {
    const r = result?.data?.renderer === 'live-browser' ? result.data : result;
    const did = Array.isArray(r.did) ? r.did : [];
    let host = '';
    try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch { /* not a URL */ }

    // Superseded (a later card in this answer shows the browser): one line.
    if (r.superseded || !r.image) {
      const line = document.createElement('div');
      line.className = `lb-line${r.error ? ' is-error' : ''}`;
      line.innerHTML = `${ico(I.globe, 14)}<span>${esc(did.join(' → ') || (r.error ? `Stopped: ${r.error}` : 'Browsed'))}</span>${host ? `<small>${esc(host)}</small>` : ''}`;
      container.appendChild(line);
      return line;
    }

    const live = currentBrowserSession()?.id === r.sessionId;
    const card = document.createElement('div');
    card.className = `lb-card${r.error ? ' has-error' : ''}`;
    card.innerHTML = `
      <div class="lb-chrome">
        <span class="lb-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <div class="lb-url">${ico(/^https:/.test(r.url || '') ? I.lock : I.globe, 12)}<span class="lb-url-text">${esc(r.url || '')}</span></div>
        <span class="lb-status">${live ? 'Live' : 'Snapshot'}</span>
      </div>
      <div class="lb-stage" title="">
        <img class="lb-shot" alt="${esc(r.title || 'The browser page')}" src="${esc(r.image)}">
        <span class="lb-badge">${ico(I.hand, 13)} You have the controls: click, scroll and type</span>
        <input class="lb-keys" aria-label="Type into the page" autocomplete="off" autocapitalize="off" spellcheck="false">
      </div>
      <div class="lb-foot">
        <details class="lb-did"${r.error ? ' open' : ''}>
          <summary>${ico(I.steps, 14)} <span class="lb-count">${did.length}</span> step${did.length === 1 ? '' : 's'}${r.error ? ` · <b>${esc(r.error)}</b>` : ''}</summary>
          <ol class="lb-steps">${did.map(d => `<li>${esc(d)}</li>`).join('')}</ol>
        </details>
        <div class="lb-actions">
          ${live ? `<button type="button" class="lb-btn" data-lb="control">${ico(I.hand, 14)} <span>Take control</span></button>
          <button type="button" class="lb-btn" data-lb="back" title="Back">${ico(I.back, 14)}</button>
          <button type="button" class="lb-btn is-quiet" data-lb="end" title="Close the browser">${ico(I.stop, 13)}</button>` : ''}
          ${r.url && /^https?:/.test(r.url) ? `<a class="lb-btn is-quiet" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="Open this page in a new tab">${ico(I.ext, 14)}</a>` : ''}
        </div>
      </div>`;
    container.appendChild(card);

    // Earlier browser cards in this answer fold to one line: this one shows the browser now.
    const turn = container.closest('.ast-msg, .ast-turn, .ast-message') || document;
    turn.querySelectorAll('.lb-card').forEach((c) => { if (c !== card) c.classList.add('is-folded'); });

    if (live) {
      let release = null;
      card.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-lb]');
        if (!b) return;
        const id = r.sessionId;
        if (b.dataset.lb === 'control') {
          if (release) { release(); release = null; b.querySelector('span').textContent = 'Take control'; return; }
          startViewer(card, id);
          release = takeControl(card, id);
          b.querySelector('span').textContent = 'Done';
        } else if (b.dataset.lb === 'back') sendInput(id, { kind: 'back' }).catch(() => ended(card));
        else if (b.dataset.lb === 'end') { release?.(); stopViewer(); await closeBrowser(); ended(card); }
      });
      // The newest card watches the browser live while it is open.
      requestAnimationFrame(() => { if (card.isConnected && !card.classList.contains('is-folded')) startViewer(card, r.sessionId); });
    }
    card.animate?.([{ opacity: 0, transform: 'translateY(6px) scale(.99)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
    return card;
  }

  static bindInteractions() {}
  static async reconstruct(result) { return result; }
  static async cleanup() { stopViewer(); }
}
