import { createStore, type Store } from '../store';

export type ActivityStatus = 'running' | 'completed' | 'failed';

export interface ActivityTask {
  id: string;
  title: string;
  appName: string;
  appId?: string;
  status: ActivityStatus;
  progress?: number;
  detail?: string;
  startedAt: number;
  completedAt?: number;
}

const MAX_TASKS = 60;

export class ActivityService {
  readonly store: Store<ActivityTask[]>;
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
  }): string {
    const id = `task-${Date.now().toString(36)}-${this.seq++}`;
    const task: ActivityTask = {
      id,
      title: input.title,
      appName: input.appName,
      appId: input.appId,
      status: 'running',
      progress: input.progress,
      detail: input.detail,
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
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    );
  }

  completeTask(id: string, detail?: string): void {
    this.store.setState((prev) =>
      prev.map((t) =>
        t.id === id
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
    this.store.setState((prev) =>
      prev.map((t) =>
        t.id === id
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

  clearCompleted(): void {
    this.store.setState((prev) => prev.filter((t) => t.status === 'running'));
  }

  list(): ActivityTask[] {
    return this.store.getState();
  }
}
