export type Unsubscribe = () => void;

export class EventBus<Events extends Record<string, unknown>> {
  private readonly handlers = new Map<keyof Events, Set<(payload: unknown) => void>>();

  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): Unsubscribe {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    const wrapped = handler as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventBus] Listener failed on "${String(event)}":`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

export interface KernelEvents extends Record<string, unknown> {
  'vfs:change': { type: 'write' | 'mkdir' | 'delete' | 'rename' | 'copy'; path: string; targetPath?: string };
  'window:opened': { windowId: string; appId: string; workspaceId: string };
  'window:closed': { windowId: string; appId: string; workspaceId: string };
  'window:focused': { windowId: string | null; appId: string | null };
  'workspace:switched': { workspaceId: string; previousWorkspaceId: string };
  'notification:pushed': { id: string; appId: string; title: string };
  'theme:changed': { resolved: 'light' | 'dark' };
  'process:changed': { instanceId: string; appId: string; status: string };
}
