import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { WorkspaceManager } from '@kernel/workspace-manager/workspace-manager';

describe('WorkspaceManager', () => {
  let bus: EventBus<KernelEvents>;
  let workspaces: WorkspaceManager;

  beforeEach(() => {
    localStorage.clear();
    bus = new EventBus<KernelEvents>();
    workspaces = new WorkspaceManager(bus);
  });

  it('creates, renames, switches, and deletes workspaces while migrating windows', () => {
    const created = workspaces.createWorkspace('Research');
    expect(workspaces.getActiveWorkspace().id).toBe(created.id);
    expect(workspaces.getActiveWorkspace().name).toBe('Research');

    workspaces.renameWorkspace(created.id, 'Lab');
    expect(workspaces.getActiveWorkspace().name).toBe('Lab');

    const migrations: Array<[string, string]> = [];
    const deleted = workspaces.deleteWorkspace(created.id, (fromId, toId) => {
      migrations.push([fromId, toId]);
    });
    expect(deleted).toBe(true);
    expect(migrations).toEqual([[created.id, 'ws-1']]);
    expect(workspaces.getActiveWorkspace().id).toBe('ws-1');
  });

  it('starts with a single clean workspace and prevents deleting the final remaining workspace', () => {
    expect(workspaces.store.getState().workspaces).toHaveLength(1);
    expect(workspaces.store.getState().workspaces[0]?.name).toBe('Main');
    expect(workspaces.deleteWorkspace('ws-1')).toBe(false);
    expect(workspaces.store.getState().workspaces.length).toBe(1);
  });

  it('persists desktop icon coordinates per workspace', () => {
    workspaces.setDesktopItemPosition('ws-1', 'app:com.toolbox.files', { x: 240, y: 180 });
    const fresh = new WorkspaceManager(new EventBus());
    expect(fresh.getActiveWorkspace().desktopPositions['app:com.toolbox.files']).toEqual({
      x: 240,
      y: 180,
    });
  });
});
