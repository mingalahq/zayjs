import type { LinkRegistry, RemoteQueryEngine } from "@zay/db/internal";
import {
  type CronSchedulerLike,
  type EventSubscriber,
  type ModuleLinkDefinition,
  type PermissionDefinition,
  type PermissionString,
  type ProviderKind,
  type ProviderMap,
  type ProviderRegistryLike,
  type RoleDefinition,
  type RuntimeAdaptersRegistration,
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
import type { ExtensionLifecycleTracker } from "./lifecycle.js";
import {
  importPackageFromWorkspace,
  normalizeDependencies,
  normalizeRoutePath,
  sortByManifestDependencies,
} from "./loader-utils.js";
import { defaultLogger, type ZayLogger } from "./logger.js";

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

interface PluginRollbackRecord {
  tables: Array<{ key: string; existed: boolean; previous: unknown }>;
  links: string[];
  permissions: Array<{ key: PermissionString; previous?: PermissionDefinition }>;
  roles: Array<{ id: string; previous?: RoleDefinition }>;
  storePaths: string[];
  adminPaths: string[];
  providers: Array<() => void>;
  eventUnsubscribers: Array<() => void>;
  cronJobs: string[];
  publicConfig: Array<{
    namespace: string;
    existed: boolean;
    previous?: Record<string, unknown>;
  }>;
}

export class PluginLoader {
  private readonly loaded = new Map<string, ZayPlugin<Hono<ZayHonoEnv>>>();
  private readonly summaries: LoadedPluginSummary[] = [];
  private readonly rollbackRecords = new Map<string, PluginRollbackRecord>();
  private readonly storeRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly adminRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly forwardedVars = new WeakMap<Request, Partial<ZayHonoVariables>>();
  private readonly logger: ZayLogger;
  private dispatchersAttached = false;

  constructor(private readonly deps: PluginLoaderDeps) {
    this.logger = deps.logger ?? defaultLogger;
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

    for (const [name, plugin] of this.loaded.entries()) {
      alreadyLoadedVersions.set(name, plugin.version);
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
        const loadedPlugin = this.loaded.get(name);

        if (loadedPlugin?.teardown) {
          try {
            await loadedPlugin.teardown();
          } catch (teardownErr) {
            this.logger.warn(`[zay:plugin] Failed to tear down plugin "${name}" during rollback`, {
              error: getErrorMessage(teardownErr),
            });
          }
        }

        this.rollbackPluginResources(name);
        this.loaded.delete(name);
        const summaryIndex = this.summaries.findIndex((s) => s.name === name);

        if (summaryIndex >= 0) {
          this.summaries.splice(summaryIndex, 1);
        }
      }

      throw err;
    }

    return this.list();
  }

  private rollbackPluginResources(pluginName: string): void {
    const record = this.rollbackRecords.get(pluginName);

    if (!record) {
      return;
    }

    this.rollbackRecords.delete(pluginName);

    for (let i = record.cronJobs.length - 1; i >= 0; i--) {
      this.deps.cron.unschedule?.(record.cronJobs[i]!);
    }

    for (let i = record.eventUnsubscribers.length - 1; i >= 0; i--) {
      try {
        record.eventUnsubscribers[i]!();
      } catch (err) {
        this.logger.warn(
          `[zay:plugin] Event unsubscribe failed during rollback for "${pluginName}"`,
          { error: getErrorMessage(err) },
        );
      }
    }

    for (let i = record.publicConfig.length - 1; i >= 0; i--) {
      const configRecord = record.publicConfig[i]!;

      if (configRecord.existed && configRecord.previous !== undefined) {
        this.deps.publicPluginConfig[configRecord.namespace] = configRecord.previous;
      } else {
        delete this.deps.publicPluginConfig[configRecord.namespace];
      }
    }

    for (let i = record.providers.length - 1; i >= 0; i--) {
      record.providers[i]!();
    }

    for (let i = record.storePaths.length - 1; i >= 0; i--) {
      const storePath = record.storePaths[i]!;
      this.storeRouters.delete(storePath);
      this.deps.lifecycleTracker?.releaseRoute("store", storePath, pluginName);
    }

    for (let i = record.adminPaths.length - 1; i >= 0; i--) {
      const adminPath = record.adminPaths[i]!;
      this.adminRouters.delete(adminPath);
      this.deps.lifecycleTracker?.releaseRoute("admin", adminPath, pluginName);
    }

    for (let i = record.roles.length - 1; i >= 0; i--) {
      const roleSnap = record.roles[i]!;

      if (roleSnap.previous !== undefined) {
        this.deps.rbac.registerRole(roleSnap.previous);
      } else {
        this.deps.rbac.deleteRole(roleSnap.id);
      }
    }

    for (let i = record.permissions.length - 1; i >= 0; i--) {
      const permSnap = record.permissions[i]!;

      if (permSnap.previous !== undefined) {
        this.deps.rbac.registerPermissions([permSnap.previous]);
      } else {
        this.deps.rbac.unregisterPermission(permSnap.key);
      }
    }

    for (let i = record.links.length - 1; i >= 0; i--) {
      this.deps.linkRegistry.unregister(record.links[i]!);
    }

    for (let i = record.tables.length - 1; i >= 0; i--) {
      const tableRecord = record.tables[i]!;

      if (tableRecord.existed) {
        this.deps.mergedTables[tableRecord.key] = tableRecord.previous;
      } else {
        delete this.deps.mergedTables[tableRecord.key];
      }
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

      if (range !== "*" && !satisfiesSemverRange(loadedDep.version, range)) {
        throw new Error(
          `Plugin "${plugin.name}" requires dependency "${depName}" (${range}), loaded "${loadedDep.version}"`,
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

    const rollback: PluginRollbackRecord = {
      tables: [],
      links: [],
      permissions: [],
      roles: [],
      storePaths: [],
      adminPaths: [],
      providers: [],
      eventUnsubscribers: [],
      cronJobs: [],
      publicConfig: [],
    };
    this.rollbackRecords.set(plugin.name, rollback);

    const registerTables = (tables: Record<string, unknown>): void => {
      for (const [key, table] of Object.entries(tables)) {
        rollback.tables.push({
          key,
          existed: Object.hasOwn(this.deps.mergedTables, key),
          previous: this.deps.mergedTables[key],
        });
        this.deps.mergedTables[key] = table;
        summary.tableNames.push(key);
      }
    };

    const registerLinks = (links: ModuleLinkDefinition[]): void => {
      for (const link of links) {
        this.deps.linkRegistry.register(link);
        rollback.links.push(link.tableName);
        rollback.tables.push({
          key: link.tableName,
          existed: Object.hasOwn(this.deps.mergedTables, link.tableName),
          previous: this.deps.mergedTables[link.tableName],
        });
        this.deps.mergedTables[link.tableName] = link.table;
        summary.linkNames.push(link.tableName);
      }
    };

    const trackedProviders: ProviderRegistryLike = {
      register: <K extends ProviderKind>(kind: K, provider: ProviderMap[K]) => {
        const previousDefault = this.deps.providers.getDefaultId(kind);
        this.deps.providers.register(kind, provider);
        rollback.providers.push(() => {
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
        rollback.providers.push(() => {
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

    const trackedEvents = {
      emit: this.deps.events.emit.bind(this.deps.events),
      subscribe: <K extends keyof ZayEventMap>(
        event: K,
        subscriber: EventSubscriber<ZayEventMap[K]>,
      ) => {
        const unsub = this.deps.events.subscribe(event, subscriber);
        rollback.eventUnsubscribers.push(unsub);

        return unsub;
      },
    };

    const trackedCron: CronSchedulerLike = {
      schedule: (name, pattern, handler) => {
        this.deps.cron.schedule(name, pattern, handler);
        rollback.cronJobs.push(name);
      },
      unschedule: (name) => this.deps.cron.unschedule?.(name) ?? false,
      trigger: (name) => this.deps.cron.trigger(name),
      list: () => this.deps.cron.list(),
      start: () => this.deps.cron.start(),
      stopAll: () => this.deps.cron.stopAll(),
    };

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
          rollback.permissions.push({ key: perm.key, previous: existingPerms.get(perm.key) });
        }

        this.deps.rbac.registerPermissions(plugin.permissions);
      }

      if (plugin.roles) {
        const existingRoles = new Map(this.deps.rbac.listRoles().map((r) => [r.id, r]));

        for (const role of plugin.roles) {
          rollback.roles.push({ id: role.id, previous: existingRoles.get(role.id) });
          this.deps.rbac.registerRole(role);
        }
      }

      const ctx: ZayPluginContext<Hono<ZayHonoEnv>> = {
        pluginName: plugin.name,
        providers: trackedProviders,
        workflows: this.deps.workflows,
        events: trackedEvents,
        cron: trackedCron,
        rbac: this.deps.rbac,
        remoteQuery: this.deps.remoteQuery,
        mountStoreRouter: (basePath, router) => {
          this.attachRouteDispatchers();
          const normalized = normalizeRoutePath(basePath);
          this.deps.lifecycleTracker?.claimRoute("store", normalized, plugin.name);
          this.storeRouters.set(normalized, this.wrapSubRouter(router));
          rollback.storePaths.push(normalized);
          summary.mountedStorePaths.push(`/store${normalized}`);
        },
        mountAdminRouter: (basePath, router) => {
          this.attachRouteDispatchers();
          const normalized = normalizeRoutePath(basePath);
          this.deps.lifecycleTracker?.claimRoute("admin", normalized, plugin.name);
          this.adminRouters.set(normalized, this.wrapSubRouter(router));
          rollback.adminPaths.push(normalized);
          summary.mountedAdminPaths.push(`/admin${normalized}`);
        },
        registerTables,
        registerLinks,
        registerPublicConfig: (namespace, data) => {
          const key = namespace.trim();

          if (!key) {
            return;
          }

          const existed = Object.hasOwn(this.deps.publicPluginConfig, key);
          rollback.publicConfig.push({
            namespace: key,
            existed,
            previous: existed ? { ...this.deps.publicPluginConfig[key] } : undefined,
          });
          this.deps.publicPluginConfig[key] = {
            ...(this.deps.publicPluginConfig[key] ?? {}),
            ...data,
          };
        },
        registerRuntimeAdapters: (adapters) => {
          this.deps.registerRuntimeAdapters?.(adapters);
        },
      };

      await plugin.setup(ctx);
      this.loaded.set(plugin.name, plugin);
      this.summaries.push(summary);

      return summary;
    } catch (err) {
      this.rollbackPluginResources(plugin.name);
      throw err;
    }
  }

  list(): LoadedPluginSummary[] {
    return [...this.summaries];
  }

  async teardownAll(): Promise<void> {
    const plugins = Array.from(this.loaded.values()).reverse();
    const errors: string[] = [];

    for (const plugin of plugins) {
      if (plugin.teardown) {
        try {
          await plugin.teardown();
        } catch (err) {
          errors.push(`${plugin.name}: ${getErrorMessage(err)}`);
        }
      }

      this.rollbackPluginResources(plugin.name);
      this.loaded.delete(plugin.name);
    }

    this.summaries.length = 0;

    if (errors.length > 0) {
      throw new Error(`Plugin teardown errors: ${errors.join("; ")}`);
    }
  }
}
