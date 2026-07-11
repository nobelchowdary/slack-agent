export interface RetryOptions {
  label: string;
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (err: unknown) => boolean;
}

function isRateLimited(err: any): boolean {
  return err?.code === "slack_webapi_platform_error" && err?.data?.error === "ratelimited";
}

function defaultRetryable(err: any): boolean {
  if (isRateLimited(err)) return true;
  if (err?.status === 429 || err?.status === 503) return true;
  if (["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EAI_AGAIN"].includes(err?.code)) return true;
  return false;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries `fn` with exponential backoff + jitter. Honors Slack's
 * `retry-after` header when present (rate-limited responses).
 */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const attempts = opts.attempts ?? 4;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  const maxDelayMs = opts.maxDelayMs ?? 8_000;
  const isRetryable = opts.isRetryable ?? defaultRetryable;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (attempt === attempts || !isRetryable(err)) {
        throw err;
      }
      const retryAfterSec = err?.data?.retry_after ?? err?.retryAfter;
      const delay = retryAfterSec
        ? Number(retryAfterSec) * 1000
        : Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5);
      console.warn(`[retry] ${opts.label} attempt ${attempt}/${attempts} failed, retrying in ${Math.round(delay)}ms`, err?.message ?? err);
      await sleep(delay);
    }
  }
  throw lastErr;
}

/** Runs `fn`, falling back to `fallback()` if it throws or exceeds `timeoutMs`. */
export async function withFallback<T>(
  fn: () => Promise<T>,
  fallback: (err: unknown) => T | Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
  });
  try {
    const result = await Promise.race([fn(), timeout]);
    clearTimeout(timer!);
    return result;
  } catch (err) {
    clearTimeout(timer!);
    return fallback(err);
  }
}
