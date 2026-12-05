/* ============================================================
   Tab shell — compose multiple existing tool panels into one
   unified tool with a shared top tab bar, lifecycle forwarding,
   artifact routing, and optional headless execution dispatch.
   ============================================================ */

import { esc } from './form.js';
import { deliverToFileInput } from '../interop.js';

function hashParams() {
  const hash = typeof window !== 'undefined' ? (window.location.hash || '') : '';
  const q = hash.indexOf('?');
  return new URLSearchParams(q >= 0 ? hash.slice(q + 1) : '');
}

export function makeTabShell(def) {
  const tabMap = new Map(def.tabs.map((t) => [t.id, t]));

  const findTabForMode = (mode) => {
    if (!mode) return null;
    if (tabMap.has(mode)) return { tab: tabMap.get(mode), mode: null };
    if (def.aliasModes?.[mode]) {
      const a = def.aliasModes[mode];
      return { tab: tabMap.get(a.tab) || def.tabs[0], mode: a.mode ?? mode, options: a.options };
    }
    for (const t of def.tabs) {
      const modes = t.module?.describe?.()?.modes || [];
      if (modes.some((m) => m.id === mode)) return { tab: t, mode };
    }
    return null;
  };

  let hostEl = null;
  let panelEl = null;
  let navEl = null;
  let activeTab = null;
  let ctxRef = {};
  let controller = null;

  const updateButtons = (id) => {
    if (!navEl) return;
    for (const b of navEl.querySelectorAll('button[data-tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === id));
    }
  };

  const mountTab = (id, extraCtx = {}) => {
    const next = tabMap.get(id) || def.tabs[0];
    if (!next || !panelEl) return;
    if (activeTab?.module?.destroy) {
      try { activeTab.module.destroy(); } catch { /* ignore */ }
    }
    activeTab = next;
    updateButtons(next.id);
    panelEl.innerHTML = '';
    const passCtx = {
      ...ctxRef,
      ...extraCtx,
      switchTab: (targetId, subCtx) => mountTab(targetId, subCtx),
    };
    const res = next.module.render(panelEl, passCtx);
    if (res && typeof res.then === 'function') {
      return res.then(() => { def.onTabChange?.(next.id, panelEl, next.module); });
    }
    def.onTabChange?.(next.id, panelEl, next.module);
    return undefined;
  };

  const shell = {
    render(container, ctx = {}) {
      this.destroy();
      hostEl = container;
      ctxRef = { ...ctx };
      delete ctxRef.artifact;

      const params = hashParams();
      let initialId = def.defaultTab || def.tabs[0]?.id;
      const reqTab = ctx.tab || params.get('tab');
      const reqMode = ctx.mode || params.get('mode');
      if (reqTab && tabMap.has(reqTab)) initialId = reqTab;
      else if (reqMode) {
        const hit = findTabForMode(reqMode);
        if (hit) initialId = hit.tab.id;
      }
      if (ctx.artifact && def.pickTab) {
        const picked = def.pickTab(ctx.artifact);
        if (picked && tabMap.has(picked)) initialId = picked;
      }

      container.innerHTML = `
        <div class="kit kit-tabs-root" data-kit="${esc(def.id)}">
          <nav class="pw-seg kit-modes" role="tablist" aria-label="${esc(def.label || def.id)}">
            ${def.tabs.map((t) => `<button type="button" role="tab" data-tab="${esc(t.id)}" aria-selected="${t.id === initialId}">${esc(t.label)}</button>`).join('')}
          </nav>
          <div class="kit-tab-panel" data-el="panel"></div>
        </div>
      `;
      navEl = container.querySelector('nav.kit-modes');
      panelEl = container.querySelector('[data-el="panel"]');
      controller = new AbortController();
      navEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-tab]');
        if (!btn) return;
        const id = btn.dataset.tab;
        if (id && id !== activeTab?.id) mountTab(id);
      }, { signal: controller.signal });

      return mountTab(initialId, ctx);
    },

    switchTab(id, extraCtx = {}) {
      return mountTab(id, extraCtx);
    },

    get activeModule() {
      return activeTab?.module ?? null;
    },

    getArtifact() {
      return activeTab?.module?.getArtifact?.() ?? null;
    },

    async setArtifact(a) {
      if (!a) return;
      if (def.pickTab) {
        const target = def.pickTab(a);
        if (target && tabMap.has(target) && target !== activeTab?.id) {
          await mountTab(target);
        }
      }
      if (typeof activeTab?.module?.setArtifact === 'function') {
        await activeTab.module.setArtifact(a);
      } else if (panelEl) {
        await deliverToFileInput(panelEl, a);
      }
    },

    getAssistantContext() {
      return activeTab?.module?.getAssistantContext?.() ?? null;
    },

    destroy() {
      controller?.abort();
      controller = null;
      if (activeTab?.module?.destroy) {
        try { activeTab.module.destroy(); } catch { /* ignore */ }
      }
      activeTab = null;
      if (hostEl) {
        hostEl.innerHTML = '';
        hostEl = null;
      }
      panelEl = null;
      navEl = null;
      ctxRef = {};
    },
  };

  if (def.tabs.some((t) => typeof t.module?.runHeadless === 'function')) {
    shell.describe = () => {
      if (typeof def.describe === 'function') return def.describe();
      const modes = [];
      let input = 'Input';
      for (const t of def.tabs) {
        if (typeof t.module?.describe !== 'function') continue;
        const d = t.module.describe();
        if (d.input && input === 'Input') input = d.input;
        for (const m of d.modes || []) {
          const id = t.modePrefix ? `${t.modePrefix}${m.id}` : m.id;
          modes.push({ ...m, id, label: (d.modes || []).length > 1 ? `${t.label}: ${m.label}` : m.label });
        }
      }
      return { kind: 'text', execution: 'local', input, modes };
    };

    shell.runHeadless = async (input, options = {}) => {
      if (typeof def.runHeadless === 'function') return def.runHeadless(input, options);
      const opts = { ...(options || {}) };
      const reqTab = opts.tab;
      const reqMode = opts.mode;

      if (reqTab && tabMap.has(reqTab)) {
        const t = tabMap.get(reqTab);
        if (typeof t.module?.runHeadless !== 'function') throw new Error(`Mode "${reqTab}" requires its interface.`);
        const nextOpts = { ...opts };
        delete nextOpts.tab;
        if (nextOpts.mode === reqTab) delete nextOpts.mode;
        return t.module.runHeadless(input, nextOpts);
      }

      if (reqMode && def.aliasModes?.[reqMode]) {
        const alias = def.aliasModes[reqMode];
        const t = tabMap.get(alias.tab);
        const nextOpts = { ...(alias.options || {}), ...opts, mode: alias.mode ?? opts.mode };
        delete nextOpts.tab;
        return t.module.runHeadless(input, nextOpts);
      }

      for (const t of def.tabs) {
        if (typeof t.module?.runHeadless !== 'function') continue;
        if (t.modePrefix && reqMode?.startsWith(t.modePrefix)) {
          const innerMode = reqMode.slice(t.modePrefix.length);
          const nextOpts = { ...opts, mode: innerMode };
          delete nextOpts.tab;
          return t.module.runHeadless(input, nextOpts);
        }
        const modes = t.module.describe?.()?.modes || [];
        if (reqMode && modes.some((m) => m.id === reqMode)) {
          const nextOpts = { ...opts };
          delete nextOpts.tab;
          return t.module.runHeadless(input, nextOpts);
        }
        if (reqMode && t.id === reqMode) {
          const nextOpts = { ...opts };
          delete nextOpts.tab;
          delete nextOpts.mode;
          return t.module.runHeadless(input, nextOpts);
        }
      }

      if (reqMode) throw new Error('Choose a supported mode.');
      const firstHeadless = def.tabs.find((t) => typeof t.module?.runHeadless === 'function');
      if (!firstHeadless) throw new Error('No headless mode available.');
      return firstHeadless.module.runHeadless(input, opts);
    };
  }

  return shell;
}
