import type { EventBus, KernelEvents } from '../event-bus';
import { createStore, type Store } from '../store';

export type ProcessRuntimeStatus = 'initializing' | 'running' | 'suspended' | 'crashed' | 'closing';

export interface ProcessRecord {
  instanceId: string;
  appId: string;
  appName: string;
  appClass: 'system' | 'store' | 'developer' | 'private' | 'community';
  runtimeMode: 'native' | 'sandbox-iframe';
  windowId: string;
  status: ProcessRuntimeStatus;
  startedAt: number;
  lastActivityAt: number;
  rpcCount: number;
  errorMessage?: string;
}

export class ProcessMonitor {
  readonly store: Store<Record<string, ProcessRecord>>;
  private readonly bus: EventBus<KernelEvents>;

  constructor(bus: EventBus<KernelEvents>) {
    this.bus = bus;
    this.store = createStore<Record<string, ProcessRecord>>({});
  }

  register(input: Omit<ProcessRecord, 'startedAt' | 'lastActivityAt' | 'rpcCount'>): ProcessRecord {
    const now = Date.now();
    const record: ProcessRecord = {
      ...input,
      startedAt: now,
      lastActivityAt: now,
      rpcCount: 0,
    };
    this.store.setState((prev) => ({ ...prev, [record.instanceId]: record }));
    this.bus.emit('process:changed', {
      instanceId: record.instanceId,
      appId: record.appId,
      status: record.status,
    });
    return record;
  }

  setStatus(instanceId: string, status: ProcessRuntimeStatus, errorMessage?: string): void {
    const existing = this.store.getState()[instanceId];
    if (!existing) return;
    this.store.setState((prev) => {
      const cur = prev[instanceId];
      if (!cur) return prev;
      return {
        ...prev,
        [instanceId]: {
          ...cur,
          status,
          errorMessage,
          lastActivityAt: Date.now(),
        },
      };
    });
    this.bus.emit('process:changed', {
      instanceId,
      appId: existing.appId,
      status,
    });
  }

  recordRpc(instanceId: string): void {
    this.store.setState((prev) => {
      const cur = prev[instanceId];
      if (!cur) return prev;
      return {
        ...prev,
        [instanceId]: {
          ...cur,
          rpcCount: cur.rpcCount + 1,
          lastActivityAt: Date.now(),
        },
      };
    });
  }

  unregister(instanceId: string): void {
    const existing = this.store.getState()[instanceId];
    if (!existing) return;
    this.store.setState((prev) => {
      const { [instanceId]: _removed, ...rest } = prev;
      return rest;
    });
    this.bus.emit('process:changed', {
      instanceId,
      appId: existing.appId,
      status: 'closed',
    });
  }

  list(): ProcessRecord[] {
    return Object.values(this.store.getState()).sort((a, b) => a.startedAt - b.startedAt);
  }
}
