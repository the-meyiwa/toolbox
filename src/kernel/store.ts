export type Listener = () => void;

export interface Store<T> {
  getState(): T;
  setState(updater: T | ((prev: T) => T)): void;
  subscribe(listener: Listener): () => void;
  dispose?(): void;
}

export function createStore<T>(initialState: T): Store<T> {
  let state = initialState;
  const listeners = new Set<Listener>();

  return {
    getState() {
      return state;
    },
    setState(updater) {
      const next =
        typeof updater === 'function'
          ? (updater as (prev: T) => T)(state)
          : updater;
      if (Object.is(next, state)) return;
      state = next;
      for (const listener of listeners) {
        try {
          listener();
        } catch (err) {
          console.error('[Store] Listener error:', err);
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    /* ignore storage quota or private mode failures */
  }
}

export function createPersistedStore<T>(
  storageKey: string,
  fallback: T,
  sanitize?: (raw: unknown) => T | null,
): Store<T> {
  let initial = fallback;
  const raw = readStorage(storageKey);
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (sanitize) {
        const validated = sanitize(parsed);
        if (validated !== null) initial = validated;
      } else if (parsed !== null && typeof parsed === 'object') {
        initial = parsed as T;
      }
    } catch {
      initial = fallback;
    }
  }

  const base = createStore<T>(initial);

  let onStorage: ((ev: StorageEvent) => void) | null = null;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    onStorage = (ev: StorageEvent) => {
      if (ev.key !== storageKey || ev.newValue === null) return;
      try {
        const parsed: unknown = JSON.parse(ev.newValue);
        if (sanitize) {
          const validated = sanitize(parsed);
          if (validated !== null) base.setState(validated);
        } else if (parsed !== null && typeof parsed === 'object') {
          base.setState(parsed as T);
        }
      } catch {
        /* ignore malformed cross-tab update */
      }
    };
    window.addEventListener('storage', onStorage);
  }

  return {
    getState: base.getState,
    subscribe: base.subscribe,
    setState(updater) {
      base.setState(updater);
      try {
        writeStorage(storageKey, JSON.stringify(base.getState()));
      } catch {
        /* non-serializable safeguard */
      }
    },
    dispose() {
      if (onStorage && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('storage', onStorage);
        onStorage = null;
      }
    },
  };
}
