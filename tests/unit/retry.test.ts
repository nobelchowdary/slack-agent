import { describe, expect, it, vi } from "vitest";
import { withRetry, withFallback } from "../../src/utils/retry.js";

describe("withRetry", () => {
  it("returns the result on first success without retrying", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await withRetry(fn, { label: "test", baseDelayMs: 1 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries retryable errors and eventually succeeds", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ code: "ETIMEDOUT" })
      .mockResolvedValueOnce("recovered");
    const result = await withRetry(fn, { label: "test", baseDelayMs: 1, attempts: 3 });
    expect(result).toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-retryable errors", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(withRetry(fn, { label: "test", baseDelayMs: 1, attempts: 3 })).rejects.toThrow("boom");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("stops after exhausting attempts on a retryable error", async () => {
    const fn = vi.fn().mockRejectedValue({ code: "ECONNRESET" });
    await expect(withRetry(fn, { label: "test", baseDelayMs: 1, attempts: 2 })).rejects.toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("withFallback", () => {
  it("returns fn's result when it succeeds", async () => {
    const result = await withFallback(async () => "primary", () => "fallback", 100);
    expect(result).toBe("primary");
  });

  it("falls back when fn throws", async () => {
    const result = await withFallback(
      async () => {
        throw new Error("llm down");
      },
      () => "fallback",
      100,
    );
    expect(result).toBe("fallback");
  });

  it("falls back when fn exceeds the timeout", async () => {
    const result = await withFallback(
      () => new Promise((resolve) => setTimeout(() => resolve("too slow"), 200)),
      () => "fallback",
      20,
    );
    expect(result).toBe("fallback");
  });
});
