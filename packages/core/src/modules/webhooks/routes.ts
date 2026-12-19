import type { OutboxRepository, WebhookRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createWebhookSchema,
  type OutboxStatus,
  type RbacServiceLike,
  updateWebhookSchema,
  type WebhookEndpointDTO,
} from "@zay/types";
import { Hono } from "hono";
import type { CronScheduler } from "#cron/scheduler";
import type { DurableEventBus } from "#events/durable-event-bus";
import { assertSafeWebhookUrl } from "#events/webhook-url-guard";
import {
  applyListQuery,
  applyPagination,
  parseJsonBody,
  parsePagination,
  ZayHttpError,
} from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";

function sanitizeWebhook(hook: WebhookEndpointDTO): Omit<WebhookEndpointDTO, "secret"> {
  const { secret: _hidden, ...safe } = hook;
  return safe;
}

export function createWebhooksAdminRouter(
  webhookRepo: WebhookRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const items = await webhookRepo.list();
    const webhooks = applyListQuery(items, params, {
      searchText: (hook) =>
        `${hook.url} ${hook.description ?? ""} ${hook.events.join(" ")} ${hook.isActive ? "active" : "paused"}`,
      sortFields: {
        url: (hook) => hook.url,
        createdAt: (hook) => hook.createdAt,
        updatedAt: (hook) => hook.updatedAt,
        isActive: (hook) => hook.isActive,
      },
    });

    return respond.ok(c, {
      webhooks: webhooks.map(sanitizeWebhook),
      count: webhooks.length,
    });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const input = await parseJsonBody(c, createWebhookSchema);
    assertSafeWebhookUrl(input.url);
    const webhook = await webhookRepo.create(input);

    // Secret is returned once on creation for HMAC-SHA256 verification setup
    return respond.created(c, { webhook });
  });

  router.patch("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const input = await parseJsonBody(c, updateWebhookSchema);

    if (input.url !== undefined) {
      assertSafeWebhookUrl(input.url);
    }

    const updated = await webhookRepo.update(c.req.param("id"), input);

    if (!updated) {
      throw new ZayHttpError(404, "NOT_FOUND", "Webhook not found");
    }

    return respond.ok(c, { webhook: sanitizeWebhook(updated) });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const deleted = await webhookRepo.delete(c.req.param("id"));

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Webhook not found");
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createOutboxAdminRouter(
  outboxRepo: OutboxRepository,
  eventBus: DurableEventBus,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const status: OutboxStatus | undefined =
      params.status === "pending" || params.status === "delivered" || params.status === "failed"
        ? params.status
        : undefined;
    const events = await outboxRepo.listAll(status);
    const page = applyPagination(
      events,
      params,
      (event) =>
        `${event.id} ${event.eventName} ${event.status} ${event.attempts} ${event.lastError ?? ""}`,
      {
        eventName: (event) => event.eventName,
        status: (event) => event.status,
        attempts: (event) => event.attempts,
        createdAt: (event) => event.createdAt,
        deliveredAt: (event) => event.deliveredAt,
      },
    );

    return respond.ok(c, {
      events: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.post("/flush", requirePermission(rbac, "settings:manage"), async (c) => {
    const summary = await eventBus.flush();
    return respond.ok(c, { flushed: true, ...summary });
  });

  return router;
}

export function createQueuesAdminRouter(
  eventBus: DurableEventBus,
  cron: CronScheduler,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/stats", requirePermission(rbac, "settings:read"), async (c) => {
    const [webhooks, cronStats] = await Promise.all([eventBus.queue.getStats(), cron.getStats()]);
    return respond.ok(c, {
      queues: {
        webhooks,
        cron: cronStats,
      },
    });
  });

  router.get("/webhooks/failed", requirePermission(rbac, "settings:read"), async (c) => {
    const rawLimit = Number(c.req.query("limit") ?? "50");
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
    const [jobs, stats] = await Promise.all([
      eventBus.queue.listFailed(limit),
      eventBus.queue.getStats(),
    ]);

    return respond.ok(c, { mode: stats.mode, jobs, count: jobs.length });
  });

  router.post(
    "/webhooks/failed/:jobId/retry",
    requirePermission(rbac, "settings:manage"),
    async (c) => {
      const jobId = c.req.param("jobId");
      const retried = await eventBus.queue.retryFailed(jobId);

      if (!retried) {
        throw new ZayHttpError(404, "NOT_FOUND", "Failed webhook job not found");
      }

      return respond.ok(c, { jobId, retried: true });
    },
  );

  router.delete(
    "/webhooks/failed/:jobId",
    requirePermission(rbac, "settings:manage"),
    async (c) => {
      const jobId = c.req.param("jobId");
      const removed = await eventBus.queue.removeFailed(jobId);

      if (!removed) {
        throw new ZayHttpError(404, "NOT_FOUND", "Failed webhook job not found");
      }

      return respond.ok(c, { jobId, removed: true });
    },
  );

  return router;
}
