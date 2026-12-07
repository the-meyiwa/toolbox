/* ============================================================
   TOOLBOX — Shared Module Runner

   One authoritative runtime for executing and rendering both
   Declarative and Sandboxed Modules across the tool viewport
   and Module Studio Live Preview.
   ============================================================ */

import { runChatTool } from '../assistant/chat-tools.js';
import { getModule } from './store.js';
import { mountSandboxBridge } from './bridge.js';
import { ensureStyle } from '../../registry/loader.js';
import { icon } from '../icons.js';
import { showToast } from '../../utils.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function normalizeDef(manifest) {
  const cleanId = String(manifest.id || 'mod').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, 'm').slice(0, 40) || 'm_mod';
  return {
    id: cleanId,
    name: manifest.name,
    description: manifest.description,
    inputs: manifest.definition?.inputs || [],
    outputs: manifest.definition?.outputs || [],
  };
}

function buildDeclarativeInstance(manifest, { preview = false } = {}) {
  const def = normalizeDef(manifest);
  let activeArtifact = null;
  let controls = new Map();
  let latestOutputs = [];
  let rootEl = null;

  const currentValues = () => Object.fromEntries([...controls].map(([id, el]) => [id, el.value]));

  const computeOutputs = (values = null) => {
    const v = values || currentValues();
    latestOutputs = runChatTool(def, v);
    const outText = latestOutputs.map(o => `${o.label}: ${o.value}`).join('\n');
    activeArtifact = {
      kind: manifest.produces?.[0] || 'text',
      name: `${manifest.id}-output.txt`,
      text: outText,
    };
    return latestOutputs;
  };

  return {
    ownFileChrome: preview,
    describe() {
      return {
        kind: 'text',
        modes: [{
          id: 'run',
          label: manifest.name,
          options: def.inputs.map(inp => ({
            key: inp.id,
            label: inp.label,
            type: inp.type === 'number' ? 'number' : (inp.type === 'select' ? 'select' : 'text'),
            ...(inp.options ? { options: inp.options } : {}),
          })),
        }],
      };
    },
    async runHeadless(input = '', options = {}) {
      const supplied = { ...options };
      delete supplied.mode;
      if (input != null && String(input) !== '') {
        const textField = def.inputs.find(i => i.type === 'text') || def.inputs[0];
        if (textField && !Object.hasOwn(supplied, textField.id)) {
          supplied[textField.id] = String(input);
        }
      }
      const outputs = runChatTool(def, supplied);
      const text = outputs.map(o => `${o.label}: ${o.value}`).join('\n');
      return {
        status: 'success',
        mode: 'run',
        text,
        outputs,
        stats: outputs.map(o => [o.label, o.value]),
      };
    },
    render(container, ctx = {}) {
      rootEl = document.createElement('section');
      rootEl.className = 'mod-run-shell';

      if (!preview) {
        const bar = document.createElement('div');
        bar.className = 'mod-run-bar';
        bar.innerHTML = `
          <div class="mod-run-meta">
            <span class="mod-pill">Module v${esc(manifest.version || '1.0.0')}</span>
            <span class="mod-pill mod-pill-muted">Runs on your device</span>
          </div>
          <div class="mod-run-actions">
            <a class="btn btn-secondary btn-sm" href="#modules?edit=${encodeURIComponent(manifest.id)}">${icon('pencil', { size: 14 })}<span>Edit in Modules</span></a>
          </div>`;
        rootEl.appendChild(bar);
      }

      const card = document.createElement('div');
      card.className = 'mod-decl-card';

      const form = document.createElement('form');
      form.className = 'mod-decl-form';
      controls = new Map();

      const incomingText = ctx.artifact?.text;
      const firstTextId = def.inputs.find(i => i.type === 'text')?.id;

      for (const field of def.inputs) {
        const label = document.createElement('label');
        label.className = 'mod-decl-field';
        const span = document.createElement('span');
        span.textContent = field.label;
        label.appendChild(span);

        const control = document.createElement(field.type === 'select' ? 'select' : field.type === 'text' ? 'textarea' : 'input');
        control.className = field.type === 'select' ? 'tool-select' : 'tool-input';
        if (field.type === 'number') {
          control.type = 'number';
          control.step = 'any';
        }
        if (field.type === 'text') control.rows = 3;
        if (field.type === 'select') {
          for (const opt of field.options || []) {
            const option = document.createElement('option');
            option.value = opt;
            option.textContent = opt;
            control.appendChild(option);
          }
        }
        const initial = (incomingText && field.id === firstTextId)
          ? incomingText
          : (field.defaultValue ?? (field.options?.[0] || ''));
        control.value = String(initial);
        controls.set(field.id, control);
        label.appendChild(control);
        form.appendChild(label);
      }

      const actionsRow = document.createElement('div');
      actionsRow.className = 'mod-decl-actions';
      const runBtn = document.createElement('button');
      runBtn.type = 'submit';
      runBtn.className = 'btn btn-primary btn-sm';
      runBtn.textContent = 'Run';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-secondary btn-sm';
      copyBtn.textContent = 'Copy output';
      actionsRow.append(runBtn, copyBtn);
      form.appendChild(actionsRow);

      const resultsEl = document.createElement('div');
      resultsEl.className = 'mod-decl-results';
      resultsEl.setAttribute('aria-live', 'polite');

      const paint = () => {
        try {
          const outputs = computeOutputs();
          resultsEl.innerHTML = '';
          resultsEl.classList.remove('is-error');
          for (const out of outputs) {
            const row = document.createElement('div');
            row.className = 'mod-decl-out-row';
            const k = document.createElement('span');
            k.className = 'mod-decl-out-label';
            k.textContent = out.label;
            const v = document.createElement('output');
            v.className = 'mod-decl-out-val';
            v.textContent = String(out.value);
            row.append(k, v);
            resultsEl.appendChild(row);
          }
        } catch (err) {
          resultsEl.innerHTML = '';
          resultsEl.classList.add('is-error');
          const msg = document.createElement('p');
          msg.textContent = err?.message || 'Check your inputs and try again.';
          resultsEl.appendChild(msg);
        }
      };

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        paint();
      });

      copyBtn.addEventListener('click', async () => {
        if (!activeArtifact?.text) return;
        try {
          await navigator.clipboard.writeText(activeArtifact.text);
          if (typeof document !== 'undefined') showToast('Output copied', 'success');
        } catch { /* ignore */ }
      });

      paint();
      card.append(form, resultsEl);
      rootEl.appendChild(card);
      container.innerHTML = '';
      container.appendChild(rootEl);
      this._paint = paint;
    },
    async setArtifact(item) {
      const firstText = def.inputs.find(i => i.type === 'text') || def.inputs[0];
      let text = item?.text;
      if (text == null && item?.content instanceof Blob) text = await item.content.text();
      else if (text == null && item?.blob instanceof Blob) text = await item.blob.text();
      if (!firstText || !controls.has(firstText.id) || text == null) return false;
      controls.get(firstText.id).value = String(text);
      if (typeof this._paint === 'function') this._paint();
      else computeOutputs();
      return true;
    },
    getArtifact() {
      return activeArtifact;
    },
    destroy() {
      rootEl?.remove();
      rootEl = null;
      controls.clear();
    },
  };
}

function buildSandboxInstance(manifest, { preview = false } = {}) {
  let bridge = null;
  let activeOutput = null;
  let frameEl = null;
  let rootEl = null;

  return {
    ownFileChrome: preview,
    render(container, ctx = {}) {
      rootEl = document.createElement('section');
      rootEl.className = 'mod-run-shell';

      const perms = Array.isArray(manifest.permissions) ? manifest.permissions : [];
      if (!preview) {
        const bar = document.createElement('div');
        bar.className = 'mod-run-bar';
        bar.innerHTML = `
          <div class="mod-run-meta">
            <span class="mod-pill">Module v${esc(manifest.version || '1.0.0')}</span>
            <span class="mod-pill mod-pill-muted">${perms.length ? `${perms.length} permission${perms.length === 1 ? '' : 's'}` : 'Isolated'}</span>
          </div>
          <div class="mod-run-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-mod-reload>${icon('refresh', { size: 14 })}<span>Reload</span></button>
            <a class="btn btn-secondary btn-sm" href="#modules?edit=${encodeURIComponent(manifest.id)}">${icon('pencil', { size: 14 })}<span>Edit in Modules</span></a>
          </div>`;
        rootEl.appendChild(bar);
        bar.querySelector('[data-mod-reload]')?.addEventListener('click', () => bridge?.reload());
      }

      const errorBox = document.createElement('div');
      errorBox.className = 'mod-run-error';
      errorBox.hidden = true;
      errorBox.setAttribute('role', 'alert');

      frameEl = document.createElement('iframe');
      frameEl.className = 'mod-sandbox-frame';
      frameEl.title = `${manifest.name} Module`;

      rootEl.append(errorBox, frameEl);
      container.innerHTML = '';
      container.appendChild(rootEl);

      bridge = mountSandboxBridge({
        iframe: frameEl,
        manifest,
        incomingArtifact: ctx.artifact || null,
        onOutput: (artifact) => { activeOutput = artifact; },
        onRuntimeError: (message) => {
          errorBox.hidden = false;
          errorBox.textContent = message;
        },
      });
    },
    async setArtifact(item) {
      if (!bridge || !item) return false;
      let text = item.text;
      if (text == null && item.content instanceof Blob) text = await item.content.text();
      else if (text == null && item.blob instanceof Blob) text = await item.blob.text();
      bridge.pushIncoming({ ...item, text: text ?? '' });
      return true;
    },
    getArtifact() {
      return activeOutput;
    },
    destroy() {
      bridge?.destroy();
      bridge = null;
      frameEl = null;
      rootEl?.remove();
      rootEl = null;
    },
  };
}

export function createManifestToolExport(manifest, options = {}) {
  const defaultObj = manifest.kind === 'declarative'
    ? buildDeclarativeInstance(manifest, options)
    : buildSandboxInstance(manifest, options);
  return { default: defaultObj };
}

export async function createModuleToolExport(moduleId) {
  await ensureStyle('modules.css').catch(() => {});
  const manifest = await getModule(moduleId);
  if (!manifest) {
    throw new Error(`Module "${moduleId}" is not installed on this device.`);
  }
  return createManifestToolExport(manifest);
}

export function renderModulePreview(container, manifest, options = {}) {
  const { default: instance } = createManifestToolExport(manifest, { ...options, preview: true });
  instance.render(container, options);
  return () => instance.destroy();
}
