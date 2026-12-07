/* ============================================================
   TOOLBOX — Sandboxed Module Bridge & Host SDK

   Scripted Modules execute inside a sandboxed frame without
   same-origin privileges and talk to Core solely via typed,
   permission-checked requests.
   ============================================================ */

import { showToast } from '../../utils.js';
import { BY_ID, canUseTool } from '../../registry/index.js';
import {
  getModuleData,
  setModuleData,
  removeModuleData,
  listModuleDataKeys,
} from './store.js';

export const MODULE_BRIDGE_CHANNEL = 'toolbox-module-bridge-v1';

const SAFE_ACTIONS = new Set(['toolbox.describe', 'toolbox.run', 'toolbox.open']);

const THEME_VAR_NAMES = [
  '--bg',
  '--surface',
  '--surface-2',
  '--surface-3',
  '--overlay',
  '--text',
  '--text-2',
  '--text-3',
  '--text-inverse',
  '--ink',
  '--ink-hover',
  '--line',
  '--line-strong',
  '--line-control',
  '--focus',
  '--tint',
  '--danger',
  '--danger-soft',
  '--success',
  '--success-soft',
  '--warning',
  '--warning-soft',
  '--radius-ui',
  '--radius-control',
  '--font-sans',
  '--font-mono',
];

const METHOD_PERMISSIONS = Object.freeze({
  'theme.get': null,
  'toast.show': null,
  'ui.resize': null,
  'storage.get': 'storage',
  'storage.set': 'storage',
  'storage.remove': 'storage',
  'storage.keys': 'storage',
  'clipboard.writeText': 'clipboard',
  'artifacts.getIncoming': 'artifacts',
  'artifacts.setOutput': 'artifacts',
  'artifacts.save': 'artifacts',
  'files.list': 'files:read',
  'files.read': 'files:read',
  'files.save': 'files:write',
  'actions.list': 'actions',
  'actions.run': 'actions',
});

export function collectThemeSnapshot() {
  const vars = {};
  if (typeof document === 'undefined' || !document.documentElement) {
    return { mode: 'light', vars };
  }
  const style = getComputedStyle(document.documentElement);
  for (const name of THEME_VAR_NAMES) {
    const val = style.getPropertyValue(name).trim();
    if (val) vars[name] = val;
  }
  const mode = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  return { mode, vars };
}

function escapeCloseTag(source, tag) {
  return String(source ?? '').replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');
}

export function buildSandboxSrcdoc(manifest, { token, themeVars = {}, themeMode = 'light' } = {}) {
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  const allowNetwork = perms.includes('network');
  const csp = allowNetwork
    ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: https:; font-src data: https:; connect-src https:;"
    : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none';";

  const cssVars = Object.entries(themeVars)
    .map(([k, v]) => `  ${k}: ${String(v).replace(/[;<>\n\r]/g, '')};`)
    .join('\n');

  const metaJson = JSON.stringify({
    token: String(token || ''),
    channel: MODULE_BRIDGE_CHANNEL,
    theme: { mode: themeMode, vars: themeVars },
    module: { id: manifest.id, name: manifest.name, version: manifest.version },
    permissions: perms,
  }).replace(/</g, '\\u003c');

  const userHtml = String(manifest.source?.html ?? '');
  const userCss = escapeCloseTag(manifest.source?.css ?? '', 'style');
  const userJs = escapeCloseTag(manifest.source?.js ?? '', 'script');

  return `<!doctype html>
<html data-theme="${themeMode === 'dark' ? 'dark' : 'light'}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root {
color-scheme: ${themeMode === 'dark' ? 'dark' : 'light'};
--bg: #f7f7f6; --surface: #ffffff; --surface-2: #f2f2f1; --surface-3: #e9e9e8;
--text: #0a0a0a; --text-2: #525252; --text-3: #6b6b6b; --text-inverse: #fafafa;
--ink: #0a0a0a; --line: #e7e7e5; --line-strong: #d6d6d4;
--danger: #dc2626; --success: #166534; --warning: #92400e;
--radius-ui: 14px;
--font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif;
--font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
${cssVars}
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: transparent; color: var(--text); font-family: var(--font-sans); font-size: 14px; line-height: 1.5; }
body { padding: 4px; }
${userCss}
</style>
<script>
(() => {
  const BOOT = ${metaJson};
  const pending = new Map();
  const themeSubs = new Set();
  let seq = 1;
  let currentTheme = BOOT.theme;

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.channel !== BOOT.channel || msg.token !== BOOT.token) return;
    if (msg.type === 'rpc-result') {
      const waiter = pending.get(msg.id);
      if (!waiter) return;
      pending.delete(msg.id);
      if (msg.ok) waiter.resolve(msg.result);
      else waiter.reject(new Error(msg.error || 'Module request failed'));
    } else if (msg.type === 'theme-update') {
      currentTheme = msg.theme;
      document.documentElement.setAttribute('data-theme', currentTheme.mode === 'dark' ? 'dark' : 'light');
      for (const [k, v] of Object.entries(currentTheme.vars || {})) {
        document.documentElement.style.setProperty(k, v);
      }
      for (const fn of themeSubs) {
        try { fn(currentTheme); } catch {}
      }
    }
  });

  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = seq++;
      pending.set(id, { resolve, reject });
      window.parent.postMessage({ channel: BOOT.channel, token: BOOT.token, type: 'rpc', id, method, params: params ?? {} }, '*');
    });
  }

  function reportError(err) {
    const message = err && (err.message || String(err)) || 'Module script error';
    window.parent.postMessage({ channel: BOOT.channel, token: BOOT.token, type: 'runtime-error', message }, '*');
  }
  window.addEventListener('error', (e) => reportError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

  let lastH = 0;
  function notifyHeight() {
    const h = Math.max(220, Math.ceil(document.documentElement.scrollHeight));
    if (Math.abs(h - lastH) >= 4) {
      lastH = h;
      call('ui.resize', { height: h }).catch(() => {});
    }
  }
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => notifyHeight()).observe(document.documentElement);
  }
  window.addEventListener('load', notifyHeight);

  const sdk = {
    module: Object.freeze({ ...BOOT.module }),
    permissions: Object.freeze([...BOOT.permissions]),
    theme: {
      get: () => currentTheme,
    },
    onThemeChange: (fn) => {
      if (typeof fn !== 'function') return () => {};
      themeSubs.add(fn);
      return () => themeSubs.delete(fn);
    },
    toast: (message, tone) => call('toast.show', { message: String(message ?? ''), tone: tone || 'info' }),
    setHeight: (height) => call('ui.resize', { height: Number(height) }),
    storage: Object.freeze({
      get: (key) => call('storage.get', { key }),
      set: (key, value) => call('storage.set', { key, value }),
      remove: (key) => call('storage.remove', { key }),
      keys: () => call('storage.keys', {}),
    }),
    clipboard: Object.freeze({
      writeText: (text) => call('clipboard.writeText', { text: String(text ?? '') }),
    }),
    artifacts: Object.freeze({
      getIncoming: () => call('artifacts.getIncoming', {}),
      setOutput: (artifact) => call('artifacts.setOutput', { artifact }),
      save: (artifact) => call('artifacts.save', { artifact }),
    }),
    files: Object.freeze({
      list: (path) => call('files.list', { path }),
      read: (path) => call('files.read', { path }),
      save: (path, content, options) => call('files.save', { path, content, options }),
    }),
    actions: Object.freeze({
      list: () => call('actions.list', {}),
      run: (name, input) => call('actions.run', { name, input }),
    }),
  };
  Object.defineProperty(window, 'Toolbox', { value: Object.freeze(sdk), enumerable: true });
})();
</script>
</head>
<body>
${userHtml}
<script>
(() => {
try {
${userJs}
} catch (err) {
  const message = err && (err.message || String(err)) || 'Module error';
  window.parent.postMessage({ channel: ${JSON.stringify(MODULE_BRIDGE_CHANNEL)}, token: ${JSON.stringify(String(token || ''))}, type: 'runtime-error', message }, '*');
}
})();
</script>
</body>
</html>`;
}

function cleanUserPath(raw, fallback = '/Home') {
  const p = String(raw || fallback).trim();
  if (!p.startsWith('/') || /[\\\0]/.test(p) || p.split('/').some(seg => seg === '.' || seg === '..')) {
    throw new Error('Choose a valid Files path without parent traversal.');
  }
  return p;
}

export async function handleBridgeRpc(manifest, method, params = {}, hostCtx = {}) {
  if (!Object.hasOwn(METHOD_PERMISSIONS, method)) {
    return { ok: false, code: 'unknown_method', error: `Unsupported Module capability "${method}".` };
  }
  const requiredPermission = METHOD_PERMISSIONS[method];
  const granted = new Set(Array.isArray(manifest?.permissions) ? manifest.permissions : []);
  if (requiredPermission && !granted.has(requiredPermission)) {
    return {
      ok: false,
      code: 'permission_denied',
      error: `This Module needs the "${requiredPermission}" permission for "${method}".`,
    };
  }

  try {
    switch (method) {
      case 'theme.get':
        return { ok: true, result: hostCtx.getTheme ? hostCtx.getTheme() : collectThemeSnapshot() };

      case 'toast.show': {
        const msg = String(params?.message ?? '').slice(0, 180);
        const tone = ['info', 'success', 'warning', 'error'].includes(params?.tone) ? params.tone : 'info';
        if (hostCtx.toast) hostCtx.toast(msg, tone);
        else if (typeof showToast === 'function' && typeof document !== 'undefined') showToast(msg, tone);
        return { ok: true, result: true };
      }

      case 'ui.resize': {
        const rawH = Number(params?.height);
        const height = Number.isFinite(rawH) ? Math.max(180, Math.min(4000, Math.round(rawH))) : 360;
        hostCtx.onResize?.(height);
        return { ok: true, result: height };
      }

      case 'storage.get':
        return { ok: true, result: await (hostCtx.storageGet || getModuleData)(manifest.id, params?.key) };

      case 'storage.set':
        await (hostCtx.storageSet || setModuleData)(manifest.id, params?.key, params?.value);
        return { ok: true, result: true };

      case 'storage.remove':
        await (hostCtx.storageRemove || removeModuleData)(manifest.id, params?.key);
        return { ok: true, result: true };

      case 'storage.keys':
        return { ok: true, result: await (hostCtx.storageKeys || listModuleDataKeys)(manifest.id) };

      case 'clipboard.writeText': {
        const text = String(params?.text ?? '').slice(0, 200_000);
        if (hostCtx.copyText) await hostCtx.copyText(text);
        else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else throw new Error('Clipboard is unavailable here.');
        return { ok: true, result: true };
      }

      case 'artifacts.getIncoming':
        return { ok: true, result: hostCtx.getIncoming ? hostCtx.getIncoming() : null };

      case 'artifacts.setOutput': {
        const art = params?.artifact;
        if (!art || typeof art !== 'object' || (art.text == null && art.name == null)) {
          throw new Error('Provide an artifact with name and text.');
        }
        const normalized = {
          kind: String(art.kind || 'text'),
          name: String(art.name || `${manifest.id}-output.txt`).slice(0, 120),
          text: String(art.text ?? ''),
          from: manifest.id,
        };
        hostCtx.setOutput?.(normalized);
        return { ok: true, result: normalized };
      }

      case 'artifacts.save': {
        const art = params?.artifact;
        if (!art || typeof art !== 'object') throw new Error('Provide work to save.');
        if (hostCtx.saveArtifact) {
          return { ok: true, result: await hostCtx.saveArtifact(art) };
        }
        const { save } = await import('../artifacts.js');
        const saved = save({
          kind: String(art.kind || 'text'),
          name: String(art.name || `${manifest.name}.txt`).slice(0, 120),
          text: String(art.text ?? ''),
          from: manifest.id,
        });
        return { ok: true, result: { id: saved.id, name: saved.name, kind: saved.kind } };
      }

      case 'files.list': {
        const path = cleanUserPath(params?.path, '/');
        if (hostCtx.filesList) return { ok: true, result: await hostCtx.filesList(path) };
        const { fs } = await import('../filesystem.js');
        const list = await fs.list(path);
        return {
          ok: true,
          result: list.map(item => ({
            name: item.name,
            path: item.path,
            isDirectory: !!item.isDirectory,
            size: item.size || 0,
            mimeType: item.mimeType || '',
          })),
        };
      }

      case 'files.read': {
        const path = cleanUserPath(params?.path, '');
        if (!path || path === '/') throw new Error('Provide a file path to read.');
        if (hostCtx.filesRead) return { ok: true, result: await hostCtx.filesRead(path) };
        const { fs } = await import('../filesystem.js');
        return { ok: true, result: await fs.readFile(path, { encoding: 'utf-8' }) };
      }

      case 'files.save': {
        const path = cleanUserPath(params?.path, '');
        if (!path || path === '/') throw new Error('Provide a destination file path.');
        const content = String(params?.content ?? '');
        if (hostCtx.filesSave) return { ok: true, result: await hostCtx.filesSave(path, content, params?.options) };
        const { fs } = await import('../filesystem.js');
        const saved = await fs.writeFile(path, content, {
          mimeType: params?.options?.mimeType || undefined,
          storage: params?.options?.storage === 'online' ? 'online' : 'offline',
        });
        return { ok: true, result: { path: saved.path, name: saved.name, size: saved.size } };
      }

      case 'actions.list': {
        if (hostCtx.actionsList) return { ok: true, result: await hostCtx.actionsList() };
        await import('../actions/catalog.js');
        const { actions } = await import('../actions/workspace.js');
        const safe = actions.discover().filter(a => SAFE_ACTIONS.has(a.name));
        return { ok: true, result: safe.map(a => ({ name: a.name, description: a.description })) };
      }

      case 'actions.run': {
        const actionName = String(params?.name || '');
        if (!SAFE_ACTIONS.has(actionName)) {
          return {
            ok: false,
            code: 'permission_denied',
            error: `Modules cannot run restricted action "${actionName}".`,
          };
        }
        const input = params?.input && typeof params.input === 'object' ? params.input : {};
        if (input.tool_id) {
          const target = BY_ID.get(input.tool_id);
          if (!target || target.admin || !canUseTool(target)) {
            return {
              ok: false,
              code: 'permission_denied',
              error: `Tool "${input.tool_id}" is not accessible to Modules.`,
            };
          }
        }
        if (hostCtx.actionsRun) return { ok: true, result: await hostCtx.actionsRun(actionName, input) };
        await import('../actions/catalog.js');
        const { actions } = await import('../actions/workspace.js');
        return { ok: true, result: await actions.execute(actionName, input) };
      }
    }
  } catch (err) {
    return { ok: false, code: 'execution_error', error: err?.message || 'Module action failed.' };
  }
}

export function mountSandboxBridge({
  iframe,
  manifest,
  incomingArtifact = null,
  onOutput = null,
  onRuntimeError = null,
  onResize = null,
} = {}) {
  const token = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  let currentIncoming = incomingArtifact;

  iframe.setAttribute('sandbox', 'allow-scripts allow-forms');
  iframe.setAttribute('referrerpolicy', 'no-referrer');

  const hostCtx = {
    getIncoming: () => currentIncoming ? {
      name: currentIncoming.name || 'input',
      kind: currentIncoming.kind || 'text',
      text: currentIncoming.text ?? '',
    } : null,
    setOutput: (art) => onOutput?.(art),
    onResize: (height) => {
      iframe.style.height = `${height}px`;
      onResize?.(height);
    },
  };

  async function onMessage(event) {
    if (!iframe.isConnected || event.source !== iframe.contentWindow) return;
    const msg = event.data;
    if (!msg || msg.channel !== MODULE_BRIDGE_CHANNEL || msg.token !== token) return;

    if (msg.type === 'runtime-error') {
      onRuntimeError?.(String(msg.message || 'The Module encountered an error while running.'));
      return;
    }

    if (msg.type === 'rpc') {
      const response = await handleBridgeRpc(manifest, msg.method, msg.params, hostCtx);
      try {
        iframe.contentWindow?.postMessage(
          {
            channel: MODULE_BRIDGE_CHANNEL,
            token,
            type: 'rpc-result',
            id: msg.id,
            ok: response.ok,
            result: response.result,
            error: response.error,
          },
          '*'
        );
      } catch {
        /* frame may have torn down mid-call */
      }
    }
  }

  function onThemeChange() {
    if (!iframe.isConnected) return;
    const snapshot = collectThemeSnapshot();
    try {
      iframe.contentWindow?.postMessage(
        { channel: MODULE_BRIDGE_CHANNEL, token, type: 'theme-update', theme: snapshot },
        '*'
      );
    } catch { /* ignore */ }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('message', onMessage);
    window.addEventListener('toolbox:themechange', onThemeChange);
  }

  const loadFrame = () => {
    const { mode, vars } = collectThemeSnapshot();
    iframe.srcdoc = buildSandboxSrcdoc(manifest, { token, themeVars: vars, themeMode: mode });
  };

  loadFrame();

  return {
    pushIncoming(artifact) {
      currentIncoming = artifact;
      loadFrame();
    },
    reload: loadFrame,
    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', onMessage);
        window.removeEventListener('toolbox:themechange', onThemeChange);
      }
      iframe.removeAttribute('srcdoc');
    },
  };
}
