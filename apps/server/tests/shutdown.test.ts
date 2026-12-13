import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShutdownHandler, type ShutdownServer } from "../src/shutdown.js";

function createFixture(overrides: { closeError?: Error; hangServerClose?: boolean } = {}) {
  const calls: string[] = [];
  const exitCodes: number[] = [];
  const errors: string[] = [];

  const server: ShutdownServer = {
    close(callback) {
      calls.push("server.close");

      if (!overrides.hangServerClose) {
        callback?.(overrides.closeError);
      }
    },
    closeIdleConnections() {
      calls.push("server.closeIdleConnections");
    },
    closeAllConnections() {
      calls.push("server.closeAllConnections");
    },
  };

  return { calls, exitCodes, errors, server };
}

describe("createShutdownHandler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("drains the server, then stops the kernel, then closes the database, then exits 0", async () => {
    const { calls, exitCodes, errors, server } = createFixture();
    const shutdown = createShutdownHandler({
      server,
      stopKernel: async () => {
        calls.push("kernel.stop");
      },
      closeDatabase: async () => {
        calls.push("db.close");
      },
      exit: (code) => exitCodes.push(code),
      logger: { info: () => {}, error: (message) => errors.push(message) },
    });

    await shutdown("SIGTERM");

    expect(calls).toEqual([
      "server.close",
      "server.closeIdleConnections",
      "kernel.stop",
      "db.close",
    ]);
    expect(exitCodes).toEqual([0]);
    expect(errors).toEqual([]);
  });

  it("still closes the database and exits 1 when the kernel fails to stop", async () => {
    const { calls, exitCodes, server } = createFixture();
    const shutdown = createShutdownHandler({
      server,
      stopKernel: async () => {
        throw new Error("kernel boom");
      },
      closeDatabase: async () => {
        calls.push("db.close");
      },
      exit: (code) => exitCodes.push(code),
      logger: { info: () => {}, error: () => {} },
    });

    await shutdown("SIGINT");

    expect(calls).toContain("db.close");
    expect(exitCodes).toEqual([1]);
  });

  it("preserves a requested failure exit code and tolerates a server that was not listening", async () => {
    const { exitCodes, server } = createFixture({ closeError: new Error("not running") });
    const shutdown = createShutdownHandler({
      server,
      stopKernel: async () => {},
      closeDatabase: async () => {},
      exit: (code) => exitCodes.push(code),
      logger: { info: () => {}, error: () => {} },
    });

    await shutdown("server error", 1);

    expect(exitCodes).toEqual([1]);
  });

  it("closes remaining connections when draining exceeds the drain timeout", async () => {
    const { calls, exitCodes, server } = createFixture({ hangServerClose: true });
    const shutdown = createShutdownHandler({
      server,
      stopKernel: async () => {
        calls.push("kernel.stop");
      },
      closeDatabase: async () => {},
      exit: (code) => exitCodes.push(code),
      drainTimeoutMs: 1_000,
      logger: { info: () => {}, error: () => {} },
    });

    const pending = shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(1_000);
    await pending;

    expect(calls).toEqual([
      "server.close",
      "server.closeIdleConnections",
      "server.closeAllConnections",
      "kernel.stop",
    ]);
    expect(exitCodes).toEqual([0]);
  });

  it("force-exits when a second signal arrives or the whole sequence hangs", async () => {
    const { exitCodes, server } = createFixture();
    const shutdown = createShutdownHandler({
      server,
      stopKernel: () => new Promise<void>(() => {}),
      closeDatabase: async () => {},
      exit: (code) => exitCodes.push(code),
      forceExitTimeoutMs: 5_000,
      logger: { info: () => {}, error: () => {} },
    });

    void shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(0);
    await shutdown("SIGTERM");
    expect(exitCodes).toEqual([1]);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(exitCodes).toEqual([1, 1]);
  });
});
