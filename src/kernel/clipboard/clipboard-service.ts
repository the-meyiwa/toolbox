import { createStore, type Store } from '../store';

export interface ClipboardHistoryEntry {
  id: string;
  text: string;
  source: string;
  at: number;
}

const DEFAULT_MAX_HISTORY = 30;

export class ClipboardService {
  private memoryFallback = '';
  private seq = 1;
  private maxHistory = DEFAULT_MAX_HISTORY;
  readonly historyStore: Store<ClipboardHistoryEntry[]>;

  constructor() {
    this.historyStore = createStore<ClipboardHistoryEntry[]>([]);
  }

  async readText(): Promise<string> {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const text = await navigator.clipboard.readText();
        this.memoryFallback = text;
        return text;
      } catch {
        return this.memoryFallback;
      }
    }
    return this.memoryFallback;
  }

  async writeText(value: string, source = 'Toolbox'): Promise<void> {
    const text = String(value ?? '');
    this.memoryFallback = text;
    if (text.trim().length > 0) {
      this.recordHistory(text, source);
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        /* keep memory fallback synced when document lacks focus */
      }
    }
  }

  private recordHistory(text: string, source: string): void {
    const entry: ClipboardHistoryEntry = {
      id: `clip-${Date.now().toString(36)}-${this.seq++}`,
      text,
      source,
      at: Date.now(),
    };
    this.historyStore.setState((prev) => {
      const deduped = prev.filter((item) => item.text !== text);
      return [entry, ...deduped].slice(0, this.maxHistory);
    });
  }

  async copyFromHistory(id: string): Promise<boolean> {
    const item = this.historyStore.getState().find((e) => e.id === id);
    if (!item) return false;
    await this.writeText(item.text, item.source);
    return true;
  }

  removeHistoryItem(id: string): void {
    this.historyStore.setState((prev) => prev.filter((e) => e.id !== id));
  }

  clearHistory(): void {
    this.historyStore.setState([]);
  }

  setMaxHistory(limit: number): void {
    const clamped = Math.max(5, Math.min(100, Math.round(limit)));
    this.maxHistory = clamped;
    this.historyStore.setState((prev) => prev.slice(0, clamped));
  }
}
