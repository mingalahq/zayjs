import type { WorkerMode } from "@zay/config";
import type { LinkStore, ZayDbClient } from "@zay/db";
import type {
  IdempotencyRepository,
  LinkRegistry,
  OutboxRepository,
  RbacRepository,
  RemoteQueryEngine,
  WebhookRepository,
  WorkflowExecutionRepository,
} from "@zay/db/internal";
import type {
  CacheStore,
  CronQueueAdapter,
  CronSchedulerLike,
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleMigrationPlan,
  OutboxQueueAdapter,
  ProviderKind,
  RateLimitStore,
  RemoteQueryEngineLike,
  ZayConfig,
} from "@zay/module-sdk";
import { getErrorMessage } from "@zay/utils";
import type { Hono, MiddlewareHandler } from "hono";
import {
  createAdminAuth,
  createCustomerAuth,
  createPasswordResetNotifier,
  type ZayAuthInstance,
} from "../auth/better-auth.js";
import type { DurableEventBus, WebhookFetchFn } from "../events/durable-event-bus.js";
import { createKernelMetaAdminRouter } from "../modules/platform/routes.js";
import { registerProductSearchSubscribers } from "../modules/product/search-sync.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { ZayHonoEnv } from "../rbac/middleware.js";
import type { RbacService } from "../rbac/rbac-service.js";
import type { WorkflowEngine } from "../workflow/engine.js";
import type { buildCreateProductsWorkflow } from "../workflows/create-products.workflow.js";
import { createKernelContainer, type ZayCoreModules, type ZayCoreWorkflows } from "./container.js";
import { ExtensionLifecycleTracker } from "./lifecycle.js";
import { defaultLogger, type ZayLogger } from "./logger.js";
import { ModuleLoader, type ModuleServiceRegistry } from "./module-loader.js";
import type { ModuleRegistry } from "./module-registry.js";
import { type LoadedPluginSummary, PluginLoader } from "./plugin-loader.js";
import { registerRemoteQueryAdapters } from "./remote-query-bootstrap.js";
import { createKernelApps, ZAY_KERNEL_VERSION } from "./router-bootstrap.js";

export type { ZayCoreModules, ZayCoreWorkflows } from "./container.js";

export interface ZayKernelOptions {
  dbClient: ZayDbClient<Record<string, unknown>>;
  linkStore?: LinkStore;
  rbacRepo?: RbacRepository;
  silentNotifications?: boolean;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
  authBaseUrl?: string;
  webhookFetcher?: WebhookFetchFn;
  workerMode?: WorkerMode;
  outboxQueueAdapter?: OutboxQueueAdapter;
  cronAdapter?: CronQueueAdapter;
  rateLimitStore?: RateLimitStore;
  cacheStore?: CacheStore;
  moduleBaseDir?: string;
  logger?: ZayLogger;
}

export type KernelState = "created" | "starting" | "running" | "stopping" | "stopped" | "failed";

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

export interface ZayKernelInternals {
  readonly adminAuth: ZayAuthInstance;
  readonly customerAuth: ZayAuthInstance;
  readonly modules: ZayCoreModules;
  readonly linkRegistry: LinkRegistry;
  readonly remoteQuery: RemoteQueryEngine;
  readonly moduleRegistry: ModuleRegistry;
  readonly tables: Record<string, unknown>;
  readonly idempotencyRepo: IdempotencyRepository;
  readonly workflowExecutionRepo: WorkflowExecutionRepository;
  readonly outboxRepo: OutboxRepository;
  readonly webhookRepo: WebhookRepository;
}

const KERNEL_INTERNALS = Symbol.for("zay.kernel.internals");

export interface ZayKernel {
  readonly state: KernelState;
  readonly config: ZayConfig;
  readonly app: Hono<ZayHonoEnv>;
  readonly storeApp: Hono<ZayHonoEnv>;
  readonly adminApp: Hono<ZayHonoEnv>;
  readonly providers: ProviderRegistry;
  readonly workflows: WorkflowEngine;
  readonly coreWorkflows: ZayCoreWorkflows;
  readonly createProductsWorkflow: ReturnType<typeof buildCreateProductsWorkflow>;
  readonly events: DurableEventBus;
  readonly cron: CronSchedulerLike;
  readonly workerMode: WorkerMode;
  readonly queueMode: string;
  readonly rbac: RbacService;
  readonly remoteQuery: RemoteQueryEngineLike;
  readonly customModules: LoadedModuleSummary[];
  readonly moduleServices: ModuleServiceRegistry;
  readonly moduleMigrationPlans: ModuleMigrationPlan[];
  readonly adminExtensions: ModuleAdminMetadata[];
  readonly plugins: LoadedPluginSummary[];
  healthCheck(): Promise<void>;
  start(): Promise<void>;
  shutdown(): Promise<void>;
}

/**
 * @internal Access framework-internal kernel handles (repositories, Better Auth instances,
 * module registry, table map). Exported only from `@zay/core/internal` for framework tests.
 */
export function getKernelInternals(kernel: ZayKernel): ZayKernelInternals {
  const internals = (kernel as unknown as Record<symbol, ZayKernelInternals | undefined>)[
    KERNEL_INTERNALS
  ];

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

  const logger = options.logger ?? defaultLogger;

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
    onSendResetPassword: createPasswordResetNotifier(container.providers, "admin"),
  });

  const customerAuth = createCustomerAuth({
    dbClient: options.dbClient,
    baseUrl: options.authBaseUrl,
    trustedOrigins: config.server?.corsOrigins,
    onSendResetPassword: createPasswordResetNotifier(container.providers, "storefront"),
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
    } catch (err) {
      logger.warn("[zay:kernel] Module teardown failed during partial boot cleanup:", err);
    }

    for (const hook of [...container.runtimeShutdownHooks].reverse()) {
      try {
        await hook();
      } catch (err) {
        logger.warn("[zay:kernel] Runtime hook failed during partial boot cleanup:", err);
      }
    }

    try {
      await loader.teardownAll();
    } catch (err) {
      logger.warn("[zay:kernel] Plugin teardown failed during partial boot cleanup:", err);
    }

    try {
      await container.providers.shutdownAll();
    } catch (err) {
      logger.warn("[zay:kernel] Provider shutdown failed during partial boot cleanup:", err);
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
          await container.cron.start();
          cronStarted = true;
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
            } catch (rollbackErr) {
              logger.error(`[zay:kernel] Startup rollback failed during "${label}":`, rollbackErr);
            }
          };

          if (moduleStartupEntered) {
            await rollbackStep("modules", () => moduleLoader.teardownAll());
          }

          if (workerStarted) {
            await rollbackStep("events", () => container.events.stopWorker());
          }

          if (cronStarted) {
            await rollbackStep("cron", () => container.cron.stopAll());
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
            errors.push(`${label}: ${getErrorMessage(err)}`);
          }
        };

        try {
          if (startPromise) {
            await startPromise.catch(() => {});
          }

          state = "stopping";

          await runStep("modules", () => moduleLoader.teardownAll());
          await runStep("events", () => container.events.stopWorker());
          await runStep("cron", () => container.cron.stopAll());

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

  Object.defineProperty(kernel, KERNEL_INTERNALS, {
    value: internals,
    enumerable: false,
    writable: false,
    configurable: false,
  });

  return kernel;
}
