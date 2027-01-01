import { zayLogger } from "@zay/core";

/** Minimal subset of `http.Server` required to stop accepting and drain connections. */
export interface ShutdownServer {
  close(callback?: (error?: Error) => void): unknown;
  closeIdleConnections?(): void;
  closeAllConnections?(): void;
}

export interface ShutdownLogger {
  info(message: string, context?: unknown): void;
  error(message: string, context?: unknown): void;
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
  const logger: ShutdownLogger = options.logger ?? zayLogger;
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
        logger.error("[Server] Failed to drain HTTP connections before timeout", {
          drainTimeoutMs,
        });
        options.server.closeAllConnections?.();
        finish();
      }, drainTimeoutMs);

      options.server.close((error) => {
        if (error) {
          // Server was not listening (for example a failed listen); nothing to drain.
          logger.info("[Server] HTTP server already stopped", { error });
        }

        finish();
      });
      options.server.closeIdleConnections?.();
    });
  }

  return async (reason, requestedExitCode = 0) => {
    if (isShuttingDown) {
      logger.error("[Server] Received shutdown signal while already shutting down; forcing exit", {
        reason,
      });
      options.exit(1);

      return;
    }

    isShuttingDown = true;

    logger.info("[Server] Shutting down server", { reason });
    let exitCode = requestedExitCode;

    const forceExitTimer = setTimeout(() => {
      logger.error("[Server] Shutdown exceeded timeout; forcing exit", {
        forceExitTimeoutMs,
      });
      options.exit(1);
    }, forceExitTimeoutMs);
    forceExitTimer.unref();

    await waitForServerToClose();

    try {
      await options.stopKernel();
    } catch (error) {
      exitCode = 1;
      logger.error("[Server] Failed to stop kernel during shutdown", { error });
    }

    try {
      await options.closeDatabase();
    } catch (error) {
      exitCode = 1;
      logger.error("[Server] Failed to close database during shutdown", { error });
    }

    clearTimeout(forceExitTimer);
    options.exit(exitCode);
  };
}
