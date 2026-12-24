/* The desktop shell mirrors a tool's existing navigation. The original DOM
 * stays in its workspace so scoped listeners, state and mobile layouts remain
 * intact. Commands always run through the original control. */
const MENUS = {
  'code-playground': '.cpg-menubar',
  'video-editor': '.ve-topbar .ve-actions',
  '3d-lab': '.lab-bar-right',
  calculator: '.calc-mode-bar',
  'math-utility': '.mx-modes',
  'diseases-database': '#dis-filter-pills',
  'compound-database': '#cd-cat-group',
  'cosmetics-database': '.cz-tabs',
};
export function mountToolMenubar(root, tool) {
  const header = document.getElementById('app-header');
  if (!header) return () => {};
  const desktop = matchMedia('(min-width: 769px)');
  const host = document.createElement('nav');
  host.className = 'tool-menubar';
  host.setAttribute('aria-label', `${tool.name} menu`);
  host.hidden = true;
  header.insertBefore(host, document.getElementById('header-actions'));
  let source, signature = '', pending = false, dead = false;
  let sources = [], mirrors = [], restoreRects = [];
  const indicator = document.createElement('span');
  indicator.className = 'tool-menu-active-line'; indicator.setAttribute('aria-hidden', 'true');
  const positionIndicator = () => {
    const active = host.querySelector('.tool-menu-copy button:is([aria-selected="true"],[aria-checked="true"])');
    indicator.style.opacity = active ? '1' : '0';
    if (active) { const r = active.getBoundingClientRect(), h = host.getBoundingClientRect(); indicator.style.width = `${r.width}px`; indicator.style.transform = `translateX(${r.left-h.left+host.scrollLeft}px)`; }
  };
  const restore = () => {
    restoreRects.forEach(fn => fn()); restoreRects = [];
    source?.classList.remove('tool-menu-source');
  };
  function paint() {
    pending = false;
    if (dead) return;
    const next = root.querySelector(MENUS[tool.id] || '[role="menubar"],nav[role="tablist"],.kit-modes,[role="tablist"]');
    if (!desktop.matches || !next || next.closest('[hidden],.hidden')) {
      restore(); source = null; signature = ''; host.replaceChildren(); host.hidden = true;
      header.classList.remove('has-tool-menu'); return;
    }
    if (source !== next) { restore(); source = next; signature = ''; }
    if (!source.classList.contains('tool-menu-source')) source.classList.add('tool-menu-source');
    if (source.outerHTML === signature) { positionIndicator(); return; }
    signature = source.outerHTML;
    const focused = mirrors.indexOf(document.activeElement);
    restoreRects.forEach(fn => fn()); restoreRects = [];
    const copy = source.cloneNode(true);
    copy.classList.remove('tool-menu-source');
    copy.classList.add('tool-menu-copy');
    copy.removeAttribute('id');
    sources = [source, ...source.querySelectorAll('*')];
    mirrors = [copy, ...copy.querySelectorAll('*')];
    const ids = new Map();
    mirrors.forEach((el, i) => {
      if (el.id) { ids.set(el.id, `desktop-tool-menu-${i}`); el.id = ids.get(el.id); }
      el.dataset.menuIndex = String(i);
      if (sources[i].matches('button,a,input,select')) {
        const original = Object.getOwnPropertyDescriptor(sources[i], 'getBoundingClientRect');
        const item = sources[i];
        item.getBoundingClientRect = () => el.getBoundingClientRect();
        restoreRects.push(() => original ? Object.defineProperty(item, 'getBoundingClientRect', original) : delete item.getBoundingClientRect);
      }
    });
    for (const el of mirrors) for (const attr of ['aria-controls', 'aria-labelledby', 'for']) {
      const id = el.getAttribute(attr); if (ids.has(id)) el.setAttribute(attr, ids.get(id));
    }
    host.classList.toggle('has-dropdown', !!copy.querySelector('[role="menu"]'));
    host.replaceChildren(copy, indicator); host.hidden = false;
    header.classList.add('has-tool-menu');
    if (focused >= 0) mirrors[focused]?.focus({ preventScroll: true });
    positionIndicator();
  }
  const schedule = () => { if (!pending && !dead) { pending = true; queueMicrotask(paint); } };
  host.addEventListener('click', e => {
    const el = e.target.closest('button,a,input,select');
    if (!el || el.disabled) return;
    e.preventDefault(); e.stopPropagation();
    sources[Number(el.dataset.menuIndex)]?.click();
    schedule();
  });
  host.addEventListener('pointerover', e => {
    const el = e.target.closest('.cpg-menu-item');
    if (el && !el.contains(e.relatedTarget)) sources[Number(el.dataset.menuIndex)]?.dispatchEvent(new MouseEvent('mouseenter'));
  });
  host.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      const trigger = e.target.closest('.cpg-menu-item')?.querySelector('.cpg-menu-trigger');
      const index = trigger ? Number(trigger.dataset.menuIndex) : -1;
      header.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      schedule(); if(index >= 0)queueMicrotask(() => mirrors[index]?.focus()); return;
    }
    const buttons = [...host.querySelectorAll('button:not([disabled])')].filter(b => b.getClientRects().length);
    const index = buttons.indexOf(e.target);
    if (index < 0 || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const at = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[at]?.focus();
  });
  const observer = new MutationObserver(records => {
    // Output clocks, streamed text and canvas updates do not change a tool's menu.
    // Keep discovery until the menu exists, then watch its own subtree/lifecycle.
    if (!source || !source.isConnected || records.some(record =>
      record.target === source || source.contains(record.target) ||
      (record.type === 'attributes' && record.target.contains?.(source) && ['hidden', 'class'].includes(record.attributeName))
    )) schedule();
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
  desktop.addEventListener('change', paint);
  const resize = new ResizeObserver(positionIndicator); resize.observe(host);
  paint();
  return () => { dead = true; observer.disconnect(); resize.disconnect(); desktop.removeEventListener('change', paint); restore(); host.remove(); header.classList.remove('has-tool-menu'); };
}
