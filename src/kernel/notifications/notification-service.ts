import type { EventBus, KernelEvents } from '../event-bus';
import { createPersistedStore, createStore, type Store } from '../store';

export type NotificationPriority = 'low' | 'normal' | 'high';

export interface NotificationAction {
  label?: string;
  appId: string;
  launchArgs?: Record<string, unknown>;
}

export interface NotificationItem {
  id: string;
  appId: string;
  appName: string;
  title: string;
  body?: string;
  level: 'info' | 'warn' | 'error';
  priority: NotificationPriority;
  groupKey?: string;
  action?: NotificationAction;
  createdAt: number;
  read: boolean;
}

export interface NotificationState {
  history: NotificationItem[];
  toasts: NotificationItem[];
  doNotDisturb: boolean;
}

export interface PushNotificationInput {
  appId: string;
  appName?: string;
  title: string;
  body?: string;
  level?: 'info' | 'warn' | 'error';
  priority?: NotificationPriority;
  groupKey?: string;
  action?: NotificationAction;
  bypassRateLimit?: boolean;
}

interface PersistedNotifications {
  history: NotificationItem[];
  doNotDisturb: boolean;
}

const STORAGE_KEY = 'toolbox.v2.notifications';
const MAX_HISTORY = 50;
const RATE_LIMIT_MS = 1200;

function sanitizePersisted(raw: unknown): PersistedNotifications | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const history: NotificationItem[] = [];
  if (Array.isArray(obj.history)) {
    for (const item of obj.history.slice(0, MAX_HISTORY)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || typeof rec.appId !== 'string' || typeof rec.title !== 'string') {
        continue;
      }
      const rawAction =
        rec.action && typeof rec.action === 'object'
          ? (rec.action as Record<string, unknown>)
          : null;
      const action: NotificationAction | undefined =
        rawAction && typeof rawAction.appId === 'string' && rawAction.appId.trim()
          ? {
              appId: rawAction.appId.trim().slice(0, 64),
              label:
                typeof rawAction.label === 'string' && rawAction.label.trim()
                  ? rawAction.label.trim().slice(0, 40)
                  : undefined,
              launchArgs:
                rawAction.launchArgs && typeof rawAction.launchArgs === 'object'
                  ? (rawAction.launchArgs as Record<string, unknown>)
                  : undefined,
            }
          : undefined;
      history.push({
        id: rec.id,
        appId: rec.appId,
        appName: typeof rec.appName === 'string' ? rec.appName : rec.appId,
        title: rec.title,
        body: typeof rec.body === 'string' ? rec.body : undefined,
        level: rec.level === 'warn' || rec.level === 'error' ? rec.level : 'info',
        priority:
          rec.priority === 'low' || rec.priority === 'high' ? rec.priority : 'normal',
        groupKey: typeof rec.groupKey === 'string' ? rec.groupKey.slice(0, 64) : undefined,
        action,
        createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
        read: Boolean(rec.read),
      });
    }
  }
  return {
    history,
    doNotDisturb: Boolean(obj.doNotDisturb),
  };
}

export class NotificationService {
  readonly store: Store<NotificationState>;
  private readonly persistedStore: Store<PersistedNotifications>;
  private readonly bus: EventBus<KernelEvents>;
  private readonly lastAppPush = new Map<string, number>();
  private appValidator: ((appId: string) => boolean) | null = null;
  private nextId = 1;

  constructor(bus: EventBus<KernelEvents>) {
    this.bus = bus;
    this.persistedStore = createPersistedStore<PersistedNotifications>(
      STORAGE_KEY,
      { history: [], doNotDisturb: false },
      sanitizePersisted,
    );
    const initial = this.persistedStore.getState();
    this.store = createStore<NotificationState>({
      history: initial.history,
      toasts: [],
      doNotDisturb: initial.doNotDisturb,
    });
    this.persistedStore.subscribe(() => {
      const persisted = this.persistedStore.getState();
      this.store.setState((prev) => ({
        history: persisted.history,
        doNotDisturb: persisted.doNotDisturb,
        toasts: persisted.doNotDisturb ? [] : prev.toasts,
      }));
    });
  }

  private syncPersisted(): void {
    const cur = this.store.getState();
    this.persistedStore.setState({
      history: cur.history,
      doNotDisturb: cur.doNotDisturb,
    });
  }

  setAppValidator(validator: ((appId: string) => boolean) | null): void {
    this.appValidator = validator;
  }

  push(input: PushNotificationInput): NotificationItem | null {
    if (this.appValidator && !this.appValidator(input.appId)) {
      return null;
    }
    const now = Date.now();
    if (!input.bypassRateLimit) {
      const prev = this.lastAppPush.get(input.appId) || 0;
      if (now - prev < RATE_LIMIT_MS) return null;
      this.lastAppPush.set(input.appId, now);
    }

    const cleanAction: NotificationAction | undefined =
      input.action && typeof input.action.appId === 'string' && input.action.appId.trim()
        ? {
            appId: input.action.appId.trim().slice(0, 64),
            label: input.action.label ? String(input.action.label).trim().slice(0, 40) : undefined,
            launchArgs: input.action.launchArgs,
          }
        : undefined;

    const item: NotificationItem = {
      id: `notif-${now.toString(36)}-${this.nextId++}`,
      appId: input.appId,
      appName: (input.appName || input.appId).slice(0, 48),
      title: String(input.title || '').slice(0, 120),
      body: input.body ? String(input.body).slice(0, 320) : undefined,
      level: input.level || 'info',
      priority: input.priority === 'low' || input.priority === 'high' ? input.priority : 'normal',
      groupKey: input.groupKey ? String(input.groupKey).trim().slice(0, 64) : undefined,
      action: cleanAction,
      createdAt: now,
      read: false,
    };

    this.store.setState((prev) => ({
      ...prev,
      history: [item, ...prev.history].slice(0, MAX_HISTORY),
      toasts:
        prev.doNotDisturb && item.priority !== 'high'
          ? prev.toasts
          : [item, ...prev.toasts].slice(0, 4),
    }));
    this.syncPersisted();

    this.bus.emit('notification:pushed', {
      id: item.id,
      appId: item.appId,
      title: item.title,
    });
    return item;
  }

  dismissToast(id: string): void {
    this.store.setState((prev) => ({
      ...prev,
      toasts: prev.toasts.filter((t) => t.id !== id),
    }));
  }

  markRead(id: string): void {
    let changed = false;
    this.store.setState((prev) => ({
      ...prev,
      history: prev.history.map((n) => {
        if (n.id === id && !n.read) {
          changed = true;
          return { ...n, read: true };
        }
        return n;
      }),
    }));
    if (changed) this.syncPersisted();
  }

  dismissNotification(id: string): void {
    this.store.setState((prev) => ({
      ...prev,
      history: prev.history.filter((n) => n.id !== id),
      toasts: prev.toasts.filter((t) => t.id !== id),
    }));
    this.syncPersisted();
  }

  markAllRead(): void {
    this.store.setState((prev) => ({
      ...prev,
      history: prev.history.map((n) => (n.read ? n : { ...n, read: true })),
    }));
    this.syncPersisted();
  }

  clearHistory(): void {
    this.store.setState((prev) => ({ ...prev, history: [], toasts: [] }));
    this.syncPersisted();
  }

  /**
   * Policy on app uninstall:
   * - Clear active toasts belonging to or targeting the uninstalled app immediately.
   * - Preserve historical entries (title, body, appName, timestamp), while removing
   *   any action tied to the uninstalled app so clicking history cannot launch it.
   */
  handleAppUninstalled(appId: string): void {
    this.lastAppPush.delete(appId);
    let historyChanged = false;
    this.store.setState((prev) => {
      const nextToasts = prev.toasts.filter(
        (t) => t.appId !== appId && t.action?.appId !== appId,
      );
      const nextHistory = prev.history.map((item) => {
        if ((item.appId === appId || item.action?.appId === appId) && item.action) {
          historyChanged = true;
          const { action: _removed, ...rest } = item;
          return rest;
        }
        return item;
      });
      return {
        ...prev,
        toasts: nextToasts,
        history: nextHistory,
      };
    });
    if (historyChanged) {
      this.syncPersisted();
    }
  }

  setDoNotDisturb(enabled: boolean): void {
    this.store.setState((prev) => ({
      ...prev,
      doNotDisturb: enabled,
      toasts: enabled ? [] : prev.toasts,
    }));
    this.syncPersisted();
  }
}
