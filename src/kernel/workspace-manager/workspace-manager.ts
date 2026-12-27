import type { EventBus, KernelEvents } from '../event-bus';
import { createPersistedStore, type Store } from '../store';

export interface DesktopPosition {
  x: number;
  y: number;
}

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
  desktopPositions: Record<string, DesktopPosition>;
}

export interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string;
}

const STORAGE_KEY = 'toolbox.v2.workspaces';

const DEFAULT_STATE: WorkspaceState = {
  workspaces: [{ id: 'ws-1', name: 'Main', createdAt: 1, desktopPositions: {} }],
  activeWorkspaceId: 'ws-1',
};

function sanitizeWorkspaceState(raw: unknown): WorkspaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.workspaces) || obj.workspaces.length === 0) return null;
  const workspaces: Workspace[] = [];
  for (const item of obj.workspaces) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string' && rec.id && typeof rec.name === 'string' && rec.name) {
      workspaces.push({
        id: rec.id,
        name: rec.name.slice(0, 32),
        createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
        desktopPositions:
          rec.desktopPositions && typeof rec.desktopPositions === 'object'
            ? (rec.desktopPositions as Record<string, DesktopPosition>)
            : {},
      });
    }
  }
  if (workspaces.length === 0) return null;
  const activeId =
    typeof obj.activeWorkspaceId === 'string' && workspaces.some((w) => w.id === obj.activeWorkspaceId)
      ? obj.activeWorkspaceId
      : workspaces[0]!.id;
  return { workspaces, activeWorkspaceId: activeId };
}

export class WorkspaceManager {
  readonly store: Store<WorkspaceState>;
  private readonly bus: EventBus<KernelEvents>;
  private readonly defaultMigrateWindows?: (
    fromWorkspaceId: string,
    toWorkspaceId: string,
  ) => void;

  constructor(
    bus: EventBus<KernelEvents>,
    defaultMigrateWindows?: (fromWorkspaceId: string, toWorkspaceId: string) => void,
  ) {
    this.bus = bus;
    this.defaultMigrateWindows = defaultMigrateWindows;
    this.store = createPersistedStore<WorkspaceState>(
      STORAGE_KEY,
      structuredClone(DEFAULT_STATE),
      sanitizeWorkspaceState,
    );
  }

  getActiveWorkspace(): Workspace {
    const state = this.store.getState();
    return (
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) || state.workspaces[0]!
    );
  }

  switchWorkspace(workspaceId: string): boolean {
    const state = this.store.getState();
    if (state.activeWorkspaceId === workspaceId) return true;
    if (!state.workspaces.some((w) => w.id === workspaceId)) return false;
    const prevId = state.activeWorkspaceId;
    this.store.setState({ ...state, activeWorkspaceId: workspaceId });
    this.bus.emit('workspace:switched', { workspaceId, previousWorkspaceId: prevId });
    return true;
  }

  createWorkspace(name?: string): Workspace {
    const state = this.store.getState();
    const id = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const cleanName = (name?.trim() || `Workspace ${state.workspaces.length + 1}`).slice(0, 32);
    const created: Workspace = {
      id,
      name: cleanName,
      createdAt: Date.now(),
      desktopPositions: {},
    };
    const prevId = state.activeWorkspaceId;
    this.store.setState({
      workspaces: [...state.workspaces, created],
      activeWorkspaceId: id,
    });
    this.bus.emit('workspace:switched', { workspaceId: id, previousWorkspaceId: prevId });
    return created;
  }

  renameWorkspace(workspaceId: string, nextName: string): void {
    const trimmed = nextName.trim().slice(0, 32);
    if (!trimmed) return;
    this.store.setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, name: trimmed } : w,
      ),
    }));
  }

  deleteWorkspace(
    workspaceId: string,
    migrateWindows?: (fromWorkspaceId: string, toWorkspaceId: string) => void,
  ): boolean {
    const state = this.store.getState();
    if (state.workspaces.length <= 1) return false;
    const remaining = state.workspaces.filter((w) => w.id !== workspaceId);
    if (remaining.length === state.workspaces.length) return false;
    const fallback = remaining[0]!;
    if (migrateWindows) {
      migrateWindows(workspaceId, fallback.id);
    } else {
      this.defaultMigrateWindows?.(workspaceId, fallback.id);
    }
    const nextActive =
      state.activeWorkspaceId === workspaceId ? fallback.id : state.activeWorkspaceId;
    this.store.setState({ workspaces: remaining, activeWorkspaceId: nextActive });
    if (nextActive !== state.activeWorkspaceId) {
      this.bus.emit('workspace:switched', {
        workspaceId: nextActive,
        previousWorkspaceId: workspaceId,
      });
    }
    return true;
  }

  setDesktopItemPosition(workspaceId: string, itemId: string, pos: DesktopPosition): void {
    this.store.setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              desktopPositions: {
                ...w.desktopPositions,
                [itemId]: { x: Math.max(0, Math.round(pos.x)), y: Math.max(0, Math.round(pos.y)) },
              },
            }
          : w,
      ),
    }));
  }

  resetDesktopLayout(workspaceId: string): void {
    this.store.setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, desktopPositions: {} } : w,
      ),
    }));
  }
}
