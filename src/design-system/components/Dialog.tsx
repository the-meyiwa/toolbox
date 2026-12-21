import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons';
import { Button } from './Button';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  ariaLabelledBy?: string;
}

export function Dialog({ open, title, onClose, children, footer, ariaLabelledBy }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const dialogNode = (
    <div
      className="tb-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="tb-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy || 'tb-dialog-title'}
      >
        <div className="tb-dialog-head">
          <h2 id={ariaLabelledBy || 'tb-dialog-title'} className="tb-dialog-title">
            {title}
          </h2>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close dialog">
            <Icon name="close" size={14} />
          </Button>
        </div>
        <div className="tb-dialog-body">{children}</div>
        {footer ? <div className="tb-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialogNode, document.body) : dialogNode;
}
