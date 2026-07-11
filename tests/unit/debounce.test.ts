import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ThreadDebouncer } from "../../src/utils/debounce.js";

describe("ThreadDebouncer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs fn once after the wait period", async () => {
    const debouncer = new ThreadDebouncer(1000);
    const fn = vi.fn();
    debouncer.schedule("thread-1", fn);
    vi.advanceTimersByTime(999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("resets the timer on repeated scheduling for the same key (a burst of messages -> one call)", async () => {
    const debouncer = new ThreadDebouncer(1000);
    const fn = vi.fn();
    debouncer.schedule("thread-1", fn);
    vi.advanceTimersByTime(600);
    debouncer.schedule("thread-1", fn);
    vi.advanceTimersByTime(600);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("tracks separate keys independently", async () => {
    const debouncer = new ThreadDebouncer(1000);
    const fnA = vi.fn();
    const fnB = vi.fn();
    debouncer.schedule("thread-a", fnA);
    vi.advanceTimersByTime(500);
    debouncer.schedule("thread-b", fnB);
    vi.advanceTimersByTime(500);
    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnB).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(fnB).toHaveBeenCalledTimes(1);
  });

  it("cancel() prevents a scheduled call", async () => {
    const debouncer = new ThreadDebouncer(1000);
    const fn = vi.fn();
    debouncer.schedule("thread-1", fn);
    debouncer.cancel("thread-1");
    vi.advanceTimersByTime(2000);
    expect(fn).not.toHaveBeenCalled();
  });
});
