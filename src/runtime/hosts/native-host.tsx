import { Component, Suspense, lazy, useMemo, type ComponentType, type ReactNode } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxSDK } from '@sdk/types';
import type { AppInstance, AppRuntime } from '../lifecycle';
import { getNativeAppLoader } from '../system-manifests';

type NativeAppLoader = () => Promise<{ default: ComponentType<{ sdk: ToolboxSDK }> }>;
const lazyComponentCache = new WeakMap<NativeAppLoader, ComponentType<{ sdk: ToolboxSDK }>>();

function getCachedLazyApp(loader: NativeAppLoader | undefined): ComponentType<{ sdk: ToolboxSDK }> | null {
  if (!loader) return null;
  let comp = lazyComponentCache.get(loader);
  if (!comp) {
    comp = lazy(loader);
    lazyComponentCache.set(loader, comp);
  }
  return comp;
}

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

function MissingAppFallback({
  instance,
  onClose,
}: {
  instance: AppInstance;
  onClose: () => void;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        gap: 10,
        height: '100%',
        padding: 24,
        background: 'var(--tb-surface)',
      }}
    >
      <Badge tone="danger">Entry Missing</Badge>
      <h3 style={{ fontSize: 14, fontWeight: 600 }}>{instance.manifest.name}</h3>
      <p style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)', maxWidth: 420 }}>
        No native surface loader is registered for <code>{instance.appId}</code> (v
        {instance.manifest.version}). Close this window or check Tools Manager.
      </p>
      <Button size="sm" onClick={onClose}>
        <Icon name="close" size={13} />
        <span>Close Window</span>
      </Button>
    </div>
  );
}

export function NativeHost({ runtime, instance }: { runtime: AppRuntime; instance: AppInstance }) {
  const sdk = useMemo(() => instance.bridge.createDirectSdk(), [instance]);
  const loader = getNativeAppLoader(instance.appId);
  const LazyApp = getCachedLazyApp(loader);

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
        <MissingAppFallback
          instance={instance}
          onClose={() => void runtime.closeInstance(instance.instanceId)}
        />
      )}
    </NativeErrorBoundary>
  );
}
