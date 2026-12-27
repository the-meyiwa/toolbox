import { createStore, type Store } from '../store';

export type ActivityStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface ActivityTask {
  id: string;
  title: string;
  appName: string;
  appId?: string;
  status: ActivityStatus;
  progress?: number;
  detail?: string;
  cancellable?: boolean;
  startedAt: number;
  completedAt?: number;
}

const MAX_TASKS = 60;

export class ActivityService {
  readonly store: Store<ActivityTask[]>;
  private readonly cancelHandlers = new Map<string, () => void>();
  private seq = 1;

  constructor() {
    this.store = createStore<ActivityTask[]>([]);
  }

  startTask(input: {
    title: string;
    appName: string;
    appId?: string;
    detail?: string;
    progress?: number;
    cancellable?: boolean;
    onCancel?: () => void;
  }): string {
    const id = `task-${Date.now().toString(36)}-${this.seq++}`;
    if (input.onCancel) {
      this.cancelHandlers.set(id, input.onCancel);
    }
    const task: ActivityTask = {
      id,
      title: input.title,
      appName: input.appName,
      appId: input.appId,
      status: 'running',
      progress: input.progress,
      detail: input.detail,
      cancellable: Boolean(input.cancellable || input.onCancel),
      startedAt: Date.now(),
    };
    this.store.setState((prev) => [task, ...prev].slice(0, MAX_TASKS));
    return id;
  }

  updateTask(
    id: string,
    patch: Partial<Pick<ActivityTask, 'title' | 'detail' | 'progress'>>,
  ): void {
    this.store.setState((prev) =>
      prev.map((t) => (t.id === id && t.status === 'running' ? { ...t, ...patch } : t)),
    );
  }

  completeTask(id: string, detail?: string): void {
    this.cancelHandlers.delete(id);
    this.store.setState((prev) =>
      prev.map((t) =>
        t.id === id && t.status === 'running'
          ? {
              ...t,
              status: 'completed',
              progress: t.progress !== undefined ? 100 : undefined,
              detail: detail ?? t.detail,
              completedAt: Date.now(),
            }
          : t,
      ),
    );
  }

  failTask(id: string, detail?: string): void {
    this.cancelHandlers.delete(id);
    this.store.setState((prev) =>
      prev.map((t) =>
        t.id === id && t.status === 'running'
          ? {
              ...t,
              status: 'failed',
              detail: detail ?? t.detail,
              completedAt: Date.now(),
            }
          : t,
      ),
    );
  }

  cancelTask(id: string, detail = 'Cancelled by user'): boolean {
    const existing = this.store.getState().find((t) => t.id === id);
    if (!existing || existing.status !== 'running') return false;
    const cancelFn = this.cancelHandlers.get(id);
    this.cancelHandlers.delete(id);
    if (cancelFn) {
      try {
        cancelFn();
      } catch {
        /* ignore cancel handler failure */
      }
    }
    this.store.setState((prev) =>
      prev.map((t) =>
        t.id === id && t.status === 'running'
          ? {
              ...t,
              status: 'cancelled',
              detail,
              completedAt: Date.now(),
            }
          : t,
      ),
    );
    return true;
  }

  cancelTasksForApp(appId: string, detail = 'Cancelled because application was removed'): number {
    const runningForApp = this.store
      .getState()
      .filter((t) => t.appId === appId && t.status === 'running');
    let count = 0;
    for (const task of runningForApp) {
      if (this.cancelTask(task.id, detail)) count++;
    }
    return count;
  }

  clearCompleted(): void {
    this.store.setState((prev) => prev.filter((t) => t.status === 'running'));
  }

  list(): ActivityTask[] {
    return this.store.getState();
  }
}
