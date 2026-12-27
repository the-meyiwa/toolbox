import { useEffect, useRef } from 'react';
import { Button, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { NotificationAction } from '@kernel/notifications/notification-service';
import { createStore } from '@kernel/store';
import type { AppRuntime } from '@runtime/lifecycle';
import type { InstalledAppRecord } from '@runtime/manifest';
import { AppIconView } from './AppIconView';
import { useStore } from './useStore';

const EMPTY_REGISTRY_STORE = createStore<Record<string, InstalledAppRecord>>({});

export interface NotificationCenterProps {
  open: boolean;
  closing?: boolean;
  kernel: ToolboxKernel;
  runtime?: AppRuntime;
  onClose: () => void;
}

export function NotificationCenter({
  open,
  closing = false,
  kernel,
  runtime,
  onClose,
}: NotificationCenterProps) {
  const ref = useRef<HTMLDivElement>(null);
  const state = useStore(kernel.notifications.store);
  const registryState = useStore(runtime ? runtime.registry.store : EMPTY_REGISTRY_STORE);
  void registryState;

  const canRunAction = (action?: NotificationAction): boolean => {
    if (!action || !runtime) return false;
    const appState = runtime.getAppState(action.appId);
    return appState === 'installed' || appState === 'running' || appState === 'suspended';
  };

  const handleAction = (action: NotificationAction) => {
    if (!runtime || !canRunAction(action)) return;
    void runtime.launchApp(action.appId, action.launchArgs).catch(() => {});
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    kernel.notifications.markAllRead();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(target) && !target.closest('[data-notif-trigger]')) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, kernel, onClose]);

  useEffect(() => {
    if (state.toasts.length === 0) return;
    const timers = state.toasts.map((toast) =>
      window.setTimeout(() => {
        kernel.notifications.dismissToast(toast.id);
      }, 5000),
    );
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [state.toasts, kernel]);

  return (
    <>
      {state.toasts.length > 0 ? (
        <div className="tb-toast-stack" aria-live="polite">
          {state.toasts.map((toast) => (
            <div key={toast.id} className="tb-toast" role="status">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginBottom: 2 }}>
                  {toast.appName}
                </div>
                <div className="tb-toast-title">{toast.title}</div>
                {toast.body ? <div className="tb-toast-body">{toast.body}</div> : null}
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Dismiss notification"
                onClick={() => kernel.notifications.dismissToast(toast.id)}
              >
                <Icon name="close" size={12} />
              </Button>
            </div>
          ))}
        </div>
      ) : null}

          {open || closing ? (
            <div
              ref={ref}
              className={`tb-popover tb-popover--right ${closing ? 'is-closing' : ''}`}
              role="dialog"
              aria-label="Notification Center"
        >
          <div
            className="tb-popover-section"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 12.5 }}>
              <AppIconView customId="notifications" size={20} />
              <span>Notifications</span>
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button
                size="sm"
                variant={state.doNotDisturb ? 'primary' : 'default'}
                onClick={() => kernel.notifications.setDoNotDisturb(!state.doNotDisturb)}
              >
                {state.doNotDisturb ? 'DND On' : 'DND Off'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={state.history.length === 0}
                onClick={() => kernel.notifications.clearHistory()}
              >
                Clear
              </Button>
            </div>
          </div>

          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {state.history.length === 0 ? (
              <div
                style={{
                  padding: '24px 14px',
                  textAlign: 'center',
                  color: 'var(--tb-text-muted)',
                  fontSize: 12,
                }}
              >
                No notifications
              </div>
            ) : (
              state.history.map((item) => (
                <div key={item.id} className="tb-popover-section">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: 'var(--tb-text-muted)',
                      marginBottom: 2,
                    }}
                  >
                    <span>{item.appName}</span>
                    <span>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{item.title}</div>
                  {item.body ? (
                    <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                      {item.body}
                    </div>
                  ) : null}
                  {item.action && canRunAction(item.action) ? (
                    <div style={{ marginTop: 6 }}>
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => handleAction(item.action!)}
                      >
                        {item.action.label || 'Open'}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
