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

  const safeSvg = sanitizeAppSvg(icon.svg).replace(
    /^<svg\b([^>]*)>/i,
    (_m, attrs: string) => {
      const cleaned = attrs
        .replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      return `<svg${cleaned} width="${size}" height="${size}" style="display:block;width:100%;height:100%">`;
    },
  );
  return (
    <span
      className={className ? `tb-app-icon-svg ${className}` : 'tb-app-icon-svg'}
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
