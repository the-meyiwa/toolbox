/**
 * Portable, tree-shakeable ES2022 DOM runtime for `std/ui`.
 * Zero Toolbox dependencies; zero raw innerHTML; accessible semantic HTML;
 * deterministic reactive dependency tracking + focus-preserving updates + `.dispose()`.
 */
export const STD_UI_RUNTIME: Record<string, string> = {
  'std/ui.state': `(initial) => {
    let current = initial;
    const listeners = new globalThis.Set();
    const api = Object.freeze({
      get() {
        const obs = globalThis.__loom_ui_observer;
        if (obs) obs.add(api);
        return current;
      },
      set(next) {
        if (Object.is(current, next)) return;
        current = next;
        for (const fn of Array.from(listeners)) {
          try { fn(current); } catch (e) { console.error("[Loom UI]", e); }
        }
      },
      update(fn) {
        api.set(fn(current));
      },
      subscribe(fn) {
        listeners.add(fn);
        return Object.freeze({ dispose() { listeners.delete(fn); } });
      },
    });
    return api;
  }`,

  'std/ui.derived': `(source, compute) => {
    let cached = compute(source.get());
    let srcSub = null;
    const listeners = new globalThis.Set();
    const ensureSub = () => {
      if (srcSub) return;
      cached = compute(source.get());
      srcSub = source.subscribe((v) => {
        const next = compute(v);
        if (Object.is(cached, next)) return;
        cached = next;
        for (const fn of Array.from(listeners)) {
          try { fn(cached); } catch (e) { console.error("[Loom UI]", e); }
        }
      });
    };
    const api = Object.freeze({
      get() {
        const obs = globalThis.__loom_ui_observer;
        if (obs) obs.add(api);
        if (!srcSub) cached = compute(source.get());
        return cached;
      },
      subscribe(fn) {
        listeners.add(fn);
        ensureSub();
        return Object.freeze({
          dispose() {
            listeners.delete(fn);
            if (listeners.size === 0 && srcSub) {
              srcSub.dispose();
              srcSub = null;
            }
          },
        });
      },
    });
    return api;
  }`,

  'std/ui.mount': `(rootNode) => {
    const host = document.getElementById("app") || document.body;
    host.textContent = "";
    if (rootNode instanceof Node) host.appendChild(rootNode);
    return Object.freeze({
      dispose() {
        host.textContent = "";
      },
    });
  }`,

  'std/ui.mount_app': `(renderFn) => {
    const host = document.getElementById("app") || document.body;
    let activeSubs = [];
    let disposed = false;
    let scheduled = false;

    const clearSubs = () => {
      for (const s of activeSubs) s.dispose();
      activeSubs = [];
    };

    const renderNow = () => {
      if (disposed) return;
      scheduled = false;
      const activeEl = document.activeElement;
      const activeId = activeEl && activeEl.id ? activeEl.id : null;
      const selStart = activeEl && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
      const selEnd = activeEl && typeof activeEl.selectionEnd === "number" ? activeEl.selectionEnd : null;

      clearSubs();
      const tracked = new globalThis.Set();
      const prevObs = globalThis.__loom_ui_observer;
      globalThis.__loom_ui_observer = tracked;
      let nextTree;
      try {
        nextTree = renderFn();
      } finally {
        globalThis.__loom_ui_observer = prevObs;
      }

      for (const dep of tracked) {
        activeSubs.push(dep.subscribe(() => {
          if (disposed || scheduled) return;
          scheduled = true;
          Promise.resolve().then(renderNow);
        }));
      }

      host.textContent = "";
      if (nextTree instanceof Node) host.appendChild(nextTree);

      if (activeId) {
        const restored = document.getElementById(activeId);
        if (restored && typeof restored.focus === "function") {
          restored.focus();
          if (selStart !== null && selEnd !== null && typeof restored.setSelectionRange === "function") {
            try { restored.setSelectionRange(selStart, selEnd); } catch (_) {}
          }
        }
      }
    };

    renderNow();
    return Object.freeze({
      dispose() {
        disposed = true;
        clearSubs();
        host.textContent = "";
      },
    });
  }`,

  // Layout & containers
  'std/ui.column': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-col";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'std/ui.row': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-row";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'std/ui.grid': `(cols, children) => {
    const el = document.createElement("div");
    el.className = "loom-grid";
    el.style.gridTemplateColumns = "repeat(" + Math.max(1, cols) + ", minmax(0, 1fr))";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'std/ui.card': `(children) => {
    const el = document.createElement("div");
    el.className = "loom-card";
    for (const c of children) if (c instanceof Node) el.appendChild(c);
    return el;
  }`,
  'std/ui.section': `(title, children) => {
    const sec = document.createElement("section");
    sec.className = "loom-section";
    if (String(title).length > 0) {
      const h = document.createElement("h3");
      h.className = "loom-subheading";
      h.textContent = String(title);
      sec.appendChild(h);
    }
    for (const c of children) if (c instanceof Node) sec.appendChild(c);
    return sec;
  }`,
  'std/ui.divider': `() => {
    const hr = document.createElement("hr");
    hr.className = "loom-divider";
    return hr;
  }`,
  'std/ui.spacer': `() => {
    const sp = document.createElement("div");
    sp.className = "loom-spacer";
    return sp;
  }`,
  'std/ui.empty': '() => document.createComment("loom-empty")',
  'std/ui.styled': `(classes, styles, child) => {
    const wrap = child instanceof HTMLElement ? child : (() => { const d = document.createElement("div"); if (child instanceof Node) d.appendChild(child); return d; })();
    if (classes) wrap.className = (wrap.className ? wrap.className + " " : "") + String(classes);
    if (styles && styles.__loom_map) {
      for (const [k, v] of styles.__data.entries()) {
        wrap.style.setProperty(String(k), String(v));
      }
    }
    return wrap;
  }`,

  // Typography & status
  'std/ui.heading': `(txt) => {
    const el = document.createElement("h1");
    el.className = "loom-heading";
    el.textContent = String(txt);
    return el;
  }`,
  'std/ui.subheading': `(txt) => {
    const el = document.createElement("h2");
    el.className = "loom-subheading";
    el.textContent = String(txt);
    return el;
  }`,
  'std/ui.text': `(txt) => {
    const el = document.createElement("p");
    el.className = "loom-text";
    el.textContent = String(txt);
    return el;
  }`,
  'std/ui.muted': `(txt) => {
    const el = document.createElement("p");
    el.className = "loom-muted";
    el.textContent = String(txt);
    return el;
  }`,
  'std/ui.badge': `(txt, tone) => {
    const el = document.createElement("span");
    el.className = "loom-badge loom-badge-" + String(tone || "neutral");
    el.textContent = String(txt);
    return el;
  }`,
  'std/ui.stat': `(label, value, sub) => {
    const box = document.createElement("div");
    box.className = "loom-stat";
    const l = document.createElement("div");
    l.className = "loom-stat-label";
    l.textContent = String(label);
    const v = document.createElement("div");
    v.className = "loom-stat-value";
    v.textContent = String(value);
    box.appendChild(l);
    box.appendChild(v);
    if (sub !== undefined && String(sub).length > 0) {
      const s = document.createElement("div");
      s.className = "loom-stat-sub";
      s.textContent = String(sub);
      box.appendChild(s);
    }
    return box;
  }`,
  'std/ui.empty_state': `(title, description) => {
    const box = document.createElement("div");
    box.className = "loom-empty";
    box.setAttribute("role", "status");
    const h = document.createElement("p");
    h.className = "loom-empty-title";
    h.textContent = String(title);
    const p = document.createElement("p");
    p.className = "loom-muted";
    p.textContent = String(description);
    box.appendChild(h);
    box.appendChild(p);
    return box;
  }`,
  'std/ui.loading_state': `(message) => {
    const box = document.createElement("div");
    box.className = "loom-loading";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.textContent = String(message || "Loading...");
    return box;
  }`,
  'std/ui.error_banner': `(message, detail) => {
    const box = document.createElement("div");
    box.className = "loom-error";
    box.setAttribute("role", "alert");
    const strong = document.createElement("strong");
    strong.textContent = String(message);
    box.appendChild(strong);
    if (detail !== undefined && String(detail).length > 0) {
      const p = document.createElement("div");
      p.className = "loom-error-detail";
      p.textContent = String(detail);
      box.appendChild(p);
    }
    return box;
  }`,
  'std/ui.progress_bar': `(percent, label) => {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    const wrap = document.createElement("div");
    wrap.className = "loom-progress-wrap";
    if (label !== undefined && String(label).length > 0) {
      const lbl = document.createElement("div");
      lbl.className = "loom-muted";
      lbl.textContent = String(label);
      wrap.appendChild(lbl);
    }
    const track = document.createElement("div");
    track.className = "loom-progress-track";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", String(Math.round(clamped)));
    const fill = document.createElement("div");
    fill.className = "loom-progress-fill";
    fill.style.width = clamped + "%";
    track.appendChild(fill);
    wrap.appendChild(track);
    return wrap;
  }`,
  'std/ui.bar_chart': `(bars) => {
    const wrap = document.createElement("div");
    wrap.className = "loom-chart";
    wrap.setAttribute("role", "list");
    const items = Array.from(bars);
    let maxVal = 0;
    for (const b of items) if (b.value > maxVal) maxVal = b.value;
    if (maxVal <= 0) maxVal = 1;
    for (const b of items) {
      const row = document.createElement("div");
      row.className = "loom-chart-row";
      row.setAttribute("role", "listitem");
      const meta = document.createElement("div");
      meta.className = "loom-chart-meta";
      const lbl = document.createElement("span");
      lbl.textContent = String(b.label);
      const val = document.createElement("span");
      val.className = "loom-muted";
      val.textContent = String(b.display);
      meta.appendChild(lbl);
      meta.appendChild(val);
      const track = document.createElement("div");
      track.className = "loom-chart-track";
      const fill = document.createElement("div");
      fill.className = "loom-chart-bar";
      fill.style.width = Math.max(0, Math.min(100, (b.value / maxVal) * 100)) + "%";
      track.appendChild(fill);
      row.appendChild(meta);
      row.appendChild(track);
      wrap.appendChild(row);
    }
    return wrap;
  }`,

  // Interactive controls & forms
  'std/ui.button': `(label, onClick) => {
    const el = document.createElement("button");
    el.className = "loom-btn loom-btn-primary";
    el.type = "button";
    el.textContent = String(label);
    el.addEventListener("click", () => { void onClick(); });
    return el;
  }`,
  'std/ui.button_variant': `(label, variant, onClick) => {
    const el = document.createElement("button");
    el.className = "loom-btn loom-btn-" + String(variant || "secondary");
    el.type = "button";
    el.textContent = String(label);
    el.addEventListener("click", () => { void onClick(); });
    return el;
  }`,
  'std/ui.button_disabled': `(label, disabled, onClick) => {
    const el = document.createElement("button");
    el.className = "loom-btn loom-btn-primary";
    el.type = "button";
    el.disabled = Boolean(disabled);
    el.textContent = String(label);
    el.addEventListener("click", () => { if (!el.disabled) void onClick(); });
    return el;
  }`,
  'std/ui.input': `(id, value, placeholder, onInput) => {
    const el = document.createElement("input");
    el.className = "loom-input";
    el.type = "text";
    if (id) el.id = String(id);
    el.value = String(value);
    el.placeholder = String(placeholder);
    el.setAttribute("aria-label", String(placeholder || id || "Input"));
    el.addEventListener("input", (ev) => { void onInput(String(ev.target.value)); });
    return el;
  }`,
  'std/ui.textarea': `(id, value, placeholder, onInput) => {
    const el = document.createElement("textarea");
    el.className = "loom-textarea";
    if (id) el.id = String(id);
    el.value = String(value);
    el.placeholder = String(placeholder);
    el.setAttribute("aria-label", String(placeholder || id || "Text area"));
    el.addEventListener("input", (ev) => { void onInput(String(ev.target.value)); });
    return el;
  }`,
  'std/ui.checkbox': `(label, checked, onChange) => {
    const wrap = document.createElement("label");
    wrap.className = "loom-checkbox";
    const inp = document.createElement("input");
    inp.type = "checkbox";
    inp.checked = Boolean(checked);
    inp.addEventListener("change", (ev) => { void onChange(Boolean(ev.target.checked)); });
    const span = document.createElement("span");
    span.textContent = String(label);
    wrap.appendChild(inp);
    wrap.appendChild(span);
    return wrap;
  }`,
  'std/ui.select': `(id, value, options, onChange) => {
    const sel = document.createElement("select");
    sel.className = "loom-select";
    if (id) sel.id = String(id);
    sel.setAttribute("aria-label", String(id || "Select"));
    for (const opt of options) {
      const o = document.createElement("option");
      o.value = String(opt.value);
      o.textContent = String(opt.label);
      if (String(opt.value) === String(value)) o.selected = true;
      sel.appendChild(o);
    }
    sel.value = String(value);
    sel.addEventListener("change", (ev) => { void onChange(String(ev.target.value)); });
    return sel;
  }`,
  'std/ui.form': `(children, onSubmit) => {
    const f = document.createElement("form");
    f.className = "loom-form";
    f.addEventListener("submit", (ev) => { ev.preventDefault(); void onSubmit(); });
    for (const c of children) if (c instanceof Node) f.appendChild(c);
    return f;
  }`,
  'std/ui.tabs': `(activeId, items, onSelect) => {
    const bar = document.createElement("div");
    bar.className = "loom-tabs";
    bar.setAttribute("role", "tablist");
    for (const item of items) {
      const btn = document.createElement("button");
      const active = String(item.id) === String(activeId);
      btn.type = "button";
      btn.className = "loom-tab" + (active ? " loom-tab-active" : "");
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.textContent = String(item.label);
      btn.addEventListener("click", () => { void onSelect(String(item.id)); });
      bar.appendChild(btn);
    }
    return bar;
  }`,

  // Data presentation, conditionals & dialogs
  'std/ui.table': `(headers, rows) => {
    const wrap = document.createElement("div");
    wrap.className = "loom-table-wrap";
    const tbl = document.createElement("table");
    tbl.className = "loom-table";
    const thead = document.createElement("thead");
    const htr = document.createElement("tr");
    for (const h of headers) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = String(h);
      htr.appendChild(th);
    }
    thead.appendChild(htr);
    tbl.appendChild(thead);
    const tbody = document.createElement("tbody");
    for (const r of rows) {
      const tr = document.createElement("tr");
      for (const cell of r) {
        const td = document.createElement("td");
        td.textContent = String(cell);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    return wrap;
  }`,
  'std/ui.list_view': `(children) => {
    const ul = document.createElement("ul");
    ul.className = "loom-list";
    for (const c of children) {
      if (!(c instanceof Node)) continue;
      const li = document.createElement("li");
      li.className = "loom-list-item";
      li.appendChild(c);
      ul.appendChild(li);
    }
    return ul;
  }`,
  'std/ui.when': '(cond, renderFn) => (cond ? renderFn() : document.createComment("loom-when-false"))',
  'std/ui.each': `(items, renderFn) => {
    const el = document.createElement("div");
    el.className = "loom-each";
    for (const item of items) {
      const node = renderFn(item);
      if (node instanceof Node) el.appendChild(node);
    }
    return el;
  }`,
  'std/ui.modal': `(open, title, bodyNode, onClose) => {
    if (!open) return document.createComment("loom-modal-closed");
    const backdrop = document.createElement("div");
    backdrop.className = "loom-modal-backdrop";
    const dialog = document.createElement("div");
    dialog.className = "loom-modal";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", String(title));
    const head = document.createElement("div");
    head.className = "loom-modal-head";
    const h = document.createElement("h3");
    h.className = "loom-subheading";
    h.textContent = String(title);
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "loom-btn loom-btn-ghost";
    closeBtn.setAttribute("aria-label", "Close dialog");
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", () => { void onClose(); });
    head.appendChild(h);
    head.appendChild(closeBtn);
    dialog.appendChild(head);
    if (bodyNode instanceof Node) dialog.appendChild(bodyNode);
    backdrop.appendChild(dialog);
    backdrop.addEventListener("keydown", (ev) => { if (ev.key === "Escape") void onClose(); });
    return backdrop;
  }`,
};
