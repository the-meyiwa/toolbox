/* ============================================================
   TOOLBOX — Starter Module Templates
   Clean, theme-aware blueprints for declarative & interactive Modules.
   ============================================================ */

export const MODULE_TEMPLATES = Object.freeze([
  {
    id: 'tpl-margin-calculator',
    name: 'Profit Margin Calculator',
    description: 'Calculate gross profit, margin percentage and tax-inclusive selling price',
    category: 'business',
    kind: 'declarative',
    iconKey: 'calculator',
    layout: 'standard',
    keywords: ['margin', 'profit', 'pricing', 'markup', 'tax', 'business'],
    intents: ['calculate profit margin', 'price an item with tax'],
    accepts: [],
    produces: ['text'],
    permissions: [],
    definition: {
      inputs: [
        { id: 'cost', label: 'Unit cost', type: 'number', defaultValue: '25' },
        { id: 'price', label: 'Selling price', type: 'number', defaultValue: '45' },
        { id: 'tax', label: 'Sales tax (%)', type: 'number', defaultValue: '7.5' },
      ],
      outputs: [
        { label: 'Gross profit', operation: 'calculate', expression: 'price - cost', decimals: 2 },
        { label: 'Margin (%)', operation: 'calculate', expression: '((price - cost) / price) * 100', decimals: 2 },
        { label: 'Markup (%)', operation: 'calculate', expression: '((price - cost) / cost) * 100', decimals: 2 },
        { label: 'Price with tax', operation: 'calculate', expression: 'price * (1 + tax / 100)', decimals: 2 },
      ],
    },
  },
  {
    id: 'tpl-focus-checklist',
    name: 'Quick Checklist',
    description: 'Save a persistent checklist with progress tracking on your device',
    category: 'everyday',
    kind: 'sandbox',
    iconKey: 'checklist',
    layout: 'standard',
    keywords: ['checklist', 'todo', 'tasks', 'focus', 'daily'],
    intents: ['track a quick checklist', 'keep daily tasks'],
    accepts: ['text'],
    produces: ['markdown'],
    permissions: ['storage', 'clipboard'],
    source: {
      html: `<div class="mod-wrap">
  <form id="add-form" class="mod-row">
    <input id="item-input" type="text" class="mod-input" placeholder="Add an item…" maxlength="160" autocomplete="off">
    <button type="submit" class="mod-btn mod-primary">Add</button>
  </form>
  <div class="mod-meta">
    <span id="summary">0 items</span>
    <div class="mod-actions">
      <button type="button" id="copy-btn" class="mod-btn">Copy Markdown</button>
      <button type="button" id="clear-btn" class="mod-btn">Clear done</button>
    </div>
  </div>
  <ul id="list" class="mod-list"></ul>
</div>`,
      css: `.mod-wrap { display: flex; flex-direction: column; gap: 14px; }
.mod-row { display: flex; gap: 8px; }
.mod-input { flex: 1; min-width: 0; height: 38px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-ui, 12px); background: var(--surface); color: var(--text); font: inherit; }
.mod-btn { height: 38px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: var(--radius-ui, 12px); background: var(--surface); color: var(--text); font: 600 13px/1 inherit; cursor: pointer; }
.mod-btn.mod-primary { background: var(--ink); color: var(--text-inverse); border-color: var(--ink); }
.mod-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--text-2); }
.mod-actions { display: flex; gap: 6px; }
.mod-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.mod-item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-ui, 12px); background: var(--surface); }
.mod-item.done span { text-decoration: line-through; color: var(--text-3); }
.mod-item span { flex: 1; min-width: 0; word-break: break-word; }
.mod-del { border: 0; background: none; color: var(--text-3); font: 600 12px inherit; cursor: pointer; }`,
      js: `const listEl = document.getElementById('list');
const inputEl = document.getElementById('item-input');
const summaryEl = document.getElementById('summary');
let items = [];

async function load() {
  const saved = await Toolbox.storage.get('items');
  if (Array.isArray(saved)) items = saved;
  render();
}

async function persist() {
  await Toolbox.storage.set('items', items);
}

function render() {
  listEl.innerHTML = '';
  const doneCount = items.filter(i => i.done).length;
  summaryEl.textContent = items.length ? doneCount + ' of ' + items.length + ' done' : 'No items yet';
  items.forEach((item, idx) => {
    const li = document.createElement('li');
    li.className = 'mod-item' + (item.done ? ' done' : '');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!item.done;
    cb.onchange = async () => { items[idx].done = cb.checked; await persist(); render(); };
    const span = document.createElement('span');
    span.textContent = item.text;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mod-del';
    del.textContent = 'Remove';
    del.onclick = async () => { items.splice(idx, 1); await persist(); render(); };
    li.append(cb, span, del);
    listEl.appendChild(li);
  });
}

document.getElementById('add-form').onsubmit = async (e) => {
  e.preventDefault();
  const text = inputEl.value.trim();
  if (!text) return;
  items.unshift({ text, done: false });
  inputEl.value = '';
  await persist();
  render();
};

document.getElementById('clear-btn').onclick = async () => {
  items = items.filter(i => !i.done);
  await persist();
  render();
};

document.getElementById('copy-btn').onclick = async () => {
  const md = items.map(i => (i.done ? '- [x] ' : '- [ ] ') + i.text).join('\\n');
  await Toolbox.clipboard.writeText(md);
  Toolbox.toast('Copied checklist as Markdown', 'success');
};

load();`,
    },
  },
  {
    id: 'tpl-csv-markdown-table',
    name: 'CSV to Markdown Table',
    description: 'Turn comma- or tab-separated text into a clean Markdown table',
    category: 'text',
    kind: 'sandbox',
    iconKey: 'table',
    layout: 'standard',
    keywords: ['csv', 'markdown', 'table', 'convert', 'rows'],
    intents: ['convert csv to markdown table', 'format table from lines'],
    accepts: ['csv', 'text'],
    produces: ['markdown', 'text'],
    permissions: ['artifacts', 'clipboard'],
    source: {
      html: `<div class="tbl-wrap">
  <textarea id="src" class="tbl-box" rows="6" placeholder="Name, Role, Location&#10;Ada, Engineer, Lagos&#10;Tunde, Designer, Abuja"></textarea>
  <div class="tbl-bar">
    <button type="button" id="copy-btn" class="tbl-btn primary">Copy Markdown</button>
    <button type="button" id="save-btn" class="tbl-btn">Prepare Handoff</button>
  </div>
  <pre id="out" class="tbl-out"></pre>
</div>`,
      css: `.tbl-wrap { display: flex; flex-direction: column; gap: 12px; }
.tbl-box, .tbl-out { width: 100%; box-sizing: border-box; padding: 12px; border: 1px solid var(--line); border-radius: var(--radius-ui, 12px); background: var(--surface); color: var(--text); font: 13px/1.5 var(--font-mono, monospace); }
.tbl-out { background: var(--surface-2); margin: 0; overflow: auto; white-space: pre; }
.tbl-bar { display: flex; gap: 8px; flex-wrap: wrap; }
.tbl-btn { height: 36px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: var(--radius-ui, 12px); background: var(--surface); color: var(--text); font: 600 13px inherit; cursor: pointer; }
.tbl-btn.primary { background: var(--ink); color: var(--text-inverse); border-color: var(--ink); }`,
      js: `const srcEl = document.getElementById('src');
const outEl = document.getElementById('out');

function toMarkdown(raw) {
  const lines = raw.trim().split(/\\r?\\n/).filter(Boolean);
  if (!lines.length) return '';
  const sep = lines[0].includes('\\t') ? '\\t' : ',';
  const rows = lines.map(l => l.split(sep).map(c => c.trim().replace(/\\|/g, '\\\\|')));
  const cols = Math.max(...rows.map(r => r.length));
  const pad = r => Array.from({ length: cols }, (_, i) => r[i] || '');
  const head = pad(rows[0]);
  const rule = head.map(() => '---');
  const body = rows.slice(1).map(pad);
  return [head, rule, ...body].map(r => '| ' + r.join(' | ') + ' |').join('\\n');
}

function update() {
  const md = toMarkdown(srcEl.value);
  outEl.textContent = md || 'Enter rows above to generate a Markdown table.';
  if (md) Toolbox.artifacts.setOutput({ kind: 'markdown', name: 'table.md', text: md });
}

srcEl.addEventListener('input', update);
document.getElementById('copy-btn').onclick = async () => {
  const md = toMarkdown(srcEl.value);
  if (!md) return;
  await Toolbox.clipboard.writeText(md);
  Toolbox.toast('Markdown table copied', 'success');
};
document.getElementById('save-btn').onclick = async () => {
  const md = toMarkdown(srcEl.value);
  if (!md) return;
  await Toolbox.artifacts.setOutput({ kind: 'markdown', name: 'table.md', text: md });
  Toolbox.toast('Output ready for Send to…', 'success');
};

Toolbox.artifacts.getIncoming().then(item => {
  if (item && item.text) srcEl.value = item.text;
  else srcEl.value = 'Name, Role, Location\\nAda, Engineer, Lagos\\nTunde, Designer, Abuja';
  update();
});`,
    },
  },
  {
    id: 'tpl-blank-sandbox',
    name: 'Blank Interactive Module',
    description: 'Start clean with HTML, CSS, JavaScript and the Toolbox SDK',
    category: 'developer',
    kind: 'sandbox',
    iconKey: 'code',
    layout: 'standard',
    keywords: ['starter', 'blank', 'custom', 'html', 'javascript'],
    intents: ['start a blank interactive module'],
    accepts: [],
    produces: ['text'],
    permissions: ['storage'],
    source: {
      html: `<div class="card">
  <h2>Hello from Toolbox</h2>
  <p>Edit HTML, CSS, and JavaScript on the left to shape this Module.</p>
  <button type="button" id="ping">Test SDK</button>
  <p id="status" class="muted"></p>
</div>`,
      css: `.card { padding: 18px; border: 1px solid var(--line); border-radius: var(--radius-ui, 12px); background: var(--surface); display: flex; flex-direction: column; gap: 10px; }
.card h2 { margin: 0; font-size: 17px; }
.card p { margin: 0; color: var(--text-2); font-size: 14px; }
.card button { align-self: flex-start; height: 36px; padding: 0 14px; border: 0; border-radius: var(--radius-ui, 12px); background: var(--ink); color: var(--text-inverse); font: 600 13px inherit; cursor: pointer; }
.muted { font-size: 13px; color: var(--text-3); }`,
      js: `const statusEl = document.getElementById('status');
Toolbox.storage.get('clicks').then(count => {
  const n = Number(count) || 0;
  statusEl.textContent = 'Button clicked ' + n + ' time' + (n === 1 ? '' : 's') + '.';
  document.getElementById('ping').onclick = async () => {
    const next = (Number(await Toolbox.storage.get('clicks')) || 0) + 1;
    await Toolbox.storage.set('clicks', next);
    statusEl.textContent = 'Button clicked ' + next + ' time' + (next === 1 ? '' : 's') + '.';
    Toolbox.toast('Saved (' + next + ')', 'success');
  };
});`,
    },
  },
]);
