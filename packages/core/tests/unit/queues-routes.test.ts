import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createQueuesAdminRouter } from "#modules/webhooks/webhooks-routes";
import type { ZayHonoEnv } from "#rbac/middleware";

type RouterArgs = Parameters<typeof createQueuesAdminRouter>;

function createApp(isAllowed: boolean) {
  const eventBus = {
    queue: {
      getStats: async () => ({ mode: "bullmq" }),
      // BullMQ passes the raw worker error through.
      listFailed: async () => [
        { jobId: "job_1", failedReason: "fetch https://app:hunter2@hooks.test/zay failed" },
      ],
    },
  } as unknown as RouterArgs[0];
  const app = new Hono<ZayHonoEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", { id: "admin_1", email: "admin@zay.test", roles: [] });
    await next();
  });
  app.route(
    "/queues",
    createQueuesAdminRouter(
      eventBus,
      {} as RouterArgs[1],
      {
        hasPermission: () => isAllowed,
      } as unknown as RouterArgs[2],
    ),
  );

  return app;
}

describe("GET /queues/webhooks/failed", () => {
  it("masks credentials in failure reasons from any queue adapter", async () => {
    const response = await createApp(true).request("/queues/webhooks/failed");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: {
        jobs: [{ jobId: "job_1", failedReason: "fetch https://[REDACTED]@hooks.test/zay failed" }],
        count: 1,
      },
    });
  });

  it("requires permission", async () => {
    const response = await createApp(false).request("/queues/webhooks/failed");

    expect(response.status).toBe(403);
  });
});
