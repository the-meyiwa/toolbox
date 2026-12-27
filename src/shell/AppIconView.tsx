import { resolveCustomIcon, type CustomIconId } from '@design/app-icons';
import { Icon } from '@design/icons';
import { sanitizeAppSvg, type AppIcon } from '@runtime/manifest';

export interface AppIconViewProps {
  icon?: AppIcon;
  /** Optional authoritative application ID (e.g. `com.toolbox.files`, `dev.madselkie.study`). */
  appId?: string;
  /** Optional explicit system/ecosystem icon key (`launcher`, `notifications`, `workspaces`, `loom`). */
  customId?: CustomIconId;
  size?: number;
  className?: string;
}

export function AppIconView({
  icon,
  appId,
  customId,
  size = 18,
  className,
}: AppIconViewProps) {
  const custom = resolveCustomIcon({ appId, customId });
  if (custom) {
    return (
      <span
        className={className ? `tb-app-icon-tile ${className}` : 'tb-app-icon-tile'}
        data-icon-style="tile"
        data-icon-family={custom.family}
        data-icon-id={custom.id}
        aria-hidden="true"
        style={{
          width: size,
          height: size,
        }}
      >
        <img
          src={custom.src}
          alt=""
          width={size}
          height={size}
          decoding="async"
          draggable={false}
          className="tb-app-icon-tile-img"
        />
      </span>
    );
  }

  if (!icon) {
    return <Icon name="apps" size={size} className={className} />;
  }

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
