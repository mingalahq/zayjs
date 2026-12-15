export interface QueueLogger {
  info(message: string, context?: unknown): void;
  warn(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
}

export const defaultQueueLogger: QueueLogger = {
  info(message, context) {
    if (context !== undefined) {
      console.info(message, context);
    } else {
      console.info(message);
    }
  },
  warn(message, context) {
    if (context !== undefined) {
      console.warn(message, context);
    } else {
      console.warn(message);
    }
  },
  error(message, context) {
    if (context !== undefined) {
      console.error(message, context);
    } else {
      console.error(message);
    }
  },
};
