import { LinkRegistry } from "@zay/db/internal";
import { definePlugin } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { InMemoryEventBus } from "#events/event-bus";
import { ExtensionLifecycleTracker } from "#kernel/lifecycle";
import type { ZayLogger } from "#kernel/logger";
import { PluginLoader } from "#kernel/plugins/plugin-loader";
import { FlatRateTaxProvider } from "#providers/defaults/flat-rate-tax-provider";
import { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import { RbacService } from "#rbac/rbac-service";
import { createWorkflow } from "#workflow/builders";
import { WorkflowEngine } from "#workflow/engine";

function createTestPluginLoader(options?: {
  logger?: ZayLogger;
  lifecycleTracker?: ExtensionLifecycleTracker;
}) {
  const storeApp = new Hono<ZayHonoEnv>();
  const adminApp = new Hono<ZayHonoEnv>();
  const providers = new ProviderRegistry();
  const events = new InMemoryEventBus();
  const rbac = new RbacService();
  const workflows = new WorkflowEngine();
  const linkRegistry = new LinkRegistry(
    [] as unknown as ConstructorParameters<typeof LinkRegistry>[0],
  );
  const remoteQuery = { graph: async () => [] } as unknown as ConstructorParameters<
    typeof PluginLoader
  >[0]["remoteQuery"];
  const cron = {
    schedule: vi.fn(),
    unschedule: vi.fn().mockReturnValue(true),
    trigger: vi.fn(),
    list: () => [],
    start: vi.fn(),
    stopAll: vi.fn(),
  };
  const mergedTables: Record<string, unknown> = {};
  const publicPluginConfig: Record<string, Record<string, unknown>> = {};

  const loader = new PluginLoader({
    coreVersion: "0.1.0",
    storeApp,
    adminApp,
    providers,
    workflows,
    events,
    cron,
    rbac,
    linkRegistry,
    remoteQuery,
    mergedTables,
    publicPluginConfig,
    lifecycleTracker: options?.lifecycleTracker,
    logger: options?.logger,
  });

  return {
    loader,
    providers,
    workflows,
    events,
    cron,
    rbac,
    storeApp,
    adminApp,
    mergedTables,
    publicPluginConfig,
  };
}

describe("PluginLoader Unit", () => {
  it("sorts plugins by declared dependencies and rejects cycles and version mismatches", async () => {
    const order: string[] = [];
    const { loader } = createTestPluginLoader();

    const base = definePlugin({
      name: "@acme/base",
      version: "1.2.0",
      setup() {
        order.push("base");
      },
    });
    const ext = definePlugin({
      name: "@acme/ext",
      version: "1.0.0",
      dependencies: { "@acme/base": "^1.0.0" },
      setup() {
        order.push("ext");
      },
    });

    const summaries = await loader.loadAll([ext, base]);
    expect(order).toEqual(["base", "ext"]);
    expect(summaries.map((s) => s.name)).toEqual(["@acme/base", "@acme/ext"]);

    const { loader: badVersionLoader } = createTestPluginLoader();
    await expect(
      badVersionLoader.loadAll([
        base,
        definePlugin({
          name: "@acme/incompatible",
          version: "1.0.0",
          dependencies: { "@acme/base": "^2.0.0" },
          setup() {},
        }),
      ]),
    ).rejects.toThrow(/requires dependency "@acme\/base"/);

    const { loader: cyclicLoader } = createTestPluginLoader();
    await expect(
      cyclicLoader.loadAll([
        definePlugin({ name: "@acme/a", version: "1.0.0", dependencies: ["@acme/b"], setup() {} }),
        definePlugin({ name: "@acme/b", version: "1.0.0", dependencies: ["@acme/a"], setup() {} }),
      ]),
    ).rejects.toThrow(/Circular plugin dependency detected/);
  });

  it("restores replaced providers and logs teardown failures during batch rollback", async () => {
    const warn = vi.fn();
    const { loader, providers } = createTestPluginLoader({
      logger: {
        info: vi.fn(),
        warn,
        error: vi.fn(),
      },
    });

    const originalTax = new FlatRateTaxProvider(0.05, "Original");
    const overrideTax = new FlatRateTaxProvider(0.15, "Override");

    providers.register("tax", originalTax);

    const firstPlugin = definePlugin({
      name: "@acme/good",
      version: "1.0.0",
      setup(ctx) {
        ctx.providers.replace?.("tax", overrideTax);
      },
      teardown() {
        throw new Error("teardown boom");
      },
    });

    const failingPlugin = definePlugin({
      name: "@acme/broken",
      version: "1.0.0",
      dependencies: ["@acme/good"],
      setup() {
        throw new Error("setup failed");
      },
    });

    await expect(loader.loadAll([firstPlugin, failingPlugin])).rejects.toThrow("setup failed");
    expect(providers.get("tax", "flat-rate-tax")).toBe(originalTax);
    expect(warn).toHaveBeenCalledWith("[Plugin] Failed to tear down plugin during rollback", {
      pluginName: "@acme/good",
      error: expect.objectContaining({ message: "teardown boom" }),
    });
  });

  it("invokes teardown once and rolls back all acquired resources including workflow hooks and routes on partial setup failure", async () => {
    const lifecycleTracker = new ExtensionLifecycleTracker();
    const {
      loader,
      workflows,
      events,
      cron,
      storeApp,
      adminApp,
      mergedTables,
      publicPluginConfig,
    } = createTestPluginLoader({ lifecycleTracker });

    let teardownCalls = 0;
    let hookCalls = 0;
    let eventCalls = 0;

    const partialPlugin = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/partial",
      version: "1.0.0",
      setup(ctx) {
        ctx.registerTables({ partial_table: { __table: true } });
        ctx.registerPublicConfig("partial", { enabled: true });

        ctx.workflows.onHook("partial:before", () => {
          hookCalls += 1;
        });

        ctx.events.subscribe("order.placed", () => {
          eventCalls += 1;
        });

        ctx.cron.schedule("partial:job", "* * * * *", () => {});

        const storeRouter = new Hono<ZayHonoEnv>();
        storeRouter.get("/ping", (c) => c.json({ ok: true }));
        ctx.mountStoreRouter("/partial", storeRouter);

        const adminRouter = new Hono<ZayHonoEnv>();
        adminRouter.get("/ping", (c) => c.json({ ok: true }));
        ctx.mountAdminRouter("/partial", adminRouter);

        throw new Error("partial setup crash");
      },
      teardown() {
        teardownCalls += 1;
      },
    });

    await expect(loader.loadOne(partialPlugin)).rejects.toThrow("partial setup crash");

    expect(teardownCalls).toBe(1);
    expect(loader.list()).toHaveLength(0);
    expect(lifecycleTracker.getPhase("@acme/partial", "plugin")).toBe("shutdown");
    expect(mergedTables.partial_table).toBeUndefined();
    expect(publicPluginConfig.partial).toBeUndefined();
    expect(cron.unschedule).toHaveBeenCalledWith("partial:job");

    const wf = createWorkflow("partial", async () => "done");
    await workflows.execute(wf, {});
    expect(hookCalls).toBe(0);

    await events.emit("order.placed", { orderId: "ord_1" });
    expect(eventCalls).toBe(0);

    const storeRes = await storeApp.request("/partial/ping");
    expect(storeRes.status).toBe(404);

    const adminRes = await adminApp.request("/partial/ping");
    expect(adminRes.status).toBe(404);

    // Calling teardownAll after a failed loadOne must not invoke teardown again
    await loader.teardownAll();
    expect(teardownCalls).toBe(1);
  });

  it("invokes plugin.teardown() exactly once across concurrent teardownAll() calls", async () => {
    const lifecycleTracker = new ExtensionLifecycleTracker();
    const { loader, workflows } = createTestPluginLoader({ lifecycleTracker });

    let teardownCalls = 0;
    let hookCalls = 0;

    const slowTeardownPlugin = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/slow-teardown",
      version: "1.0.0",
      setup(ctx) {
        ctx.workflows.onHook("slow:before", () => {
          hookCalls += 1;
        });
      },
      async teardown() {
        teardownCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
      },
    });

    await loader.loadOne(slowTeardownPlugin);
    expect(lifecycleTracker.getPhase("@acme/slow-teardown", "plugin")).toBe("ready");

    await Promise.all([loader.teardownAll(), loader.teardownAll()]);

    expect(teardownCalls).toBe(1);
    expect(loader.list()).toHaveLength(0);
    expect(lifecycleTracker.getPhase("@acme/slow-teardown", "plugin")).toBe("shutdown");

    const wf = createWorkflow("slow", async () => "done");
    await workflows.execute(wf, {});
    expect(hookCalls).toBe(0);
  });

  it("rejects colliding store and admin routes even when lifecycleTracker is omitted", async () => {
    const { loader } = createTestPluginLoader();

    const first = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/route-owner",
      version: "1.0.0",
      setup(ctx) {
        const router = new Hono<ZayHonoEnv>();
        router.get("/info", (c) => c.json({ ok: true }));
        ctx.mountStoreRouter("/shared", router);
        ctx.mountAdminRouter("/shared", router);
      },
    });

    const collidingStore = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/store-collider",
      version: "1.0.0",
      setup(ctx) {
        ctx.mountStoreRouter("/shared", new Hono<ZayHonoEnv>());
      },
    });

    const collidingAdmin = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/admin-collider",
      version: "1.0.0",
      setup(ctx) {
        ctx.mountAdminRouter("/shared", new Hono<ZayHonoEnv>());
      },
    });

    await loader.loadOne(first);
    await expect(loader.loadOne(collidingStore)).rejects.toThrow(
      /attempted to mount colliding store route "\/shared"/,
    );
    await expect(loader.loadOne(collidingAdmin)).rejects.toThrow(
      /attempted to mount colliding admin route "\/shared"/,
    );
  });
});
