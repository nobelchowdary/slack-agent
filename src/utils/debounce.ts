/**
 * Per-thread debounce for decision detection: waits for a thread to go
 * quiet for `waitMs` before running `fn`, so a burst of messages in a
 * fast-moving thread triggers one LLM call instead of one per message.
 */
export class ThreadDebouncer {
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private waitMs: number) {}

  schedule(key: string, fn: () => void | Promise<void>): void {
    const existing = this.timers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      void fn();
    }, this.waitMs);
    this.timers.set(key, timer);
  }

  cancel(key: string): void {
    const existing = this.timers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(key);
    }
  }
}
