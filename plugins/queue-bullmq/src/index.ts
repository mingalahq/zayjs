import { definePlugin, type ZayPlugin } from "@zay/types";
import type { Redis } from "ioredis";
import { RedisCacheStore } from "./cache-store.js";
import { createRedisClient } from "./connection.js";
import { BullMQCronAdapter } from "./cron-adapter.js";
import { BullMQOutboxQueue } from "./outbox-queue.js";
import { RedisRateLimitStore } from "./rate-limit-store.js";
import { withTimeout } from "./timeout.js";

export * from "./cache-store.js";
export * from "./connection.js";
export * from "./cron-adapter.js";
export * from "./outbox-queue.js";
export * from "./rate-limit-store.js";

export interface QueueBullMQPluginOptions {
  /** Redis connection URL (e.g. `redis://localhost:6379` or `rediss://...`). */
  redisUrl: string;
  /** Optional BullMQ and Redis key prefix (default: `"zay"`). */
  prefix?: string;
  /** Max webhook retry attempts (default: `5`). */
  attempts?: number;
  /** Initial exponential backoff delay in ms (default: `2000`). */
  backoffDelayMs?: number;
  /** Webhook worker concurrency (default: `10`). */
  concurrency?: number;
  /** Cron worker concurrency (default: `5`). */
  cronConcurrency?: number;
}

function assertPositiveInteger(name: string, value: number | undefined): void {
  if (value === undefined) {
    return;
  }

  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`[@zay/queue-bullmq] "${name}" must be a positive integer, received ${value}.`);
  }
}

function logCloseWarning(resource: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`[@zay/queue-bullmq] Non-critical error while closing ${resource}: ${message}`);
}

/**
 * Official Redis + BullMQ horizontal scale plugin for ZayJS.
 *
 * Swaps core's single-node local adapters for distributed BullMQ queues,
 * repeatable cron schedulers, atomic Redis rate limiting, and Redis caching.
 */
export function queueBullMQPlugin(options: QueueBullMQPluginOptions): ZayPlugin {
  if (!options?.redisUrl?.trim()) {
    throw new Error(
      '[@zay/queue-bullmq] "redisUrl" option is required (e.g. process.env.REDIS_URL).',
    );
  }

  assertPositiveInteger("attempts", options.attempts);
  assertPositiveInteger("backoffDelayMs", options.backoffDelayMs);
  assertPositiveInteger("concurrency", options.concurrency);
  assertPositiveInteger("cronConcurrency", options.cronConcurrency);

  let redis: Redis | null = null;
  let outboxQueue: BullMQOutboxQueue | null = null;
  let cronAdapter: BullMQCronAdapter | null = null;
  let disposePromise: Promise<void> | null = null;

  const disposeResources = (): Promise<void> => {
    if (disposePromise) {
      return disposePromise;
    }

    const currentCron = cronAdapter;
    const currentOutbox = outboxQueue;
    const currentRedis = redis;

    cronAdapter = null;
    outboxQueue = null;
    redis = null;

    disposePromise = (async () => {
      if (currentCron) {
        try {
          await currentCron.close();
        } catch (err) {
          logCloseWarning("cronAdapter", err);
        }
      }

      if (currentOutbox) {
        try {
          await currentOutbox.close();
        } catch (err) {
          logCloseWarning("outboxQueue", err);
        }
      }

      if (currentRedis) {
        try {
          await currentRedis.quit();
        } catch (err) {
          logCloseWarning("redis client", err);
        }
      }
    })();

    return disposePromise;
  };

  return definePlugin({
    name: "@zay/queue-bullmq",
    version: "0.1.0",
    description:
      "Redis + BullMQ horizontal scale plugin for webhooks, cron, rate limits, and cache",
    compatibility: { core: ">=0.1.0 <1.0.0" },
    capabilities: ["queue", "cron", "rate-limit", "cache"],
    async setup(ctx) {
      disposePromise = null;
      const prefix = options.prefix?.trim() || "zay";

      try {
        const client = createRedisClient(options.redisUrl);
        redis = client;

        const outbox = new BullMQOutboxQueue({
          redisUrl: options.redisUrl,
          prefix,
          attempts: options.attempts,
          backoffDelayMs: options.backoffDelayMs,
          concurrency: options.concurrency,
        });
        outboxQueue = outbox;

        const cron = new BullMQCronAdapter({
          redisUrl: options.redisUrl,
          prefix,
          concurrency: options.cronConcurrency,
        });
        cronAdapter = cron;

        const rateLimitStore = new RedisRateLimitStore(client, prefix);
        // Dedicated cache namespace: `clear()` must never touch BullMQ or rate-limit keys.
        const cacheStore = new RedisCacheStore(client, `${prefix}:cache:`);

        ctx.registerRuntimeAdapters({
          mode: "bullmq",
          outboxQueue: outbox,
          cronAdapter: cron,
          rateLimitStore,
          cacheStore,
          healthCheck: async () => {
            await withTimeout(client.ping(), "health ping");
          },
          shutdown: disposeResources,
        });
      } catch (err) {
        await disposeResources();
        throw err;
      }
    },
    teardown: disposeResources,
  });
}

export default queueBullMQPlugin;
