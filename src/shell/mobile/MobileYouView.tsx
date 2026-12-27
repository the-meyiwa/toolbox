import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import { formatFileSize } from '@runtime/task-router';
import { AppIconView } from '../AppIconView';
import { useStore } from '../useStore';

export interface MobileYouViewProps {
  kernel: ToolboxKernel;
  onOpenTool: (appId: string) => void;
  onOpenAbout: () => void;
  onReopenSetup: () => void;
}

export function MobileYouView({
  kernel,
  onOpenTool,
  onOpenAbout,
  onReopenSetup,
}: MobileYouViewProps) {
  const auth = useStore(kernel.auth.store);
  const settings = useStore(kernel.settings.store);
  const notifState = useStore(kernel.notifications.store);
  const [vfsBytes, setVfsBytes] = useState<number>(0);

  useEffect(() => {
    let active = true;
    void kernel.storageHealth
      .getStatus()
      .then((st) => {
        if (active) setVfsBytes(st.vfsBytes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [kernel.storageHealth]);

  const [signInOpen, setSignInOpen] = useState(false);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const unreadCount = notifState.history.filter((n) => !n.read).length;

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      await kernel.auth.signInWithPassword(email.trim(), password);
      setSignInOpen(false);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <section aria-label="You">
      <header className="tb-mob-page-head">
        <h1 className="tb-mob-page-title">You</h1>
      </header>

      <div className="tb-mob-section">
        {/* Account Card */}
        <div className="tb-mob-card-list">
          {auth.status === 'authenticated' && auth.user ? (
            <div className="tb-mob-row" style={{ cursor: 'default' }}>
              <div className="tb-mob-row-left">
                <span className="tb-mob-tool-icon" aria-hidden="true" style={{ fontWeight: 600, fontSize: 13 }}>
                  {(auth.user.displayName || auth.user.email || 'U').slice(0, 2).toUpperCase()}
                </span>
                <div className="tb-mob-row-text">
                  <span className="tb-mob-row-title">{auth.user.displayName}</span>
                  <span className="tb-mob-row-sub">{auth.user.email}</span>
                </div>
              </div>
              <button
                type="button"
                className="tb-mob-action-pill"
                onClick={() => kernel.auth.signOut()}
              >
                Sign out
              </button>
            </div>
          ) : (
            <div className="tb-mob-row" style={{ cursor: 'default' }}>
              <div className="tb-mob-row-left">
                <span className="tb-mob-tool-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                  </svg>
                </span>
                <div className="tb-mob-row-text">
                  <span className="tb-mob-row-title">Using locally</span>
                  <span className="tb-mob-row-sub">Sign in to sync settings and files</span>
                </div>
              </div>
              <button
                type="button"
                className="tb-mob-action-pill is-primary"
                onClick={() => setSignInOpen(true)}
              >
                Sign in
              </button>
            </div>
          )}
        </div>

        {/* Workspace Destinations */}
        <div>
          <div className="tb-mob-section-lbl" style={{ paddingInline: 0 }}>
            Workspace
          </div>
          <div className="tb-mob-card-list">
            <button
              type="button"
              className="tb-mob-row"
              onClick={() => onOpenTool('com.toolbox.files')}
            >
              <span className="tb-mob-row-left">
                <span className="tb-mob-tool-icon">
                  <AppIconView appId="com.toolbox.files" icon={{ kind: 'builtin', name: 'folder' }} size={20} />
                </span>
                <span className="tb-mob-row-text">
                  <span className="tb-mob-row-title">Files</span>
                  <span className="tb-mob-row-sub">
                    {formatFileSize(vfsBytes)} used locally
                  </span>
                </span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>

            <button
              type="button"
              className="tb-mob-row"
              onClick={() => setNotifsOpen(true)}
            >
              <span className="tb-mob-row-left">
                <span className="tb-mob-tool-icon">
                  <AppIconView customId="notifications" size={20} />
                </span>
                <span className="tb-mob-row-text">
                  <span className="tb-mob-row-title">Notifications</span>
                  <span className="tb-mob-row-sub">
                    {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                  </span>
                </span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>

            <button
              type="button"
              className="tb-mob-row"
              onClick={() => onOpenTool('com.toolbox.settings')}
            >
              <span className="tb-mob-row-left">
                <span className="tb-mob-tool-icon">
                  <AppIconView appId="com.toolbox.settings" icon={{ kind: 'builtin', name: 'settings' }} size={20} />
                </span>
                <span className="tb-mob-row-text">
                  <span className="tb-mob-row-title">Settings</span>
                  <span className="tb-mob-row-sub">Theme, privacy, storage and backups</span>
                </span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>

        {/* Performance & Personalisation */}
        <div>
          <div className="tb-mob-section-lbl" style={{ paddingInline: 0 }}>
            Preferences
          </div>
          <div className="tb-mob-card-list">
            <div className="tb-mob-switch-row">
              <div className="tb-mob-row-text">
                <span className="tb-mob-row-title">Predictive preloading</span>
                <span className="tb-mob-row-sub">
                  Warm up frequently used tools when idle on fast connections
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.predictivePreloading}
                aria-label="Predictive preloading"
                className="tb-mob-switch"
                onClick={() =>
                  kernel.settings.setPredictivePreloading(!settings.predictivePreloading)
                }
              />
            </div>

            <button type="button" className="tb-mob-row" onClick={onReopenSetup}>
              <span className="tb-mob-row-left">
                <span className="tb-mob-tool-icon">
                  <AppIconView appId="com.toolbox.apps" icon={{ kind: 'builtin', name: 'apps' }} size={20} />
                </span>
                <span className="tb-mob-row-text">
                  <span className="tb-mob-row-title">Personalise tools</span>
                  <span className="tb-mob-row-sub">Pick focus areas and recommended tools</span>
                </span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>

            <button type="button" className="tb-mob-row" onClick={onOpenAbout}>
              <span className="tb-mob-row-left">
                <span className="tb-mob-tool-icon">
                  <Icon name="info" size={18} />
                </span>
                <span className="tb-mob-row-text">
                  <span className="tb-mob-row-title">About Toolbox</span>
                  <span className="tb-mob-row-sub">Version info and install as app</span>
                </span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Sign-in Sheet */}
      {signInOpen ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in"
          onClick={() => setSignInOpen(false)}
        >
          <form
            className="tb-mob-sheet"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSignIn}
          >
            <div className="tb-mob-sheet-handle" />
            <h3 className="tb-mob-sheet-title">Sign in to Toolbox</h3>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  height: 44,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: '1px solid var(--tb-border-strong)',
                  background: 'var(--tb-surface-alt)',
                  color: 'var(--tb-text)',
                  fontSize: 16,
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>Password</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{
                  height: 44,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: '1px solid var(--tb-border-strong)',
                  background: 'var(--tb-surface-alt)',
                  color: 'var(--tb-text)',
                  fontSize: 16,
                }}
              />
            </label>
            {authError ? (
              <div className="tb-mob-inline-error" role="alert">
                <span>{authError}</span>
              </div>
            ) : null}
            <div className="tb-mob-sheet-actions">
              <button type="submit" className="tb-mob-btn is-primary" disabled={authBusy}>
                {authBusy ? 'Signing in…' : 'Sign in'}
              </button>
              <button type="button" className="tb-mob-btn" onClick={() => setSignInOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Notifications Sheet */}
      {notifsOpen ? (
        <div
          className="tb-mob-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Notifications"
          onClick={() => setNotifsOpen(false)}
        >
          <div className="tb-mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tb-mob-sheet-handle" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 className="tb-mob-sheet-title">Notifications</h3>
              {notifState.history.length > 0 ? (
                <button
                  type="button"
                  className="tb-mob-action-pill"
                  onClick={() => kernel.notifications.markAllRead()}
                >
                  Mark read
                </button>
              ) : null}
            </div>
            {notifState.history.length === 0 ? (
              <p className="tb-mob-sheet-copy">No notifications yet.</p>
            ) : (
              <div className="tb-mob-card-list">
                {notifState.history.slice(0, 15).map((n) => (
                  <div key={n.id} className="tb-mob-row" style={{ cursor: 'default' }}>
                    <div className="tb-mob-row-text">
                      <span className="tb-mob-row-title">{n.title}</span>
                      {n.body ? <span className="tb-mob-row-sub">{n.body}</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="tb-mob-btn" onClick={() => setNotifsOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
