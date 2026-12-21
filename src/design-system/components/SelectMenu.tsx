import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ReactNode;
}

export interface SelectMenuProps<T extends string = string> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  id?: string;
  /** 'default' (30px labeled), 'sm' (26px compact), 'icon' (icon + small chevron symbol only) */
  variant?: 'default' | 'sm' | 'icon';
  /** Leading icon rendered in the trigger */
  icon?: React.ReactNode;
  /** Popover horizontal alignment */
  align?: 'left' | 'right';
  /** Expand trigger to fill its container width */
  fullWidth?: boolean;
  /** Optional muted prefix text shown before the selected label */
  prefix?: string;
  /** Tooltip title on trigger */
  title?: string;
  disabled?: boolean;
  className?: string;
  menuMinWidth?: number;
}

export function SelectMenu<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  variant = 'default',
  icon,
  align = 'left',
  fullWidth = false,
  prefix,
  title,
  disabled = false,
  className = '',
  menuMinWidth,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState<number>(() =>
    Math.max(0, options.findIndex((opt) => opt.value === value)),
  );
  const [menuPos, setMenuPos] = useState<{ left: number; top: number; minWidth: number; flipUp: boolean } | null>(
    null,
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const activeOption = options.find((opt) => opt.value === value) ?? options[0];

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const trigger = triggerRef.current;
    if (!trigger) return;

    const updatePosition = () => {
      const tRect = trigger.getBoundingClientRect();
      const menuEl = menuRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minW = Math.max(menuMinWidth ?? 176, Math.round(tRect.width));
      const measuredW = menuEl ? Math.max(menuEl.getBoundingClientRect().width, minW) : minW;
      const measuredH = menuEl ? menuEl.getBoundingClientRect().height : Math.min(280, options.length * 34 + 12);

      let left = align === 'right' ? tRect.right - measuredW : tRect.left;
      left = Math.max(8, Math.min(left, vw - measuredW - 8));

      const spaceBelow = vh - tRect.bottom - 8;
      const spaceAbove = tRect.top - 8;
      const flipUp = spaceBelow < measuredH && spaceAbove > spaceBelow;
      const rawTop = flipUp ? tRect.top - measuredH - 6 : tRect.bottom + 6;
      const top = Math.max(8, Math.min(rawTop, vh - measuredH - 8));

      setMenuPos({ left: Math.round(left), top: Math.round(top), minWidth: minW, flipUp });
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, align, menuMinWidth, options.length]);

  useEffect(() => {
    if (!open) return;
    const activeIdx = options.findIndex((opt) => opt.value === value);
    setFocusIdx(activeIdx >= 0 ? activeIdx : 0);

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const inWrap = Boolean(wrapRef.current && target && wrapRef.current.contains(target));
      const inMenu = Boolean(menuRef.current && target && menuRef.current.contains(target));
      if (!inWrap && !inMenu) {
        setOpen(false);
      }
    };
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusIdx((idx) => (idx + 1) % Math.max(1, options.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusIdx((idx) => (idx - 1 + Math.max(1, options.length)) % Math.max(1, options.length));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setFocusIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setFocusIdx(Math.max(0, options.length - 1));
      } else if (e.key === 'Enter' || e.key === ' ') {
        const picked = options[focusIdx];
        if (picked) {
          e.preventDefault();
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, options, value, focusIdx, onChange]);

  const handleSelect = (nextValue: T) => {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const resolvedTitle =
    title ?? (variant === 'icon' && activeOption ? `${ariaLabel}: ${activeOption.label}` : undefined);

  const menuEl = open ? (
    <div
      ref={menuRef}
      id={listId}
      role="listbox"
      aria-label={ariaLabel}
      className={[
        'tb-select-menu',
        'is-portaled',
        `is-align-${align}`,
        menuPos?.flipUp ? 'is-flip-up' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        menuPos
          ? { left: menuPos.left, top: menuPos.top, minWidth: menuPos.minWidth }
          : { visibility: 'hidden', left: 0, top: 0 }
      }
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        const highlighted = idx === focusIdx;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            aria-selected={selected}
            className={[
              'tb-select-option',
              selected ? 'is-selected' : '',
              highlighted ? 'is-highlighted' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onMouseEnter={() => setFocusIdx(idx)}
            onClick={() => handleSelect(opt.value)}
          >
            <span className="tb-select-check" aria-hidden="true">
              {selected ? <Icon name="check" size={12} /> : null}
            </span>
            {opt.icon ? (
              <span className="tb-select-opt-icon" aria-hidden="true">
                {opt.icon}
              </span>
            ) : null}
            <span className="tb-select-opt-copy">
              <span className="tb-select-opt-label">{opt.label}</span>
              {opt.description ? (
                <span className="tb-select-opt-desc">{opt.description}</span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div
      ref={wrapRef}
      className={[
        'tb-select-wrap',
        fullWidth ? 'is-full' : '',
        open ? 'is-open' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        className={[
          'tb-select-trigger',
          variant === 'sm' ? 'tb-select-trigger--sm' : '',
          variant === 'icon' ? 'tb-select-trigger--icon' : '',
          open ? 'is-open' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        title={resolvedTitle}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon ? (
          <span className="tb-select-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}

        {variant !== 'icon' ? (
          <span className="tb-select-value">
            {prefix ? <span className="tb-select-prefix">{prefix}</span> : null}
            <span className="tb-select-value-text">{activeOption?.label ?? value}</span>
          </span>
        ) : null}

        <span className="tb-select-chevron" aria-hidden="true">
          <Icon name="chevronDown" size={variant === 'icon' ? 11 : 12} />
        </span>
      </button>

      {menuEl && (typeof document !== 'undefined' ? createPortal(menuEl, document.body) : menuEl)}
    </div>
  );
}
