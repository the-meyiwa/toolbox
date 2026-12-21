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
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../icons';

const VIEWPORT_PAD_PX = 8;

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
  title?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

function SubmenuPanel({
  panelRef,
  items,
  anchorRect,
  onCloseAll,
  onRequestReturnFocus,
  onPointerEnterPanel,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  items: ContextMenuItem[];
  anchorRect: DOMRect;
  onCloseAll: () => void;
  onRequestReturnFocus: () => void;
  onPointerEnterPanel: () => void;
}) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: Math.round(anchorRect.right - 2),
    top: Math.max(VIEWPORT_PAD_PX, Math.round(anchorRect.top - 5)),
  });

  const actionableIndices = useMemo(
    () =>
      items
        .map((it, idx) => (it.type !== 'section' && !it.disabled ? idx : -1))
        .filter((i) => i >= 0),
    [items],
  );
  const hasAnyChecks = useMemo(() => items.some((i) => i.checked !== undefined), [items]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchorRect.right - 2;
    if (left + rect.width > vw - VIEWPORT_PAD_PX) {
      left = Math.max(VIEWPORT_PAD_PX, anchorRect.left - rect.width + 2);
    }
    const maxTop = Math.max(VIEWPORT_PAD_PX, vh - rect.height - VIEWPORT_PAD_PX);
    const top = Math.max(VIEWPORT_PAD_PX, Math.min(anchorRect.top - 5, maxTop));
    setPos({ left: Math.round(left), top: Math.round(top) });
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
      onMouseEnter={onPointerEnterPanel}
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

export function ContextMenu({ open, x, y, title, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const submenuCloseTimer = useRef<number | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: Math.round(x),
    top: Math.round(y),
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
  const hasAnyChecks = useMemo(() => items.some((i) => i.checked !== undefined), [items]);

  const clearSubmenuTimer = () => {
    if (submenuCloseTimer.current !== null) {
      window.clearTimeout(submenuCloseTimer.current);
      submenuCloseTimer.current = null;
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    clearSubmenuTimer();
    setOpenSubmenuId(null);
    setSubmenuRect(null);
    const el = menuRef.current;
    if (!el || typeof window === 'undefined') {
      setCoords({ left: Math.round(x), top: Math.round(y) });
      return;
    }
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Anchor directly at the cursor (0px gap); flip cleanly only when overflowing viewport edges
    let left = x;
    if (left + rect.width > vw - VIEWPORT_PAD_PX) {
      left = x - rect.width >= VIEWPORT_PAD_PX ? x - rect.width : vw - rect.width - VIEWPORT_PAD_PX;
    }
    left = Math.max(VIEWPORT_PAD_PX, left);

    let top = y;
    if (top + rect.height > vh - VIEWPORT_PAD_PX) {
      top = y - rect.height >= VIEWPORT_PAD_PX ? y - rect.height : vh - rect.height - VIEWPORT_PAD_PX;
    }
    top = Math.max(VIEWPORT_PAD_PX, top);

    setCoords({ left: Math.round(left), top: Math.round(top) });
  }, [open, x, y, items]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus({ preventScroll: true });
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
    const handleResize = () => onClose();
    window.addEventListener('pointerdown', handlePointer, true);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleResize);
    return () => {
      clearSubmenuTimer();
      window.removeEventListener('pointerdown', handlePointer, true);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, openSubmenuId, onClose]);

  if (!open) return null;

  const openSubForItem = (item: ContextMenuItem, idx: number) => {
    clearSubmenuTimer();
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

  const menuTree = (
    <>
      <div
        ref={menuRef}
        role="menu"
        tabIndex={-1}
        className="tb-ctx-menu"
        style={{ left: coords.left, top: coords.top }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={handleMenuKeyDown}
      >
        {title ? (
          <div className="tb-ctx-title" role="presentation" title={title}>
            {title}
          </div>
        ) : null}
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
                    clearSubmenuTimer();
                    submenuCloseTimer.current = window.setTimeout(() => {
                      setOpenSubmenuId(null);
                    }, 90);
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
                {hasAnyChecks ? (
                  <span className="tb-ctx-check" aria-hidden="true">
                    {item.checked ? <Icon name="check" size={12} /> : null}
                  </span>
                ) : null}
                {item.iconNode ? (
                  <span className="tb-ctx-icon-node" aria-hidden="true">
                    {item.iconNode}
                  </span>
                ) : item.icon ? (
                  <Icon name={item.icon} size={14} />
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
          onPointerEnterPanel={clearSubmenuTimer}
          onRequestReturnFocus={() => {
            const idx = items.findIndex((i) => i.id === activeSubmenuItem.id);
            setOpenSubmenuId(null);
            if (idx >= 0) itemRefs.current[idx]?.focus();
          }}
        />
      ) : null}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(menuTree, document.body) : menuTree;
}
