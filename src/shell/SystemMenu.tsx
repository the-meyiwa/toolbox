import { useEffect, useRef } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { DockPosition, ThemePreference, TypographyPreset } from '@kernel/settings/settings-service';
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
  const notifState = useStore(kernel.notifications.store);
  const auth = useStore(kernel.auth.store);
  const ent = useStore(kernel.entitlements.store);
  const usage = useStore(kernel.vfs.usageStore);
  const procs = useStore(kernel.processes.store);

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

  const pct = usage.quotaBytes
    ? Math.min(100, Math.round((usage.totalBytes / usage.quotaBytes) * 100))
    : 0;
  const activeProcCount = Object.keys(procs).length;
  const activeWs = kernel.workspaces.getActiveWorkspace();

  return (
        <div ref={ref} className={`tb-popover tb-popover--left tb-quick-settings ${closing ? 'is-closing' : ''}`} role="menu" aria-label="Quick Settings">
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
            void ent;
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

      <div className="tb-popover-section">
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

      <div className="tb-popover-section">
        <div className="tb-popover-label">Typography</div>
        <div className="tb-theme-seg">
          {(
            [
              { id: 'geist', label: 'Geist' },
              { id: 'manrope', label: 'Manrope' },
              { id: 'system', label: 'System' },
            ] as Array<{ id: TypographyPreset; label: string }>
          ).map((preset) => (
            <Button
              key={preset.id}
              size="sm"
              variant={settings.typography === preset.id ? 'primary' : 'default'}
              onClick={() => kernel.settings.setTypography(preset.id)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="tb-popover-section">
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

      <div className="tb-popover-section">
        <div className="tb-popover-label">Quick Controls</div>
        <div className="tb-quick-grid">
          <button
            type="button"
            className={`tb-quick-toggle ${settings.dockAutoHide ? 'is-active' : ''}`.trim()}
            aria-pressed={settings.dockAutoHide}
            onClick={() => kernel.settings.setDockAutoHide(!settings.dockAutoHide)}
          >
            <Icon name="layers" size={13} />
            <span>Auto-Hide Dock</span>
          </button>

          <button
            type="button"
            className={`tb-quick-toggle ${notifState.doNotDisturb ? 'is-active' : ''}`.trim()}
            aria-pressed={notifState.doNotDisturb}
            onClick={() => kernel.notifications.setDoNotDisturb(!notifState.doNotDisturb)}
          >
            <Icon name="bell" size={13} />
            <span>Do Not Disturb</span>
          </button>

          <button
            type="button"
            className={`tb-quick-toggle ${settings.showDesktopIcons ? 'is-active' : ''}`.trim()}
            aria-pressed={settings.showDesktopIcons}
            onClick={() => kernel.settings.setShowDesktopIcons(!settings.showDesktopIcons)}
          >
            <Icon name="folder" size={13} />
            <span>Desktop Icons</span>
          </button>

          <button
            type="button"
            className={`tb-quick-toggle ${settings.reduceMotion ? 'is-active' : ''}`.trim()}
            aria-pressed={settings.reduceMotion}
            onClick={() => kernel.settings.setReduceMotion(!settings.reduceMotion)}
          >
            <Icon name="restore" size={13} />
            <span>Reduce Motion</span>
          </button>
        </div>
      </div>

      <div className="tb-popover-section">
        <div className="tb-popover-label">Virtual Filesystem</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
          <span className="tb-num">
            {formatMb(usage.totalBytes)} / {Math.round(usage.quotaBytes / (1024 * 1024))} MB
          </span>
          <span className="tb-num" style={{ color: 'var(--tb-text-secondary)' }}>
            {usage.fileCount} files
          </span>
        </div>
        <div className="tb-meter-track" aria-hidden="true">
          <div className="tb-meter-fill" style={{ width: `${Math.max(pct, 2)}%` }} />
        </div>
      </div>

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
          <Icon name="chevronRight" size={13} />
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
          <Icon name="chevronRight" size={13} />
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
          <Icon name="chevronRight" size={13} />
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
          <Icon name="chevronRight" size={13} />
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

      <div className="tb-popover-section" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>Toolbox Environment v2.0</span>
        {auth.user ? (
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
        ) : null}
      </div>
    </div>
  );
}
