import { ProviderError } from "./provider";

export interface RetryOptions {
  attempts: number;
  /** Upper bound of the first wait in ms; doubles each attempt up to maxMs (full jitter). */
  baseMs: number;
  maxMs: number;
  signal: AbortSignal;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions): Promise<T> {
  const sleep = o.sleep ?? abortableSleep;
  for (let attempt = 1; ; attempt++) {
    o.signal.throwIfAborted();
    try {
      return await fn();
    } catch (e) {
      const retryable = e instanceof ProviderError && e.kind === "retryable";
      if (!retryable || attempt >= o.attempts) throw e;
      await sleep(Math.random() * Math.min(o.maxMs, o.baseMs * 2 ** (attempt - 1)), o.signal);
    }
  }
}
