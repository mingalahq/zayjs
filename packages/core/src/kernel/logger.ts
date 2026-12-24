import { getDiagnosticMessage } from "./diagnostics.js";

/**
 * Pluggable structured logger contract for `@zay/core` lifecycle, loaders, and
 * background runners. Defaults to standard `console` output when omitted.
 */
export interface ZayLogger {
  info(message: string, context?: unknown): void;
  warn(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
}

const SENSITIVE_LOG_KEY_PATTERN =
  /(?:secret|password|passwd|token|apikey|api_key|privatekey|private_key|authorization|cookie)/i;

function redactLogContext(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (value instanceof Error) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactLogContext(item, depth + 1));
  }

  const out: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_LOG_KEY_PATTERN.test(key)
      ? "[REDACTED]"
      : redactLogContext(val, depth + 1);
  }

  return out;
}

export const zayLogger: ZayLogger = {
  info(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.info(message, redactLogContext(context));
    } else {
      console.info(message);
    }
  },
  warn(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.warn(message, redactLogContext(context));
    } else {
      console.warn(message);
    }
  },
  error(message: string, context?: unknown): void {
    if (context !== undefined) {
      console.error(message, redactLogContext(context));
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
    error: getDiagnosticMessage(error),
  });
}
