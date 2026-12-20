import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { AuthState } from '@kernel/auth/auth-service';
import type { Capability, EntitlementSnapshot } from '@kernel/entitlements/entitlement-service';
import type { LinuxCapabilities } from '@kernel/execution/execution-service';
import {
  DEFAULT_SETTINGS,
  type DockPosition,
  type DockSize,
  type ThemePreference,
  type TypographyPreset,
} from '@kernel/settings/settings-service';
import { WALLPAPER_PRESETS } from '@kernel/settings/wallpapers';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { StorageHealthStatus } from '@kernel/storage/storage-manager';
import type { VfsUsage } from '@kernel/vfs/types';
import type { WorkspaceState } from '@kernel/workspace-manager/workspace-manager';
import type { AppPermission, InstalledAppRecord } from '@runtime/manifest';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';
import type { ToolboxSDK } from '@sdk/types';
import { downloadTextFile, formatBytes } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';

type SectionId =
  | 'appearance'
  | 'typography'
  | 'windows'
  | 'workspaces'
  | 'linux'
  | 'permissions'
  | 'storage'
  | 'account';

const DEFAULT_WS: WorkspaceState = {
  workspaces: [],
  activeWorkspaceId: '',
};

const DEFAULT_AUTH: AuthState = {
  status: 'guest',
  configured: false,
  user: null,
  error: null,
};

const DEFAULT_ENTITLEMENTS: EntitlementSnapshot = {
  user: { accountId: null, authenticated: false, cloudSyncEnabled: false, cloudQuotaBytes: 0 },
  developer: {
    registered: false,
    developerId: null,
    publisherName: null,
    verified: false,
    subscriptionStatus: 'none',
    currentPeriodEnd: null,
  },
  syncedAt: null,
  source: 'local-default',
};

export default function SettingsApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialSection =
    typeof sdk.app.launchArgs?.section === 'string' &&
    ['appearance', 'typography', 'windows', 'workspaces', 'linux', 'permissions', 'storage', 'account'].includes(
      sdk.app.launchArgs.section,
    )
      ? (sdk.app.launchArgs.section as SectionId)
      : 'appearance';

  const [section, setSection] = useState<SectionId>(initialSection);

  const settings = useOptionalStore(sdk.system?.settings?.store, DEFAULT_SETTINGS);
  const resolvedTheme = useOptionalStore(sdk.system?.settings?.resolvedThemeStore, 'light' as 'light' | 'dark');
  const customWallpaperUrl = useOptionalStore(sdk.system?.settings?.customWallpaperStore, null as string | null);
  const workspaces = useOptionalStore(sdk.system?.workspaces?.store, DEFAULT_WS);
  const registry = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );
  const _permStore = useOptionalStore(sdk.system?.permissions?.store, {});
  void _permStore;
  const auth = useOptionalStore(sdk.system?.auth?.store, DEFAULT_AUTH);
  const entitlements = useOptionalStore(sdk.system?.entitlements?.store, DEFAULT_ENTITLEMENTS);

  const [newWsName, setNewWsName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [vfsUsage, setVfsUsage] = useState<VfsUsage | null>(null);
  const [appUsages, setAppUsages] = useState<AppStorageUsage[]>([]);
  const [storageHealth, setStorageHealth] = useState<StorageHealthStatus | null>(null);
  const [snapshotMsg, setSnapshotMsg] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [linuxStatusError, setLinuxStatusError] = useState<string | null>(null);
  const [wallpaperMsg, setWallpaperMsg] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  const refreshLinuxCaps = useCallback(async () => {
    const linux = sdk.system?.execution?.linux;
    if (!linux) return;
    try {
      setLinuxCaps(await linux.getCapabilities());
      setLinuxStatusError(null);
    } catch (err) {
      setLinuxStatusError(err instanceof Error ? err.message : 'Linux backend unreachable.');
    }
  }, [sdk.system]);

  const refreshStorage = useCallback(async () => {
    if (sdk.system?.vfsRoot) {
      try {
        setVfsUsage(await sdk.system.vfsRoot.getUsage());
      } catch {
        /* ignore */
      }
    }
    if (sdk.system?.isolatedStorage) {
      try {
        setAppUsages(await sdk.system.isolatedStorage.listAllUsage());
      } catch {
        /* ignore */
      }
    }
    if (sdk.system?.storageHealth) {
      try {
        setStorageHealth(await sdk.system.storageHealth.getStatus());
      } catch {
        /* ignore */
      }
    }
  }, [sdk.system]);

  useEffect(() => {
    void refreshStorage();
    const unsub = sdk.system?.onVfsChange?.(() => void refreshStorage());
    sdk.lifecycle.ready();
    return () => unsub?.();
  }, [refreshStorage, sdk]);

  useEffect(() => {
    void refreshLinuxCaps();
  }, [auth.status, auth.user?.accessToken, refreshLinuxCaps]);

  const thirdPartyApps = Object.values(registry).filter((r) => r.manifest.class !== 'system');
  const capabilityMatrix: Array<{ cap: Capability; label: string }> = [
    { cap: 'app.install.community', label: 'Install Store Applications' },
    { cap: 'app.run', label: 'Run Applications' },
    { cap: 'dev.studio.local', label: 'Local Development in Developer Studio' },
    { cap: 'dev.publish', label: 'Upload & Publish to Store' },
    { cap: 'dev.analytics', label: 'Developer Analytics' },
    { cap: 'dev.monetize', label: 'Paid Application Distribution' },
  ];

  return (
    <div className="tb-app">
      <div className="tb-app-split">
        <aside className="tb-app-sidebar" aria-label="Settings categories">
          <div className="tb-app-section-label">Environment</div>
          {(
            [
              { id: 'appearance', label: 'Appearance', icon: 'sun' as const },
              { id: 'typography', label: 'Typography', icon: 'text' as const },
              { id: 'windows', label: 'Windows & Keyboard', icon: 'maximize' as const },
              { id: 'workspaces', label: 'Workspaces', icon: 'layers' as const },
              { id: 'linux', label: 'Linux Environment', icon: 'terminal' as const },
              { id: 'permissions', label: 'Permissions', icon: 'shield' as const },
              { id: 'storage', label: 'Storage', icon: 'hardDrive' as const },
              { id: 'account', label: 'Account & Developer', icon: 'user' as const },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`tb-app-list-item ${section === item.id ? 'is-selected' : ''}`.trim()}
              onClick={() => setSection(item.id)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon name={item.icon} size={14} />
                <span>{item.label}</span>
              </span>
            </button>
          ))}
        </aside>

        <div className="tb-app-main">
          {section === 'appearance' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Theme Appearance</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['light', 'dark', 'system'] as ThemePreference[]).map((pref) => (
                    <Button
                      key={pref}
                      variant={settings.theme === pref ? 'primary' : 'default'}
                      onClick={() => sdk.system?.settings?.setTheme(pref)}
                    >
                      {pref[0]!.toUpperCase() + pref.slice(1)}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>Desktop Background</strong>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      onClick={() => {
                        sdk.system?.settings?.randomizeWallpaper();
                        setWallpaperMsg(null);
                      }}
                    >
                      <Icon name="refresh" size={12} />
                      <span>Randomize</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => wallpaperInputRef.current?.click()}
                    >
                      <Icon name="upload" size={12} />
                      <span>Upload Wallpaper</span>
                    </Button>
                    {customWallpaperUrl ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          void sdk.system?.settings?.clearCustomWallpaper();
                          setWallpaperMsg(null);
                        }}
                      >
                        Remove Custom
                      </Button>
                    ) : null}
                  </div>
                </div>
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-label="Upload custom wallpaper"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void sdk.system?.settings
                      ?.uploadCustomWallpaper(file)
                      .then(() => setWallpaperMsg(`Applied custom wallpaper: ${file.name}`))
                      .catch((err) =>
                        setWallpaperMsg(
                          err instanceof Error ? err.message : 'Unable to upload wallpaper.',
                        ),
                      );
                  }}
                />
                {customWallpaperUrl ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => sdk.system?.settings?.setWallpaper('custom')}
                      style={{
                        width: 72,
                        height: 44,
                        borderRadius: 'var(--tb-radius-sm)',
                        border:
                          settings.wallpaper === 'custom'
                            ? '2px solid var(--tb-accent)'
                            : '1px solid var(--tb-border)',
                        background: `url("${customWallpaperUrl}") center / cover no-repeat`,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                      title="Use uploaded wallpaper"
                      aria-label="Use custom wallpaper"
                    />
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                      {settings.wallpaper === 'custom'
                        ? 'Custom uploaded wallpaper active'
                        : 'Click thumbnail to re-apply uploaded wallpaper'}
                    </span>
                  </div>
                ) : null}
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>Gradients</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {WALLPAPER_PRESETS.filter((p) => p.kind === 'gradient').map((preset) => {
                    const selected = settings.wallpaper === preset.id;
                    const bg = resolvedTheme === 'dark' ? preset.darkCss : preset.lightCss;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => sdk.system?.settings?.setWallpaper(preset.id)}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                          padding: 4,
                          borderRadius: 'var(--tb-radius-sm)',
                          border: selected
                            ? '2px solid var(--tb-accent)'
                            : '1px solid var(--tb-border)',
                          background: 'var(--tb-surface)',
                          cursor: 'pointer',
                          width: 82,
                        }}
                      >
                        <span
                          style={{
                            width: '100%',
                            height: 30,
                            borderRadius: 4,
                            background: bg,
                            border: '1px solid var(--tb-border-subtle)',
                          }}
                        />
                        <span style={{ fontSize: 10.5, color: 'var(--tb-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>Solid Colors</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {WALLPAPER_PRESETS.filter((p) => p.kind === 'solid').map((preset) => {
                    const selected = settings.wallpaper === preset.id;
                    const bg = resolvedTheme === 'dark' ? preset.darkCss : preset.lightCss;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => sdk.system?.settings?.setWallpaper(preset.id)}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                          padding: 4,
                          borderRadius: 'var(--tb-radius-sm)',
                          border: selected
                            ? '2px solid var(--tb-accent)'
                            : '1px solid var(--tb-border)',
                          background: 'var(--tb-surface)',
                          cursor: 'pointer',
                          width: 82,
                        }}
                      >
                        <span
                          style={{
                            width: '100%',
                            height: 30,
                            borderRadius: 4,
                            background: bg,
                            border: '1px solid var(--tb-border-subtle)',
                          }}
                        />
                        <span style={{ fontSize: 10.5, color: 'var(--tb-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {wallpaperMsg ? (
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{wallpaperMsg}</div>
                ) : null}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.showDesktopIcons}
                    onChange={(e) => sdk.system?.settings?.setShowDesktopIcons(e.target.checked)}
                  />
                  <span>Show desktop icons and /home/Desktop items</span>
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Dock Preferences</strong>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Position:</span>
                    {(['bottom', 'left', 'right'] as DockPosition[]).map((pos) => (
                      <Button
                        key={pos}
                        size="sm"
                        variant={settings.dockPosition === pos ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setDockPosition(pos)}
                      >
                        {pos[0]!.toUpperCase() + pos.slice(1)}
                      </Button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>Size:</span>
                    {(
                      [
                        { id: 'sm', label: 'Small' },
                        { id: 'md', label: 'Medium' },
                        { id: 'lg', label: 'Large' },
                      ] as const
                    ).map((sz) => (
                      <Button
                        key={sz.id}
                        size="sm"
                        variant={settings.dockSize === sz.id ? 'primary' : 'default'}
                        onClick={() => sdk.system?.settings?.setDockSize(sz.id)}
                      >
                        {sz.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.dockAutoHide}
                    onChange={(e) => sdk.system?.settings?.setDockAutoHide(e.target.checked)}
                  />
                  <span>Auto-hide Dock</span>
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Shell Preferences</strong>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.clock24h}
                    onChange={(e) => sdk.system?.settings?.setClock24h(e.target.checked)}
                  />
                  <span>Use 24-hour clock in Top Bar</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.reduceMotion}
                    onChange={(e) => sdk.system?.settings?.setReduceMotion(e.target.checked)}
                  />
                  <span>Reduce UI motion and transitions</span>
                </label>
              </div>

              <div className="tb-settings-card">
                <strong>Dock &amp; Desktop Pins</strong>
                {(Object.values(registry).length > 0
                  ? Object.values(registry)
                      .filter((rec) => rec.enabled)
                      .map((rec) => rec.manifest)
                      .sort((a, b) => a.name.localeCompare(b.name))
                  : SYSTEM_APP_MANIFESTS
                ).map((app) => {
                  const inDock = settings.pinnedApps.includes(app.id);
                  const onDesktop = settings.desktopPinnedApps.includes(app.id);
                  return (
                    <div
                      key={app.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingBlock: 3,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      <span>{app.name}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          size="sm"
                          variant={inDock ? 'primary' : 'default'}
                          onClick={() => sdk.system?.settings?.toggleDockPin(app.id)}
                        >
                          {inDock ? 'Pinned in Dock' : 'Pin Dock'}
                        </Button>
                        <Button
                          size="sm"
                          variant={onDesktop ? 'primary' : 'default'}
                          onClick={() =>
                            sdk.system?.settings?.setDesktopShortcut(app.id, !onDesktop)
                          }
                        >
                          {onDesktop ? 'On Desktop' : 'Add Desktop'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {section === 'typography' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Typeface Preset</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Choose the primary sans-serif typeface used across the desktop shell, system
                  menus, and applications. Monospace code interfaces use JetBrains Mono.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'geist', label: 'Geist Sans (Default)' },
                      { id: 'manrope', label: 'Manrope' },
                      { id: 'system', label: 'System UI' },
                    ] as Array<{ id: TypographyPreset; label: string }>
                  ).map((preset) => (
                    <Button
                      key={preset.id}
                      variant={settings.typography === preset.id ? 'primary' : 'default'}
                      onClick={() => sdk.system?.settings?.setTypography(preset.id)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Live Typography Specimen</strong>
                  <Badge>{settings.typography}</Badge>
                </div>

                <div className="tb-specimen-block">
                  <div className="tb-specimen-display">
                    A calm, coherent computing workspace.
                  </div>
                  <p className="tb-specimen-prose">
                    Clean vertical stems, open counters, and balanced tracking keep long-form reading
                    relaxed at 14px while preserving clarity across dense menus, file tables, and
                    inspector panels.
                  </p>
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                    Small UI Caption · “Editorial quotes” ‘single’ — em-dash … / \ {`{ }`} [ ] &amp; @ # %
                  </div>

                  <div className="tb-specimen-meta">
                    <div>
                      <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                        Glyphs &amp; Case
                      </div>
                      <div>ABCDEFGHIJKLMNOPQRSTUVWXYZ</div>
                      <div>abcdefghijklmnopqrstuvwxyz</div>
                    </div>
                    <div>
                      <div className="tb-app-section-label" style={{ paddingLeft: 0 }}>
                        Tabular Numerals
                      </div>
                      <div className="tb-num">0123456789 · 14:32:08</div>
                      <div className="tb-num">$4,290.50 · 98.4% · 128 MB</div>
                    </div>
                  </div>

                  <pre className="tb-specimen-code">
                    <code>{`const session = await env.exec("python3 --version && uname -a"); // 0O1lI`}</code>
                  </pre>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                  Bundled locally under SIL Open Font License 1.1: Geist Variable, Manrope
                  Variable, and JetBrains Mono Variable (documented in <code>docs/TYPOGRAPHY.md</code>).
                </div>
              </div>
            </div>
          ) : null}

          {section === 'windows' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Window Organization &amp; Optional Tiling</strong>
                  <Badge tone={settings.manualTilingEnabled ? 'ok' : 'neutral'}>
                    {settings.manualTilingEnabled ? 'Manual Tiling On' : 'Overlapping Windows'}
                  </Badge>
                </div>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Toolbox defaults to natural overlapping windows with zero automatic edge or
                  quadrant snapping. You may optionally enable Pop!_OS-inspired manual master/stack
                  tiling via explicit toggle or <kbd>Alt+T</kbd>.
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.manualTilingEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      sdk.system?.settings?.setManualTilingEnabled(next);
                      if (next) {
                        const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                        if (wsId) sdk.system?.windows?.applyManualTiling(wsId);
                      }
                    }}
                  />
                  <span>Enable optional Manual Tiling mode (Alt+T)</span>
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    size="sm"
                    onClick={() => {
                      const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                      if (wsId) sdk.system?.windows?.applyManualTiling(wsId);
                    }}
                  >
                    Tile Active Workspace Now
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const wsId = sdk.system?.workspaces?.getActiveWorkspace().id;
                      if (wsId) sdk.system?.windows?.cascadeWorkspaceWindows(wsId);
                    }}
                  >
                    Cascade Windows
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Cross-Platform Keyboard Shortcuts</strong>
                <table className="tb-app-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Shortcut (Win / Linux / Mac)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Application Launcher', 'Ctrl/Cmd + K or Alt + Space'],
                      ['Mission Control', 'Alt + Up or Ctrl + Up'],
                      ['Application Exposé', 'Alt + Down'],
                      ['Switch Window', 'Alt + Tab'],
                      ['Toggle Manual Tiling', 'Alt + T'],
                      ['Swap Tiled Window', 'Alt + Shift + Left / Right'],
                      ['Maximize / Restore', 'Alt + Enter'],
                      ['Toggle Fullscreen', 'Alt + F'],
                      ['Minimize Window', 'Alt + M'],
                      ['Close Window', 'Alt + W'],
                      ['Switch Workspace', 'Ctrl + Alt + Left / Right'],
                    ].map(([action, shortcut]) => (
                      <tr key={action}>
                        <td>{action}</td>
                        <td>
                          <kbd>{shortcut}</kbd>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {section === 'workspaces' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Create Workspace</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Input
                    placeholder="Workspace name (optional)"
                    aria-label="New workspace name"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <Button
                    variant="primary"
                    onClick={() => {
                      sdk.system?.workspaces?.createWorkspace(newWsName || undefined);
                      setNewWsName('');
                    }}
                  >
                    Create
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <strong>Virtual Workspaces ({workspaces.workspaces.length})</strong>
                {workspaces.workspaces.map((ws) => {
                  const isActive = ws.id === workspaces.activeWorkspaceId;
                  return (
                    <div
                      key={ws.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingBlock: 6,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      {renamingId === ws.id ? (
                        <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                          <Input
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            style={{ flex: 1 }}
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              sdk.system?.workspaces?.renameWorkspace(ws.id, renameText);
                              setRenamingId(null);
                            }}
                          >
                            Save
                          </Button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: isActive ? 600 : 400 }}>{ws.name}</span>
                          {isActive ? <Badge tone="ok">Active</Badge> : null}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 6 }}>
                        {!isActive ? (
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.workspaces?.switchWorkspace(ws.id)}
                          >
                            Switch
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          onClick={() => {
                            setRenamingId(ws.id);
                            setRenameText(ws.name);
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => sdk.system?.workspaces?.resetDesktopLayout(ws.id)}
                        >
                          Reset Grid
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={workspaces.workspaces.length <= 1}
                          onClick={() =>
                            sdk.system?.workspaces?.deleteWorkspace(ws.id, (fromId, toId) => {
                              sdk.system?.windows?.migrateWorkspaceWindows(fromId, toId);
                            })
                          }
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {section === 'linux' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Development Environments</strong>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge
                      tone={
                        linuxStatusError
                          ? 'danger'
                          : !linuxCaps
                            ? 'neutral'
                            : linuxCaps.available
                              ? linuxCaps.authorized
                                ? 'ok'
                                : 'warn'
                              : 'warn'
                      }
                    >
                      {linuxStatusError
                        ? 'Unreachable'
                        : !linuxCaps
                          ? 'Checking…'
                          : linuxCaps.available
                            ? linuxCaps.authorized
                              ? 'Available'
                              : 'Sign In Required'
                            : 'Not Configured'}
                    </Badge>
                    <Button size="sm" onClick={() => void refreshLinuxCaps()}>
                      Refresh
                    </Button>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Isolated per-user Linux workspaces with persistent storage, interactive shells,
                  Python, Node.js, Git, and live development previews.
                </div>
                {linuxStatusError ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{linuxStatusError}</div>
                ) : linuxCaps ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div className="tb-app-kv-row">
                      <span>Operating System</span>
                      <span>
                        {linuxCaps.osType} ({linuxCaps.arch})
                      </span>
                    </div>
                    <div className="tb-app-kv-row">
                      <span>Isolation</span>
                      <span>Per-User Isolated Sandbox</span>
                    </div>
                    <div className="tb-app-kv-row">
                      <span>Running Environments</span>
                      <span className="tb-num">
                        {linuxCaps.activeSessions} / {linuxCaps.maxSessions}
                      </span>
                    </div>
                    {linuxCaps.available && !linuxCaps.authorized ? (
                      <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', paddingTop: 2 }}>
                        Sign in to create, start, and connect to your personal Linux workspaces.
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                    Checking development environment availability…
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {linuxCaps?.available && !linuxCaps.authorized ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setSection('account')}
                    >
                      Sign In
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant={linuxCaps?.available && !linuxCaps.authorized ? 'default' : 'primary'}
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.environments')}
                  >
                    Open Environments
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.terminal')}
                  >
                    Open Terminal
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.monitor')}
                  >
                    Monitor Sessions
                  </Button>
                </div>
              </div>

              {linuxCaps?.tools ? (
                <div className="tb-settings-card">
                  <strong>Detected Linux Toolchain</strong>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {Object.entries(linuxCaps.tools).map(([toolName, info]) => (
                      <div key={toolName} className="tb-app-kv-row">
                        <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{toolName}</span>
                        <Badge tone={info.installed ? 'ok' : 'neutral'}>
                          {info.installed ? info.version || 'Installed' : 'Not installed'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {section === 'permissions' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <strong>Third-Party & Private Application Permissions</strong>
                {thirdPartyApps.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>
                    No Community or Private applications are currently installed.
                  </div>
                ) : (
                  thirdPartyApps.map((rec) => {
                    const perms = sdk.system?.permissions?.getAppPermissions(rec.manifest) || [];
                    return (
                      <div
                        key={rec.manifest.id}
                        style={{
                          borderTop: '1px solid var(--tb-border)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <strong>{rec.manifest.name}</strong>{' '}
                            <Badge>{rec.manifest.class}</Badge>
                          </div>
                          <Button
                            size="sm"
                            onClick={() => sdk.system?.permissions?.revokeAll(rec.manifest.id)}
                          >
                            Reset All
                          </Button>
                        </div>
                        {perms.map((p) => (
                          <div
                            key={p.permission}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: 12,
                            }}
                          >
                            <span>
                              {p.meta.label} <Badge>{p.permission}</Badge>
                            </span>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <Button
                                size="sm"
                                variant={p.status === 'granted' ? 'primary' : 'default'}
                                onClick={() =>
                                  sdk.system?.setPermissionGrant?.(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                    'granted',
                                  )
                                }
                              >
                                Allow
                              </Button>
                              <Button
                                size="sm"
                                variant={p.status === 'denied' ? 'danger' : 'default'}
                                onClick={() =>
                                  sdk.system?.setPermissionGrant?.(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                    'denied',
                                  )
                                }
                              >
                                Deny
                              </Button>
                              <Button
                                size="sm"
                                variant={p.status === 'prompt' ? 'primary' : 'ghost'}
                                onClick={() =>
                                  sdk.system?.permissions?.revokePermission(
                                    rec.manifest.id,
                                    p.permission as AppPermission,
                                  )
                                }
                              >
                                Ask
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}

          {section === 'storage' ? (
            <div className="tb-settings-section">
              {storageHealth ? (
                <div className="tb-settings-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Storage Durability & Health</strong>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Badge tone={storageHealth.durable ? 'ok' : 'warn'}>
                        {storageHealth.durable ? 'Durable Storage' : 'Session Memory'}
                      </Badge>
                      <Badge tone={storageHealth.persisted ? 'ok' : 'neutral'}>
                        {storageHealth.persisted === true
                          ? 'Protected'
                          : storageHealth.persisted === false
                            ? 'Standard Policy'
                            : 'Local Default'}
                      </Badge>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    Files: {formatBytes(storageHealth.vfsBytes)} · App Data:{' '}
                    {formatBytes(storageHealth.kvBytes)} · Available Space:{' '}
                    {formatBytes(storageHealth.quotaBytes)}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Button
                      size="sm"
                      disabled={storageHealth.persisted === true}
                      onClick={async () => {
                        await sdk.system?.storageHealth?.requestPersistence();
                        await refreshStorage();
                      }}
                    >
                      {storageHealth.persisted === true ? 'Storage Protected' : 'Protect Storage'}
                    </Button>
                  </div>
                </div>
              ) : null}

              {vfsUsage ? (
                <div className="tb-settings-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>Workspace Filesystem Storage</strong>
                    <span>
                      {formatBytes(vfsUsage.totalBytes)} / {formatBytes(vfsUsage.quotaBytes)}
                    </span>
                  </div>
                  <div className="tb-meter">
                    <div
                      className="tb-meter-fill"
                      style={{
                        width: `${Math.min(100, Math.round((vfsUsage.totalBytes / Math.max(1, vfsUsage.quotaBytes)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="tb-settings-card">
                <strong>Workspace Backup & Restore</strong>
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Download a complete archive of your workspace files, settings, virtual workspaces,
                  and installed packages, or restore from a previous backup.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      try {
                        const json = await sdk.system?.exportWorkspaceSnapshot?.();
                        if (!json) throw new Error('Backup export is unavailable.');
                        const stamp = new Date().toISOString().slice(0, 10);
                        downloadTextFile(`toolbox-backup-${stamp}.tbbackup.json`, json);
                        setSnapshotError(null);
                        setSnapshotMsg(`Exported workspace backup (${formatBytes(json.length)}).`);
                      } catch (err) {
                        setSnapshotMsg(null);
                        setSnapshotError(
                          err instanceof Error ? err.message : 'Unable to export backup.',
                        );
                      }
                    }}
                  >
                    <Icon name="download" size={13} />
                    <span>Export Backup</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => restoreInputRef.current?.click()}
                  >
                    <Icon name="upload" size={13} />
                    <span>Restore Backup</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      sdk.system?.resetWindowSession?.();
                      setSnapshotError(null);
                      setSnapshotMsg('Cleared saved window layout for next startup.');
                    }}
                  >
                    Reset Saved Window Session
                  </Button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,.tbbackup.json"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const raw = await file.text();
                        const res = await sdk.system?.importWorkspaceSnapshot?.(raw);
                        if (!res) throw new Error('Backup restore is unavailable.');
                        await refreshStorage();
                        setSnapshotError(null);
                        setSnapshotMsg(
                          `Restored ${res.importedFiles} files and ${res.importedPackages} packages.`,
                        );
                      } catch (err) {
                        setSnapshotMsg(null);
                        setSnapshotError(
                          err instanceof Error ? err.message : 'Invalid backup archive.',
                        );
                      }
                    }}
                  />
                </div>
                {snapshotMsg ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-ok)' }}>{snapshotMsg}</div>
                ) : null}
                {snapshotError ? (
                  <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{snapshotError}</div>
                ) : null}
              </div>

              <div className="tb-settings-card">
                <strong>Application Storage Partitions</strong>
                {appUsages.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>
                    No application storage partitions currently in use.
                  </div>
                ) : (
                  appUsages.map((u) => (
                    <div
                      key={u.appId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingBlock: 5,
                        borderBottom: '1px solid var(--tb-border-subtle)',
                      }}
                    >
                      <span>
                        <code style={{ fontFamily: 'var(--tb-font-mono)' }}>{u.appId}</code> ·{' '}
                        {u.keyCount} keys · {formatBytes(u.bytesUsed)}
                      </span>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          await sdk.system?.isolatedStorage?.clear(u.appId);
                          await refreshStorage();
                        }}
                      >
                        Clear
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {section === 'account' ? (
            <div className="tb-settings-section">
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Toolbox User Account</strong>
                  <Badge tone={auth.status === 'authenticated' ? 'ok' : 'neutral'}>
                    {auth.status === 'authenticated' ? 'Signed In' : 'Local Session'}
                  </Badge>
                </div>

                {auth.status === 'authenticated' && auth.user ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{auth.user.displayName}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                        {auth.user.email}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        sdk.system?.auth?.signOut();
                        sdk.system?.entitlements?.setAuthenticatedUser(null);
                      }}
                    >
                      Sign Out
                    </Button>
                  </div>
                ) : auth.configured ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Input
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    <Input
                      type="password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          try {
                            const session = await sdk.system?.auth?.signInWithPassword(email, password);
                            if (session) {
                              sdk.system?.entitlements?.setAuthenticatedUser(session.userId);
                            }
                            setAuthMsg(null);
                          } catch (err) {
                            setAuthMsg(err instanceof Error ? err.message : 'Sign in failed.');
                          }
                        }}
                      >
                        Sign In
                      </Button>
                      {authMsg || auth.error ? (
                        <span style={{ color: 'var(--tb-danger)', fontSize: 11.5 }}>
                          {authMsg || auth.error}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                    You are using a local workspace session. You can install Community applications,
                    customize workspaces, and build locally without signing in.
                  </div>
                )}
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Developer Account & Capabilities</strong>
                  <Badge
                    tone={
                      entitlements.developer.subscriptionStatus === 'active' ||
                      entitlements.developer.subscriptionStatus === 'trialing'
                        ? 'ok'
                        : 'neutral'
                    }
                  >
                    {entitlements.developer.registered
                      ? `${entitlements.developer.subscriptionStatus}`
                      : 'Not Registered'}
                  </Badge>
                </div>

                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Developer publishing entitlements are managed separately from ordinary Toolbox user
                  accounts. Installing and running approved Community applications requires no developer
                  subscription.
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {capabilityMatrix.map((item) => {
                    const allowed = sdk.system?.entitlements?.can(item.cap) || false;
                    return (
                      <div
                        key={item.cap}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingBlock: 4,
                          borderBottom: '1px solid var(--tb-border-subtle)',
                        }}
                      >
                        <span>{item.label}</span>
                        <Badge tone={allowed ? 'ok' : 'neutral'}>
                          {allowed ? 'Included' : 'Developer Plan Required'}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
