import { defineLink } from "@zay/db";
import { definePlugin } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { getKernelInternals } from "../src/kernel/create-kernel.js";
import { requirePermission, type ZayHonoEnv } from "../src/rbac/middleware.js";
import { createTestDbClient, createTestZayKernel } from "./helpers/test-db.js";

describe("createZayKernel & PluginLoader Integration", () => {
  it("loads plugins, merges links/permissions, mounts store/admin routes, and runs cron/events", async () => {
    const eventsReceived: string[] = [];
    let cronTicks = 0;

    const loyaltyLink = defineLink(
      { module: "customer", entity: "customer" },
      { module: "loyalty", entity: "loyalty_account" },
    );

    const loyaltyPlugin = definePlugin<Hono<ZayHonoEnv>>({
      name: "@acme/zay-loyalty",
      version: "1.0.0",
      description: "Sample clean-room loyalty plugin",
      links: [loyaltyLink],
      permissions: [
        { key: "loyalty:read", description: "Read loyalty accounts", module: "loyalty" },
      ],
      setup(ctx) {
        const storeRouter = new Hono<ZayHonoEnv>();
        storeRouter.get("/points", (c) => c.json({ points: 250 }));
        ctx.mountStoreRouter("/loyalty", storeRouter);

        const adminRouter = new Hono<ZayHonoEnv>();
        adminRouter.get("/summary", requirePermission(ctx.rbac, "loyalty:read"), (c) =>
          c.json({ activeAccounts: 42 }),
        );
        ctx.mountAdminRouter("/loyalty", adminRouter);

        ctx.events.subscribe("order.placed", (payload) => {
          eventsReceived.push(payload.orderId);
        });

        ctx.cron.schedule("loyalty:sync", "*/5 * * * *", () => {
          cronTicks += 1;
        });
      },
    });

    const kernel = await createTestZayKernel(
      { plugins: [loyaltyPlugin] },
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          const role = c.req.header("x-zay-role");
          c.set("principal", role ? { id: "usr_admin", roles: [role] } : null);
          await next();
        },
      },
    );

    // Public store plugin route
    const storeRes = await kernel.app.request("/store/loyalty/points");
    expect(storeRes.status).toBe(200);
    expect(await storeRes.json()).toEqual({ points: 250 });

    // RBAC-protected admin plugin route
    const forbiddenRes = await kernel.app.request("/admin/loyalty/summary", {
      headers: { "x-zay-role": "viewer" },
    });
    expect(forbiddenRes.status).toBe(403);

    const adminRes = await kernel.app.request("/admin/loyalty/summary", {
      headers: { "x-zay-role": "super_admin" },
    });
    expect(adminRes.status).toBe(200);
    expect(await adminRes.json()).toEqual({ activeAccounts: 42 });

    // Kernel meta lists plugin, link, providers, and cron job
    const metaRes = await kernel.app.request("/admin/kernel/meta", {
      headers: { "x-zay-role": "super_admin" },
    });
    expect(metaRes.status).toBe(200);
    const { data: meta } = (await metaRes.json()) as {
      data: {
        plugins: Array<{ name: string }>;
        links: Array<{ tableName: string }>;
        cronJobs: Array<{ name: string }>;
      };
    };
    expect(meta.plugins.map((p) => p.name)).toContain("@acme/zay-loyalty");
    expect(meta.links.map((l) => l.tableName)).toContain("link_customer_loyalty_account");
    expect(meta.cronJobs.map((j) => j.name)).toContain("loyalty:sync");

    // Event bus & cron trigger
    await kernel.events.emit("order.placed", { orderId: "ord_999" });
    expect(eventsReceived).toEqual(["ord_999"]);

    await kernel.cron.trigger("loyalty:sync");
    expect(cronTicks).toBe(1);

    await kernel.shutdown();
  });

  it("rolls back all registered plugin resources and tears down earlier batch plugins when setup() fails", async () => {
    let firstTornDown = false;
    let leakedEventCalls = 0;

    const goodPlugin = definePlugin({
      name: "@acme/good-plugin",
      version: "1.0.0",
      permissions: [{ key: "good:read", description: "Good read" }],
      setup(ctx) {
        ctx.registerPublicConfig("good", { enabled: true });
      },
      teardown() {
        firstTornDown = true;
      },
    });

    const failingPlugin = definePlugin({
      name: "@acme/failing-plugin",
      version: "1.0.0",
      dependencies: ["@acme/good-plugin"],
      permissions: [{ key: "failing:write", description: "Should roll back" }],
      setup(ctx) {
        ctx.registerTables({ failing_tbl: { __table: true } });
        ctx.registerPublicConfig("failing", { leaked: true });
        ctx.events.subscribe("order.placed", () => {
          leakedEventCalls += 1;
        });
        ctx.cron.schedule("failing:job", "* * * * *", () => {});
        ctx.providers.register("search", {
          id: "failing-search",
          async indexDocuments() {},
          async deleteDocuments() {},
          async search() {
            return { hits: [], count: 0, limit: 10, offset: 0 };
          },
        });

        throw new Error("Simulated plugin setup crash");
      },
    });

    await expect(
      createTestZayKernel({ plugins: [goodPlugin, failingPlugin] }, { silentNotifications: true }),
    ).rejects.toThrow("Simulated plugin setup crash");

    expect(firstTornDown).toBe(true);
    expect(leakedEventCalls).toBe(0);
  });

  it("cleans up already-loaded plugins if a later kernel bootstrap stage fails", async () => {
    let pluginTornDown = false;
    const p1 = definePlugin({
      name: "@acme/boot-cleanup-plugin",
      version: "1.0.0",
      setup() {},
      teardown() {
        pluginTornDown = true;
      },
    });

    await expect(
      createTestZayKernel(
        {
          plugins: [p1],
          providers: { payment: "nonexistent-provider-id" },
        },
        { silentNotifications: true },
      ),
    ).rejects.toThrow(/nonexistent-provider-id/);

    expect(pluginTornDown).toBe(true);
  });

  it("supports transactional outbox enqueue rollback and strictOutbox error propagation", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    const dbClient = await createTestDbClient();

    // 1. Rolled-back transaction must leave 0 outbox events
    await expect(
      dbClient.db.transaction(async (tx) => {
        await getKernelInternals(kernel).outboxRepo.enqueue(
          "order.placed",
          { orderId: "ord_rolled_back" },
          tx,
        );

        throw new Error("Force tx rollback");
      }),
    ).rejects.toThrow("Force tx rollback");

    const { PostgresOutboxRepository, PostgresWebhookRepository } = await import(
      "@zay/db/internal"
    );
    const txOutboxRepo = new PostgresOutboxRepository(dbClient.db);
    const txWebhookRepo = new PostgresWebhookRepository(dbClient.db);
    const { DurableEventBus } = await import("../src/events/durable-event-bus.js");

    const strictBus = new DurableEventBus({
      outboxRepo: txOutboxRepo,
      webhookRepo: txWebhookRepo,
      strictOutbox: true,
    });

    // Verify rolled-back tx persisted nothing
    expect(await txOutboxRepo.list(10)).toHaveLength(0);

    // 2. Committed transaction persists the outbox record atomically
    const committed = await dbClient.db.transaction(async (tx) => {
      return await strictBus.enqueueTransactional(tx, "order.placed", {
        orderId: "ord_committed",
      });
    });
    expect(committed.eventName).toBe("order.placed");
    expect((await txOutboxRepo.list(10)).map((e) => e.id)).toContain(committed.id);

    // 3. strictOutbox throws when outbox persistence fails
    const failingBus = new DurableEventBus({
      outboxRepo: {
        ...txOutboxRepo,
        enqueue: async () => {
          throw new Error("outbox table unavailable");
        },
        claimDue: txOutboxRepo.claimDue.bind(txOutboxRepo),
        markDelivered: txOutboxRepo.markDelivered.bind(txOutboxRepo),
        markRetryOrFailed: txOutboxRepo.markRetryOrFailed.bind(txOutboxRepo),
        list: txOutboxRepo.list.bind(txOutboxRepo),
        listAll: txOutboxRepo.listAll.bind(txOutboxRepo),
        listPaginated: txOutboxRepo.listPaginated.bind(txOutboxRepo),
      },
      webhookRepo: txWebhookRepo,
      strictOutbox: true,
    });

    await expect(failingBus.emit("order.placed", { orderId: "ord_fail" })).rejects.toThrow(
      "outbox table unavailable",
    );

    await kernel.shutdown();
  });
});
