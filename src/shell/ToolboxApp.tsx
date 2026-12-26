import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import { DesktopShell } from './DesktopShell';
import { FirstTimeSetup } from './FirstTimeSetup';
import { StandardShell } from './StandardShell';
import { useStore } from './useStore';
import { LoomRegistryPage } from '../registry/LoomRegistryPage';

const MOBILE_VIEWPORT_QUERY = '(max-width: 768px)';

export interface ToolboxAppProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

interface BoundaryState {
  error: Error | null;
}

/** Last-resort boundary: a shell render crash must never leave a blank page. */
class ToolboxErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Toolbox] Shell crashed:', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
          gap: 12,
          padding: 24,
          textAlign: 'center',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <h1 style={{ margin: 0, fontSize: 20 }}>Toolbox hit an unexpected error</h1>
        <p style={{ margin: 0, opacity: 0.7, maxWidth: 420 }}>
          Your files are safe. Reload to try again, or reopen Toolbox if the problem persists.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{ padding: '8px 16px', borderRadius: 999, border: '1px solid currentColor', background: 'transparent', cursor: 'pointer' }}
        >
          Reload Toolbox
        </button>
      </div>
    );
  }
}

export function ToolboxApp({ kernel, runtime }: ToolboxAppProps) {
  const settings = useStore(kernel.settings.store);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_VIEWPORT_QUERY).matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const [isRegistryRoute, setIsRegistryRoute] = useState(() =>
    typeof window !== 'undefined' &&
    (window.location.pathname === '/registry' || window.location.pathname.startsWith('/registry/')),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      setIsRegistryRoute(
        window.location.pathname === '/registry' || window.location.pathname.startsWith('/registry/'),
      );
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (isRegistryRoute) {
    return (
      <ToolboxErrorBoundary>
        <LoomRegistryPage
          onExitToToolbox={() => {
            window.history.pushState({}, '', '/');
            setIsRegistryRoute(false);
          }}
        />
      </ToolboxErrorBoundary>
    );
  }

  const useStandard = isMobileViewport || settings.environmentMode === 'standard';

  const shell = !settings.setupCompleted ? (
    <FirstTimeSetup kernel={kernel} />
  ) : useStandard ? (
    <StandardShell kernel={kernel} runtime={runtime} />
  ) : (
    <DesktopShell kernel={kernel} runtime={runtime} />
  );

  return <ToolboxErrorBoundary>{shell}</ToolboxErrorBoundary>;
}
