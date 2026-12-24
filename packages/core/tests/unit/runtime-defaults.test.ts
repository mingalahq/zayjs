import { afterEach, describe, expect, it, vi } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "#events/durable-event-bus";
import { LocalOutboxQueue } from "#events/local-outbox-queue";
import { InMemoryCacheStore } from "#http/cache";
import { ModuleDatabaseIsolationError, validateModuleSqlScope } from "#kernel/module-db-guard";

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("InMemoryCacheStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sweeps expired entries before evicting live entries at capacity", async () => {
    vi.useFakeTimers();
    const cache = new InMemoryCacheStore({ maxEntries: 2 });

    await cache.set("expired", "old", 100);
    await cache.set("live", "keep", 10_000);

    vi.advanceTimersByTime(200);

    await cache.set("fresh", "new", 10_000);

    expect(await cache.get("expired")).toBeNull();
    expect(await cache.get("live")).toBe("keep");
    expect(await cache.get("fresh")).toBe("new");
  });

  it("evicts the oldest live entry when maxEntries is reached", async () => {
    const cache = new InMemoryCacheStore({ maxEntries: 2 });

    await cache.set("first", 1, 60_000);
    await cache.set("second", 2, 60_000);
    await cache.set("third", 3, 60_000);

    expect(await cache.get("first")).toBeNull();
    expect(await cache.get("second")).toBe(2);
    expect(await cache.get("third")).toBe(3);
  });

  it("updates an existing key without evicting other entries", async () => {
    const cache = new InMemoryCacheStore({ maxEntries: 2 });

    await cache.set("first", 1, 60_000);
    await cache.set("second", 2, 60_000);
    await cache.set("first", 10, 60_000);

    expect(await cache.get("first")).toBe(10);
    expect(await cache.get("second")).toBe(2);
  });
});

describe("LocalOutboxQueue", () => {
  it("caps failedJobs at maxFailedJobs by evicting the oldest dead-letter entry", async () => {
    const queue = new LocalOutboxQueue({ maxFailedJobs: 2 });
    queue.startWorker(async () => {
      throw new Error("delivery failed");
    });

    await queue.enqueue({
      eventId: "evt_1",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await queue.enqueue({
      eventId: "evt_2",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:01.000Z",
    });
    await queue.enqueue({
      eventId: "evt_3",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:02.000Z",
    });
    await flushMicrotasks();

    const failed = await queue.listFailed();
    expect(failed.map((job) => job.jobId)).toEqual(["evt_2", "evt_3"]);
    expect(failed[0]?.failedReason).toBe("delivery failed");
    await queue.close();
  });

  it("records the real failure reason with credentials masked", async () => {
    const queue = new LocalOutboxQueue();
    queue.startWorker(async () => {
      throw new Error("connect ECONNREFUSED redis://app:hunter2@10.0.0.4:6379");
    });

    await queue.enqueue({
      eventId: "evt_1",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await flushMicrotasks();

    expect((await queue.listFailed())[0]?.failedReason).toBe(
      "connect ECONNREFUSED redis://[REDACTED]@10.0.0.4:6379",
    );
    await queue.close();
  });

  it("guards listFailed against NaN and fractional limits", async () => {
    const queue = new LocalOutboxQueue({ maxFailedJobs: 5 });
    queue.startWorker(async () => {
      throw "boom";
    });

    await queue.enqueue({
      eventId: "evt_a",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await queue.enqueue({
      eventId: "evt_b",
      eventName: "order.placed",
      payload: {},
      createdAt: "2026-01-01T00:00:01.000Z",
    });
    await flushMicrotasks();

    const nanResult = await queue.listFailed(Number.NaN);
    expect(nanResult).toHaveLength(2);
    expect(nanResult[0]?.failedReason).toBeTruthy();

    const fractionalResult = await queue.listFailed(1.9);
    expect(fractionalResult).toHaveLength(1);
    await queue.close();
  });
});

describe("ModuleDatabaseGuard hardening", () => {
  const scope = {
    moduleName: "loyalty",
    tablePrefix: "mod_loyalty_",
    ownedTables: ["mod_loyalty_accounts"],
    trustLevel: "scoped" as const,
    readAccess: [],
  };

  it("blocks dollar-quoted DO blocks and non-table DDL targeting unowned tables", () => {
    expect(() => validateModuleSqlScope("DO$$BEGIN PERFORM 1; END$$", scope)).toThrow(
      ModuleDatabaseIsolationError,
    );
    expect(() =>
      validateModuleSqlScope(
        "MERGE INTO customer USING mod_loyalty_accounts ON customer.id = mod_loyalty_accounts.id WHEN MATCHED THEN DELETE",
        scope,
      ),
    ).toThrow(ModuleDatabaseIsolationError);
    expect(() =>
      validateModuleSqlScope("CREATE INDEX idx_evil ON customer (email)", scope),
    ).toThrow(ModuleDatabaseIsolationError);
    expect(() =>
      validateModuleSqlScope("SELECT * INTO hacked_copy FROM mod_loyalty_accounts", scope),
    ).toThrow(ModuleDatabaseIsolationError);
  });

  it("allows parameterized queries on owned tables with dollar-quoted string literals", () => {
    expect(() =>
      validateModuleSqlScope(
        "UPDATE mod_loyalty_accounts SET note = $$DROP TABLE customer;$$ WHERE id = $1",
        scope,
      ),
    ).not.toThrow();
  });
});

describe("verifyWebhookSignature replay tolerance", () => {
  it("accepts fresh timestamps and rejects stale or non-numeric timestamps when toleranceSeconds is set", () => {
    const secret = "whsec_test_123";
    const body = JSON.stringify({ event: "order.placed" });
    const nowMs = 1_700_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);

    const freshSig = signWebhookPayload(secret, String(nowSec - 30), body);
    expect(verifyWebhookSignature(secret, freshSig, body, { toleranceSeconds: 300, nowMs })).toBe(
      true,
    );

    const staleSig = signWebhookPayload(secret, String(nowSec - 600), body);
    expect(verifyWebhookSignature(secret, staleSig, body, { toleranceSeconds: 300, nowMs })).toBe(
      false,
    );

    const nonNumericSig = signWebhookPayload(secret, "not-a-number", body);
    expect(
      verifyWebhookSignature(secret, nonNumericSig, body, { toleranceSeconds: 300, nowMs }),
    ).toBe(false);
  });
});
