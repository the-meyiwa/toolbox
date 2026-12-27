import { useMemo, useState } from 'react';
import { Icon } from '@design/index';
import type { AppRuntime } from '@runtime/lifecycle';
import type { InstalledAppRecord } from '@runtime/manifest';
import { isLegacyToolListedInDirectory } from '@apps/store-tools/legacy-tool-catalog';
import { AppIconView } from '../AppIconView';

export interface MobileMyToolsViewProps {
  runtime: AppRuntime;
  installedApps: Record<string, InstalledAppRecord>;
  recentAppIds: string[];
  signedIn: boolean;
  onOpenTool: (appId: string) => void;
  onGoExplore: () => void;
  onPreloadTool?: (appId: string) => void;
}

const NON_LAUNCHER_SYSTEM_IDS = new Set([
  'com.toolbox.settings',
  'com.toolbox.monitor',
  'com.toolbox.apps',
  'com.toolbox.studio',
  'com.toolbox.environments',
  'com.toolbox.files',
  'com.toolbox.terminal',
  'com.toolbox.about',
]);

export function MobileMyToolsView({
  runtime,
  installedApps,
  recentAppIds,
  signedIn,
  onOpenTool,
  onGoExplore,
  onPreloadTool,
}: MobileMyToolsViewProps) {
  const [filterOpen, setFilterOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [manageApp, setManageApp] = useState<InstalledAppRecord | null>(null);
  const [uninstallError, setUninstallError] = useState<string | null>(null);

  const visibleInstalled = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return Object.values(installedApps)
      .filter((rec) => rec.enabled && !NON_LAUNCHER_SYSTEM_IDS.has(rec.manifest.id))
      .filter((rec) =>
        isLegacyToolListedInDirectory(rec.manifest.id, { mobile: true, signedIn }),
      )
      .filter((rec) => {
        if (!q) return true;
        return `${rec.manifest.name} ${rec.manifest.description}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }, [installedApps, filter, signedIn]);

  const recentRecords = useMemo(
    () =>
      recentAppIds
        .map((id) => installedApps[id])
        .filter(
          (r): r is InstalledAppRecord =>
            Boolean(r && r.enabled && !NON_LAUNCHER_SYSTEM_IDS.has(r.manifest.id)),
        )
        .slice(0, 4),
    [recentAppIds, installedApps],
  );

  const handleUninstall = async (rec: InstalledAppRecord) => {
    setUninstallError(null);
    try {
      await runtime.uninstallApp(rec.manifest.id);
      setManageApp(null);
    } catch (err) {
      setUninstallError(
        err instanceof Error ? err.message : 'Unable to uninstall this tool.',
      );
    }
  };

  return (
    <section aria-label="My Tools">
      <header className="tb-mob-page-head">
        <h1 className="tb-mob-page-title">My Tools</h1>
        <button
          type="button"
          className="tb-mob-icon-btn"
          aria-label={filterOpen ? 'Close filter' : 'Filter installed tools'}
          onClick={() => {
            setFilterOpen((v) => !v);
            if (filterOpen) setFilter('');
          }}
        >
          {filterOpen ? (
            <Icon name="close" size={18} />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          )}
        </button>
      </header>

      <div className="tb-mob-section">
        {filterOpen ? (
          <label className="tb-mob-filter-bar">
            <input
              type="search"
              placeholder="Filter your tools…"
              aria-label="Filter installed tools"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        ) : null}

        {recentRecords.length > 0 && !filter.trim() ? (
          <div>
            <div className="tb-mob-section-lbl" style={{ paddingInline: 0 }}>
              Recent
            </div>
            <div className="tb-mob-recent-strip">
              {recentRecords.map((rec) => (
                <button
                  key={rec.manifest.id}
                  type="button"
                  className="tb-mob-recent-tile"
                  onPointerDown={() => onPreloadTool?.(rec.manifest.id)}
                  onClick={() => onOpenTool(rec.manifest.id)}
                >
                  <span className="tb-mob-tool-icon">
                    <AppIconView appId={rec.manifest.id} icon={rec.manifest.icon} size={20} />
                  </span>
                  <span>{rec.manifest.shortName || rec.manifest.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div>
          <div className="tb-mob-section-lbl" style={{ paddingInline: 0 }}>
            Installed ({visibleInstalled.length})
          </div>

          {visibleInstalled.length === 0 ? (
            <div style={{ padding: '20px 8px', textAlign: 'center', color: 'var(--tb-text-secondary)', fontSize: 14 }}>
              No installed tools matched your filter.
            </div>
          ) : (
            <div className="tb-mob-card-list">
              {visibleInstalled.map((rec) => (
                <div key={rec.manifest.id} className="tb-mob-row">
                  <button
                    type="button"
                    className="tb-mob-row-left"
                    style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                    onPointerDown={() => onPreloadTool?.(rec.manifest.id)}
                    onClick={() => onOpenTool(rec.manifest.id)}
                  >
                    <span className="tb-mob-tool-icon">
                      <AppIconView appId={rec.manifest.id} icon={rec.manifest.icon} size={20} />
                    </span>
                    <span className="tb-mob-row-text">
                      <span className="tb-mob-row-title">{rec.manifest.name}</span>
                      <span className="tb-mob-row-sub">{rec.manifest.description}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="tb-mob-icon-btn"
                    aria-label={`Manage ${rec.manifest.name}`}
                    onClick={() => {
                      setUninstallError(null);
                      setManageApp(rec);
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <circle cx="12" cy="5" r="1.4" fill="currentColor" />
                      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
                      <circle cx="12" cy="19" r="1.4" fill="currentColor" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button type="button" className="tb-mob-quiet-link" onClick={onGoExplore}>
          <span>Browse more tools in Explore</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>

      {manageApp ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage ${manageApp.manifest.name}`}
          onClick={() => setManageApp(null)}
        >
          <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tb-mob-sheet-handle" />
            <div>
              <h3 className="tb-mob-sheet-title">{manageApp.manifest.name}</h3>
              <p className="tb-mob-sheet-copy" style={{ marginTop: 4 }}>
                {manageApp.manifest.description}
              </p>
            </div>
            {uninstallError ? (
              <div className="tb-mob-inline-error" role="alert">
                <span>{uninstallError}</span>
              </div>
            ) : null}
            <div className="tb-mob-sheet-actions">
              <button
                type="button"
                className="tb-mob-btn is-primary"
                onClick={() => {
                  const id = manageApp.manifest.id;
                  setManageApp(null);
                  onOpenTool(id);
                }}
              >
                Open
              </button>
              {manageApp.manifest.class !== 'system' ? (
                <button
                  type="button"
                  className="tb-mob-btn is-danger"
                  onClick={() => void handleUninstall(manageApp)}
                >
                  Uninstall
                </button>
              ) : null}
              <button
                type="button"
                className="tb-mob-btn"
                onClick={() => setManageApp(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
