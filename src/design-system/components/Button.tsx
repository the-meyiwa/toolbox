import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  iconOnly?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'default',
  size = 'md',
  iconOnly = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const classes = [
    'tb-btn',
    variant !== 'default' ? `tb-btn--${variant}` : '',
    size === 'sm' ? 'tb-btn--sm' : '',
    iconOnly ? 'tb-btn--icon' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
