import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { LinkRegistry } from "@zay/db/internal";
import { defineModule } from "@zay/module-sdk";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CronScheduler } from "#cron/scheduler";
import type { DurableEventBus } from "#events/durable-event-bus";
import {
  applyModuleMigrations,
  ModuleLoader,
  ModuleServiceRegistry,
  prepareModuleMigrationPlan,
} from "#kernel/module-loader";
import { ModuleRegistry } from "#kernel/module-registry";
import { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import { RbacService } from "#rbac/rbac-service";
import { WorkflowEngine } from "#workflow/engine";

function createTestLoaderDeps(baseDir?: string) {
  const storeApp = new Hono<ZayHonoEnv>();
  const adminApp = new Hono<ZayHonoEnv>();
  adminApp.use("*", async (c, next) => {
    c.set("principal", { id: "admin_test", email: "admin@zay.test", roles: ["super_admin"] });
    await next();
  });
  const rbac = new RbacService({} as unknown as ConstructorParameters<typeof RbacService>[0]);
  const events = {} as DurableEventBus;
  const cron = {} as CronScheduler;
  const linkRegistry = new LinkRegistry(
    [] as unknown as ConstructorParameters<typeof LinkRegistry>[0],
  );
  const remoteQuery = { graph: async () => [] } as unknown as ConstructorParameters<
    typeof ModuleLoader
  >[0]["remoteQuery"];
  const mergedTables: Record<string, unknown> = {};
  const publicPluginConfig: Record<string, Record<string, unknown>> = {};
  const moduleRegistry = new ModuleRegistry();
  const moduleServices = new ModuleServiceRegistry();
  const adminExtensions: ConstructorParameters<typeof ModuleLoader>[0]["adminExtensions"] = [];

  const loader = new ModuleLoader({
    coreVersion: "0.1.0",
    sdkVersion: "0.1.0",
    baseDir,
    storeApp,
    adminApp,
    providers: new ProviderRegistry(),
    workflows: new WorkflowEngine(),
    events,
    cron,
    rbac,
    linkRegistry,
    remoteQuery,
    coreServices: { product: { name: "ProductService" } },
    mergedTables,
    publicPluginConfig,
    moduleRegistry,
    moduleServices,
    adminExtensions,
  });

  return {
    loader,
    storeApp,
    adminApp,
    rbac,
    mergedTables,
    moduleRegistry,
    moduleServices,
    adminExtensions,
  };
}

describe("ModuleLoader & Module Lifecycle", () => {
  it("orders modules by dependencies, shares services, mounts routes, and runs lifecycle hooks", async () => {
    const { loader, storeApp, adminApp, rbac, moduleServices, adminExtensions } =
      createTestLoaderDeps();

    const order: string[] = [];

    const baseMod = defineModule<Hono<ZayHonoEnv>>({
      manifest: {
        name: "base-reservations",
        version: "1.2.0",
        distribution: "public",
        capabilities: ["reservations"],
      },
      permissions: [
        { key: "reservations:read", description: "Read reservations", module: "base-reservations" },
      ],
      admin: {
        navigation: [{ id: "nav-res", label: "Reservations", path: "/reservations" }],
      },
      register(ctx) {
        order.push("register:base");
        ctx.services.register("reservations.service", { maxSeats: 40 });
        const router = new Hono<ZayHonoEnv>();
        router.get("/ping", (c) => c.json({ ok: true }));
        ctx.mountStoreRouter("reservations", router);
      },
      onStart() {
        order.push("start:base");
      },
      onHealthCheck() {
        order.push("health:base");
      },
      onShutdown() {
        order.push("shutdown:base");
      },
    });

    const dependentMod = defineModule<Hono<ZayHonoEnv>>({
      manifest: {
        name: "dining-loyalty",
        version: "0.1.0",
        distribution: "private",
        dependencies: { "base-reservations": "^1.0.0" },
      },
      register(ctx) {
        order.push("register:loyalty");
        const baseSvc = ctx.services.get<{ maxSeats: number }>("reservations.service");
        expect(baseSvc.maxSeats).toBe(40);
        expect(ctx.coreServices.product).toBeDefined();

        const adminRouter = new Hono<ZayHonoEnv>();
        adminRouter.get("/summary", (c) => c.json({ seats: baseSvc.maxSeats }));
        ctx.mountAdminRouter("loyalty", adminRouter);
      },
      onStart() {
        order.push("start:loyalty");
      },
      onHealthCheck() {
        order.push("health:loyalty");
      },
      onShutdown() {
        order.push("shutdown:loyalty");
      },
    });

    // Pass in reverse order to verify topological dependency sorting
    const loaded = await loader.loadAll([dependentMod, baseMod]);
    expect(loaded.map((m) => m.name)).toEqual(["base-reservations", "dining-loyalty"]);
    expect(rbac.listPermissions().some((p) => p.key === "reservations:read")).toBe(true);
    expect(adminExtensions).toHaveLength(1);
    expect(moduleServices.has("reservations.service")).toBe(true);

    const storeRes = await storeApp.request("/reservations/ping");
    expect(storeRes.status).toBe(200);
    const adminRes = await adminApp.request("/loyalty/summary");
    expect(adminRes.status).toBe(200);
    expect(await adminRes.json()).toEqual({ seats: 40 });

    await loader.startAll();
    await loader.healthCheckAll();
    await loader.teardownAll();

    expect(order).toEqual([
      "register:base",
      "register:loyalty",
      "start:base",
      "start:loyalty",
      "health:base",
      "health:loyalty",
      "shutdown:loyalty",
      "shutdown:base",
    ]);
  });

  it("rejects duplicate IDs, missing dependencies, and circular dependencies", async () => {
    const { loader } = createTestLoaderDeps();

    const modA = defineModule({ manifest: { name: "mod-a", version: "1.0.0" } });
    await expect(loader.loadAll([modA, modA])).rejects.toThrow(/Duplicate Zay module/);

    const modMissing = defineModule({
      manifest: {
        name: "mod-missing",
        version: "1.0.0",
        dependencies: ["non-existent"],
      },
    });
    await expect(loader.loadAll([modMissing])).rejects.toThrow(/missing module dependency/);

    const cyc1 = defineModule({
      manifest: { name: "cyc-1", version: "1.0.0", dependencies: ["cyc-2"] },
    });
    const cyc2 = defineModule({
      manifest: { name: "cyc-2", version: "1.0.0", dependencies: ["cyc-1"] },
    });
    await expect(loader.loadAll([cyc1, cyc2])).rejects.toThrow(/Circular module dependency/);
  });

  it("enforces core & SDK compatibility and validates configSchema", async () => {
    const { loader } = createTestLoaderDeps();

    const incompatible = defineModule({
      manifest: {
        name: "future-mod",
        version: "1.0.0",
        compatibility: { core: ">=9.0.0" },
      },
    });
    await expect(loader.loadAll([incompatible])).rejects.toThrow(/requires @zay\/core/);

    const withConfig = defineModule({
      manifest: { name: "cfg-mod", version: "1.0.0" },
      configSchema: z.object({ apiKey: z.string().min(5) }),
    });
    await expect(loader.loadAll([withConfig])).rejects.toThrow(
      /Invalid configuration for module "cfg-mod"/,
    );
  });

  it("accepts partial and hyphen compatibility ranges", async () => {
    const { loader } = createTestLoaderDeps();
    const ranges = ["^0.1", "0.1", ">=0.1", "0.1.0 - 0.9.0"];

    await loader.loadAll(
      ranges.map((core, index) =>
        defineModule({
          manifest: { name: `range-mod-${index}`, version: "1.0.0", compatibility: { core } },
        }),
      ),
    );

    const malformed = defineModule({
      manifest: { name: "bad-range", version: "1.0.0", compatibility: { core: "0.1.0, 0.2.0" } },
    });
    await expect(loader.loadAll([malformed])).rejects.toThrow(/requires @zay\/core/);
  });

  it("reports the real reason when a module cannot be resolved", async () => {
    const { loader } = createTestLoaderDeps();

    await expect(loader.loadAll([{ resolve: "zay-module-not-installed" }])).rejects.toThrow(
      /Failed to resolve Zay module "zay-module-not-installed": (?!Something went wrong)/,
    );
  });

  it("rolls back all registered resources (routes, RBAC, links, events, cron, config, tables, services) on failure", async () => {
    const storeApp = new Hono<ZayHonoEnv>();
    const adminApp = new Hono<ZayHonoEnv>();
    const rbac = new RbacService({} as unknown as ConstructorParameters<typeof RbacService>[0]);
    const { InMemoryEventBus } = await import("#events/event-bus");
    const events = new InMemoryEventBus() as unknown as DurableEventBus;
    const cron = new CronScheduler({ runWorker: false });
    const linkRegistry = new LinkRegistry(
      [] as unknown as ConstructorParameters<typeof LinkRegistry>[0],
    );
    const remoteQuery = { graph: async () => [] } as unknown as ConstructorParameters<
      typeof ModuleLoader
    >[0]["remoteQuery"];
    const mergedTables: Record<string, unknown> = {};
    const publicPluginConfig: Record<string, Record<string, unknown>> = {};
    const moduleRegistry = new ModuleRegistry();
    const moduleServices = new ModuleServiceRegistry();
    const adminExtensions: ConstructorParameters<typeof ModuleLoader>[0]["adminExtensions"] = [];

    const loader = new ModuleLoader({
      coreVersion: "0.1.0",
      sdkVersion: "0.1.0",
      storeApp,
      adminApp,
      providers: new ProviderRegistry(),
      workflows: new WorkflowEngine(),
      events,
      cron,
      rbac,
      linkRegistry,
      remoteQuery,
      coreServices: {},
      mergedTables,
      publicPluginConfig,
      moduleRegistry,
      moduleServices,
      adminExtensions,
    });

    let shutdownCalled = false;
    let eventFired = false;

    const goodMod = defineModule<Hono<ZayHonoEnv>>({
      manifest: { name: "good-mod", version: "1.0.0" },
      database: { tables: { mod_good_mod_items: { name: "mod_good_mod_items" } } },
      permissions: [{ key: "good:read", description: "Read good", module: "good-mod" }],
      roles: [
        { id: "good_role", name: "Good", description: "Good role", permissions: ["good:read"] },
      ],
      links: [
        {
          name: "good_product",
          tableName: "mod_good_mod_link",
          table: {},
          left: { module: "good", entity: "item" },
          right: { module: "product", entity: "product" },
        } as unknown as Parameters<typeof linkRegistry.register>[0],
      ],
      admin: { navigation: [{ id: "g", label: "Good", path: "/good" }] },
      register(ctx) {
        ctx.services.register("good.svc", {});
        ctx.registerPublicConfig("good", { enabled: true });

        const router = new Hono<ZayHonoEnv>();
        router.get("/ping", (c) => c.json({ ok: true }));
        ctx.mountStoreRouter("good", router);
        ctx.mountAdminRouter("good", router);

        ctx.events.subscribe("kernel.booted", () => {
          eventFired = true;
        });
        ctx.cron.schedule("good:tick", "*/5 * * * *", () => {});
      },
      onShutdown() {
        shutdownCalled = true;
      },
    });

    const failingMod = defineModule({
      manifest: { name: "failing-mod", version: "1.0.0", dependencies: ["good-mod"] },
      register() {
        throw new Error("boom during register");
      },
    });

    await expect(loader.loadAll([goodMod, failingMod])).rejects.toThrow(/boom during register/);
    expect(shutdownCalled).toBe(true);
    expect(mergedTables.mod_good_mod_items).toBeUndefined();
    expect(mergedTables.mod_good_mod_link).toBeUndefined();
    expect(linkRegistry.list()).toHaveLength(0);
    expect(rbac.listPermissions().some((p) => p.key === "good:read")).toBe(false);
    expect(rbac.listRoles().some((r) => r.id === "good_role")).toBe(false);
    expect(publicPluginConfig.good).toBeUndefined();
    expect(cron.list()).toHaveLength(0);
    expect(moduleRegistry.has("good-mod")).toBe(false);
    expect(moduleServices.has("good.svc")).toBe(false);
    expect(adminExtensions).toHaveLength(0);

    await events.emit("kernel.booted", { pluginCount: 0, moduleCount: 0 });
    expect(eventFired).toBe(false);

    expect((await storeApp.request("/good/ping")).status).toBe(404);
    expect((await adminApp.request("/good/ping")).status).toBe(404);
  });

  it("rejects tables that do not match the module tablePrefix", () => {
    const badTableMod = defineModule({
      manifest: { name: "rogue", version: "0.1.0" },
      database: {
        tables: { orders: {} },
      },
    });
    expect(() => prepareModuleMigrationPlan(badTableMod)).toThrow(
      /does not match its owned tablePrefix "mod_rogue_"/,
    );
  });

  it("discovers and loads local project modules via relative path", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "zay-local-mod-"));

    try {
      await writeFile(
        join(tempDir, "local-mod.mjs"),
        `export default function createLocalModule(options) {
          return {
            manifest: { name: "local-demo", version: "0.2.0", distribution: "private" },
            register(ctx) {
              ctx.services.register("local.greeting", options.greeting || "hi");
            },
          };
        }`,
        "utf8",
      );

      const { loader, moduleServices } = createTestLoaderDeps(tempDir);
      const loaded = await loader.loadAll([
        { resolve: "./local-mod.mjs", options: { greeting: "hello-zay" } },
      ]);
      expect(loaded).toHaveLength(1);
      expect(loaded[0]?.name).toBe("local-demo");
      expect(moduleServices.get("local.greeting")).toBe("hello-zay");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("prepares auditable migration plans and runs explicit migrations idempotently", async () => {
    const mod = defineModule({
      manifest: { name: "bookings", version: "0.1.0" },
      database: {
        tables: { mod_bookings_slots: {} },
        migrations: [
          {
            id: "0001_create_slots",
            description: "Create booking slots table",
            upSql: "CREATE TABLE IF NOT EXISTS mod_bookings_slots (id TEXT PRIMARY KEY);",
            downSql: "DROP TABLE IF EXISTS mod_bookings_slots;",
          },
        ],
      },
    });

    const plan = prepareModuleMigrationPlan(mod);
    expect(plan.autoRunAtStartup).toBe(false);
    expect(plan.tablePrefix).toBe("mod_bookings_");
    expect(plan.ownedTables).toEqual(["mod_bookings_slots"]);
    expect(plan.migrations).toEqual([
      { id: "0001_create_slots", description: "Create booking slots table", hasDownSql: true },
    ]);

    const executedSql: string[] = [];
    const appliedRows: Array<{ module_name: string; migration_id: string; checksum: string }> = [];
    let releasedCount = 0;
    const fakeConn = {
      async query(sql: string, params?: unknown[]) {
        executedSql.push(sql.trim());

        if (sql.includes("pg_try_advisory_lock")) {
          return { rows: [{ acquired: true }] };
        }

        if (sql.includes("SELECT module_name, migration_id")) {
          return { rows: [...appliedRows] };
        }

        if (sql.includes("INSERT INTO zay_module_migrations") && params) {
          appliedRows.push({
            module_name: String(params[0]),
            migration_id: String(params[1]),
            checksum: String(params[2] ?? ""),
          });
        }

        return { rows: [] };
      },
      release() {
        releasedCount++;
      },
    };
    const fakeDbClient = {
      pool: {
        async query() {
          throw new Error("Expected dedicated connection via pool.connect(), not pool.query()");
        },
        async connect() {
          return fakeConn;
        },
      },
      db: {} as unknown as Parameters<typeof applyModuleMigrations>[0]["db"],
      async close() {},
    };

    const first = await applyModuleMigrations(fakeDbClient, [
      { moduleName: "bookings", migrations: mod.database!.migrations! },
    ]);
    expect(first.applied).toHaveLength(1);
    expect(first.skipped).toHaveLength(0);
    expect(releasedCount).toBe(1);

    const second = await applyModuleMigrations(fakeDbClient, [
      { moduleName: "bookings", migrations: mod.database!.migrations! },
    ]);
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toHaveLength(1);
    expect(releasedCount).toBe(2);

    // Fail-closed when advisory lock cannot be acquired
    const lockedDbClient = {
      pool: {
        async query() {
          return { rows: [] };
        },
        async connect() {
          return {
            async query(sql: string) {
              if (sql.includes("pg_try_advisory_lock")) {
                return { rows: [{ acquired: false }] };
              }

              return { rows: [] };
            },
            release() {},
          };
        },
      },
      db: {} as unknown as Parameters<typeof applyModuleMigrations>[0]["db"],
      async close() {},
    };
    await expect(
      applyModuleMigrations(lockedDbClient, [
        { moduleName: "bookings", migrations: mod.database!.migrations! },
      ]),
    ).rejects.toThrow(/advisory lock/i);
  });

  it("uses a dedicated pool connection for ctx.db.transaction and rolls back onStart failures", async () => {
    const connQueries: string[] = [];
    let released = false;
    const dbClient = {
      pool: {
        async query() {
          throw new Error("transaction must use dedicated connect() client");
        },
        async connect() {
          return {
            async query(sql: string) {
              connQueries.push(sql);
              return { rows: [] };
            },
            release() {
              released = true;
            },
          };
        },
      },
      db: {} as unknown as Parameters<typeof applyModuleMigrations>[0]["db"],
      async close() {},
    };

    const storeApp = new Hono<ZayHonoEnv>();
    const adminApp = new Hono<ZayHonoEnv>();
    const rbac = new RbacService({} as unknown as ConstructorParameters<typeof RbacService>[0]);
    const { InMemoryEventBus } = await import("#events/event-bus");
    const events = new InMemoryEventBus() as unknown as DurableEventBus;
    const cron = new CronScheduler({ runWorker: false });
    const linkRegistry = new LinkRegistry(
      [] as unknown as ConstructorParameters<typeof LinkRegistry>[0],
    );

    const loader = new ModuleLoader({
      coreVersion: "0.1.0",
      sdkVersion: "0.1.0",
      dbClient,
      storeApp,
      adminApp,
      providers: new ProviderRegistry(),
      workflows: new WorkflowEngine(),
      events,
      cron,
      rbac,
      linkRegistry,
      remoteQuery: { graph: async () => [] } as unknown as ConstructorParameters<
        typeof ModuleLoader
      >[0]["remoteQuery"],
      coreServices: {},
      mergedTables: {},
      publicPluginConfig: {},
      moduleRegistry: new ModuleRegistry(),
      moduleServices: new ModuleServiceRegistry(),
      adminExtensions: [],
    });

    const shutdownOrder: string[] = [];
    const modA = defineModule({
      manifest: { name: "start-a", version: "1.0.0" },
      async register(ctx) {
        await ctx.db.transaction(async (tx) => {
          await tx.query("SELECT 1");
        });
      },
      onShutdown() {
        shutdownOrder.push("a");
      },
    });
    const modB = defineModule({
      manifest: { name: "start-b", version: "1.0.0", dependencies: ["start-a"] },
      onStart() {
        throw new Error("onStart failed");
      },
      onShutdown() {
        shutdownOrder.push("b");
      },
    });

    await loader.loadAll([modA, modB]);
    expect(connQueries).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(released).toBe(true);

    await expect(loader.startAll()).rejects.toThrow(/onStart failed/);
    expect(shutdownOrder).toEqual(["b", "a"]);
    expect(loader.getModuleStatus("start-b")).toBe("failed");
    expect(loader.getModuleStatus("start-a")).toBe("stopped");

    // Subsequent teardownAll() must NOT invoke onShutdown() a second time
    await loader.teardownAll();
    expect(shutdownOrder).toEqual(["b", "a"]);
    expect(loader.list()).toEqual([]);
  });

  it("loads a compiled dist/index.js module in plain Node without tsx and rejects unbuilt .ts in production", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "zay-node-prod-"));
    const execFileAsync = promisify(execFile);

    try {
      // 1. Built compiled module (dist/index.js)
      await mkdir(join(tempDir, "compiled-mod/dist"), { recursive: true });
      await writeFile(
        join(tempDir, "compiled-mod/package.json"),
        JSON.stringify({ name: "compiled-mod", version: "1.0.0", type: "module" }),
      );
      await writeFile(
        join(tempDir, "compiled-mod/dist/index.js"),
        `export default function createCompiled(opts = {}) {
          return {
            manifest: { name: "compiled-mod", version: "1.0.0", distribution: "public" },
            register(ctx) {
              ctx.services.register("compiled.val", opts.val || "ok");
            },
          };
        }\n`,
      );

      // 2. Plain Node subprocess (no tsx, no vitest) importing built @zay/core/internal & @zay/db/internal
      const coreDistUrl = pathToFileURL(resolve(process.cwd(), "dist/internal.js")).href;
      const dbDistUrl = pathToFileURL(resolve(process.cwd(), "../db/dist/internal.js")).href;
      const honoUrl = pathToFileURL(resolve(process.cwd(), "node_modules/hono/dist/index.js")).href;

      const runnerScript = `
        import { Hono } from ${JSON.stringify(honoUrl)};
        import { LinkRegistry } from ${JSON.stringify(dbDistUrl)};
        import { ModuleLoader, ModuleRegistry, ModuleServiceRegistry, RbacService, ProviderRegistry, WorkflowEngine, CronScheduler } from ${JSON.stringify(coreDistUrl)};
        const loader = new ModuleLoader({
          coreVersion: "0.1.0",
          sdkVersion: "0.1.0",
          baseDir: ${JSON.stringify(tempDir)},
          storeApp: new Hono(),
          adminApp: new Hono(),
          providers: new ProviderRegistry(),
          workflows: new WorkflowEngine(),
          events: { subscribe: () => () => {}, emit: async () => {} },
          cron: new CronScheduler({ runWorker: false }),
          rbac: new RbacService({}),
          linkRegistry: new LinkRegistry([]),
          remoteQuery: { graph: async () => [] },
          coreServices: {},
          mergedTables: {},
          publicPluginConfig: {},
          moduleRegistry: new ModuleRegistry(),
          moduleServices: new ModuleServiceRegistry(),
          adminExtensions: [],
        });
        const loaded = await loader.loadAll([{ resolve: "./compiled-mod", options: { val: "prod-ok" } }]);
        await loader.startAll();
        console.log(JSON.stringify({ name: loaded[0].name, val: loader.deps?.moduleServices?.get?.("compiled.val") ?? "loaded" }));
        await loader.teardownAll();
      `;
      const runnerPath = join(tempDir, "run-plain-node.mjs");
      await writeFile(runnerPath, runnerScript, "utf8");

      const { stdout } = await execFileAsync(process.execPath, [runnerPath], {
        env: { ...process.env, NODE_ENV: "production" },
      });
      expect(JSON.parse(stdout.trim()).name).toBe("compiled-mod");

      // 3. Reject unbuilt .ts-only module when NODE_ENV=production
      await mkdir(join(tempDir, "ts-only/src"), { recursive: true });
      await writeFile(
        join(tempDir, "ts-only/src/index.ts"),
        `export default { manifest: { name: "ts-only", version: "1.0.0" } };`,
      );
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = "production";

      try {
        const { loader } = createTestLoaderDeps(tempDir);
        await expect(loader.loadAll([{ resolve: "./ts-only" }])).rejects.toThrow(
          /NODE_ENV=production/,
        );
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("tracks registered modules, rejects duplicates, and exposes migration plans in ModuleRegistry", () => {
    const registry = new ModuleRegistry();
    const summary = {
      name: "restaurant",
      version: "0.1.0",
      distribution: "private" as const,
      capabilities: ["reservations"],
      dependencies: [],
      mountedStorePaths: ["/store/restaurant"],
      mountedAdminPaths: ["/admin/restaurant"],
      tableNames: ["mod_restaurant_tables"],
      linkNames: [],
      permissions: ["restaurant:read"],
      migrationPlan: {
        moduleName: "restaurant",
        moduleVersion: "0.1.0",
        tablePrefix: "mod_restaurant_",
        ownedTables: ["mod_restaurant_tables"],
        migrations: [{ id: "0001_init", hasDownSql: true }],
        autoRunAtStartup: false as const,
      },
    };
    registry.register(summary);
    expect(registry.has("restaurant")).toBe(true);
    expect(registry.getMigrationPlans()).toHaveLength(1);
    expect(registry.getMigrationPlans()[0]?.autoRunAtStartup).toBe(false);
    expect(() => registry.register(summary)).toThrow(/Duplicate module registration/);
  });
});
