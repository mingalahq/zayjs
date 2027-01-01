import type { ZayLogger } from "../logger.js";
import type { ActiveModuleRecord, ModuleLifecycleStatus, ModuleLoaderDeps } from "./types.js";

interface ShutdownOnceOptions {
  reason: string;
  targetStatus?: Extract<ModuleLifecycleStatus, "stopped" | "failed">;
}

/**
 * Invokes a module's `onShutdown()` hook at most once per lifecycle attempt,
 * advancing its lifecycle status cleanly to `stopped` or `failed`.
 */
export async function invokeModuleShutdownOnce(
  rec: ActiveModuleRecord,
  logger: ZayLogger,
  options: ShutdownOnceOptions,
): Promise<void> {
  if (rec.shutdownInvoked) {
    return;
  }

  rec.shutdownInvoked = true;
  rec.status = "stopping";

  const moduleName = rec.module.manifest.name;

  try {
    await rec.module.onShutdown?.(rec.ctx);
  } catch (error) {
    logger.warn("[Module] Failed to shut down module", {
      moduleName,
      reason: options.reason,
      error,
    });
  } finally {
    rec.status = options.targetStatus ?? "stopped";
  }
}

/**
 * Tears down a single loaded module: invokes `onShutdown()` at most once,
 * unwinds all registered resources via its `ExtensionResourceLedger` in LIFO order,
 * and removes it from `loaded`.
 */
export async function teardownModuleRecord(
  name: string,
  loaded: Map<string, ActiveModuleRecord>,
  deps: Pick<ModuleLoaderDeps, "lifecycleTracker" | "moduleRegistry">,
  logger: ZayLogger,
): Promise<void> {
  const rec = loaded.get(name);

  if (!rec) {
    return;
  }

  await invokeModuleShutdownOnce(rec, logger, {
    reason: "teardown",
    targetStatus: rec.status === "failed" ? "failed" : "stopped",
  });

  const failures = await rec.ledger.rollbackAll();

  for (const failure of failures) {
    logger.warn("[Module] Failed to roll back module resource", {
      moduleName: name,
      resource: failure.label,
      error: failure.error,
    });
  }

  deps.moduleRegistry.unregister(name);
  deps.lifecycleTracker?.setPhase(name, "module", "shutdown");
  loaded.delete(name);
}

/**
 * Starts all loaded modules in dependency order. If any module's `onStart()` throws,
 * shuts down the failing module and all previously started modules in LIFO order
 * (each at most once) before rethrowing the original error.
 */
export async function startAllModules(
  loaded: Map<string, ActiveModuleRecord>,
  deps: Pick<ModuleLoaderDeps, "lifecycleTracker">,
  logger: ZayLogger,
  options?: { shouldAbort?: () => boolean },
): Promise<void> {
  const startedRecords: ActiveModuleRecord[] = [];

  for (const rec of loaded.values()) {
    if (options?.shouldAbort?.()) {
      for (const prior of [...startedRecords].reverse()) {
        await invokeModuleShutdownOnce(prior, logger, {
          reason: "startup aborted",
          targetStatus: "stopped",
        });
      }

      throw new Error("Module startup aborted because shutdown was requested");
    }

    if (rec.status === "started") {
      continue;
    }

    const moduleName = rec.module.manifest.name;

    rec.status = "starting";
    deps.lifecycleTracker?.setPhase(moduleName, "module", "initialize");

    try {
      await rec.module.onStart?.(rec.ctx);
      rec.status = "started";
      deps.lifecycleTracker?.setPhase(moduleName, "module", "ready");
      startedRecords.push(rec);
    } catch (err) {
      await invokeModuleShutdownOnce(rec, logger, {
        reason: "start error",
        targetStatus: "failed",
      });

      for (const prior of [...startedRecords].reverse()) {
        await invokeModuleShutdownOnce(prior, logger, {
          reason: "startup rollback",
          targetStatus: "stopped",
        });
      }

      throw err;
    }
  }
}

export async function healthCheckModules(loaded: Map<string, ActiveModuleRecord>): Promise<void> {
  for (const rec of loaded.values()) {
    await rec.module.onHealthCheck?.(rec.ctx);
  }
}

export async function teardownAllModules(
  loaded: Map<string, ActiveModuleRecord>,
  deps: Pick<ModuleLoaderDeps, "lifecycleTracker" | "moduleRegistry">,
  logger: ZayLogger,
): Promise<void> {
  const names = Array.from(loaded.keys()).reverse();

  for (const name of names) {
    await teardownModuleRecord(name, loaded, deps, logger);
  }
}
