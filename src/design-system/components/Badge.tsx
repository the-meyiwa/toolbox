import type { ReactNode } from 'react';

export interface BadgeProps {
  tone?: 'neutral' | 'warn' | 'danger' | 'ok';
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  const classes = [
    'tb-badge',
    tone !== 'neutral' ? `tb-badge--${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return <span className={classes}>{children}</span>;
}
