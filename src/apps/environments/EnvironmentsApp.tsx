import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type {
  Environment,
  EnvironmentConfig,
  EnvironmentProfileId,
  EnvironmentTemplateId,
  EnvironmentUsageResponse,
} from '@kernel/execution/environments-client';
import { EnvironmentsError } from '@kernel/execution/environments-client';
import type { ToolboxSDK } from '@sdk/types';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds < 60) return `${Math.max(0, Math.round(seconds))}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatRelative(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function statusTone(status: Environment['status']): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (status === 'running') return 'ok';
  if (status === 'creating' || status === 'starting' || status === 'stopping') return 'warn';
  if (status === 'error') return 'danger';
  return 'neutral';
}

export function EnvironmentsApp({ sdk }: { sdk: ToolboxSDK }) {
  const client = sdk.system?.execution?.environments;

  const [config, setConfig] = useState<EnvironmentConfig | null>(null);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => client?.getActiveEnvironmentId() ?? null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);

  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState<EnvironmentTemplateId>('general');
  const [newProfile, setNewProfile] = useState<EnvironmentProfileId>('basic');
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [usageEnvId, setUsageEnvId] = useState<string | null>(null);
  const [usageData, setUsageData] = useState<EnvironmentUsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!client) {
      setLoading(false);
      return;
    }
    setError(null);
    setAuthRequired(false);
    try {
      const cfg = await client.getConfig();
      setConfig(cfg);
      try {
        const list = await client.listEnvironments();
        setEnvironments(list);
      } catch (err) {
        if (err instanceof EnvironmentsError && err.code === 'unauthenticated') {
          setAuthRequired(true);
          setEnvironments([]);
        } else {
          setError(err instanceof Error ? err.message : 'Could not load environments.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the environment service.');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    sdk.lifecycle.ready();
    void refresh();
    const unsubActive = client?.subscribeActiveEnvironment(setActiveId);
    const authStore = sdk.system?.auth?.store;
    let lastToken = authStore?.getState().user?.accessToken ?? null;
    const unsubAuth = authStore?.subscribe(() => {
      const nextToken = authStore.getState().user?.accessToken ?? null;
      if (nextToken !== lastToken) {
        lastToken = nextToken;
        void refresh();
      }
    });
    return () => {
      unsubActive?.();
      unsubAuth?.();
    };
  }, [client, refresh, sdk]);

  useEffect(() => {
    void sdk.menus.setMenus([
      {
        id: 'file',
        label: 'File',
        items: [
          { id: 'env:new', label: 'New Environment', shortcut: 'Ctrl+N' },
          { id: 'env:refresh', label: 'Refresh', shortcut: 'Ctrl+R' },
        ],
      },
    ]);
    const offMenu = sdk.menus.onAction((actionId) => {
      if (actionId === 'env:new') setCreatingOpen(true);
      else if (actionId === 'env:refresh') void refresh();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        setCreatingOpen(true);
      } else if (key === 'r') {
        e.preventDefault();
        void refresh();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      offMenu();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [refresh, sdk.menus]);

  useEffect(() => {
    if (!client) return;
    const transitioning = environments.filter(
      (e) => e.status === 'creating' || e.status === 'starting' || e.status === 'stopping',
    );
    if (!transitioning.length) return;
    const timer = setInterval(() => {
      void Promise.all(
        transitioning.map(async (env) => {
          try {
            const fresh = await client.getEnvironment(env.id);
            setEnvironments((prev) => prev.map((item) => (item.id === fresh.id ? fresh : item)));
          } catch {
            /* ignore transient poll failures */
          }
        }),
      );
    }, 2500);
    return () => clearInterval(timer);
  }, [client, environments]);

  const handleCreate = async () => {
    if (!client) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Enter a name for the new environment.');
      return;
    }
    setError(null);
    try {
      const env = await client.createEnvironment({
        name: trimmed,
        template: newTemplate,
        profile: newProfile,
      });
      setEnvironments((prev) => [env, ...prev]);
      client.setActiveEnvironmentId(env.id);
      setNewName('');
      setCreatingOpen(false);
      void sdk.notifications.send({ title: 'Environment created', body: `${env.name} is provisioning.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create environment.');
    }
  };

  const withBusy = async (envId: string, fn: () => Promise<void>) => {
    setBusyIds((prev) => ({ ...prev, [envId]: true }));
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyIds((prev) => ({ ...prev, [envId]: false }));
    }
  };

  const handleStart = (env: Environment) =>
    withBusy(env.id, async () => {
      if (!client) return;
      const updated = await client.startEnvironment(env.id);
      setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      client.setActiveEnvironmentId(updated.id);
    });

  const handleStop = (env: Environment) =>
    withBusy(env.id, async () => {
      if (!client) return;
      const updated = await client.stopEnvironment(env.id);
      setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    });

  const handleDelete = (env: Environment) =>
    withBusy(env.id, async () => {
      if (!client) return;
      await client.deleteEnvironment(env.id);
      setEnvironments((prev) => prev.filter((e) => e.id !== env.id));
      setConfirmDeleteId(null);
      if (usageEnvId === env.id) {
        setUsageEnvId(null);
        setUsageData(null);
      }
    });

  const handleOpenUsage = async (env: Environment) => {
    if (!client) return;
    if (usageEnvId === env.id) {
      setUsageEnvId(null);
      setUsageData(null);
      return;
    }
    setUsageEnvId(env.id);
    setUsageLoading(true);
    setUsageData(null);
    try {
      const data = await client.getUsage(env.id);
      setUsageData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load usage data.');
    } finally {
      setUsageLoading(false);
    }
  };

  const handleRestart = (env: Environment) =>
    withBusy(env.id, async () => {
      if (!client) return;
      const updated = await client.restartEnvironment(env.id);
      setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      client.setActiveEnvironmentId(updated.id);
    });

  const handleRename = (env: Environment) =>
    withBusy(env.id, async () => {
      if (!client) return;
      const trimmed = renameDraft.trim();
      if (!trimmed || trimmed === env.name) {
        setRenamingId(null);
        return;
      }
      const updated = await client.renameEnvironment(env.id, trimmed);
      setEnvironments((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      setRenamingId(null);
    });

  const openInApp = (
    env: Environment,
    appId: 'com.toolbox.terminal' | 'com.toolbox.code' | 'com.toolbox.files',
  ) => {
    client?.setActiveEnvironmentId(env.id);
    void sdk.system?.launchApp?.(
      appId,
      appId === 'com.toolbox.files' ? { path: 'linux:/' } : undefined,
    );
  };

  const templates = config?.templates || [
    { id: 'general' as const, label: 'General', description: 'Clean Linux workspace' },
    { id: 'node' as const, label: 'Node.js', description: 'Node.js + npm' },
    { id: 'python' as const, label: 'Python', description: 'Python 3 + venv' },
    { id: 'web' as const, label: 'Web', description: 'HTML/CSS/JS' },
  ];
  const profiles = config?.profiles || [
    { id: 'basic' as const, label: 'Basic', cpu: 1, memoryGb: 2, diskGb: 10, description: 'Light scripting' },
    { id: 'standard' as const, label: 'Standard', cpu: 2, memoryGb: 4, diskGb: 20, description: 'Everyday development' },
    { id: 'advanced' as const, label: 'Advanced', cpu: 4, memoryGb: 8, diskGb: 40, description: 'Larger builds' },
  ];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: 'var(--tb-surface-primary)',
        color: 'var(--tb-text-primary)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 14px',
          borderBottom: '1px solid var(--tb-border)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>Development Environments</span>
          {config && (
            <Badge tone={config.available ? 'ok' : 'warn'}>
              {config.available ? `${environments.length} / ${config.limits.maxEnvironments}` : 'Not configured'}
            </Badge>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Button
            size="sm"
            variant="ghost"
            title="Refresh environments"
            aria-label="Refresh environments"
            onClick={() => void refresh()}
          >
            <Icon name="refresh" size={14} />
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!config?.available || authRequired}
            onClick={() => setCreatingOpen((o) => !o)}
          >
            <Icon name="plus" size={13} />
            New Environment
          </Button>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 'var(--tb-radius-sm)',
              border: '1px solid var(--tb-danger)',
              background: 'color-mix(in srgb, var(--tb-danger) 10%, transparent)',
              fontSize: 12.5,
            }}
          >
            <span>{error}</span>
            <Button size="sm" variant="ghost" onClick={() => void refresh()}>
              Retry
            </Button>
          </div>
        )}

        {config && !config.available && (
          <div className="tb-app-empty" style={{ gap: 8 }}>
            <Icon name="alert" size={22} />
            <div style={{ fontWeight: 600, fontSize: 13 }}>Cloud environments are not configured</div>
            <div style={{ fontSize: 12, maxWidth: 380 }}>
              {config.reason ||
                'Set the environment provider credentials on the server to enable isolated Linux workspaces.'}
            </div>
          </div>
        )}

        {authRequired && config?.available && (
          <div className="tb-app-empty" style={{ gap: 8 }}>
            <Icon name="user" size={22} />
            <div style={{ fontWeight: 600, fontSize: 13 }}>Sign in to manage environments</div>
            <div style={{ fontSize: 12, maxWidth: 360 }}>
              Your Linux environments are isolated per account. Sign in from the menu bar or Settings to continue.
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' })}
            >
              Open Account Settings
            </Button>
          </div>
        )}

        {creatingOpen && config?.available && !authRequired && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--tb-radius-md)',
              border: '1px solid var(--tb-border)',
              background: 'var(--tb-surface-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Create Linux Environment</span>
              <Button size="sm" variant="ghost" aria-label="Cancel" onClick={() => setCreatingOpen(false)}>
                <Icon name="close" size={13} />
              </Button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="tb-env-name" style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                Name
              </label>
              <Input
                id="tb-env-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. api-sandbox"
                maxLength={80}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>Template</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {templates.map((tpl) => (
                  <Button
                    key={tpl.id}
                    size="sm"
                    variant={newTemplate === tpl.id ? 'primary' : 'default'}
                    onClick={() => setNewTemplate(tpl.id)}
                    title={tpl.description}
                  >
                    {tpl.label}
                  </Button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>Resource profile</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                {profiles.map((prof) => {
                  const selected = newProfile === prof.id;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => setNewProfile(prof.id)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 'var(--tb-radius-sm)',
                        border: selected ? '1px solid var(--tb-accent)' : '1px solid var(--tb-border)',
                        background: selected
                          ? 'color-mix(in srgb, var(--tb-accent) 10%, var(--tb-surface-primary))'
                          : 'var(--tb-surface-primary)',
                        color: 'var(--tb-text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{prof.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                        {prof.cpu} vCPU · {prof.memoryGb} GB RAM · {prof.diskGb} GB
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button size="sm" variant="ghost" onClick={() => setCreatingOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={() => void handleCreate()}>
                Create
              </Button>
            </div>
          </div>
        )}

        {loading ? (
          <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)', padding: 12 }}>
            Loading environments...
          </div>
        ) : config?.available && !authRequired && environments.length === 0 ? (
          <div className="tb-app-empty" style={{ gap: 10 }}>
            <Icon name="hardDrive" size={24} />
            <div style={{ fontWeight: 600, fontSize: 13 }}>No environments yet</div>
            <div style={{ fontSize: 12, maxWidth: 360 }}>
              Create a persistent Linux environment to run Bash, Python, Node.js, Git, and live dev server previews.
            </div>
            <Button size="sm" variant="primary" onClick={() => setCreatingOpen(true)}>
              Create Environment
            </Button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {environments.map((env) => {
              const isBusy = Boolean(busyIds[env.id]);
              const isActive = activeId === env.id;
              const isRunning = env.status === 'running';
              const isStopped = env.status === 'stopped';
              const showUsage = usageEnvId === env.id;

              return (
                <div
                  key={env.id}
                  style={{
                    borderRadius: 'var(--tb-radius-md)',
                    border: isActive ? '1px solid var(--tb-accent)' : '1px solid var(--tb-border)',
                    background: 'var(--tb-surface-secondary)',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div
                      style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                      onClick={() => client?.setActiveEnvironmentId(env.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {renamingId === env.id ? (
                          <form
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            onClick={(e) => e.stopPropagation()}
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleRename(env);
                            }}
                          >
                            <Input
                              aria-label="Rename environment"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              style={{ height: 24, width: 170, fontSize: 12 }}
                              autoFocus
                            />
                            <Button size="sm" variant="primary" type="submit" disabled={isBusy}>
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setRenamingId(null)}>
                              Cancel
                            </Button>
                          </form>
                        ) : (
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={env.name}
                          >
                            {env.name}
                          </span>
                        )}
                        <Badge tone={statusTone(env.status)}>{env.status}</Badge>
                        {isActive && <Badge tone="neutral">Active</Badge>}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)', marginTop: 2 }}>
                        {env.template} · {env.profile} · Active {formatRelative(env.lastActiveAt)}
                      </div>
                      {env.statusDetail && (
                        <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', marginTop: 2 }}>
                          {env.statusDetail}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      {(isStopped || env.status === 'error') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          title={env.status === 'error' ? 'Retry / Start environment' : 'Start environment'}
                          aria-label="Start environment"
                          onClick={() => void handleStart(env)}
                        >
                          <Icon name="play" size={14} />
                        </Button>
                      )}
                      {isRunning && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Open Terminal"
                            aria-label="Open Terminal"
                            onClick={() => openInApp(env, 'com.toolbox.terminal')}
                          >
                            <Icon name="terminal" size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Open Code Editor"
                            aria-label="Open Code Editor"
                            onClick={() => openInApp(env, 'com.toolbox.code')}
                          >
                            <Icon name="code" size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Open Linux Files"
                            aria-label="Open Linux Files"
                            onClick={() => openInApp(env, 'com.toolbox.files')}
                          >
                            <Icon name="folder" size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            title="Restart environment"
                            aria-label="Restart environment"
                            onClick={() => void handleRestart(env)}
                          >
                            <Icon name="rotateCcw" size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            title="Stop environment"
                            aria-label="Stop environment"
                            onClick={() => void handleStop(env)}
                          >
                            <Icon name="stop" size={14} />
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        title="Rename environment"
                        aria-label="Rename environment"
                        onClick={() => {
                          setRenamingId(env.id);
                          setRenameDraft(env.name);
                        }}
                      >
                        <Icon name="edit" size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Usage and metrics"
                        aria-label="Usage and metrics"
                        onClick={() => void handleOpenUsage(env)}
                      >
                        <Icon name="activity" size={14} />
                      </Button>
                      {confirmDeleteId === env.id ? (
                        <>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isBusy}
                            onClick={() => void handleDelete(env)}
                          >
                            Delete
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          title="Delete environment"
                          aria-label="Delete environment"
                          onClick={() => setConfirmDeleteId(env.id)}
                        >
                          <Icon name="trash" size={14} />
                        </Button>
                      )}
                    </div>
                  </div>

                  {showUsage && (
                    <div
                      style={{
                        borderTop: '1px solid var(--tb-border)',
                        paddingTop: 8,
                        fontSize: 11.5,
                        color: 'var(--tb-text-secondary)',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 14,
                      }}
                    >
                      {usageLoading ? (
                        <span>Loading usage...</span>
                      ) : usageData ? (
                        <>
                          <span>Runtime: {formatDuration(usageData.usage.runningSeconds)}</span>
                          <span>Commands: {usageData.usage.commands}</span>
                          <span>Terminals: {usageData.usage.terminalSessions}</span>
                          <span>Written: {formatBytes(usageData.usage.bytesWritten)}</span>
                          {usageData.metrics?.cpuUsedPct !== undefined && (
                            <span>CPU: {usageData.metrics.cpuUsedPct.toFixed(1)}%</span>
                          )}
                          {usageData.metrics?.memUsedBytes !== undefined && (
                            <span>
                              Memory: {formatBytes(usageData.metrics.memUsedBytes)}
                              {usageData.metrics.memTotalBytes
                                ? ` / ${formatBytes(usageData.metrics.memTotalBytes)}`
                                : ''}
                            </span>
                          )}
                        </>
                      ) : (
                        <span>No usage metrics reported yet.</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default EnvironmentsApp;
