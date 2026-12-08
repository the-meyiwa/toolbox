import { useSyncExternalStore } from 'react';
import type { Store } from '@kernel/store';

export function useOptionalStore<T>(store: Store<T> | undefined, fallback: T): T {
  return useSyncExternalStore(
    (onStoreChange) => (store ? store.subscribe(onStoreChange) : () => {}),
    () => (store ? store.getState() : fallback),
    () => (store ? store.getState() : fallback),
  );
}
