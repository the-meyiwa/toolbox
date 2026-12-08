import { useEffect, useRef } from 'react';
import { Icon } from '@design/icons';
import type { ContextMenuItem } from './types';

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose]);

  if (!open || items.length === 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const approxH = items.length * 32 + 12;
  const clampedX = Math.max(8, Math.min(x, vw - 220));
  const clampedY = Math.max(36, Math.min(y, vh - approxH - 12));

  return (
    <div
      ref={menuRef}
      className="tb-context-menu"
      role="menu"
      style={{ left: clampedX, top: clampedY }}
    >
      {items.map((item) => (
        <div key={item.id}>
          {item.dividerBefore ? <div className="tb-divider" /> : null}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className={`tb-context-item ${item.danger ? 'is-danger' : ''}`.trim()}
            onClick={() => {
              item.onSelect();
              onClose();
            }}
          >
            <span className="tb-context-item-left">
              {item.icon ? <Icon name={item.icon} size={14} /> : null}
              <span>{item.label}</span>
            </span>
            {item.shortcut ? <span className="tb-context-shortcut">{item.shortcut}</span> : null}
          </button>
        </div>
      ))}
    </div>
  );
}
