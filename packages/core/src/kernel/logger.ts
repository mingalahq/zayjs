import { getErrorMessage } from "@zay/utils";

/**
 * Pluggable structured logger contract for `@zay/core` lifecycle, loaders, and
 * background runners. Defaults to standard `console` output when omitted.
 */
export interface ZayLogger {
  info(message: string, context?: unknown): void;
  warn(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
}

export const zayLogger: ZayLogger = {
  info(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.info(message, context);
    } else {
      console.info(message);
    }
  },
  warn(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.warn(message, context);
    } else {
      console.warn(message);
    }
  },
  error(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.error(message, context);
    } else {
      console.error(message);
    }
  },
};

/**
 * Logs non-fatal failures from non-critical side effects (audit trail notes,
 * compensation cleanups, secondary event emissions) without rethrowing.
 */
export function logNonCriticalError(
  scope: string,
  error: unknown,
  logger: ZayLogger = zayLogger,
): void {
  logger.warn(`[zay:${scope}] Non-critical operation failed`, {
    error: getErrorMessage(error),
  });
}
