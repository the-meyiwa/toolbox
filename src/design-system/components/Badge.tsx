import type { ReactNode } from 'react';

export interface BadgeProps {
  tone?: 'neutral' | 'warn' | 'danger' | 'ok';
  children: ReactNode;
  className?: string;
  title?: string;
}

export function Badge({ tone = 'neutral', children, className = '', title }: BadgeProps) {
  const classes = [
    'tb-badge',
    tone !== 'neutral' ? `tb-badge--${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} title={title}>
      {children}
    </span>
  );
}
