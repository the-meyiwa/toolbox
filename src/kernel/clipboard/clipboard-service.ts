export class ClipboardService {
  private memoryFallback = '';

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

  async writeText(value: string): Promise<void> {
    const text = String(value ?? '');
    this.memoryFallback = text;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        /* keep memory fallback synced when document lacks focus */
      }
    }
  }
}
