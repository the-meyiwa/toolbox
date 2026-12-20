import { Badge, Button, Dialog, Icon } from '@design/index';
import { PERMISSION_META } from '@runtime/permissions';
import type { AppPermission } from '@runtime/manifest';

export interface PermissionRequestPrompt {
  id: string;
  appId: string;
  appName: string;
  permission: string;
  reason?: string;
}

export interface PermissionDialogProps {
  request: PermissionRequestPrompt | null;
  onDecision: (granted: boolean, remember: boolean) => void;
}

export function PermissionDialog({ request, onDecision }: PermissionDialogProps) {
  if (!request) return null;
  const meta = PERMISSION_META[request.permission as AppPermission];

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Icon name="shield" size={18} />
          <span style={{ fontWeight: 600, color: 'var(--tb-text)' }}>{request.appName}</span>
          <Badge tone={meta?.risk === 'high' ? 'danger' : meta?.risk === 'medium' ? 'warn' : 'neutral'}>
            {meta ? `${meta.label} (${request.permission})` : request.permission}
          </Badge>
        </div>
        <p style={{ margin: 0 }}>
          {meta
            ? meta.description
            : `This application is requesting access to ${request.permission}.`}
        </p>
        {request.reason ? (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--tb-text-secondary)' }}>{request.reason}</p>
        ) : null}
      </div>
    </Dialog>
  );
}
