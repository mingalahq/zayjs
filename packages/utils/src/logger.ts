/**
 * Pluggable structured logger contract for ZayJS packages and plugins.
 * Defaults to standard `console` output with sensitive-key redaction when omitted.
 */
export interface ZayLogger {
  info(message: string, context?: unknown): void;
  warn(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
}

const SENSITIVE_LOG_KEY_PATTERN =
  /(?:secret|password|passwd|token|apikey|api_key|privatekey|private_key|authorization|cookie)/i;

export function redactLogContext(value: unknown, depth = 0): unknown {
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

function getConsole(): ZayLogger | undefined {
  return (globalThis as { console?: ZayLogger }).console;
}

export const zayLogger: ZayLogger = {
  info(message: string, context?: unknown): void {
    const target = getConsole();
    if (context !== undefined) {
      target?.info(message, redactLogContext(context));
    } else {
      target?.info(message);
    }
  },
  warn(message: string, context?: unknown): void {
    const target = getConsole();
    if (context !== undefined) {
      target?.warn(message, redactLogContext(context));
    } else {
      target?.warn(message);
    }
  },
  error(message: string, context?: unknown): void {
    const target = getConsole();
    if (context !== undefined) {
      target?.error(message, redactLogContext(context));
    } else {
      target?.error(message);
    }
  },
};

/**
 * Logs non-fatal failures from non-critical side effects (audit trail notes,
 * compensation cleanups, secondary event emissions) without rethrowing.
 */
export function nonCriticalError(
  scope: string,
  error: unknown,
  logger: ZayLogger = zayLogger,
): void {
  logger.warn(`[${scope}] Failed to complete non-critical operation`, {
    scope,
    error,
  });
}
