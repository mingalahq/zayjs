/** Upper bound for a single Redis command issued on the request path (rate limit, cache, health). */
export const REDIS_COMMAND_TIMEOUT_MS = 2_000;

/**
 * Rejects when `promise` does not settle within `timeoutMs`, so a Redis outage
 * surfaces as an error (letting callers fail open) instead of a hung request.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  operation: string,
  timeoutMs: number = REDIS_COMMAND_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`[@zay/queue-bullmq] Redis ${operation} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
  });

  promise.catch(() => {});

  // Prevent late rejections from the underlying Redis command from becoming unhandledRejection
  // events after the timeout branch wins the race.
  promise.catch(() => {});

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
