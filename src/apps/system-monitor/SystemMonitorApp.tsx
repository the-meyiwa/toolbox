import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { LinuxCapabilities, LinuxSessionInfo } from '@kernel/execution/execution-service';
import type { ProcessRecord } from '@kernel/process-monitor/process-monitor';
import type { AppStorageUsage } from '@kernel/storage/isolated-storage';
import type { VfsUsage } from '@kernel/vfs/types';
import type { RuntimeLogRecord, ToolboxSDK } from '@sdk/types';
import { formatBytes, formatDurationMs } from '../shared/format';

type TabId = 'processes' | 'storage' | 'linux';

export default function SystemMonitorApp({ sdk }: { sdk: ToolboxSDK }) {
  const [tab, setTab] = useState<TabId>('processes');
  const [processes, setProcesses] = useState<ProcessRecord[]>(() =>
    sdk.system?.processes?.list() || [],
  );
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [logs, setLogs] = useState<RuntimeLogRecord[]>([]);
  const [vfsUsage, setVfsUsage] = useState<VfsUsage | null>(null);
  const [appUsages, setAppUsages] = useState<AppStorageUsage[]>([]);
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [linuxSessions, setLinuxSessions] = useState<LinuxSessionInfo[]>([]);
  const [linuxError, setLinuxError] = useState<string | null>(null);
  const [tickNow, setTickNow] = useState(() => Date.now());

  const linux = sdk.system?.execution?.linux;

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
  }, [sdk.system]);

  const refreshLinux = useCallback(async () => {
    if (!linux) return;
    try {
      const caps = await linux.getCapabilities();
      setLinuxCaps(caps);
      if (caps.authorized) {
        setLinuxSessions(await linux.listSessions());
      } else {
        setLinuxSessions([]);
      }
      setLinuxError(null);
    } catch (err) {
      setLinuxError(err instanceof Error ? err.message : 'Linux backend unreachable.');
    }
  }, [linux]);

  useEffect(() => {
    setProcesses(sdk.system?.processes?.list() || []);
    const unsubProc = sdk.system?.processes?.subscribe(() => {
      setProcesses(sdk.system?.processes?.list() || []);
    });
    const unsubVfs = sdk.system?.onVfsChange?.(() => {
      void refreshStorage();
    });
    void refreshStorage();
    void refreshLinux();

    const timer = window.setInterval(() => {
      setTickNow(Date.now());
      if (selectedInstanceId && sdk.system?.processes) {
        setLogs(sdk.system.processes.logsOf(selectedInstanceId));
      }
    }, 1000);

    sdk.lifecycle.ready();
    return () => {
      unsubProc?.();
      unsubVfs?.();
      window.clearInterval(timer);
    };
  }, [refreshLinux, refreshStorage, sdk, selectedInstanceId]);

  useEffect(() => {
    if (!selectedInstanceId || !sdk.system?.processes) {
      setLogs([]);
      return;
    }
    setLogs(sdk.system.processes.logsOf(selectedInstanceId));
  }, [processes, sdk.system, selectedInstanceId]);

  const statusTone = (status: ProcessRecord['status']) => {
    if (status === 'crashed') return 'danger';
    if (status === 'suspended') return 'warn';
    if (status === 'running') return 'ok';
    return 'neutral';
  };

  return (
    <div className="tb-app">
      <div className="tb-app-tabs" role="tablist" aria-label="System Monitor views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'processes'}
          className={`tb-app-tab ${tab === 'processes' ? 'is-active' : ''}`.trim()}
          onClick={() => setTab('processes')}
        >
          Processes ({processes.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'storage'}
          className={`tb-app-tab ${tab === 'storage' ? 'is-active' : ''}`.trim()}
          onClick={() => {
            setTab('storage');
            void refreshStorage();
          }}
        >
          Storage
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'linux'}
          className={`tb-app-tab ${tab === 'linux' ? 'is-active' : ''}`.trim()}
          onClick={() => {
            setTab('linux');
            void refreshLinux();
          }}
        >
          Linux Sessions ({linuxSessions.filter((s) => s.status === 'running').length})
        </button>
      </div>

      {tab === 'processes' ? (
        <div className="tb-app-main">
          <div style={{ flex: 1, overflow: 'auto' }}>
            {processes.length === 0 ? (
              <div className="tb-app-empty">
                <Icon name="monitor" size={22} />
                <div>No active application instances.</div>
              </div>
            ) : (
              <table className="tb-app-table">
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Instance</th>
                    <th>Class</th>
                    <th>Runtime</th>
                    <th>Status</th>
                    <th>Uptime</th>
                    <th>RPCs</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {processes.map((proc) => (
                    <tr
                      key={proc.instanceId}
                      className={selectedInstanceId === proc.instanceId ? 'is-selected' : ''}
                      onClick={() => setSelectedInstanceId(proc.instanceId)}
                    >
                      <td style={{ fontWeight: 600 }}>{proc.appName}</td>
                      <td style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11 }}>
                        {proc.instanceId}
                      </td>
                      <td>
                        <Badge>{proc.appClass}</Badge>
                      </td>
                      <td>{proc.runtimeMode}</td>
                      <td>
                        <Badge tone={statusTone(proc.status)}>{proc.status}</Badge>
                      </td>
                      <td className="tb-num">{formatDurationMs(tickNow - proc.startedAt)}</td>
                      <td className="tb-num">{proc.rpcCount}</td>
                      <td>
                        <div
                          style={{ display: 'flex', gap: 4 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {proc.status === 'suspended' ? (
                            <Button
                              size="sm"
                              onClick={() => sdk.system?.processes?.resume(proc.instanceId)}
                            >
                              Resume
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => sdk.system?.processes?.suspend(proc.instanceId)}
                            >
                              Suspend
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => sdk.system?.processes?.terminate(proc.instanceId)}
                          >
                            Terminate
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {selectedInstanceId ? (
            <div className="tb-console" aria-label="Process logs inspector">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '5px 10px',
                  borderBottom: '1px solid var(--tb-border)',
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                <span>Instance Logs: {selectedInstanceId}</span>
                <Button size="sm" variant="ghost" onClick={() => setSelectedInstanceId(null)}>
                  Close
                </Button>
              </div>
              <div className="tb-console-body">
                {logs.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>No logs recorded for this instance.</div>
                ) : (
                  logs.map((l) => (
                    <div key={l.id} className="tb-console-line">
                      <Badge tone={l.level === 'error' ? 'danger' : l.level === 'warn' ? 'warn' : 'neutral'}>
                        {l.level}
                      </Badge>
                      <span>{l.message}</span>
                      {l.detail ? <span style={{ color: 'var(--tb-text-muted)' }}>{l.detail}</span> : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : tab === 'storage' ? (
        <div className="tb-app-main" style={{ padding: 16, gap: 14 }}>
          {vfsUsage ? (
            <div className="tb-settings-card">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>Workspace Virtual Filesystem</strong>
                <span className="tb-num">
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
              <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                {vfsUsage.fileCount} files across {vfsUsage.directoryCount} directories
              </div>
            </div>
          ) : null}

          <div className="tb-settings-card">
            <strong>Isolated Application Partitions ({appUsages.length})</strong>
            {appUsages.length === 0 ? (
              <div style={{ color: 'var(--tb-text-muted)', fontSize: 12 }}>
                No application storage keys allocated yet.
              </div>
            ) : (
              <table className="tb-app-table">
                <thead>
                  <tr>
                    <th>Application ID</th>
                    <th>Keys</th>
                    <th>Bytes Used</th>
                    <th>Quota</th>
                  </tr>
                </thead>
                <tbody>
                  {appUsages.map((u) => (
                    <tr key={u.appId}>
                      <td style={{ fontFamily: 'var(--tb-font-mono)' }}>{u.appId}</td>
                      <td className="tb-num">
                        {u.keyCount} / {u.maxKeys}
                      </td>
                      <td className="tb-num">{formatBytes(u.bytesUsed)}</td>
                      <td className="tb-num">{formatBytes(u.maxBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="tb-app-main" style={{ padding: 16, gap: 14 }}>
          <div className="tb-settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Remote Linux Execution Backend</strong>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Badge tone={linuxCaps?.available ? 'ok' : 'warn'}>
                  {linuxCaps?.available ? `${linuxCaps.osType} · ${linuxCaps.arch}` : 'Unavailable'}
                </Badge>
                <Button size="sm" onClick={() => void refreshLinux()}>
                  Refresh
                </Button>
              </div>
            </div>
            {linuxError ? (
              <div style={{ fontSize: 12, color: 'var(--tb-danger)' }}>{linuxError}</div>
            ) : linuxCaps ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                <div>
                  Kernel release: <code>{linuxCaps.release}</code> · Mode: <code>{linuxCaps.workerMode}</code> · Isolation: <code>{linuxCaps.isolation}</code>
                </div>
                {linuxCaps.workspaceBytes > 0 ? (
                  <div>
                    Workspace Disk Used: <strong className="tb-num">{formatBytes(linuxCaps.workspaceBytes)}</strong>
                  </div>
                ) : null}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--tb-text-muted)' }}>
                Checking Linux execution backend...
              </div>
            )}
          </div>

          <div className="tb-settings-card">
            <strong>Active Linux PTY Sessions ({linuxSessions.length})</strong>
            {linuxSessions.length === 0 ? (
              <div style={{ color: 'var(--tb-text-muted)', fontSize: 12 }}>
                No active remote Linux sessions. Open Terminal to start one.
              </div>
            ) : (
              <table className="tb-app-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>ID</th>
                    <th>PID</th>
                    <th>TTY</th>
                    <th>Status</th>
                    <th>Clients</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {linuxSessions.map((sess) => (
                    <tr key={sess.id}>
                      <td style={{ fontWeight: 600 }}>{sess.name}</td>
                      <td style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11 }}>{sess.id}</td>
                      <td className="tb-num">{sess.pid > 0 ? sess.pid : '—'}</td>
                      <td style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11 }}>{sess.tty || '—'}</td>
                      <td>
                        <Badge tone={sess.status === 'running' ? 'ok' : 'neutral'}>
                          {sess.status}
                        </Badge>
                      </td>
                      <td className="tb-num">{sess.attachedClients}</td>
                      <td>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await linux?.terminateSession(sess.id);
                            await refreshLinux();
                          }}
                        >
                          Terminate
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
