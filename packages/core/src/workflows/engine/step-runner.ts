import { WorkflowStepTimeoutError } from "@zay/types";
import { zayLogger } from "#kernel/logger";

export function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function invokeWithTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  stepName: string,
  timeoutMs?: number,
  onLateResolution?: (value: T) => void | Promise<void>,
): Promise<T> {
  const controller = new AbortController();

  if (!timeoutMs || timeoutMs <= 0) {
    return await fn(controller.signal);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const stepPromise = fn(controller.signal);
  stepPromise.then(
    (value) => {
      if (timedOut && onLateResolution) {
        void (async () => {
          try {
            await onLateResolution(value);
          } catch (err) {
            zayLogger.error(
              `[zay:workflow] Late-resolution compensation failed for timed-out step "${stepName}":`,
              err,
            );
          }
        })();
      }
    },
    () => {
      // Rejection after timeout is expected when the operation honors AbortSignal.
    },
  );

  try {
    return await Promise.race([
      stepPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new WorkflowStepTimeoutError(stepName, timeoutMs));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
