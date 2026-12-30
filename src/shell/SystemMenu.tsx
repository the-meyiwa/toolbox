import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { DockPosition, ThemePreference } from '@kernel/settings/settings-service';
import { fs as legacyCloudFs } from '../../legacy-toolbox/js/lib/filesystem.js';
import { getStorageMode } from '../../legacy-toolbox/js/lib/supabase.js';
import { useStore } from './useStore';

export interface SystemMenuProps {
  open: boolean;
  closing?: boolean;
  kernel: ToolboxKernel;
  onClose: () => void;
  onLaunchApp: (appId: string, openArgs?: Record<string, unknown>) => void;
  onOpenStore?: () => void;
  onCloseAllWindows?: () => void;
  onRestartDesktop?: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemMenu({
  open,
  closing = false,
  kernel,
  onClose,
  onLaunchApp,
  onOpenStore,
  onCloseAllWindows,
  onRestartDesktop,
}: SystemMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const settings = useStore(kernel.settings.store);
  const auth = useStore(kernel.auth.store);
  const ent = useStore(kernel.entitlements.store);
  const procs = useStore(kernel.processes.store);

  const [storageMode, setStorageModeState] = useState<string>(() => getStorageMode());
  const [onlineUsage, setOnlineUsage] = useState<{ totalBytes: number; fileCount: number } | null>(
    null,
  );

  useEffect(() => {
    const syncMode = () => setStorageModeState(getStorageMode());
    window.addEventListener('toolbox:storagemodechange', syncMode);
    window.addEventListener('storage', syncMode);
    return () => {
      window.removeEventListener('toolbox:storagemodechange', syncMode);
      window.removeEventListener('storage', syncMode);
    };
  }, []);

  const onlineStorageEnabled = Boolean(auth.user) && storageMode === 'supabase';

  useEffect(() => {
    if (!open || !onlineStorageEnabled) {
      if (!onlineStorageEnabled) setOnlineUsage(null);
      return;
    }
    let alive = true;
    void legacyCloudFs
      .init()
      .then(() => legacyCloudFs.refresh({ storage: 'online' }))
      .then((all) => {
        if (!alive) return;
        const list = Array.isArray(all)
          ? (all as Array<{ isDirectory?: boolean; size?: number; bytes?: number }>)
          : [];
        const totalBytes = list.reduce(
          (sum, item) => sum + (item.isDirectory ? 0 : Number(item.size ?? item.bytes ?? 0) || 0),
          0,
        );
        const fileCount = list.filter((i) => !i.isDirectory).length;
        setOnlineUsage({ totalBytes, fileCount });
      })
      .catch(() => {
        if (alive) setOnlineUsage({ totalBytes: 0, fileCount: 0 });
      });
    return () => {
      alive = false;
    };
  }, [open, onlineStorageEnabled]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (
        ref.current &&
        !ref.current.contains(target) &&
        !target.closest('.tb-topbar-brand') &&
        !target.closest('[data-system-menu-trigger]')
      ) {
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
  }, [open, onClose]);

  if (!open && !closing) return null;

  const onlineQuotaBytes = ent.user.cloudQuotaBytes || 128 * 1024 * 1024;
  const onlineBytes = onlineUsage?.totalBytes ?? 0;
  const onlineFileCount = onlineUsage?.fileCount ?? 0;
  const pct = onlineQuotaBytes
    ? Math.min(100, Math.round((onlineBytes / onlineQuotaBytes) * 100))
    : 0;
  const activeProcCount = Object.keys(procs).length;
  const activeWs = kernel.workspaces.getActiveWorkspace();

  return (
    <div
      ref={ref}
      className={`tb-popover tb-popover--left tb-quick-settings ${closing ? 'is-closing' : ''}`}
      role="menu"
      aria-label="Quick Settings"
    >
      <div className="tb-popover-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              {auth.user ? auth.user.displayName : 'Local Session'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
              {auth.user ? auth.user.email : `Workspace: ${activeWs.name}`}
            </div>
          </div>
          {(() => {
            const role = kernel.entitlements.getAccountRole();
            const label =
              role === 'admin'
                ? 'Admin'
                : role === 'developer'
                  ? 'Developer'
                  : role === 'standard'
                    ? 'Standard'
                    : 'Guest';
            return (
              <Badge tone={role === 'admin' || role === 'developer' ? 'ok' : 'neutral'}>
                {label}
              </Badge>
            );
          })()}
        </div>
      </div>

      <div className="tb-popover-section tb-popover-section--compact">
        <div className="tb-popover-label">Appearance</div>
        <div className="tb-theme-seg">
          {(['light', 'dark', 'system'] as ThemePreference[]).map((pref) => (
            <Button
              key={pref}
              size="sm"
              variant={settings.theme === pref ? 'primary' : 'default'}
              onClick={() => kernel.settings.setTheme(pref)}
            >
              {pref.charAt(0).toUpperCase() + pref.slice(1)}
            </Button>
          ))}
        </div>
      </div>

      <div className="tb-popover-section tb-popover-section--compact">
        <div className="tb-popover-label">Dock Position</div>
        <div className="tb-theme-seg">
          {(
            [
              { id: 'bottom' as DockPosition, label: 'Bottom' },
              { id: 'left' as DockPosition, label: 'Left' },
              { id: 'right' as DockPosition, label: 'Right' },
            ] as const
          ).map((pos) => (
            <Button
              key={pos.id}
              size="sm"
              variant={settings.dockPosition === pos.id ? 'primary' : 'default'}
              onClick={() => kernel.settings.setDockPosition(pos.id)}
            >
              {pos.label}
            </Button>
          ))}
        </div>
      </div>

      {onlineStorageEnabled ? (
        <div className="tb-popover-section">
          <div className="tb-popover-label">Online Storage</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="tb-num">
              {formatMb(onlineBytes)} / {Math.round(onlineQuotaBytes / (1024 * 1024))} MB
            </span>
            <span className="tb-num" style={{ color: 'var(--tb-text-secondary)' }}>
              {onlineFileCount} {onlineFileCount === 1 ? 'file' : 'files'}
            </span>
          </div>
          <div className="tb-meter-track" aria-hidden="true">
            <div className="tb-meter-fill" style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
        </div>
      ) : null}

      <div className="tb-popover-section" style={{ padding: '6px' }}>
        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            onLaunchApp('com.toolbox.about');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="info" size={14} />
            <span>About Toolbox</span>
          </span>
        </button>

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            onLaunchApp('com.toolbox.settings');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="settings" size={14} />
            <span>Desktop Settings</span>
          </span>
        </button>

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            if (onOpenStore) onOpenStore();
            else onLaunchApp('com.toolbox.apps');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="apps" size={14} />
            <span>Application Manager</span>
          </span>
        </button>

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            onLaunchApp('com.toolbox.settings', { section: 'keyboard' });
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="terminal" size={14} />
            <span>Keyboard Shortcuts</span>
          </span>
        </button>

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            onLaunchApp('com.toolbox.monitor');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="monitor" size={14} />
            <span>System Monitor</span>
          </span>
          <Badge>{activeProcCount} open</Badge>
        </button>

        {onRestartDesktop ? (
          <button
            type="button"
            className="tb-sys-row"
            onClick={() => {
              onRestartDesktop();
              onClose();
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Icon name="refresh" size={14} />
              <span>Restart Desktop Environment</span>
            </span>
          </button>
        ) : null}

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            kernel.settings.setEnvironmentMode('standard');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="arrowLeft" size={14} />
            <span>Exit Desktop Mode</span>
          </span>
        </button>

        {onCloseAllWindows ? (
          <button
            type="button"
            className="tb-sys-row"
            onClick={() => {
              onCloseAllWindows();
              onClose();
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Icon name="close" size={14} />
              <span>Close All Windows</span>
            </span>
          </button>
        ) : null}
      </div>

      {auth.user ? (
        <div
          className="tb-popover-section"
          style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}
        >
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              kernel.auth.signOut();
              kernel.entitlements.setAuthenticatedUser(null);
              onClose();
            }}
          >
            <Icon name="power" size={12} />
            <span>Sign out</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
