/** Minimal subset of `http.Server` required to stop accepting and drain connections. */
export interface ShutdownServer {
  close(callback?: (error?: Error) => void): unknown;
  closeIdleConnections?(): void;
  closeAllConnections?(): void;
}

export interface ShutdownLogger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface ShutdownHandlerOptions {
  server: ShutdownServer;
  /** Stops cron, workers, plugins, and modules (`kernel.shutdown`). */
  stopKernel: () => Promise<void>;
  /** Closes the PostgreSQL pool. Runs only after the kernel has stopped. */
  closeDatabase: () => Promise<void>;
  exit: (exitCode: number) => void;
  logger?: ShutdownLogger;
  /** Max time to wait for in-flight requests before closing their connections. */
  drainTimeoutMs?: number;
  /** Hard limit for the whole shutdown sequence before the process is force-exited. */
  forceExitTimeoutMs?: number;
}

export type ShutdownHandler = (reason: string, exitCode?: number) => Promise<void>;

const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;
const DEFAULT_FORCE_EXIT_TIMEOUT_MS = 25_000;

/**
 * Creates the graceful shutdown routine shared by signal, server-error, and fatal-error paths.
 *
 * Order: stop accepting connections and drain in-flight requests, stop the kernel,
 * then close the database pool, so no request loses its pool mid-transaction.
 * A second call while shutting down force-exits immediately.
 */
export function createShutdownHandler(options: ShutdownHandlerOptions): ShutdownHandler {
  const logger: ShutdownLogger = options.logger ?? {
    info: (message) => console.info(message),
    error: (message, error) => console.error(message, error),
  };
  const drainTimeoutMs = options.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
  const forceExitTimeoutMs = options.forceExitTimeoutMs ?? DEFAULT_FORCE_EXIT_TIMEOUT_MS;
  let isShuttingDown = false;

  function waitForServerToClose(): Promise<void> {
    return new Promise<void>((resolve) => {
      let isSettled = false;
      const finish = (): void => {
        if (isSettled) {
          return;
        }

        isSettled = true;
        clearTimeout(drainTimer);
        resolve();
      };

      const drainTimer = setTimeout(() => {
        logger.error(
          `[zay:server] Drain timed out after ${drainTimeoutMs}ms; closing connections.`,
        );
        options.server.closeAllConnections?.();
        finish();
      }, drainTimeoutMs);

      options.server.close((error) => {
        if (error) {
          // Server was not listening (for example a failed listen); nothing to drain.
          logger.info(`[zay:server] HTTP server already stopped: ${error.message}`);
        }

        finish();
      });
      options.server.closeIdleConnections?.();
    });
  }

  return async (reason, requestedExitCode = 0) => {
    if (isShuttingDown) {
      logger.error(`[zay:server] Received "${reason}" during shutdown; forcing exit.`);
      options.exit(1);

      return;
    }

    isShuttingDown = true;

    logger.info(`[zay:server] Shutting down (${reason})...`);
    let exitCode = requestedExitCode;

    const forceExitTimer = setTimeout(() => {
      logger.error(`[zay:server] Shutdown exceeded ${forceExitTimeoutMs}ms; forcing exit.`);
      options.exit(1);
    }, forceExitTimeoutMs);
    forceExitTimer.unref();

    await waitForServerToClose();

    try {
      await options.stopKernel();
    } catch (error) {
      exitCode = 1;
      logger.error("[zay:server] Error while stopping the kernel:", error);
    }

    try {
      await options.closeDatabase();
    } catch (error) {
      exitCode = 1;
      logger.error("[zay:server] Error while closing the database:", error);
    }

    clearTimeout(forceExitTimer);
    options.exit(exitCode);
  };
}
