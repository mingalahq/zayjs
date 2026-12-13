import {
  type CronQueueAdapter,
  type DeadLetterJobDTO,
  definePlugin,
  type OutboxQueueAdapter,
  type OutboxWebhookJobData,
  type QueueStatsDTO,
  type RateLimitStore,
} from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  CronScheduler,
  createRateLimitMiddleware,
  getKernelInternals,
  InMemoryRateLimitStore,
  normalizeCronPattern,
  verifyWebhookSignature,
  type ZayHonoEnv,
} from "../src/internal.js";
import { createTestZayKernel } from "./helpers/test-db.js";

function createFakeOutboxQueue() {
  const enqueued: OutboxWebhookJobData[] = [];
  const failed = new Map<string, DeadLetterJobDTO>();
  let processor: ((job: OutboxWebhookJobData, attempt: number) => Promise<void>) | null = null;
  let closed = false;

  const adapter: OutboxQueueAdapter = {
    async enqueue(job) {
      enqueued.push(job);
    },
    startWorker(fn) {
      processor = fn;
    },
    async getStats(): Promise<QueueStatsDTO> {
      return {
        mode: "bullmq",
        queueName: "zay-webhooks",
        waiting: enqueued.length,
        active: 0,
        completed: 0,
        failed: failed.size,
        delayed: 0,
      };
    },
    async listFailed(limit = 50) {
      return Array.from(failed.values()).slice(0, limit);
    },
    async retryFailed(jobId) {
      const entry = failed.get(jobId);

      if (!entry) {
        return false;
      }

      failed.delete(jobId);

      if (processor) {
        await processor(entry.data, entry.attemptsMade + 1);
      }

      return true;
    },
    async removeFailed(jobId) {
      return failed.delete(jobId);
    },
    async close() {
      closed = true;
    },
  };

  async function processNext(attempt = 1) {
    const job = enqueued.shift();

    if (!job || !processor) {
      return;
    }

    try {
      await processor(job, attempt);
    } catch (err) {
      failed.set(job.eventId, {
        jobId: job.eventId,
        name: job.eventName,
        data: job,
        attemptsMade: attempt,
        maxAttempts: 5,
        failedReason: err instanceof Error ? err.message : String(err),
        timestamp: Date.now(),
        finishedOn: Date.now(),
      });
    }
  }

  return {
    adapter,
    enqueued,
    failed,
    processNext,
    isWorkerStarted: () => Boolean(processor),
    isClosed: () => closed,
  };
}

function createFakeCronAdapter() {
  const schedulers = new Map<string, string>();
  let processor: ((jobName: string) => Promise<void>) | null = null;
  let closed = false;

  const adapter: CronQueueAdapter = {
    async upsertScheduler(jobName, pattern) {
      schedulers.set(jobName, pattern);
    },
    async enqueueNow(jobName) {
      if (processor) {
        await processor(jobName);
      }
    },
    startWorker(fn) {
      processor = fn;
    },
    async getStats(): Promise<QueueStatsDTO> {
      return {
        mode: "bullmq",
        queueName: "zay-cron",
        waiting: 0,
        active: 0,
        completed: schedulers.size,
        failed: 0,
        delayed: 0,
      };
    },
    async close() {
      closed = true;
    },
  };

  return {
    adapter,
    schedulers,
    isWorkerStarted: () => Boolean(processor),
    isClosed: () => closed,
    fire: async (jobName: string) => {
      if (!processor) {
        throw new Error("Worker not started");
      }

      await processor(jobName);
    },
  };
}

describe("Pluggable queues, cron, and rate limiting", () => {
  it("boots cleanly with zero external queue/Redis dependencies in local mode", async () => {
    const kernel = await createTestZayKernel(
      {},
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          c.set("principal", {
            id: "usr_admin",
            email: "admin@zay.local",
            roles: ["super_admin"],
          });
          await next();
        },
      },
    );

    expect(kernel.queueMode).toBe("local");
    await kernel.healthCheck();
    await kernel.start();

    const statsRes = await kernel.app.request("/admin/queues/stats");
    expect(statsRes.status).toBe(200);
    const { data: body } = (await statsRes.json()) as {
      data: { queues: { webhooks: QueueStatsDTO; cron: QueueStatsDTO } };
    };
    expect(body.queues.webhooks.mode).toBe("local");
    expect(body.queues.cron.mode).toBe("local");

    await kernel.shutdown();
  });

  it("normalizes cron presets and runs pluggable schedulers with workerMode", async () => {
    expect(normalizeCronPattern("@hourly")).toBe("0 * * * *");
    expect(normalizeCronPattern("@daily")).toBe("0 0 * * *");
    expect(normalizeCronPattern("*/15 * * * *")).toBe("*/15 * * * *");

    const workerFake = createFakeCronAdapter();
    const scheduler = new CronScheduler({ adapter: workerFake.adapter });
    const spy = vi.fn();
    scheduler.schedule("sync-inventory", "@hourly", spy);

    await scheduler.start();
    expect(workerFake.schedulers.get("sync-inventory")).toBe("0 * * * *");
    expect(workerFake.isWorkerStarted()).toBe(true);

    await workerFake.fire("sync-inventory");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(scheduler.list()[0]?.lastRunAt).toBeDefined();

    await scheduler.stopAll();
    expect(workerFake.isClosed()).toBe(true);

    const webFake = createFakeCronAdapter();
    const webScheduler = new CronScheduler({
      adapter: webFake.adapter,
      runWorker: false,
    });
    webScheduler.schedule("daily-report", "@daily", () => {});
    await webScheduler.start();
    expect(webFake.schedulers.get("daily-report")).toBe("0 0 * * *");
    expect(webFake.isWorkerStarted()).toBe(false);
  });

  it("allows plugins to swap queue, cron, and healthCheck via registerRuntimeAdapters", async () => {
    const fakeQueue = createFakeOutboxQueue();
    const fakeCron = createFakeCronAdapter();
    const healthSpy = vi.fn(async () => {});
    const shutdownSpy = vi.fn(async () => {});

    let shouldFail = true;
    const deliveries: Array<{ url: string; sig: string; body: string }> = [];

    const scalePlugin = definePlugin({
      name: "test-distributed-queue",
      version: "0.1.0",
      setup(ctx) {
        ctx.registerRuntimeAdapters({
          mode: "bullmq",
          outboxQueue: fakeQueue.adapter,
          cronAdapter: fakeCron.adapter,
          healthCheck: healthSpy,
          shutdown: shutdownSpy,
        });
      },
    });

    const kernel = await createTestZayKernel(
      { plugins: [scalePlugin] },
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          c.set("principal", {
            id: "usr_admin",
            email: "admin@zay.local",
            roles: ["super_admin"],
          });
          await next();
        },
        webhookFetcher: async (url, init) => {
          if (shouldFail) {
            return { ok: false, status: 503 };
          }

          deliveries.push({
            url,
            sig: init.headers["X-Zay-Signature"] ?? "",
            body: init.body,
          });

          return { ok: true, status: 200 };
        },
      },
    );

    expect(kernel.queueMode).toBe("bullmq");
    await kernel.healthCheck();
    expect(healthSpy).toHaveBeenCalledTimes(1);

    await kernel.start();
    expect(fakeQueue.isWorkerStarted()).toBe(true);
    expect(fakeCron.schedulers.has("zay:outbox-sweep")).toBe(true);

    const hook = await getKernelInternals(kernel).webhookRepo.create({
      url: "https://hooks.example.com/orders",
      events: ["order.placed"],
    });

    await kernel.events.emit("order.placed", {
      orderId: "ord_99",
      total: 12000,
      currencyCode: "usd",
    });

    expect(fakeQueue.enqueued).toHaveLength(1);
    const jobId = fakeQueue.enqueued[0]!.eventId;

    await fakeQueue.processNext(1);
    expect(fakeQueue.failed.has(jobId)).toBe(true);

    const statsRes = await kernel.app.request("/admin/queues/stats");
    expect(statsRes.status).toBe(200);
    const { data: statsBody } = (await statsRes.json()) as {
      data: { queues: { webhooks: QueueStatsDTO; cron: QueueStatsDTO } };
    };
    expect(statsBody.queues.webhooks.mode).toBe("bullmq");
    expect(statsBody.queues.webhooks.failed).toBe(1);

    const dlqRes = await kernel.app.request("/admin/queues/webhooks/failed");
    expect(dlqRes.status).toBe(200);
    const { data: dlqBody } = (await dlqRes.json()) as {
      data: { count: number; jobs: DeadLetterJobDTO[] };
    };
    expect(dlqBody.count).toBe(1);
    expect(dlqBody.jobs[0]?.jobId).toBe(jobId);

    shouldFail = false;
    const retryRes = await kernel.app.request(`/admin/queues/webhooks/failed/${jobId}/retry`, {
      method: "POST",
    });
    expect(retryRes.status).toBe(200);
    expect(deliveries).toHaveLength(1);
    expect(verifyWebhookSignature(hook.secret, deliveries[0]!.sig, deliveries[0]!.body)).toBe(true);

    shouldFail = true;
    await kernel.events.emit("order.placed", {
      orderId: "ord_100",
      total: 5000,
      currencyCode: "usd",
    });
    const jobId2 = fakeQueue.enqueued[0]!.eventId;
    await fakeQueue.processNext(1);

    const delRes = await kernel.app.request(`/admin/queues/webhooks/failed/${jobId2}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(200);
    expect(fakeQueue.failed.has(jobId2)).toBe(false);

    await kernel.shutdown();
    expect(fakeQueue.isClosed()).toBe(true);
    expect(fakeCron.isClosed()).toBe(true);
    expect(shutdownSpy).toHaveBeenCalledTimes(1);
  });

  it("enforces in-memory rate limits and fails open on store errors", async () => {
    const app = new Hono<ZayHonoEnv>();
    app.use(
      "*",
      createRateLimitMiddleware({
        windowMs: 60_000,
        maxRequests: 2,
        keyPrefix: "test",
        store: new InMemoryRateLimitStore(),
      }),
    );
    app.get("/ping", (c) => c.json({ ok: true }));

    expect((await app.request("/ping")).status).toBe(200);
    expect((await app.request("/ping")).status).toBe(200);

    const blocked = await app.request("/ping");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();

    const failingStore: RateLimitStore = {
      async consume() {
        throw new Error("ECONNREFUSED");
      },
    };
    const failOpenApp = new Hono<ZayHonoEnv>();
    failOpenApp.use("*", createRateLimitMiddleware({ store: failingStore }));
    failOpenApp.get("/ping", (c) => c.json({ ok: true }));
    expect((await failOpenApp.request("/ping")).status).toBe(200);
  });
});
