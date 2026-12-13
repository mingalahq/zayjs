import { defineModule } from "@zay/module-sdk";
import { describe, expect, it, vi } from "vitest";
import { createZayKernel, KernelLifecycleError } from "#kernel/create-kernel";
import { createTestDbClient } from "../helpers/test-db.js";

describe("Kernel Lifecycle State Machine & Startup Rollback", () => {
  it("transitions created -> running -> stopped, rejects concurrent/duplicate start, and makes shutdown idempotent", async () => {
    const dbClient = await createTestDbClient();
    const kernel = await createZayKernel({}, { dbClient, silentNotifications: true });

    expect(kernel.state).toBe("created");
    await kernel.start();
    expect(kernel.state).toBe("running");

    // Duplicate start is rejected
    await expect(kernel.start()).rejects.toThrow(KernelLifecycleError);

    // Concurrent and repeated shutdown calls are idempotent
    await Promise.all([kernel.shutdown(), kernel.shutdown()]);
    expect(kernel.state).toBe("stopped");
    await expect(kernel.shutdown()).resolves.toBeUndefined();

    // Restarting a stopped kernel is rejected
    await expect(kernel.start()).rejects.toThrow(KernelLifecycleError);
  });

  it("rolls back cron and event worker when a custom module onStart() fails, preserving original error", async () => {
    const dbClient = await createTestDbClient();
    const failingModule = defineModule({
      manifest: {
        name: "failing-boot-mod",
        version: "0.1.0",
        distribution: "private",
      },
      register() {},
      async onStart() {
        throw new Error("module database connection refused");
      },
    });

    const kernel = await createZayKernel(
      { modules: [failingModule] },
      { dbClient, silentNotifications: true },
    );

    const stopWorkerSpy = vi.spyOn(kernel.events, "stopWorker");
    const stopCronSpy = vi.spyOn(kernel.cron, "stopAll");

    await expect(kernel.start()).rejects.toThrow("module database connection refused");
    expect(kernel.state).toBe("failed");
    expect(stopWorkerSpy).toHaveBeenCalledTimes(1);
    expect(stopCronSpy).toHaveBeenCalledTimes(1);

    // Failed kernel cannot be restarted, but can still be shut down cleanly
    await expect(kernel.start()).rejects.toThrow(KernelLifecycleError);
    await kernel.shutdown();
    expect(kernel.state).toBe("stopped");
  });

  it("tears down already-started modules on partial startup failure without duplicate onShutdown calls", async () => {
    const dbClient = await createTestDbClient();
    const shutdownLog: string[] = [];

    const modA = defineModule({
      manifest: { name: "partial-a", version: "1.0.0", distribution: "private" },
      register(ctx) {
        ctx.services.register("partial-a.svc", { ready: true });
      },
      onStart() {},
      onShutdown() {
        shutdownLog.push("a");
      },
    });

    const modB = defineModule({
      manifest: {
        name: "partial-b",
        version: "1.0.0",
        distribution: "private",
        dependencies: ["partial-a"],
      },
      register(ctx) {
        ctx.services.register("partial-b.svc", { ready: true });
      },
      onStart() {
        throw new Error("partial-b startup exploded");
      },
      onShutdown() {
        shutdownLog.push("b");
      },
    });

    const kernel = await createZayKernel(
      { modules: [modA, modB] },
      { dbClient, silentNotifications: true },
    );

    expect(kernel.moduleServices.has("partial-a.svc")).toBe(true);
    expect(kernel.moduleServices.has("partial-b.svc")).toBe(true);

    await expect(kernel.start()).rejects.toThrow("partial-b startup exploded");
    expect(kernel.state).toBe("failed");
    expect(shutdownLog).toEqual(["b", "a"]);
    expect(kernel.moduleServices.has("partial-a.svc")).toBe(false);
    expect(kernel.moduleServices.has("partial-b.svc")).toBe(false);

    // Calling kernel.shutdown() afterward must not trigger duplicate onShutdown callbacks
    await kernel.shutdown();
    expect(kernel.state).toBe("stopped");
    expect(shutdownLog).toEqual(["b", "a"]);
  });

  it("coordinates concurrent kernel.start() and kernel.shutdown() deterministically", async () => {
    const dbClient = await createTestDbClient();

    let resolveModAStart!: () => void;
    let notifyModAEntered!: () => void;
    const modAEntered = new Promise<void>((resolve) => {
      notifyModAEntered = resolve;
    });
    const modAStartGate = new Promise<void>((resolve) => {
      resolveModAStart = resolve;
    });

    const modBStartSpy = vi.fn();
    const modAShutdownSpy = vi.fn();
    const bootedSpy = vi.fn();

    const modA = defineModule({
      manifest: { name: "race-a", version: "1.0.0", distribution: "private" },
      register() {},
      async onStart() {
        notifyModAEntered();
        await modAStartGate;
      },
      onShutdown() {
        modAShutdownSpy();
      },
    });

    const modB = defineModule({
      manifest: {
        name: "race-b",
        version: "1.0.0",
        distribution: "private",
        dependencies: ["race-a"],
      },
      register() {},
      onStart() {
        modBStartSpy();
      },
    });

    const kernel = await createZayKernel(
      { modules: [modA, modB] },
      { dbClient, silentNotifications: true },
    );

    kernel.events.subscribe("kernel.booted", bootedSpy);

    const startOp = kernel.start();

    await modAEntered;
    expect(kernel.state).toBe("starting");

    const shutdownOp = kernel.shutdown();

    resolveModAStart();

    await expect(startOp).rejects.toThrow();
    await expect(shutdownOp).resolves.toBeUndefined();

    expect(kernel.state).toBe("stopped");
    expect(modBStartSpy).not.toHaveBeenCalled();
    expect(modAShutdownSpy).toHaveBeenCalledTimes(1);
    expect(bootedSpy).not.toHaveBeenCalled();
  });
});
