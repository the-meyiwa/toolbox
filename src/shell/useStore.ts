import { useRef, useSyncExternalStore } from 'react';
import type { Store } from '@kernel/store';

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/**
 * Subscribes to a narrow derived slice of a Store so components only re-render
 * when the selected slice changes according to `isEqual` (default `Object.is`).
 */
export function useStoreSelector<T, S>(
  store: Store<T>,
  selector: (state: T) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): S {
  const cacheRef = useRef<{ hasValue: boolean; value: S }>({
    hasValue: false,
    value: undefined as S,
  });

  const getSnapshot = () => {
    const next = selector(store.getState());
    if (cacheRef.current.hasValue && isEqual(cacheRef.current.value, next)) {
      return cacheRef.current.value;
    }
    cacheRef.current = { hasValue: true, value: next };
    return next;
  };

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
