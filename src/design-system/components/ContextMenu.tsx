import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Icon, type IconName } from '../icons';

const MENU_TOP_SAFE_PX = 36; // Keeps menus cleanly below the 32px top menu bar

export interface ContextMenuItem {
  id: string;
  type?: 'item' | 'section';
  label: string;
  icon?: IconName;
  iconNode?: ReactNode;
  shortcut?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect?: () => void;
  submenu?: ContextMenuItem[];
}

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

function SubmenuPanel({
  panelRef,
  items,
  anchorRect,
  onCloseAll,
  onRequestReturnFocus,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  items: ContextMenuItem[];
  anchorRect: DOMRect;
  onCloseAll: () => void;
  onRequestReturnFocus: () => void;
}) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: anchorRect.right - 2,
    top: Math.max(MENU_TOP_SAFE_PX, anchorRect.top - 4),
  });

  const actionableIndices = useMemo(
    () =>
      items
        .map((it, idx) => (it.type !== 'section' && !it.disabled ? idx : -1))
        .filter((i) => i >= 0),
    [items],
  );

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchorRect.right - 2;
    if (left + rect.width > vw - 8) {
      left = Math.max(8, anchorRect.left - rect.width + 2);
    }
    const maxTop = Math.max(MENU_TOP_SAFE_PX, vh - rect.height - 8);
    const top = Math.max(MENU_TOP_SAFE_PX, Math.min(anchorRect.top - 4, maxTop));
    setPos({ left, top });
  }, [anchorRect, items, panelRef]);

  useEffect(() => {
    const first = actionableIndices[0];
    if (first !== undefined) {
      itemRefs.current[first]?.focus();
    }
  }, [actionableIndices]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onRequestReturnFocus();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCloseAll();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (actionableIndices.length === 0) return;
      const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
      const posInEnabled = actionableIndices.indexOf(activeIdx);
      const nextPos =
        e.key === 'ArrowDown'
          ? posInEnabled < 0 || posInEnabled >= actionableIndices.length - 1
            ? 0
            : posInEnabled + 1
          : posInEnabled <= 0
            ? actionableIndices.length - 1
            : posInEnabled - 1;
      const targetIdx = actionableIndices[nextPos];
      if (targetIdx !== undefined) itemRefs.current[targetIdx]?.focus();
    }
  };

  return (
    <div
      ref={panelRef}
      role="menu"
      className="tb-ctx-menu tb-ctx-submenu"
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, idx) => {
        if (item.type === 'section') {
          return (
            <div key={item.id} className="tb-ctx-section" role="presentation">
              {item.label}
            </div>
          );
        }
        return (
          <div key={item.id}>
            {item.dividerBefore ? <div className="tb-ctx-divider" /> : null}
            <button
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role="menuitem"
              className={`tb-ctx-item ${item.danger ? 'is-danger' : ''}`.trim()}
              disabled={item.disabled}
              onClick={() => {
                onCloseAll();
                item.onSelect?.();
              }}
            >
              <span className="tb-ctx-check" aria-hidden="true">
                {item.checked ? <Icon name="check" size={12} /> : null}
              </span>
              {item.iconNode ? (
                <span className="tb-ctx-icon-node" aria-hidden="true">
                  {item.iconNode}
                </span>
              ) : item.icon ? (
                <Icon name={item.icon} size={13} />
              ) : null}
              <span className="tb-ctx-label">{item.label}</span>
              {item.shortcut ? <span className="tb-ctx-shortcut">{item.shortcut}</span> : null}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: x,
    top: Math.max(MENU_TOP_SAFE_PX, y),
  });
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [submenuRect, setSubmenuRect] = useState<DOMRect | null>(null);

  const actionableIndices = useMemo(
    () =>
      items
        .map((it, idx) => (it.type !== 'section' && !it.disabled ? idx : -1))
        .filter((i) => i >= 0),
    [items],
  );

  useLayoutEffect(() => {
    if (!open) return;
    setOpenSubmenuId(null);
    setSubmenuRect(null);
    const el = menuRef.current;
    if (!el || typeof window === 'undefined') {
      setCoords({ left: x, top: Math.max(MENU_TOP_SAFE_PX, y) });
      return;
    }
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(x, vw - rect.width - 8));
    const maxTop = Math.max(MENU_TOP_SAFE_PX, vh - rect.height - 8);
    const top = Math.max(MENU_TOP_SAFE_PX, Math.min(y, maxTop));
    setCoords({ left, top });
  }, [open, x, y, items]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus();
    const handlePointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      const inMain = Boolean(menuRef.current && target && menuRef.current.contains(target));
      const inSub = Boolean(submenuRef.current && target && submenuRef.current.contains(target));
      if (!inMain && !inSub) {
        onClose();
      }
    };
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (openSubmenuId) {
          setOpenSubmenuId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('pointerdown', handlePointer, true);
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointer, true);
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [open, openSubmenuId, onClose]);

  if (!open) return null;

  const openSubForItem = (item: ContextMenuItem, idx: number) => {
    const btn = itemRefs.current[idx];
    if (!btn || !item.submenu || item.submenu.length === 0) return;
    setSubmenuRect(btn.getBoundingClientRect());
    setOpenSubmenuId(item.id);
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (actionableIndices.length === 0) return;
      const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
      let targetIdx: number | undefined;
      if (e.key === 'Home') {
        targetIdx = actionableIndices[0];
      } else if (e.key === 'End') {
        targetIdx = actionableIndices[actionableIndices.length - 1];
      } else {
        const pos = actionableIndices.indexOf(activeIdx);
        const nextPos =
          e.key === 'ArrowDown'
            ? pos < 0 || pos >= actionableIndices.length - 1
              ? 0
              : pos + 1
            : pos <= 0
              ? actionableIndices.length - 1
              : pos - 1;
        targetIdx = actionableIndices[nextPos];
      }
      if (targetIdx !== undefined) {
        itemRefs.current[targetIdx]?.focus();
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
      const item = items[activeIdx];
      if (item && item.submenu && item.submenu.length > 0 && !item.disabled) {
        e.preventDefault();
        openSubForItem(item, activeIdx);
      }
    }
  };

  const activeSubmenuItem = items.find((i) => i.id === openSubmenuId);

  return (
    <>
      <div
        ref={menuRef}
        role="menu"
        tabIndex={-1}
        className="tb-ctx-menu"
        style={{ left: coords.left, top: coords.top }}
        onKeyDown={handleMenuKeyDown}
      >
        {items.map((item, idx) => {
          if (item.type === 'section') {
            return (
              <div key={item.id} className="tb-ctx-section" role="presentation">
                {item.label}
              </div>
            );
          }

          const hasSubmenu = Boolean(item.submenu && item.submenu.length > 0);
          return (
            <div key={item.id}>
              {item.dividerBefore ? <div className="tb-ctx-divider" /> : null}
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                aria-haspopup={hasSubmenu ? 'menu' : undefined}
                aria-expanded={hasSubmenu ? openSubmenuId === item.id : undefined}
                className={`tb-ctx-item ${item.danger ? 'is-danger' : ''} ${openSubmenuId === item.id ? 'is-submenu-open' : ''}`.trim()}
                disabled={item.disabled}
                onMouseEnter={() => {
                  if (hasSubmenu && !item.disabled) {
                    openSubForItem(item, idx);
                  } else if (openSubmenuId) {
                    setOpenSubmenuId(null);
                  }
                }}
                onClick={() => {
                  if (hasSubmenu) {
                    openSubForItem(item, idx);
                    return;
                  }
                  onClose();
                  item.onSelect?.();
                }}
              >
                <span className="tb-ctx-check" aria-hidden="true">
                  {item.checked ? <Icon name="check" size={12} /> : null}
                </span>
                {item.iconNode ? (
                  <span className="tb-ctx-icon-node" aria-hidden="true">
                    {item.iconNode}
                  </span>
                ) : item.icon ? (
                  <Icon name={item.icon} size={13} />
                ) : null}
                <span className="tb-ctx-label">{item.label}</span>
                {hasSubmenu ? (
                  <Icon name="chevronRight" size={12} />
                ) : item.shortcut ? (
                  <span className="tb-ctx-shortcut">{item.shortcut}</span>
                ) : null}
              </button>
            </div>
          );
        })}
      </div>

      {activeSubmenuItem?.submenu && submenuRect ? (
        <SubmenuPanel
          panelRef={submenuRef}
          items={activeSubmenuItem.submenu}
          anchorRect={submenuRect}
          onCloseAll={onClose}
          onRequestReturnFocus={() => {
            const idx = items.findIndex((i) => i.id === activeSubmenuItem.id);
            setOpenSubmenuId(null);
            if (idx >= 0) itemRefs.current[idx]?.focus();
          }}
        />
      ) : null}
    </>
  );
}
