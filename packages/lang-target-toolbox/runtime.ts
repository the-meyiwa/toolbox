/**
 * Verified, hygienic, tree-shakeable ES2022 runtime shims binding Loom `toolbox/*` calls
 * directly to `window.Toolbox` as defined in `src/runtime/bridge/sandbox-bootstrap.ts`
 * and `src/runtime/bridge/host-bridge.ts`.
 *
 * Verified runtime contract notes:
 * - `window.Toolbox.assets` holds bundled text assets (with fallback to `app.files`).
 * - `window.Toolbox.net.fetch()` returns `{ status, ok, headers, text }`.
 * - `window.Toolbox.clipboard` exposes `readText()` and `writeText(text)`.
 * - `window.Toolbox.fs` exposes `stat`, `exists`, `readdir`, `mkdir`, `readText`, `readFile`, `writeFile`, `delete`, `rename`.
 * - `window.Toolbox.theme` exposes `get()` and `onChange(cb) -> unsub`.
 * - `window.Toolbox.storage.usage()` returns `{ appId, keyCount, bytesUsed, maxKeys, maxBytes }`.
 * - `window.Toolbox.notifications.send()` returns boolean delivered (false if 1200ms rate-limited).
 * - All event/lifecycle listeners return `Subscription { dispose() }` wrapping real unsubscribes.
 * - Zero `sdk.system` bindings (system-only APIs are never exposed to third-party apps).
 */
export const TOOLBOX_RUNTIME_IMPLEMENTATIONS: Record<string, string> = {
  // ===== toolbox/app =====
  'toolbox/app.id': '() => (window.Toolbox && window.Toolbox.app ? String(window.Toolbox.app.id || "") : "")',
  'toolbox/app.name': '() => (window.Toolbox && window.Toolbox.app ? String(window.Toolbox.app.name || "") : "")',
  'toolbox/app.version': '() => (window.Toolbox && window.Toolbox.app ? String(window.Toolbox.app.version || "") : "")',
  'toolbox/app.launch_args': `() => {
    const raw = (window.Toolbox && window.Toolbox.app && window.Toolbox.app.launchArgs) || {};
    const m = new globalThis.Map();
    for (const [k, v] of Object.entries(raw)) m.set(k, v);
    return __rt_map_wrap(m, false);
  }`,
  'toolbox/app.asset': `(name) => {
    const assets = (window.Toolbox && (window.Toolbox.assets || (window.Toolbox.app && window.Toolbox.app.files))) || {};
    return Object.prototype.hasOwnProperty.call(assets, name) ? __rt_some(String(assets[name])) : __rt_none;
  }`,

  // ===== toolbox/lifecycle =====
  'toolbox/lifecycle.on_suspend': `(cb) => {
    const unsub = window.Toolbox && window.Toolbox.lifecycle && window.Toolbox.lifecycle.onSuspend ? window.Toolbox.lifecycle.onSuspend(cb) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,
  'toolbox/lifecycle.on_resume': `(cb) => {
    const unsub = window.Toolbox && window.Toolbox.lifecycle && window.Toolbox.lifecycle.onResume ? window.Toolbox.lifecycle.onResume(cb) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,
  'toolbox/lifecycle.on_before_close': `(cb) => {
    const unsub = window.Toolbox && window.Toolbox.lifecycle && window.Toolbox.lifecycle.onBeforeClose ? window.Toolbox.lifecycle.onBeforeClose(cb) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,

  // ===== toolbox/storage =====
  'toolbox/storage.get': `async (key) => {
    try {
      const val = await window.Toolbox.storage.get(String(key));
      return __rt_ok(val === null || val === undefined ? __rt_none : __rt_some(val));
    } catch (e) {
      return __rt_err({ code: "storage.get_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/storage.set': `async (key, val) => {
    try {
      await window.Toolbox.storage.set(String(key), __rt_to_json(val));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "storage.set_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/storage.remove': `async (key) => {
    try {
      await window.Toolbox.storage.remove(String(key));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "storage.remove_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/storage.keys': `async () => {
    try {
      const ks = await window.Toolbox.storage.keys();
      return __rt_ok(__rt_list(Array.isArray(ks) ? ks : [], false));
    } catch (e) {
      return __rt_err({ code: "storage.keys_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/storage.clear': `async () => {
    try {
      await window.Toolbox.storage.clear();
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "storage.clear_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/storage.usage': `async () => {
    try {
      const u = await window.Toolbox.storage.usage();
      return __rt_ok(Object.freeze({
        app_id: String(u.appId || ""),
        key_count: Number(u.keyCount || 0),
        bytes_used: Number(u.bytesUsed || 0),
        max_keys: Number(u.maxKeys || 0),
        max_bytes: Number(u.maxBytes || 0),
      }));
    } catch (e) {
      return __rt_err({ code: "storage.usage_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/notifications =====
  'toolbox/notifications.send': `async (title, body, level) => {
    try {
      const delivered = await window.Toolbox.notifications.send({
        title: String(title),
        body: body !== undefined ? String(body) : undefined,
        level: level !== undefined ? String(level) : "info",
      });
      return __rt_ok(Boolean(delivered));
    } catch (e) {
      return __rt_err({ code: "notifications.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/window =====
  'toolbox/window.set_title': `async (title) => {
    try {
      await window.Toolbox.window.setTitle(String(title));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "window.set_title_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/window.set_badge': `async (badge) => {
    try {
      const val = badge && badge.__tag === "Some" ? String(badge.value) : null;
      await window.Toolbox.window.setBadge(val);
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "window.set_badge_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/window.clear_badge': `async () => {
    try {
      await window.Toolbox.window.setBadge(null);
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "window.clear_badge_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/window.request_attention': `async () => {
    try {
      await window.Toolbox.window.requestAttention();
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "window.attention_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/window.close': `async () => {
    try {
      await window.Toolbox.window.close();
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "window.close_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/window.get_bounds': `async () => {
    try {
      const b = await window.Toolbox.window.getBounds();
      return __rt_ok(Object.freeze({ x: Number(b && b.x || 0), y: Number(b && b.y || 0), width: Number(b && b.width || 0), height: Number(b && b.height || 0) }));
    } catch (e) {
      return __rt_err({ code: "window.bounds_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/menus =====
  'toolbox/menus.set_menus': `async (sections) => {
    try {
      const payload = Array.from(sections).map((s) => ({
        id: String(s.id),
        label: String(s.label),
        items: Array.from(s.items || []).map((it) => ({
          id: String(it.id),
          label: String(it.label),
          shortcut: it.shortcut && it.shortcut.__tag === "Some" ? String(it.shortcut.value) : undefined,
          disabled: Boolean(it.disabled),
        })),
      }));
      await window.Toolbox.menus.setMenus(payload);
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "menus.set_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/menus.on_action': `(cb) => {
    const unsub = window.Toolbox && window.Toolbox.menus && window.Toolbox.menus.onAction ? window.Toolbox.menus.onAction((id) => cb(String(id))) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,

  // ===== toolbox/clipboard (verified readText/writeText contract) =====
  'toolbox/clipboard.read_text': `async () => {
    try {
      const fn = window.Toolbox.clipboard.readText || window.Toolbox.clipboard.read;
      return __rt_ok(String(await fn()));
    } catch (e) {
      return __rt_err({ code: "clipboard.read_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/clipboard.write_text': `async (text) => {
    try {
      const fn = window.Toolbox.clipboard.writeText || window.Toolbox.clipboard.write;
      await fn(String(text));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "clipboard.write_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/clipboard.read': `async () => {
    try {
      const fn = window.Toolbox.clipboard.readText || window.Toolbox.clipboard.read;
      return __rt_ok(String(await fn()));
    } catch (e) {
      return __rt_err({ code: "clipboard.read_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/clipboard.write': `async (text) => {
    try {
      const fn = window.Toolbox.clipboard.writeText || window.Toolbox.clipboard.write;
      await fn(String(text));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "clipboard.write_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/fs (verified writeFile / delete / stat / exists / rename contract) =====
  'toolbox/fs.stat': `async (path) => {
    try {
      const st = await window.Toolbox.fs.stat(String(path));
      return __rt_ok(Object.freeze({
        path: String(st.path || path),
        name: String(st.name || ""),
        kind: String(st.kind || "file"),
        size: Number(st.size || 0),
        modified_at: Number(st.updatedAt || st.modifiedAt || 0),
      }));
    } catch (e) {
      return __rt_err({ code: "fs.stat_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.exists': `async (path) => {
    try {
      return __rt_ok(Boolean(await window.Toolbox.fs.exists(String(path))));
    } catch (e) {
      return __rt_err({ code: "fs.exists_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.read_text': `async (path) => {
    try {
      return __rt_ok(String(await window.Toolbox.fs.readText(String(path))));
    } catch (e) {
      return __rt_err({ code: "fs.read_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.read_file': `async (path) => {
    try {
      const bytes = await window.Toolbox.fs.readFile(String(path));
      return __rt_ok(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    } catch (e) {
      return __rt_err({ code: "fs.read_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.write_text': `async (path, content) => {
    try {
      await window.Toolbox.fs.writeFile(String(path), String(content), "text/plain");
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.write_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.write_file': `async (path, data, mimeType) => {
    try {
      await window.Toolbox.fs.writeFile(String(path), data, mimeType === undefined ? undefined : String(mimeType));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.write_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.readdir': `async (path) => {
    try {
      const entries = await window.Toolbox.fs.readdir(String(path));
      const mapped = Array.isArray(entries) ? entries.map((e) => Object.freeze({
        path: String(e && e.path || ""),
        name: String(e && e.name || e),
        kind: String(e && e.kind || "file"),
        size: Number(e && e.size || 0),
      })) : [];
      return __rt_ok(__rt_list(mapped, false));
    } catch (e) {
      return __rt_err({ code: "fs.readdir_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.mkdir': `async (path, recursive) => {
    try {
      await window.Toolbox.fs.mkdir(String(path), { recursive: recursive === undefined ? true : Boolean(recursive) });
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.mkdir_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.rename': `async (fromPath, toPath) => {
    try {
      await window.Toolbox.fs.rename(String(fromPath), String(toPath));
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.rename_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.delete_entry': `async (path, recursive) => {
    try {
      await window.Toolbox.fs.delete(String(path), { recursive: Boolean(recursive) });
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.delete_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/fs.remove': `async (path) => {
    try {
      await window.Toolbox.fs.delete(String(path), { recursive: false });
      return __rt_ok(undefined);
    } catch (e) {
      return __rt_err({ code: "fs.delete_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/net (verified `{ status, ok, headers, text }` response contract) =====
  'toolbox/net.get': `async (url, headers) => {
    try {
      const hdrs = headers && headers.__loom_map ? __rt_to_json(headers) : undefined;
      const res = await window.Toolbox.net.fetch(String(url), { method: "GET", headers: hdrs });
      const resHeaders = new globalThis.Map();
      if (res && res.headers) for (const [k, v] of Object.entries(res.headers)) resHeaders.set(k.toLowerCase(), String(v));
      return __rt_ok(Object.freeze({
        status: Number(res && res.status || 0),
        ok: Boolean(res && res.ok),
        headers: __rt_map_wrap(resHeaders, false),
        body: String(res && (res.text !== undefined ? res.text : res.body) || ""),
      }));
    } catch (e) {
      return __rt_err({ code: "net.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/net.get_json': `async (url, headers) => {
    try {
      const hdrs = headers && headers.__loom_map ? __rt_to_json(headers) : undefined;
      const res = await window.Toolbox.net.fetch(String(url), { method: "GET", headers: hdrs });
      const raw = String(res && (res.text !== undefined ? res.text : res.body) || "");
      if (!res || !res.ok) {
        return __rt_err({ code: "net.http_" + String(res && res.status || 0), message: "HTTP request failed with status " + String(res && res.status || 0), detail: __rt_some(raw.slice(0, 200)) });
      }
      return __rt_ok(JSON.parse(raw));
    } catch (e) {
      return __rt_err({ code: "net.json_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/net.post': `async (url, body, headers) => {
    try {
      const hdrs = headers && headers.__loom_map ? __rt_to_json(headers) : undefined;
      const res = await window.Toolbox.net.fetch(String(url), { method: "POST", body: String(body), headers: hdrs });
      const resHeaders = new globalThis.Map();
      if (res && res.headers) for (const [k, v] of Object.entries(res.headers)) resHeaders.set(k.toLowerCase(), String(v));
      return __rt_ok(Object.freeze({
        status: Number(res && res.status || 0),
        ok: Boolean(res && res.ok),
        headers: __rt_map_wrap(resHeaders, false),
        body: String(res && (res.text !== undefined ? res.text : res.body) || ""),
      }));
    } catch (e) {
      return __rt_err({ code: "net.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/net.post_json': `async (url, payload, headers) => {
    try {
      const hdrs = Object.assign({ "content-type": "application/json" }, headers && headers.__loom_map ? __rt_to_json(headers) : {});
      const res = await window.Toolbox.net.fetch(String(url), { method: "POST", body: JSON.stringify(__rt_to_json(payload)), headers: hdrs });
      const resHeaders = new globalThis.Map();
      if (res && res.headers) for (const [k, v] of Object.entries(res.headers)) resHeaders.set(k.toLowerCase(), String(v));
      return __rt_ok(Object.freeze({
        status: Number(res && res.status || 0),
        ok: Boolean(res && res.ok),
        headers: __rt_map_wrap(resHeaders, false),
        body: String(res && (res.text !== undefined ? res.text : res.body) || ""),
      }));
    } catch (e) {
      return __rt_err({ code: "net.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/net.request': `async (method, url, headers, body) => {
    try {
      const hdrs = headers && headers.__loom_map ? __rt_to_json(headers) : undefined;
      const res = await window.Toolbox.net.fetch(String(url), { method: String(method).toUpperCase(), headers: hdrs, body: body === undefined ? undefined : String(body) });
      const resHeaders = new globalThis.Map();
      if (res && res.headers) for (const [k, v] of Object.entries(res.headers)) resHeaders.set(k.toLowerCase(), String(v));
      return __rt_ok(Object.freeze({
        status: Number(res && res.status || 0),
        ok: Boolean(res && res.ok),
        headers: __rt_map_wrap(resHeaders, false),
        body: String(res && (res.text !== undefined ? res.text : res.body) || ""),
      }));
    } catch (e) {
      return __rt_err({ code: "net.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,

  // ===== toolbox/intents =====
  'toolbox/intents.dispatch': `async (action, payload, targetAppId) => {
    try {
      const res = await window.Toolbox.intents.dispatch(String(action), payload === undefined ? undefined : __rt_to_json(payload), targetAppId === undefined ? undefined : String(targetAppId));
      return __rt_ok(res);
    } catch (e) {
      return __rt_err({ code: "intents.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/intents.list_handlers': `async (action) => {
    try {
      const list = await window.Toolbox.intents.listHandlers(String(action));
      const mapped = Array.isArray(list) ? list.map((h) => Object.freeze({ app_id: String(h.appId || ""), app_name: String(h.appName || "") })) : [];
      return __rt_ok(__rt_list(mapped, false));
    } catch (e) {
      return __rt_err({ code: "intents.list_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'toolbox/intents.on_handle': `(action, handler) => {
    const unsub = window.Toolbox && window.Toolbox.intents && window.Toolbox.intents.onHandle ? window.Toolbox.intents.onHandle(String(action), handler) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,

  // ===== toolbox/theme (verified `theme.get()` + disposable `onChange`) =====
  'toolbox/theme.current': `() => {
    const t = window.Toolbox && window.Toolbox.theme ? (typeof window.Toolbox.theme.get === "function" ? window.Toolbox.theme.get() : typeof window.Toolbox.theme.current === "function" ? window.Toolbox.theme.current() : "dark") : "dark";
    return Object.freeze({ __tag: t === "light" ? "Light" : "Dark" });
  }`,
  'toolbox/theme.on_change': `(cb) => {
    const unsub = window.Toolbox && window.Toolbox.theme && window.Toolbox.theme.onChange ? window.Toolbox.theme.onChange((t) => cb(Object.freeze({ __tag: t === "light" ? "Light" : "Dark" }))) : null;
    return Object.freeze({ dispose() { if (typeof unsub === "function") unsub(); } });
  }`,

  // ===== toolbox/dialogs =====
  'toolbox/dialogs.alert': 'async (msg, title) => { await window.Toolbox.dialogs.alert(String(msg), title === undefined ? undefined : String(title)); }',
  'toolbox/dialogs.confirm': 'async (msg, title) => Boolean(await window.Toolbox.dialogs.confirm(String(msg), title === undefined ? undefined : String(title)))',
  'toolbox/dialogs.prompt': 'async (msg, def, title) => { const r = await window.Toolbox.dialogs.prompt(String(msg), def === undefined ? undefined : String(def), title === undefined ? undefined : String(title)); return r === null || r === undefined ? __rt_none : __rt_some(String(r)); }',

  // ===== toolbox/log =====
  'toolbox/log.info': '(msg, detail) => { window.Toolbox && window.Toolbox.log && window.Toolbox.log.info(String(msg), detail === undefined ? undefined : __rt_to_json(detail)); }',
  'toolbox/log.warn': '(msg, detail) => { window.Toolbox && window.Toolbox.log && window.Toolbox.log.warn(String(msg), detail === undefined ? undefined : __rt_to_json(detail)); }',
  'toolbox/log.error': '(msg, detail) => { window.Toolbox && window.Toolbox.log && window.Toolbox.log.error(String(msg), detail === undefined ? undefined : __rt_to_json(detail)); }',

  // ===== toolbox/ui (Phase 1 compatibility bindings) =====
  'toolbox/ui.column': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-col";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'toolbox/ui.row': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-row";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'toolbox/ui.heading': `(txt) => {
    const el = document.createElement("h2");
    el.className = "loom-heading";
    el.textContent = String(txt);
    return el;
  }`,
  'toolbox/ui.text': `(txt) => {
    const el = document.createElement("p");
    el.className = "loom-text";
    el.textContent = String(txt);
    return el;
  }`,
  'toolbox/ui.card': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-card";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'toolbox/ui.badge': `(txt) => {
    const el = document.createElement("span");
    el.className = "loom-badge";
    el.textContent = String(txt);
    return el;
  }`,
  'toolbox/ui.button': `(label, onClick) => {
    const el = document.createElement("button");
    el.className = "loom-btn loom-btn-primary";
    el.type = "button";
    el.textContent = String(label);
    el.addEventListener("click", () => { void onClick(); });
    return el;
  }`,
  'toolbox/ui.mount': `(rootNode) => {
    const host = document.getElementById("app") || document.body;
    host.textContent = "";
    if (rootNode instanceof Node) host.appendChild(rootNode);
  }`,
};
