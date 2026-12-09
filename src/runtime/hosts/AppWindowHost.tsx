import { Badge, Button, Icon } from '@design/index';
import { useStore } from '@shell/useStore';
import type { AppRuntime } from '../lifecycle';
import { IframeHost } from './iframe-host';
import { NativeHost } from './native-host';

export function AppWindowHost({
  runtime,
  instanceId,
}: {
  runtime: AppRuntime;
  instanceId: string;
}) {
  const instances = useStore(runtime.instancesStore);
  const instance = instances[instanceId];

  if (!instance) {
    return (
      <div style={{ padding: 16, color: 'var(--tb-text-muted)', fontSize: 12 }}>
        Application instance terminated.
      </div>
    );
  }

  if (instance.status === 'crashed') {
    return (
      <div
        role="alert"
        style={{
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          height: '100%',
          justifyContent: 'center',
          alignItems: 'flex-start',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="alert" size={18} />
          <h3 style={{ fontSize: 14, fontWeight: 600 }}>{instance.manifest.name} stopped unexpectedly</h3>
          <Badge tone="danger">crashed</Badge>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          This application encountered an error inside its boundary and was isolated to protect the desktop.
        </p>
        {instance.errorMessage ? (
          <pre
            style={{
              margin: 0,
              padding: '8px 10px',
              width: '100%',
              overflow: 'auto',
              border: '1px solid var(--tb-border)',
              borderRadius: 'var(--tb-radius-sm)',
              background: 'var(--tb-surface-alt)',
              fontFamily: 'var(--tb-font-mono)',
              fontSize: 11.5,
            }}
          >
            {instance.errorMessage}
          </pre>
        ) : null}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="primary" size="sm" onClick={() => void runtime.restartInstance(instance.instanceId)}>
            <Icon name="refresh" size={13} />
            <span>Reload Application</span>
          </Button>
          <Button size="sm" onClick={() => void runtime.closeInstance(instance.instanceId)}>
            Close Window
          </Button>
        </div>
      </div>
    );
  }

  const useNativeRebirthStoreHost =
    instance.manifest.developer.id === 'madselkie' &&
    instance.manifest.developer.verified &&
    instance.manifest.runtime.entry.startsWith('rebirth-store:');

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {instance.manifest.runtime.mode === 'sandbox-iframe' && !useNativeRebirthStoreHost ? (
        <IframeHost runtime={runtime} instance={instance} />
      ) : (
        <NativeHost runtime={runtime} instance={instance} />
      )}

      {instance.status === 'suspended' ? (
        <div
          role="status"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 15,
            background: 'var(--tb-scrim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              background: 'var(--tb-surface-elevated)',
              border: '1px solid var(--tb-border)',
              borderRadius: 'var(--tb-radius-md)',
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              boxShadow: 'var(--tb-shadow-menu)',
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Application Suspended</div>
              <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                API access is paused until resumed.
              </div>
            </div>
            <Button variant="primary" size="sm" onClick={() => runtime.resumeInstance(instance.instanceId)}>
              Resume
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
