import type {
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleContext,
  ModuleLinkDefinition,
  ModuleServiceRegistryLike,
} from "@zay/module-sdk";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import {
  assertSafeExtensionPermission,
  assertSafeExtensionRole,
  createScopedCronFacade,
  createScopedEventBusFacade,
  createScopedProviderFacade,
  createScopedRbacFacade,
  createScopedWorkflowFacade,
  registerSafePublicConfig,
} from "../extension-security.js";
import { ExtensionResourceLedger } from "../lifecycle.js";
import { normalizeDependencies, normalizeRoutePath } from "../loader-utils.js";
import type { ZayLogger } from "../logger.js";
import {
  createTablePrefixCollisionError,
  prepareModuleMigrationPlan,
  validateModuleTableOwnership,
} from "../module-migrations.js";
import { createModuleDatabaseAccess } from "./module-database-access.js";
import { teardownModuleRecord } from "./module-lifecycle.js";
import type { ModuleRouteDispatcher } from "./module-route-dispatcher.js";
import type { ActiveModuleRecord, ModuleLoaderDeps, ResolvedModuleEntry } from "./types.js";

export interface RegisterModuleParams {
  item: ResolvedModuleEntry;
  deps: ModuleLoaderDeps;
  logger: ZayLogger;
  dispatcher: ModuleRouteDispatcher;
  loaded: Map<string, ActiveModuleRecord>;
}

interface ModuleTablePrefix {
  moduleName: string;
  tablePrefix: string;
}

/**
 * Table ownership is checked by prefix, so a module whose prefix begins another module's prefix
 * can also reach that module's tables. Warns instead of failing so existing installs still load.
 */
function warnOnOverlappingTablePrefixes(
  first: ModuleTablePrefix,
  second: ModuleTablePrefix,
  logger: ZayLogger,
): void {
  const [wider, narrower] =
    first.tablePrefix.length < second.tablePrefix.length ? [first, second] : [second, first];

  if (!narrower.tablePrefix.startsWith(wider.tablePrefix)) {
    return;
  }

  logger.warn(
    `[Module] Module "${wider.moduleName}" tablePrefix "${wider.tablePrefix}" overlaps "${narrower.tablePrefix}" owned by module "${narrower.moduleName}", so "${wider.moduleName}" can read and write its tables.`,
    {
      widerModule: wider.moduleName,
      widerPrefix: wider.tablePrefix,
      narrowerModule: narrower.moduleName,
      narrowerPrefix: narrower.tablePrefix,
    },
  );
}

function assertNoTablePrefixCollisions(
  loaded: Map<string, ActiveModuleRecord>,
  moduleName: string,
  tablePrefix: string,
  logger: ZayLogger,
): void {
  for (const existingRecord of loaded.values()) {
    if (existingRecord.ctx.db.tablePrefix === tablePrefix) {
      throw createTablePrefixCollisionError(moduleName, tablePrefix, existingRecord.summary.name);
    }

    warnOnOverlappingTablePrefixes(
      { moduleName: existingRecord.summary.name, tablePrefix: existingRecord.ctx.db.tablePrefix },
      { moduleName, tablePrefix },
      logger,
    );
  }
}

export async function registerModule(params: RegisterModuleParams): Promise<LoadedModuleSummary> {
  const { item, deps, logger, dispatcher, loaded } = params;
  const { module: mod, validatedConfig } = item;
  const { manifest } = mod;

  const migrationPlan = prepareModuleMigrationPlan(mod);
  assertNoTablePrefixCollisions(loaded, manifest.name, migrationPlan.tablePrefix, logger);

  const ledger = new ExtensionResourceLedger(manifest.name);

  const summary: LoadedModuleSummary = {
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: manifest.author,
    distribution: manifest.distribution ?? "private",
    capabilities: [...(manifest.capabilities ?? [])],
    dependencies: Object.keys(normalizeDependencies(manifest.dependencies)),
    mountedStorePaths: [],
    mountedAdminPaths: [],
    tableNames: [],
    linkNames: [],
    permissions: (mod.permissions ?? []).map((p) => p.key),
    migrationPlan,
    admin: mod.admin,
  };

  const registerTables = (tables: Record<string, unknown>): void => {
    validateModuleTableOwnership(manifest.name, migrationPlan.tablePrefix, Object.keys(tables));

    for (const [key, table] of Object.entries(tables)) {
      if (Object.hasOwn(deps.mergedTables, key)) {
        throw new Error(`Module "${manifest.name}" attempted to register colliding table "${key}"`);
      }

      deps.mergedTables[key] = table;
      summary.tableNames.push(key);
      ledger.track(`table:${key}`, () => {
        delete deps.mergedTables[key];
      });
    }
  };

  const registerLinks = (links: ModuleLinkDefinition[]): void => {
    validateModuleTableOwnership(
      manifest.name,
      migrationPlan.tablePrefix,
      links.map((l) => l.tableName),
    );

    for (const link of links) {
      if (link.tableName in deps.mergedTables) {
        throw new Error(
          `Module "${manifest.name}" attempted to register colliding link table "${link.tableName}"`,
        );
      }

      deps.linkRegistry.register(link);
      deps.mergedTables[link.tableName] = link.table;
      summary.linkNames.push(link.tableName);
      ledger.track(`link:${link.tableName}`, () => {
        delete deps.mergedTables[link.tableName];
        deps.linkRegistry.unregister(link.tableName);
      });
    }
  };

  const scopedServices: ModuleServiceRegistryLike = {
    register: (key, service) => {
      deps.moduleServices.register(key, service);
      ledger.track(`service:${key}`, () => {
        deps.moduleServices.unregister(key);
      });
    },
    get: (key) => deps.moduleServices.get(key),
    has: (key) => deps.moduleServices.has(key),
    list: () => deps.moduleServices.list(),
  };

  const scopedEvents = createScopedEventBusFacade(deps.events, manifest.name, ledger);
  const scopedCron = createScopedCronFacade(deps.cron, manifest.name, ledger);
  const scopedRbac = createScopedRbacFacade(deps.rbac, manifest.name, ledger);
  const scopedProviders = createScopedProviderFacade(deps.providers, manifest.name, ledger);

  const registerAdminExtension = (ext: ModuleAdminMetadata): void => {
    deps.adminExtensions.push(ext);
    ledger.track(`adminExtension:${manifest.name}`, () => {
      const idx = deps.adminExtensions.lastIndexOf(ext);

      if (idx !== -1) {
        deps.adminExtensions.splice(idx, 1);
      }
    });
  };

  const mountScopedRouter = (
    scope: "store" | "admin",
    basePath: string,
    router: Hono<ZayHonoEnv>,
  ): void => {
    const normalized = normalizeRoutePath(basePath);

    if (dispatcher.hasRoute(scope, normalized)) {
      throw new Error(
        `Module "${manifest.name}" attempted to mount colliding ${scope} route "${normalized}"`,
      );
    }

    deps.lifecycleTracker?.claimRoute(scope, normalized, manifest.name);
    dispatcher.mountRoute(scope, normalized, router);

    if (scope === "store") {
      summary.mountedStorePaths.push(`/store${normalized}`);
    } else {
      summary.mountedAdminPaths.push(`/admin${normalized}`);
    }

    ledger.track(`route:${scope}:${normalized}`, () => {
      dispatcher.unmountRoute(scope, normalized);
      deps.lifecycleTracker?.releaseRoute(scope, normalized, manifest.name);
    });
  };

  const effectiveTrustLevel = manifest.trustLevel ?? "scoped";
  const dbAccess = createModuleDatabaseAccess({
    dbClient: deps.dbClient,
    logger,
    moduleName: manifest.name,
    tablePrefix: migrationPlan.tablePrefix,
    ownedTables: migrationPlan.ownedTables,
    readAccess: manifest.readAccess ?? [],
    trustLevel: effectiveTrustLevel,
  });

  const exposedCoreServices =
    effectiveTrustLevel === "trusted"
      ? deps.coreServices
      : Object.fromEntries(
          Object.entries(deps.coreServices).filter(
            ([key]) => key !== "platform" && key !== "users" && key !== "auditLog",
          ),
        );

  const scopedWorkflows = createScopedWorkflowFacade(deps.workflows, ledger);

  const ctx: ModuleContext<Hono<ZayHonoEnv>, Record<string, unknown>> = {
    moduleName: manifest.name,
    moduleVersion: manifest.version,
    distribution: manifest.distribution ?? "private",
    config: validatedConfig,
    db: dbAccess,
    services: scopedServices,
    coreServices: exposedCoreServices,
    providers: scopedProviders,
    workflows: scopedWorkflows,
    events: scopedEvents,
    cron: scopedCron,
    rbac: scopedRbac,
    remoteQuery: deps.remoteQuery,
    mountStoreRouter: (basePath, router) => mountScopedRouter("store", basePath, router),
    mountAdminRouter: (basePath, router) => mountScopedRouter("admin", basePath, router),
    registerTables,
    registerLinks,
    registerPublicConfig: (namespace, data) => {
      registerSafePublicConfig(deps.publicPluginConfig, manifest.name, namespace, data, ledger);
    },
    registerAdminExtension,
  };

  const activeRecord: ActiveModuleRecord = {
    module: mod,
    ctx,
    summary,
    ledger,
    status: "registered",
    shutdownInvoked: false,
  };

  loaded.set(manifest.name, activeRecord);
  deps.lifecycleTracker?.setPhase(manifest.name, "module", "register");

  try {
    if (mod.database?.tables) {
      registerTables(mod.database.tables);
    }

    if (mod.links) {
      registerLinks(mod.links);
    }

    if (mod.permissions) {
      for (const perm of mod.permissions) {
        assertSafeExtensionPermission(manifest.name, perm.key);
      }

      const existingPerms = new Map(deps.rbac.listPermissions().map((p) => [p.key, p]));

      for (const perm of mod.permissions) {
        const previous = existingPerms.get(perm.key);

        ledger.track(`permission:${perm.key}`, () => {
          if (previous !== undefined) {
            deps.rbac.registerPermissions([previous]);
          } else {
            deps.rbac.unregisterPermission(perm.key);
          }
        });
      }

      deps.rbac.registerPermissions(mod.permissions);
    }

    if (mod.roles) {
      const existingRoles = new Map(deps.rbac.listRoles().map((r) => [r.id, r]));

      for (const role of mod.roles) {
        assertSafeExtensionRole(manifest.name, role);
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

    if (mod.admin) {
      registerAdminExtension(mod.admin);
    }

    await mod.register?.(ctx);

    deps.moduleRegistry.register(summary);
    ledger.track(`registry:${manifest.name}`, () => {
      deps.moduleRegistry.unregister(manifest.name);
    });

    return summary;
  } catch (err) {
    await teardownModuleRecord(manifest.name, loaded, deps, logger);
    throw err;
  }
}
