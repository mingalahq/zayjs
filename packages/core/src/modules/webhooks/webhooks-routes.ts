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
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { getDiagnosticMessage } from "#kernel/diagnostics";
import { type AuditLogService, computeFieldDiff } from "#modules/platform/audit-log-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";

function sanitizeWebhook(hook: WebhookEndpointDTO): Omit<WebhookEndpointDTO, "secret"> {
  const { secret: _hidden, ...safe } = hook;
  return safe;
}

export function createWebhooksAdminRouter(
  webhookRepo: WebhookRepository,
  rbac: RbacServiceLike,
  auditLogService?: AuditLogService,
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

    await auditLogService?.recordFromContext(c, {
      action: "webhook.created",
      resourceType: "webhook",
      resourceId: webhook.id,
      resourceLabel: webhook.url,
      diff: computeFieldDiff(null, sanitizeWebhook(webhook)),
    });

    // Secret is returned once on creation for HMAC-SHA256 verification setup
    return respond.created(c, { webhook });
  });

  router.patch("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const input = await parseJsonBody(c, updateWebhookSchema);

    if (input.url !== undefined) {
      assertSafeWebhookUrl(input.url);
    }

    const updated = await webhookRepo.update(id, input);

    if (!updated) {
      throw new ZayHttpError(404, "NOT_FOUND", "Webhook not found");
    }

    await auditLogService?.recordFromContext(c, {
      action: "webhook.updated",
      resourceType: "webhook",
      resourceId: updated.id,
      resourceLabel: updated.url,
      diff: computeFieldDiff(null, sanitizeWebhook(updated)),
    });

    return respond.ok(c, { webhook: sanitizeWebhook(updated) });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await webhookRepo.delete(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Webhook not found");
    }

    await auditLogService?.recordFromContext(c, {
      action: "webhook.deleted",
      resourceType: "webhook",
      resourceId: id,
      resourceLabel: id,
    });

    return respond.ok(c, { id, deleted: true });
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
    const page = await outboxRepo.listPaginated({
      status,
      q: params.q,
      sort: params.sort,
      direction: params.direction,
      limit: params.limit,
      offset: params.offset,
    });

    return respond.ok(c, {
      events: page.events,
      count: page.count,
      limit: params.limit,
      offset: params.offset,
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
    const { limit } = parsePagination(c, { defaultLimit: 50, maxLimit: 200 });
    const [failedJobs, stats] = await Promise.all([
      eventBus.queue.listFailed(limit),
      eventBus.queue.getStats(),
    ]);
    const jobs = failedJobs.map((job) => ({
      ...job,
      failedReason: getDiagnosticMessage(job.failedReason),
    }));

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
