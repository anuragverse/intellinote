import { setTimeout as sleep } from 'node:timers/promises';

export class TimeoutError extends Error {
  constructor(message = 'Timed out') {
    super(message);
    this.name = 'TimeoutError';
  }
}

async function attemptOnce(run, timeoutMs, outerSignal) {
  const controller = new AbortController();
  let timer;
  let onAbort;
  const interrupted = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError()), timeoutMs);
    onAbort = () => reject(outerSignal.reason);
    outerSignal?.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([run(controller.signal), interrupted]);
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onAbort);
    controller.abort();
  }
}

/**
 * Retries transient failures with exponential backoff and full jitter.
 *
 * - timeoutMs limits each attempt, budgetMs limits all attempts and waits together.
 * - retryAfterMs(error) lets the caller honour a delay the server asked for. If that delay
 *   does not fit in the remaining budget, the error is thrown now instead of after a wait.
 * - run receives the attempt number, so a caller can change approach after a failure.
 * - signal cancels everything, for example when the browser goes away.
 */
export async function withRetry(
  run,
  {
    attempts = 3,
    timeoutMs = 20_000,
    budgetMs = 45_000,
    baseMs = 500,
    maxDelayMs = 8_000,
    isTransient = () => true,
    retryAfterMs = () => null,
    signal,
    onRetry = () => {},
  } = {},
) {
  const deadline = Date.now() + budgetMs;
  for (let attempt = 1; ; attempt += 1) {
    signal?.throwIfAborted();
    try {
      return await attemptOnce((inner) => run(inner, attempt), Math.min(timeoutMs, deadline - Date.now()), signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      const transient = error instanceof TimeoutError || isTransient(error);
      if (!transient || attempt >= attempts) throw error;

      const backoff = Math.random() * Math.min(maxDelayMs, baseMs * 2 ** (attempt - 1));
      const delay = Math.max(backoff, retryAfterMs(error) ?? 0);
      if (Date.now() + delay >= deadline) throw error;
      onRetry(error, attempt, delay);
      await sleep(delay, undefined, { signal });
    }
  }
}
