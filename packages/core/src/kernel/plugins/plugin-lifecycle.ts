import { getDiagnosticMessage } from "../diagnostics.js";
import type { ExtensionResourceLedger } from "../lifecycle.js";
import type { ZayLogger } from "../logger.js";
import type { ActivePluginRecord, LoadedPluginSummary, PluginLoaderDeps } from "./types.js";

export interface TeardownPluginOptions {
  context: "rollback" | "teardown";
  invokeTeardown?: boolean;
}

/**
 * Invokes a plugin's `teardown()` hook at most once per lifecycle attempt.
 */
export async function invokePluginTeardownOnce(
  record: ActivePluginRecord,
  context: "rollback" | "teardown",
  logger: ZayLogger,
): Promise<string | undefined> {
  if (record.teardownInvoked) {
    return undefined;
  }

  record.teardownInvoked = true;

  if (!record.plugin.teardown) {
    return undefined;
  }

  try {
    await record.plugin.teardown();

    return undefined;
  } catch (err) {
    const errorMessage = getDiagnosticMessage(err);

    if (context === "rollback") {
      logger.warn(
        `[zay:plugin] Failed to tear down plugin "${record.plugin.name}" during rollback`,
        { error: errorMessage },
      );
    }

    return `${record.plugin.name}: ${errorMessage}`;
  }
}

async function rollbackPluginLedger(
  pluginName: string,
  ledger: ExtensionResourceLedger,
  logger: ZayLogger,
): Promise<void> {
  const failures = await ledger.rollbackAll();

  for (const failure of failures) {
    logger.warn(`[zay:plugin] Rollback failed for "${pluginName}" (${failure.label})`, {
      error: getDiagnosticMessage(failure.error),
    });
  }
}

/**
 * Tears down a single plugin record: optionally invokes `teardown()` once,
 * unwinds all registered resources via its `ExtensionResourceLedger` in LIFO order,
 * and removes it from `loaded` and `summaries`.
 */
export async function teardownPluginRecord(
  record: ActivePluginRecord,
  loaded: Map<string, ActivePluginRecord>,
  summaries: LoadedPluginSummary[],
  deps: Pick<PluginLoaderDeps, "lifecycleTracker">,
  logger: ZayLogger,
  options: TeardownPluginOptions,
): Promise<string | undefined> {
  let teardownError: string | undefined;

  if (options.invokeTeardown !== false) {
    teardownError = await invokePluginTeardownOnce(record, options.context, logger);
  }

  const pluginName = record.plugin.name;

  await rollbackPluginLedger(pluginName, record.ledger, logger);
  deps.lifecycleTracker?.setPhase(pluginName, "plugin", "shutdown");
  loaded.delete(pluginName);

  const summaryIndex = summaries.findIndex((s) => s.name === pluginName);

  if (summaryIndex >= 0) {
    summaries.splice(summaryIndex, 1);
  }

  return teardownError;
}

/**
 * Tears down all loaded plugins in reverse registration order (LIFO).
 * Aggregates any teardown errors and throws a combined error if any occurred.
 */
export async function teardownAllPlugins(
  loaded: Map<string, ActivePluginRecord>,
  summaries: LoadedPluginSummary[],
  deps: Pick<PluginLoaderDeps, "lifecycleTracker">,
  logger: ZayLogger,
): Promise<void> {
  const records = Array.from(loaded.values()).reverse();
  const errors: string[] = [];

  for (const record of records) {
    const teardownError = await teardownPluginRecord(record, loaded, summaries, deps, logger, {
      context: "teardown",
    });

    if (teardownError) {
      errors.push(teardownError);
    }
  }

  summaries.length = 0;

  if (errors.length > 0) {
    throw new Error(`Plugin teardown errors: ${errors.join("; ")}`);
  }
}
