import { useEffect, useRef } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { ThemePreference } from '@kernel/settings/settings-service';
import { useStore } from './useStore';

export interface SystemMenuProps {
  open: boolean;
  kernel: ToolboxKernel;
  onClose: () => void;
  onLaunchApp: (appId: string) => void;
  onOpenStore?: () => void;
  onCloseAllWindows?: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemMenu({
  open,
  kernel,
  onClose,
  onLaunchApp,
  onOpenStore,
  onCloseAllWindows,
}: SystemMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const settings = useStore(kernel.settings.store);
  const auth = useStore(kernel.auth.store);
  const ent = useStore(kernel.entitlements.store);
  const usage = useStore(kernel.vfs.usageStore);
  const procs = useStore(kernel.processes.store);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(target) && !target.closest('.tb-topbar-brand')) {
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

  if (!open) return null;

  const pct = usage.quotaBytes
    ? Math.min(100, Math.round((usage.totalBytes / usage.quotaBytes) * 100))
    : 0;
  const activeProcCount = Object.keys(procs).length;

  return (
    <div ref={ref} className="tb-popover tb-popover--left" role="menu" aria-label="System Menu">
      <div className="tb-popover-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              {auth.user ? auth.user.displayName : 'Local Session'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
              {auth.user ? auth.user.email : 'Offline local-first workspace'}
            </div>
          </div>
          <Badge tone={ent.developer.subscriptionStatus === 'active' ? 'ok' : 'neutral'}>
            {ent.developer.subscriptionStatus === 'active' ? 'Developer' : 'Standard'}
          </Badge>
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
        <div className="tb-popover-label">Virtual Filesystem</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
          <span>
            {formatMb(usage.totalBytes)} / {Math.round(usage.quotaBytes / (1024 * 1024))} MB
          </span>
          <span style={{ color: 'var(--tb-text-secondary)' }}>{usage.fileCount} files</span>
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
            onLaunchApp('com.toolbox.settings');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="settings" size={14} />
            <span>Environment Settings</span>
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

        <button
          type="button"
          className="tb-sys-row"
          onClick={() => {
            onLaunchApp('com.toolbox.studio');
            onClose();
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Icon name="studio" size={14} />
            <span>Developer Studio</span>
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
            <span>Toolbox Store</span>
          </span>
          <Icon name="chevronRight" size={13} />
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
