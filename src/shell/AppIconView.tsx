import { Icon } from '@design/icons';
import { sanitizeAppSvg, type AppIcon } from '@runtime/manifest';

export interface AppIconViewProps {
  icon: AppIcon;
  size?: number;
  className?: string;
}

export function AppIconView({ icon, size = 18, className }: AppIconViewProps) {
  if (icon.kind === 'builtin') {
    return <Icon name={icon.name} size={size} className={className} />;
  }

  const safeSvg = sanitizeAppSvg(icon.svg);
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
      // Sanitized via sanitizeAppSvg before insertion.
      dangerouslySetInnerHTML={{ __html: safeSvg }}
    />
  );
}
