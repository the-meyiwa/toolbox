import { Component, Suspense, lazy, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import { useStoreSelector } from './useStore';

const DesktopShell = lazy(() =>
  import('./DesktopShell').then((m) => ({ default: m.DesktopShell })),
);
const StandardShell = lazy(() =>
  import('./StandardShell').then((m) => ({ default: m.StandardShell })),
);
const MobileShell = lazy(() =>
  import('./mobile/MobileShell').then((m) => ({ default: m.MobileShell })),
);
const FirstTimeSetup = lazy(() =>
  import('./FirstTimeSetup').then((m) => ({ default: m.FirstTimeSetup })),
);
const LoomRegistryPage = lazy(() =>
  import('../registry/LoomRegistryPage').then((m) => ({ default: m.LoomRegistryPage })),
);

const SHELL_FALLBACK = (
  <div
    style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--tb-bg, transparent)',
      color: 'var(--tb-text-muted, #666)',
      fontSize: 13,
      fontFamily: 'system-ui, sans-serif',
    }}
  >
    Loading…
  </div>
);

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
  const setupCompleted = useStoreSelector(kernel.settings.store, (s) => s.setupCompleted);
  const environmentMode = useStoreSelector(kernel.settings.store, (s) => s.environmentMode);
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
        <Suspense fallback={SHELL_FALLBACK}>
          <LoomRegistryPage
            onExitToToolbox={() => {
              window.history.pushState({}, '', '/');
              setIsRegistryRoute(false);
            }}
          />
        </Suspense>
      </ToolboxErrorBoundary>
    );
  }

  const shell = !setupCompleted ? (
    <FirstTimeSetup kernel={kernel} runtime={runtime} />
  ) : isMobileViewport ? (
    <MobileShell kernel={kernel} runtime={runtime} />
  ) : environmentMode === 'standard' ? (
    <StandardShell kernel={kernel} runtime={runtime} />
  ) : (
    <DesktopShell kernel={kernel} runtime={runtime} />
  );

  return (
    <ToolboxErrorBoundary>
      <Suspense fallback={SHELL_FALLBACK}>{shell}</Suspense>
    </ToolboxErrorBoundary>
  );
}
