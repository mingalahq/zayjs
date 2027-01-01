export interface QueueLogger {
  info(message: string, context?: unknown): void;
  warn(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
}

const SENSITIVE_LOG_KEY_PATTERN =
  /(?:secret|password|passwd|token|apikey|api_key|privatekey|private_key|authorization|cookie)/i;

export function redactQueueLogContext(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (value instanceof Error) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactQueueLogContext(item, depth + 1));
  }

  const out: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_LOG_KEY_PATTERN.test(key)
      ? "[REDACTED]"
      : redactQueueLogContext(val, depth + 1);
  }

  return out;
}

export const defaultQueueLogger: QueueLogger = {
  info(message, context) {
    if (context !== undefined) {
      console.info(message, redactQueueLogContext(context));
    } else {
      console.info(message);
    }
  },
  warn(message, context) {
    if (context !== undefined) {
      console.warn(message, redactQueueLogContext(context));
    } else {
      console.warn(message);
    }
  },
  error(message, context) {
    if (context !== undefined) {
      console.error(message, redactQueueLogContext(context));
    } else {
      console.error(message);
    }
  },
};
