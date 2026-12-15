import type { LinkRegistry, RemoteQueryEngine } from "@zay/db/internal";
import {
  type CronSchedulerLike,
  type EventSubscriber,
  type ModuleLinkDefinition,
  type ProviderKind,
  type ProviderMap,
  type ProviderRegistryLike,
  type RuntimeAdaptersRegistration,
  type WorkflowEngineLike,
  type ZayEventMap,
  type ZayPlugin,
  type ZayPluginContext,
  type ZayPluginDeclaration,
  type ZayPluginEntry,
  zayPluginMetadataSchema,
} from "@zay/types";
import { getErrorMessage, satisfiesSemverRange } from "@zay/utils";
import { Hono } from "hono";
import type { InMemoryEventBus } from "../events/event-bus.js";
import { handleKernelError } from "../http/utils.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { ZayHonoEnv, ZayHonoVariables } from "../rbac/middleware.js";
import type { RbacService } from "../rbac/rbac-service.js";
import type { WorkflowEngine } from "../workflow/engine.js";
import { type ExtensionLifecycleTracker, ExtensionResourceLedger } from "./lifecycle.js";
import {
  importPackageFromWorkspace,
  normalizeDependencies,
  normalizeRoutePath,
  sortByManifestDependencies,
} from "./loader-utils.js";
import { type ZayLogger, zayLogger } from "./logger.js";

const DEFAULT_CORE_VERSION = "0.1.0";

export interface LoadedPluginSummary {
  name: string;
  version: string;
  description?: string;
  capabilities: string[];
  dependencies: string[];
  mountedStorePaths: string[];
  mountedAdminPaths: string[];
  tableNames: string[];
  linkNames: string[];
}

export interface PluginLoaderDeps {
  coreVersion?: string;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
  providers: ProviderRegistry;
  workflows: WorkflowEngine;
  events: InMemoryEventBus;
  cron: CronSchedulerLike;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  remoteQuery: RemoteQueryEngine;
  mergedTables: Record<string, unknown>;
  publicPluginConfig: Record<string, Record<string, unknown>>;
  registerRuntimeAdapters?: (adapters: RuntimeAdaptersRegistration) => void;
  lifecycleTracker?: ExtensionLifecycleTracker;
  logger?: ZayLogger;
}

function isPluginDeclaration(entry: ZayPluginEntry): entry is ZayPluginDeclaration {
  return (
    typeof entry === "object" &&
    entry !== null &&
    "resolve" in entry &&
    typeof (entry as { resolve?: unknown }).resolve === "string"
  );
}

function isZayPluginObject(value: unknown): value is ZayPlugin<Hono<ZayHonoEnv>> {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "setup" in value &&
    typeof (value as { setup?: unknown }).setup === "function"
  );
}

async function resolvePluginDeclaration(
  declaration: ZayPluginDeclaration,
): Promise<ZayPlugin<Hono<ZayHonoEnv>>> {
  const specifier = declaration.resolve.trim();

  if (!specifier) {
    throw new Error("Plugin declaration `resolve` specifier cannot be empty");
  }

  let loadedModule: Record<string, unknown>;

  try {
    loadedModule = await importPackageFromWorkspace(specifier);
  } catch (err) {
    const reason = getErrorMessage(err);
    throw new Error(`Failed to resolve Zay plugin "${specifier}": ${reason}`);
  }

  const exportedPlugin = loadedModule.default ?? loadedModule.plugin ?? loadedModule.createPlugin;

  if (typeof exportedPlugin === "function") {
    const resolved = await (exportedPlugin as (opts?: Record<string, unknown>) => unknown)(
      declaration.options ?? {},
    );

    if (isZayPluginObject(resolved)) {
      return resolved;
    }
  } else if (isZayPluginObject(exportedPlugin)) {
    return exportedPlugin;
  }

  throw new Error(
    `Module "${specifier}" does not export a valid Zay plugin or default plugin factory`,
  );
}

interface ActivePluginRecord {
  plugin: ZayPlugin<Hono<ZayHonoEnv>>;
  summary: LoadedPluginSummary;
  ledger: ExtensionResourceLedger;
  teardownInvoked: boolean;
}

export class PluginLoader {
  private readonly loaded = new Map<string, ActivePluginRecord>();
  private readonly summaries: LoadedPluginSummary[] = [];
  private readonly storeRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly adminRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly forwardedVars = new WeakMap<Request, Partial<ZayHonoVariables>>();
  private readonly logger: ZayLogger;
  private dispatchersAttached = false;

  constructor(private readonly deps: PluginLoaderDeps) {
    this.logger = deps.logger ?? zayLogger;
  }

  private wrapSubRouter(router: Hono<ZayHonoEnv>): Hono<ZayHonoEnv> {
    const bridge = new Hono<ZayHonoEnv>();
    bridge.onError(handleKernelError);
    bridge.use("*", async (subC, subNext) => {
      const vars = this.forwardedVars.get(subC.req.raw);

      if (vars) {
        if (vars.principal !== undefined) {
          subC.set("principal", vars.principal);
        }

        if (vars.authUser !== undefined) {
          subC.set("authUser", vars.authUser);
        }

        if (vars.apiKey !== undefined) {
          subC.set("apiKey", vars.apiKey);
        }

        if (vars.requestId !== undefined) {
          subC.set("requestId", vars.requestId);
        }

        if (vars.scopedSalesChannelIds !== undefined) {
          subC.set("scopedSalesChannelIds", vars.scopedSalesChannelIds);
        }
      }

      await subNext();
    });
    bridge.route("/", router);

    return bridge;
  }

  private attachRouteDispatchers(): void {
    if (this.dispatchersAttached) {
      return;
    }

    this.dispatchersAttached = true;

    const attachDispatcher = (
      app: Hono<ZayHonoEnv>,
      routerMap: Map<string, Hono<ZayHonoEnv>>,
      mountPrefix: string,
    ) => {
      app.all("*", async (c, next) => {
        const rawPath = c.req.path;
        const reqPath =
          rawPath === mountPrefix || rawPath.startsWith(`${mountPrefix}/`)
            ? rawPath.slice(mountPrefix.length) || "/"
            : rawPath;

        for (const [basePath, bridge] of routerMap.entries()) {
          if (reqPath === basePath || reqPath.startsWith(`${basePath}/`)) {
            const subPath = reqPath.slice(basePath.length) || "/";
            const url = new URL(c.req.url);
            url.pathname = subPath;
            const subReq = new Request(url.toString(), c.req.raw);

            this.forwardedVars.set(subReq, {
              principal: c.get("principal"),
              authUser: c.get("authUser"),
              apiKey: c.get("apiKey"),
              requestId: c.get("requestId"),
              scopedSalesChannelIds: c.get("scopedSalesChannelIds"),
            });

            return bridge.fetch(subReq, c.env);
          }
        }

        return next();
      });
    };

    attachDispatcher(this.deps.storeApp, this.storeRouters, "/store");
    attachDispatcher(this.deps.adminApp, this.adminRouters, "/admin");
  }

  private validatePluginContract(plugin: ZayPlugin<Hono<ZayHonoEnv>>): void {
    zayPluginMetadataSchema.parse({
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      compatibility: plugin.compatibility,
      dependencies: plugin.dependencies,
      optionalDependencies: plugin.optionalDependencies,
      capabilities: plugin.capabilities,
    });

    const coreVersion = this.deps.coreVersion ?? DEFAULT_CORE_VERSION;

    if (
      plugin.compatibility?.core &&
      !satisfiesSemverRange(coreVersion, plugin.compatibility.core)
    ) {
      throw new Error(
        `Plugin "${plugin.name}" (${plugin.version}) requires @zay/core matching "${plugin.compatibility.core}", running "${coreVersion}"`,
      );
    }
  }

  async loadAll(plugins: ZayPluginEntry[]): Promise<LoadedPluginSummary[]> {
    const resolvedPlugins: ZayPlugin<Hono<ZayHonoEnv>>[] = [];

    for (const entry of plugins) {
      const resolved = isPluginDeclaration(entry)
        ? await resolvePluginDeclaration(entry)
        : (entry as ZayPlugin<Hono<ZayHonoEnv>>);
      this.validatePluginContract(resolved);
      resolvedPlugins.push(resolved);
    }

    const alreadyLoadedVersions = new Map<string, string>();

    for (const [name, record] of this.loaded.entries()) {
      alreadyLoadedVersions.set(name, record.plugin.version);
    }

    const ordered = sortByManifestDependencies({
      kindLabel: "plugin",
      entries: resolvedPlugins,
      alreadyLoadedVersions,
      getName: (p) => p.name,
      getVersion: (p) => p.version,
      getDependencies: (p) => p.dependencies,
      getOptionalDependencies: (p) => p.optionalDependencies,
    });
    const batchLoaded: string[] = [];

    try {
      for (const plugin of ordered) {
        await this.loadOne(plugin);
        batchLoaded.push(plugin.name);
      }
    } catch (err) {
      // Roll back any plugins loaded earlier in this batch in reverse order
      for (let i = batchLoaded.length - 1; i >= 0; i--) {
        const name = batchLoaded[i]!;
        const record = this.loaded.get(name);

        if (record) {
          await this.invokePluginTeardownOnce(record, "rollback");
          await this.rollbackPluginLedger(name, record.ledger);
          this.deps.lifecycleTracker?.setPhase(name, "plugin", "shutdown");
          this.loaded.delete(name);
        }

        const summaryIndex = this.summaries.findIndex((s) => s.name === name);

        if (summaryIndex >= 0) {
          this.summaries.splice(summaryIndex, 1);
        }
      }

      throw err;
    }

    return this.list();
  }

  private async invokePluginTeardownOnce(
    record: ActivePluginRecord,
    context: "rollback" | "teardown",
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
      const errorMessage = getErrorMessage(err);

      if (context === "rollback") {
        this.logger.warn(
          `[zay:plugin] Failed to tear down plugin "${record.plugin.name}" during rollback`,
          { error: errorMessage },
        );
      }

      return `${record.plugin.name}: ${errorMessage}`;
    }
  }

  private async rollbackPluginLedger(
    pluginName: string,
    ledger: ExtensionResourceLedger,
  ): Promise<void> {
    const failures = await ledger.rollbackAll();

    for (const failure of failures) {
      this.logger.warn(`[zay:plugin] Rollback failed for "${pluginName}" (${failure.label})`, {
        error: getErrorMessage(failure.error),
      });
    }
  }

  async loadOne(plugin: ZayPlugin<Hono<ZayHonoEnv>>): Promise<LoadedPluginSummary> {
    this.validatePluginContract(plugin);

    if (this.loaded.has(plugin.name)) {
      throw new Error(`Duplicate Zay plugin detected: "${plugin.name}"`);
    }

    const requiredDependencies = normalizeDependencies(plugin.dependencies);

    for (const [depName, range] of Object.entries(requiredDependencies)) {
      const loadedDep = this.loaded.get(depName);

      if (!loadedDep) {
        throw new Error(
          `Plugin "${plugin.name}" requires plugin dependency "${depName}" to be loaded first`,
        );
      }

      if (range !== "*" && !satisfiesSemverRange(loadedDep.plugin.version, range)) {
        throw new Error(
          `Plugin "${plugin.name}" requires dependency "${depName}" (${range}), loaded "${loadedDep.plugin.version}"`,
        );
      }
    }

    const summary: LoadedPluginSummary = {
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      capabilities: [...(plugin.capabilities ?? [])],
      dependencies: Object.keys(requiredDependencies),
      mountedStorePaths: [],
      mountedAdminPaths: [],
      tableNames: [],
      linkNames: [],
    };

    const ledger = new ExtensionResourceLedger(plugin.name);
    const record: ActivePluginRecord = {
      plugin,
      summary,
      ledger,
      teardownInvoked: false,
    };

    this.deps.lifecycleTracker?.setPhase(plugin.name, "plugin", "register");

    const registerTables = (tables: Record<string, unknown>): void => {
      for (const [key, table] of Object.entries(tables)) {
        const existed = Object.hasOwn(this.deps.mergedTables, key);
        const previous = this.deps.mergedTables[key];

        this.deps.mergedTables[key] = table;
        summary.tableNames.push(key);
        ledger.track(`table:${key}`, () => {
          if (existed) {
            this.deps.mergedTables[key] = previous;
          } else {
            delete this.deps.mergedTables[key];
          }
        });
      }
    };

    const registerLinks = (links: ModuleLinkDefinition[]): void => {
      for (const link of links) {
        const existed = Object.hasOwn(this.deps.mergedTables, link.tableName);
        const previous = this.deps.mergedTables[link.tableName];

        this.deps.linkRegistry.register(link);
        this.deps.mergedTables[link.tableName] = link.table;
        summary.linkNames.push(link.tableName);
        ledger.track(`link:${link.tableName}`, () => {
          if (existed) {
            this.deps.mergedTables[link.tableName] = previous;
          } else {
            delete this.deps.mergedTables[link.tableName];
          }

          this.deps.linkRegistry.unregister(link.tableName);
        });
      }
    };

    const trackedProviders: ProviderRegistryLike = {
      register: <K extends ProviderKind>(kind: K, provider: ProviderMap[K]) => {
        const previousDefault = this.deps.providers.getDefaultId(kind);

        this.deps.providers.register(kind, provider);
        ledger.track(`provider:${kind}:${provider.id}`, () => {
          this.deps.providers.unregister(kind, provider.id);

          if (previousDefault && this.deps.providers.has(kind, previousDefault)) {
            this.deps.providers.setDefault(kind, previousDefault);
          }
        });
      },
      replace: <K extends ProviderKind>(kind: K, provider: ProviderMap[K]) => {
        const existed = this.deps.providers.has(kind, provider.id);
        const previousDefault = this.deps.providers.getDefaultId(kind);
        const previous = this.deps.providers.replace(kind, provider);

        ledger.track(`provider:${kind}:${provider.id}`, () => {
          if (existed && previous) {
            this.deps.providers.replace(kind, previous);
          } else {
            this.deps.providers.unregister(kind, provider.id);
          }

          if (previousDefault && this.deps.providers.has(kind, previousDefault)) {
            this.deps.providers.setDefault(kind, previousDefault);
          }
        });

        return previous;
      },
      unregister: <K extends ProviderKind>(kind: K, id: string) =>
        this.deps.providers.unregister(kind, id),
      get: <K extends ProviderKind>(kind: K, id?: string) => this.deps.providers.get(kind, id),
      getNotificationByChannel: (channel: string) =>
        this.deps.providers.getNotificationByChannel(channel),
      setDefault: <K extends ProviderKind>(kind: K, id: string) =>
        this.deps.providers.setDefault(kind, id),
      list: () => this.deps.providers.list(),
      listWithDefaults: <K extends ProviderKind>(kind: K) =>
        this.deps.providers.listWithDefaults(kind),
      healthCheckAll: () => this.deps.providers.healthCheckAll(),
      shutdownAll: () => this.deps.providers.shutdownAll(),
    };

    const trackedWorkflows: WorkflowEngineLike = {
      registerWorkflow: (workflow) => this.deps.workflows.registerWorkflow(workflow),
      onHook: (hookName, handler) => {
        const unsub = this.deps.workflows.onHook(hookName, handler);

        ledger.track(`workflowHook:${hookName}`, () => {
          unsub();
        });

        return unsub;
      },
      execute: (workflow, input, metadata, options) =>
        this.deps.workflows.execute(workflow, input, metadata, options),
      recoverStaleRuns: (staleThresholdMs) =>
        this.deps.workflows.recoverStaleRuns(staleThresholdMs),
    };

    const trackedEvents = {
      emit: this.deps.events.emit.bind(this.deps.events),
      subscribe: <K extends keyof ZayEventMap>(
        event: K,
        subscriber: EventSubscriber<ZayEventMap[K]>,
      ) => {
        const unsub = this.deps.events.subscribe(event, subscriber);

        ledger.track(`event:${String(event)}`, () => {
          unsub();
        });

        return unsub;
      },
    };

    const trackedCron: CronSchedulerLike = {
      schedule: (name, pattern, handler) => {
        this.deps.cron.schedule(name, pattern, handler);
        ledger.track(`cron:${name}`, () => {
          this.deps.cron.unschedule?.(name);
        });
      },
      unschedule: (name) => this.deps.cron.unschedule?.(name) ?? false,
      trigger: (name) => this.deps.cron.trigger(name),
      list: () => this.deps.cron.list(),
      start: () => this.deps.cron.start(),
      stopAll: () => this.deps.cron.stopAll(),
    };

    let setupStarted = false;

    try {
      if (plugin.tables) {
        registerTables(plugin.tables);
      }

      if (plugin.links) {
        registerLinks(plugin.links);
      }

      if (plugin.permissions) {
        const existingPerms = new Map(this.deps.rbac.listPermissions().map((p) => [p.key, p]));

        for (const perm of plugin.permissions) {
          const previous = existingPerms.get(perm.key);

          ledger.track(`permission:${perm.key}`, () => {
            if (previous !== undefined) {
              this.deps.rbac.registerPermissions([previous]);
            } else {
              this.deps.rbac.unregisterPermission(perm.key);
            }
          });
        }

        this.deps.rbac.registerPermissions(plugin.permissions);
      }

      if (plugin.roles) {
        const existingRoles = new Map(this.deps.rbac.listRoles().map((r) => [r.id, r]));

        for (const role of plugin.roles) {
          const previous = existingRoles.get(role.id);

          this.deps.rbac.registerRole(role);
          ledger.track(`role:${role.id}`, () => {
            if (previous !== undefined) {
              this.deps.rbac.registerRole(previous);
            } else {
              this.deps.rbac.deleteRole(role.id);
            }
          });
        }
      }

      const ctx: ZayPluginContext<Hono<ZayHonoEnv>> = {
        pluginName: plugin.name,
        providers: trackedProviders,
        workflows: trackedWorkflows,
        events: trackedEvents,
        cron: trackedCron,
        rbac: this.deps.rbac,
        remoteQuery: this.deps.remoteQuery,
        mountStoreRouter: (basePath, router) => {
          this.attachRouteDispatchers();

          const normalized = normalizeRoutePath(basePath);

          if (this.storeRouters.has(normalized)) {
            throw new Error(
              `Plugin "${plugin.name}" attempted to mount colliding store route "${normalized}"`,
            );
          }

          this.deps.lifecycleTracker?.claimRoute("store", normalized, plugin.name);
          this.storeRouters.set(normalized, this.wrapSubRouter(router));
          summary.mountedStorePaths.push(`/store${normalized}`);
          ledger.track(`route:store:${normalized}`, () => {
            this.storeRouters.delete(normalized);
            this.deps.lifecycleTracker?.releaseRoute("store", normalized, plugin.name);
          });
        },
        mountAdminRouter: (basePath, router) => {
          this.attachRouteDispatchers();

          const normalized = normalizeRoutePath(basePath);

          if (this.adminRouters.has(normalized)) {
            throw new Error(
              `Plugin "${plugin.name}" attempted to mount colliding admin route "${normalized}"`,
            );
          }

          this.deps.lifecycleTracker?.claimRoute("admin", normalized, plugin.name);
          this.adminRouters.set(normalized, this.wrapSubRouter(router));
          summary.mountedAdminPaths.push(`/admin${normalized}`);
          ledger.track(`route:admin:${normalized}`, () => {
            this.adminRouters.delete(normalized);
            this.deps.lifecycleTracker?.releaseRoute("admin", normalized, plugin.name);
          });
        },
        registerTables,
        registerLinks,
        registerPublicConfig: (namespace, data) => {
          const key = namespace.trim();

          if (!key) {
            return;
          }

          const existed = Object.hasOwn(this.deps.publicPluginConfig, key);
          const previous = existed ? { ...this.deps.publicPluginConfig[key] } : undefined;

          this.deps.publicPluginConfig[key] = {
            ...(this.deps.publicPluginConfig[key] ?? {}),
            ...data,
          };
          ledger.track(`publicConfig:${key}`, () => {
            if (existed && previous !== undefined) {
              this.deps.publicPluginConfig[key] = previous;
            } else {
              delete this.deps.publicPluginConfig[key];
            }
          });
        },
        registerRuntimeAdapters: (adapters) => {
          this.deps.registerRuntimeAdapters?.(adapters);
        },
      };

      setupStarted = true;
      await plugin.setup(ctx);
      this.loaded.set(plugin.name, record);
      this.summaries.push(summary);
      this.deps.lifecycleTracker?.setPhase(plugin.name, "plugin", "ready");

      return summary;
    } catch (err) {
      if (setupStarted) {
        await this.invokePluginTeardownOnce(record, "rollback");
      }

      await this.rollbackPluginLedger(plugin.name, ledger);
      this.deps.lifecycleTracker?.setPhase(plugin.name, "plugin", "shutdown");
      throw err;
    }
  }

  list(): LoadedPluginSummary[] {
    return [...this.summaries];
  }

  async teardownAll(): Promise<void> {
    const records = Array.from(this.loaded.values()).reverse();
    const errors: string[] = [];

    for (const record of records) {
      const teardownError = await this.invokePluginTeardownOnce(record, "teardown");

      if (teardownError) {
        errors.push(teardownError);
      }

      await this.rollbackPluginLedger(record.plugin.name, record.ledger);
      this.deps.lifecycleTracker?.setPhase(record.plugin.name, "plugin", "shutdown");
      this.loaded.delete(record.plugin.name);
    }

    this.summaries.length = 0;

    if (errors.length > 0) {
      throw new Error(`Plugin teardown errors: ${errors.join("; ")}`);
    }
  }
}
