import { SDK_VERSION } from '@sdk/types';
import type { AppManifest, AppSourceBundle } from '../manifest';

export const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';";

export function escapeInlineTag(source: string, tag: 'script' | 'style'): string {
  const re = new RegExp(`</${tag}`, 'gi');
  return String(source ?? '').replace(re, `<\\/${tag}`);
}

export function getSandboxThemeCss(theme: 'light' | 'dark'): string {
  if (theme === 'dark') {
    return `:root {
  color-scheme: dark;
  --tb-surface: #141413;
  --tb-surface-alt: #1a1a18;
  --tb-surface-hover: #292925;
  --tb-text: #f2f1ed;
  --tb-text-secondary: #a6a49d;
  --tb-text-muted: #7a7871;
  --tb-border: #2a2a27;
  --tb-accent: #f2f1ed;
  --tb-accent-fg: #0d0d0c;
  --tb-font-sans: 'Geist Variable', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --tb-font-mono: 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace;
}`;
  }
  return `:root {
  color-scheme: light;
  --tb-surface: #ffffff;
  --tb-surface-alt: #f7f6f4;
  --tb-surface-hover: #e7e5e1;
  --tb-text: #141413;
  --tb-text-secondary: #575652;
  --tb-text-muted: #787670;
  --tb-border: #e0deda;
  --tb-accent: #141413;
  --tb-accent-fg: #ffffff;
  --tb-font-sans: 'Geist Variable', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --tb-font-mono: 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace;
}`;
}

function escapeHtmlAttr(val: string): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildSandboxSrcdoc(
  manifest: AppManifest,
  source: AppSourceBundle,
  theme: 'light' | 'dark',
  instanceNonce: string,
  instanceId: string,
  launchArgs?: Record<string, unknown>,
): string {
  const safeNonce = JSON.stringify(instanceNonce);
  const safeTheme = JSON.stringify(theme);
  const safeAppInfo = JSON.stringify({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    instanceId,
    launchArgs: launchArgs || undefined,
  }).replace(/</g, '\\u003c');

  const baseThemeCss = getSandboxThemeCss(theme);
  const extraFiles = source.files && typeof source.files === 'object' ? source.files : {};
  const extraCss = Object.entries(extraFiles)
    .filter(([name]) => name.toLowerCase().endsWith('.css'))
    .map(([, content]) => escapeInlineTag(content, 'style'))
    .join('\n');
  const safeAssets = JSON.stringify(extraFiles).replace(/</g, '\\u003c');
  const safeUserCss = escapeInlineTag(source.css || '', 'style');
  const safeUserHtml = escapeInlineTag(source.html || '', 'script');
  const safeUserJs = escapeInlineTag(source.js || '', 'script');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(SANDBOX_CSP)}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style id="tb-theme-style">${baseThemeCss}</style>
<style>${safeUserCss}
${extraCss}</style>
<script>
(function () {
  'use strict';
  var EXPECTED_NONCE = ${safeNonce};
  var currentTheme = ${safeTheme};
  var port = null;
  var nextRpcId = 1;
  var pending = new Map();
  var outboundQueue = [];
  var themeListeners = new Set();
  var suspendListeners = new Set();
  var resumeListeners = new Set();
  var beforeCloseListeners = new Set();
  var menuActionListeners = new Set();
  var intentHandlers = new Map();

  function sendRaw(frame) {
    if (port) {
      port.postMessage(frame);
    } else {
      outboundQueue.push(frame);
    }
  }

  function callRpc(method, params) {
    var id = nextRpcId++;
    return new Promise(function (resolve, reject) {
      pending.set(id, { resolve: resolve, reject: reject });
      sendRaw({ kind: 'tb:rpc-req', id: id, method: method, params: params || {} });
    });
  }

  function onPortMessage(ev) {
    var msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'tb:rpc-res') {
      var entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error((msg.error && msg.error.message) || 'SDK error'));
      return;
    }
    if (msg.kind === 'tb:host-event') {
      if (msg.event === 'ping') {
        sendRaw({ kind: 'tb:pong' });
      } else if (msg.event === 'theme' && msg.payload && msg.payload.theme) {
        currentTheme = msg.payload.theme;
        var st = document.getElementById('tb-theme-style');
        if (st && msg.payload.css) st.textContent = msg.payload.css;
        themeListeners.forEach(function (fn) { try { fn(currentTheme); } catch (_e) {} });
      } else if (msg.event === 'suspend') {
        suspendListeners.forEach(function (fn) { try { fn(); } catch (_e) {} });
      } else if (msg.event === 'resume') {
        resumeListeners.forEach(function (fn) { try { fn(); } catch (_e) {} });
      } else if (msg.event === 'before-close') {
        var hooks = Array.from(beforeCloseListeners);
        Promise.all(hooks.map(function (fn) {
          return Promise.resolve().then(function () { return fn(); }).catch(function () {});
        })).finally(function () {
          sendRaw({ kind: 'tb:before-close-ack' });
        });
      } else if (msg.event === 'menu-action' && msg.payload && msg.payload.actionId) {
        menuActionListeners.forEach(function (fn) { try { fn(msg.payload.actionId); } catch (_e) {} });
      }
      return;
    }
    if (msg.kind === 'tb:host-intent') {
      var handler = intentHandlers.get(msg.action);
      if (!handler) {
        sendRaw({ kind: 'tb:app-intent-res', id: msg.id, ok: false, error: 'Handler not registered' });
        return;
      }
      Promise.resolve()
        .then(function () { return handler(msg.payload); })
        .then(function (result) {
          sendRaw({ kind: 'tb:app-intent-res', id: msg.id, ok: true, result: result });
        })
        .catch(function (err) {
          sendRaw({ kind: 'tb:app-intent-res', id: msg.id, ok: false, error: (err && err.message) || 'Intent handler failed' });
        });
    }
  }

  function handshakeHandler(event) {
    if (!event.data || event.data.type !== 'toolbox:handshake' || event.data.nonce !== EXPECTED_NONCE) return;
    if (!event.ports || !event.ports[0]) return;
    window.removeEventListener('message', handshakeHandler);
    port = event.ports[0];
    port.onmessage = onPortMessage;
    port.start && port.start();
    while (outboundQueue.length > 0) {
      port.postMessage(outboundQueue.shift());
    }
  }
  window.addEventListener('message', handshakeHandler);

  function forwardLog(level, args) {
    var msg = args.map(function (a) {
      if (typeof a === 'string') return a;
      try { return JSON.stringify(a); } catch (_e) { return String(a); }
    }).join(' ');
    sendRaw({ kind: 'tb:app-log', level: level, message: msg.slice(0, 500) });
  }

  var origLog = console.log, origWarn = console.warn, origErr = console.error;
  console.log = function () { forwardLog('info', [].slice.call(arguments)); origLog && origLog.apply(console, arguments); };
  console.warn = function () { forwardLog('warn', [].slice.call(arguments)); origWarn && origWarn.apply(console, arguments); };
  console.error = function () { forwardLog('error', [].slice.call(arguments)); origErr && origErr.apply(console, arguments); };

  window.addEventListener('error', function (ev) {
    sendRaw({ kind: 'tb:app-log', level: 'error', message: String(ev.message || 'Uncaught error') });
  });
  window.addEventListener('unhandledrejection', function (ev) {
    sendRaw({ kind: 'tb:app-log', level: 'error', message: 'Unhandled rejection: ' + String(ev.reason || '') });
  });

  var sdk = Object.freeze({
    sdkVersion: ${JSON.stringify(SDK_VERSION)},
    app: Object.freeze(${safeAppInfo}),
    lifecycle: Object.freeze({
      ready: function () { sendRaw({ kind: 'tb:ready' }); callRpc('lifecycle.ready'); },
      onSuspend: function (cb) { suspendListeners.add(cb); return function () { suspendListeners.delete(cb); }; },
      onResume: function (cb) { resumeListeners.add(cb); return function () { resumeListeners.delete(cb); }; },
      onBeforeClose: function (cb) { beforeCloseListeners.add(cb); return function () { beforeCloseListeners.delete(cb); }; }
    }),
    window: Object.freeze({
      setTitle: function (title) { return callRpc('window.setTitle', { title: title }); },
      setBadge: function (badge) { return callRpc('window.setBadge', { badge: badge }); },
      requestAttention: function () { return callRpc('window.requestAttention'); },
      close: function () { return callRpc('window.close'); },
      getBounds: function () { return callRpc('window.getBounds'); }
    }),
    menus: Object.freeze({
      setMenus: function (sections) { return callRpc('menus.set', { sections: sections }); },
      onAction: function (cb) { menuActionListeners.add(cb); return function () { menuActionListeners.delete(cb); }; }
    }),
    storage: Object.freeze({
      get: function (key) { return callRpc('storage.get', { key: key }); },
      set: function (key, value) { return callRpc('storage.set', { key: key, value: value }); },
      remove: function (key) { return callRpc('storage.remove', { key: key }); },
      keys: function () { return callRpc('storage.keys'); },
      clear: function () { return callRpc('storage.clear'); },
      usage: function () { return callRpc('storage.usage'); }
    }),
    fs: Object.freeze({
      stat: function (path) { return callRpc('fs.stat', { path: path }); },
      exists: function (path) { return callRpc('fs.exists', { path: path }); },
      readdir: function (path) { return callRpc('fs.readdir', { path: path }); },
      mkdir: function (path, opts) { return callRpc('fs.mkdir', Object.assign({ path: path }, opts || {})); },
      readText: function (path) { return callRpc('fs.readText', { path: path }); },
      readFile: function (path) { return callRpc('fs.readFile', { path: path }).then(function (arr) { return new Uint8Array(arr); }); },
      writeFile: function (path, data, mimeType) {
        var payloadData = data instanceof Uint8Array ? Array.from(data) : String(data);
        return callRpc('fs.writeFile', { path: path, data: payloadData, mimeType: mimeType });
      },
      delete: function (path, opts) { return callRpc('fs.delete', Object.assign({ path: path }, opts || {})); },
      rename: function (fromPath, toPath) { return callRpc('fs.rename', { fromPath: fromPath, toPath: toPath }); },
      copy: function (fromPath, toPath) { return callRpc('fs.copy', { fromPath: fromPath, toPath: toPath }); }
    }),
    clipboard: Object.freeze({
      readText: function () { return callRpc('clipboard.readText'); },
      writeText: function (text) { return callRpc('clipboard.writeText', { text: text }); }
    }),
    notifications: Object.freeze({
      send: function (input) { return callRpc('notifications.send', input); }
    }),
    theme: Object.freeze({
      get: function () { return currentTheme; },
      onChange: function (cb) { themeListeners.add(cb); return function () { themeListeners.delete(cb); }; }
    }),
    intents: Object.freeze({
      dispatch: function (action, payload, targetAppId) { return callRpc('intents.dispatch', { action: action, payload: payload, targetAppId: targetAppId }); },
      onHandle: function (action, fn) {
        intentHandlers.set(action, fn);
        callRpc('intents.register', { action: action }).catch(function () {});
        return function () {
          intentHandlers.delete(action);
          callRpc('intents.unregister', { action: action }).catch(function () {});
        };
      },
      listHandlers: function (action) { return callRpc('intents.listHandlers', { action: action }); }
    }),
    net: Object.freeze({
      fetch: function (url, init) { return callRpc('net.fetch', { url: url, init: init }); }
    }),
    worker: Object.freeze({
      run: function (payload, opts) { return callRpc('worker.run', { payload: payload, timeoutMs: opts && opts.timeoutMs }); }
    }),
    dialogs: Object.freeze({
      alert: function (message, title) { return callRpc('dialogs.alert', { message: message, title: title }); },
      confirm: function (message, title) { return callRpc('dialogs.confirm', { message: message, title: title }); },
      prompt: function (message, defaultValue, title) { return callRpc('dialogs.prompt', { message: message, defaultValue: defaultValue, title: title }); }
    }),
    assets: Object.freeze(${safeAssets}),
    log: Object.freeze({
      info: function (message, detail) { forwardLog('info', [message, detail].filter(Boolean)); },
      warn: function (message, detail) { forwardLog('warn', [message, detail].filter(Boolean)); },
      error: function (message, detail) { forwardLog('error', [message, detail].filter(Boolean)); }
    })
  });

  Object.defineProperty(window, 'Toolbox', {
    value: sdk,
    writable: false,
    configurable: false
  });
})();
</script>
</head>
<body>
${safeUserHtml}
<script>
${safeUserJs}
</script>
</body>
</html>`;
}
