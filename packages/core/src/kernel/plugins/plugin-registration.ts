import type {
  CronSchedulerLike,
  EventSubscriber,
  ModuleLinkDefinition,
  ProviderKind,
  ProviderMap,
  ProviderRegistryLike,
  WorkflowEngineLike,
  ZayEventMap,
  ZayPlugin,
  ZayPluginContext,
} from "@zay/types";
import { satisfiesSemverRange } from "@zay/utils";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import { ExtensionResourceLedger } from "../lifecycle.js";
import { normalizeDependencies, normalizeRoutePath } from "../loader-utils.js";
import type { ZayLogger } from "../logger.js";
import type { ModuleRouteDispatcher } from "../modules/module-route-dispatcher.js";
import { teardownPluginRecord } from "./plugin-lifecycle.js";
import type { ActivePluginRecord, LoadedPluginSummary, PluginLoaderDeps } from "./types.js";

export interface RegisterPluginParams {
  plugin: ZayPlugin<Hono<ZayHonoEnv>>;
  deps: PluginLoaderDeps;
  logger: ZayLogger;
  dispatcher: ModuleRouteDispatcher;
  loaded: Map<string, ActivePluginRecord>;
  summaries: LoadedPluginSummary[];
}

export async function registerPlugin(params: RegisterPluginParams): Promise<LoadedPluginSummary> {
  const { plugin, deps, logger, dispatcher, loaded, summaries } = params;

  if (loaded.has(plugin.name)) {
    throw new Error(`Duplicate Zay plugin detected: "${plugin.name}"`);
  }

  const requiredDependencies = normalizeDependencies(plugin.dependencies);

  for (const [depName, range] of Object.entries(requiredDependencies)) {
    const loadedDep = loaded.get(depName);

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

  deps.lifecycleTracker?.setPhase(plugin.name, "plugin", "register");

  const registerTables = (tables: Record<string, unknown>): void => {
    for (const [key, table] of Object.entries(tables)) {
      const existed = Object.hasOwn(deps.mergedTables, key);
      const previous = deps.mergedTables[key];

      deps.mergedTables[key] = table;
      summary.tableNames.push(key);
      ledger.track(`table:${key}`, () => {
        if (existed) {
          deps.mergedTables[key] = previous;
        } else {
          delete deps.mergedTables[key];
        }
      });
    }
  };

  const registerLinks = (links: ModuleLinkDefinition[]): void => {
    for (const link of links) {
      const existed = Object.hasOwn(deps.mergedTables, link.tableName);
      const previous = deps.mergedTables[link.tableName];

      deps.linkRegistry.register(link);
      deps.mergedTables[link.tableName] = link.table;
      summary.linkNames.push(link.tableName);
      ledger.track(`link:${link.tableName}`, () => {
        if (existed) {
          deps.mergedTables[link.tableName] = previous;
        } else {
          delete deps.mergedTables[link.tableName];
        }

        deps.linkRegistry.unregister(link.tableName);
      });
    }
  };

  const trackedProviders: ProviderRegistryLike = {
    register: <K extends ProviderKind>(kind: K, provider: ProviderMap[K]) => {
      const previousDefault = deps.providers.getDefaultId(kind);

      deps.providers.register(kind, provider);
      ledger.track(`provider:${kind}:${provider.id}`, () => {
        deps.providers.unregister(kind, provider.id);

        if (previousDefault && deps.providers.has(kind, previousDefault)) {
          deps.providers.setDefault(kind, previousDefault);
        }
      });
    },
    replace: <K extends ProviderKind>(kind: K, provider: ProviderMap[K]) => {
      const existed = deps.providers.has(kind, provider.id);
      const previousDefault = deps.providers.getDefaultId(kind);
      const previous = deps.providers.replace(kind, provider);

      ledger.track(`provider:${kind}:${provider.id}`, () => {
        if (existed && previous) {
          deps.providers.replace(kind, previous);
        } else {
          deps.providers.unregister(kind, provider.id);
        }

        if (previousDefault && deps.providers.has(kind, previousDefault)) {
          deps.providers.setDefault(kind, previousDefault);
        }
      });

      return previous;
    },
    unregister: <K extends ProviderKind>(kind: K, id: string) =>
      deps.providers.unregister(kind, id),
    get: <K extends ProviderKind>(kind: K, id?: string) => deps.providers.get(kind, id),
    getNotificationByChannel: (channel: string) => deps.providers.getNotificationByChannel(channel),
    setDefault: <K extends ProviderKind>(kind: K, id: string) =>
      deps.providers.setDefault(kind, id),
    list: () => deps.providers.list(),
    listWithDefaults: <K extends ProviderKind>(kind: K) => deps.providers.listWithDefaults(kind),
    healthCheckAll: () => deps.providers.healthCheckAll(),
    shutdownAll: () => deps.providers.shutdownAll(),
  };

  const trackedWorkflows: WorkflowEngineLike = {
    registerWorkflow: (workflow) => deps.workflows.registerWorkflow(workflow),
    onHook: (hookName, handler) => {
      const unsub = deps.workflows.onHook(hookName, handler);

      ledger.track(`workflowHook:${hookName}`, () => {
        unsub();
      });

      return unsub;
    },
    execute: (workflow, input, metadata, options) =>
      deps.workflows.execute(workflow, input, metadata, options),
    recoverStaleRuns: (staleThresholdMs) => deps.workflows.recoverStaleRuns(staleThresholdMs),
  };

  const trackedEvents = {
    emit: deps.events.emit.bind(deps.events),
    subscribe: <K extends keyof ZayEventMap>(
      event: K,
      subscriber: EventSubscriber<ZayEventMap[K]>,
    ) => {
      const unsub = deps.events.subscribe(event, subscriber);

      ledger.track(`event:${String(event)}`, () => {
        unsub();
      });

      return unsub;
    },
  };

  const trackedCron: CronSchedulerLike = {
    schedule: (name, pattern, handler) => {
      deps.cron.schedule(name, pattern, handler);
      ledger.track(`cron:${name}`, () => {
        deps.cron.unschedule?.(name);
      });
    },
    unschedule: (name) => deps.cron.unschedule?.(name) ?? false,
    trigger: (name) => deps.cron.trigger(name),
    list: () => deps.cron.list(),
    start: () => deps.cron.start(),
    stopAll: () => deps.cron.stopAll(),
  };

  const mountScopedRouter = (
    scope: "store" | "admin",
    basePath: string,
    router: Hono<ZayHonoEnv>,
  ): void => {
    dispatcher.attach();

    const normalized = normalizeRoutePath(basePath);

    if (dispatcher.hasRoute(scope, normalized)) {
      throw new Error(
        `Plugin "${plugin.name}" attempted to mount colliding ${scope} route "${normalized}"`,
      );
    }

    deps.lifecycleTracker?.claimRoute(scope, normalized, plugin.name);
    dispatcher.mountRoute(scope, normalized, router);

    if (scope === "store") {
      summary.mountedStorePaths.push(`/store${normalized}`);
    } else {
      summary.mountedAdminPaths.push(`/admin${normalized}`);
    }

    ledger.track(`route:${scope}:${normalized}`, () => {
      dispatcher.unmountRoute(scope, normalized);
      deps.lifecycleTracker?.releaseRoute(scope, normalized, plugin.name);
    });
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
      const existingPerms = new Map(deps.rbac.listPermissions().map((p) => [p.key, p]));

      for (const perm of plugin.permissions) {
        const previous = existingPerms.get(perm.key);

        ledger.track(`permission:${perm.key}`, () => {
          if (previous !== undefined) {
            deps.rbac.registerPermissions([previous]);
          } else {
            deps.rbac.unregisterPermission(perm.key);
          }
        });
      }

      deps.rbac.registerPermissions(plugin.permissions);
    }

    if (plugin.roles) {
      const existingRoles = new Map(deps.rbac.listRoles().map((r) => [r.id, r]));

      for (const role of plugin.roles) {
        const previous = existingRoles.get(role.id);

        deps.rbac.registerRole(role);
        ledger.track(`role:${role.id}`, () => {
          if (previous !== undefined) {
            deps.rbac.registerRole(previous);
          } else {
            deps.rbac.deleteRole(role.id);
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
      rbac: deps.rbac,
      remoteQuery: deps.remoteQuery,
      mountStoreRouter: (basePath, router) => mountScopedRouter("store", basePath, router),
      mountAdminRouter: (basePath, router) => mountScopedRouter("admin", basePath, router),
      registerTables,
      registerLinks,
      registerPublicConfig: (namespace, data) => {
        const key = namespace.trim();

        if (!key) {
          return;
        }

        const existed = Object.hasOwn(deps.publicPluginConfig, key);
        const previous = existed ? { ...deps.publicPluginConfig[key] } : undefined;

        deps.publicPluginConfig[key] = {
          ...(deps.publicPluginConfig[key] ?? {}),
          ...data,
        };
        ledger.track(`publicConfig:${key}`, () => {
          if (existed && previous !== undefined) {
            deps.publicPluginConfig[key] = previous;
          } else {
            delete deps.publicPluginConfig[key];
          }
        });
      },
      registerRuntimeAdapters: (adapters) => {
        deps.registerRuntimeAdapters?.(adapters);
      },
    };

    setupStarted = true;
    await plugin.setup(ctx);
    loaded.set(plugin.name, record);
    summaries.push(summary);
    deps.lifecycleTracker?.setPhase(plugin.name, "plugin", "ready");

    return summary;
  } catch (err) {
    await teardownPluginRecord(record, loaded, summaries, deps, logger, {
      context: "rollback",
      invokeTeardown: setupStarted,
    });
    throw err;
  }
}
