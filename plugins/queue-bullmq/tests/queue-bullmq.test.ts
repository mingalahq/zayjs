import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  BullMQCronAdapter,
  BullMQOutboxQueue,
  CRON_QUEUE_NAME,
  parseRedisConnectionOptions,
  queueBullMQPlugin,
  RedisCacheStore,
  RedisRateLimitStore,
  WEBHOOK_QUEUE_NAME,
} from "../src/index.js";
import { redactQueueLogContext } from "../src/logger.js";
import { withTimeout } from "../src/timeout.js";

describe("@zay/queue-bullmq hardening", () => {
  it("never lets cache clear() or prefix invalidation touch BullMQ or rate-limit keys", async () => {
    const keys = new Set<string>([
      "zay:cache:products:1",
      "zay:cache:orders:1",
      "zay:zay-webhooks:wait",
      "zay:zay-cron:repeat",
      "zay:rl:127.0.0.1",
    ]);
    const redis = {
      async get() {
        return null;
      },
      async set() {},
      async del(...toDelete: string[]) {
        for (const k of toDelete) {
          keys.delete(k);
        }
      },
      async scan(_cursor: string, _m: "MATCH", pattern: string) {
        const prefix = pattern.replace(/\*$/, "");
        return ["0", [...keys].filter((k) => k.startsWith(prefix))] as [string, string[]];
      },
    };

    await new RedisCacheStore(redis).clear();
    expect([...keys].sort()).toEqual([
      "zay:rl:127.0.0.1",
      "zay:zay-cron:repeat",
      "zay:zay-webhooks:wait",
    ]);
  });

  it("falls back to the default TTL for invalid cache TTLs instead of sending invalid PX values", async () => {
    const ttls: number[] = [];
    const cache = new RedisCacheStore({
      async get() {
        return null;
      },
      async set(_k: string, _v: string, _m: "PX", ttl: number) {
        ttls.push(ttl);
      },
      async del() {},
    });
    await cache.set("a", 1, 0);
    await cache.set("b", 1, Number.NaN);
    await cache.set("c", 1, 1500.2);
    expect(ttls).toEqual([30_000, 30_000, 1501]);
  });

  it("rejects a hung Redis command instead of waiting forever", async () => {
    const never = new Promise<never>(() => {});
    await expect(withTimeout(never, "test op", 20)).rejects.toThrow(/test op timed out after 20ms/);
    await expect(withTimeout(Promise.resolve(7), "ok", 20)).resolves.toBe(7);

    const hungStore = new RedisRateLimitStore({ eval: () => never });
    await expect(hungStore.consume("k", 1000)).rejects.toThrow(/timed out/);
  });

  it("validates numeric plugin options before opening any connection", () => {
    const redisUrl = "redis://localhost:6379";

    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => queueBullMQPlugin({ redisUrl, attempts: bad })).toThrow(/"attempts"/);
      expect(() => queueBullMQPlugin({ redisUrl, concurrency: bad })).toThrow(/"concurrency"/);
    }

    expect(() => queueBullMQPlugin({ redisUrl, cronConcurrency: 0 })).toThrow(/cronConcurrency/);
    expect(() => queueBullMQPlugin({ redisUrl, backoffDelayMs: -5 })).toThrow(/backoffDelayMs/);
  });

  it("keeps the declared plugin version in sync with package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(queueBullMQPlugin({ redisUrl: "redis://localhost:6379" }).version).toBe(pkg.version);
  });
});

describe("@zay/queue-bullmq", () => {
  it("parses Redis URLs with BullMQ-safe options", () => {
    const opts = parseRedisConnectionOptions("redis://user:p%40ss@redis-main:6380/2");
    expect(opts.host).toBe("redis-main");
    expect(opts.port).toBe(6380);
    expect(opts.username).toBe("user");
    expect(opts.password).toBe("p@ss");
    expect(opts.db).toBe(2);
    expect(opts.maxRetriesPerRequest).toBeNull();
    expect(opts.tls).toBeUndefined();

    const tlsOpts = parseRedisConnectionOptions("rediss://cache.example.com:6380");
    expect(tlsOpts.tls).toEqual({});
  });

  it("rejects empty, malformed, unsupported-protocol, and invalid-db Redis URLs", () => {
    expect(() => parseRedisConnectionOptions("")).toThrow(/non-empty Redis URL/i);
    expect(() => parseRedisConnectionOptions("not-a-url")).toThrow(/Invalid Redis URL/i);
    expect(() => parseRedisConnectionOptions("https://redis.zay.test:6379")).toThrow(
      /Unsupported Redis protocol/i,
    );
    expect(() => parseRedisConnectionOptions("redis://localhost:6379/not-a-db")).toThrow(
      /Invalid Redis database index/i,
    );
    expect(() => parseRedisConnectionOptions("redis://localhost:6379/-1")).toThrow(
      /Invalid Redis database index/i,
    );
  });

  it("enforces sliding window rate limits with custom prefix isolation", async () => {
    const seenKeys: string[] = [];
    let calls = 0;
    const fakeRedis = {
      async eval(_script: string, _numKeys: number, key: string) {
        seenKeys.push(key);
        calls += 1;

        return [calls, Date.now() + 60_000];
      },
    };

    const defaultStore = new RedisRateLimitStore(fakeRedis);
    const first = await defaultStore.consume("127.0.0.1", 60_000);
    expect(first.count).toBe(1);
    expect(seenKeys[0]).toBe("zay:rl:127.0.0.1");

    const tenantStore = new RedisRateLimitStore(fakeRedis, "store-a:");
    const second = await tenantStore.consume("127.0.0.1", 60_000);
    expect(second.count).toBe(2);
    expect(seenKeys[1]).toBe("store-a:rl:127.0.0.1");
  });

  it("uses cursor-based SCAN for delByPrefix, falls back to keys, and handles malformed JSON", async () => {
    const map = new Map<string, string>([
      ["test:products:1", JSON.stringify({ title: "Mug" })],
      ["test:products:2", JSON.stringify({ title: "Tee" })],
      ["test:orders:1", JSON.stringify({ id: "ord_1" })],
      ["test:broken", "{invalid-json"],
    ]);

    const scanCalls: string[] = [];
    const scanRedis = {
      async get(key: string) {
        return map.get(key) ?? null;
      },
      async set(key: string, value: string) {
        map.set(key, value);
      },
      async del(...keys: string[]) {
        for (const k of keys) {
          map.delete(k);
        }
      },
      async scan(cursor: string, _m: "MATCH", pattern: string) {
        scanCalls.push(`${cursor}:${pattern}`);

        if (cursor === "0") {
          return ["42", ["test:products:1"]] as [string, string[]];
        }

        return ["0", ["test:products:2"]] as [string, string[]];
      },
    };

    const cache = new RedisCacheStore(scanRedis, "test:");
    expect(await cache.get("products:1")).toEqual({ title: "Mug" });
    expect(await cache.get("broken")).toBeNull();

    await cache.delByPrefix("products:");
    expect(scanCalls).toEqual(["0:test:products:*", "42:test:products:*"]);
    expect(await cache.get("products:1")).toBeNull();
    expect(await cache.get("products:2")).toBeNull();
    expect(await cache.get("orders:1")).toEqual({ id: "ord_1" });

    // Fallback when client only implements keys()
    const legacyMap = new Map<string, string>([["ns:a", JSON.stringify(1)]]);
    const legacyCache = new RedisCacheStore(
      {
        async get(key) {
          return legacyMap.get(key) ?? null;
        },
        async set(key, value) {
          legacyMap.set(key, value);
        },
        async del(...keys) {
          for (const k of keys) {
            legacyMap.delete(k);
          }
        },
        async keys(pattern) {
          const prefix = pattern.replace(/\*$/, "");
          return Array.from(legacyMap.keys()).filter((k) => k.startsWith(prefix));
        },
      },
      "ns:",
    );
    await legacyCache.clear();
    expect(legacyMap.size).toBe(0);
  });

  it("gracefully skips registration when redisUrl is missing or empty", async () => {
    const registerRuntimeAdapters = vi.fn();
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const ctx = { registerRuntimeAdapters } as unknown as Parameters<
      NonNullable<ReturnType<typeof queueBullMQPlugin>["setup"]>
    >[0];

    const emptyPlugin = queueBullMQPlugin({ redisUrl: "", logger });
    await emptyPlugin.setup?.(ctx);
    await emptyPlugin.teardown?.();

    const omittedPlugin = queueBullMQPlugin({ logger });
    await omittedPlugin.setup?.(ctx);
    await omittedPlugin.teardown?.();

    expect(registerRuntimeAdapters).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledTimes(2);
  });

  it("removes scheduled jobs and closes queue cleanly on BullMQCronAdapter without opening real sockets", async () => {
    const removed: string[] = [];
    const closeQueue = vi.fn().mockResolvedValue(undefined);
    const adapter = Object.assign(Object.create(BullMQCronAdapter.prototype), {
      queueName: CRON_QUEUE_NAME,
      worker: null,
      queue: {
        async removeJobScheduler(id: string) {
          removed.push(id);
        },
        close: closeQueue,
      },
    }) as BullMQCronAdapter;

    await adapter.removeScheduler("restaurant:cleanup");
    expect(removed).toEqual(["cron:restaurant:cleanup"]);

    await adapter.close();
    expect(closeQueue).toHaveBeenCalledTimes(1);
  });

  it("clamps non-finite limits in BullMQOutboxQueue.listFailed and still closes queue when worker close fails", async () => {
    const getFailed = vi.fn().mockResolvedValue([]);
    const closeQueue = vi.fn().mockResolvedValue(undefined);
    const closeWorker = vi.fn().mockRejectedValue(new Error("worker close timeout"));

    const outbox = Object.assign(Object.create(BullMQOutboxQueue.prototype), {
      queueName: WEBHOOK_QUEUE_NAME,
      attempts: 5,
      worker: { close: closeWorker },
      queue: { getFailed, close: closeQueue },
    }) as BullMQOutboxQueue;

    await outbox.listFailed(Number.NaN);
    expect(getFailed).toHaveBeenCalledWith(0, 49);

    await expect(outbox.close()).rejects.toThrow("worker close timeout");
    expect(closeQueue).toHaveBeenCalledTimes(1);
  });

  it("swallows late rejections after withTimeout, guards non-failed DLQ jobs, and normalizes IPv6 hosts", async () => {
    // 1. Late rejection after timeout must not emit unhandledRejection
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);

    try {
      let rejectLater!: (err: Error) => void;
      const slow = new Promise<string>((_, reject) => {
        rejectLater = reject;
      });

      await expect(withTimeout(slow, "ping", 10)).rejects.toThrow(/timed out/);
      rejectLater(new Error("late redis disconnect"));
      await new Promise((resolve) => setTimeout(resolve, 25));

      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    // 2. retryFailed / removeFailed must ignore non-failed jobs
    const retry = vi.fn();
    const remove = vi.fn();
    const outbox = Object.assign(Object.create(BullMQOutboxQueue.prototype), {
      queueName: WEBHOOK_QUEUE_NAME,
      attempts: 5,
      worker: null,
      queue: {
        getJob: vi.fn().mockResolvedValue({
          isFailed: vi.fn().mockResolvedValue(false),
          retry,
          remove,
        }),
      },
    }) as BullMQOutboxQueue;

    expect(await outbox.retryFailed("job_active")).toBe(false);
    expect(await outbox.removeFailed("job_active")).toBe(false);
    expect(retry).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    // 3. IPv6 host brackets are stripped for ioredis
    const ipv6 = parseRedisConnectionOptions("redis://[::1]:6379/2");
    expect(ipv6.host).toBe("::1");
    expect(ipv6.port).toBe(6379);
    expect(ipv6.db).toBe(2);
  });

  it("redacts sensitive log fields while preserving Error objects in queue logger", () => {
    const err = new Error("ECONNREFUSED");
    const redacted = redactQueueLogContext({
      queueName: "zay-webhooks",
      password: "redis-password",
      token: "tok_123",
      error: err,
    }) as Record<string, unknown>;

    expect(redacted.queueName).toBe("zay-webhooks");
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.token).toBe("[REDACTED]");
    expect(redacted.error).toBe(err);
  });
});
