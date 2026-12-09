import { afterMindCommit, withMindWrite, mindAccountKey } from '../mind-store.js';
import { showToast } from '../../utils.js';
/* ============================================================
   TOOLBOX — Assistant memory in Preferences → Assistant
   Shows the facts the Assistant keeps about the person (stored on
   this device by ai-provider.js) and lets them add, edit, delete or
   clear them.
   ============================================================ */

import { readMind, upsertMindEntity, forgetMindEntity, addMindSource, isAssistantMemoryEntity } from '../mind-store.js';
function getAssistantMemory() {
  const graph = readMind();
  return graph.entities.filter(isAssistantMemoryEntity).map(e => ({ id: e.id, text: e.content || e.name, at: e.createdAt }));
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function save(list) {
  const keep = new Set(list.map(f => f.id).filter(Boolean));
  for (const prior of getAssistantMemory()) if (!keep.has(prior.id)) forgetMindEntity(prior.id);
  for (const fact of list) {
    const current = fact.id && readMind().entities.find(e => e.id === fact.id);
    if (current && (current.content || current.name) === fact.text) continue;
    if (!current && readMind().entities.some(e => e.status === 'active' && e.type === 'Memory' && (e.content || e.name).toLowerCase() === fact.text.toLowerCase())) continue;
    const sourceIds = current ? [] : [addMindSource({ kind: 'assistant' }).id];
    upsertMindEntity({ id: fact.id, type: 'Memory', name: fact.text.slice(0, 100), content: fact.text, memoryType: 'explicit', importance: .7, properties: { origin: 'assistant' }, sourceIds, deduplicate: false });
  }
  afterMindCommit(() => window.dispatchEvent(new CustomEvent('toolbox:assistant-memory', { detail: { memory: list } })));
}

// Concepts the Assistant learned from the web (same storage as assistant/knowledge-library.js).
const STORAGE_KNOWLEDGE = 'toolbox_knowledge_library_v1';
function getLearned() {
  try { const v = JSON.parse(localStorage.getItem(STORAGE_KNOWLEDGE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveLearned(list) {
  try { localStorage.setItem(STORAGE_KNOWLEDGE, JSON.stringify(list)); } catch { /* storage blocked */ }
}
function learnedHtml() {
  const list = getLearned();
  if (!list.length) return '';
  const link = (src) => (/^https?:\/\//.test(src) ? `<a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(new URL(src).hostname.replace(/^www\./, ''))}</a>` : esc(src));
  return `
    <div class="amem-head amem-learned-head">
      <div>
        <h3 class="amem-title">What the Assistant has learned</h3>
        <p class="amem-hint">Concepts it studied on the web, with their sources. It uses them in later answers. ${list.length} saved.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-act="clear-learned">Clear all</button>
    </div>
    <ul class="amem-list amem-learned">
      ${list.map((c, i) => ({ c, i })).reverse().slice(0, 60).map(({ c, i }) => `
        <li class="amem-item amem-concept" data-ci="${i}">
          <div><strong>${esc(c.term)}</strong>${c.topic ? ` <span class="amem-topic">${esc(c.topic)}</span>` : ''}<p>${esc(c.summary)}</p><small>${link(c.source)} · ${esc(c.learnedAt || '')}</small></div>
          <button type="button" class="btn btn-ghost btn-sm" data-act="forget-concept" aria-label="Forget this concept">Forget</button>
        </li>`).join('')}
    </ul>`;
}

export function renderAssistantMemory(container) {
  if (!container) return;
  let opened, owner;
  const commit = async fn => {
    const originalOwner = owner;
    try { await withMindWrite(() => { if (mindAccountKey() !== originalOwner) throw new Error('Your account changed. Reopen Preferences before editing memory.'); return fn(); }); return true; }
    catch (error) { showToast(error.message, 'error'); return false; }
  };
  const paint = () => {
    opened = readMind(); owner = mindAccountKey();
    const list = opened.entities.filter(isAssistantMemoryEntity).map(e => ({ id: e.id, text: e.content || e.name }));
    container.innerHTML = `
      <div class="amem">
        <div class="amem-head">
          <div>
            <h3 class="amem-title">What the Assistant remembers</h3>
            <p class="amem-hint">These memories live in Mind. The Assistant retrieves relevant ones when they help. You can edit them here or in Mind.</p>
          </div>
          ${list.length ? '<button type="button" class="btn btn-secondary btn-sm" data-act="clear">Clear all</button>' : ''}
        </div>
        <ul class="amem-list">
          ${list.length ? list.map((f, i) => `
            <li class="amem-item" data-i="${i}" data-id="${esc(f.id)}">
              <input class="tool-input amem-text" value="${esc(f.text)}" aria-label="Remembered fact ${i + 1}" maxlength="240">
              <button type="button" class="btn btn-ghost btn-sm" data-act="del" aria-label="Delete this fact">Delete</button>
            </li>`).join('') : '<li class="amem-empty">Nothing yet.</li>'}
        </ul>
        <form class="amem-add">
          <input class="tool-input" name="fact" placeholder="Add a fact, e.g. Quotes include 7.5% VAT" maxlength="240" aria-label="New fact">
          <button type="submit" class="btn btn-primary btn-sm">Add</button>
        </form>
        ${learnedHtml()}
      </div>`;
  };
  paint();
  container.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'clear') { if (await commit(() => save([]))) paint(); }
    if (act === 'forget-concept') {
      const i = Number(e.target.closest('[data-ci]').dataset.ci);
      const list = getLearned(); list.splice(i, 1); saveLearned(list); paint();
    }
    if (act === 'clear-learned') { saveLearned([]); paint(); }
    if (act === 'del') {
      const id = e.target.closest('[data-id]').dataset.id;
      if (await commit(() => forgetMindEntity(id))) paint();
    }
  });
  container.addEventListener('change', async (e) => {
    const li = e.target.closest('.amem-item');
    if (!li || !e.target.classList.contains('amem-text')) return;
    const text = e.target.value.trim();
    const graph = opened, id = li.dataset.id;
    if (await commit(() => text ? upsertMindEntity({ id, name: text.slice(0, 100), content: text }, { graph }) : forgetMindEntity(id))) paint();
  });
  container.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input[name="fact"]');
    const text = input.value.trim();
    if (!text) return;
    if (/\b(password|passcode|cvv|card number|account number|bvn|nin)\b|\b\d{10,19}\b/i.test(text)) {
      input.setCustomValidity('Passwords, card, account and ID numbers are not stored.'); input.reportValidity(); input.setCustomValidity(''); return;
    }
    if (await commit(() => { const list = getAssistantMemory(); list.push({ text, at: Date.now() }); save(list); })) paint();
  });
}
