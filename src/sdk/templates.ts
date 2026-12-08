import type { AppCategory, AppPermission, AppSourceBundle } from '@runtime/manifest';

export interface AppStarterTemplate {
  id: string;
  name: string;
  description: string;
  category: AppCategory;
  permissions: AppPermission[];
  svgIcon: string;
  source: AppSourceBundle;
}

export const SDK_TEMPLATES: AppStarterTemplate[] = [
  {
    id: 'blank-starter',
    name: 'Blank Application',
    description: 'Minimal monochromatic starter wired to Toolbox theme tokens and SDK lifecycle.',
    category: 'utilities',
    permissions: ['window:manage', 'notifications'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h5"/></svg>',
    source: {
      html: `<div class="app">
  <header class="head">
    <h1 id="title">Starter Application</h1>
    <span class="badge" id="theme-badge">light</span>
  </header>
  <p class="desc">Running inside an isolated Toolbox sandbox with zero access to the host DOM.</p>
  <div class="actions">
    <button id="notify-btn" class="btn">Send Notification</button>
    <button id="title-btn" class="btn btn-sec">Update Window Title</button>
  </div>
</div>`,
      css: `body { margin: 0; font-family: var(--tb-font-sans); background: var(--tb-surface); color: var(--tb-text); }
.app { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.head { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--tb-border); padding-bottom: 10px; }
h1 { margin: 0; font-size: 14px; font-weight: 600; }
.badge { font-size: 11px; padding: 2px 7px; border: 1px solid var(--tb-border); border-radius: 3px; background: var(--tb-surface-alt); }
.desc { margin: 0; font-size: 12.5px; color: var(--tb-text-secondary); }
.actions { display: flex; gap: 8px; }
.btn { height: 28px; padding: 0 11px; border: 1px solid var(--tb-accent); border-radius: 4px; background: var(--tb-accent); color: var(--tb-accent-fg); font-size: 12px; cursor: pointer; }
.btn-sec { background: var(--tb-surface-alt); color: var(--tb-text); border-color: var(--tb-border); }`,
      js: `const badge = document.getElementById('theme-badge');
badge.textContent = Toolbox.theme.get();
Toolbox.theme.onChange((t) => { badge.textContent = t; });

document.getElementById('notify-btn').addEventListener('click', async () => {
  await Toolbox.notifications.send({ title: 'Hello from Sandbox', body: 'Delivered securely through HostBridge.' });
});

document.getElementById('title-btn').addEventListener('click', async () => {
  await Toolbox.window.setTitle('Starter · Active');
});

Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'isolated-notes',
    name: 'Isolated Scratchpad',
    description: 'Persistent note scratchpad backed strictly by private per-app Toolbox.storage.',
    category: 'productivity',
    permissions: ['storage', 'clipboard:write', 'notifications'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4h9l4 4v12H6z"/><path d="M15 4v4h4M9 12h6M9 16h4"/></svg>',
    source: {
      html: `<div class="pad">
  <div class="bar">
    <span>Private Storage Partition</span>
    <div class="bar-actions">
      <span id="status">Loading...</span>
      <button id="copy-btn">Copy</button>
    </div>
  </div>
  <textarea id="editor" placeholder="Type notes stored privately to this application..."></textarea>
</div>`,
      css: `html, body { height: 100%; margin: 0; background: var(--tb-surface); color: var(--tb-text); font-family: var(--tb-font-sans); }
.pad { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid var(--tb-border); background: var(--tb-surface-alt); font-size: 12px; }
.bar-actions { display: flex; align-items: center; gap: 8px; }
#status { color: var(--tb-text-muted); font-size: 11px; }
button { height: 24px; padding: 0 9px; border: 1px solid var(--tb-border); border-radius: 4px; background: var(--tb-surface); color: var(--tb-text); font-size: 11.5px; cursor: pointer; }
textarea { flex: 1; border: none; padding: 12px; resize: none; background: var(--tb-surface); color: var(--tb-text); font: 13px/1.5 var(--tb-font-mono); outline: none; }`,
      js: `const editor = document.getElementById('editor');
const statusEl = document.getElementById('status');
let timer = null;

async function init() {
  const saved = await Toolbox.storage.get('note');
  editor.value = typeof saved === 'string' ? saved : '';
  statusEl.textContent = 'Synced locally';
  Toolbox.lifecycle.ready();
}

editor.addEventListener('input', () => {
  statusEl.textContent = 'Saving...';
  clearTimeout(timer);
  timer = setTimeout(async () => {
    await Toolbox.storage.set('note', editor.value);
    statusEl.textContent = 'Saved';
  }, 250);
});

document.getElementById('copy-btn').addEventListener('click', async () => {
  await Toolbox.clipboard.writeText(editor.value);
  await Toolbox.notifications.send({ title: 'Copied scratchpad to clipboard' });
});

init();`,
    },
  },
  {
    id: 'json-inspector',
    name: 'JSON Formatter & Validator',
    description: 'Monochromatic structured JSON validator with intent handler support.',
    category: 'development',
    permissions: ['clipboard:write', 'intents:receive'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 5c-1.5 0-2 1-2 2.5V10c0 1-1 2-2 2 1 0 2 1 2 2v2.5C6 18 6.5 19 8 19M16 5c1.5 0 2 1 2 2.5V10c0 1 1 2 2 2-1 0-2 1-2 2v2.5c0 1.5-.5 2.5-2 2.5"/></svg>',
    source: {
      html: `<div class="wrap">
  <div class="bar">
    <button id="fmt">Format</button>
    <button id="min">Minify</button>
    <button id="copy">Copy Output</button>
    <span id="msg">Ready</span>
  </div>
  <textarea id="input" spellcheck="false">{"toolbox":"v2","sandbox":true,"capabilities":["vfs","intents","storage"]}</textarea>
</div>`,
      css: `html, body { height: 100%; margin: 0; background: var(--tb-surface); color: var(--tb-text); font-family: var(--tb-font-sans); }
.wrap { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--tb-border); background: var(--tb-surface-alt); }
button { height: 24px; padding: 0 9px; border: 1px solid var(--tb-border); border-radius: 4px; background: var(--tb-surface); color: var(--tb-text); font-size: 11.5px; cursor: pointer; }
#msg { margin-left: auto; font-size: 11.5px; color: var(--tb-text-secondary); }
textarea { flex: 1; border: none; padding: 12px; resize: none; background: var(--tb-surface); color: var(--tb-text); font: 12.5px/1.5 var(--tb-font-mono); outline: none; }`,
      js: `const input = document.getElementById('input');
const msg = document.getElementById('msg');

function transform(indent) {
  try {
    const parsed = JSON.parse(input.value);
    input.value = JSON.stringify(parsed, null, indent);
    msg.textContent = indent ? 'Formatted valid JSON' : 'Minified valid JSON';
  } catch (err) {
    msg.textContent = err.message || 'Invalid JSON';
  }
}

document.getElementById('fmt').addEventListener('click', () => transform(2));
document.getElementById('min').addEventListener('click', () => transform(0));
document.getElementById('copy').addEventListener('click', async () => {
  await Toolbox.clipboard.writeText(input.value);
  msg.textContent = 'Copied';
});

Toolbox.intents.onHandle('inspect-json', (payload) => {
  if (typeof payload === 'string') input.value = payload;
  else if (payload != null) input.value = JSON.stringify(payload, null, 2);
  transform(2);
  return { formatted: true };
});

Toolbox.lifecycle.ready();`,
    },
  },
  {
    id: 'vfs-viewer',
    name: 'Workspace Directory Inspector',
    description: 'Read-only directory inspector demonstrating permission-checked VFS access.',
    category: 'files',
    permissions: ['fs:read'],
    svgIcon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l1.8 2H19.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/><path d="M8 13h8"/></svg>',
    source: {
      html: `<div class="wrap">
  <div class="bar">
    <input id="path" value="/home/Documents" />
    <button id="load">List Directory</button>
  </div>
  <ul id="list"></ul>
</div>`,
      css: `html, body { height: 100%; margin: 0; background: var(--tb-surface); color: var(--tb-text); font-family: var(--tb-font-sans); }
.wrap { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--tb-border); background: var(--tb-surface-alt); }
input { flex: 1; height: 26px; padding: 0 8px; border: 1px solid var(--tb-border); border-radius: 4px; background: var(--tb-surface); color: var(--tb-text); font: 12px var(--tb-font-mono); }
button { height: 26px; padding: 0 10px; border: 1px solid var(--tb-accent); border-radius: 4px; background: var(--tb-accent); color: var(--tb-accent-fg); font-size: 12px; cursor: pointer; }
ul { list-style: none; margin: 0; padding: 8px; overflow: auto; font: 12.5px var(--tb-font-mono); }
li { padding: 6px 8px; border-bottom: 1px solid var(--tb-border-subtle); display: flex; justify-content: space-between; }`,
      js: `const pathInput = document.getElementById('path');
const listEl = document.getElementById('list');

async function load() {
  listEl.innerHTML = '';
  try {
    const entries = await Toolbox.fs.readdir(pathInput.value);
    for (const item of entries) {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.textContent = item.kind === 'directory' ? item.name + '/' : item.name;
      const right = document.createElement('span');
      right.textContent = item.size + ' B';
      li.append(left, right);
      listEl.appendChild(li);
    }
  } catch (err) {
    const li = document.createElement('li');
    li.textContent = 'Error: ' + err.message;
    listEl.appendChild(li);
  }
}

document.getElementById('load').addEventListener('click', load);
Toolbox.lifecycle.ready();`,
    },
  },
];
