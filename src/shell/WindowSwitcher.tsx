import type { WindowRecord } from '@kernel/window-manager/window-manager';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';

export interface WindowSwitcherProps {
  open: boolean;
  closing?: boolean;
  windows: WindowRecord[];
  selectedIndex: number;
  appsById: Map<string, AppManifest>;
  onSelect: (windowId: string) => void;
}

export function WindowSwitcher({
  open,
  closing = false,
  windows,
  selectedIndex,
  appsById,
  onSelect,
}: WindowSwitcherProps) {
  if ((!open && !closing) || windows.length === 0) return null;

  return (
    <div className="tb-switcher-backdrop" role="presentation">
          <div className={`tb-switcher ${closing ? 'is-closing' : ''}`} role="listbox" aria-label="Window Switcher">
        <div className="tb-switcher-head">Switch Window (Alt+Tab)</div>
        <div className="tb-switcher-list">
          {windows.map((win, idx) => {
            const app = appsById.get(win.appId);
            const active = idx === selectedIndex;
            return (
              <button
                key={win.id}
                type="button"
                role="option"
                aria-selected={active}
                className={`tb-switcher-item ${active ? 'is-selected' : ''}`.trim()}
                onClick={() => onSelect(win.id)}
              >
                <span className="tb-switcher-icon">
                  {app ? <AppIconView appId={app.id} icon={app.icon} size={20} /> : null}
                </span>
                <span className="tb-switcher-title">{win.title}</span>
                {win.state === 'minimized' ? (
                  <span className="tb-switcher-meta">Minimized</span>
                ) : win.alwaysOnTop ? (
                  <span className="tb-switcher-meta">Pinned</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
