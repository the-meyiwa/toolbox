import { Component, Suspense, lazy, useMemo, type ReactNode } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxSDK } from '@sdk/types';
import type { AppInstance, AppRuntime } from '../lifecycle';
import { getNativeAppLoader } from '../system-manifests';

interface BoundaryProps {
  onCrash: (error: Error) => void;
  children: ReactNode;
}

interface BoundaryState {
  error: Error | null;
}

class NativeErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    this.props.onCrash(error);
  }

  render() {
    if (this.state.error) return null;
    return this.props.children;
  }
}

function DefaultSystemSurface({ sdk, instance }: { sdk: ToolboxSDK; instance: AppInstance }) {
  return (
    <div className="tb-phase2-pane">
      <div className="tb-phase2-header">
        <div>
          <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>{instance.manifest.name}</h3>
          <p style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
            {instance.manifest.description}
          </p>
        </div>
        <Badge>native runtime</Badge>
      </div>
      <div className="tb-phase2-grid">
        <div className="tb-phase2-kv">
          <div className="tb-phase2-k">Application ID</div>
          <div className="tb-phase2-v">{sdk.app.id}</div>
        </div>
        <div className="tb-phase2-kv">
          <div className="tb-phase2-k">Instance</div>
          <div className="tb-phase2-v">{sdk.app.instanceId}</div>
        </div>
        <div className="tb-phase2-kv">
          <div className="tb-phase2-k">Version</div>
          <div className="tb-phase2-v">{sdk.app.version}</div>
        </div>
        <div className="tb-phase2-kv">
          <div className="tb-phase2-k">SDK Version</div>
          <div className="tb-phase2-v">{sdk.sdkVersion}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {instance.manifest.permissions.map((p) => (
          <Badge key={p}>{p}</Badge>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          size="sm"
          onClick={() =>
            void sdk.notifications.send({
              title: `${sdk.app.name} notification`,
              body: `Instance ${sdk.app.instanceId} is connected to ToolboxSDK v${sdk.sdkVersion}.`,
            })
          }
        >
          <Icon name="bell" size={13} />
          <span>Test SDK Notification</span>
        </Button>
      </div>
    </div>
  );
}

export function NativeHost({ runtime, instance }: { runtime: AppRuntime; instance: AppInstance }) {
  const sdk = useMemo(() => instance.bridge.createDirectSdk(), [instance]);
  const loader = getNativeAppLoader(instance.appId);

  const LazyApp = useMemo(
    () => (loader ? lazy(loader) : null),
    // loader identity is registered once per appId at boot
    [loader],
  );

  return (
    <NativeErrorBoundary onCrash={(err) => runtime.crashInstance(instance.instanceId, err)}>
      {LazyApp ? (
        <Suspense
          fallback={
            <div style={{ padding: 16, color: 'var(--tb-text-muted)', fontSize: 12 }}>
              Loading {instance.manifest.name}...
            </div>
          }
        >
          <LazyApp sdk={sdk} />
        </Suspense>
      ) : (
        <DefaultSystemSurface sdk={sdk} instance={instance} />
      )}
    </NativeErrorBoundary>
  );
}
