import { useEffect, useState, type DragEvent } from 'react';
import { Badge, Button, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { WindowRecord } from '@kernel/window-manager/window-manager';
import type { Workspace } from '@kernel/workspace-manager/workspace-manager';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';

export type MissionControlMode = 'mission-control' | 'expose' | null;

export interface MissionControlProps {
  mode: MissionControlMode;
  exposeAppId: string | null;
  kernel: ToolboxKernel;
  windows: WindowRecord[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  appsById: Map<string, AppManifest>;
  onSelectWindow: (win: WindowRecord) => void;
  onCloseWindow: (instanceId: string) => void;
  onMoveWindowToWorkspace: (windowId: string, workspaceId: string) => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: () => void;
  onClose: () => void;
}

export function MissionControl({
  mode,
  exposeAppId,
  windows,
  workspaces,
  activeWorkspaceId,
  appsById,
  onSelectWindow,
  onCloseWindow,
  onMoveWindowToWorkspace,
  onSwitchWorkspace,
  onCreateWorkspace,
  onClose,
}: MissionControlProps) {
  const [draggingWindowId, setDraggingWindowId] = useState<string | null>(null);
  const [dropWorkspaceId, setDropWorkspaceId] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [mode, onClose]);

  if (!mode) return null;

  const isExpose = mode === 'expose' && Boolean(exposeAppId);
  const exposeApp = isExpose && exposeAppId ? appsById.get(exposeAppId) : null;
  const visibleWindows = isExpose
    ? windows.filter((w) => w.appId === exposeAppId)
    : windows.filter((w) => w.workspaceId === activeWorkspaceId);

  const wsNameById = new Map(workspaces.map((ws) => [ws.id, ws.name]));

  const handleWorkspaceDrop = (e: DragEvent<HTMLButtonElement>, workspaceId: string) => {
    e.preventDefault();
    const winId = draggingWindowId || e.dataTransfer?.getData('text/plain');
    if (winId) {
      onMoveWindowToWorkspace(winId, workspaceId);
    }
    setDraggingWindowId(null);
    setDropWorkspaceId(null);
  };

  return (
    <div
      className="tb-mission-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={isExpose ? `Application Expose: ${exposeApp?.name || 'Windows'}` : 'Mission Control'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tb-mission-header">
        <div className="tb-mission-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {!isExpose ? <AppIconView customId="workspaces" size={24} /> : null}
          <span>{isExpose ? `${exposeApp?.name || 'Application'} Windows` : 'Mission Control'}</span>
        </div>
        <Button size="sm" onClick={onClose}>
          Close (Esc)
        </Button>
      </div>

      {!isExpose ? (
        <div className="tb-mission-ws-strip" aria-label="Mission Control Workspaces">
          {workspaces.map((ws) => {
            const count = windows.filter((w) => w.workspaceId === ws.id).length;
            const active = ws.id === activeWorkspaceId;
            return (
              <button
                key={ws.id}
                type="button"
                className={`tb-mission-ws-card ${active ? 'is-active' : ''} ${dropWorkspaceId === ws.id ? 'is-drop-target' : ''}`.trim()}
                onClick={() => onSwitchWorkspace(ws.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dropWorkspaceId !== ws.id) setDropWorkspaceId(ws.id);
                }}
                onDragLeave={() => {
                  if (dropWorkspaceId === ws.id) setDropWorkspaceId(null);
                }}
                onDrop={(e) => handleWorkspaceDrop(e, ws.id)}
              >
                <span style={{ fontWeight: 600, fontSize: 12.5 }}>{ws.name}</span>
                <span style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                  {count} {count === 1 ? 'window' : 'windows'}
                </span>
              </button>
            );
          })}
          <Button size="sm" onClick={onCreateWorkspace}>
            <Icon name="plus" size={13} />
            <span>New Workspace</span>
          </Button>
        </div>
      ) : null}

      {visibleWindows.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--tb-text)',
          }}
        >
          <div className="tb-mission-title">No open windows in this view.</div>
        </div>
      ) : (
        <div className="tb-mission-grid">
          {visibleWindows.map((win) => {
            const app = appsById.get(win.appId);
            return (
              <div
                key={win.id}
                role="button"
                tabIndex={0}
                draggable={!isExpose}
                className="tb-mission-card"
                onDragStart={(e) => {
                  setDraggingWindowId(win.id);
                  e.dataTransfer?.setData('text/plain', win.id);
                }}
                onDragEnd={() => {
                  setDraggingWindowId(null);
                  setDropWorkspaceId(null);
                }}
                onClick={() => {
                  onSelectWindow(win);
                  onClose();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectWindow(win);
                    onClose();
                  }
                }}
              >
                <div className="tb-mission-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <AppIconView appId={app?.id} icon={app?.icon || { kind: 'builtin', name: 'apps' }} size={16} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {win.title}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Close ${win.title} from overview`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseWindow(win.instanceId);
                    }}
                  >
                    <Icon name="close" size={12} />
                  </Button>
                </div>
                <div className="tb-mission-card-body">
                  <AppIconView appId={app?.id} icon={app?.icon || { kind: 'builtin', name: 'apps' }} size={36} />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {isExpose ? (
                      <Badge>{wsNameById.get(win.workspaceId) || 'Workspace'}</Badge>
                    ) : null}
                    <Badge>{win.state}</Badge>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
