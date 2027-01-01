import type { LoadedModuleSummary, ProviderKind, ZayConfig } from "@zay/module-sdk";
import {
  createAdminAuth,
  createCustomerAuth,
  createPasswordResetNotifier,
} from "#auth/better-auth";
import { createKernelMetaAdminRouter } from "#modules/platform/kernel-meta-routes";
import { registerProductSearchSubscribers } from "#modules/product/search-sync";
import { createKernelContainer } from "./container.js";
import { getDiagnosticMessage } from "./diagnostics.js";
import { ExtensionLifecycleTracker } from "./lifecycle.js";
import { zayLogger } from "./logger.js";
import { ModuleLoader } from "./module-loader.js";
import { PluginLoader } from "./plugins/plugin-loader.js";
import type { LoadedPluginSummary } from "./plugins/types.js";
import { registerRemoteQueryAdapters } from "./remote-query-bootstrap.js";
import { createKernelApps } from "./router-bootstrap.js";
import type { KernelState, ZayKernel, ZayKernelInternals, ZayKernelOptions } from "./types.js";
import { ZAY_KERNEL_VERSION } from "./version.js";

function getKernelStartRejectionMessage(state: Exclude<KernelState, "created">): string {
  if (state === "starting") {
    return "Kernel startup is already in progress";
  }

  if (state === "running") {
    return "Kernel is already running";
  }

  return "Cannot restart a stopped or failed kernel; create a new kernel instance";
}

export class KernelLifecycleError extends Error {
  readonly currentState: KernelState;
  readonly attemptedAction: "start" | "shutdown";

  constructor(currentState: KernelState, attemptedAction: "start" | "shutdown", message: string) {
    super(`[zay:kernel] ${message} (state="${currentState}")`);
    this.name = "KernelLifecycleError";
    this.currentState = currentState;
    this.attemptedAction = attemptedAction;
  }
}

const kernelInternalsMap = new WeakMap<ZayKernel, ZayKernelInternals>();

/**
 * @internal Access framework-internal kernel handles (repositories, Better Auth instances,
 * module registry, table map). Exported only from `@zay/core/internal` for framework tests.
 */
export function getKernelInternals(kernel: ZayKernel): ZayKernelInternals {
  const proto = Object.getPrototypeOf(kernel) as ZayKernel | null;
  const internals =
    kernelInternalsMap.get(kernel) ?? (proto ? kernelInternalsMap.get(proto) : undefined);

  if (!internals) {
    throw new Error("[zay:kernel] Internal handles are not attached to this kernel instance.");
  }

  return internals;
}

export async function createZayKernel(
  config: ZayConfig = {},
  options: ZayKernelOptions,
): Promise<ZayKernel> {
  if (!options?.dbClient) {
    throw new Error(
      "[zay:core] createZayKernel requires options.dbClient (PostgreSQL connection).",
    );
  }

  const logger = options.logger ?? zayLogger;

  const container = createKernelContainer(config, {
    dbClient: options.dbClient,
    linkStore: options.linkStore,
    rbacRepo: options.rbacRepo,
    silentNotifications: options.silentNotifications,
    webhookFetcher: options.webhookFetcher,
    workerMode: options.workerMode,
    outboxQueueAdapter: options.outboxQueueAdapter,
    cronAdapter: options.cronAdapter,
    rateLimitStore: options.rateLimitStore,
    cacheStore: options.cacheStore,
  });

  registerRemoteQueryAdapters(container.remoteQuery, container.modules, options.dbClient.db);

  const adminAuth = createAdminAuth({
    dbClient: options.dbClient,
    baseUrl: options.authBaseUrl,
    trustedOrigins: config.server?.corsOrigins,
    onSendResetPassword:
      options.onSendResetPassword?.admin ??
      createPasswordResetNotifier(container.providers, "admin", { logger }),
  });

  const customerAuth = createCustomerAuth({
    dbClient: options.dbClient,
    baseUrl: options.authBaseUrl,
    trustedOrigins: config.server?.corsOrigins,
    onSendResetPassword:
      options.onSendResetPassword?.storefront ??
      createPasswordResetNotifier(container.providers, "storefront", { logger }),
  });

  const { app, storeApp, adminApp } = createKernelApps({
    config,
    container,
    adminAuth,
    customerAuth,
    dbClient: options.dbClient,
    authMiddleware: options.authMiddleware,
  });

  const lifecycleTracker = new ExtensionLifecycleTracker();

  const loader = new PluginLoader({
    coreVersion: ZAY_KERNEL_VERSION,
    storeApp,
    adminApp,
    providers: container.providers,
    workflows: container.workflows,
    events: container.events,
    cron: container.cron,
    rbac: container.rbac,
    linkRegistry: container.linkRegistry,
    remoteQuery: container.remoteQuery,
    mergedTables: container.tables,
    publicPluginConfig: container.publicPluginConfig,
    lifecycleTracker,
    registerRuntimeAdapters: (adapters) => {
      if (adapters.outboxQueue) {
        container.events.setQueueAdapter(adapters.outboxQueue);
      }

      if (adapters.cronAdapter) {
        container.cron.setAdapter(adapters.cronAdapter);
      }

      if (adapters.rateLimitStore) {
        container.rateLimitStore = adapters.rateLimitStore;
      }

      if (adapters.cacheStore) {
        container.cacheStore = adapters.cacheStore;
      }

      if (adapters.mode) {
        container.queueMode = adapters.mode;
      }

      if (adapters.healthCheck) {
        container.runtimeHealthChecks.push(adapters.healthCheck);
      }

      if (adapters.shutdown) {
        container.runtimeShutdownHooks.push(adapters.shutdown);
      }
    },
    logger,
  });

  registerProductSearchSubscribers(
    container.events,
    container.modules.product,
    container.providers,
  );

  let loadedPlugins: LoadedPluginSummary[] = [];
  let loadedModules: LoadedModuleSummary[] = [];

  const cleanupPartialBoot = async (): Promise<void> => {
    try {
      await moduleLoader.teardownAll();
    } catch (error) {
      logger.warn("[Kernel] Failed to tear down modules during partial boot cleanup", { error });
    }

    for (const hook of [...container.runtimeShutdownHooks].reverse()) {
      try {
        await hook();
      } catch (error) {
        logger.warn("[Kernel] Failed to run shutdown hook during partial boot cleanup", { error });
      }
    }

    try {
      await loader.teardownAll();
    } catch (error) {
      logger.warn("[Kernel] Failed to tear down plugins during partial boot cleanup", { error });
    }

    try {
      await container.providers.shutdownAll();
    } catch (error) {
      logger.warn("[Kernel] Failed to shut down providers during partial boot cleanup", { error });
    }
  };

  const moduleLoader = new ModuleLoader({
    coreVersion: ZAY_KERNEL_VERSION,
    baseDir: options.moduleBaseDir ?? process.cwd(),
    dbClient: options.dbClient,
    storeApp,
    adminApp,
    providers: container.providers,
    workflows: container.workflows,
    events: container.events,
    cron: container.cron,
    rbac: container.rbac,
    linkRegistry: container.linkRegistry,
    remoteQuery: container.remoteQuery,
    coreServices: { ...container.modules },
    mergedTables: container.tables,
    publicPluginConfig: container.publicPluginConfig,
    moduleRegistry: container.moduleRegistry,
    moduleServices: container.moduleServices,
    adminExtensions: container.adminExtensions,
    lifecycleTracker,
    logger,
  });

  adminApp.route(
    "/kernel",
    createKernelMetaAdminRouter({
      version: ZAY_KERNEL_VERSION,
      getQueueMode: () => container.queueMode,
      workerMode: container.workerMode,
      getPlugins: () => loadedPlugins,
      getCustomModules: () => loadedModules,
      getMigrationPlans: () => container.moduleRegistry.getMigrationPlans(),
      adminExtensions: container.adminExtensions,
      providers: container.providers,
      rbac: container.rbac,
      linkRegistry: container.linkRegistry,
      cron: container.cron,
    }),
  );

  try {
    loadedPlugins = await loader.loadAll(config.plugins ?? []);
    loadedModules = await moduleLoader.loadAll(config.modules ?? []);

    // Hydrate persistent RBAC roles & permissions AFTER plugins and modules have registered custom permissions
    await container.rbac.hydrateFromStore();

    if (config.providers) {
      for (const [kind, providerId] of Object.entries(config.providers)) {
        if (providerId) {
          container.providers.setDefault(kind as ProviderKind, providerId);
        }
      }
    }
  } catch (err) {
    await cleanupPartialBoot();
    throw err;
  }

  app.route("/store", storeApp);
  app.route("/admin", adminApp);

  let state: KernelState = "created";
  let startPromise: Promise<void> | null = null;
  let shutdownPromise: Promise<void> | null = null;
  let shutdownRequested = false;

  const assertNotShuttingDown = (): void => {
    if (shutdownRequested) {
      throw new KernelLifecycleError(
        state,
        "start",
        "Kernel shutdown was requested while startup was in progress",
      );
    }
  };

  const internals: ZayKernelInternals = {
    adminAuth,
    customerAuth,
    modules: container.modules,
    linkRegistry: container.linkRegistry,
    remoteQuery: container.remoteQuery,
    moduleRegistry: container.moduleRegistry,
    tables: container.tables,
    idempotencyRepo: container.idempotencyRepo,
    workflowExecutionRepo: container.workflowExecutionRepo,
    outboxRepo: container.outboxRepo,
    webhookRepo: container.webhookRepo,
  };

  const kernel: ZayKernel = {
    get state() {
      return state;
    },
    config,
    app,
    storeApp,
    adminApp,
    providers: container.providers,
    workflows: container.workflows,
    coreWorkflows: container.coreWorkflows,
    createProductsWorkflow: container.coreWorkflows.createProducts,
    events: container.events,
    cron: container.cron,
    workerMode: container.workerMode,
    get queueMode() {
      return container.queueMode;
    },
    rbac: container.rbac,
    remoteQuery: container.remoteQuery,
    customModules: loadedModules,
    moduleServices: container.moduleServices,
    moduleMigrationPlans: container.moduleRegistry.getMigrationPlans(),
    adminExtensions: container.adminExtensions,
    plugins: loadedPlugins,
    async healthCheck() {
      await container.providers.healthCheckAll();

      for (const check of container.runtimeHealthChecks) {
        await check();
      }

      await moduleLoader.healthCheckAll();
    },
    async start() {
      if (state !== "created") {
        throw new KernelLifecycleError(state, "start", getKernelStartRejectionMessage(state));
      }

      if (shutdownRequested) {
        throw new KernelLifecycleError(
          state,
          "start",
          "Cannot start kernel because shutdown has already been requested",
        );
      }

      state = "starting";

      const runStart = async (): Promise<void> => {
        let cronStarted = false;
        let workerStarted = false;
        let moduleStartupEntered = false;

        try {
          cronStarted = true;
          await container.cron.start();
          assertNotShuttingDown();

          container.events.startWorker();
          workerStarted = true;
          assertNotShuttingDown();

          moduleStartupEntered = true;
          await moduleLoader.startAll({ shouldAbort: () => shutdownRequested });
          assertNotShuttingDown();

          state = "running";
          await container.events.emit("kernel.booted", {
            pluginCount: loadedPlugins.length,
            moduleCount: loadedModules.length,
          });
        } catch (startupError) {
          const rollbackStep = async (label: string, fn: () => Promise<void> | void) => {
            try {
              await fn();
            } catch (error) {
              logger.error("[Kernel] Failed to roll back startup step", {
                step: label,
                error,
              });
            }
          };

          if (moduleStartupEntered) {
            await rollbackStep("modules", () => moduleLoader.teardownAll());
          }

          if (cronStarted) {
            await rollbackStep("cron", () => container.cron.stopAll());
          }

          if (workerStarted) {
            await rollbackStep("events", () => container.events.stopWorker());
          }

          state = shutdownRequested ? "stopping" : "failed";

          throw startupError;
        }
      };

      const pendingStart = runStart().finally(() => {
        if (startPromise === pendingStart) {
          startPromise = null;
        }
      });

      startPromise = pendingStart;

      return pendingStart;
    },
    async shutdown() {
      if (state === "stopped") {
        return;
      }

      if (shutdownPromise) {
        return shutdownPromise;
      }

      shutdownRequested = true;

      shutdownPromise = (async () => {
        const errors: string[] = [];
        const runStep = async (label: string, fn: () => Promise<void> | void) => {
          try {
            await fn();
          } catch (err) {
            errors.push(`${label}: ${getDiagnosticMessage(err)}`);
          }
        };

        try {
          if (startPromise) {
            await startPromise.catch(() => {});
          }

          state = "stopping";

          await runStep("modules", () => moduleLoader.teardownAll());
          await runStep("cron", () => container.cron.stopAll());
          await runStep("events", () => container.events.stopWorker());

          for (const hook of [...container.runtimeShutdownHooks].reverse()) {
            await runStep("runtimeHook", () => hook());
          }

          await runStep("plugins", () => loader.teardownAll());
          await runStep("providers", () => container.providers.shutdownAll());
        } finally {
          state = "stopped";
          shutdownPromise = null;
        }

        if (errors.length > 0) {
          throw new Error(`Kernel shutdown encountered errors: ${errors.join("; ")}`);
        }
      })();

      return shutdownPromise;
    },
  };

  kernelInternalsMap.set(kernel, internals);

  return kernel;
}
