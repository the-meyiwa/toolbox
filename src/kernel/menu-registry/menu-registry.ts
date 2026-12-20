import { createStore, type Store } from '../store';

export interface AppMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
  checked?: boolean;
}

export interface AppMenuSection {
  id: string;
  label: string;
  items: AppMenuItem[];
}

const MAX_SECTIONS = 6;
const MAX_ITEMS_PER_SECTION = 16;

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeSections(raw: unknown): AppMenuSection[] {
  if (!Array.isArray(raw)) return [];
  const sections: AppMenuSection[] = [];
  const seenSections = new Set<string>();

  for (const secRaw of raw) {
    if (sections.length >= MAX_SECTIONS) break;
    if (!secRaw || typeof secRaw !== 'object') continue;
    const s = secRaw as Record<string, unknown>;
    const id = cleanText(s.id, 40);
    const label = cleanText(s.label, 32);
    if (!id || !label || seenSections.has(id) || !Array.isArray(s.items)) continue;
    seenSections.add(id);

    const items: AppMenuItem[] = [];
    let pendingSeparator = false;
    for (const itemRaw of s.items) {
      if (items.length >= MAX_ITEMS_PER_SECTION) break;
      if (!itemRaw || typeof itemRaw !== 'object') continue;
      const it = itemRaw as Record<string, unknown>;
      const itemId = cleanText(it.id, 64);
      const itemLabel = cleanText(it.label, 48);
      if (!itemLabel && Boolean(it.separator)) {
        pendingSeparator = true;
        continue;
      }
      if (!itemId || !itemLabel) continue;
      const shortcut = typeof it.shortcut === 'string' ? cleanText(it.shortcut, 16) : undefined;
      items.push({
        id: itemId,
        label: itemLabel,
        shortcut: shortcut || undefined,
        disabled: Boolean(it.disabled),
        separator: Boolean(it.separator) || pendingSeparator,
        checked: typeof it.checked === 'boolean' ? it.checked : undefined,
      });
      pendingSeparator = false;
    }

    sections.push({ id, label, items });
  }

  return sections;
}

export class MenuRegistry {
  readonly store: Store<Record<string, AppMenuSection[]>>;
  private readonly handlers = new Map<string, Set<(actionId: string) => void>>();

  constructor() {
    this.store = createStore<Record<string, AppMenuSection[]>>({});
  }

  setMenus(instanceId: string, sections: AppMenuSection[]): void {
    if (!instanceId) return;
    const sanitized = sanitizeSections(sections);
    this.store.setState((prev) => ({
      ...prev,
      [instanceId]: sanitized,
    }));
  }

  getMenus(instanceId: string): AppMenuSection[] {
    return this.store.getState()[instanceId] || [];
  }

  clearMenus(instanceId: string): void {
    this.handlers.delete(instanceId);
    this.store.setState((prev) => {
      if (!(instanceId in prev)) return prev;
      const { [instanceId]: _removed, ...rest } = prev;
      return rest;
    });
  }

  onAction(instanceId: string, handler: (actionId: string) => void): () => void {
    let set = this.handlers.get(instanceId);
    if (!set) {
      set = new Set();
      this.handlers.set(instanceId, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) this.handlers.delete(instanceId);
    };
  }

  invokeAction(instanceId: string, actionId: string): void {
    const set = this.handlers.get(instanceId);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(actionId);
      } catch {
        /* isolate menu handler exceptions */
      }
    }
  }
}
