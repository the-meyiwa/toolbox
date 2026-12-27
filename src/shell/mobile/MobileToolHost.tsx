import { useState } from 'react';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppPermission } from '@runtime/manifest';
import { useStore } from '../useStore';

export interface MobileToolHostProps {
  runtime: AppRuntime;
  instanceId: string;
  title: string;
  appId: string;
  onBack: () => void;
}

export function MobileToolHost({
  runtime,
  instanceId,
  title,
  appId,
  onBack,
}: MobileToolHostProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const permsMap = useStore(runtime.permissions.store);
  const appRecord = runtime.registry.get(appId);
  const declaredPerms = appRecord?.manifest.permissions ?? [];
  const appGrants = permsMap[appId] ?? {};

  return (
    <div className="tb-mob-tool-host" data-testid="mobile-tool-host">
      <header className="tb-mob-tool-header">
        <button type="button" className="tb-mob-back-btn" onClick={onBack} aria-label="Back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span>Back</span>
        </button>

        <span className="tb-mob-tool-title">{title}</span>

        <button
          type="button"
          className="tb-mob-icon-btn"
          aria-label="Tool options"
          onClick={() => setMenuOpen(true)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="5" r="1.4" fill="currentColor" />
            <circle cx="12" cy="12" r="1.4" fill="currentColor" />
            <circle cx="12" cy="19" r="1.4" fill="currentColor" />
          </svg>
        </button>
      </header>

      <div className="tb-mob-tool-body">
        <AppWindowHost runtime={runtime} instanceId={instanceId} />
      </div>

      {menuOpen ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label={`${title} options`}
          onClick={() => setMenuOpen(false)}
        >
          <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tb-mob-sheet-handle" />
            <div>
              <h3 className="tb-mob-sheet-title">{title}</h3>
              {appRecord ? (
                <p className="tb-mob-sheet-copy" style={{ marginTop: 4 }}>
                  {appRecord.manifest.description}
                </p>
              ) : null}
            </div>

            {declaredPerms.length > 0 ? (
              <div className="tb-mob-card-list">
                {declaredPerms.map((perm: AppPermission) => {
                  const granted = appGrants[perm] === 'granted';
                  return (
                    <div key={perm} className="tb-mob-switch-row">
                      <span style={{ fontSize: 14 }}>{perm}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={granted}
                        aria-label={`Toggle ${perm}`}
                        className="tb-mob-switch"
                        onClick={() =>
                          runtime.permissions.setGrant(appId, perm, granted ? 'denied' : 'granted')
                        }
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="tb-mob-sheet-actions">
              <button
                type="button"
                className="tb-mob-btn"
                onClick={() => {
                  setMenuOpen(false);
                  onBack();
                }}
              >
                Close Tool
              </button>
              <button
                type="button"
                className="tb-mob-btn"
                onClick={() => setMenuOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
