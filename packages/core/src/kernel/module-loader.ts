import type { ZayDbClient } from "@zay/db";
import type { LinkRegistry, RemoteQueryEngine } from "@zay/db/internal";
import {
  type CronSchedulerLike,
  type EventBusLike,
  type LoadedModuleSummary,
  type ModuleAdminMetadata,
  type ModuleContext,
  type ModuleDatabaseAccess,
  type ModuleDatabaseTransaction,
  type ModuleLinkDefinition,
  type ModuleServiceRegistryLike,
  type PermissionDefinition,
  type PermissionString,
  type RoleDefinition,
  validateModuleConfig,
  validateModuleManifest,
  ZAY_MODULE_SDK_VERSION,
  type ZayModule,
  type ZayModuleEntry,
} from "@zay/module-sdk";
import { satisfiesSemverRange } from "@zay/utils";
import { Hono } from "hono";
import type { DurableEventBus } from "../events/durable-event-bus.js";
import { handleKernelError } from "../http/utils.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { ZayHonoEnv, ZayHonoVariables } from "../rbac/middleware.js";
import type { RbacService } from "../rbac/rbac-service.js";
import type { WorkflowEngine } from "../workflow/engine.js";
import type { ExtensionLifecycleTracker } from "./lifecycle.js";
import {
  normalizeDependencies,
  normalizeRoutePath,
  sortByManifestDependencies,
} from "./loader-utils.js";
import { defaultLogger, type ZayLogger } from "./logger.js";
import {
  createScopedTableAccess,
  type ModuleDatabaseScope,
  validateModuleSqlScope,
} from "./module-db-guard.js";
import {
  prepareModuleMigrationPlan,
  validateModuleTableOwnership,
  withDedicatedConnection,
} from "./module-migrations.js";
import type { ModuleRegistry } from "./module-registry.js";
import {
  isModuleDeclaration,
  type ModuleServiceRegistry,
  resolveModuleDeclaration,
} from "./module-resolver.js";

export {
  type AppliedModuleMigrationRecord,
  applyModuleMigrations,
  computeMigrationChecksum,
  prepareModuleMigrationPlan,
  validateModuleTableOwnership,
} from "./module-migrations.js";
export { ModuleServiceRegistry } from "./module-resolver.js";

const DEFAULT_CORE_VERSION = "0.1.0";

export interface ModuleLoaderDeps {
  coreVersion?: string;
  sdkVersion?: string;
  baseDir?: string;
  dbClient?: ZayDbClient<Record<string, unknown>>;
  logger?: ZayLogger;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
  providers: ProviderRegistry;
  workflows: WorkflowEngine;
  events: DurableEventBus;
  cron: CronSchedulerLike;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  remoteQuery: RemoteQueryEngine;
  coreServices: Record<string, unknown>;
  mergedTables: Record<string, unknown>;
  publicPluginConfig: Record<string, Record<string, unknown>>;
  moduleRegistry: ModuleRegistry;
  moduleServices: ModuleServiceRegistry;
  adminExtensions: ModuleAdminMetadata[];
  lifecycleTracker?: ExtensionLifecycleTracker;
}

interface ResolvedModuleEntry {
  module: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>;
  rawOptions: Record<string, unknown>;
  validatedConfig: Record<string, unknown>;
}

interface ActiveModuleRecord {
  module: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>;
  ctx: ModuleContext<Hono<ZayHonoEnv>, Record<string, unknown>>;
  summary: LoadedModuleSummary;
  registeredTableKeys: string[];
  registeredLinkNames: string[];
  registeredPermissionSnapshots: Array<{
    key: PermissionString;
    previous?: PermissionDefinition;
  }>;
  registeredRoleSnapshots: Array<{ id: string; previous?: RoleDefinition }>;
  registeredServiceKeys: string[];
  registeredStorePaths: string[];
  registeredAdminPaths: string[];
  registeredPublicConfigSnapshots: Array<{
    namespace: string;
    previous?: Record<string, unknown>;
  }>;
  registeredAdminCount: number;
  eventUnsubscribers: Array<() => void>;
  scheduledCronJobs: string[];
}

export class ModuleLoader {
  private readonly loaded = new Map<string, ActiveModuleRecord>();
  private readonly storeRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly adminRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly forwardedVars = new WeakMap<Request, Partial<ZayHonoVariables>>();
  private readonly logger: ZayLogger;
  private dispatchersAttached = false;
  private started = false;

  constructor(private readonly deps: ModuleLoaderDeps) {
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

  private createDatabaseAccess(
    moduleName: string,
    tablePrefix: string,
    ownedTables: string[],
    readAccess: string[] = [],
    trustLevel: "scoped" | "trusted" = "scoped",
  ): ModuleDatabaseAccess {
    const dbClient = this.deps.dbClient;
    const logger = this.logger;
    const scope: ModuleDatabaseScope = {
      moduleName,
      tablePrefix,
      ownedTables: [...ownedTables],
      readAccess: [...readAccess],
      trustLevel,
    };

    const assertClient = (): ZayDbClient<Record<string, unknown>> => {
      if (!dbClient) {
        throw new Error(
          `Module "${moduleName}" attempted database access, but no dbClient is configured`,
        );
      }

      return dbClient;
    };

    const rootExecutor = {
      async query<TRow = Record<string, unknown>>(
        sql: string,
        params?: unknown[],
      ): Promise<{ rows: TRow[] }> {
        validateModuleSqlScope(sql, scope);
        const client = assertClient();
        const res = await client.pool.query(sql, params);

        return { rows: (res.rows ?? []) as TRow[] };
      },
    };

    return {
      tablePrefix,
      ownedTables: [...ownedTables],
      trustLevel,
      readAccess: [...readAccess],
      query: rootExecutor.query,
      table<TRow = Record<string, unknown>>(tableName: string) {
        return createScopedTableAccess<TRow>(rootExecutor, tableName, scope);
      },
      async transaction<T>(fn: (tx: ModuleDatabaseTransaction) => Promise<T>): Promise<T> {
        const client = assertClient();
        return withDedicatedConnection(client.pool, async (conn) => {
          await conn.query("BEGIN");

          try {
            const txExecutor = {
              async query<TRow = Record<string, unknown>>(
                sql: string,
                params?: unknown[],
              ): Promise<{ rows: TRow[] }> {
                validateModuleSqlScope(sql, scope);
                const res = await conn.query(sql, params);

                return { rows: (res.rows ?? []) as TRow[] };
              },
            };
            const tx: ModuleDatabaseTransaction = {
              query: txExecutor.query,
              table<TRow = Record<string, unknown>>(tableName: string) {
                return createScopedTableAccess<TRow>(txExecutor, tableName, scope);
              },
            };
            const result = await fn(tx);
            await conn.query("COMMIT");

            return result;
          } catch (err) {
            await conn.query("ROLLBACK").catch((rollbackErr) => {
              logger.warn(`[zay:module:${moduleName}] Transaction rollback failed:`, rollbackErr);
            });

            throw err;
          }
        });
      },
    };
  }

  private validateCompatibility(mod: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>): void {
    const coreVersion = this.deps.coreVersion ?? DEFAULT_CORE_VERSION;

    if (
      mod.manifest.compatibility?.core &&
      !satisfiesSemverRange(coreVersion, mod.manifest.compatibility.core)
    ) {
      throw new Error(
        `Module "${mod.manifest.name}" (${mod.manifest.version}) requires @zay/core matching "${mod.manifest.compatibility.core}", running "${coreVersion}"`,
      );
    }

    const sdkVersion = this.deps.sdkVersion ?? ZAY_MODULE_SDK_VERSION;

    if (
      mod.manifest.compatibility?.sdk &&
      !satisfiesSemverRange(sdkVersion, mod.manifest.compatibility.sdk)
    ) {
      throw new Error(
        `Module "${mod.manifest.name}" (${mod.manifest.version}) requires @zay/module-sdk matching "${mod.manifest.compatibility.sdk}", running "${sdkVersion}"`,
      );
    }
  }

  private async resolveEntries(entries: ZayModuleEntry[]): Promise<ResolvedModuleEntry[]> {
    const baseDir = this.deps.baseDir ?? process.cwd();
    const resolvedList: ResolvedModuleEntry[] = [];

    for (const entry of entries) {
      const moduleDefinition = isModuleDeclaration(entry)
        ? await resolveModuleDeclaration(entry, baseDir)
        : (entry as ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>);

      const normalizedManifest = validateModuleManifest(moduleDefinition.manifest);
      const normalizedModule: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>> = {
        ...moduleDefinition,
        manifest: normalizedManifest,
      };

      this.validateCompatibility(normalizedModule);
      const rawOptions = isModuleDeclaration(entry) ? (entry.options ?? {}) : {};
      const validatedConfig = validateModuleConfig(
        normalizedModule.configSchema,
        rawOptions,
        normalizedManifest.name,
      );

      resolvedList.push({
        module: normalizedModule,
        rawOptions,
        validatedConfig,
      });
    }

    return resolvedList;
  }

  async loadAll(entries: ZayModuleEntry[]): Promise<LoadedModuleSummary[]> {
    if (entries.length === 0) {
      return this.list();
    }

    this.attachRouteDispatchers();

    const resolved = await this.resolveEntries(entries);
    const alreadyLoadedVersions = new Map<string, string>();

    for (const [name, rec] of this.loaded.entries()) {
      alreadyLoadedVersions.set(name, rec.module.manifest.version);
    }

    const ordered = sortByManifestDependencies({
      kindLabel: "module",
      entries: resolved,
      alreadyLoadedVersions,
      getName: (item) => item.module.manifest.name,
      getVersion: (item) => item.module.manifest.version,
      getDependencies: (item) => item.module.manifest.dependencies,
      getOptionalDependencies: (item) => item.module.manifest.optionalDependencies,
    });

    const batchLoadedNames: string[] = [];

    try {
      for (const item of ordered) {
        await this.registerOne(item);
        batchLoadedNames.push(item.module.manifest.name);
      }

      return this.list();
    } catch (err) {
      for (const name of batchLoadedNames.reverse()) {
        await this.rollbackRecord(name);
      }

      throw err;
    }
  }

  private async rollbackRecord(name: string): Promise<void> {
    const rec = this.loaded.get(name);

    if (!rec) {
      return;
    }

    try {
      await rec.module.onShutdown?.(rec.ctx);
    } catch (err) {
      this.logger.warn(`[zay:module:${name}] Shutdown failed during rollback:`, err);
    }

    for (const unsub of rec.eventUnsubscribers) {
      try {
        unsub();
      } catch (err) {
        this.logger.warn(`[zay:module:${name}] Event unsubscribe failed during rollback:`, err);
      }
    }

    for (const jobName of rec.scheduledCronJobs) {
      this.deps.cron.unschedule?.(jobName);
    }

    for (const storePath of rec.registeredStorePaths) {
      this.storeRouters.delete(storePath);
      this.deps.lifecycleTracker?.releaseRoute("store", storePath, name);
    }

    for (const adminPath of rec.registeredAdminPaths) {
      this.adminRouters.delete(adminPath);
      this.deps.lifecycleTracker?.releaseRoute("admin", adminPath, name);
    }

    for (const snap of rec.registeredPublicConfigSnapshots.reverse()) {
      if (snap.previous !== undefined) {
        this.deps.publicPluginConfig[snap.namespace] = snap.previous;
      } else {
        delete this.deps.publicPluginConfig[snap.namespace];
      }
    }

    for (const permSnap of rec.registeredPermissionSnapshots.reverse()) {
      if (permSnap.previous !== undefined) {
        this.deps.rbac.registerPermissions([permSnap.previous]);
      } else {
        this.deps.rbac.unregisterPermission(permSnap.key);
      }
    }

    for (const roleSnap of rec.registeredRoleSnapshots.reverse()) {
      if (roleSnap.previous !== undefined) {
        this.deps.rbac.registerRole(roleSnap.previous);
      } else {
        this.deps.rbac.deleteRole(roleSnap.id);
      }
    }

    for (const linkName of rec.registeredLinkNames) {
      this.deps.linkRegistry.unregister(linkName);
    }

    for (const tableKey of rec.registeredTableKeys) {
      delete this.deps.mergedTables[tableKey];
    }

    for (const svcKey of rec.registeredServiceKeys) {
      this.deps.moduleServices.unregister(svcKey);
    }

    if (rec.registeredAdminCount > 0) {
      this.deps.adminExtensions.splice(
        this.deps.adminExtensions.length - rec.registeredAdminCount,
        rec.registeredAdminCount,
      );
    }

    this.deps.moduleRegistry.unregister(name);
    this.loaded.delete(name);
  }

  private async registerOne(item: ResolvedModuleEntry): Promise<LoadedModuleSummary> {
    const { module: mod, validatedConfig } = item;
    const { manifest } = mod;

    const migrationPlan = prepareModuleMigrationPlan(mod);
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

    const registeredTableKeys: string[] = [];
    const registeredLinkNames: string[] = [];
    const registeredPermissionSnapshots: ActiveModuleRecord["registeredPermissionSnapshots"] = [];
    const registeredRoleSnapshots: ActiveModuleRecord["registeredRoleSnapshots"] = [];
    const registeredServiceKeys: string[] = [];
    const registeredStorePaths: string[] = [];
    const registeredAdminPaths: string[] = [];
    const registeredPublicConfigSnapshots: ActiveModuleRecord["registeredPublicConfigSnapshots"] =
      [];
    const eventUnsubscribers: Array<() => void> = [];
    const scheduledCronJobs: string[] = [];
    let registeredAdminCount = 0;

    const registerTables = (tables: Record<string, unknown>): void => {
      validateModuleTableOwnership(manifest.name, migrationPlan.tablePrefix, Object.keys(tables));

      for (const [key, table] of Object.entries(tables)) {
        if (key in this.deps.mergedTables) {
          throw new Error(
            `Module "${manifest.name}" attempted to register colliding table "${key}"`,
          );
        }

        this.deps.mergedTables[key] = table;
        registeredTableKeys.push(key);
        summary.tableNames.push(key);
      }
    };

    const registerLinks = (links: ModuleLinkDefinition[]): void => {
      validateModuleTableOwnership(
        manifest.name,
        migrationPlan.tablePrefix,
        links.map((l) => l.tableName),
      );

      for (const link of links) {
        if (link.tableName in this.deps.mergedTables) {
          throw new Error(
            `Module "${manifest.name}" attempted to register colliding link table "${link.tableName}"`,
          );
        }

        this.deps.linkRegistry.register(link);
        this.deps.mergedTables[link.tableName] = link.table;
        registeredLinkNames.push(link.tableName);
        registeredTableKeys.push(link.tableName);
        summary.linkNames.push(link.tableName);
      }
    };

    const scopedServices: ModuleServiceRegistryLike = {
      register: (key, service) => {
        this.deps.moduleServices.register(key, service);
        registeredServiceKeys.push(key);
      },
      get: (key) => this.deps.moduleServices.get(key),
      has: (key) => this.deps.moduleServices.has(key),
      list: () => this.deps.moduleServices.list(),
    };

    const scopedEvents: EventBusLike = {
      subscribe: (event, handler) => {
        const unsub = this.deps.events.subscribe(event, handler);
        eventUnsubscribers.push(unsub);

        return unsub;
      },
      emit: (event, payload) => this.deps.events.emit(event, payload),
    };

    const scopedCron: CronSchedulerLike = {
      schedule: (name, expression, handler) => {
        this.deps.cron.schedule(name, expression, handler);
        scheduledCronJobs.push(name);
      },
      unschedule: (name) => this.deps.cron.unschedule?.(name) ?? false,
      trigger: (name) => this.deps.cron.trigger(name),
      list: () => this.deps.cron.list(),
      start: () => this.deps.cron.start(),
      stopAll: () => this.deps.cron.stopAll(),
    };

    const registerAdminExtension = (ext: ModuleAdminMetadata): void => {
      this.deps.adminExtensions.push(ext);
      registeredAdminCount++;
    };

    const dbAccess = this.createDatabaseAccess(
      manifest.name,
      migrationPlan.tablePrefix,
      migrationPlan.ownedTables,
      manifest.readAccess ?? [],
      manifest.trustLevel ?? "scoped",
    );

    const ctx: ModuleContext<Hono<ZayHonoEnv>, Record<string, unknown>> = {
      moduleName: manifest.name,
      moduleVersion: manifest.version,
      distribution: manifest.distribution ?? "private",
      config: validatedConfig,
      db: dbAccess,
      services: scopedServices,
      coreServices: this.deps.coreServices,
      providers: this.deps.providers,
      workflows: this.deps.workflows,
      events: scopedEvents,
      cron: scopedCron,
      rbac: this.deps.rbac,
      remoteQuery: this.deps.remoteQuery,
      mountStoreRouter: (basePath, router) => {
        const normalized = normalizeRoutePath(basePath);

        if (this.storeRouters.has(normalized)) {
          throw new Error(
            `Module "${manifest.name}" attempted to mount colliding store route "${normalized}"`,
          );
        }

        this.deps.lifecycleTracker?.claimRoute("store", normalized, manifest.name);
        this.storeRouters.set(normalized, this.wrapSubRouter(router));
        registeredStorePaths.push(normalized);
        summary.mountedStorePaths.push(`/store${normalized}`);
      },
      mountAdminRouter: (basePath, router) => {
        const normalized = normalizeRoutePath(basePath);

        if (this.adminRouters.has(normalized)) {
          throw new Error(
            `Module "${manifest.name}" attempted to mount colliding admin route "${normalized}"`,
          );
        }

        this.deps.lifecycleTracker?.claimRoute("admin", normalized, manifest.name);
        this.adminRouters.set(normalized, this.wrapSubRouter(router));
        registeredAdminPaths.push(normalized);
        summary.mountedAdminPaths.push(`/admin${normalized}`);
      },
      registerTables,
      registerLinks,
      registerPublicConfig: (namespace, data) => {
        const key = namespace.trim();

        if (!key) {
          return;
        }

        const previous = this.deps.publicPluginConfig[key]
          ? { ...this.deps.publicPluginConfig[key] }
          : undefined;
        registeredPublicConfigSnapshots.push({
          namespace: key,
          previous,
        });
        this.deps.publicPluginConfig[key] = {
          ...(this.deps.publicPluginConfig[key] ?? {}),
          ...data,
        };
      },
      registerAdminExtension,
    };

    const activeRecord: ActiveModuleRecord = {
      module: mod,
      ctx,
      summary,
      registeredTableKeys,
      registeredLinkNames,
      registeredPermissionSnapshots,
      registeredRoleSnapshots,
      registeredServiceKeys,
      registeredStorePaths,
      registeredAdminPaths,
      registeredPublicConfigSnapshots,
      get registeredAdminCount() {
        return registeredAdminCount;
      },
      eventUnsubscribers,
      scheduledCronJobs,
    };
    this.loaded.set(manifest.name, activeRecord);

    try {
      if (mod.database?.tables) {
        registerTables(mod.database.tables);
      }

      if (mod.links) {
        registerLinks(mod.links);
      }

      if (mod.permissions) {
        const existingPerms = new Map(this.deps.rbac.listPermissions().map((p) => [p.key, p]));

        for (const p of mod.permissions) {
          registeredPermissionSnapshots.push({
            key: p.key,
            previous: existingPerms.get(p.key),
          });
        }

        this.deps.rbac.registerPermissions(mod.permissions);
      }

      if (mod.roles) {
        const existingRoles = new Map(this.deps.rbac.listRoles().map((r) => [r.id, r]));

        for (const role of mod.roles) {
          registeredRoleSnapshots.push({
            id: role.id,
            previous: existingRoles.get(role.id),
          });
          this.deps.rbac.registerRole(role);
        }
      }

      if (mod.admin) {
        registerAdminExtension(mod.admin);
      }

      await mod.register?.(ctx);
      this.deps.moduleRegistry.register(summary);

      return summary;
    } catch (err) {
      await this.rollbackRecord(manifest.name);
      throw err;
    }
  }

  async startAll(): Promise<void> {
    if (this.started) {
      return;
    }

    const startedRecords: ActiveModuleRecord[] = [];

    for (const rec of this.loaded.values()) {
      try {
        await rec.module.onStart?.(rec.ctx);
        startedRecords.push(rec);
      } catch (err) {
        try {
          await rec.module.onShutdown?.(rec.ctx);
        } catch (shutdownErr) {
          this.logger.warn(
            `[zay:module:${rec.module.manifest.name}] Shutdown failed after start error:`,
            shutdownErr,
          );
        }

        for (const prior of startedRecords.reverse()) {
          try {
            await prior.module.onShutdown?.(prior.ctx);
          } catch (shutdownErr) {
            this.logger.warn(
              `[zay:module:${prior.module.manifest.name}] Rollback shutdown failed:`,
              shutdownErr,
            );
          }
        }

        throw err;
      }
    }

    this.started = true;
  }

  async healthCheckAll(): Promise<void> {
    for (const rec of this.loaded.values()) {
      await rec.module.onHealthCheck?.(rec.ctx);
    }
  }

  async teardownAll(): Promise<void> {
    const names = Array.from(this.loaded.keys()).reverse();

    for (const name of names) {
      await this.rollbackRecord(name);
    }

    this.started = false;
  }

  list(): LoadedModuleSummary[] {
    return this.deps.moduleRegistry.list();
  }
}
