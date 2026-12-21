import type {
  ModuleLinkDefinition,
  WorkflowEngineLike,
  ZayPlugin,
  ZayPluginContext,
} from "@zay/types";
import { satisfiesSemverRange } from "@zay/utils";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import {
  assertSafeExtensionPermission,
  assertSafeExtensionRole,
  createScopedCronFacade,
  createScopedEventBusFacade,
  createScopedProviderFacade,
  createScopedRbacFacade,
  registerSafePublicConfig,
} from "../extension-security.js";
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
      if (Object.hasOwn(deps.mergedTables, key)) {
        throw new Error(
          `Plugin "${plugin.name}" cannot overwrite already registered table "${key}"`,
        );
      }

      deps.mergedTables[key] = table;
      summary.tableNames.push(key);
      ledger.track(`table:${key}`, () => {
        delete deps.mergedTables[key];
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

  const trackedProviders = createScopedProviderFacade(deps.providers, plugin.name, ledger, {
    allowReplace: true,
  });
  const trackedRbac = createScopedRbacFacade(deps.rbac, plugin.name, ledger);
  const trackedEvents = createScopedEventBusFacade(deps.events, plugin.name, ledger);
  const trackedCron = createScopedCronFacade(deps.cron, plugin.name, ledger);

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
      for (const perm of plugin.permissions) {
        assertSafeExtensionPermission(plugin.name, perm.key);
      }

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
        assertSafeExtensionRole(plugin.name, role);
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
      rbac: trackedRbac,
      remoteQuery: deps.remoteQuery,
      mountStoreRouter: (basePath, router) => mountScopedRouter("store", basePath, router),
      mountAdminRouter: (basePath, router) => mountScopedRouter("admin", basePath, router),
      registerTables,
      registerLinks,
      registerPublicConfig: (namespace, data) => {
        registerSafePublicConfig(deps.publicPluginConfig, plugin.name, namespace, data, ledger);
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
