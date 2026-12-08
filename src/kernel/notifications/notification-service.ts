import type { EventBus, KernelEvents } from '../event-bus';
import { createStore, type Store } from '../store';

export interface NotificationItem {
  id: string;
  appId: string;
  appName: string;
  title: string;
  body?: string;
  level: 'info' | 'warn' | 'error';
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
  bypassRateLimit?: boolean;
}

const MAX_HISTORY = 50;
const RATE_LIMIT_MS = 1200;

export class NotificationService {
  readonly store: Store<NotificationState>;
  private readonly bus: EventBus<KernelEvents>;
  private readonly lastAppPush = new Map<string, number>();
  private nextId = 1;

  constructor(bus: EventBus<KernelEvents>) {
    this.bus = bus;
    this.store = createStore<NotificationState>({
      history: [],
      toasts: [],
      doNotDisturb: false,
    });
  }

  push(input: PushNotificationInput): NotificationItem | null {
    const now = Date.now();
    if (!input.bypassRateLimit) {
      const prev = this.lastAppPush.get(input.appId) || 0;
      if (now - prev < RATE_LIMIT_MS) return null;
      this.lastAppPush.set(input.appId, now);
    }

    const item: NotificationItem = {
      id: `notif-${this.nextId++}`,
      appId: input.appId,
      appName: (input.appName || input.appId).slice(0, 48),
      title: String(input.title || '').slice(0, 120),
      body: input.body ? String(input.body).slice(0, 320) : undefined,
      level: input.level || 'info',
      createdAt: now,
      read: false,
    };

    this.store.setState((prev) => ({
      ...prev,
      history: [item, ...prev.history].slice(0, MAX_HISTORY),
      toasts: prev.doNotDisturb ? prev.toasts : [item, ...prev.toasts].slice(0, 4),
    }));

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

  markAllRead(): void {
    this.store.setState((prev) => ({
      ...prev,
      history: prev.history.map((n) => (n.read ? n : { ...n, read: true })),
    }));
  }

  clearHistory(): void {
    this.store.setState((prev) => ({ ...prev, history: [], toasts: [] }));
  }

  setDoNotDisturb(enabled: boolean): void {
    this.store.setState((prev) => ({
      ...prev,
      doNotDisturb: enabled,
      toasts: enabled ? [] : prev.toasts,
    }));
  }
}
