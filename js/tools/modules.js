/* ============================================================
   TOOLBOX — Modules Hub & Module Studio
   Manage, build, remix, import and export custom Toolbox Modules.
   ============================================================ */

import { CATEGORIES } from '../registry/schema.js';
import { KINDS } from '../registry/kinds.js';
import { CATEGORY_LABELS } from '../registry/index.js';
import {
  MODULE_ICON_PRESETS,
  MODULE_PERMISSIONS,
  PERMISSION_IDS,
  normalizeModuleId,
  parseModulePackage,
  validateModuleManifest,
} from '../lib/modules/schema.js';
import { MODULE_TEMPLATES } from '../lib/modules/templates.js';
import {
  deleteModule,
  exportModulePackage,
  forkModule,
  getModule,
  importModulePackage,
  listModules,
  onModulesChange,
  rollbackModule,
  saveModule,
  setModuleEnabled,
  syncModulesFromAccount,
} from '../lib/modules/store.js';
import { renderModulePreview } from '../lib/modules/runtime.js';
import { icon } from '../lib/icons.js';
import { tbConfirm } from '../lib/dialog.js';
import { showToast } from '../utils.js';
import { getCurrentUser } from '../lib/supabase.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DECL_OPS = [
  { id: 'calculate', label: 'Calculate expression' },
  { id: 'template', label: 'Text template' },
  { id: 'uppercase', label: 'Uppercase' },
  { id: 'lowercase', label: 'Lowercase' },
  { id: 'titlecase', label: 'Title Case' },
  { id: 'trim', label: 'Trim whitespace' },
  { id: 'slug', label: 'URL slug' },
  { id: 'word_count', label: 'Word count' },
  { id: 'character_count', label: 'Character count' },
  { id: 'sort_lines', label: 'Sort lines' },
  { id: 'unique_lines', label: 'Unique lines' },
  { id: 'replace', label: 'Find & replace' },
];

const PUBLIC_CATEGORIES = CATEGORIES.filter(c => c.id !== 'private').sort((a, b) => a.order - b.order);
const HANDOFF_KINDS = ['text', 'markdown', 'csv', 'json', 'html', 'code'];

const SDK_SNIPPETS = {
  storage: `const saved = await Toolbox.storage.get('state');\nawait Toolbox.storage.set('state', { updatedAt: Date.now() });`,
  clipboard: `await Toolbox.clipboard.writeText('Copied from Module');\nToolbox.toast('Copied', 'success');`,
  artifacts: `const incoming = await Toolbox.artifacts.getIncoming();\nawait Toolbox.artifacts.setOutput({ kind: 'text', name: 'output.txt', text: 'Result' });`,
  files: `const files = await Toolbox.files.list('/Home');`,
};

function defaultDeclarativeDefinition() {
  return {
    inputs: [
      { id: 'amount', label: 'Value', type: 'number', defaultValue: '100' },
      { id: 'rate', label: 'Percent (%)', type: 'number', defaultValue: '15' },
    ],
    outputs: [
      { label: 'Result', operation: 'calculate', expression: 'amount * (rate / 100)', decimals: 2 },
    ],
  };
}

function defaultSandboxSource() {
  return {
    html: '<div class="wrap">\n  <h3>Custom Module</h3>\n  <p id="out">Ready</p>\n</div>',
    css: '.wrap { padding: 14px; border: 1px solid var(--line); border-radius: var(--radius-ui); background: var(--surface); }',
    js: "document.getElementById('out').textContent = 'Running on your device.';",
  };
}

function draftFromTemplate(tpl) {
  return {
    id: null,
    name: tpl.name,
    version: '1.0.0',
    description: tpl.description,
    category: tpl.category || 'everyday',
    kind: tpl.kind || 'sandbox',
    iconKey: tpl.iconKey || 'cube',
    icon: MODULE_ICON_PRESETS[tpl.iconKey || 'cube'] || MODULE_ICON_PRESETS.cube,
    layout: tpl.layout || 'standard',
    keywords: [...(tpl.keywords || [])],
    intents: [...(tpl.intents || [])],
    accepts: [...(tpl.accepts || [])],
    produces: [...(tpl.produces || [])],
    permissions: [...(tpl.permissions || [])],
    enabled: true,
    definition: tpl.kind === 'declarative' ? structuredClone(tpl.definition) : null,
    source: tpl.kind === 'sandbox' ? { ...tpl.source } : null,
    revisions: [],
    isSaved: false,
  };
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default {
  ownFileChrome: true,

  render(container, ctx = {}) {
    let view = 'library';
    let filterQuery = '';
    let filterType = 'all';
    let studioTab = 'build';
    let codeSubTab = 'html';
    let draft = null;
    let pendingImport = null;
    let studioError = '';
    let previewDestroy = null;
    let previewTimer = null;
    let modulesCache = [];

    const root = document.createElement('div');
    root.className = 'mod-hub';
    container.innerHTML = '';
    container.appendChild(root);

    const clearPreview = () => {
      clearTimeout(previewTimer);
      previewTimer = null;
      try { previewDestroy?.(); } catch {}
      previewDestroy = null;
    };

    const handleIncomingArtifact = async (item) => {
      if (!item) return;
      let text = item.text;
      if (text == null && item.content instanceof Blob) text = await item.content.text();
      else if (text == null && item.blob instanceof Blob) text = await item.blob.text();

      if ((item.kind === 'html' || /\.html?$/i.test(item.name || '')) && text != null) {
        pendingImport = {
          kind: 'html',
          name: item.name || 'Imported HTML Module',
          text: String(text),
        };
        view = 'library';
        renderView();
        return;
      }
      const raw = text ?? item.content;
      if (!raw || typeof raw !== 'string') return;
      try {
        const parsed = parseModulePackage(raw);
        pendingImport = { kind: 'module', manifest: parsed };
        view = 'library';
        renderView();
      } catch (err) {
        showToast(err?.message || 'Could not read that Module file.', 'error');
      }
    };
    this._handleIncoming = handleIncomingArtifact;

    const schedulePreview = (immediate = false) => {
      clearTimeout(previewTimer);
      const run = () => {
        const stage = root.querySelector('[data-studio-preview]');
        const statusEl = root.querySelector('[data-preview-status]');
        if (!stage || !draft) return;
        try {
          const validated = validateModuleManifest({
            ...draft,
            id: draft.id || normalizeModuleId(draft.name || 'preview'),
            name: draft.name || 'Preview Module',
          });
          clearPreview();
          previewDestroy = renderModulePreview(stage, validated);
          if (statusEl) statusEl.textContent = validated.kind === 'declarative' ? 'Declarative live preview' : 'Isolated preview';
          studioError = '';
          const alertEl = root.querySelector('[data-studio-alert]');
          if (alertEl) alertEl.hidden = true;
        } catch (err) {
          if (statusEl) statusEl.textContent = err?.message || 'Waiting for valid definition';
        }
      };
      if (immediate) run();
      else previewTimer = setTimeout(run, 320);
    };

    const openEditor = async (modOrDraft) => {
      clearPreview();
      if (typeof modOrDraft === 'string') {
        const loaded = await getModule(modOrDraft);
        if (!loaded) {
          showToast('That Module was not found.', 'error');
          view = 'library';
          renderView();
          return;
        }
        draft = { ...structuredClone(loaded), isSaved: true };
      } else if (modOrDraft) {
        draft = { ...structuredClone(modOrDraft), isSaved: Boolean(modOrDraft.isSaved) };
      } else {
        draft = draftFromTemplate(MODULE_TEMPLATES[3]);
      }
      studioTab = 'build';
      codeSubTab = 'html';
      studioError = '';
      view = 'studio';
      renderView();
      schedulePreview(true);
    };

    const renderLibrary = () => {
      clearPreview();
      const q = filterQuery.trim().toLowerCase();
      const filtered = modulesCache.filter(m => {
        if (filterType === 'enabled' && m.enabled === false) return false;
        if (filterType === 'declarative' && m.kind !== 'declarative') return false;
        if (filterType === 'sandbox' && m.kind !== 'sandbox') return false;
        if (!q) return true;
        return `${m.name} ${m.description} ${(m.keywords || []).join(' ')}`.toLowerCase().includes(q);
      });

      const importBanner = pendingImport ? `
        <div class="mod-import-banner" role="region" aria-label="Pending Module import">
          <div class="mod-import-info">
            <strong>${pendingImport.kind === 'module' ? `Install “${esc(pendingImport.manifest.name)}” (v${esc(pendingImport.manifest.version)})` : `Open “${esc(pendingImport.name)}” in Module Studio`}</strong>
            <p>${pendingImport.kind === 'module'
              ? `${pendingImport.manifest.kind === 'declarative' ? 'Declarative Module' : 'Interactive Module'} · ${pendingImport.manifest.permissions.length ? `Permissions: ${pendingImport.manifest.permissions.join(', ')}` : 'No extra permissions requested'}`
              : 'Convert imported HTML into an interactive Module you can customize and install.'}</p>
          </div>
          <div class="mod-import-actions">
            ${pendingImport.kind === 'module'
              ? `<button type="button" class="btn btn-primary btn-sm" data-confirm-import>Install Module</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-inspect-import>Inspect in Studio</button>`
              : `<button type="button" class="btn btn-primary btn-sm" data-inspect-import>Open in Studio</button>`}
            <button type="button" class="btn btn-secondary btn-sm" data-dismiss-import>Dismiss</button>
          </div>
        </div>` : '';

      const installedHtml = filtered.length ? `
        <div class="mod-grid">
          ${filtered.map(m => {
            const permsCount = (m.permissions || []).length;
            const kindLabel = m.kind === 'declarative' ? 'Declarative' : 'Interactive';
            return `
              <article class="mod-card ${m.enabled === false ? 'is-disabled' : ''}" data-mod-id="${esc(m.id)}">
                <div>
                  <div class="mod-card-top">
                    <div class="mod-card-icon" aria-hidden="true">${m.icon || MODULE_ICON_PRESETS.cube}</div>
                    <div class="mod-card-title-wrap">
                      <div class="mod-card-title-row">
                        <h3 class="mod-card-name" title="${esc(m.name)}">${esc(m.name)}</h3>
                        <span class="mod-pill mod-pill-muted">v${esc(m.version)}</span>
                      </div>
                      <p class="mod-card-desc">${esc(m.description)}</p>
                    </div>
                    <label class="mod-switch" title="${m.enabled === false ? 'Enable Module' : 'Disable Module'}">
                      <input type="checkbox" ${m.enabled === false ? '' : 'checked'} data-toggle-mod="${esc(m.id)}" aria-label="Toggle ${esc(m.name)}">
                      <span></span>
                    </label>
                  </div>
                </div>
                <div class="mod-card-meta">
                  <span class="mod-pill">${esc(CATEGORY_LABELS[m.category] || m.category)}</span>
                  <span class="mod-pill mod-pill-muted">${kindLabel}</span>
                  <span class="mod-pill mod-pill-muted">${permsCount ? `${permsCount} perm${permsCount === 1 ? '' : 's'}` : 'Isolated'}</span>
                </div>
                <div class="mod-card-foot">
                  <div class="mod-card-actions">
                    ${m.enabled === false ? '' : `<a class="btn btn-primary btn-sm" href="#${esc(m.id)}">Open</a>`}
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-mod="${esc(m.id)}">Edit</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-fork-mod="${esc(m.id)}">Remix</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-export-mod="${esc(m.id)}">Export</button>
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm mod-btn-ghost-danger" data-delete-mod="${esc(m.id)}">Delete</button>
                </div>
              </article>`;
          }).join('')}
        </div>` : `
        <div class="mod-empty">
          <h3>${modulesCache.length ? 'No matching Modules' : 'No custom Modules installed yet'}</h3>
          <p>${modulesCache.length
            ? 'Clear your filter or create a new Module from scratch.'
            : 'Build your own tools from scratch, import a .tbmod file, or ask the Assistant to build a Module for you.'}</p>
          <button type="button" class="btn btn-primary btn-sm" data-new-module>Create your first Module</button>
        </div>`;

      const templatesHtml = `
        <section>
          <div class="mod-section-head">
            <h2 class="mod-section-title">Starter templates</h2>
            <p class="mod-section-sub">Open a blueprint in Module Studio and customize it</p>
          </div>
          <div class="mod-grid">
            ${MODULE_TEMPLATES.map(tpl => `
              <article class="mod-card">
                <div class="mod-card-top">
                  <div class="mod-card-icon" aria-hidden="true">${MODULE_ICON_PRESETS[tpl.iconKey] || MODULE_ICON_PRESETS.cube}</div>
                  <div class="mod-card-title-wrap">
                    <div class="mod-card-title-row">
                      <h3 class="mod-card-name">${esc(tpl.name)}</h3>
                      <span class="mod-pill mod-pill-muted">${tpl.kind === 'declarative' ? 'Declarative' : 'Interactive'}</span>
                    </div>
                    <p class="mod-card-desc">${esc(tpl.description)}</p>
                  </div>
                </div>
                <div class="mod-card-foot">
                  <span class="mod-pill">${esc(CATEGORY_LABELS[tpl.category] || tpl.category)}</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-use-template="${esc(tpl.id)}">Use template</button>
                </div>
              </article>`).join('')}
          </div>
        </section>`;

      root.innerHTML = `
        <div class="mod-toolbar">
          <div class="mod-filters">
            <div class="mod-search-box">
              ${icon('search', { size: 15 })}
              <input type="search" class="mod-search-input" value="${esc(filterQuery)}" placeholder="Search Modules…" aria-label="Search installed Modules" data-mod-search>
            </div>
            <div class="mod-seg" role="tablist" aria-label="Filter Modules">
              ${[['all', 'All'], ['enabled', 'Enabled'], ['declarative', 'Declarative'], ['sandbox', 'Interactive']].map(([id, label]) => `
                <button type="button" class="mod-seg-btn ${filterType === id ? 'is-active' : ''}" data-filter-type="${id}">${label}</button>`).join('')}
            </div>
          </div>
          <div class="mod-toolbar-actions">
            <input type="file" accept=".tbmod,.json,application/json" hidden data-import-file>
            <button type="button" class="btn btn-secondary btn-sm" data-ask-assistant>${icon('assistant', { size: 14 })}<span>Ask Assistant</span></button>
            <button type="button" class="btn btn-secondary btn-sm" data-trigger-import>${icon('upload', { size: 14 })}<span>Import .tbmod</span></button>
            <button type="button" class="btn btn-primary btn-sm" data-new-module>${icon('plus', { size: 14 })}<span>New Module</span></button>
          </div>
        </div>
        ${importBanner}
        <section>
          <div class="mod-section-head">
            <h2 class="mod-section-title">Installed Modules (${modulesCache.length})</h2>
            <p class="mod-section-sub">Saved on your device${getCurrentUser() ? ' and synced to your account' : ''}</p>
          </div>
          ${installedHtml}
        </section>
        ${templatesHtml}`;
    };

    const renderStudioLeftBody = () => {
      if (studioTab === 'build') {
        if (draft.kind === 'declarative') {
          const def = draft.definition || defaultDeclarativeDefinition();
          const inputOptions = (def.inputs || []).map(i => `<option value="${esc(i.id)}">${esc(i.label || i.id)} (${esc(i.id)})</option>`).join('');
          return `
            <div class="mod-decl-list">
              <div class="mod-section-head">
                <h3 class="mod-section-title">Inputs (${def.inputs.length})</h3>
                <button type="button" class="btn btn-secondary btn-sm" data-add-input>${icon('plus', { size: 13 })}<span>Add input</span></button>
              </div>
              ${def.inputs.map((inp, idx) => `
                <div class="mod-decl-row-card">
                  <div class="mod-decl-row-head">
                    <span>Input ${idx + 1}</span>
                    ${def.inputs.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm mod-btn-ghost-danger" data-del-input="${idx}">Remove</button>` : ''}
                  </div>
                  <div class="mod-form-grid">
                    <label class="mod-field"><span>Identifier (e.g. cost)</span><input type="text" class="tool-input" data-inp-idx="${idx}" data-inp-k="id" value="${esc(inp.id)}"></label>
                    <label class="mod-field"><span>Label</span><input type="text" class="tool-input" data-inp-idx="${idx}" data-inp-k="label" value="${esc(inp.label)}"></label>
                    <label class="mod-field"><span>Type</span>
                      <select class="tool-select" data-inp-idx="${idx}" data-inp-k="type">
                        <option value="number" ${inp.type === 'number' ? 'selected' : ''}>Number</option>
                        <option value="text" ${inp.type === 'text' ? 'selected' : ''}>Text</option>
                        <option value="select" ${inp.type === 'select' ? 'selected' : ''}>Select</option>
                      </select>
                    </label>
                    <label class="mod-field"><span>Default value</span><input type="text" class="tool-input" data-inp-idx="${idx}" data-inp-k="defaultValue" value="${esc(inp.defaultValue ?? '')}"></label>
                    ${inp.type === 'select' ? `<label class="mod-field mod-span-2"><span>Options (comma-separated)</span><input type="text" class="tool-input" data-inp-idx="${idx}" data-inp-k="options" value="${esc((inp.options || []).join(', '))}"></label>` : ''}
                  </div>
                </div>`).join('')}
            </div>
            <div class="mod-decl-list">
              <div class="mod-section-head">
                <h3 class="mod-section-title">Outputs (${def.outputs.length})</h3>
                <button type="button" class="btn btn-secondary btn-sm" data-add-output>${icon('plus', { size: 13 })}<span>Add output</span></button>
              </div>
              ${def.outputs.map((out, idx) => `
                <div class="mod-decl-row-card">
                  <div class="mod-decl-row-head">
                    <span>Output ${idx + 1}</span>
                    ${def.outputs.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm mod-btn-ghost-danger" data-del-output="${idx}">Remove</button>` : ''}
                  </div>
                  <div class="mod-form-grid">
                    <label class="mod-field"><span>Label</span><input type="text" class="tool-input" data-out-idx="${idx}" data-out-k="label" value="${esc(out.label)}"></label>
                    <label class="mod-field"><span>Operation</span>
                      <select class="tool-select" data-out-idx="${idx}" data-out-k="operation">
                        ${DECL_OPS.map(op => `<option value="${op.id}" ${out.operation === op.id ? 'selected' : ''}>${esc(op.label)}</option>`).join('')}
                      </select>
                    </label>
                    ${out.operation === 'calculate' ? `
                      <label class="mod-field"><span>Expression</span><input type="text" class="tool-input" data-out-idx="${idx}" data-out-k="expression" value="${esc(out.expression || '')}" placeholder="e.g. price - cost"></label>
                      <label class="mod-field"><span>Decimals</span><input type="number" min="0" max="10" class="tool-input" data-out-idx="${idx}" data-out-k="decimals" value="${esc(out.decimals ?? 2)}"></label>` : out.operation === 'template' ? `
                      <label class="mod-field mod-span-2"><span>Template (use {input_id})</span><input type="text" class="tool-input" data-out-idx="${idx}" data-out-k="template" value="${esc(out.template || '')}" placeholder="Total for {name}: {amount}"></label>` : `
                      <label class="mod-field"><span>Source input</span>
                        <select class="tool-select" data-out-idx="${idx}" data-out-k="source">
                          ${inputOptions}
                        </select>
                      </label>
                      ${out.operation === 'replace' ? `
                        <label class="mod-field"><span>Find</span><input type="text" class="tool-input" data-out-idx="${idx}" data-out-k="find" value="${esc(out.find || '')}"></label>
                        <label class="mod-field mod-span-2"><span>Replace with</span><input type="text" class="tool-input" data-out-idx="${idx}" data-out-k="replacement" value="${esc(out.replacement || '')}"></label>` : ''}`}
                  </div>
                </div>`).join('')}
            </div>`;
        }

        const src = draft.source || defaultSandboxSource();
        return `
          <div class="mod-pane-head">
            <div class="mod-seg" role="tablist" aria-label="Source files">
              ${[['html', 'HTML'], ['css', 'CSS'], ['js', 'JavaScript']].map(([id, label]) => `
                <button type="button" class="mod-seg-btn ${codeSubTab === id ? 'is-active' : ''}" data-code-tab="${id}">${label}</button>`).join('')}
            </div>
            <span class="mod-pill mod-pill-muted">Sandboxed runtime</span>
          </div>
          <textarea class="mod-code-area" spellcheck="false" data-code-editor aria-label="${codeSubTab.toUpperCase()} source">${esc(src[codeSubTab] ?? '')}</textarea>
          ${codeSubTab === 'js' ? `
            <div class="mod-sdk-bar">
              <span>Insert SDK snippet:</span>
              <button type="button" class="btn btn-secondary btn-sm" data-insert-sdk="storage">Storage</button>
              <button type="button" class="btn btn-secondary btn-sm" data-insert-sdk="clipboard">Clipboard</button>
              <button type="button" class="btn btn-secondary btn-sm" data-insert-sdk="artifacts">Handoff</button>
              <button type="button" class="btn btn-secondary btn-sm" data-insert-sdk="files">Files</button>
            </div>` : ''}`;
      }

      if (studioTab === 'details') {
        return `
          <div class="mod-form-grid">
            <label class="mod-field"><span>Name</span><input type="text" class="tool-input" maxlength="64" data-meta="name" value="${esc(draft.name)}"></label>
            <label class="mod-field"><span>Version</span><input type="text" class="tool-input" maxlength="20" data-meta="version" value="${esc(draft.version || '1.0.0')}" placeholder="1.0.0"></label>
            <label class="mod-field mod-span-2"><span>Description</span><input type="text" class="tool-input" maxlength="160" data-meta="description" value="${esc(draft.description)}"></label>
            <label class="mod-field"><span>Category</span>
              <select class="tool-select" data-meta="category">
                ${PUBLIC_CATEGORIES.map(c => `<option value="${c.id}" ${draft.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
              </select>
            </label>
            <label class="mod-field"><span>Type</span>
              <select class="tool-select" data-meta="kind">
                <option value="declarative" ${draft.kind === 'declarative' ? 'selected' : ''}>Declarative (Inputs → Outputs)</option>
                <option value="sandbox" ${draft.kind === 'sandbox' ? 'selected' : ''}>Interactive (HTML / CSS / JS)</option>
              </select>
            </label>
            <label class="mod-field"><span>Layout</span>
              <select class="tool-select" data-meta="layout">
                <option value="standard" ${draft.layout !== 'wide' ? 'selected' : ''}>Standard</option>
                <option value="wide" ${draft.layout === 'wide' ? 'selected' : ''}>Wide workbench</option>
              </select>
            </label>
            <label class="mod-field"><span>Keywords (comma-separated)</span><input type="text" class="tool-input" data-meta="keywords" value="${esc((draft.keywords || []).join(', '))}"></label>
            <div class="mod-field mod-span-2">
              <span>Icon</span>
              <div class="mod-icon-grid">
                ${Object.entries(MODULE_ICON_PRESETS).map(([k, svg]) => `
                  <button type="button" class="mod-icon-pick ${draft.iconKey === k ? 'is-selected' : ''}" data-pick-icon="${k}" title="${esc(k)}">${svg}</button>`).join('')}
              </div>
            </div>
            <div class="mod-field mod-span-2">
              <span>Accepts work kinds (for Open in…)</span>
              <div class="mod-kinds-grid">
                ${HANDOFF_KINDS.map(k => `
                  <label class="mod-kind-check">
                    <input type="checkbox" data-accept-kind="${k}" ${(draft.accepts || []).includes(k) ? 'checked' : ''}>
                    <span>${esc(KINDS[k]?.label || k)}</span>
                  </label>`).join('')}
              </div>
            </div>
          </div>`;
      }

      if (studioTab === 'permissions') {
        return `
          <p class="mod-section-sub">Grant only what this Module genuinely needs.</p>
          <div class="mod-perm-list">
            ${PERMISSION_IDS.map(pid => {
              const perm = MODULE_PERMISSIONS[pid];
              const checked = (draft.permissions || []).includes(pid);
              return `
                <label class="mod-perm-item">
                  <input type="checkbox" data-perm="${pid}" ${checked ? 'checked' : ''}>
                  <span class="mod-perm-copy">
                    <span class="mod-perm-title">
                      <span>${esc(perm.label)}</span>
                      ${perm.risk === 'elevated' ? '<span class="mod-pill">Online</span>' : ''}
                    </span>
                    <span class="mod-perm-desc">${esc(perm.description)}</span>
                  </span>
                </label>`;
            }).join('')}
          </div>`;
      }

      const revs = draft.revisions || [];
      return revs.length ? `
        <div class="mod-rev-list">
          ${revs.map((rev, idx) => `
            <div class="mod-rev-item">
              <div class="mod-rev-info">
                <strong>v${esc(rev.version)} · ${rev.kind === 'declarative' ? 'Declarative' : 'Interactive'}</strong>
                <span>${esc(new Date(rev.savedAt).toLocaleString())}${rev.note ? ` · ${esc(rev.note)}` : ''}</span>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-restore-rev="${idx}">Restore</button>
            </div>`).join('')}
        </div>` : `
        <div class="mod-empty">
          <h3>No prior revisions yet</h3>
          <p>Previous versions are recorded automatically whenever you update and save this Module.</p>
        </div>`;
    };

    const renderStudio = () => {
      root.innerHTML = `
        <div class="mod-studio">
          <div class="mod-studio-bar">
            <div class="mod-studio-title-group">
              <button type="button" class="btn btn-secondary btn-sm" data-back-library>${icon('chevron-left', { size: 14 })}<span>All Modules</span></button>
              <h2 class="mod-studio-title">${esc(draft.name || 'Untitled Module')}</h2>
              <span class="mod-pill mod-pill-muted">${draft.isSaved && draft.id ? esc(draft.id) : 'Unsaved draft'}</span>
            </div>
            <div class="mod-studio-actions">
              ${draft.isSaved && draft.id ? `<a class="btn btn-secondary btn-sm" href="#${esc(draft.id)}">Open</a>` : ''}
              ${draft.isSaved && draft.id ? `<button type="button" class="btn btn-secondary btn-sm" data-studio-export>Export .tbmod</button>` : ''}
              <button type="button" class="btn btn-primary btn-sm" data-studio-save>${icon('save', { size: 14 })}<span>Save &amp; Install</span></button>
            </div>
          </div>
          <div class="mod-studio-alert" data-studio-alert ${studioError ? '' : 'hidden'} role="alert">${esc(studioError)}</div>
          <div class="mod-studio-grid">
            <section class="mod-pane">
              <div class="mod-seg" role="tablist" aria-label="Studio sections">
                ${[['build', 'Build'], ['details', 'Details'], ['permissions', 'Permissions'], ['history', 'History']].map(([id, label]) => `
                  <button type="button" class="mod-seg-btn ${studioTab === id ? 'is-active' : ''}" data-studio-tab="${id}">${label}</button>`).join('')}
              </div>
              ${renderStudioLeftBody()}
            </section>
            <section class="mod-pane">
              <div class="mod-pane-head">
                <div>
                  <h3 class="mod-section-title">Live preview</h3>
                  <p class="mod-section-sub" data-preview-status>Initializing…</p>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-refresh-preview>${icon('refresh', { size: 14 })}<span>Run preview</span></button>
              </div>
              <div data-studio-preview></div>
            </section>
          </div>
        </div>`;
    };

    const renderView = () => {
      if (view === 'studio' && draft) renderStudio();
      else renderLibrary();
    };

    const reloadList = async () => {
      modulesCache = await listModules();
      if (view === 'library') renderLibrary();
    };

    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-mod-search]')) {
        filterQuery = t.value;
        const caret = t.selectionStart;
        renderLibrary();
        const nextInput = root.querySelector('[data-mod-search]');
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(caret, caret); } catch {}
        }
        return;
      }
      if (t.matches('[data-code-editor]') && draft) {
        if (!draft.source) draft.source = defaultSandboxSource();
        draft.source[codeSubTab] = t.value;
        schedulePreview();
        return;
      }
      if (t.matches('[data-meta]') && draft) {
        const key = t.dataset.meta;
        if (key === 'keywords') {
          draft.keywords = t.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        } else {
          draft[key] = t.value;
          if (key === 'name') {
            const titleEl = root.querySelector('.mod-studio-title');
            if (titleEl) titleEl.textContent = draft.name || 'Untitled Module';
          }
        }
        schedulePreview();
        return;
      }
      if (t.matches('[data-inp-idx]') && draft?.definition) {
        const idx = Number(t.dataset.inpIdx);
        const k = t.dataset.inpK;
        const item = draft.definition.inputs[idx];
        if (!item) return;
        if (k === 'options') item.options = t.value.split(',').map(s => s.trim()).filter(Boolean);
        else item[k] = t.value;
        schedulePreview();
        return;
      }
      if (t.matches('[data-out-idx]') && draft?.definition) {
        const idx = Number(t.dataset.outIdx);
        const k = t.dataset.outK;
        const item = draft.definition.outputs[idx];
        if (!item) return;
        item[k] = k === 'decimals' ? Math.max(0, Math.min(10, parseInt(t.value, 10) || 0)) : t.value;
        schedulePreview();
      }
    });

    root.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.matches('[data-toggle-mod]')) {
        try {
          await setModuleEnabled(t.dataset.toggleMod, t.checked);
          showToast(t.checked ? 'Module enabled' : 'Module disabled', 'info');
        } catch (err) {
          showToast(err?.message || 'Could not update Module.', 'error');
        }
        return;
      }
      if (t.matches('[data-import-file]')) {
        const file = t.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const saved = await importModulePackage(text);
          showToast(`Installed “${saved.name}”`, 'success');
          await reloadList();
        } catch (err) {
          showToast(err?.message || 'Could not import this Module file.', 'error');
        } finally {
          t.value = '';
        }
        return;
      }
      if (t.matches('[data-meta="kind"]') && draft) {
        draft.kind = t.value;
        if (draft.kind === 'declarative' && !draft.definition) draft.definition = defaultDeclarativeDefinition();
        if (draft.kind === 'sandbox' && !draft.source) draft.source = defaultSandboxSource();
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (t.matches('[data-meta="category"], [data-meta="layout"]') && draft) {
        draft[t.dataset.meta] = t.value;
        schedulePreview();
        return;
      }
      if (t.matches('[data-inp-idx][data-inp-k="type"]') && draft?.definition) {
        const idx = Number(t.dataset.inpIdx);
        const item = draft.definition.inputs[idx];
        if (!item) return;
        item.type = t.value;
        if (item.type === 'select' && (!item.options || !item.options.length)) item.options = ['Option 1', 'Option 2'];
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (t.matches('[data-out-idx][data-out-k="operation"]') && draft?.definition) {
        const idx = Number(t.dataset.outIdx);
        const item = draft.definition.outputs[idx];
        if (!item) return;
        item.operation = t.value;
        if (!item.source && draft.definition.inputs[0]) item.source = draft.definition.inputs[0].id;
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (t.matches('[data-accept-kind]') && draft) {
        const k = t.dataset.acceptKind;
        const set = new Set(draft.accepts || []);
        if (t.checked) set.add(k); else set.delete(k);
        draft.accepts = [...set];
        return;
      }
      if (t.matches('[data-perm]') && draft) {
        const p = t.dataset.perm;
        const set = new Set(draft.permissions || []);
        if (t.checked) set.add(p); else set.delete(p);
        draft.permissions = [...set];
        schedulePreview(true);
      }
    });

    root.addEventListener('click', async (e) => {
      const btn = e.target.closest('button, a');
      if (!btn) return;

      if (btn.matches('[data-filter-type]')) {
        filterType = btn.dataset.filterType;
        renderLibrary();
        return;
      }
      if (btn.matches('[data-new-module]')) {
        await openEditor(null);
        return;
      }
      if (btn.matches('[data-use-template]')) {
        const tpl = MODULE_TEMPLATES.find(x => x.id === btn.dataset.useTemplate);
        if (tpl) await openEditor(draftFromTemplate(tpl));
        return;
      }
      if (btn.matches('[data-edit-mod]')) {
        await openEditor(btn.dataset.editMod);
        return;
      }
      if (btn.matches('[data-fork-mod]')) {
        try {
          const forked = await forkModule(btn.dataset.forkMod);
          showToast(`Created remix “${forked.name}”`, 'success');
          await openEditor(forked.id);
        } catch (err) {
          showToast(err?.message || 'Could not remix Module.', 'error');
        }
        return;
      }
      if (btn.matches('[data-export-mod]')) {
        try {
          const pkg = await exportModulePackage(btn.dataset.exportMod);
          downloadText(pkg.filename, pkg.text, pkg.mime);
        } catch (err) {
          showToast(err?.message || 'Export failed.', 'error');
        }
        return;
      }
      if (btn.matches('[data-delete-mod]')) {
        const id = btn.dataset.deleteMod;
        const target = modulesCache.find(m => m.id === id);
        const ok = await tbConfirm(`Remove “${target?.name || id}” and its saved Module data from Toolbox?`, 'Remove Module', { destructive: true, confirmText: 'Remove' });
        if (!ok) return;
        await deleteModule(id);
        showToast('Module removed', 'info');
        return;
      }
      if (btn.matches('[data-trigger-import]')) {
        root.querySelector('[data-import-file]')?.click();
        return;
      }
      if (btn.matches('[data-ask-assistant]')) {
        import('../lib/assistant-popup.js')
          .then(({ openAssistant }) => openAssistant({ prompt: 'Build a reusable Toolbox Module for ', send: false }))
          .catch(() => { window.location.hash = '#assistant'; });
        return;
      }
      if (btn.matches('[data-confirm-import]') && pendingImport?.manifest) {
        try {
          const saved = await importModulePackage(pendingImport.manifest);
          pendingImport = null;
          showToast(`Installed “${saved.name}”`, 'success');
          await reloadList();
        } catch (err) {
          showToast(err?.message || 'Import failed.', 'error');
        }
        return;
      }
      if (btn.matches('[data-inspect-import]') && pendingImport) {
        const imp = pendingImport;
        pendingImport = null;
        if (imp.kind === 'module') {
          await openEditor({ ...imp.manifest, isSaved: false });
        } else {
          await openEditor({
            name: String(imp.name || 'Imported HTML').replace(/\.[^.]+$/, ''),
            description: 'Interactive Module built from HTML file',
            category: 'developer',
            kind: 'sandbox',
            iconKey: 'code',
            permissions: ['storage'],
            source: { html: imp.text, css: '', js: '' },
            isSaved: false,
          });
        }
        return;
      }
      if (btn.matches('[data-dismiss-import]')) {
        pendingImport = null;
        renderLibrary();
        return;
      }

      /* ---- Studio clicks ---- */
      if (btn.matches('[data-back-library]')) {
        view = 'library';
        draft = null;
        if (window.location.hash.includes('?')) window.history.replaceState(window.history.state, '', '#modules');
        await reloadList();
        return;
      }
      if (btn.matches('[data-studio-tab]')) {
        studioTab = btn.dataset.studioTab;
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-code-tab]')) {
        codeSubTab = btn.dataset.codeTab;
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-pick-icon]') && draft) {
        const key = btn.dataset.pickIcon;
        draft.iconKey = key;
        draft.icon = MODULE_ICON_PRESETS[key] || MODULE_ICON_PRESETS.cube;
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-insert-sdk]') && draft) {
        const snippet = SDK_SNIPPETS[btn.dataset.insertSdk];
        if (!snippet) return;
        if (!draft.source) draft.source = defaultSandboxSource();
        draft.source.js = draft.source.js ? `${draft.source.js.trimEnd()}\n\n${snippet}` : snippet;
        renderStudio();
        schedulePreview();
        return;
      }
      if (btn.matches('[data-add-input]') && draft?.definition) {
        if (draft.definition.inputs.length >= 12) return showToast('Up to 12 inputs supported.', 'warning');
        const nextNum = draft.definition.inputs.length + 1;
        draft.definition.inputs.push({ id: `field_${nextNum}`, label: `Input ${nextNum}`, type: 'number', defaultValue: '0' });
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-del-input]') && draft?.definition) {
        draft.definition.inputs.splice(Number(btn.dataset.delInput), 1);
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-add-output]') && draft?.definition) {
        if (draft.definition.outputs.length >= 8) return showToast('Up to 8 outputs supported.', 'warning');
        const firstId = draft.definition.inputs[0]?.id || 'field_1';
        draft.definition.outputs.push({ label: 'Output', operation: 'calculate', expression: firstId, decimals: 2 });
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-del-output]') && draft?.definition) {
        draft.definition.outputs.splice(Number(btn.dataset.delOutput), 1);
        renderStudio();
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-refresh-preview]')) {
        schedulePreview(true);
        return;
      }
      if (btn.matches('[data-studio-export]') && draft?.id) {
        try {
          const pkg = await exportModulePackage(draft.id);
          downloadText(pkg.filename, pkg.text, pkg.mime);
        } catch (err) {
          showToast(err?.message || 'Save this Module before exporting.', 'error');
        }
        return;
      }
      if (btn.matches('[data-restore-rev]') && draft?.id) {
        try {
          const restored = await rollbackModule(draft.id, Number(btn.dataset.restoreRev));
          draft = { ...structuredClone(restored), isSaved: true };
          studioTab = 'build';
          showToast(`Restored to v${restored.version}`, 'success');
          renderStudio();
          schedulePreview(true);
        } catch (err) {
          showToast(err?.message || 'Could not restore revision.', 'error');
        }
        return;
      }
      if (btn.matches('[data-studio-save]') && draft) {
        try {
          studioError = '';
          const saved = await saveModule(draft, { bumpVersion: Boolean(draft.isSaved) });
          draft = { ...structuredClone(saved), isSaved: true };
          showToast(`Saved & installed “${saved.name}”`, 'success');
          renderStudio();
          schedulePreview(true);
        } catch (err) {
          studioError = err?.message || 'Check your Module fields before saving.';
          const alertEl = root.querySelector('[data-studio-alert]');
          if (alertEl) {
            alertEl.textContent = studioError;
            alertEl.hidden = false;
          } else {
            renderStudio();
          }
        }
      }
    });

    const unsub = onModulesChange(() => {
      void reloadList();
    });

    const params = new URLSearchParams(window.location.hash.split('?')[1] || '');
    const editId = params.get('edit');
    const isNew = params.get('new');

    renderLibrary();

    reloadList().then(() => {
      if (ctx.artifact) handleIncomingArtifact(ctx.artifact);
      else if (editId) void openEditor(editId);
      else if (isNew) void openEditor(null);
    });

    if (getCurrentUser()) {
      syncModulesFromAccount().catch(() => {});
    }

    this._cleanup = () => {
      clearPreview();
      unsub();
      this._handleIncoming = null;
    };
  },

  setArtifact(item) {
    if (!item || typeof this._handleIncoming !== 'function') return false;
    return this._handleIncoming(item).then(() => true).catch(() => false);
  },

  destroy() {
    this._cleanup?.();
    this._cleanup = null;
  },
};
