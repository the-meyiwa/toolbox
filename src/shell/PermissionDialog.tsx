import { Badge, Button, Dialog, Icon } from '@design/index';
import { getCategoryCapabilities, getTrustLevelDisplay } from '@runtime/app-policy';
import type {
  AppEcosystemCategory,
  AppIcon,
  AppPermission,
  AppTrustLevel,
} from '@runtime/manifest';
import { PERMISSION_META } from '@runtime/permissions';
import { AppIconView } from './AppIconView';

export interface PermissionRequestPrompt {
  id: string;
  appId: string;
  appName: string;
  permission: string;
  reason?: string;
  appIcon?: AppIcon;
  category?: AppEcosystemCategory;
  trustLevel?: AppTrustLevel;
  publisherName?: string;
}

export interface PermissionDialogProps {
  request: PermissionRequestPrompt | null;
  onDecision: (granted: boolean, remember: boolean) => void;
}

export function PermissionDialog({ request, onDecision }: PermissionDialogProps) {
  if (!request) return null;
  const meta = PERMISSION_META[request.permission as AppPermission];
  const trustDisplay = request.trustLevel ? getTrustLevelDisplay(request.trustLevel) : null;
  const categoryLabel = request.category
    ? getCategoryCapabilities(request.category).label
    : null;

  return (
    <Dialog
      open
      title="Permission Request"
      onClose={() => onDecision(false, false)}
      footer={
        <>
          <Button onClick={() => onDecision(false, true)}>Deny</Button>
          <Button onClick={() => onDecision(true, false)}>Allow Once</Button>
          <Button variant="primary" onClick={() => onDecision(true, true)}>
            Allow
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {request.appIcon ? (
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 'var(--tb-radius-sm)',
                border: '1px solid var(--tb-border)',
                background: 'var(--tb-surface-alt)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AppIconView appId={request.appId} icon={request.appIcon} size={22} />
            </div>
          ) : (
            <Icon name="shield" size={20} />
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, color: 'var(--tb-text)' }}>{request.appName}</span>
              {categoryLabel ? <Badge>{categoryLabel}</Badge> : null}
              {trustDisplay ? (
                <Badge tone={trustDisplay.tone} title={trustDisplay.description}>
                  {trustDisplay.label}
                </Badge>
              ) : null}
            </div>
            {request.publisherName ? (
              <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', marginTop: 2 }}>
                {request.publisherName} · {request.appId}
              </div>
            ) : null}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: 'var(--tb-radius-sm)',
            border: '1px solid var(--tb-border)',
            background: 'var(--tb-surface-alt)',
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 12.5 }}>
            {meta ? meta.label : request.permission}
          </span>
          <Badge>{request.permission}</Badge>
          {meta ? (
            <Badge tone={meta.risk === 'high' ? 'danger' : meta.risk === 'medium' ? 'warn' : 'neutral'}>
              {meta.risk} risk
            </Badge>
          ) : null}
        </div>

        <p style={{ margin: 0, lineHeight: 1.5 }}>
          {meta
            ? meta.description
            : `This application is requesting access to ${request.permission}.`}
        </p>
        {request.reason ? (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--tb-text-secondary)' }}>{request.reason}</p>
        ) : null}
        {trustDisplay && request.trustLevel === 'self-declared' ? (
          <p style={{ margin: 0, fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
            {trustDisplay.description}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
