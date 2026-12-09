/* ============================================================
   TOOLBOX — Menubars (File, Edit, View…)

   A row of menu titles; each opens Toolbox's own menu under it, and
   once one is open, moving to the next title switches to its menu,
   like a desktop app. Menus are built when opened, so what they
   offer always matches the moment (a disabled "Paste" with nothing
   copied, the current view ticked).

     createMenubar([{ label: 'File', items: () => [...] }, …])
       → the <nav> element, for a bar of your own
     mountHeaderMenubar(menus, { replaceNav })
       → puts it in the app header on wide screens; returns unmount

   Items are js/lib/context-menu.js items: { label, icon, shortcut,
   action, disabled, children, separator, destructive }.
   ============================================================ */

import { openMenuFromButton, closeContextMenu } from './context-menu.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const openMenu = () => document.getElementById('toolbox-context-menu');

export function createMenubar(menus, { className = '', label = 'Menu' } = {}) {
  const nav = document.createElement('nav');
  nav.className = `tb-menubar ${className}`.trim();
  nav.setAttribute('role', 'menubar');
  nav.setAttribute('aria-label', label);
  let current = null;   // the title whose menu is open

  // Pressing a title must not take focus (and the text selection) away from an editor.
  nav.addEventListener('mousedown', (e) => { if (e.target.closest('.tb-menubar-item')) e.preventDefault(); });
  const paint = () => {
    // data-menu is the index in the full list, so a hidden menu never shifts the ones after it.
    nav.innerHTML = menus.map((m, i) => (m.hidden?.() ? '' : `<button type="button" class="tb-menubar-item" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-menu="${i}">${esc(m.label)}</button>`)).join('');
  };

  const open = (button) => {
    const menu = menus[Number(button.dataset.menu)];
    if (!menu) return;
    current = button;
    nav.querySelectorAll('.tb-menubar-item').forEach((b) => b.classList.toggle('is-open', b === button));
    openMenuFromButton(button, { items: menu.items(), label: `${menu.label} menu`, className: 'tb-menubar-menu' });
    // Clear the open state when the menu goes, however it went.
    const watch = new MutationObserver(() => {
      if (openMenu()) return;
      watch.disconnect();
      if (current === button) { current = null; button.classList.remove('is-open'); }
    });
    watch.observe(document.body, { childList: true });
  };

  nav.addEventListener('click', (e) => {
    const b = e.target.closest('.tb-menubar-item');
    if (!b) return;
    if (current === b && openMenu()) { closeContextMenu(); return; }
    open(b);
  });
  // Once a menu is open, the next title opens on hover, as in a desktop menubar.
  nav.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.tb-menubar-item');
    if (b && current && current !== b && openMenu()) { closeContextMenu({ instant: true }); open(b); }
  });
  nav.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const items = [...nav.querySelectorAll('.tb-menubar-item')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus();
  });

  paint();
  nav.refresh = paint;
  return nav;
}

/** The menubar in the app header, on wide screens only. `replaceNav` hides Home/Tools/Files while it shows. */
export function mountHeaderMenubar(menus, { label = 'Menu', replaceNav = false } = {}) {
  const header = document.getElementById('app-header');
  if (!header || typeof matchMedia === 'undefined') return () => {};
  const wide = matchMedia('(min-width: 769px)');
  const bar = createMenubar(menus, { className: 'tb-header-menubar', label });
  const place = () => {
    bar.hidden = !wide.matches;
    header.classList.toggle('has-app-menu', wide.matches);
    header.classList.toggle('has-tool-menu', wide.matches && replaceNav);
  };
  const nav = header.querySelector('.desktop-nav');
  if (nav && !replaceNav) nav.after(bar);
  else header.insertBefore(bar, document.getElementById('header-actions'));
  place();
  wide.addEventListener('change', place);
  return () => {
    wide.removeEventListener('change', place);
    bar.remove();
    header.classList.remove('has-app-menu');
    if (replaceNav) header.classList.remove('has-tool-menu');
  };
}
