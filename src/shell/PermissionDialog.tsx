import { Badge, Button, Dialog, Icon } from '@design/index';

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

  return (
    <Dialog
      open
      title="Permission Request"
      onClose={() => onDecision(false, false)}
      footer={
        <>
          <Button onClick={() => onDecision(false, true)}>Deny</Button>
          <Button variant="primary" onClick={() => onDecision(true, true)}>
            Allow
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="shield" size={18} />
          <span style={{ fontWeight: 600, color: 'var(--tb-text)' }}>{request.appName}</span>
          <Badge>{request.permission}</Badge>
        </div>
        <p>
          This application is requesting access to <strong>{request.permission}</strong>.
        </p>
        {request.reason ? <p>{request.reason}</p> : null}
      </div>
    </Dialog>
  );
}
