import { PostgresOutboxRepository, PostgresWebhookRepository } from "@zay/db/internal";
import { describe, expect, it, vi } from "vitest";
import { DurableEventBus } from "#events/durable-event-bus";
import { createTestDbClient } from "../helpers/test-db.js";

describe("Event Outbox Claiming, Deduplication & Critical-Event Policy", () => {
  it("lists all outbox records with an optional status filter", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);
    const pending = await outboxRepo.enqueue("order.placed", { orderId: "ord_pending" });
    const delivered = await outboxRepo.enqueue("order.refunded", { orderId: "ord_delivered" });
    await outboxRepo.markDelivered(delivered.id);

    expect((await outboxRepo.listAll("pending")).map((event) => event.id)).toEqual([pending.id]);
    expect((await outboxRepo.listAll("delivered")).map((event) => event.id)).toEqual([
      delivered.id,
    ]);
    expect(await outboxRepo.listAll()).toHaveLength(2);
  });

  it("claims due outbox rows atomically with FOR UPDATE SKIP LOCKED so concurrent workers never double-claim", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);

    await outboxRepo.enqueue("order.placed", { orderId: "ord_1" });
    await outboxRepo.enqueue("order.placed", { orderId: "ord_2" });
    await outboxRepo.enqueue("order.placed", { orderId: "ord_3" });

    // Two workers claim concurrently with limit 2 each
    const [batchA, batchB] = await Promise.all([
      outboxRepo.claimDue(2, 60_000),
      outboxRepo.claimDue(2, 60_000),
    ]);

    const claimedIdsA = batchA.map((e) => e.id);
    const claimedIdsB = batchB.map((e) => e.id);
    const overlap = claimedIdsA.filter((id) => claimedIdsB.includes(id));

    expect(overlap).toEqual([]);
    expect(claimedIdsA.length + claimedIdsB.length).toBe(3);

    // Subsequent claim before lease expires returns 0 rows
    const batchC = await outboxRepo.claimDue(5, 60_000);
    expect(batchC).toHaveLength(0);
  });

  it("deduplicates already-succeeded webhook endpoints across retries", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);
    const webhookRepo = new PostgresWebhookRepository(dbClient.db);

    await webhookRepo.create({ url: "https://ok.example/hook", events: ["order.placed"] });
    await webhookRepo.create({ url: "https://flaky.example/hook", events: ["order.placed"] });

    let flakyAttempts = 0;
    const deliveries: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      deliveries.push(url);

      if (url.includes("flaky") && flakyAttempts === 0) {
        flakyAttempts += 1;
        return { ok: false, status: 503 };
      }

      return { ok: true, status: 200 };
    });

    const bus = new DurableEventBus({ outboxRepo, webhookRepo, fetcher });
    const record = await outboxRepo.enqueue("order.placed", { orderId: "ord_dedup" });

    // Attempt 1: ok.example succeeds, flaky.example fails
    const first = await bus.deliverOutboxItem(
      {
        eventId: record.id,
        eventName: record.eventName,
        payload: record.payload,
        createdAt: record.createdAt,
      },
      1,
    );
    expect(first.delivered).toBe(false);

    // Attempt 2: only flaky.example is retried; ok.example is NOT double-delivered
    const second = await bus.deliverOutboxItem(
      {
        eventId: record.id,
        eventName: record.eventName,
        payload: record.payload,
        createdAt: record.createdAt,
      },
      2,
    );
    expect(second.delivered).toBe(true);
    expect(deliveries).toEqual([
      "https://ok.example/hook",
      "https://flaky.example/hook",
      "https://flaky.example/hook",
    ]);
  });

  it("enforces strict persistence for critical commerce events by default while tolerating non-critical failures", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);
    const webhookRepo = new PostgresWebhookRepository(dbClient.db);
    const onOutboxError = vi.fn();

    const bus = new DurableEventBus({
      outboxRepo: {
        ...outboxRepo,
        enqueue: async () => {
          throw new Error("db write timeout");
        },
        claimDue: outboxRepo.claimDue.bind(outboxRepo),
        markDelivered: outboxRepo.markDelivered.bind(outboxRepo),
        markRetryOrFailed: outboxRepo.markRetryOrFailed.bind(outboxRepo),
        list: outboxRepo.list.bind(outboxRepo),
        listAll: outboxRepo.listAll.bind(outboxRepo),
        listPaginated: outboxRepo.listPaginated.bind(outboxRepo),
      },
      webhookRepo,
      onOutboxError,
    });

    // Critical event throws by default
    await expect(bus.emit("order.placed", { orderId: "ord_strict" })).rejects.toThrow(
      "db write timeout",
    );

    // Non-critical event logs + invokes callback without throwing
    await expect(bus.emit("product.updated", { productId: "prod_soft" })).resolves.toBeUndefined();
    expect(onOutboxError).toHaveBeenCalledWith("product.updated", expect.any(Error));
  });

  it("never overwrites an already-delivered outbox row when a late markRetryOrFailed arrives", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);

    const record = await outboxRepo.enqueue("order.placed", { orderId: "ord_delivered" });
    await outboxRepo.markDelivered(record.id);

    // Simulate a slow/stale worker attempting to mark the same row for retry or failed
    await outboxRepo.markRetryOrFailed(record.id, 5, "stale worker timeout", 5);

    const rows = await outboxRepo.list(10);
    const updated = rows.find((e) => e.id === record.id);

    expect(updated).toBeDefined();
    expect(updated?.status).toBe("delivered");
    expect(updated?.deliveredAt).not.toBeNull();
    expect(updated?.lastError).toBeNull();
  });

  it("grants an initial lease on emit for external queue adapters and claims atomically via claimById", async () => {
    const dbClient = await createTestDbClient();
    const outboxRepo = new PostgresOutboxRepository(dbClient.db);
    const webhookRepo = new PostgresWebhookRepository(dbClient.db);
    const externalQueue = {
      enqueue: vi.fn().mockResolvedValue(undefined),
      startWorker: vi.fn(),
      getStats: vi.fn().mockResolvedValue({
        mode: "bullmq" as const,
        queueName: "zay-webhooks",
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
      }),
      listFailed: vi.fn().mockResolvedValue([]),
      retryFailed: vi.fn().mockResolvedValue(false),
      removeFailed: vi.fn().mockResolvedValue(false),
      close: vi.fn().mockResolvedValue(undefined),
    };

    const bus = new DurableEventBus({
      outboxRepo,
      webhookRepo,
      queueAdapter: externalQueue,
      runWorker: false,
    });
    await bus.emit("order.placed", { orderId: "ord_lease" });

    // Cron sweeper must not immediately dual-claim a freshly emitted row leased to an external queue
    const dueImmediately = await outboxRepo.claimDue(10, 30_000);
    expect(dueImmediately).toHaveLength(0);
    expect(externalQueue.enqueue).toHaveBeenCalledTimes(1);

    // Direct claimById succeeds once and rejects concurrent duplicate claims
    const committed = await outboxRepo.enqueue("order.placed", { orderId: "ord_claim_by_id" });
    const [firstClaim, secondClaim] = await Promise.all([
      outboxRepo.claimById(committed.id, 30_000),
      outboxRepo.claimById(committed.id, 30_000),
    ]);

    expect([firstClaim, secondClaim].filter(Boolean)).toHaveLength(1);
  });
});
